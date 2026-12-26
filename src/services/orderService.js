import { pool, withTransaction } from '../config/db.js';
import { resellerDiscount, salePrice } from './teamControls.js';
import { env } from '../config/env.js';
import { generateRefId } from '../utils/crypto.js';
import { PublicError, isEmail } from '../utils/input.js';
import { statusVipayment, topupVipayment, topupVipaymentGame } from './vipayment.js';
import { isLive } from './meldapay.js';
import { PREMIUM, fulfilPremiumOrder } from './premiumService.js';

export const VIPAYMENT = 'vipayment';

// Jeda sebelum cek ulang pertama. Harus lebih lama dari batas waktu permintaan di vipayment.js dan premiumkita.js
const FIRST_CHECK = '2 minutes';

// Nomor pesanan dari browser, lihat newRef() di frontend/src/api.ts. Pemasok mengembalikan pesanan lama untuk nomor
// yang sama, jadi nomor bebas bisa dipakai untuk mengambil hasil pesanan lain di akun pemasok toko.
const CLIENT_REF = /^PRE-[0-9A-Z]{8,10}-[0-9A-F]{12}$/;
const TARGET = /^[^\s<>"`\\\p{C}][^<>"`\\\p{C}]{3,79}$/u;

function assertTarget(value) {
  if (!TARGET.test(value)) throw new PublicError('Isi nomor tujuan yang benar, 4 sampai 80 karakter');
}

function mapVipaymentStatus(rawStatus) {
  const normalized = String(rawStatus || '').toLowerCase();
  if (normalized === 'success') return 'success';
  if (normalized === 'error') return 'failed';
  return 'processing';
}

async function debitWalletAtomic(client, { userId, amount, refId, description }) {
  const { rows } = await client.query(
    'SELECT balance FROM wallets WHERE user_id = $1 FOR UPDATE',
    [userId]
  );
  if (!rows.length) {
    throw new Error('Dompet pengguna tidak ditemukan');
  }
  const balanceBefore = Number(rows[0].balance);
  if (balanceBefore < amount) {
    throw new Error('Saldo tidak mencukupi untuk transaksi ini');
  }
  const balanceAfter = balanceBefore - amount;

  await client.query(
    'UPDATE wallets SET balance = $1, updated_at = NOW() WHERE user_id = $2',
    [balanceAfter, userId]
  );
  await client.query(
    `INSERT INTO wallet_mutations
       (user_id, ref_id, type, amount, balance_before, balance_after, description)
     VALUES ($1, $2, 'debit', $3, $4, $5, $6)`,
    [userId, refId, amount, balanceBefore, balanceAfter, description]
  );
}

export async function refundWalletIfNeeded(client, txRow, reason) {
  if (!txRow.user_id || txRow.payment_method !== 'wallet') return false;
  if (txRow.status === 'refunded') return false;

  const existingRefund = await client.query(
    `SELECT id FROM wallet_mutations WHERE ref_id = $1 AND type = 'refund' LIMIT 1`,
    [txRow.ref_id]
  );
  if (existingRefund.rows.length > 0) return false;

  const { rows } = await client.query(
    'SELECT balance FROM wallets WHERE user_id = $1 FOR UPDATE',
    [txRow.user_id]
  );
  if (!rows.length) return false;

  const amount = Number(txRow.sell_price);
  const balanceBefore = Number(rows[0].balance);
  const balanceAfter = balanceBefore + amount;

  await client.query(
    'UPDATE wallets SET balance = $1, updated_at = NOW() WHERE user_id = $2',
    [balanceAfter, txRow.user_id]
  );
  await client.query(
    `INSERT INTO wallet_mutations
       (user_id, ref_id, type, amount, balance_before, balance_after, description)
     VALUES ($1, $2, 'refund', $3, $4, $5, $6)`,
    [txRow.user_id, txRow.ref_id, amount, balanceBefore, balanceAfter, reason]
  );
  await client.query(
    `UPDATE transactions SET status = 'refunded', updated_at = NOW() WHERE id = $1`,
    [txRow.id]
  );
  return true;
}

const RESULT = { success: 'berhasil', failed: 'gagal', refunded: 'dana dikembalikan' };
const TEST_VIPAYMENT_RESULT = {
  status: 'success',
  payload: {
    sn: 'Kode contoh: MODE-UJI\nIni data contoh. Tidak ada produk sungguhan yang dibeli atau dikirim dalam mode uji.',
    message: 'Mode uji',
  },
  raw: { test: true },
};

/**
 * Satu-satunya tempat hasil pemasok mengubah pesanan, baik dari respons langsung, cek ulang maupun webhook.
 * Status akhir tidak pernah ditimpa. Hasil yang bertentangan ditandai untuk diperiksa petugas.
 */
async function applyProviderResult(client, { refId, status, payload, raw }) {
  const { rows } = await client.query(
    'SELECT * FROM transactions WHERE ref_id = $1 FOR UPDATE',
    [refId]
  );
  if (!rows.length) return null;
  const current = rows[0];

  // Pesanan 'unpaid' belum pernah dikirim, jadi hasil apa pun untuknya tidak berlaku
  if (current.status === 'unpaid') return current;

  if (['success', 'failed', 'refunded'].includes(current.status)) {
    const settled = current.status === 'refunded' ? 'failed' : current.status;
    if (status === 'processing' || status === settled) return current;
    console.error(`[PERIKSA] ${refId} sudah ${current.status}, tetapi pemasok melaporkan ${status}`);
    const flagged = await client.query(
      'UPDATE transactions SET review_at = NOW(), review_note = $2, refund_amount = NULL, updated_at = NOW() WHERE id = $1 RETURNING *',
      [current.id, `Tercatat ${RESULT[current.status]}, lalu pemasok melaporkan ${RESULT[status]}`]
    );
    return flagged.rows[0];
  }

  const pending = status === 'processing';
  const needsRefund = status === 'failed' && current.payment_method === 'direct';
  const updated = await client.query(
    `UPDATE transactions
     SET status = $1, sn = COALESCE($2, sn), provider_rc = $3, provider_message = $4,
         provider_response = $5, updated_at = NOW(),
         next_check_at = CASE WHEN $6::boolean THEN next_check_at END,
         review_at = CASE WHEN $6::boolean THEN review_at WHEN $7::boolean THEN NOW() END
     WHERE id = $8
     RETURNING *`,
    [
      status,
      payload.sn || null,
      payload.rc || null,
      payload.message || null,
      JSON.stringify(raw),
      pending,
      needsRefund,
      current.id,
    ]
  );
  if (status !== 'failed') return updated.rows[0];
  if (needsRefund) {
    console.error(`[PERIKSA] ${refId} sudah dibayar pelanggan tetapi gagal. Dana perlu dikembalikan`);
  }

  await refundWalletIfNeeded(client, updated.rows[0], `Auto-refund: ${payload.message || 'Transaksi gagal'}`);
  const refreshed = await client.query('SELECT * FROM transactions WHERE id = $1', [current.id]);
  return refreshed.rows[0];
}

async function sendToVipayment(tx, { isRecheck }) {
  const productRes = await pool.query(
    'SELECT category, description FROM products WHERE buyer_sku_code = $1',
    [tx.buyer_sku_code]
  );
  const product = productRes.rows[0] || {};
  const isGame = String(product.description || '').startsWith('[vipayment-game]');
  const category = isGame ? 'game' : 'prepaid';

  if (isRecheck) {
    if (!tx.provider_rc) throw new Error('TRX ID VIPayment belum tersedia untuk cek status');
    const raw = await statusVipayment({ trxId: tx.provider_rc, category });
    const items = Array.isArray(raw?.data) ? raw.data : [];
    const found = items.find((item) => item.trxid === tx.provider_rc);
    if (!found) throw new Error('Status VIPayment tidak ditemukan');
    return {
      status: mapVipaymentStatus(found.status),
      payload: {
        rc: found.trxid || tx.provider_rc,
        sn: found.note || null,
        message: found.note || raw.message || null,
      },
      raw,
    };
  }

  const [customerNo, zone = '', additionalData = ''] = tx.customer_no.split('|');
  const raw = isGame
    ? await topupVipaymentGame({
        serviceCode: tx.buyer_sku_code,
        customerNo,
        zone,
        additionalData,
      })
    : await topupVipayment({
        serviceCode: tx.buyer_sku_code,
        customerNo,
        zone,
      });

  if (!raw?.result) {
    throw new Error(raw?.message || 'VIPayment menolak pesanan');
  }
  const data = raw.data || {};
  return {
    status: mapVipaymentStatus(data.status),
    payload: {
      rc: data.trxid || null,
      sn: data.note || null,
      message: raw.message || data.note || null,
    },
    raw,
  };
}

/**
 * Uang uji hanya boleh membeli produk uji, dan uang nyata hanya produk nyata.
 * Berlaku juga bila mode toko diganti saat pesanan masih berjalan.
 */
async function assertSameMoney(tx) {
  const { rows } = await pool.query(
    'SELECT livemode FROM payments WHERE ref_id = $1 AND provider_id = $2',
    [tx.ref_id, tx.payment_ref]
  );
  if (rows.length && rows[0].livemode !== isLive()) {
    throw new Error(rows[0].livemode ? 'dibayar uang nyata, tetapi toko dalam mode uji' : 'dibayar uang uji, tetapi toko dalam mode production');
  }
}

/**
 * Mengirim transaksi yang SUDAH dibayar ke pemasoknya. Jangan dipanggil dari route publik:
 * jalurnya hanya debit saldo atomik, claimPaidOrder() atau cek ulang.
 */
async function sendToProvider(tx, { isRecheck = false } = {}) {
  let result;
  try {
    await assertSameMoney(tx);
    if (tx.product_type !== 'prepaid' || ![PREMIUM, VIPAYMENT].includes(tx.supplier)) throw new Error('Pemasok tidak aktif');
    if (!isLive()) {
      result = tx.supplier === PREMIUM ? await fulfilPremiumOrder(tx, { isRecheck }) : TEST_VIPAYMENT_RESULT;
    } else {
      result = tx.supplier === PREMIUM
        ? await fulfilPremiumOrder(tx, { isRecheck })
        : await sendToVipayment(tx, { isRecheck });
    }
  } catch (error) {
    // Hasil belum pasti: permintaan mungkin sudah diproses. Jangan refund, tunggu webhook atau cek ulang.
    console.error(`Hasil ${tx.ref_id} belum pasti: ${error.message}`);
    const { rows } = await pool.query('SELECT * FROM transactions WHERE id = $1', [tx.id]);
    return rows[0];
  }

  return withTransaction((client) => applyProviderResult(client, { refId: tx.ref_id, ...result }));
}

/**
 * Mengecek pesanan berbayar yang belum pasti, satu per satu, dengan jeda yang makin panjang.
 * Setelah 15 menit pesanan ditandai untuk petugas (review_at). Setelah jadwal habis, tidak ada refund otomatis.
 * Produk PremiumKita bisa dikerjakan manual oleh admin pemasok, jadi tetap dicek tiap jam selama 3 hari.
 * Pesanan lama tanpa next_check_at tidak ikut, karena tidak ada bukti bahwa pesanan itu dibayar.
 */
export async function recheckPendingOrders(limit = 50) {
  let checked = 0;
  while (checked < limit) {
    // Memajukan next_check_at sekaligus mencegah proses lain mengambil pesanan yang sama
    const { rows } = await pool.query(
      `UPDATE transactions
       SET check_attempts = check_attempts + 1,
           next_check_at = NOW() + INTERVAL '1 minute' * COALESCE(
             (ARRAY[2, 4, 8, 15, 30, 60])[check_attempts + 1],
             CASE WHEN supplier = '${PREMIUM}' AND paid_at > NOW() - INTERVAL '3 days' THEN 60 END
           ),
           review_at = CASE WHEN paid_at < NOW() - INTERVAL '15 minutes'
                            THEN COALESCE(review_at, NOW()) ELSE review_at END
       WHERE id = (
         SELECT id FROM transactions
         WHERE supplier IN ('vipayment','premiumkita') AND product_type = 'prepaid' AND status = 'processing' AND paid_at IS NOT NULL AND next_check_at <= NOW()
         ORDER BY next_check_at
         LIMIT 1
         FOR UPDATE SKIP LOCKED
       )
       RETURNING *`
    );
    if (!rows.length) break;
    checked += 1;
    const result = await sendToProvider(rows[0], { isRecheck: true });
    if (result.status === 'processing' && !result.next_check_at) {
      console.error(`[PERIKSA] ${result.ref_id} belum pasti setelah ${result.check_attempts} kali cek`);
    }
  }
  return checked;
}

/**
 * Pembayaran 'direct' hanya membuat tagihan berstatus 'unpaid'. Produk dikirim setelah claimPaidOrder().
 * userId harus berasal dari sesi login di server, bukan dari body permintaan.
 */
export async function createPrepaidOrder({ buyerSkuCode, customerNo, ownerHash, userId = null, paymentMethod = 'direct', clientRefId = null }) {
  if (!ownerHash) throw new Error('Sesi pemesan wajib ada');
  if (clientRefId && !CLIENT_REF.test(clientRefId)) throw new PublicError('Bentuk ref_id tidak dikenal');
  assertTarget(customerNo);
  const refId = clientRefId || generateRefId('PRE');

  const txRecord = await withTransaction(async (client) => {
    const existing = await client.query('SELECT * FROM transactions WHERE ref_id = $1', [refId]);
    if (existing.rows.length > 0) {
      const [row] = existing.rows;
      // Nomor milik sesi lain tidak boleh membocorkan isi pesanannya, dan satu nomor hanya untuk satu isi pesanan
      const same = row.owner_hash === ownerHash && row.buyer_sku_code === buyerSkuCode && row.customer_no === customerNo;
      if (!same) throw new PublicError('ref_id tidak dapat digunakan');
      return { alreadyExists: true, row };
    }

    const prodRes = await client.query(
      `SELECT * FROM products
       WHERE buyer_sku_code = $1 AND supplier IN ('vipayment','premiumkita') AND product_type = 'prepaid'
         AND shop_active AND buyer_product_status = TRUE AND seller_product_status = TRUE`,
      [buyerSkuCode]
    );
    if (!prodRes.rows.length) {
      throw new PublicError('Produk prabayar tidak ditemukan atau sedang gangguan');
    }

    const product = prodRes.rows[0];
    if (product.supplier === PREMIUM && !isEmail(customerNo, 80)) {
      throw new PublicError('Isi email penerima yang benar');
    }
    const hold = await client.query("SELECT 1 FROM settings WHERE key='order_pause' AND value='1'");
    if (hold.rows.length) throw new PublicError('Pesanan baru dijeda untuk pemeliharaan. Invoice lama tetap dapat dibuka.', 503);
    const sellPrice = salePrice(product,await resellerDiscount(client,userId));
    // Modal boleh naik selama margin minimum masih tersisa, dan tidak pernah di bawah modal katalog
    const maxCost = Math.max(Math.ceil(Number(product.base_price)), Math.floor(sellPrice - env.minMarginIdr));
    const isWallet = paymentMethod === 'wallet';

    if (isWallet) {
      if (!userId) throw new Error('userId wajib diisi untuk pembayaran saldo');
      await debitWalletAtomic(client, {
        userId,
        amount: sellPrice,
        refId,
        description: `Pembelian ${product.product_name} (${customerNo})`,
      });
    }

    const inserted = await client.query(
      `INSERT INTO transactions (
         ref_id, user_id, buyer_sku_code, product_type, customer_no,
         base_price, sell_price, payment_method, status, owner_hash, max_cost,
         paid_at, next_check_at, supplier
       )
       VALUES ($1, $2, $3, 'prepaid', $4, $5, $6, $7, $8, $9, $10,
         CASE WHEN $11::boolean THEN NOW() END,
         CASE WHEN $11::boolean THEN NOW() + INTERVAL '${FIRST_CHECK}' END, $12)
       ON CONFLICT (ref_id) DO NOTHING
       RETURNING *`,
      [
        refId, userId, buyerSkuCode, customerNo, product.base_price, sellPrice, paymentMethod,
        isWallet ? 'processing' : 'unpaid',
        ownerHash,
        maxCost,
        isWallet,
        product.supplier,
      ]
    );
    // Permintaan yang sama sedang disimpan lewat koneksi lain
    if (!inserted.rows.length) throw new PublicError('Pesanan sedang dibuat. Coba lagi sebentar', 409);

    return { alreadyExists: false, row: inserted.rows[0] };
  });

  if (txRecord.alreadyExists || paymentMethod !== 'wallet') {
    return txRecord.row;
  }

  // Eksekusi ke pemasok setelah transaksi database commit
  return sendToProvider(txRecord.row);
}

/** Uang masuk yang tidak bisa dipakai untuk pesanan ini. Perlu ditinjau petugas. */
export class PaymentConflict extends Error {}

/**
 * Menandai pesanan sebagai dibayar, tepat satu kali. Hanya dipanggil setelah payment gateway
 * memastikan uang masuk, dengan client dari transaksi database yang mencatat pembayaran itu.
 * Mengembalikan pesanan yang harus dikirim, atau null bila pembayaran yang sama sudah diproses.
 */
export async function claimPaidOrder(client, refId, { paymentRef, amount } = {}) {
  if (!paymentRef) throw new PaymentConflict('paymentRef dari payment gateway wajib diisi');

  const { rows } = await client.query(
    'SELECT * FROM transactions WHERE ref_id = $1 FOR UPDATE',
    [refId]
  );
  if (!rows.length) throw new PaymentConflict('Nomor invoice tidak ditemukan');
  const row = rows[0];
  if (row.payment_ref === paymentRef) return null;
  if (row.product_type !== 'prepaid' || ![PREMIUM, VIPAYMENT].includes(row.supplier)) {
    throw new PaymentConflict('Pemasok tidak aktif. Periksa dana secara manual');
  }
  if (row.status !== 'unpaid' || row.payment_method !== 'direct') {
    throw new PaymentConflict('Pesanan tidak menunggu pembayaran. Periksa kemungkinan pembayaran ganda');
  }
  if (Number(amount) !== Number(row.sell_price)) {
    throw new PaymentConflict('Nominal pembayaran tidak sesuai tagihan');
  }

  const updated = await client.query(
    `UPDATE transactions
     SET status = 'processing', payment_ref = $1, updated_at = NOW(),
         paid_at = NOW(), next_check_at = NOW() + INTERVAL '${FIRST_CHECK}'
     WHERE id = $2
     RETURNING *`,
    [paymentRef, row.id]
  );
  return updated.rows[0];
}

/** Mengirim hasil claimPaidOrder() ke pemasok setelah transaksi databasenya commit. */
export function sendPaidOrder(order) {
  return sendToProvider(order);
}

export async function getTransactionByRefId(refId, ownerHash, userId = null) {
  const { rows } = await pool.query(
    `SELECT t.*, p.product_name, p.category, p.brand
     FROM transactions t
     LEFT JOIN products p ON p.buyer_sku_code = t.buyer_sku_code
     WHERE t.ref_id = $1
       AND (t.owner_hash = $2 OR ($3::bigint IS NOT NULL AND t.user_id = $3))`,
    [refId, ownerHash, userId]
  );
  return rows[0] || null;
}

export async function applyVipaymentWebhook(payload) {
  const data = payload?.data && typeof payload.data === 'object' && !Array.isArray(payload.data)
    ? payload.data
    : payload;
  const trxId = String(data?.trxid || '').trim();
  if (!trxId) return null;

  const found = await pool.query(
    'SELECT ref_id FROM transactions WHERE provider_rc = $1 AND supplier = $2 LIMIT 1',
    [trxId, VIPAYMENT]
  );
  if (!found.rows.length) return null;

  return withTransaction((client) => applyProviderResult(client, {
    refId: found.rows[0].ref_id,
    status: mapVipaymentStatus(data.status),
    payload: {
      rc: trxId,
      sn: data.note || null,
      message: data.note || payload.message || null,
    },
    raw: payload,
  }));
}
