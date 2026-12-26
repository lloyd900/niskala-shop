import { pool } from '../config/db.js';
import { resellerDiscount } from '../services/teamControls.js';
import { currentAccount } from '../services/accountService.js';
import { Hono } from 'hono';
import { cekSaldoVipayment } from '../services/vipayment.js';
import { syncPremiumProducts } from '../services/premiumService.js';
import {
  listActiveProducts,
  syncProductsFromVipayment,
} from '../services/productService.js';
import { legacyAllowed } from '../utils/teamSession.js';
import { limitVisits } from '../utils/visitor.js';
import { tryAdminToken } from '../utils/adminSession.js';

export const productsRoute = new Hono();

const adminOnly = async (c, next) => {
  if (!await legacyAllowed()) return c.json({ok:false,error:'Gunakan dashboard Owner'},403);
  const access = tryAdminToken(c, c.req.header('x-admin-token'));
  return access.ok ? next() : c.json({ ok: false, error: access.error }, access.status);
};
productsRoute.use('/sync/*',limitVisits(20,15));
productsRoute.use('/balance/*',limitVisits(20,15));
const report = (job) => async (c) => {
  try {
    return c.json({ ok: true, data: await job() });
  } catch (error) {
    return c.json({ ok: false, error: 'Layanan pemasok bermasalah' }, 500);
  }
};

productsRoute.get('/', async (c) => {
  const { type, category, search, offset } = c.req.query();
  const account=await currentAccount(c);
  const discount=account?.role==='reseller'?await resellerDiscount(pool,account.id):0;
  const products = await listActiveProducts({ type, category, search, offset },discount);
  return c.json({ ok: true, count: products.length, data: products });
});

productsRoute.post('/sync/vipayment', adminOnly, report(syncProductsFromVipayment));
productsRoute.post('/sync/premium', adminOnly, report(syncPremiumProducts));
productsRoute.get('/balance/vipayment', adminOnly, report(async () => {
  const result = await cekSaldoVipayment();
  return result.data || result;
}));
