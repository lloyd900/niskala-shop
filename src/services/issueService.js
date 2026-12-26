// Pesanan dan pembayaran yang ditandai untuk diperiksa (review_at), dan keputusan admin atasnya.
// Di sini tidak ada uang yang dikirim. Admin mentransfer sendiri, lalu mencatat hasilnya.
import { pool, withTransaction } from '../config/db.js';
import { PublicError, readNote } from '../utils/input.js';
import { dropSettledTarget, maskTarget } from './refundService.js';

const PAGE = 30;
/** Status pesanan setelah tiap keputusan. dismissed hanya menutup tanda, tanpa mengubah status. */
const OUTCOME = { refunded: 'refunded', delivered: 'success', dismissed: null };

// flagged: untuk pesanan, hasil pemasok bertentangan. Untuk pembayaran, uangnya masuk tetapi tidak melunasi pesanan.
// approved: admin menyetujui pengembalian untuk pesanan yang tercatat berhasil. bank, account, holder: diisi pembeli
const OPEN = `
  SELECT 'order' AS type, t.ref_id AS id, t.ref_id, t.status, t.payment_method, t.supplier,
         COALESCE(t.refund_amount, t.sell_price)::float8 AS amount, t.review_at, t.next_check_at, t.paid_at,
         t.review_note IS NOT NULL AS flagged, t.refund_amount IS NOT NULL AS approved,
         COALESCE(t.review_note, t.provider_message) AS reason,
         t.payment_ref, bill.livemode, t.customer_no, t.customer_name, p.product_name,
         target.bank, target.account, target.holder, target.created_at AS target_at
  FROM transactions t
  JOIN products p ON p.buyer_sku_code = t.buyer_sku_code
  LEFT JOIN payments bill ON bill.provider_id = t.payment_ref
  LEFT JOIN refund_targets target ON target.ref_id = t.ref_id
  WHERE t.review_at IS NOT NULL
  UNION ALL
  SELECT 'payment', pay.id::text, t.ref_id, t.status, t.payment_method, t.supplier,
         pay.amount::float8, pay.review_at, NULL, NULL,
         pay.status = 'succeeded' AND pay.provider_id IS DISTINCT FROM t.payment_ref, FALSE, pay.review_note,
         pay.provider_id, pay.livemode, t.customer_no, t.customer_name, p.product_name,
         target.bank, target.account, target.holder, target.created_at
  FROM payments pay
  JOIN transactions t ON t.ref_id = pay.ref_id
  JOIN products p ON p.buyer_sku_code = t.buyer_sku_code
  LEFT JOIN refund_targets target ON target.ref_id = t.ref_id
  WHERE pay.review_at IS NOT NULL`;

/** Menentukan jenis masalah dan keputusan yang boleh diambil. */
function judge({ type, status, payment_method: method, flagged, approved, next_check_at: nextCheck }) {
  if (type === 'payment') return flagged ? ['extra', ['refunded', 'dismissed']] : ['check', ['dismissed']];
  if (status === 'processing' && nextCheck) return ['waiting', []];
  // Saldo dikembalikan otomatis oleh orderService, bukan lewat transfer
  if (method === 'wallet') return ['check', status === 'processing' ? [] : ['dismissed']];
  if (status === 'processing') return ['unsure', ['refunded', 'delivered']];
  if (status === 'refunded') return ['check', ['dismissed']];
  if (approved) return ['approved', ['refunded', 'dismissed']];
  return [flagged ? 'conflict' : 'refund', ['refunded', 'delivered']];
}
function present({ flagged, approved, payment_method: method, bank, account, holder, target_at: sentAt, ...row }) {
  const [kind, actions] = judge({ flagged, approved, payment_method: method, ...row });
  return {
    ...row,
    kind,
    actions,
    target: bank ? { bank, account, holder, sent_at: sentAt } : null,
    // Berubah bila ada kabar pemasok atau rekening baru
    version: [row.review_at, sentAt].map((at) => at?.toISOString() ?? '').join('|'),
  };
}
const skip = (offset) => Math.max(0, Math.trunc(Number(offset)) || 0);

/** Yang paling lama menunggu tampil lebih dulu. */
export async function listIssues({ offset } = {}) {
  const total = await pool.query(`SELECT COUNT(*)::int AS total FROM (${OPEN}) issues`);
  const { rows } = await pool.query(
    `SELECT * FROM (${OPEN}) issues ORDER BY review_at, id LIMIT ${PAGE} OFFSET $1`, [skip(offset)]);
  return { total: total.rows[0].total, items: rows.map(present) };
}

/** Catatan keputusan, terbaru lebih dulu. */
export async function listResolutions({ offset } = {}) {
  const total = await pool.query('SELECT COUNT(*)::int AS total FROM order_resolutions');
  const { rows } = await pool.query(
    `SELECT r.id::int AS id, r.ref_id, r.action, r.amount::float8 AS amount, r.note, r.target, r.created_at, p.product_name
     FROM order_resolutions r
     JOIN transactions t ON t.ref_id = r.ref_id
     JOIN products p ON p.buyer_sku_code = t.buyer_sku_code
     ORDER BY r.id DESC LIMIT ${PAGE} OFFSET $1`, [skip(offset)]);
  return { total: total.rows[0].total, items: rows };
}

/**
 * Mencatat keputusan admin, tepat satu kali. seen adalah version yang dilihat admin:
 * bila sesudahnya ada kabar baru dari pemasok atau pembeli, keputusan ditolak supaya admin membaca ulang.
 */
export async function resolveIssue({ type, id, action, note, seen }) {
  const text = readNote(note);
  if (typeof id !== 'string') throw new PublicError('Pesanan tidak dikenal');

  await withTransaction(async (client) => {
    // Urutan kunci sama dengan paymentService: pesanan dulu, baru pembayaran
    if (type === 'payment') {
      await client.query('SELECT 1 FROM transactions WHERE ref_id = (SELECT ref_id FROM payments WHERE id::text = $1) FOR UPDATE', [id]);
      await client.query('SELECT 1 FROM payments WHERE id::text = $1 FOR UPDATE', [id]);
    } else {
      await client.query('SELECT 1 FROM transactions WHERE ref_id = $1 FOR UPDATE', [id]);
    }
    const { rows } = await client.query(`SELECT * FROM (${OPEN}) issues WHERE type = $1 AND id = $2`, [String(type), id]);
    if (!rows.length) throw new PublicError('Pesanan ini sudah ditangani. Muat ulang daftar');
    const issue = present(rows[0]);
    if (issue.version !== seen) throw new PublicError('Ada kabar baru untuk pesanan ini. Muat ulang daftar');
    if (!issue.actions.includes(action)) throw new PublicError('Pilihan ini tidak berlaku untuk keadaan pesanan sekarang');

    if (type === 'payment') {
      await client.query('UPDATE payments SET review_at = NULL, updated_at = NOW() WHERE id::text = $1', [id]);
    } else {
      await client.query(
        `UPDATE transactions
         SET status = COALESCE($1, status), review_at = NULL, review_note = NULL, refund_amount = NULL, updated_at = NOW()
         WHERE ref_id = $2`,
        [OUTCOME[action], id]
      );
    }
    await client.query(
      `INSERT INTO order_resolutions (ref_id, payment_id, action, amount, status_before, note, target)
       VALUES ($1, $2, $3, $4, $5, $6, $7)`,
      [
        issue.ref_id, type === 'payment' ? id : null, action, issue.amount, issue.status, text,
        action === 'refunded' && issue.target ? maskTarget(issue.target) : null,
      ]
    );
    await dropSettledTarget(client, issue.ref_id);
  });
}
