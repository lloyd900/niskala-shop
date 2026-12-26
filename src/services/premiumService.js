import { pool, withTransaction } from '../config/db.js';
import { isLive } from './meldapay.js';
import { findOrder, getOffer, getReadyProducts, placeOrder } from './premiumkita.js';
import { readPremiumMarkup } from './settingsService.js';

export const PREMIUM = 'premiumkita';
const SKU_PREFIX = `${PREMIUM}-`;
const APP = 'Aplikasi Premium';
const EBOOK = 'E-Book';
const categoryOf = (item) => [APP, EBOOK].find((name) => name.toLowerCase() === String(item.nama_kategori).trim().toLowerCase());

// PremiumKita memakai satu kategori untuk semua aplikasi, dan ejaan namanya tidak seragam
const APPS = [
  [/adobe lightroom/i, 'Adobe Lightroom'], [/adobe express/i, 'Adobe Express'], [/alight ?motion/i, 'Alight Motion'],
  [/apple ?music/i, 'Apple Music'], [/avira/i, 'Avira'], [/beauty ?plus|meitu/i, 'BeautyPlus & Meitu'],
  [/cam ?scanner/i, 'CamScanner'], [/canva/i, 'Canva'], [/cap ?cut/i, 'CapCut'], [/chat ?gpt/i, 'ChatGPT'],
  [/crunchyroll/i, 'Crunchyroll'], [/disney/i, 'Disney+'], [/duolingo/i, 'Duolingo'], [/express ?vpn/i, 'ExpressVPN'],
  [/gemini/i, 'Google Gemini'], [/grammarly/i, 'Grammarly'], [/hbo/i, 'HBO Max'], [/hma/i, 'HMA VPN'],
  [/iqiyi/i, 'iQIYI'], [/loklok/i, 'Loklok'], [/netflix/i, 'Netflix'], [/pics ?art|piscart/i, 'Picsart'],
  [/prime ?video/i, 'Prime Video'], [/spotify/i, 'Spotify'], [/vidio|^vd /i, 'Vidio'], [/viki/i, 'Viki'], [/\bviu\b/i, 'Viu'],
  [/we ?tv/i, 'WeTV'], [/wink/i, 'Wink'], [/youtube/i, 'YouTube'], [/zoom/i, 'Zoom'],
];
function appName(name) {
  const known = APPS.find(([pattern]) => pattern.test(name));
  if (known) return known[1];
  // Aplikasi baru: ambil kata sebelum keterangan paket, misalnya "Notion Pro 1 Bulan" menjadi "Notion"
  const lead = name.split(/\s+(?:-|\d|pro\b|plus\b|prem|vip\b|shar|priv|invit|akun\b)/i)[0].trim();
  return (lead || 'Lainnya').slice(0, 80);
}

// Paket yang meminta kata sandi akun pembeli atau catatan khusus. Toko hanya mengirim email, jadi paket ini tidak bisa dipenuhi.
const NEEDS_MORE = /akun dari (kalian|kamu)|(kirim|kasih|sertakan)[^.\n]{0,20}email\s*(\+|&|dan)\s*(pw|pass|sandi|kata sandi)|form catatan/i;
const canSell = (item) => item.id_produk && Number(item.harga) > 0 && Number(item.stok) > 0
  && categoryOf(item)
  && !NEEDS_MORE.test(`${item.nama_produk}\n${item.deskripsi ?? ''}`);

const productIdOf = (sku) => sku.slice(SKU_PREFIX.length);

