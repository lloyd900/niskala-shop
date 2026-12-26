// Pembayaran MeldaPay: satu tagihan, satu pengiriman, dan uang masuk tidak pernah hilang dari catatan.
import { afterEach, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import {
  bills, env, gateway, paidWebhook, payments, pulsa, query, row, service, supplier, visitor,
} from './support/shop.js';

const payRows = async (ref) => (await query('SELECT * FROM payments WHERE ref_id = $1 ORDER BY created_at', [ref])).rows;
const creates = () => gateway.calls.filter((call) => call.action === 'create');
const reads = () => gateway.calls.filter((call) => call.action === 'check');
const waited = (seconds) => query(`UPDATE payments SET checked_at = NOW() - $1 * INTERVAL '1 second'`, [seconds]);

/** Pesanan baru beserta cara pemiliknya membayar dan membuka invoice. */
async function order(body = pulsa) {
  const buyer = visitor();
  const path = '/prepaid';
  const ref = (await buyer(path, body)).json.data.ref_id;
  const pay = () => buyer(`/${ref}/payment`, {});
  return {
    ref,
    pay,
    /** Seperti pay, tetapi tagihannya wajib jadi. */
    open: async () => {
      const res = await pay();
      assert.equal(res.status, 200, `tagihan gagal dibuat: ${res.json.error}`);
      return (await bills(ref)).at(-1);
    },
    view: async () => (await buyer(`/${ref}`)).json.data,
  };
}
/** Pengiriman berjalan di belakang webhook, jadi tunggu hasilnya. */
async function until(check, message) {
  for (let i = 0; i < 100; i += 1) {
    if (await check()) return;
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  assert.fail(message);
}
const delivered = (ref) => until(async () => (await row(ref)).status === 'success', 'pesanan tidak terkirim');
/** Waktu tagihan habis, tetapi MeldaPay belum memastikan statusnya. */
const expire = (ref) => query(`UPDATE payments SET expires_at = NOW() - INTERVAL '1 minute' WHERE ref_id = $1 AND status = 'pending'`, [ref]);

const original = { mode: env.mode, ...env.meldapay };
beforeEach(() => {
  env.mode = 'production';
  env.meldapay.apiKey = 'LIVE_uji';
});
afterEach(() => {
  env.mode = original.mode;
  Object.assign(env.meldapay, { apiKey: original.apiKey, webhookSecret: original.webhookSecret });
});

test('bayar: tagihan benar, webhook sah mengirim produk tepat satu kali', async () => {
  const { ref, pay, view } = await order();
  const res = await pay();
  assert.equal(res.status, 200);
  assert.deepEqual([res.json.data.paid, res.json.data.qr], [false, 'SANDBOX-QRIS-SBX-INV-0001']);
  assert.equal(supplier.sent.length, 0, 'produk terkirim sebelum dibayar');
  assert.deepEqual(creates(), [{ method: 'GET', action: 'create', query: { amount: '21000' }, key: 'LIVE_uji' }],
    'data selain nominal terkirim ke MeldaPay');
  const { payment } = await view();
  assert.equal(payment.qr, res.json.data.qr);
  assert.equal(payment.test_page, undefined);

  const [bill] = await bills(ref);
  const hooks = await Promise.all([paidWebhook(bill), paidWebhook(bill), paidWebhook(bill)]);
  assert.deepEqual(hooks.map((hook) => hook.status), [200, 200, 200]);
  await delivered(ref);
  await paidWebhook(bill);
  assert.equal(supplier.sent.length, 1);
  const seen = await view();
  assert.equal(seen.sn, 'TOKEN-RAHASIA');
  assert.equal(seen.payment, null);
  assert.equal((await row(ref)).payment_ref, bill.invoice_id);
  assert.equal((await payRows(ref))[0].fee, 247);
});

test('webhook: tanda tangan palsu ditolak dan tidak disimpan', async () => {
  const { ref, open } = await order();
  const bill = await open();
  const bad = [
    () => null,
    () => 'bukan-hex',
    (hmac) => hmac('salah'),
    (hmac) => hmac('rahasia-meldapay-tes', '{"event":"lain"}'),
    (hmac) => hmac('rahasia-meldapay-tes').toUpperCase(),
    (hmac) => hmac('rahasia-meldapay-tes').slice(0, 32),
  ];
  for (const sign of bad) assert.equal((await paidWebhook(bill, { sign })).status, 401, String(sign));
  env.meldapay.webhookSecret = '';
  assert.equal((await paidWebhook(bill, { sign: (hmac) => hmac('') })).status, 401, 'secret kosong diterima');
  assert.equal((await row(ref)).status, 'unpaid');
  assert.equal((await query('SELECT * FROM webhook_logs')).rows.length, 0);
});

test('mode uji: pembayaran hanya menghasilkan kode contoh dan tidak menghubungi VIPayment', async () => {
  env.mode = 'development';
  env.meldapay.apiKey = 'SBX_uji';
  const { ref, pay, view } = await order();
  const response = await pay();
  assert.equal(response.status, 200);

  const [bill] = await bills(ref);
  assert.equal((await paidWebhook(bill)).status, 200);
  await until(async () => (await row(ref)).status === 'success', 'hasil contoh tidak tercatat');

  const invoice = await view();
  assert.match(invoice.sn, /Kode contoh: MODE-UJI/);
  assert.match(invoice.sn, /Tidak ada produk sungguhan/);
  assert.equal(supplier.sent.length, 0);
});

test('webhook: nominal yang tidak cocok ditandai, tagihan asing diabaikan, kabar penarikan tidak disimpan', async () => {
  const { ref, open } = await order();
  const bill = await open();
  for (const patch of [{ amount: 1000 }, { total: 1000 }, { amount: '21000' }]) {
    await query('UPDATE payments SET review_at = NULL');
    const res = await paidWebhook(bill, patch);
    assert.deepEqual([res.status, (await res.json()).processed], [200, false]);
    assert.ok((await payRows(ref))[0].review_at, `tidak ditandai: ${JSON.stringify(patch)}`);
  }
  for (const patch of [{ invoice_id: 'INV-LAIN' }, { invoice_id: undefined }, { invoice_id: { a: 1 } }, { status: 'lunas' }]) {
    assert.equal((await (await paidWebhook(bill, patch)).json()).processed, false, JSON.stringify(patch));
  }
  const logs = (await query('SELECT * FROM webhook_logs')).rows.length;
  const withdraw = await paidWebhook(bill, { event: 'withdraw.success', account_number: '1234567890' });
  assert.deepEqual([withdraw.status, (await withdraw.json()).processed], [200, false]);
  assert.equal((await query('SELECT * FROM webhook_logs')).rows.length, logs, 'rekening pemilik toko tersimpan');
  assert.equal((await row(ref)).status, 'unpaid');
  assert.equal(supplier.sent.length, 0);
});

test('webhook: dijawab tanpa menunggu pemasok', async () => {
  const { ref, open } = await order();
  const bill = await open();
  let finish;
  supplier.reply = () => new Promise((resolve) => { finish = () => resolve({ status: 'Sukses', sn: 'SN-1' }); });
  assert.equal((await paidWebhook(bill)).status, 200);
  assert.equal((await row(ref)).status, 'processing');
  await until(() => finish, 'pemasok tidak dihubungi');
  finish();
  await delivered(ref);
});

test('tanpa webhook: membuka invoice menanyakan status, paling sering sekali per 10 detik', async () => {
  const { ref, open, view } = await order();
  const bill = await open();
  assert.equal((await view()).status, 'unpaid');
  assert.equal(reads().length, 0, 'MeldaPay ditanya terlalu sering');
  await waited(11);
  await Promise.all([view(), view(), view()]);
  assert.equal(reads().length, 1);
  assert.equal(supplier.sent.length, 0);

  bill.status = 'paid';
  await waited(11);
  assert.notEqual((await view()).status, 'unpaid');
  await delivered(ref);
  assert.equal(supplier.sent.length, 1);
});

test('jawaban hilang: percobaan ditutup, dan hanya tagihan yang ditampilkan yang tercatat', async () => {
  const { ref, pay, view } = await order();
  gateway.after = () => { throw new DOMException('Terlalu lama', 'TimeoutError'); };
  const lost = await pay();
  assert.equal(lost.status, 502);
  assert.doesNotMatch(lost.json.error, /MeldaPay|Terlalu lama/);
  assert.equal((await view()).payment, null);

  gateway.after = null;
  assert.equal((await pay()).json.data.qr, 'SANDBOX-QRIS-SBX-INV-0002');
  assert.deepEqual((await payRows(ref)).map((item) => [item.status, item.provider_id]), [['rejected', null], ['pending', 'SBX-INV-0002']]);
});

test('server mati saat membuat tagihan: pesanan bisa dibayar lagi setelah 1 menit', async () => {
  const { ref, pay } = await order();
  await query(`INSERT INTO payments (id, ref_id, livemode, amount) VALUES (gen_random_uuid(), $1, FALSE, 21000)`, [ref]);
  assert.equal((await pay()).status, 409);
  await query(`UPDATE payments SET created_at = NOW() - INTERVAL '61 seconds'`);
  assert.equal((await pay()).status, 200);
  assert.deepEqual((await payRows(ref)).map((item) => item.status), ['rejected', 'pending']);
});

test('terlalu cepat menurut MeldaPay: diulang sendiri, dan gagal dengan jelas bila tetap ditolak', async () => {
  const { pay } = await order();
  gateway.busy = 1;
  assert.equal((await pay()).status, 200);
  const other = await order();
  gateway.busy = 2;
  assert.equal((await other.pay()).status, 502);
  assert.equal((await other.pay()).status, 200);
});

test('klik ganda: hanya satu tagihan', async () => {
  const { ref, pay } = await order();
  const results = await Promise.all([pay(), pay(), pay()]);
  assert.deepEqual(new Set(results.map((res) => res.json.data.qr)).size, 1);
  assert.equal(creates().length, 1);
  assert.equal((await payRows(ref)).length, 1);
});

test('kedaluwarsa: tagihan baru hanya dibuat setelah MeldaPay memastikan yang lama berakhir', async () => {
  const { ref, pay, open, view } = await order();
  const bill = await open();
  await expire(ref);
  assert.equal((await pay()).status, 409, 'tagihan kedua dibuat saat yang lama belum pasti');
  assert.equal(creates().length, 1);

  bill.status = 'expired';
  assert.equal((await pay()).json.data.qr, 'SANDBOX-QRIS-SBX-INV-0002');
  assert.equal((await view()).payment.qr, 'SANDBOX-QRIS-SBX-INV-0002');
});

test('kedaluwarsa: uang yang menyusul tetap mengirim pesanan', async () => {
  const { ref, open } = await order();
  const bill = await open();
  await payments.applyPaymentResult({ ...bill, status: 'expired' });
  assert.equal((await payRows(ref))[0].status, 'expired');
  await paidWebhook(bill);
  await delivered(ref);
  await payments.applyPaymentResult({ ...bill, status: 'expired' });
  assert.equal((await payRows(ref))[0].status, 'succeeded', 'status lunas tertimpa');
});

test('dua kali bayar: produk dikirim sekali dan uang kedua ditandai untuk dikembalikan', async () => {
  const { ref, open } = await order();
  const old = await open();
  old.status = 'expired';
  await expire(ref);
  const current = await open();
  await paidWebhook(current);
  await delivered(ref);
  await paidWebhook(old);
  const [first, second] = await payRows(ref);
  assert.equal(supplier.sent.length, 1);
  assert.equal(first.status, 'succeeded');
  assert.match(first.review_note, /pembayaran ganda/);
  assert.equal(second.review_at, null);
});

test('webhook hilang: cek berkala menemukan pembayaran, termasuk yang masuk setelah kedaluwarsa', async () => {
  const early = await order();
  const late = await order();
  const first = await early.open();
  const second = await late.open();
  const later = (minutes) => query(`UPDATE payments SET next_check_at = next_check_at - $1 * INTERVAL '1 minute'`, [minutes]);
  assert.equal(await payments.checkPendingPayments(), 0, 'belum waktunya dicek');

  first.status = 'paid';
  second.status = 'expired';
  await later(3);
  assert.equal(await payments.checkPendingPayments(), 2);
  await delivered(early.ref);
  assert.equal((await row(late.ref)).status, 'unpaid');

  second.status = 'paid';
  await later(16);
  assert.equal(await payments.checkPendingPayments(), 1);
  await delivered(late.ref);
  await later(600);
  assert.equal(await payments.checkPendingPayments(), 0);
});

test('tanpa trxid setelah uang masuk: jangan mengirim dua kali', async () => {
  const { ref, open } = await order();
  const bill = await open();
  supplier.reply = () => { throw new Error('server mati'); };
  await paidWebhook(bill);
  await until(() => supplier.sent.length === 1, 'pemasok tidak dihubungi');
  assert.equal((await row(ref)).status, 'processing');
  supplier.reply = { status: 'Sukses', sn: 'SN-1' };
  await query(`UPDATE transactions SET next_check_at = NOW()`);
  await service.recheckPendingOrders();
  assert.equal(supplier.sent.length, 1);
  assert.equal((await row(ref)).status, 'processing');
});

test('kepemilikan: orang lain tidak bisa membuat atau melihat pembayaran', async () => {
  const { ref, open } = await order();
  await open();
  const before = gateway.calls.length;
  const other = visitor();
  await other('/prepaid', pulsa);
  for (const stranger of [visitor(), other]) {
    assert.equal((await stranger(`/${ref}/payment`, {})).status, 404);
    assert.equal((await stranger(`/${ref}`)).status, 404);
  }
  assert.equal(gateway.calls.length, before);
});

test('uang uji tidak pernah berpasangan dengan produk nyata, dan sebaliknya', async () => {
  const { ref, pay } = await order();
  for (const [mode, apiKey] of [['production', 'SBX_x'], ['development', 'kunci-asli'], ['development', '']]) {
    env.mode = mode;
    env.meldapay.apiKey = apiKey;
    assert.equal((await pay()).status, 503, `${mode} dengan ${apiKey || 'kunci kosong'} diterima`);
    assert.equal(await payments.checkPendingPayments(), 0);
  }
  assert.equal(gateway.calls.length, 0);

  // Kuncinya cocok, tetapi MeldaPay menjawab dengan tagihan dari jenis yang lain
  env.meldapay.apiKey = 'SBX_uji';
  gateway.after = (bill) => { delete bill.sandbox; };
  assert.equal((await pay()).status, 502);
  assert.match((await payRows(ref))[0].review_note, /Jenis uang/);
});

test('ditolak sebelum pembeli membayar: harga naik, produk mati, pesanan lama, dan nominal', async () => {
  const { ref, pay } = await order();
  const cases = [
    ['UPDATE products SET base_price = 20501', 'UPDATE products SET base_price = 20000', /Harga/],
    ['UPDATE products SET seller_product_status = FALSE', 'UPDATE products SET seller_product_status = TRUE', /tidak tersedia/],
    [`UPDATE transactions SET created_at = NOW() - INTERVAL '61 minutes'`, 'UPDATE transactions SET created_at = NOW()', /1 jam/],
    ['UPDATE transactions SET sell_price = 10000001', 'UPDATE transactions SET sell_price = 21000', /Rp10\.000\.000/],
    ['UPDATE transactions SET sell_price = 999', 'UPDATE transactions SET sell_price = 21000', /Rp1\.000/],
  ];
  for (const [change, restore, message] of cases) {
    await query(`${change} WHERE buyer_sku_code = 'tsel20'`);
    try {
      const res = await pay();
      assert.equal(res.status, 409);
      assert.match(res.json.error, message);
    } finally {
      await query(`${restore} WHERE buyer_sku_code = 'tsel20'`);
    }
  }
  assert.equal(gateway.calls.length, 0);
  assert.equal((await payRows(ref)).length, 0);
  assert.equal((await pay()).status, 200);
});

test('jawaban MeldaPay yang salah tidak ditampilkan, dan alasannya tercatat untuk admin', async () => {
  const { ref, pay, view } = await order();
  const wrong = [
    () => { gateway.before = () => Response.json({ error: 'API key tidak valid' }, { status: 401 }); },
    () => { gateway.before = () => new Response('<h1>502</h1>', { status: 502 }); },
    () => { gateway.after = (bill) => { bill.amount = 2100; bill.total = 2100; }; },
    () => { gateway.after = (bill) => { bill.qr_string = ''; }; },
    () => { gateway.after = (bill) => { bill.expired_at = '2020-01-01T00:00:00.000Z'; }; },
    () => { gateway.buyerPaysFee = true; },
  ];
  for (const arrange of wrong) {
    Object.assign(gateway, { before: null, after: null });
    arrange();
    const res = await pay();
    assert.equal(res.status, 502, arrange.toString());
    assert.equal(res.json.error, 'Layanan pembayaran sedang gangguan. Coba lagi sebentar');
    assert.equal((await view()).payment, null);
  }
  const notes = (await payRows(ref)).map((item) => item.review_note);
  assert.match(notes[0], /401 API key tidak valid/);
  assert.match(notes.at(-1), /dibebankan ke pembeli/);
  assert.ok((await payRows(ref)).every((item) => item.status === 'rejected' && !item.review_at));
});
