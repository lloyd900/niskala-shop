import { serve } from '@hono/node-server';
import { app } from './app.js';
import { env } from './config/env.js';
import { isLive, isPaymentReady } from './services/meldapay.js';
import { recheckPendingOrders } from './services/orderService.js';
import { checkPendingPayments } from './services/paymentService.js';
import { syncPremiumProducts } from './services/premiumService.js';
import { isPremiumKitaReady } from './services/premiumkita.js';
import { isAdminReady } from './utils/adminSession.js';

// Toko sungguhan tidak dibuka dengan pengaturan yang membahayakan uang atau data pembeli
if (isLive()) {
  const missing = [
    [env.appBaseUrl.startsWith('https://'), 'APP_BASE_URL harus alamat https toko'],
    [isAdminReady(), 'ADMIN_API_TOKEN harus token acak, minimal 20 huruf'],
    [isPaymentReady(), 'MELDAPAY_API_KEY harus kunci asli, bukan kunci uji SBX_'],
    [env.meldapay.webhookSecret, 'MELDAPAY_WEBHOOK_SECRET belum diisi'],
  ].filter(([ready]) => !ready);
  if (missing.length) {
    console.error(`Toko belum bisa dibuka dalam mode production. Perbaiki .env:\n${missing.map(([, text]) => `- ${text}`).join('\n')}`);
    process.exit(1);
  }
}

serve({ fetch: app.fetch, port: env.port }, (info) => {
  console.log(`Web PPOB berjalan di http://localhost:${info.port} (App mode: ${env.mode})`);
});

// Stok PremiumKita berubah cepat, jadi katalognya disamakan tiap 10 menit
let premiumSyncAt = 0;
async function syncPremium() {
  if (!isPremiumKitaReady() || Date.now() < premiumSyncAt) return;
  premiumSyncAt = Date.now() + 10 * 60_000;
  await syncPremiumProducts();
}

/** Menjalankan pekerjaan berurutan setiap menit. Putaran berikutnya dilewati bila yang ini belum selesai. */
function everyMinute(...jobs) {
  let running = false;
  async function run() {
    if (running) return;
    running = true;
    for (const job of jobs) {
      try {
        await job();
      } catch (error) {
        console.error(`${job.name} gagal:`, error.message);
      }
    }
    running = false;
  }
  run();
  setInterval(run, 60_000);
}

// Melanjutkan yang belum pasti, termasuk yang tertinggal saat server mati.
// Dipisah supaya pemasok yang lambat tidak menunda pengecekan uang masuk.
everyMinute(checkPendingPayments);
everyMinute(recheckPendingOrders, syncPremium);
