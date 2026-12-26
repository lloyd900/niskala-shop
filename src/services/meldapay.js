// Client API MeldaPay (QRIS). Dokumentasi: https://meldapay.com/docs
import { createHmac } from 'node:crypto';
import { env } from '../config/env.js';
import { safeEqual } from '../utils/crypto.js';

const BASE_URL = 'https://meldapay.com';
const TIMEOUT_MS = 10_000;

/** Uang uji hanya boleh berpasangan dengan produk uji, dan uang nyata dengan produk nyata. */
export const isLive = () => env.mode === 'production';

/** Kunci uji MeldaPay selalu berawalan SBX_. */
export function isPaymentReady() {
  const { apiKey } = env.meldapay;
  return Boolean(apiKey) && apiKey.startsWith('SBX_') !== isLive();
}

const pause = (ms) => new Promise((done) => { setTimeout(done, ms); });
let line = Promise.resolve();
let waiting = 0;
/** MeldaPay hanya menerima 2 permintaan per detik dari satu server, jadi semuanya bergiliran. */
async function takeTurn(maxWaiting) {
  if (waiting >= maxWaiting) throw new Error('Antrean ke MeldaPay penuh');
  waiting += 1;
  const turn = line;
  line = turn.then(() => pause(env.meldapay.gapMs));
  await turn;
  waiting -= 1;
}

async function get(path, maxWaiting, isRetry = false) {
  await takeTurn(maxWaiting);
  const response = await fetch(BASE_URL + path, {
    headers: { 'X-API-Key': env.meldapay.apiKey },
    signal: AbortSignal.timeout(TIMEOUT_MS),
    redirect: 'error',
  });
  const data = await response.json().catch((error) => {
    if (error.name === 'TimeoutError') throw error;
    return null;
  });
  // Terlalu cepat dijawab HTTP 200 dengan success false, dan permintaannya pasti belum diproses
  if (response.ok && data?.success === false && !isRetry) {
    await pause(env.meldapay.gapMs * 2);
    return get(path, maxWaiting, true);
  }
  if (!response.ok || !data || data.success === false) {
    throw new Error(`MeldaPay HTTP ${response.status} ${String(data?.error ?? data?.message ?? '').slice(0, 200)}`.trim());
  }
  return data;
}

/** Membuat satu QRIS. Setiap panggilan menghasilkan tagihan baru, karena MeldaPay tidak mengenal nomor pesanan toko. */
export async function createQris(amount) {
  const bill = await get(`/api/v1/create/qris?amount=${amount}`, 20);
  if (bill.amount === amount && bill.total !== amount) {
    throw new Error('Biaya QRIS masih dibebankan ke pembeli. Di MeldaPay, menu Pengaturan, pilih Merchant sebagai penanggung biaya');
  }
  if (Boolean(bill.sandbox) === isLive()) throw new Error('Jenis uang dari MeldaPay tidak sesuai dengan mode toko');
  const valid = /^[\w-]{4,60}$/.test(bill.invoice_id) && bill.amount === amount
    && /^[\x20-\x7e]{20,600}$/.test(bill.qr_string) && Date.parse(bill.expired_at) > Date.now();
  if (!valid) throw new Error('Tagihan dari MeldaPay tidak lengkap atau nominalnya berbeda');
  return bill;
}

/** Status pending, paid, atau expired. Dilewati bila antrean sedang panjang, supaya pembuatan tagihan didahulukan. */
export const checkQris = (invoiceId) => get(`/api/v1/check/qris?invoice_id=${encodeURIComponent(invoiceId)}`, 5);

/** Halaman MeldaPay untuk menyimulasikan pembayaran. Hanya ada untuk tagihan uji. */
export const testPage = (invoiceId) => (isLive() ? undefined : `${BASE_URL}/payment/${encodeURIComponent(invoiceId)}`);

/** Header X-Signature: HMAC-SHA256 dari body mentah, dalam hex huruf kecil. */
export function verifyMeldaSignature(rawBody, header) {
  const secret = env.meldapay.webhookSecret;
  return Boolean(secret) && safeEqual(createHmac('sha256', secret).update(rawBody).digest('hex'), header);
}
