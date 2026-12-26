// Client API PremiumKita (aplikasi premium dan e-book). Dokumentasi: https://premiumkita.com/docs/api
// PremiumKita tidak punya mode uji: setiap order yang berhasil memotong saldo reseller.
import { env } from '../config/env.js';

const API_URL = 'https://premiumkita.com/app/';
const READ_TIMEOUT_MS = 15_000;
// Bersama cek stok harus lebih pendek dari jeda cek ulang pertama di orderService.js
const ORDER_TIMEOUT_MS = 45_000;
const HISTORY_LIMIT = 100;
const HALF_DAY = 12 * 3_600_000;
// PremiumKita menolak permintaan baca yang berjarak kurang dari sekitar 1 detik
const RATE_LIMIT_WAIT_MS = 1_500;

export const isPremiumKitaReady = () => Boolean(env.premiumkita.idUser && env.premiumkita.keyUser);

async function post(koneksi, params = {}, timeout = READ_TIMEOUT_MS, isRetry = false) {
  if (!isPremiumKitaReady()) {
    throw new Error('Kredensial PremiumKita (PREMIUMKITA_ID_USER / PREMIUMKITA_KEY_USER) belum diatur di .env');
  }
  const response = await fetch(API_URL, {
    method: 'POST',
    body: new URLSearchParams({
      koneksi,
      id_user: env.premiumkita.idUser,
      key_user: env.premiumkita.keyUser,
      ...params,
    }),
    signal: AbortSignal.timeout(timeout),
    redirect: 'error',
  });
  // Order tidak diulang di sini. Pengulangannya diatur cek ulang pesanan
  if (response.status === 429 && koneksi !== 'order' && !isRetry) {
    await new Promise((done) => { setTimeout(done, RATE_LIMIT_WAIT_MS); });
    return post(koneksi, params, timeout, true);
  }
  const data = await response.json();
  if (!response.ok || data?.status === 'error') {
    const reason = [data?.error_code, data?.message].filter(Boolean).join(': ').slice(0, 200);
    throw new Error(`PremiumKita HTTP ${response.status} ${reason}`);
  }
  return data;
}

function assertList(value) {
  if (!Array.isArray(value)) throw new Error('Jawaban PremiumKita tidak dikenal');
  return value;
}

/** Produk yang stoknya ada, dengan harga reseller. */
export async function getReadyProducts() {
  const groups = assertList((await post('get_ready_product'))?.data);
  return groups.flatMap((group) => assertList(group.produk).map((item) => ({ ...item, nama_kategori: group.nama_kategori })));
}

/** Stok dan harga saat ini untuk satu produk. Jawaban kosong berarti stok habis. */
export async function getOffer(productId) {
  const rows = assertList(await post('get_stok_by_id', { id_produk: productId }))
    .filter((row) => String(row.id_produk) === String(productId));
  const stock = Math.max(0, ...rows.map((row) => Number(row.stok) || 0));
  const price = Number(rows[0]?.harga);
  if (stock > 0 && !(price > 0)) throw new Error('Harga PremiumKita tidak terbaca');
  return { stock, price };
}

/** Membeli satu produk. Pengulangan dengan ref_id yang sama tidak memotong saldo lagi. */
export async function placeOrder({ productId, refId, email }) {
  const { data } = await post('order', { id_produk: productId, ref_id: refId, email }, ORDER_TIMEOUT_MS);
  if (data?.ref_id !== refId) throw new Error('Jawaban order PremiumKita tidak cocok dengan pesanan');
  return data;
}

/**
 * Mencari pesanan di riwayat tanpa membeli apa pun.
 * complete: riwayat mencakup seluruh waktu sejak `since`, sehingga pesanan yang tidak ada memang belum dibuat.
 */
export async function findOrder(refId, since) {
  const rows = assertList(await post('get_riwayat', { limit: HISTORY_LIMIT }));
  // Zona waktu riwayat tidak didokumentasikan, jadi diberi kelonggaran setengah hari
  const oldest = Math.min(...rows.map((row) => Date.parse(`${String(row.tanggal_pesanan).replace(' ', 'T')}+07:00`)));
  return {
    order: rows.find((row) => row.ref_id === refId) || null,
    complete: rows.length < HISTORY_LIMIT || oldest < since.getTime() - HALF_DAY,
  };
}
