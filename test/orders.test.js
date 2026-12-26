import { afterEach, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { env, OWNER, demo, pay, pulsa, row, service, supplier, visitor, webhook } from './support/shop.js';

const originalMode = env.mode;
beforeEach(() => { env.mode = 'production'; });
afterEach(() => { env.mode = originalMode; });

test('celah 1: order direct tidak dikirim sebelum dibayar', async () => {
  const buyer = visitor();
  const order = await buyer('/prepaid', { ...pulsa, payment_method: 'direct' });
  assert.equal(order.status, 201);
  assert.equal(supplier.sent.length, 0, 'produk terkirim tanpa pembayaran');
  assert.equal(order.json.data.status, 'unpaid');
});

test('celah 1: pembayaran sah mengirim tepat satu kali', async () => {
  const buyer = visitor();
  const ref = (await buyer('/prepaid', pulsa)).json.data.ref_id;
  const paid = { paymentRef: 'pay_1', amount: 21000 };
  await Promise.all([pay(ref, paid), pay(ref, paid)]);
  await pay(ref, paid);
  assert.equal(supplier.sent.length, 1);
  assert.equal(supplier.sent[0].service, pulsa.buyer_sku_code);
  const seen = (await buyer(`/${ref}`)).json.data;
  assert.equal(seen.status, 'success');
  assert.equal(seen.sn, 'TOKEN-RAHASIA');
});

test('celah 1: pembayaran tidak cocok, tanpa bukti atau dipakai ulang ditolak', async () => {
  const buyer = visitor();
  const a = (await buyer('/prepaid', pulsa)).json.data.ref_id;
  const b = (await buyer('/prepaid', pulsa)).json.data.ref_id;
  await assert.rejects(pay(a), /paymentRef/);
  await assert.rejects(pay(a, { paymentRef: 'pay_1' }), /Nominal/);
  await assert.rejects(pay(a, { paymentRef: 'pay_1', amount: 20000 }), /Nominal/);
  assert.equal(supplier.sent.length, 0);
  await pay(a, { paymentRef: 'pay_1', amount: 21000 });
  await assert.rejects(pay(b, { paymentRef: 'pay_1', amount: 21000 }));
  await assert.rejects(pay(a, { paymentRef: 'pay_lain', amount: 21000 }), /pembayaran ganda/);
  assert.equal(supplier.sent.length, 1);
  assert.equal((await row(b)).status, 'unpaid');
});

test('celah 1: webhook VIPayment tidak bisa menyukseskan pesanan yang belum dibayar', async () => {
  const ref = (await visitor()('/prepaid', pulsa)).json.data.ref_id;
  const res = await webhook({ ref_id: ref, status: 'Sukses', sn: 'X' });
  assert.equal(res.status, 200);
  assert.equal((await row(ref)).status, 'unpaid');
});

test('celah 2: saldo tidak bisa dipakai lewat user_id di body', async () => {
  const { id } = await demo();
  const attacker = visitor();
  const buy = await attacker('/prepaid', { ...pulsa, user_id: id, payment_method: 'wallet' });
  assert.equal((await demo()).balance, '250000.00', 'saldo orang lain terpotong');
  assert.equal(buy.status, 403);
  const direct = (await attacker('/prepaid', { ...pulsa, user_id: id })).json.data;
  assert.equal((await row(direct.ref_id)).user_id, null);
  assert.equal((await demo()).balance, '250000.00');
  assert.equal(supplier.sent.length, 0);
});

test('celah 3: invoice hanya terbuka untuk sesi pemesan', async () => {
  const buyer = visitor();
  const order = await buyer('/prepaid', pulsa);
  const ref = order.json.data.ref_id;
  assert.match(order.set, /^ppob_sid=.+HttpOnly/);
  await pay(ref, { paymentRef: 'pay_1', amount: 21000 });
  assert.equal((await buyer(`/${ref}`)).json.data.sn, 'TOKEN-RAHASIA');

  const stranger = visitor();
  const noSession = await stranger(`/${ref}`);
  await stranger('/prepaid', pulsa);
  const otherSession = await stranger(`/${ref}`);
  const missing = await stranger('/PRE-TIDAK-ADA');
  for (const res of [noSession, otherSession]) {
    assert.equal(res.status, 404, 'invoice orang lain terbuka');
    assert.deepEqual(res.json, missing.json);
  }
});

test('celah 3: mengirim ulang ref_id orang lain tidak membocorkan pesanannya', async () => {
  const buyer = visitor();
  const first = await buyer('/prepaid', { ...pulsa, ref_id: 'PRE-MYIABCDE-0123456789AB' });
  assert.equal((await buyer('/prepaid', { ...pulsa, ref_id: 'PRE-MYIABCDE-0123456789AB' })).json.data.ref_id, first.json.data.ref_id);
  const res = await visitor()('/prepaid', { buyer_sku_code: 'tsel20', customer_no: '089999999999', ref_id: 'PRE-MYIABCDE-0123456789AB' });
  assert.equal(res.status, 400);
  assert.equal(res.json.data, undefined);
});

test('celah 3: modal dan data internal tidak ikut dikirim ke browser', async () => {
  const { json } = await visitor()('/prepaid', pulsa);
  for (const key of ['base_price', 'provider_response', 'inquiry_payload', 'owner_hash', 'payment_ref', 'user_id', 'id']) {
    assert.ok(!(key in json.data), key);
  }
});

test('debit saldo internal tetap satu kali dan kembali bila gagal', async () => {
  const { id } = await demo();
  const order = { buyerSkuCode: 'tsel20', customerNo: '081200000000', ownerHash: OWNER, userId: id, paymentMethod: 'wallet' };
  await service.createPrepaidOrder({ ...order, clientRefId: 'PRE-MYIABCDE-00000000000A' });
  await service.createPrepaidOrder({ ...order, clientRefId: 'PRE-MYIABCDE-00000000000A' });
  assert.equal((await demo()).balance, '229000.00');
  assert.equal(supplier.sent.length, 1);
  supplier.reply = { status: 'Gagal' };
  assert.equal((await service.createPrepaidOrder({ ...order, clientRefId: 'PRE-MYIABCDE-00000000000B' })).status, 'refunded');
  assert.equal((await demo()).balance, '229000.00');
});
