import { saveChat, saveFooter } from '../services/settingsService.js';
import {
  createEarlyAccessInvite, listEarlyAccess, removeEarlyAccessAccount, revokeEarlyAccessInvite,
} from '../services/earlyAccessService.js';
import { Hono } from 'hono';
import {
  listOrders, listProducts, readDashboard, savePremiumMarkup, saveWhatsapp, updateProduct,
} from '../services/adminService.js';
import { listIssues, listResolutions, resolveIssue } from '../services/issueService.js';
import { syncPremiumProducts } from '../services/premiumService.js';
import { syncProductsFromVipayment } from '../services/productService.js';
import { approveRefund, resetRefundTarget } from '../services/refundService.js';
import { closeAdminSession, hasAdminSession, isAdminReady, openAdminSession, tryAdminToken } from '../utils/adminSession.js';
import { PublicError, readBody } from '../utils/input.js';

import { audit, endTeam, legacyAllowed, teamActor } from '../utils/teamSession.js';
import { limitVisits } from '../utils/visitor.js';
import { staffAccess } from '../services/staffAccess.js';

export const adminRoute = new Hono();

adminRoute.use('*', async (c, next) => {
  c.header('Cache-Control', 'no-store');
  if (!isAdminReady()) {
    return c.json({ ok: false, error: 'Login admin belum dibuka. Ganti ADMIN_API_TOKEN di .env dengan token acak, lalu jalankan ulang server.' }, 503);
  }
  if (c.req.path !== '/api/admin/login' && !await hasAdminSession(c) && !await staffAccess(c)) {
    return c.json({ ok: false, error: 'Silakan masuk sebagai admin' }, 401);
  }
  const actor = c.get('actor');
  if (actor && c.req.method !== 'GET' && c.req.path !== '/api/admin/login') {
    await audit(actor,'Mulai '+c.req.method+' '+c.req.path);
  }
  await next();
  if (actor && c.req.path !== '/api/admin/login' && (c.req.method !== 'GET' || c.req.path.endsWith('/orders'))) {
    const label = c.req.path.endsWith('/sync') ? 'Sinkron' : c.req.method;
    await audit(actor,label+' '+c.req.path+' HTTP '+c.res.status).catch(()=>{});
  }
});

adminRoute.onError((error, c) => {
  if (error instanceof PublicError) return c.json({ ok: false, error: error.message }, error.status);
  console.error('Admin:', error.message);
  return c.json({ ok: false, error: 'Terjadi gangguan pada layanan admin' }, 500);
});

adminRoute.post('/login', limitVisits(20,15), async (c) => {
  if (!await legacyAllowed()) throw new PublicError('Gunakan login tim dengan password',403);
  const { token } = await readBody(c);
  const access = tryAdminToken(c, token);
  if (!access.ok) {
    await new Promise((done) => { setTimeout(done, 500); });
    return c.json({ ok: false, error: access.error }, access.status);
  }
  await openAdminSession(c);
  return c.json({ ok: true, data: {} });
});

adminRoute.post('/logout', async (c) => {
  const actor = await teamActor(c);
  if (actor) await endTeam(c,actor);
  else await closeAdminSession(c);
  return c.json({ ok: true, data: {} });
});

adminRoute.get('/dashboard', async (c) => c.json({ ok: true, data: await readDashboard() }));

adminRoute.get('/early-access', async (c) =>
  c.json({ ok: true, data: await listEarlyAccess() }));

adminRoute.post('/early-access/invites', async (c) => {
  const invite = await createEarlyAccessInvite((await readBody(c)).label);
  return c.json({ ok: true, data: invite }, 201);
});

adminRoute.delete('/early-access/accounts/:id', async (c) => {
  const id = Number(c.req.param('id'));
  if (!Number.isSafeInteger(id) || id < 1) throw new PublicError('Akun tester tidak valid');
  return c.json({ ok: true, data: await removeEarlyAccessAccount(id) });
});

adminRoute.delete('/early-access/invites/:id', async (c) => {
  const id = Number(c.req.param('id'));
  if (!Number.isSafeInteger(id) || id < 1) throw new PublicError('Undangan tidak valid');
  return c.json({ ok: true, data: await revokeEarlyAccessInvite(id) });
});

adminRoute.post('/chat', async (c) => {
  await saveChat(await readBody(c));
  return c.json({ ok: true, data: await readDashboard() });
});

adminRoute.post('/footer', async (c) => {
  await saveFooter(await readBody(c));
  return c.json({ ok: true, data: await readDashboard() });
});

adminRoute.post('/whatsapp', async (c) => {
  await saveWhatsapp((await readBody(c)).whatsapp);
  return c.json({ ok: true, data: await readDashboard() });
});

adminRoute.post('/premium/markup', async (c) =>
  c.json({ ok: true, data: await savePremiumMarkup((await readBody(c)).markup_price) }));

adminRoute.post('/premium/sync', async (c) => c.json({ ok: true, data: await syncPremiumProducts() }));
adminRoute.post('/vipayment/sync', async (c) => c.json({ ok: true, data: await syncProductsFromVipayment() }));

/** Pesanan bermasalah yang masih terbuka, atau dengan ?done=1 yang sudah diputuskan. */
adminRoute.get('/issues', async (c) => {
  const { done, offset } = c.req.query();
  return c.json({ ok: true, data: await (done ? listResolutions : listIssues)({ offset }) });
});

adminRoute.post('/issues', async (c) => {
  await resolveIssue(await readBody(c));
  return c.json({ ok: true, data: {} });
});

/** Mencari pesanan dari nomor invoice, tujuan, atau ID pembayaran yang dikirim pembeli. */
adminRoute.get('/orders', async c => {
  const mod = c.get('actor')?.role === 'mod';
  const query = c.req.query();
  const data = await listOrders(query,mod);
  if (mod) for (const order of data.items) {
    order.customer_no = '***' + order.customer_no.slice(-3);
    order.payment_ref = null;
  }
  return c.json({ok:true,data});
});

adminRoute.post('/refunds', async (c) => {
  if (c.get('actor')) throw new PublicError('Ajukan melalui menu Refund untuk diperiksa anggota lain.',403);
  await approveRefund(await readBody(c));
  return c.json({ ok: true, data: {} });
});

adminRoute.post('/refunds/reset', async (c) => {
  await resetRefundTarget(await readBody(c));
  return c.json({ ok: true, data: {} });
});

adminRoute.get('/products', async (c) => c.json({ ok: true, data: await listProducts(c.req.query()) }));

adminRoute.post('/products', async (c) => c.json({ ok: true, data: await updateProduct(await readBody(c)) }));
