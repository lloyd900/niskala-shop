// Pengembalian dana. QRIS tidak bisa ditarik kembali, jadi pembeli mengisi rekening di invoice,
// admin mentransfer sendiri, lalu mencatatnya lewat issueService. Di sini tidak ada uang yang dikirim.
import { pool, withTransaction } from '../config/db.js';
import { PublicError, readNote } from '../utils/input.js';

/** Dana yang sudah pasti harus dikembalikan: pesanan gagal, yang disetujui admin, dan uang yang masuk dua kali. */
async function readDue(client, refId) {
  const { rows } = await client.query(
    `SELECT (CASE WHEN t.review_at IS NULL OR t.payment_method <> 'direct' THEN 0
                  WHEN t.status = 'failed' THEN t.sell_price
                  WHEN t.status = 'success' THEN COALESCE(t.refund_amount, 0)
                  ELSE 0 END
             + COALESCE((SELECT SUM(p.amount) FROM payments p
                         WHERE p.ref_id = t.ref_id AND p.review_at IS NOT NULL AND p.status = 'succeeded'
                           AND p.provider_id IS DISTINCT FROM t.payment_ref), 0))::float8 AS due
     FROM transactions t WHERE t.ref_id = $1`,
    [refId]
  );
  return rows[0]?.due ?? 0;
}

export const maskTarget = ({ bank, account }) => `${bank} ••••${account.slice(-4)}`;

/** Keadaan pengembalian dana untuk pemilik invoice, atau null bila tidak ada. */
export async function readRefund(refId) {
  const [due, targets, done] = await Promise.all([
    readDue(pool, refId),
    pool.query('SELECT * FROM refund_targets WHERE ref_id = $1', [refId]),
    pool.query(
      `SELECT amount::float8 AS amount, target, note, created_at FROM order_resolutions
       WHERE ref_id = $1 AND action = 'refunded' ORDER BY id`,
      [refId]
    ),
  ]);
  if (!due && !done.rows.length) return null;
  const [target] = targets.rows;
  return { due, target: target ? maskTarget(target) : null, sent_at: target?.created_at ?? null, done: done.rows };
}

function readTarget({ bank, account, holder }) {
  const text = (value) => String(value ?? '').trim().replace(/\s+/g, ' ');
  const target = { bank: text(bank), account: text(account).replace(/[ .-]/g, ''), holder: text(holder) };
  if (!/^[\p{L}\p{N}][\p{L}\p{N} .&()-]{1,39}$/u.test(target.bank)) throw new PublicError('Isi nama bank atau dompet digital');
  if (!/^\d{6,20}$/.test(target.account)) throw new PublicError('Isi nomor rekening atau nomor dompet digital, 6 sampai 20 angka');
  if (!/^\p{L}[\p{L} .,'-]{2,79}$/u.test(target.holder)) throw new PublicError('Isi nama pemilik rekening sesuai buku tabungan');
  return target;
}

/** Rekening hanya bisa diisi sekali, supaya tidak berubah saat admin sedang mentransfer. */
export async function saveRefundTarget({ refId, ownerHash, userId = null, ...input }) {
  await withTransaction(async (client) => {
    const { rows } = await client.query(
      `SELECT 1 FROM transactions
       WHERE ref_id = $1 AND (owner_hash = $2 OR ($3::bigint IS NOT NULL AND user_id = $3))
       FOR UPDATE`, [refId, ownerHash, userId]);
    if (!rows.length) throw new PublicError('Transaksi tidak ditemukan', 404);
    if (!(await readDue(client, refId))) throw new PublicError('Tidak ada dana yang perlu dikembalikan untuk pesanan ini', 409);
    const { bank, account, holder } = readTarget(input);
    const saved = await client.query(
      `INSERT INTO refund_targets (ref_id, bank, account, holder) VALUES ($1, $2, $3, $4)
       ON CONFLICT (ref_id) DO NOTHING RETURNING ref_id`,
      [refId, bank, account, holder]
    );
    if (!saved.rows.length) throw new PublicError('Rekening sudah dikirim. Hubungi toko untuk menggantinya', 409);
  });
}

/** Rekening salah atau transfernya ditolak bank: pembeli diminta mengisi lagi. */
export async function resetRefundTarget({ ref_id: refId }) {
  const { rows } = await pool.query('DELETE FROM refund_targets WHERE ref_id = $1 RETURNING ref_id', [String(refId ?? '')]);
  if (!rows.length) throw new PublicError('Rekening untuk pesanan ini sudah tidak ada. Muat ulang daftar');
}

/** Nomor rekening lengkap tidak disimpan setelah semua dana pesanan ini selesai. */
export async function dropSettledTarget(client, refId) {
  if (!(await readDue(client, refId))) await client.query('DELETE FROM refund_targets WHERE ref_id = $1', [refId]);
}

/** Admin menyetujui pengembalian untuk pesanan yang tercatat berhasil, misalnya akun bermasalah selama garansi. */
export async function approveRefund({ ref_id: refId, amount, note }, db = pool, reviewed = false) {
  const reason = readNote(note);
  if (!Number.isInteger(amount) || amount < 1) throw new PublicError('Isi jumlah pengembalian dalam angka bulat');
  const { rows } = await db.query(
    `UPDATE transactions SET refund_amount = $2, review_note = $3, review_at = NOW(), updated_at = NOW()
     WHERE ref_id = $1 AND status = 'success' AND payment_method = 'direct' AND paid_at IS NOT NULL
       AND review_at IS NULL AND sell_price >= $2
       AND ($4 OR NOT EXISTS(SELECT 1 FROM team_refunds WHERE ref_id=$1 AND decision IS NULL))
     RETURNING ref_id`,
    [String(refId ?? ''), amount, reason, reviewed]
  );
  if (!rows.length) throw new PublicError('Belum bisa disetujui. Jumlahnya melebihi pembayaran, atau pesanan ini sudah ada di daftar');
}
