// Dashboard admin: login, kontak toko, margin, dan tampil/sembunyi produk.
import { beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { app, env, premium, premiumkita, query, supplier, visitor } from './support/shop.js';

const TOKEN = env.adminApiToken;
const post = (body) => ({ method: 'POST', body: JSON.stringify(body) });
const netflix = (extra) => ({ id_produk: '101', nama_kategori: 'Aplikasi Premium', nama_produk: 'Netflix 1 Bulan', harga: 23000, stok: 5, ...extra });

async function admin(path, options = {}, cookie = '') {
  const res = await app.request(`/api/admin${path}`, { ...options, headers: { cookie } });
  return { status: res.status, set: res.headers.getSetCookie()[0], ...(await res.json()) };
}
async function login() {
  const res = await admin('/login', post({ token: TOKEN }));
  assert.equal(res.status, 200);
  const cookie = res.set.split(';')[0];
  return Object.assign((path, body) => admin(path, body && post(body), cookie), { cookie, set: res.set });
}
const catalogue = async () => (await (await app.request('/api/products')).json()).data;
const shop = async () => (await (await app.request('/api/shop')).json()).data;

beforeEach(async () => {
  env.adminApiToken = TOKEN;
  await query(`DELETE FROM products WHERE supplier = 'premiumkita'`);
  await query('UPDATE products SET shop_active = TRUE, buyer_product_status = TRUE, seller_product_status = TRUE');
});

test('semua data admin tertutup tanpa login yang sah', async () => {
  const paths = [['/dashboard'], ['/products'], ['/products', post({ sku: 'tsel20', shop_active: false })],
    ['/chat', post({link:'', enabled:false})], ['/footer', post({})], ['/whatsapp', post({ whatsapp: '081234567890' })],
    ['/premium/markup', post({ markup_price: 1 })], ['/premium/sync', post({})], ['/vipayment/sync', post({})]];
  const { cookie } = await login();
  const [expires, signature] = cookie.split('=')[1].split('.');
  const old = Math.floor(Date.now() / 1000) - 1;
  for (const bad of ['', 'ppob_admin=', `ppob_admin=${old}.${signature}`, `ppob_admin=${Number(expires) + 1}.${signature}`, `ppob_admin=${expires}.`]) {
    for (const [path, options] of paths) assert.equal((await admin(path, options, bad)).status, 401, `${path} ${bad}`);
  }
  assert.equal((await admin('/login', post({ token: 'salah' }))).status, 401);
  assert.equal((await admin('/login', post({}))).status, 401);
  assert.equal((await catalogue()).some((p) => p.buyer_sku_code === 'tsel20'), true);
  assert.equal((await shop()).support, null);
});

test('token contoh dan token pendek ditolak, dan mengganti token menutup sesi lama', async () => {
  const as = await login();
  assert.equal((await as('/dashboard')).status, 200);
  assert.match(as.set, /HttpOnly/);
  assert.match(as.set, /SameSite=Strict/);
  env.adminApiToken = 'token-baru-yang-panjang-456';
  assert.equal((await as('/dashboard')).status, 401);
  for (const token of ['', 'pendek', 'ganti-dengan-admin-token-rahasia']) {
    env.adminApiToken = token;
    assert.equal((await admin('/login', post({ token }))).status, 503);
    const headers = { 'x-admin-token': token };
    assert.equal((await app.request('/api/products/sync/premium', { method: 'POST', headers })).status, 401);
  }
});

test('token salah dibatasi per alamat, di semua rute yang menerima token', async () => {
  const from = (address, token) => app.request('/api/products/balance/vipayment', { headers: { 'x-admin-token': token, 'x-forwarded-for': address } });
  env.appBaseUrl = 'https://toko.test';
  try {
    for (let i = 0; i < 10; i += 1) assert.equal((await from(`${i}.palsu, 203.0.113.5`, 'salah')).status, 401);
    // Alamat palsu di depan tidak berpengaruh, dan token yang benar pun menunggu
    const blocked = await app.request('/api/admin/login', { ...post({ token: TOKEN }), headers: { 'x-forwarded-for': '9.9.9.9, 203.0.113.5' } });
    assert.equal(blocked.status, 429);
    assert.match((await blocked.json()).error, /15 menit/);
    // Pemilik dari alamat lain tetap bisa masuk
    const owner = await app.request('/api/admin/login', { ...post({ token: TOKEN }), headers: { 'x-forwarded-for': '198.51.100.7' } });
    assert.equal(owner.status, 200);
    assert.match(owner.headers.getSetCookie()[0], /Secure/);
  } finally {
    env.appBaseUrl = 'http://localhost:3000';
  }
});

test('nomor WhatsApp dirapikan, diperiksa, lalu tampil ke pembeli', async () => {
  const as = await login();
  for (const whatsapp of ['0812-3456-7890', '+62 812 3456 7890', '81234567890']) {
    assert.equal((await as('/whatsapp', { whatsapp })).data.whatsapp, '6281234567890');
  }
  assert.deepEqual((await shop()).support, { label: 'WhatsApp 0812-3456-7890', href: 'https://wa.me/6281234567890' });
  for (const whatsapp of ['12345', 'javascript:alert(1)', '0215550000']) assert.equal((await as('/whatsapp', { whatsapp })).status, 400);
  assert.equal((await as('/whatsapp', { whatsapp: '' })).data.whatsapp, null);
  assert.equal((await shop()).support, null);
});

test('margin premium berlaku untuk semua paket dan paket baru, margin satu paket bisa berbeda', async () => {
  const as = await login();
  premiumkita.products = [netflix()];
  assert.equal((await as('/premium/sync', {})).data.synced, 1);
  assert.equal((await as('/premium/markup', { markup_price: 5000 })).data.updated, 1);
  premiumkita.products.push(netflix({ id_produk: '102', nama_produk: 'Canva Pro', harga: 500 }));
  await premium.syncPremiumProducts();
  const price = async (sku) => Number((await catalogue()).find((p) => p.buyer_sku_code === sku).sell_price);
  assert.equal(await price('premiumkita-101'), 28000);
  assert.equal(await price('premiumkita-102'), 5500);
  assert.equal(await price('tsel20'), 21000, 'margin VIPayment ikut berubah');

  assert.equal((await as('/products', { sku: 'premiumkita-101', markup_price: 9000 })).data.markup_price, 9000);
  await premium.syncPremiumProducts();
  assert.equal(await price('premiumkita-101'), 32000);
  for (const markup_price of [-1, 1.5, '5000', 1_000_001, null]) {
    assert.equal((await as('/premium/markup', { markup_price })).status, 400, String(markup_price));
  }
  assert.equal((await as('/products', { sku: 'tidak-ada', markup_price: 1 })).status, 400);
});

test('sinkron VIPayment dari dashboard dan tampilkan produk yang tidak tersedia tanpa bisa dibeli', async () => {
  const as = await login();
  supplier.catalog = {
    prepaid: [
      { code: 'tsel20', name: 'Telkomsel 20.000', category: 'Pulsa', brand: 'TELKOMSEL', price: { basic: 20000 }, status: 'available' },
      { code: 'tsel-habis', name: 'Telkomsel 10.000', category: 'Pulsa', brand: 'TELKOMSEL', price: { basic: 10000 }, status: 'empty' },
    ],
    game: [],
  };
  const result = await as('/vipayment/sync', {});
  assert.equal(result.status, 200);
  assert.deepEqual(result.data, { synced: 2, hidden: 1, prepaidCount: 2, gameCount: 0 });

  const catalogResponse = await app.request('/api/products?category=Pulsa');
  const catalog = (await catalogResponse.json()).data;
  assert.equal(catalog.find((product) => product.buyer_sku_code === 'tsel20').available, true);
  assert.equal(catalog.find((product) => product.buyer_sku_code === 'tsel-habis').available, false);
  assert.equal(catalog.find((product) => product.buyer_sku_code === 'tipis').available, false);

  const refused = await visitor()('/prepaid', { buyer_sku_code: 'tsel-habis', customer_no: '081200000000' });
  assert.equal(refused.status, 400);
});

test('sinkron VIPayment menyimpan seluruh produk saat katalog melewati batas batch', async () => {
  const as = await login();
  supplier.catalog.prepaid = Array.from({ length: 251 }, (_, index) => ({
    code: `sync-${index}`,
    name: `Produk ${index}`,
    category: 'Umum',
    brand: 'Uji',
    price: { basic: 1000 + index },
  }));

  const result = await as('/vipayment/sync', {});
  assert.equal(result.status, 200);
  assert.equal(result.data.synced, 251);
  const count = await query(`SELECT COUNT(*)::int AS count FROM products WHERE supplier = 'vipayment' AND buyer_sku_code LIKE 'sync-%'`);
  assert.equal(count.rows[0].count, 251);
});

test('katalog pembeli bisa dimuat bertahap tanpa kehilangan produk sesudah batas halaman', async () => {
  await query(`INSERT INTO products (buyer_sku_code, product_name, category, brand, product_type, base_price, markup_price, supplier)
    SELECT 'bulk-' || i, 'Produk ' || i, 'Bulk', 'Bulk', 'prepaid', 1000, 100, 'vipayment'
    FROM generate_series(1, 260) AS i`);
  const pages = [];
  for (const offset of [0, 250]) {
    const response = await app.request(`/api/products?category=Bulk&offset=${offset}`);
    pages.push(...(await response.json()).data);
  }
  assert.equal(pages.length, 260);
});

test('produk yang disembunyikan tidak bisa dibeli, dan sinkronisasi tidak memunculkannya lagi', async () => {
  const as = await login();
  premiumkita.products = [netflix()];
  await premium.syncPremiumProducts();
  const buyer = visitor();
  const order = await buyer('/prepaid', { buyer_sku_code: 'tsel20', customer_no: '081200000000' });
  for (const sku of ['premiumkita-101', 'tsel20']) {
    assert.equal((await as('/products', { sku, shop_active: false })).data.shop_active, false);
  }
  await premium.syncPremiumProducts();
  const skus = (await catalogue()).map((p) => p.buyer_sku_code);
  for (const sku of ['premiumkita-101', 'tsel20']) assert.equal(skus.includes(sku), false, sku);
  assert.equal((await buyer('/prepaid', { buyer_sku_code: 'tsel20', customer_no: '081200000000' })).status, 400);
  // Pesanan yang sudah dibuat sebelum produk disembunyikan juga tidak ditagih
  assert.equal((await buyer(`/${order.json.data.ref_id}/payment`, { name: 'Uji', contact: 'a@contoh.test' })).status, 409);
  assert.equal((await as('/products', { sku: 'tsel20', shop_active: true })).data.shop_active, true);
  assert.equal((await as('/products', { sku: 'tsel20', shop_active: 'ya' })).status, 400);
});

test('daftar produk bisa dicari, disaring, dan dilanjutkan', async () => {
  const as = await login();
  premiumkita.products = Array.from({ length: 35 }, (_, i) => netflix({ id_produk: `${200 + i}`, harga: 1000 + i }));
  await premium.syncPremiumProducts();
  const first = (await as('/products?supplier=premiumkita')).data;
  assert.equal(first.total, 35);
  assert.equal(first.items.length, 30);
  const rest = (await as('/products?supplier=premiumkita&offset=30')).data.items;
  assert.equal(new Set([...first.items, ...rest].map((p) => p.buyer_sku_code)).size, 35);
  assert.equal((await as('/products?search=TELKOMSEL')).data.items.every((p) => p.brand === 'TELKOMSEL'), true);
  assert.equal((await as(`/products?search=${encodeURIComponent("' OR 1=1 --")}`)).data.total, 0);
  const { premium: counts } = (await as('/dashboard')).data;
  assert.deepEqual([counts.total, counts.sold], [35, 35]);
});

test('tawk.to hanya aktif setelah dipilih admin pada toko produksi', async (t) => {
  const { mode, adminOnly } = env;
  t.after(() => Object.assign(env, { mode, adminOnly }));
  const as = await login();
  const ids = '0123456789abcdef01234567/default';
  const link = 'https://tawk.to/chat/' + ids;
  const save = (link, enabled) => as('/chat', { link, enabled });
  assert.deepEqual((await as('/dashboard')).data.chat, { enabled:false, link:'', can_enable:false });
  assert.equal((await shop()).chat_url, null);
  const saved = await save(link + '?layout=modern', false);
  assert.equal(saved.data.chat.link, link);
  assert.equal((await save(link, true)).status, 409);
  assert.equal((await shop()).chat_url, null);
  env.mode = 'production';
  assert.equal((await shop()).chat_url, null);
  assert.equal((await save('https://embed.tawk.to/' + ids, true)).status, 200);
  assert.equal((await shop()).chat_url, link);
  for (const invalid of ['', null, 'https://tawk.to.invalid/chat/' + ids, 'http://tawk.to/chat/' + ids,
    'https://tawk.to/chat/invalid/default', link + '?tags=example', link + '/other', '<script src="' + link + '"></script>']) {
    assert.equal((await save(invalid, true)).status, 400);
  }
  assert.equal((await save(link, 'false')).status, 400);
  assert.equal((await shop()).chat_url, link);
  env.adminOnly = true;
  assert.equal((await shop()).chat_url, null);
  env.adminOnly = false;
  assert.equal((await save(link, false)).data.chat.link, link);
  assert.equal((await shop()).chat_url, null);
  assert.equal((await save('', false)).data.chat.link, '');
});

test('footer hanya menampilkan kontak publik yang valid dari admin', async () => {
  const as = await login();
  const footer = {email:'cs@example.com',facebook:'https://www.facebook.com/toko',x:'https://x.com/toko',
    tiktok:'https://www.tiktok.com/@toko',discord:'https://discord.gg/toko',instagram:'https://instagram.com/toko/'};
  assert.deepEqual((await as('/footer', {...footer, token:'private'})).data.footer, footer);
  for (const bad of [{x:'https://x.com.example.org/test'}, {facebook:'javascript:alert(1)'},
    {discord:'https://discord.gg/'}, {email:'salah'}, {email:'store@example.org?cc=x'}, {tiktok:42}]) {
    assert.equal((await as('/footer', bad)).status, 400);
  }
  assert.deepEqual((await shop()).footer, footer);
  assert.deepEqual((await as('/dashboard')).data.footer, footer);
  await as('/footer', {email:'  '});
  assert.deepEqual((await shop()).footer, {});
});

test('logout admin mencabut cookie lama di server', async () => {
  const as = await login();
  assert.equal((await as('/logout', {})).status, 200);
  assert.equal((await as('/dashboard')).status, 401);
  assert.equal((await (await login())('/dashboard')).status, 200);
});
