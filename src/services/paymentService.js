import { randomUUID } from 'node:crypto';
import { pool, withTransaction } from '../config/db.js';
import { PublicError } from '../utils/input.js';
import { checkQris, createQris, isLive, isPaymentReady, testPage } from './meldapay.js';
import { PaymentConflict, claimPaidOrder, sendPaidOrder } from './orderService.js';
import { PREMIUM, refreshPremiumProduct } from './premiumService.js';

// Batas nominal MeldaPay
const MIN_AMOUNT = 1_000;
const MAX_AMOUNT = 10_000_000;
/** Lebih lama dari waktu terpanjang untuk membuat satu tagihan. Sesudahnya percobaan itu dianggap terputus. */
const CREATING = "INTERVAL '1 minute'";

/** Tolak sebelum pembeli membayar, bukan sesudahnya. */
function assertPayable(order) {
  if (!order.is_fresh) throw new PublicError('Pesanan sudah lewat 1 jam. Buat pesanan baru agar harganya sesuai', 409);
  if (!order.is_active) throw new PublicError('Produk sedang tidak tersedia. Anda belum dikenai biaya', 409);
  if (order.product_type === 'prepaid' && Number(order.current_cost) > Number(order.max_cost ?? order.base_price)) {
    throw new PublicError('Harga produk sudah berubah. Buat pesanan baru', 409);
  }
  const amount = Number(order.sell_price);
  if (!Number.isInteger(amount) || amount < MIN_AMOUNT || amount > MAX_AMOUNT) {
    throw new PublicError('Pembayaran QRIS tersedia untuk tagihan Rp1.000 sampai Rp10.000.000', 409);
  }
}

/**
 * Stok PremiumKita sedikit dan cepat berubah, jadi dipastikan tepat sebelum tagihan baru dibuat.
 * Mengembalikan jumlahnya untuk assertStockFree. Stok habis dan harga naik ditolak oleh assertPayable.
 */
async function checkPremiumStock({ refId, ownerHash, userId }) {
  const { rows } = await pool.query(
    `SELECT t.buyer_sku_code
     FROM transactions t
     WHERE t.ref_id = $1 AND (t.owner_hash = $2 OR ($3::bigint IS NOT NULL AND t.user_id = $3))
       AND t.supplier = $4 AND t.status = 'unpaid'
       AND NOT EXISTS (SELECT 1 FROM payments WHERE ref_id = t.ref_id AND status = 'pending')`,
    [refId, ownerHash, userId, PREMIUM]
  );
  if (!rows.length) return null;

  try {
    return await refreshPremiumProduct(rows[0].buyer_sku_code);
  } catch (error) {
    console.error(`Stok untuk ${refId} belum bisa dicek: ${error.message}`);
    throw new PublicError('Stok belum bisa dipastikan. Coba lagi sebentar', 503);
  }
}

/** Produknya dikunci selama dihitung, supaya dua pembeli tidak mendapat tagihan untuk satu stok terakhir. */
async function assertStockFree(client, order, stock) {
  await client.query('SELECT 1 FROM products WHERE buyer_sku_code = $1 FOR NO KEY UPDATE', [order.buyer_sku_code]);
  const { rows } = await client.query(
    `SELECT COUNT(*)::int AS paying FROM payments p JOIN transactions o ON o.ref_id = p.ref_id
     WHERE o.buyer_sku_code = $1 AND o.ref_id <> $2
       AND (p.status = 'pending' AND p.expires_at > NOW() OR p.status = 'creating' AND p.created_at > NOW() - ${CREATING})`,
    [order.buyer_sku_code, order.ref_id]
  );
  if (stock <= rows[0].paying) {
    throw new PublicError('Stok terakhir sedang dibayar pembeli lain. Coba lagi nanti', 409);
  }
}

