import { pool, withTransaction } from '../config/db.js';
import { env } from '../config/env.js';
import { PublicError } from '../utils/input.js';
import { isPaymentReady } from './meldapay.js';
import { PREMIUM } from './premiumService.js';
import { isPremiumKitaReady } from './premiumkita.js';
import { canEnableChat, readChat, readFooter, readPremiumMarkup, readWhatsapp, saveSetting } from './settingsService.js';
import { earlyAccessReady } from './earlyAccessService.js';

const PAGE = 30;
const MAX_MARKUP = 1_000_000;

function readMarkup(value) {
  if (!Number.isInteger(value) || value < 0 || value > MAX_MARKUP) {
    throw new PublicError('Margin harus angka bulat dari 0 sampai 1.000.000');
  }
  return value;
}

export async function readDashboard() {
  const [chat, footer, whatsapp, premiumMarkup, counts, bills] = await Promise.all([
    readChat(),
    readFooter(),
    readWhatsapp(),
    readPremiumMarkup(),
    pool.query(
      `SELECT COUNT(*)::int AS total, MAX(updated_at) AS updated_at,
              (COUNT(*) FILTER (WHERE shop_active AND buyer_product_status AND seller_product_status))::int AS sold
       FROM products WHERE supplier = $1`,
      [PREMIUM]
    ),
    pool.query('SELECT status, review_note FROM payments ORDER BY created_at DESC LIMIT 1'),
  ]);
  const [bill] = bills.rows;
  return {
    chat: { ...chat, can_enable: canEnableChat() },
    early_access_enabled: earlyAccessReady(),
    footer,
    whatsapp,
    premium_markup: premiumMarkup,
    premium_ready: isPremiumKitaReady(),
    vipayment_ready: Boolean(env.vipayment.apiId && env.vipayment.apiKey),
    premium: counts.rows[0],
    mode: env.mode,
    payment_ready: isPaymentReady(),
    // Alasan tagihan terakhir gagal dibuat, supaya salah pengaturan di MeldaPay langsung terlihat
    payment_error: bill?.status === 'rejected' ? bill.review_note : null,
  };
}

/** Nomor kosong menghapus kontak dari toko. */
export async function saveWhatsapp(value) {
  const digits = String(value ?? '').replace(/[\s.()+-]/g, '');
  const number = digits.replace(/^0/, '62').replace(/^8/, '628');
  if (digits && !/^628\d{7,12}$/.test(number)) throw new PublicError('Isi nomor WhatsApp yang benar, misalnya 081234567890');
  await saveSetting('whatsapp', digits ? number : null);
}

/** Mengganti margin semua produk PremiumKita, termasuk yang masuk katalog nanti. */
export async function savePremiumMarkup(value) {
  const markup = readMarkup(value);
  return withTransaction(async (client) => {
    await saveSetting('premium_markup', markup, client);
    const { rows } = await client.query(
      'UPDATE products SET markup_price = $1 WHERE supplier = $2 RETURNING buyer_sku_code',
      [markup, PREMIUM]
    );
    return { updated: rows.length };
  });
}

const FIELDS = `buyer_sku_code, product_name, brand, category, product_type, supplier,
  base_price::float8 AS base_price, markup_price::float8 AS markup_price, shop_active,
  buyer_product_status AND seller_product_status AS available`;

export async function listProducts({ search = '', supplier = '', offset = 0 }) {
  const filter = `($1 = '' OR product_name ILIKE '%' || $1 || '%' OR brand ILIKE '%' || $1 || '%' OR buyer_sku_code ILIKE '%' || $1 || '%')
    AND supplier IN ('vipayment','premiumkita') AND product_type = 'prepaid' AND ($2 = '' OR supplier = $2)`;
  const params = [search.trim(), supplier];
  const total = await pool.query(`SELECT COUNT(*)::int AS total FROM products WHERE ${filter}`, params);
  const { rows } = await pool.query(
    `SELECT ${FIELDS} FROM products WHERE ${filter}
     ORDER BY category, LOWER(brand), base_price, buyer_sku_code LIMIT ${PAGE} OFFSET $3`,
    [...params, Math.max(0, Math.trunc(Number(offset)) || 0)]
  );
  return { total: total.rows[0].total, items: rows };
}

export async function updateProduct({ sku, markup_price: markup, shop_active: active }) {
  if (markup !== undefined) readMarkup(markup);
  if (active !== undefined && typeof active !== 'boolean') throw new PublicError('Status tampil tidak dikenal');
  const { rows } = await pool.query(
    `UPDATE products SET markup_price = COALESCE($1, markup_price), shop_active = COALESCE($2, shop_active)
     WHERE supplier IN ('vipayment','premiumkita') AND product_type = 'prepaid' AND buyer_sku_code = $3 RETURNING ${FIELDS}`,
    [markup ?? null, active ?? null, String(sku ?? '')]
  );
  if (!rows.length) throw new PublicError('Produk tidak ditemukan');
  return rows[0];
}

/** Tanpa kata kunci, yang tampil hanya pesanan yang sudah dibayar. Isi pesanan (sn) sengaja tidak ikut. */
export async function listOrders({ search = '', offset = 0 }, exact = false) {
  const filter = exact ? 'LOWER(t.ref_id) = LOWER($1)' : `CASE WHEN $1 = '' THEN t.paid_at IS NOT NULL
    ELSE STRPOS(LOWER(t.ref_id), LOWER($1)) > 0 OR STRPOS(LOWER(t.customer_no), LOWER($1)) > 0 OR t.payment_ref = $1 END`;
  const text = search.trim();
  const total = await pool.query(`SELECT COUNT(*)::int AS total FROM transactions t WHERE ${filter}`, [text]);
  const { rows } = await pool.query(
    `SELECT t.ref_id, p.product_name, t.customer_no, t.status, t.sell_price::float8 AS amount, t.created_at, t.paid_at,
            t.payment_ref, t.review_at IS NOT NULL AS is_open,
            t.status = 'success' AND t.payment_method = 'direct' AND t.paid_at IS NOT NULL AND t.review_at IS NULL AS can_refund
     FROM transactions t JOIN products p ON p.buyer_sku_code = t.buyer_sku_code
     WHERE ${filter} ORDER BY t.id DESC LIMIT ${PAGE} OFFSET $2`,
    [text, Math.max(0, Math.trunc(Number(offset)) || 0)]
  );
  return { total: total.rows[0].total, items: rows };
}
