import { serve } from '@hono/node-server';
import { app } from './app.js';
import { env } from './config/env.js';
import { recheckPendingOrders } from './services/orderService.js';
import { checkPendingPayments } from './services/paymentService.js';
import { syncPremiumProducts } from './services/premiumService.js';
import { isPremiumKitaReady } from './services/premiumkita.js';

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