/** Mengambil tagihan yang masih terbuka, atau mencatat percobaan baru (isNew) sebelum MeldaPay dihubungi. */
async function openAttempt({ refId, ownerHash, userId, stock }) {
  return withTransaction(async (client) => {
    const orders = await client.query(
      `SELECT t.*, p.base_price AS current_cost,
              p.supplier = t.supplier AND p.shop_active AND p.buyer_product_status AND p.seller_product_status AS is_active,
              t.created_at > NOW() - INTERVAL '1 hour' AS is_fresh
       FROM transactions t
       JOIN products p ON p.buyer_sku_code = t.buyer_sku_code
       WHERE t.ref_id = $1
         AND (t.owner_hash = $2 OR ($3::bigint IS NOT NULL AND t.user_id = $3))
       FOR UPDATE OF t`,
      [refId, ownerHash, userId]
    );
    const order = orders.rows[0];
    if (!order) throw new PublicError('Transaksi tidak ditemukan', 404);
    if (order.product_type !== 'prepaid' || ![PREMIUM, 'vipayment'].includes(order.supplier)) throw new PublicError('Pemasok tidak aktif', 409);
    if (order.status !== 'unpaid') return { status: 'succeeded' };

    // Server mati saat tagihan dibuat. QR-nya tidak pernah dilihat siapa pun, jadi aman diganti
    await client.query(
      `UPDATE payments SET status = 'rejected', updated_at = NOW()
       WHERE ref_id = $1 AND status = 'creating' AND created_at <= NOW() - ${CREATING}`,
      [refId]
    );
    const { rows } = await client.query(
      `SELECT * FROM payments WHERE ref_id = $1 AND status IN ('creating', 'pending')`,
      [refId]
    );
    if (rows[0]) return rows[0];
    assertPayable(order);
    if (stock !== null) await assertStockFree(client, order, stock);

    const inserted = await client.query(
      'INSERT INTO payments (id, ref_id, livemode, amount) VALUES ($1, $2, $3, $4) RETURNING *',
      [randomUUID(), refId, isLive(), Number(order.sell_price)]
    );
    return { ...inserted.rows[0], isNew: true };
  });
}

/** Bila gagal, percobaan ini ditutup. Tagihan yang terlanjur jadi di MeldaPay tidak pernah ditampilkan, jadi tidak akan dibayar. */
async function createBill({ id, ref_id: refId, amount }) {
  try {
    const bill = await createQris(amount);
    const { rows } = await pool.query(
      `UPDATE payments
       SET status = 'pending', provider_id = $1, qr_string = $2, fee = $3, expires_at = $4,
           next_check_at = NOW() + INTERVAL '2 minutes', updated_at = NOW()
       WHERE id = $5 AND status = 'creating' RETURNING *`,
      [bill.invoice_id, bill.qr_string, Math.round(Number(bill.fee)) || 0, bill.expired_at, id]
    );
    if (!rows.length) throw new Error('Percobaan sudah ditutup karena terlalu lama');
    return rows[0];
  } catch (error) {
    console.error(`Tagihan ${refId} gagal dibuat: ${error.message}`);
    await pool.query(
      `UPDATE payments SET status = 'rejected', review_note = $2, updated_at = NOW() WHERE id = $1 AND status = 'creating'`,
      [id, error.message]
    );
    throw new PublicError('Layanan pembayaran sedang gangguan. Coba lagi sebentar', 502);
  }
}

// Permintaan kedua untuk pesanan yang sama menunggu tagihan yang sedang dibuat, bukan membuat tagihan lain
const inProgress = new Map();
function finishBill(payment) {
  if (payment.isNew) {
    inProgress.set(payment.id, createBill(payment).finally(() => inProgress.delete(payment.id)));
  }
  const job = inProgress.get(payment.id);
  if (!job) throw new PublicError('Tagihan sedang disiapkan. Coba lagi sebentar', 409);
  return job;
}

/**
 * Menyiapkan QRIS untuk satu pesanan. Tagihan baru hanya dibuat
 * setelah MeldaPay memastikan tagihan sebelumnya sudah tidak berlaku.
 */
export async function startPayment({ refId, ownerHash, userId = null }) {
  if (!isPaymentReady()) throw new PublicError('Pembayaran belum tersedia', 503);

  for (let round = 0; round < 2; round += 1) {
    const stock = await checkPremiumStock({ refId, ownerHash, userId });
    let payment = await openAttempt({ refId, ownerHash, userId, stock });
    if (payment.status === 'creating') {
      payment = await finishBill(payment);
    } else if (payment.status === 'pending' && payment.expires_at <= new Date()) {
      payment = await syncPayment(payment);
      if (!payment) break;
    }

    if (payment.status === 'succeeded') return { paid: true };
    if (payment.status === 'pending' && payment.expires_at > new Date()) {
      return { paid: false, qr: payment.qr_string, expires_at: payment.expires_at };
    }
  }
  throw new PublicError('Tagihan sebelumnya sedang dipastikan. Coba lagi sebentar', 409);
}

const STATUS = { paid: 'succeeded', expired: 'expired', pending: 'pending' };

/**
 * Satu-satunya tempat kabar dari MeldaPay mengubah pembayaran, baik dari cek status maupun webhook.
 * Uang yang masuk selalu dicatat, termasuk bila tagihan sudah dianggap kedaluwarsa.
 * Mengembalikan null bila tagihan bukan milik toko ini atau datanya tidak cocok.
 */