/** Keterangan pemasok bisa berisi HTML. Toko hanya menampilkan teks. */
function plainText(html) {
  return String(html ?? '').slice(0, 20_000)
    .replace(/\r/g, '')
    .replace(/<br\s*\/?>|<\/(p|li|div)>/gi, '\n')
    .replace(/<[^>]*>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
    .slice(0, 2000) || null;
}

/**
 * Menyamakan katalog dengan stok PremiumKita: aplikasi premium dan e-book, satu-satunya kategori di API mereka.
 * Produk yang habis atau tidak bisa dipenuhi disembunyikan.
 * E-book baru masuk sebagai tersembunyi, karena admin perlu memastikan hak jual bukunya lebih dulu.
 * shop_active, buyer_product_status dan markup_price milik toko, jadi tidak ditimpa.
 */
export async function syncPremiumProducts() {
  const ready = await getReadyProducts();
  const items = ready.filter(canSell);
  const markup = await readPremiumMarkup();

  return withTransaction(async (client) => {
    for (const item of items) {
      await client.query(
        `INSERT INTO products (
           buyer_sku_code, product_name, category, brand, product_type, supplier,
           seller_name, base_price, markup_price, description, shop_active
         )
         VALUES ($1, $2, $3, $4, 'prepaid', $5, 'PremiumKita', $6, $7, $8, $9)
         ON CONFLICT (buyer_sku_code) DO UPDATE SET
           product_name = EXCLUDED.product_name,
           brand = EXCLUDED.brand,
           base_price = EXCLUDED.base_price,
           seller_product_status = TRUE,
           description = EXCLUDED.description,
           updated_at = NOW()`,
        [
          SKU_PREFIX + item.id_produk,
          String(item.nama_produk || item.id_produk).trim().replace(/\s+/g, ' ').slice(0, 180),
          categoryOf(item),
          categoryOf(item) === EBOOK ? EBOOK : appName(String(item.nama_produk || '')),
          PREMIUM,
          Number(item.harga),
          markup,
          plainText(item.deskripsi),
          categoryOf(item) !== EBOOK,
        ]
      );
    }
    const hidden = await client.query(
      `UPDATE products SET seller_product_status = FALSE, updated_at = NOW()
       WHERE supplier = $1 AND seller_product_status AND buyer_sku_code <> ALL($2::text[])
       RETURNING buyer_sku_code`,
      [PREMIUM, items.map((item) => SKU_PREFIX + item.id_produk)]
    );
    return { synced: items.length, skipped: ready.length - items.length, hidden: hidden.rows.length };
  });
}

/** Memperbarui stok dan harga satu produk, lalu mengembalikan jumlah stoknya. */
export async function refreshPremiumProduct(sku) {
  const { stock, price } = await getOffer(productIdOf(sku));
  await pool.query(
    `UPDATE products
     SET seller_product_status = $1, base_price = COALESCE($2, base_price), updated_at = NOW()
     WHERE buyer_sku_code = $3`,
    [stock > 0, stock > 0 ? price : null, sku]
  );
  return stock;
}

/** Hanya "sukses" yang disebut di dokumentasi. Status lain yang tidak dikenal dianggap belum selesai. */
function readOrder(order) {
  const raw = String(order.status_pesanan ?? '').toLowerCase();
  const sn = String(order.serial_number ?? order.sn ?? '').trim();
  let status = 'processing';
  // Tanpa data akun, pembeli belum menerima apa pun
  if (/^(sukses|success|berhasil|selesai)$/.test(raw) && sn && !/terkunci/i.test(sn)) status = 'success';
  if (/^(gagal|failed|batal|dibatalkan|ditolak|refund)$/.test(raw)) status = 'failed';
  return {
    status,
    payload: {
      sn: status === 'success' ? sn : null,
      message: status === 'failed' ? 'Pesanan dibatalkan oleh penyedia' : null,
    },
    raw: order,
  };
}

// Hasil contoh untuk mode uji, supaya alur toko bisa dicoba sampai selesai tanpa memotong saldo reseller
const TEST_RESULT = {
  status: 'success',
  payload: {
    sn: 'Kode contoh: MODE-UJI\nIni data contoh. Tidak ada produk sungguhan yang dibeli atau dikirim dalam mode uji.',
    message: 'Mode uji',
  },
  raw: { test: true },
};

const refuse = (message, offer) => ({ status: 'failed', payload: { message }, raw: { offer } });

/**
 * Memenuhi pesanan yang SUDAH dibayar. Melempar error bila hasilnya belum pasti.
 * PremiumKita tidak punya mode uji, jadi di mode development tidak ada yang dikirim ke sana.
 * Pada cek ulang, riwayat dilihat dulu. Pembelian baru hanya dikirim bila pesanan terbukti belum ada.
 */
export async function fulfilPremiumOrder(tx, { isRecheck }) {
  if (!isLive()) return TEST_RESULT;
  const productId = productIdOf(tx.buyer_sku_code);
  const offer = await getOffer(productId).catch((error) => error);

  if (isRecheck) {
    // Dibaca setelah stok. Bila stok terakhir habis oleh pesanan ini sendiri, pesanannya pasti sudah terlihat
    const { order, complete } = await findOrder(tx.ref_id, tx.paid_at);
    if (order) return readOrder(order);
    if (!complete) throw new Error('Pesanan tidak ada di 100 riwayat terakhir PremiumKita');
  }

  if (offer instanceof Error) throw offer;
  if (!offer.stock) return refuse('Stok habis di penyedia', offer);
  if (offer.price > Number(tx.max_cost)) return refuse('Harga di penyedia naik sebelum pesanan dikirim', offer);
  return readOrder(await placeOrder({ productId, refId: tx.ref_id, email: tx.customer_no }));
}
