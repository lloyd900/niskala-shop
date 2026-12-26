// Seluruh rute toko beserta perlindungan yang berlaku untuk semuanya. Dijalankan oleh server.js dan dipakai langsung oleh tes.
import { teamRoute } from './routes/team.js';
import { audit } from './utils/teamSession.js';
import { Hono } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { secureHeaders } from 'hono/secure-headers';
import { env } from './config/env.js';
import { accountRoute } from './routes/account.js';
import { adminRoute } from './routes/admin.js';
import { earlyAccessRoute } from './routes/earlyAccess.js';
import { ordersRoute } from './routes/orders.js';
import { pagesRoute } from './routes/pages.js';
import { productsRoute } from './routes/products.js';
import { shopRoute } from './routes/shop.js';
import { webhooksRoute } from './routes/webhooks.js';
import { PublicError } from './utils/input.js';
import { requireTester } from './services/earlyAccessService.js';

import { validateProduction } from './config/production.js';

validateProduction();

const SELF = "'self'";
const INLINE = "'unsafe-inline'";
const refuse = (c, error, status) => c.json({ ok: false, error }, status);

export const app = new Hono();

app.use(secureHeaders({
  // tawk.to hanya boleh dimuat sebagai frame chat. Skrip eksternal tidak dijalankan di halaman toko.
  contentSecurityPolicy: {
    defaultSrc: [SELF], scriptSrc: [SELF, INLINE], styleSrc: [SELF, INLINE], imgSrc: [SELF, 'data:'], fontSrc: [SELF, 'data:'],
    frameSrc: [SELF, 'https://tawk.to/chat/'],
    objectSrc: ["'none'"], baseUri: ["'none'"], formAction: [SELF], frameAncestors: ["'none'"],
  },
  xFrameOptions: 'DENY',
  strictTransportSecurity: env.appBaseUrl.startsWith('https://') && 'max-age=31536000',
}));

app.use('/api/*', async (c, next) => {
  c.header('Cache-Control', 'no-store');
  await next();
});

app.use('/api/*', bodyLimit({ maxSize: 100 * 1024, onError: (c) => refuse(c, 'Permintaan terlalu besar', 413) }));

app.use('/api/products', async (c, next) => {
  if (c.req.method !== 'GET' || c.req.path !== '/api/products') return next();
  return requireTester(c, next);
});
app.use('/api/shop/*', requireTester);
app.use('/api/shop', requireTester);
app.use('/api/orders/*', async (c, next) => env.adminOnly ? next() : requireTester(c, next));

// Situs lain tidak boleh mengirim formulir ke toko, misalnya untuk mengganti cookie pesanan pembeli
app.use('/api/*', async (c, next) => {
  const from = c.req.header('sec-fetch-site');
  if (from && !['GET', 'HEAD'].includes(c.req.method) && !['same-origin', 'none'].includes(from)) {
    return refuse(c, 'Permintaan dari situs lain ditolak', 403);
  }
  return next();
});

app.use('/api/orders/*', async (c, next) => {
  if (env.adminOnly) return refuse(c, 'Pemesanan dinonaktifkan dalam mode admin-only', 503);
  return next();
});
app.use('/api/webhooks/*', async (c, next) => {
  if (env.adminOnly) return refuse(c, 'Webhook dinonaktifkan dalam mode admin-only', 503);
  return next();
});

app.onError(async (error, c) => {
  if (error instanceof PublicError) return refuse(c, error.message, error.status);
  await audit(c.get('actor'),'HTTP 500 '+c.req.routePath).catch(()=>{});
  console.error(`${c.req.method} ${c.req.routePath}:`, error.message);
  return refuse(c, 'Terjadi gangguan. Coba lagi sebentar', 500);
});

app.get('/api/health', (c) =>
  c.json({
    ok: true,
    service: 'niskala-shop',
    app_mode: env.mode,
    admin_only: env.adminOnly,
    early_access: env.earlyAccess,
    vipayment_configured: Boolean(env.vipayment.apiId && env.vipayment.apiKey),
    timestamp: new Date().toISOString(),
  })
);

app.route('/api/products', productsRoute);
app.route('/api/account', accountRoute);
app.route('/api/orders', ordersRoute);
app.route('/api/webhooks', webhooksRoute);
app.route('/api/shop', shopRoute);
app.route('/api/team', teamRoute);
app.route('/api/admin', adminRoute);
app.route('/api/early-access', earlyAccessRoute);
app.all('/api/*', (c) => refuse(c, 'Alamat tidak dikenal', 404));

app.route('/', pagesRoute);

export default app;
