// Hasil pemasok yang terlambat, hilang, bertentangan, atau lebih mahal dari batas modal.
import { beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { env, OWNER, app, demo, pay, pulsa, query, row, service, supplier, visitor, webhook } from './support/shop.js';

beforeEach(() => { env.mode = 'production'; });
const timeout = () => { throw new DOMException('Terlalu lama', 'TimeoutError'); };
const paid = { paymentRef: 'pay_1', amount: 21000 };
const newOrder = async (body = pulsa) => (await visitor()('/prepaid', body)).json.data.ref_id;
const buyWithWallet = async (ref) => service.createPrepaidOrder({
  buyerSkuCode: 'tsel20', customerNo: '081200000000', ownerHash: OWNER,
  userId: (await demo()).id, paymentMethod: 'wallet', clientRefId: ref,
});
/** Majukan waktu pesanan, seolah sekian menit sudah lewat. */
const age = (minutes) => query(
  `UPDATE transactions SET paid_at = paid_at - $1 * INTERVAL '1 minute',
     next_check_at = next_check_at - $1 * INTERVAL '1 minute'`, [minutes]);

test('status akhir: respons Pending yang terlambat tidak menimpa webhook Sukses', async () => {
  const ref = await newOrder();
  supplier.reply = { status: 'Pending' };
  await pay(ref, paid);
  await webhook({ ref_id: ref, status: 'Sukses', sn: 'SN-1' });
  await webhook({ ref_id: ref, status: 'Pending' });
  assert.equal((await row(ref)).status, 'success', 'status akhir tertimpa');
  assert.equal((await row(ref)).sn, 'SN-1');
});

test('status akhir: hasil bertentangan tidak mengubah dana, tetapi ditandai', async () => {
  supplier.reply = { status: 'Gagal' };
  await buyWithWallet('PRE-MYIABCDE-00000000000A');
  await webhook({ ref_id: 'PRE-MYIABCDE-00000000000A', status: 'Sukses' });
  const tx = await row('PRE-MYIABCDE-00000000000A');
  assert.equal(tx.status, 'refunded', 'status akhir tertimpa');
  assert.ok(tx.review_at);
  assert.equal((await demo()).balance, '250000.00');
});

test('status akhir: webhook lama tidak menghidupkan pesanan gagal', async () => {
  const ref = await newOrder();
  supplier.reply = { status: 'Gagal', rc: '54' };
  await pay(ref, paid);
  for (const status of ['Pending', 'Sukses']) {
    await webhook({ ref_id: ref, status });
    assert.equal((await row(ref)).status, 'failed');
  }
});

test('VIPayment: cek status dengan trxid tanpa membeli dua kali', async () => {
  const ref = await newOrder();
  supplier.reply = { status: 'Pending' };
  assert.equal((await pay(ref, paid)).status, 'processing');
  assert.equal(await service.recheckPendingOrders(), 0, 'belum waktunya dicek');

  supplier.reply = { status: 'Sukses', sn: 'SN-1' };
  await age(3);
  assert.equal(await service.recheckPendingOrders(), 1);
  const tx = await row(ref);
  assert.equal(tx.status, 'success');
  assert.equal(tx.next_check_at, null);
  assert.deepEqual(supplier.sent.map(s=>s.type), ['order','status']);
  assert.equal(supplier.sent[1].trxid, 'VP1');
  await age(500);
  assert.equal(await service.recheckPendingOrders(), 0);
});

test('saldo saat menunggu status: tidak ada debit kedua dan tidak ada refund sebelum pasti', async () => {
  supplier.reply = { status: 'Pending' };
  assert.equal((await buyWithWallet('PRE-MYIABCDE-00000000000A')).status, 'processing');
  assert.equal((await demo()).balance, '229000.00');

  supplier.reply = { status: 'Gagal', rc: '02' };
  await age(200);
  await service.recheckPendingOrders();
  await webhook({ ref_id: 'PRE-MYIABCDE-00000000000A', status: 'Gagal', rc: '02' });
  assert.equal((await row('PRE-MYIABCDE-00000000000A')).status, 'refunded');
  assert.equal((await demo()).balance, '250000.00');
});

test('timeout: ditandai setelah 15 menit dan berhenti setelah jadwal habis tanpa refund', async () => {
  const ref = await newOrder();
  supplier.reply = { status: 'Pending', rc: '03' };
  await pay(ref, paid);
  await age(3);
  await service.recheckPendingOrders();
  assert.equal((await row(ref)).review_at, null);
  let checks = 1;
  for (let i = 0; i < 12; i += 1) {
    await age(61);
    checks += await service.recheckPendingOrders();
  }
  const tx = await row(ref);
  assert.equal(checks, 7);
  assert.equal(tx.status, 'processing');
  assert.ok(tx.review_at);

  await webhook({ ref_id: ref, status: 'Sukses', sn: 'SN-AKHIR' });
  assert.equal((await row(ref)).status, 'success');
  assert.equal((await row(ref)).review_at, null);
});

test('cek ulang tidak pernah mengirim pesanan yang belum dibayar atau data lama', async () => {
  const unpaid = await newOrder();
  const legacy = await newOrder();
  await query(`UPDATE transactions SET next_check_at = NOW() - INTERVAL '1 day' WHERE ref_id = $1`, [unpaid]);
  await query(`UPDATE transactions SET status = 'processing' WHERE ref_id = $1`, [legacy]);
  assert.equal(await service.recheckPendingOrders(), 0);
  assert.equal(supplier.sent.length, 0);
});

test('VIPayment: penolakan pemasok menandai dana pelanggan untuk dikembalikan', async () => {
  const ref = await newOrder();
  supplier.reply = { status: 'Gagal', rc: '69' };
  await pay(ref, paid);
  const tx = await row(ref);
  assert.equal(tx.status, 'failed');
  assert.ok(tx.review_at);
});

test('katalog publik tidak memuat modal dan margin', async () => {
  const { data } = await (await app.request('/api/products')).json();
  assert.equal(data.length, 2);
  for (const item of data) {
    assert.ok(!('base_price' in item), 'modal terlihat publik');
    assert.ok(!('markup_price' in item));
    assert.ok(item.sell_price);
  }
});

test('timeout tanpa trxid tidak memicu pembelian kedua', async () => {
  supplier.reply = timeout;
  const ref = await newOrder();
  await pay(ref, paid);
  await age(3);
  await service.recheckPendingOrders();
  assert.equal(supplier.sent.length, 1);
  assert.equal((await row(ref)).status, 'processing');
});

test('pemasok lama tidak menerima pembayaran atau pesanan baru', async () => {
  env.mode = 'development';
  const buyer = visitor();
  const ref = (await buyer('/prepaid', pulsa)).json.data.ref_id;
  await query("UPDATE transactions SET supplier = 'legacy' WHERE ref_id = $1", [ref]);
  await query("UPDATE products SET supplier = 'legacy' WHERE buyer_sku_code = 'tsel20'");
  assert.equal((await buyer('/prepaid', pulsa)).status, 400);
  assert.equal((await buyer('/' + ref + '/payment', {})).status, 409);
  await assert.rejects(pay(ref, paid), /Pemasok tidak aktif/);
  assert.equal(supplier.sent.length, 0);
});