export async function applyPaymentResult({ invoice_id: invoiceId, amount, total, status: rawStatus }) {
  const status = STATUS[rawStatus];
  if (typeof invoiceId !== 'string' || !status) return null;

  const { payment, order } = await withTransaction(async (client) => {
    // Pesanan dikunci lebih dulu, sama seperti openAttempt, agar tidak saling menunggu
    await client.query(
      `SELECT 1 FROM transactions WHERE ref_id = (SELECT ref_id FROM payments WHERE provider_id = $1) FOR UPDATE`,
      [invoiceId]
    );
    const { rows } = await client.query('SELECT * FROM payments WHERE provider_id = $1 FOR UPDATE', [invoiceId]);
    const current = rows[0];
    if (!current) return { payment: null };

    const flag = async (note) => {
      console.error(`[PERIKSA] Pembayaran ${current.ref_id} (${invoiceId}): ${note}`);
      const flagged = await client.query(
        'UPDATE payments SET review_at = NOW(), review_note = $1, updated_at = NOW() WHERE id = $2 RETURNING *',
        [note, current.id]
      );
      return flagged.rows[0];
    };

    if (amount !== current.amount || total !== current.amount) {
      await flag('Nominal dari MeldaPay tidak cocok dengan tagihan');
      return { payment: null };
    }
    if (current.status === 'succeeded') return { payment: current };

    if (status === 'succeeded') {
      const paid = await client.query(
        `UPDATE payments SET status = 'succeeded', next_check_at = NULL, updated_at = NOW() WHERE id = $1 RETURNING *`,
        [current.id]
      );
      try {
        const claimed = await claimPaidOrder(client, current.ref_id, { paymentRef: invoiceId, amount });
        return { payment: paid.rows[0], order: claimed };
      } catch (error) {
        if (!(error instanceof PaymentConflict)) throw error;
        return { payment: await flag(`Uang masuk, tetapi: ${error.message}`) };
      }
    }

    // Tagihan yang sudah berakhir dicek sekali lagi 15 menit kemudian, karena uang bisa masuk menyusul
    const updated = await client.query(
      current.status === 'pending'
        ? `UPDATE payments
           SET status = $1::varchar, updated_at = NOW(),
               next_check_at = NOW() + CASE WHEN $1::varchar = 'pending' THEN INTERVAL '2 minutes' ELSE INTERVAL '15 minutes' END
           WHERE id = $2 RETURNING *`
        : 'UPDATE payments SET next_check_at = CASE WHEN $1::varchar IS NOT NULL THEN NULL END, updated_at = NOW() WHERE id = $2 RETURNING *',
      [status, current.id]
    );
    return { payment: updated.rows[0] };
  });

  // Tidak ditunggu supaya webhook cepat dijawab. Bila server mati di sini, cek ulang pesanan melanjutkannya.
  if (order) {
    sendPaidOrder(order).catch((error) => console.error(`Pengiriman ${order.ref_id} tertunda: ${error.message}`));
  }
  return payment;
}

/** Bertanya langsung ke MeldaPay. Mengembalikan null bila jawabannya belum pasti. */
async function syncPayment(payment) {
  try {
    return await applyPaymentResult(await checkQris(payment.provider_id));
  } catch (error) {
    console.error(`Pembayaran ${payment.ref_id} belum bisa dicek: ${error.message}`);
    return null;
  }
}

/** Dipakai saat invoice dibuka. MeldaPay ditanya paling sering sekali per 10 detik untuk tiap tagihan. */
export async function readOpenPayment(refId) {
  if (isPaymentReady()) {
    const { rows } = await pool.query(
      `UPDATE payments SET checked_at = NOW()
       WHERE ref_id = $1 AND status = 'pending' AND livemode = $2 AND checked_at < NOW() - INTERVAL '10 seconds'
       RETURNING *`,
      [refId, isLive()]
    );
    if (rows.length) await syncPayment(rows[0]);
  }

  const { rows } = await pool.query(
    `SELECT provider_id, qr_string AS qr, expires_at FROM payments
     WHERE ref_id = $1 AND status = 'pending' AND expires_at > NOW()`,
    [refId]
  );
  if (!rows.length) return null;
  const { provider_id: invoiceId, ...payment } = rows[0];
  return { ...payment, test_page: testPage(invoiceId) };
}

/**
 * Menangkap pembayaran yang webhook-nya tidak sampai dan pembelinya sudah menutup browser.
 * MeldaPay hanya mengulang webhook 3 kali tanpa jeda, jadi gangguan singkat pun bisa membuatnya hilang.
 */
export async function checkPendingPayments(limit = 50) {
  if (!isPaymentReady()) return 0;
  let checked = 0;
  while (checked < limit) {
    const { rows } = await pool.query(
      `UPDATE payments SET checked_at = NOW(), next_check_at = NOW() + INTERVAL '2 minutes'
       WHERE id = (
         SELECT id FROM payments
         WHERE provider_id IS NOT NULL AND livemode = $1 AND next_check_at <= NOW()
         ORDER BY next_check_at
         LIMIT 1
         FOR UPDATE SKIP LOCKED
       )
       RETURNING *`,
      [isLive()]
    );
    if (!rows.length) break;
    checked += 1;
    await syncPayment(rows[0]);
  }
  return checked;
}
