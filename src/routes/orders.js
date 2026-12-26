import { Hono } from 'hono';
import {
  createPrepaidOrder,
  getTransactionByRefId,
} from '../services/orderService.js';
import { readOpenPayment, startPayment } from '../services/paymentService.js';
import { readRefund, saveRefundTarget } from '../services/refundService.js';
import { PublicError, readBody } from '../utils/input.js';
import { ensureOwner, readOwner } from '../utils/session.js';
import { limitVisits } from '../utils/visitor.js';
import { currentAccount } from '../services/accountService.js';

export const ordersRoute = new Hono();

// Modal, payload pemasok dan data kepemilikan tidak ikut dikirim ke browser
const PUBLIC_FIELDS = [
  'ref_id', 'buyer_sku_code', 'product_name', 'category', 'brand', 'product_type',
  'customer_no', 'customer_name', 'sell_price', 'payment_method', 'status', 'sn',
  'provider_message', 'paid_at', 'created_at', 'updated_at',
];
const publicView = (tx) => Object.fromEntries(
  PUBLIC_FIELDS.filter((key) => key in tx).map((key) => [key, tx[key]])
);

/** Produk dan tujuan pesanan dari isi permintaan. */
async function readOrder(c) {
  const { buyer_sku_code: sku, customer_no: target, payment_method: method, ref_id: ref } = await readBody(c);
  if (!sku || !target) throw new PublicError('buyer_sku_code dan customer_no wajib diisi');
  assertNoWallet(method);
  return { buyerSkuCode: String(sku).trim(), customerNo: String(target).trim(), clientRefId: ref ? String(ref).trim() : null };
}
function assertNoWallet(method) {
  if (method === 'wallet') throw new PublicError('Pembayaran saldo belum tersedia. Fitur ini menunggu login reseller dan PIN.', 403);
}

ordersRoute.use('*', async (c, next) => {
  c.header('Cache-Control', 'no-store');
  await next();
});

ordersRoute.post('/prepaid', limitVisits(30, 10), async (c) => {
  const order = await readOrder(c);
  const account = await currentAccount(c);
  return c.json({ ok: true, data: publicView(await createPrepaidOrder({
    ...order,
    ownerHash: ensureOwner(c),
    userId: account?.id ?? null,
  })) }, 201);
});

ordersRoute.post('/:refId/payment', limitVisits(30, 10), async (c) => {
  const account = await currentAccount(c);
  const payment = await startPayment({
    refId: c.req.param('refId'),
    ownerHash: readOwner(c),
    userId: account?.id ?? null,
  });
  return c.json({ ok: true, data: payment });
});

/** Pembeli mengisi rekening tujuan untuk dana yang harus dikembalikan. */
ordersRoute.post('/:refId/refund', limitVisits(10, 10), async (c) => {
  const { bank, account, holder } = await readBody(c);
  const refId = c.req.param('refId');
  const member = await currentAccount(c);
  await saveRefundTarget({ refId, ownerHash: readOwner(c), userId: member?.id ?? null, bank, account, holder });
  return c.json({ ok: true, data: await readRefund(refId) });
});

ordersRoute.get('/:refId', async (c) => {
  const owner = readOwner(c);
  const account = await currentAccount(c);
  const userId = account?.id ?? null;
  const refId = c.req.param('refId');
  let tx = await getTransactionByRefId(refId, owner, userId);
  let payment = null;
  if (tx?.status === 'unpaid') {
    payment = await readOpenPayment(refId);
    tx = await getTransactionByRefId(refId, owner, userId);
  }
  // Respons sama untuk invoice yang tidak ada dan invoice milik orang lain
  if (!tx) throw new PublicError('Transaksi tidak ditemukan', 404);
  return c.json({ ok: true, data: { ...publicView(tx), payment, refund: tx.paid_at ? await readRefund(refId) : null } });
});
