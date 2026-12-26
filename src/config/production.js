import { env } from './env.js';
import { isLive, isPaymentReady } from '../services/meldapay.js';
import { isAdminReady } from '../utils/adminSession.js';

export function validateProduction() {
  if (!isLive()) return;
  const keys = [env.adminSessionSecret, env.customerSessionSecret];
  const ready = keys.every(key => key.length >= 32 && key !== env.adminApiToken) && new Set(keys).size === keys.length;
  if (!ready) throw new Error('Isi ADMIN_SESSION_SECRET dan CUSTOMER_SESSION_SECRET dengan kunci acak berbeda minimal 32 karakter, terpisah dari ADMIN_API_TOKEN');
  const missing = [
    [env.appBaseUrl.startsWith('https://'), 'APP_BASE_URL harus alamat https toko'],
    [isAdminReady(), 'ADMIN_API_TOKEN harus token acak, minimal 20 huruf'],
    [isPaymentReady(), 'MELDAPAY_API_KEY harus kunci asli, bukan kunci uji SBX_'],
    [env.meldapay.webhookSecret, 'MELDAPAY_WEBHOOK_SECRET belum diisi'],
  ].filter(([ready]) => !ready);
  if (missing.length) {
    console.error(`Toko belum bisa dibuka dalam mode production. Perbaiki .env:\n${missing.map(([, text]) => `- ${text}`).join('\n')}`);
    throw new Error('Konfigurasi produksi belum lengkap');
  }
}
