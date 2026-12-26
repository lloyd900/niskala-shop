// Aplikasi premium lewat PremiumKita tiruan. Tidak ada saldo sungguhan yang terpotong.
import { beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { app, bills, env, paidWebhook, pay, payments, premium, premiumkita, query, row, service, supplier, visitor } from './support/shop.js';

const SKU = 'premiumkita-101';
const netflix = (extra) => ({ id_produk: '101', nama_kategori: 'Aplikasi Premium', nama_produk: 'Netflix 1 Bulan', harga: 28000, stok: 2, ...extra });
const ordersSent = () => premiumkita.calls.filter((call) => call.koneksi === 'order');
const product = async (sku = SKU) => (await query('SELECT * FROM products WHERE buyer_sku_code = $1', [sku])).rows[0];

beforeEach(async () => {
  liveMode();
  await query(`DELETE FROM products WHERE supplier = 'premiumkita'`);
  premiumkita.products = [netflix()];
  await premium.syncPremiumProducts();
});

async function order(buyer = visitor(), sku = SKU) {
  const res = await buyer('/prepaid', { buyer_sku_code: sku, customer_no: 'penerima@contoh.test' });
  assert.equal(res.status, 201, JSON.stringify(res.json));
  return { buyer, ref: res.json.data.ref_id, tx: res.json.data };
}
const testMode = () => { env.mode = 'development'; env.meldapay.apiKey = 'SBX_uji'; };
const liveMode = () => { env.mode = 'production'; env.meldapay.apiKey = 'kunci-asli-uji'; };
/** Webhook dijawab sebelum pengiriman selesai. */
async function settled(ref) {
  while ((await row(ref)).status === 'processing') await new Promise((done) => { setTimeout(done, 5); });
}
async function recheck(ref) {
  await query('UPDATE transactions SET next_check_at = NOW() WHERE ref_id = $1', [ref]);
  await service.recheckPendingOrders();
  return row(ref);
}
/** Pesanan yang sudah dibayar, dengan pengiriman pertama yang sudah selesai dicoba. */
async function buy() {
  const { buyer, ref, tx } = await order();
  await pay(ref, { paymentRef: `bayar-${ref}`, amount: Number(tx.sell_price) });
  return { buyer, ref };
}

test('katalog: hanya stok yang ada, keputusan toko tidak ditimpa, keterangan menjadi teks', async () => {
  premiumkita.products = [
    netflix({ harga: 30000, deskripsi: '<p>Akun resmi</p><script>x</script>Baris 2<br>Baris 3' }),
    netflix({ id_produk: '102', nama_produk: 'Netflix 2 Bulan' }),
    netflix({ id_produk: '103', stok: 0 }),
  ];
  await query('UPDATE products SET buyer_product_status = FALSE, markup_price = 7000 WHERE buyer_sku_code = $1', [SKU]);
  assert.deepEqual(await premium.syncPremiumProducts(), { synced: 2, skipped: 0, hidden: 0 });
  const kept = await product();
  assert.equal(kept.buyer_product_status, false);
  assert.equal(Number(kept.sell_price), 37000);
  assert.equal(kept.description, 'Akun resmi\nxBaris 2\nBaris 3');
  assert.equal(await product('premiumkita-103'), undefined);

  premiumkita.products = [netflix()];
  assert.deepEqual(await premium.syncPremiumProducts(), { synced: 1, skipped: 0, hidden: 1 });
  assert.equal((await product('premiumkita-102')).seller_product_status, false);
  assert.equal((await product('tsel20')).seller_product_status, true, 'produk VIPayment ikut disembunyikan');
});

test('katalog: kartu memakai nama aplikasi, dan paket yang tidak bisa dipenuhi dilewati', async () => {
  const names = {
    'NETFLIX 2 BULAN ANTI LIMIT': 'Netflix', 'Piscart Sharing - 1 bulan': 'Picsart', 'VD Mobile 1 Bulan': 'Vidio',
    'CHATGPT INVITE 1BULAN KE EMAIL KAMU PRIBADI NOGAR': 'ChatGPT', 'Viu Premium Random': 'Viu', 'Disney Prem 10u': 'Disney+',
    'Notion Pro 1 Bulan': 'Notion', 'Aplikasi Baru - 1 Bulan': 'Aplikasi Baru',
  };
  const deskripsi = 'Login lewat web, JANGAN PAKE EMAIL DAN PASSWORD';
  const sellable = Object.keys(names).map((nama_produk, i) => netflix({ id_produk: `2${i}`, nama_produk, deskripsi }));
  premiumkita.products = [
    ...sellable,
    netflix({ id_produk: '301', nama_produk: 'YOUTUBE PREMIUM AKUN DARI KALIAN' }),
    netflix({ id_produk: '302', nama_produk: 'YouTube 1 Bulan', deskripsi: 'HARUS KIRIM EMAIL + PW' }),
    netflix({ id_produk: '303', nama_produk: 'Disney 1 Bulan', deskripsi: 'Form catatan silahkan isi dengan merk HP' }),
    netflix({ id_produk: '304', nama_produk: 'Pulsa 5.000', nama_kategori: 'Kategori Lain' }),
  ];
  assert.deepEqual(await premium.syncPremiumProducts(), { synced: sellable.length, skipped: 4, hidden: 1 });
  for (const [i, brand] of Object.values(names).entries()) assert.equal((await product(`premiumkita-2${i}`)).brand, brand);
  assert.equal(await product('premiumkita-301'), undefined);
});

test('e-book baru tersembunyi sampai admin menampilkannya, lalu bisa dibeli', async () => {
  premiumkita.products = [netflix(), netflix({ id_produk: '900', nama_kategori: 'E-BOOK ', nama_produk: 'Paket e-book uji', harga: 4000 })];
  assert.deepEqual(await premium.syncPremiumProducts(), { synced: 2, skipped: 0, hidden: 0 });
  const sku = 'premiumkita-900';
  const saved = await product(sku);
  assert.deepEqual([saved.category, saved.brand, saved.shop_active], ['E-Book', 'E-Book', false]);
  assert.equal((await product()).shop_active, true);
  const refused = await visitor()('/prepaid', { buyer_sku_code: sku, customer_no: 'penerima@contoh.test' });
  assert.equal(refused.status, 400);

  await query('UPDATE products SET shop_active = TRUE WHERE buyer_sku_code = $1', [sku]);
  await premium.syncPremiumProducts();
  assert.equal((await product(sku)).shop_active, true, 'pilihan admin ditimpa sinkronisasi');
  premiumkita.order = { serial_number: 'https://contoh.test/buku' };
  const { buyer, ref, tx } = await order(visitor(), sku);
  await pay(ref, { paymentRef: 'bayar-buku', amount: Number(tx.sell_price) });
  const view = (await buyer(`/${ref}`)).json.data;
  assert.deepEqual([view.status, view.sn, view.category], ['success', 'https://contoh.test/buku', 'E-Book']);
});

test('PremiumKita menolak karena terlalu cepat: permintaan baca diulang sekali, order tidak', async () => {
  premiumkita.busy = 1;
  assert.equal((await premium.syncPremiumProducts()).synced, 1);
  premiumkita.busy = 2;
  await assert.rejects(premium.syncPremiumProducts(), /RATE_LIMIT/);
  const { ref, tx } = await order();
  premiumkita.before = () => Response.json({ status: 'error', error_code: 'RATE_LIMIT_EXCEEDED' }, { status: 429 });
  await pay(ref, { paymentRef: 'bayar-cepat', amount: Number(tx.sell_price) });
  assert.equal(ordersSent().length, 1);
  assert.equal((await row(ref)).status, 'processing');
  premiumkita.before = null;
  assert.equal((await recheck(ref)).status, 'success');
});

test('sinkronisasi gagal tidak mengubah katalog dan butuh token admin', async () => {
  env.premiumkita.keyUser = 'salah';
  await assert.rejects(premium.syncPremiumProducts(), /UNAUTHORIZED/);
  env.premiumkita.keyUser = 'kunci-premium-uji';
  assert.equal((await product()).seller_product_status, true);
  assert.equal((await app.request('/api/products/sync/premium', { method: 'POST' })).status, 401);
});

test('dibayar lalu data akun tersimpan, hanya untuk pemesan, dan saldo dipotong sekali', async () => {
  const { buyer, ref } = await order();
  assert.equal((await buyer(`/${ref}/payment`, {})).status, 200);
  assert.equal(ordersSent().length, 0, 'dibeli sebelum dibayar');
  await paidWebhook((await bills(ref))[0]);
  await settled(ref);
  const { json } = await buyer(`/${ref}`);
  assert.equal(json.data.status, 'success');
  assert.match(json.data.sn, /Password: Rahasia\|123/);
  assert.equal((await visitor()(`/${ref}`)).status, 404);
  assert.deepEqual(ordersSent().map(({ id_produk, ref_id, email }) => ({ id_produk, ref_id, email })),
    [{ id_produk: '101', ref_id: ref, email: 'penerima@contoh.test' }]);
  assert.equal(supplier.sent.length, 0, 'pesanan terkirim ke VIPayment');
  await paidWebhook((await bills(ref))[0]);
  assert.equal(ordersSent().length, 1);
});

test('email wajib benar', async () => {
  for (const customer_no of ['08120000000', 'a@b', `${'a'.repeat(80)}@contoh.test`]) {
    const res = await visitor()('/prepaid', { buyer_sku_code: SKU, customer_no });
    assert.equal(res.status, 400);
    assert.match(res.json.error, /email|80 karakter/);
  }
});

test('mode uji: bisa dibayar dengan uang uji, hasilnya contoh, dan PremiumKita tidak pernah menerima order', async () => {
  testMode();
  const { buyer, ref } = await order();
  assert.equal((await buyer(`/${ref}/payment`, {})).status, 200);
  assert.equal((await bills(ref))[0].sandbox, true);
  await paidWebhook((await bills(ref))[0]);
  await settled(ref);
  const { json } = await buyer(`/${ref}`);
  assert.equal(json.data.status, 'success');
  assert.match(json.data.sn, /MODE-UJI/);
  assert.equal(ordersSent().length, 0);
});

test('mode toko diganti saat pesanan berjalan: uang uji tidak membeli produk nyata, uang nyata tidak dijawab data contoh', async () => {
  for (const [paid, later] of [[testMode, liveMode], [liveMode, testMode]]) {
    paid();
    const { buyer, ref } = await order();
    assert.equal((await buyer(`/${ref}/payment`, {})).status, 200);
    // Uang tercatat, lalu server dijalankan ulang dengan mode lain sebelum produk dikirim
    const [bill] = await bills(ref);
    later();
    await payments.applyPaymentResult({ ...bill, status: 'paid' });
    await new Promise((done) => { setTimeout(done, 30); });
    const tx = await recheck(ref);
    assert.equal(tx.status, 'processing', `${paid.name} lalu ${later.name}`);
    assert.equal(tx.sn, null);
    assert.equal(ordersSent().length, 0);
  }
});

test('stok habis, harga naik, atau PremiumKita tidak menjawab: pembeli tidak ditagih', async () => {
  const first = await order();
  premiumkita.products[0].harga = 40000;
  let res = await first.buyer(`/${first.ref}/payment`, {});
  assert.equal(res.status, 409);
  assert.match(res.json.error, /Harga produk sudah berubah/);
  assert.equal(Number((await order()).tx.sell_price), 41500, 'pesanan baru masih memakai harga lama');

  const second = await order();
  const key = env.premiumkita.keyUser;
  env.premiumkita.keyUser = 'salah';
  res = await second.buyer(`/${second.ref}/payment`, {});
  env.premiumkita.keyUser = key;
  assert.equal(res.status, 503);
  assert.match(res.json.error, /Stok belum bisa dipastikan/);

  premiumkita.products[0].stok = 0;
  res = await second.buyer(`/${second.ref}/payment`, {});
  assert.equal(res.status, 409);
  assert.match(res.json.error, /tidak tersedia/);
  assert.deepEqual([...await bills(first.ref), ...await bills(second.ref)], []);
});

test('stok terakhir hanya ditagihkan ke satu pembeli, dan tagihan yang terbuka tetap bisa dibuka', async () => {
  premiumkita.products[0].stok = 1;
  const [a, b] = [await order(), await order()];
  assert.equal((await a.buyer(`/${a.ref}/payment`, {})).status, 200);
  const res = await b.buyer(`/${b.ref}/payment`, {});
  assert.equal(res.status, 409);
  assert.match(res.json.error, /pembeli lain/);
  assert.equal((await a.buyer(`/${a.ref}/payment`, {})).status, 200);
  assert.equal((await bills(a.ref)).length, 1);
});

test('jawaban order hilang: hasil diambil dari riwayat tanpa membeli lagi', async () => {
  premiumkita.after = () => { throw new Error('koneksi putus'); };
  const { ref } = await buy();
  assert.equal((await row(ref)).status, 'processing');
  premiumkita.after = null;
  premiumkita.products[0].stok = 0;
  const done = await recheck(ref);
  assert.equal(done.status, 'success');
  assert.match(done.sn, /akun@contoh/);
  assert.equal(ordersSent().length, 1);
});

test('saldo reseller kurang: tidak dianggap gagal, dikirim ulang dengan ref_id sama', async () => {
  premiumkita.before = () => Response.json({ status: 'error', error_code: 'SALDO', message: 'Saldo tidak cukup' }, { status: 400 });
  const { ref } = await buy();
  assert.equal((await recheck(ref)).status, 'processing');
  premiumkita.before = null;
  assert.equal((await recheck(ref)).status, 'success');
  assert.deepEqual(new Set(ordersSent().map((call) => call.ref_id)), new Set([ref]));
  assert.equal(premiumkita.orders.length, 1);
});

test('stok habis setelah dibayar: gagal dan ditandai untuk pengembalian dana', async () => {
  premiumkita.products[0].stok = 0;
  const { ref } = await buy();
  const failed = await row(ref);
  assert.equal(failed.status, 'failed');
  assert.ok(failed.review_at);
  assert.equal(ordersSent().length, 0);
});

test('riwayat penuh yang tidak memuat pesanan bukan bukti, jadi tidak membeli ulang', async () => {
  premiumkita.before = () => { throw new Error('koneksi putus'); };
  const { ref } = await buy();
  premiumkita.before = null;
  const now = new Date(Date.now() + 7 * 3_600_000).toISOString().slice(0, 19).replace('T', ' ');
  premiumkita.orders = Array.from({ length: 100 }, (_, i) => ({ ref_id: `LAIN-${i}`, tanggal_pesanan: now }));
  assert.equal((await recheck(ref)).status, 'processing');
  assert.equal(ordersSent().length, 1);
  premiumkita.orders.at(-1).tanggal_pesanan = '2020-01-01 00:00:00';
  assert.equal((await recheck(ref)).status, 'success');
});

test('paket yang dikerjakan admin ditunggu sampai data akunnya ada, dicek tiap jam selama 3 hari', async () => {
  premiumkita.order = { status_pesanan: 'proses', serial_number: '' };
  const { ref } = await buy();
  await query('UPDATE transactions SET check_attempts = 6 WHERE ref_id = $1', [ref]);
  let tx = await recheck(ref);
  assert.equal(tx.status, 'processing');
  assert.ok(tx.next_check_at > new Date(Date.now() + 50 * 60_000));

  premiumkita.orders[0].status_pesanan = 'sukses';
  tx = await recheck(ref);
  assert.equal(tx.status, 'processing', 'sukses tanpa data akun');
  premiumkita.orders[0].serial_number = 'Email: siap@contoh.test | Password: x';
  assert.equal((await recheck(ref)).status, 'success');
  assert.equal(ordersSent().length, 1);

  premiumkita.order = { status_pesanan: 'proses', serial_number: '' };
  const late = await buy();
  await query(`UPDATE transactions SET check_attempts = 9, paid_at = NOW() - INTERVAL '4 days' WHERE ref_id = $1`, [late.ref]);
  tx = await recheck(late.ref);
  assert.equal(tx.next_check_at, null);
  assert.ok(tx.review_at);
});

test('pembatalan oleh penyedia menjadi pesanan gagal', async () => {
  premiumkita.order = { status_pesanan: 'proses', serial_number: '' };
  const { ref } = await buy();
  premiumkita.orders[0].status_pesanan = 'dibatalkan';
  const tx = await recheck(ref);
  assert.equal(tx.status, 'failed');
  assert.ok(tx.review_at);
});
