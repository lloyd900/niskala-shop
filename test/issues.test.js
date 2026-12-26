// Daftar pesanan bermasalah: siapa yang perlu dikembalikan uangnya, dan keputusan admin yang tercatat sekali.
import { beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { app, bills, env, gateway, paidWebhook, pay, pulsa, query, row, service, supplier, visitor, webhook } from './support/shop.js';

let cookie;
async function admin(path, body, auth = cookie) {
  const res = await app.request(`/api/admin${path}`, {
    headers: { cookie: auth }, ...(body && { method: 'POST', body: JSON.stringify(body) }) });
  return { status: res.status, set: res.headers.getSetCookie()[0], ...(await res.json()) };
}
beforeEach(async () => {
  env.mode = 'production';
  cookie = (await admin('/login', { token: env.adminApiToken }, '')).set.split(';')[0];
});
const issues = async () => (await admin('/issues')).data.items;
const settle = (issue, action, extra) => admin('/issues', { type: issue.type, id: issue.id, seen: issue.version, action, note: 'BCA 24 Des ref 123', ...extra });

async function newOrder() {
  const buyer = visitor();
  const ref = (await buyer('/prepaid', pulsa)).json.data.ref_id;
  return { ref, status: async () => (await buyer(`/${ref}`)).json.data.status };
}
async function failedOrder() {
  const order = await newOrder();
  supplier.reply = { status: 'Gagal', rc: '54', message: 'Nomor Tujuan Salah' };
  await pay(order.ref, { paymentRef: `bayar-${order.ref}`, amount: 21000 });
  return order;
}

test('daftar dan keputusan tertutup tanpa login', async () => {
  const { ref } = await failedOrder();
  const [issue] = await issues();
  for (const bad of ['', 'ppob_admin=1.palsu']) {
    assert.equal((await admin('/issues', undefined, bad)).status, 401);
    assert.equal((await admin('/issues?done=1', undefined, bad)).status, 401);
    assert.equal((await admin('/issues', { type: 'order', id: ref, action: 'refunded', note: 'coba', seen: issue.version }, bad)).status, 401);
  }
  assert.equal((await row(ref)).status, 'failed');
});

test('dibayar tetapi gagal: tampil sampai pengembalian dicatat, tepat satu kali', async () => {
  const { ref, status } = await failedOrder();
  const [issue, ...others] = await issues();
  assert.equal(others.length, 0);
  assert.deepEqual([issue.ref_id, issue.kind, issue.amount, issue.reason, issue.payment_ref, issue.customer_no],
    [ref, 'refund', 21000, 'Nomor Tujuan Salah', `bayar-${ref}`, '081200000000']);
  for (const note of ['', '  ', 'ab', 'x'.repeat(301), null, 123]) assert.equal((await settle(issue, 'refunded', { note })).status, 400);
  for (const action of ['dismissed', 'hapus', undefined, '__proto__']) assert.equal((await settle(issue, action)).status, 400);
  assert.equal(await status(), 'failed');

  const sent = [supplier.sent.length, gateway.calls.length];
  const twice = await Promise.all([settle(issue, 'refunded'), settle(issue, 'refunded')]);
  assert.deepEqual(twice.map((r) => r.status).sort(), [200, 400]);
  assert.equal(await status(), 'refunded');
  assert.deepEqual(await issues(), []);
  assert.deepEqual([supplier.sent.length, gateway.calls.length], sent, 'keputusan admin menghubungi pihak luar');
  const { total, items } = (await admin('/issues?done=1')).data;
  assert.equal(total, 1);
  assert.deepEqual([items[0].ref_id, items[0].action, items[0].amount, items[0].note], [ref, 'refunded', 21000, 'BCA 24 Des ref 123']);
});

test('belum pasti: tidak bisa diputuskan selama masih dicek otomatis', async () => {
  const { ref, status } = await newOrder();
  supplier.reply = () => { throw new DOMException('Terlalu lama', 'TimeoutError'); };
  await pay(ref, { paymentRef: 'bayar-1', amount: 21000 });
  assert.deepEqual(await issues(), [], 'pesanan yang baru dikirim belum bermasalah');
  await query(`UPDATE transactions SET paid_at = NOW() - INTERVAL '20 minutes', next_check_at = NOW()`);
  await service.recheckPendingOrders();
  let [issue] = await issues();
  assert.deepEqual([issue.kind, issue.actions], ['waiting', []]);
  assert.ok(issue.next_check_at);
  for (const action of ['refunded', 'delivered', 'dismissed']) assert.equal((await settle(issue, action)).status, 400);

  await query('UPDATE transactions SET next_check_at = NULL');
  [issue] = await issues();
  assert.equal(issue.kind, 'unsure');
  assert.equal((await settle(issue, 'delivered')).status, 200);
  assert.equal(await status(), 'success');
});

test('hasil bertentangan: diberi peringatan, dan keputusan dari layar lama ditolak', async () => {
  const { ref, status } = await failedOrder();
  const [old] = await issues();
  await new Promise((done) => { setTimeout(done, 5); });
  await webhook({ ref_id: ref, status: 'Sukses', sn: 'SN-SUSULAN' });
  const refused = await settle(old, 'refunded');
  assert.equal(refused.status, 400);
  assert.match(refused.error, /kabar baru/);
  const [issue] = await issues();
  assert.equal(issue.kind, 'conflict');
  assert.equal(issue.reason, 'Tercatat gagal, lalu pemasok melaporkan berhasil');
  assert.equal((await settle(issue, 'delivered')).status, 200);
  assert.equal(await status(), 'success');

  // Pemasok melaporkan sebaliknya setelah selesai: muncul lagi
  await webhook({ ref_id: ref, status: 'Gagal' });
  const [again] = await issues();
  assert.deepEqual([again.kind, again.reason], ['conflict', 'Tercatat berhasil, lalu pemasok melaporkan gagal']);
  assert.equal((await settle(again, 'refunded')).status, 200);

  // Produk ternyata terkirim setelah dana dikembalikan: tidak boleh dikembalikan dua kali
  await webhook({ ref_id: ref, status: 'Sukses' });
  const [late] = await issues();
  assert.deepEqual([late.kind, late.actions], ['check', ['dismissed']]);
  assert.equal((await settle(late, 'refunded')).status, 400);
  assert.equal((await settle(late, 'dismissed')).status, 200);
  assert.equal(await status(), 'refunded');
  assert.equal((await admin('/issues?done=1')).data.total, 3);
});

test('uang yang masuk dua kali dan data MeldaPay yang tidak cocok', async () => {
  env.mode = 'development';
  const buyer = visitor();
  const ref = (await buyer('/prepaid', pulsa)).json.data.ref_id;
  const open = async () => { await buyer(`/${ref}/payment`, {}); return (await bills(ref)).at(-1); };
  const first = await open();
  await paidWebhook(first, { amount: 1 });
  const [odd] = await issues();
  assert.deepEqual([odd.type, odd.kind, odd.actions], ['payment', 'check', ['dismissed']]);
  assert.equal((await settle(odd, 'dismissed')).status, 200);

  first.status = 'expired';
  await query(`UPDATE payments SET expires_at = NOW() - INTERVAL '1 minute'`);
  await paidWebhook(await open());
  for (let i = 0; i < 100 && (await row(ref)).status !== 'success'; i += 1) await new Promise((done) => { setTimeout(done, 10); });
  assert.equal((await buyer(`/${ref}`)).json.data.refund, null);
  await paidWebhook(first);
  const [extra, ...others] = await issues();
  assert.equal(others.length, 0);
  assert.deepEqual([extra.kind, extra.amount, extra.payment_ref, extra.livemode], ['extra', 21000, first.invoice_id, false]);
  assert.equal((await buyer(`/${ref}`)).json.data.refund.due, 21000);
  assert.equal((await settle(extra, 'refunded')).status, 200);
  assert.equal((await row(ref)).status, 'success', 'pesanan yang sah ikut berubah');
  assert.deepEqual(await issues(), []);
  // Webhook yang sama dikirim ulang tidak memunculkannya lagi
  await paidWebhook(first);
  assert.deepEqual(await issues(), []);
});

test('daftar tidak memuat data rahasia, terlama lebih dulu, dan bisa dilanjutkan', async () => {
  const { ref } = await failedOrder();
  await query(`UPDATE transactions SET sn = 'AKUN-RAHASIA', review_at = NOW() + INTERVAL '1 day' WHERE ref_id = $1`, [ref]);
  await query(`INSERT INTO transactions (ref_id, buyer_sku_code, product_type, customer_no, sell_price, status, supplier, review_at)
    SELECT 'LAMA-' || n, 'tsel20', 'prepaid', '0812', 21000, 'failed', 'legacy', NOW() + n * INTERVAL '1 second' FROM generate_series(1, 30) n`);
  const first = (await admin('/issues')).data;
  assert.equal(first.total, 31);
  assert.equal(first.items.length, 30);
  assert.equal(first.items[0].ref_id, 'LAMA-1');
  const rest = (await admin('/issues?offset=30')).data.items;
  assert.deepEqual(rest.map((issue) => issue.ref_id), [ref]);
  assert.doesNotMatch(JSON.stringify([first, rest]), /RAHASIA|owner_hash|base_price|provider_response/);
});
