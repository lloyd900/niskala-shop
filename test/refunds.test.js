// Pengembalian dana: pembeli mengisi rekening sekali, admin mentransfer sendiri, lalu nomornya dihapus.
import { beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { app, env, pay, pulsa, query, row, supplier, visitor, webhook } from './support/shop.js';

const rekening = { bank: 'BCA', account: '1234 567-890', holder: 'Budi Santoso' };
let cookie;
async function admin(path, body) {
  const res = await app.request(`/api/admin${path}`, { headers: { cookie }, ...(body && { method: 'POST', body: JSON.stringify(body) }) });
  return { status: res.status, set: res.headers.getSetCookie()[0], ...(await res.json()) };
}
beforeEach(async () => {
  env.mode = 'production';
  cookie = '';
  cookie = (await admin('/login', { token: env.adminApiToken })).set.split(';')[0];
});
const issues = async () => (await admin('/issues')).data.items;
const settle = (issue, action, note = 'Ref 123') => admin('/issues', { type: issue.type, id: issue.id, seen: issue.version, action, note });
const targets = async () => (await query('SELECT * FROM refund_targets')).rows;

/** Pesanan yang sudah dibayar. Hasilnya mengikuti supplier.reply. */
async function paidOrder() {
  const buyer = visitor();
  const ref = (await buyer('/prepaid', pulsa)).json.data.ref_id;
  await pay(ref, { paymentRef: `bayar-${ref}`, amount: 21000 });
  return { ref, buyer, view: async () => (await buyer(`/${ref}`)).json.data, send: (data = rekening) => buyer(`/${ref}/refund`, data) };
}
const failedOrder = () => {
  supplier.reply = { status: 'Gagal', rc: '54', message: 'Nomor Tujuan Salah' };
  return paidOrder();
};

test('pesanan gagal: rekening diisi pembeli, admin mencatat transfer, lalu nomornya dihapus', async () => {
  const { ref, view, send } = await failedOrder();
  assert.deepEqual((await view()).refund, { due: 21000, target: null, sent_at: null, done: [] });
  assert.equal((await issues())[0].target, null);
  assert.equal((await send()).status, 200);

  const { refund } = await view();
  assert.deepEqual([refund.due, refund.target], [21000, 'BCA ••••7890']);
  assert.doesNotMatch(JSON.stringify(refund), /1234567890|Budi/);
  const [issue] = await issues();
  assert.deepEqual([issue.target.bank, issue.target.account, issue.target.holder], ['BCA', '1234567890', 'Budi Santoso']);

  assert.equal((await settle(issue, 'refunded', 'BCA 24 Des ref 123')).status, 200);
  const after = await view();
  assert.equal(after.status, 'refunded');
  assert.deepEqual([after.refund.due, after.refund.target], [0, null]);
  assert.deepEqual(after.refund.done.map(({ amount, target, note }) => [amount, target, note]), [[21000, 'BCA ••••7890', 'BCA 24 Des ref 123']]);
  assert.deepEqual(await targets(), []);
  const history = (await admin('/issues?done=1')).data.items[0];
  assert.deepEqual([history.ref_id, history.target], [ref, 'BCA ••••7890']);
  assert.equal((await send()).status, 409, 'rekening diterima setelah dana kembali');
});

test('rekening hanya bisa dikirim pemilik pesanan, sekali, dan hanya bila ada dana yang harus kembali', async () => {
  const { ref, send } = await failedOrder();
  const other = visitor();
  await other('/prepaid', pulsa);
  for (const stranger of [visitor(), other]) assert.equal((await stranger(`/${ref}/refund`, rekening)).status, 404);
  const twice = await Promise.all([send(), send({ ...rekening, account: '9999999999' })]);
  assert.deepEqual(twice.map((res) => res.status).sort(), [200, 409]);
  assert.equal((await targets()).length, 1);

  supplier.reply = { status: 'Sukses', sn: 'SN-1' };
  const fine = await paidOrder();
  assert.equal((await fine.view()).refund, null);
  assert.equal((await fine.send()).status, 409);
  const unpaid = visitor();
  const { json } = await unpaid('/prepaid', pulsa);
  assert.equal((await unpaid(`/${json.data.ref_id}/refund`, rekening)).status, 409);
  assert.equal((await targets()).length, 1);
});

test('isian rekening yang salah ditolak', async () => {
  // Dua pembeli, karena tiap alamat hanya boleh mencoba 10 kali
  const [first, second] = [await failedOrder(), await failedOrder()];
  const wrong = [
    {}, { ...rekening, bank: '' }, { ...rekening, bank: '<b>BCA' }, { ...rekening, bank: 'B'.repeat(41) },
    { ...rekening, account: '12345' }, { ...rekening, account: '1'.repeat(21) }, { ...rekening, account: '12345abc' }, { ...rekening, account: { a: 1 } },
    { ...rekening, holder: 'Bu' }, { ...rekening, holder: '12345' }, { ...rekening, holder: 'B'.repeat(81) }, { ...rekening, holder: 'Budi\u0000' },
  ];
  for (const [i, data] of wrong.entries()) {
    assert.equal((await (i < 6 ? first : second).send(data)).status, 400, JSON.stringify(data));
  }
  assert.equal((await second.send({ bank: 'DANA', account: '0812-3456-7890', holder: "Siti Nur'aini, S.Pd." })).status, 200);
  assert.equal((await targets())[0].account, '081234567890');
});

test('rekening baru membatalkan keputusan dari layar lama, dan admin bisa meminta isi ulang', async () => {
  const { ref, view, send } = await failedOrder();
  const [old] = await issues();
  await send();
  const refused = await settle(old, 'refunded');
  assert.equal(refused.status, 400);
  assert.match(refused.error, /kabar baru/);

  assert.equal((await admin('/refunds/reset', { ref_id: ref })).status, 200);
  assert.equal((await admin('/refunds/reset', { ref_id: ref })).status, 400);
  assert.equal((await view()).refund.target, null);
  assert.equal((await send({ ...rekening, account: '5555555555' })).status, 200);
  assert.equal((await issues())[0].target.account, '5555555555');
});

test('pesanan berhasil yang bermasalah: admin menyetujui sebagian dana, isi pesanan tetap terlihat', async () => {
  const { ref, view, send } = await paidOrder();
  const approve = (change) => admin('/refunds', { ref_id: ref, amount: 10000, note: 'Akun mati selama garansi', ...change });
  for (const change of [{ amount: 21001 }, { amount: 0 }, { amount: -5 }, { amount: '10000' }, { amount: 1.5 }, { note: '' }, { ref_id: 'PRE-LAIN' }]) {
    assert.equal((await approve(change)).status, 400, JSON.stringify(change));
  }
  assert.equal((await view()).refund, null);
  assert.equal((await approve()).status, 200);
  assert.equal((await approve()).status, 400, 'disetujui dua kali');
  assert.equal((await view()).refund.due, 10000);
  await send();
  const [issue] = await issues();
  assert.deepEqual([issue.kind, issue.amount, issue.reason], ['approved', 10000, 'Akun mati selama garansi']);
  assert.equal((await settle(issue, 'refunded')).status, 200);
  const done = await view();
  assert.deepEqual([done.status, done.refund.due, done.refund.done[0].amount, done.sn], ['refunded', 0, 10000, 'TOKEN-RAHASIA']);
  assert.equal((await row(ref)).refund_amount, null);
  assert.equal((await approve()).status, 400, 'pesanan yang sudah dikembalikan disetujui lagi');
});

test('persetujuan dibatalkan: pembeli tidak lagi diminta rekening, dan nomornya dihapus', async () => {
  const { ref, view, send } = await paidOrder();
  await admin('/refunds', { ref_id: ref, amount: 21000, note: 'Salah klik' });
  await send();
  assert.equal((await settle((await issues())[0], 'dismissed')).status, 200);
  const tx = await view();
  assert.deepEqual([tx.status, tx.refund], ['success', null]);
  assert.deepEqual(await targets(), []);
});

test('pemasok melaporkan gagal setelah disetujui sebagian: menunggu kepastian, tidak ada dana yang dijanjikan', async () => {
  const { ref, view } = await paidOrder();
  await admin('/refunds', { ref_id: ref, amount: 10000, note: 'Kompensasi' });
  await webhook({ ref_id: ref, status: 'Gagal' });
  const [issue] = await issues();
  assert.deepEqual([issue.kind, issue.amount], ['conflict', 21000]);
  assert.equal((await view()).refund, null);
});

test('admin mencari pesanan tanpa melihat isi pesanan, dan semuanya butuh login', async () => {
  const paid = await paidOrder();
  const waiting = (await visitor()('/prepaid', { ...pulsa, customer_no: '081299999999' })).json.data.ref_id;
  const find = async (search) => (await admin(`/orders?${new URLSearchParams({ search })}`)).data.items.map((item) => item.ref_id);
  assert.deepEqual(await find(''), [paid.ref]);
  assert.deepEqual(await find(paid.ref.toLowerCase()), [paid.ref]);
  assert.deepEqual(await find(`bayar-${paid.ref}`), [paid.ref]);
  assert.deepEqual(await find('0812999'), [waiting]);
  assert.deepEqual(await find('%'), []);
  const [item] = (await admin('/orders')).data.items;
  assert.equal(item.can_refund, true);
  assert.doesNotMatch(JSON.stringify(item), /RAHASIA|owner_hash|"sn"/);
  cookie = '';
  for (const [path, body] of [['/orders'], ['/refunds', { ref_id: paid.ref, amount: 1, note: 'coba' }], ['/refunds/reset', { ref_id: paid.ref }]]) {
    assert.equal((await admin(path, body)).status, 401, path);
  }
  assert.equal((await row(paid.ref)).review_at, null);
});
