// Celah yang ditemukan pada audit 24 Desember 2026. Setiap tes gagal pada kode sebelum perbaikan.
import { afterEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { app, env, gateway, pool, premium, premiumkita, pulsa, query, row, supplier, visitor, webhook } from './support/shop.js';

const canva = { id_produk: 'CANVA1', nama_produk: 'Canva Pro 1 Bulan', nama_kategori: 'Aplikasi Premium', harga: 5000, stok: 1, deskripsi: '' };
const premiumOrder = { buyer_sku_code: 'premiumkita-CANVA1', customer_no: 'uji@contoh.test' };
const REF = 'PRE-MYIABCDE-0123456789AB';
const post = (path, body, headers = {}, address = 'uji') => app.request(path, {
  method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: typeof body === 'string' ? body : JSON.stringify(body),
}, { incoming: { socket: { remoteAddress: address } } });

afterEach(() => { env.appBaseUrl = 'http://localhost:3000'; env.proxyHops = 1; });

test('email yang sangat panjang tidak membuat server macet', async () => {
  premiumkita.products = [canva];
  await premium.syncPremiumProducts();
  const start = performance.now();
  const res = await visitor()('/prepaid', { ...premiumOrder, customer_no: `a@${'.'.repeat(40_000)}@` });
  assert.equal(res.status, 400);
  assert.ok(performance.now() - start < 500, 'server macet');
});


test('stok terakhir hanya ditagihkan ke satu pembeli', async () => {
  premiumkita.products = [canva];
  await premium.syncPremiumProducts();
  const buyers = [visitor(), visitor(), visitor()];
  const refs = [];
  for (const buyer of buyers) refs.push((await buyer('/prepaid', premiumOrder)).json.data.ref_id);
  const results = await Promise.all(buyers.map((buyer, i) => buyer(`/${refs[i]}/payment`, {})));
  assert.deepEqual(results.map((res) => res.status).sort(), [200, 409, 409]);
  assert.match(results.find((res) => res.status === 409).json.error, /Stok terakhir/);
  await query(`UPDATE payments SET expires_at = NOW() - INTERVAL '1 minute'`);
  const waiting = results.findIndex((res) => res.status === 409);
  assert.equal((await buyers[waiting](`/${refs[waiting]}/payment`, {})).status, 200, 'stok tertahan oleh tagihan yang sudah berakhir');
});

test('webhook tanpa tanda tangan sah tidak menulis ke database, dan kiriman besar ditolak', async () => {
  for (const path of ['/api/webhooks/vipayment', '/api/webhooks/meldapay']) {
    assert.equal((await post(path, { data: { ref_id: 'x' } })).status, 401);
    assert.equal((await post(path, { data: 'A'.repeat(200_000) })).status, 413);
  }
  assert.equal((await query('SELECT 1 FROM webhook_logs')).rows.length, 0);
});

test('pesan galat tidak membuka isi server', async () => {
  const buyer = visitor();
  const errors = [
    await buyer('/prepaid', { ...pulsa, customer_no: '1'.repeat(100) }),
    await buyer('/prepaid', { ...pulsa, customer_no: '<img src=x>' }),
    await buyer('/prepaid', { ...pulsa, ref_id: 'x'.repeat(100) }),
  ];
  for (const { status, json } of errors) {
    assert.ok(status >= 400);
    assert.doesNotMatch(json.error, /10\.1\.2\.3|character varying|relation|column|IP Anda/i);
  }
  const real = pool.query;
  pool.query = async () => { throw new Error('password authentication failed for user "niskala"'); };
  try {
    const res = await app.request('/api/products');
    assert.equal(res.status, 500);
    assert.deepEqual(await res.json(), { ok: false, error: 'Terjadi gangguan. Coba lagi sebentar' });
  } finally { pool.query = real; }
});

test('nomor pesanan yang sama dengan isi berbeda ditolak, dan bentuknya tidak bebas', async () => {
  const buyer = visitor();
  assert.equal((await buyer('/prepaid', { ...pulsa, ref_id: REF })).status, 201);
  for (const change of [{ buyer_sku_code: 'tipis' }, { customer_no: '081299999999' }]) {
    const res = await buyer('/prepaid', { ...pulsa, ref_id: REF, ...change });
    assert.ok(res.status >= 400);
    assert.match(res.json.error, /ref_id/);
  }
  for (const ref_id of ['../<b>TRX-LAMA', 'TRX-1', 'PRE-1', { a: 1 }]) {
    assert.ok((await visitor()('/prepaid', { ...pulsa, ref_id })).status >= 400, JSON.stringify(ref_id));
  }
  assert.equal((await row(REF)).buyer_sku_code, 'tsel20');
});

test('koneksi database yang putus saat menganggur tidak menghentikan server', () => {
  assert.doesNotThrow(() => pool.emit('error', new Error('putus')));
});

test('situs lain tidak bisa memesan atau mengganti sesi pembeli', async () => {
  for (const site of ['cross-site', 'same-site']) {
    const res = await post('/api/orders/prepaid', pulsa, { 'content-type': 'text/plain', 'sec-fetch-site': site });
    assert.equal(res.status, 403);
    assert.equal(res.headers.getSetCookie().length, 0);
  }
  assert.equal((await post('/api/orders/prepaid', pulsa, { 'sec-fetch-site': 'same-origin' })).status, 201);
  assert.equal((await app.request('/api/products')).headers.get('access-control-allow-origin'), null);
});

test('jumlah pesanan dibatasi per alamat, bukan per cookie', async () => {
  const send = async (address, count) => {
    const statuses = [];
    for (let i = 0; i < count; i += 1) statuses.push((await visitor(address)('/prepaid', pulsa)).status);
    return statuses.filter((status) => status === 201).length;
  };
  assert.equal(await send('203.0.113.1', 40), 30);
  assert.equal(await send('203.0.113.2', 1), 1, 'pembeli lain ikut terblokir');
  // Satu pelanggan IPv6 punya banyak alamat dalam satu blok
  let accepted = 0;
  for (let i = 0; i < 35; i += 1) accepted += await send(`2001:db8:1:1::${i.toString(16)}`, 1);
  assert.equal(accepted, 30);
});

test('alamat pengunjung di balik proxy tidak bisa dipalsukan lewat header', async () => {
  const order = (forwarded) => post('/api/orders/prepaid', pulsa, { 'x-forwarded-for': forwarded }, '10.9.9.9').then((res) => res.status);
  // Tanpa https, header diabaikan
  const direct = [];
  for (let i = 0; i < 31; i += 1) direct.push(await order(`198.51.100.${i}`));
  assert.equal(direct.at(-1), 429);
  env.appBaseUrl = 'https://toko.test';
  const spoofed = [];
  for (let i = 0; i < 31; i += 1) spoofed.push(await order(`198.51.100.${i}, 203.0.113.50`));
  assert.deepEqual([spoofed[29], spoofed[30]], [201, 429]);
  assert.equal(await order('203.0.113.51'), 201);
});

test('semua jawaban membawa header keamanan', async () => {
  const page = await app.request('/');
  assert.equal(page.status, 200);
  assert.match(page.headers.get('content-security-policy'), /default-src 'self'.*frame-ancestors 'none'/);
  assert.equal(page.headers.get('x-frame-options'), 'DENY');
  assert.equal(page.headers.get('x-content-type-options'), 'nosniff');
  assert.equal((await app.request('/scripts/app.js')).status, 404, 'antarmuka lama masih disajikan');
  const missing = await app.request('/api/tidak-ada');
  assert.deepEqual([missing.status, (await missing.json()).ok], [404, false]);
});

test('hasil pesanan yang bertentangan membatalkan pengembalian yang sudah disetujui', async () => {
  const buyer = visitor();
  const ref = (await buyer('/prepaid', pulsa)).json.data.ref_id;
  await query(`UPDATE transactions SET status = 'success', provider_rc = 'VP1', paid_at = NOW(), refund_amount = 5000, review_at = NOW() WHERE ref_id = $1`, [ref]);
  await webhook({ ref_id: ref, status: 'Gagal' });
  assert.equal((await row(ref)).refund_amount, null);
  assert.equal(gateway.calls.length, 0);
});
