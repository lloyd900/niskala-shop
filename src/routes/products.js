import { Hono } from 'hono';
import { cekSaldoVipayment } from '../services/vipayment.js';
import { syncPremiumProducts } from '../services/premiumService.js';
import {
  listActiveProducts,
  syncProductsFromVipayment,
} from '../services/productService.js';
import { tryAdminToken } from '../utils/adminSession.js';

export const productsRoute = new Hono();

const adminOnly = async (c, next) => {
  const access = tryAdminToken(c, c.req.header('x-admin-token'));
  return access.ok ? next() : c.json({ ok: false, error: access.error }, access.status);
};
/** Admin perlu melihat penyebab kegagalan yang sebenarnya. */
const report = (job) => async (c) => {
  try {
    return c.json({ ok: true, data: await job() });
  } catch (error) {
    return c.json({ ok: false, error: error.message }, 500);
  }
};

productsRoute.get('/', async (c) => {
  const { type, category, search, offset } = c.req.query();
  const products = await listActiveProducts({ type, category, search, offset });
  return c.json({ ok: true, count: products.length, data: products });
});

productsRoute.post('/sync/vipayment', adminOnly, report(syncProductsFromVipayment));
productsRoute.post('/sync/premium', adminOnly, report(syncPremiumProducts));
productsRoute.get('/balance/vipayment', adminOnly, report(async () => {
  const result = await cekSaldoVipayment();
  return result.data || result;
}));
