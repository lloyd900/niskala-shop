// Toko uji tanpa jaringan: PostgreSQL sementara di memori, VIPayment, MeldaPay dan PremiumKita tiruan.
import { after, before, beforeEach } from 'node:test';
import { createHash, createHmac } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';

const MELDAPAY_SECRET = 'rahasia-meldapay-tes';
Object.assign(process.env, {
  APP_MODE: 'development',
  EARLY_ACCESS_MODE: 'false',
  DATABASE_URL: 'postgres://tidak-dipakai.invalid/uji',
  MIN_MARGIN_IDR: '500',
  APP_BASE_URL: 'http://localhost:3000',
  ADMIN_API_TOKEN: 'token-admin-khusus-uji-123',
  DEFAULT_MARKUP_IDR: '1500',
  PREMIUMKITA_MARKUP_IDR: '1500',
  PREMIUMKITA_ID_USER: 'PKUJI',
  PREMIUMKITA_KEY_USER: 'kunci-premium-uji',
  VIPAYMENT_API_ID: 'vip-uji',
  VIPAYMENT_API_KEY: 'kunci-vip-uji',
  VIPAYMENT_CALLBACK_URL: 'http://localhost:3000/api/webhooks/vipayment',
  MELDAPAY_API_KEY: 'SBX_uji',
  MELDAPAY_WEBHOOK_SECRET: MELDAPAY_SECRET,
});

export const { pool, withTransaction } = await import('../../src/config/db.js');
export const { env } = await import('../../src/config/env.js');
export const premium = await import('../../src/services/premiumService.js');
export const service = await import('../../src/services/orderService.js');
export const payments = await import('../../src/services/paymentService.js');
export const { app } = await import('../../src/app.js');
env.meldapay.gapMs = 0;

export const OWNER = 'a'.repeat(64);
export const pulsa = { buyer_sku_code: 'tsel20', customer_no: '081200000000' };

export const supplier = { sent: [], reply: {}, catalog: { prepaid: [], game: [] } };

/**
 * MeldaPay tiruan sesuai dokumentasinya: tidak mengenal nomor pesanan, dan setiap permintaan membuat tagihan baru.
 * calls: semua permintaan. before dan after: dijalankan sebelum dan sesudah tagihan dibuat.
 * busy: jumlah permintaan berikutnya yang ditolak karena terlalu cepat. buyerPaysFee: biaya ditanggung pembeli.
 */
export const gateway = { calls: [], bills: new Map(), before: null, after: null, busy: 0, buyerPaysFee: false };

async function gatewayFetch(address, { method = 'GET', headers }) {
  const url = new URL(address);
  const action = url.pathname.split('/').at(-2);
  gateway.calls.push({ method, action, query: Object.fromEntries(url.searchParams), key: headers['X-API-Key'] });
  if (gateway.busy > 0) {
    gateway.busy -= 1;
    return Response.json({ success: false, message: 'Terlalu banyak request. Tunggu 1 detik lalu coba lagi.' });
  }
  if (action === 'check') {
    const { qr_string: _qr, success: _success, ...bill } = gateway.bills.get(url.searchParams.get('invoice_id')) ?? {};
    return bill.invoice_id ? Response.json(bill) : Response.json({ error: 'Invoice tidak ditemukan' }, { status: 404 });
  }
  const refused = await gateway.before?.();
  if (refused) return refused;
  const amount = Number(url.searchParams.get('amount'));
  const fee = Math.ceil(amount * 0.007) + 100;
  const id = `SBX-INV-${String(gateway.bills.size + 1).padStart(4, '0')}`;
  const bill = {
    success: true, invoice_id: id, amount, fee, total: amount + (gateway.buyerPaysFee ? fee : 0),
    net_amount: amount - (gateway.buyerPaysFee ? 0 : fee), status: 'pending',
    qris_image: `https://meldapay.com/sandbox/qr/${id}.svg`, qr_string: `SANDBOX-QRIS-${id}`,
    payment_link: `https://meldapay.com/payment/${id}`, expired_at: new Date(Date.now() + 3_600_000).toISOString(),
    callback_url: '', ...(headers['X-API-Key'].startsWith('SBX_') && { sandbox: true }),
  };
  gateway.bills.set(id, bill);
  await gateway.after?.(bill);
  return Response.json(bill);
}
/** Tagihan milik satu pesanan, terlama lebih dulu. */
export const bills = async (ref) => (await query(
  'SELECT provider_id FROM payments WHERE ref_id = $1 AND provider_id IS NOT NULL ORDER BY created_at', [ref]
)).rows.map((payment) => gateway.bills.get(payment.provider_id));

/**
 * PremiumKita tiruan sesuai dokumentasinya: ref_id sama mengembalikan pesanan yang sama tanpa memotong saldo lagi.
 * products: katalog. orders: riwayat. calls: semua permintaan. before dan after: dijalankan sebelum dan sesudah order.
 * busy: jumlah permintaan baca berikutnya yang ditolak karena terlalu cepat.
 */
export const premiumkita = { products: [], orders: [], calls: [], order: {}, before: null, after: null, busy: 0 };

async function premiumkitaFetch({ method, body }) {
  const input = Object.fromEntries(new URLSearchParams(body));
  premiumkita.calls.push(input);
  if (method !== 'POST' || input.key_user !== 'kunci-premium-uji') {
    return Response.json({ status: 'error', error_code: 'UNAUTHORIZED', message: 'Ditolak' }, { status: 401 });
  }
  if (input.koneksi !== 'order' && premiumkita.busy > 0) {
    premiumkita.busy -= 1;
    return Response.json({ status: 'error', error_code: 'RATE_LIMIT_EXCEEDED', message: 'Terlalu cepat' }, { status: 429 });
  }
  const product = premiumkita.products.find((item) => item.id_produk === input.id_produk);
  if (input.koneksi === 'get_ready_product') {
    const groups = Map.groupBy(premiumkita.products.filter((item) => item.stok > 0), (item) => item.nama_kategori);
    return Response.json({ status: 'success', data: [...groups].map(([nama_kategori, produk]) => ({ nama_kategori, produk })) });
  }
  if (input.koneksi === 'get_stok_by_id') {
    return Response.json(product?.stok > 0 ? [{ ...product, harga: String(product.harga), serial_number: '[TERKUNCI]' }] : []);
  }
  if (input.koneksi === 'get_riwayat') {
    return Response.json(premiumkita.orders.map(({ serial_number, ...order }) => ({ ...order, sn: serial_number })));
  }
  const refused = await premiumkita.before?.();
  if (refused) return refused;
  let order = premiumkita.orders.find((item) => item.ref_id === input.ref_id);
  if (!order) {
    product.stok -= 1;
    order = {
      ref_id: input.ref_id, id_produk: input.id_produk, harga: String(product.harga), status_pesanan: 'sukses',
      tanggal_pesanan: new Date(Date.now() + 7 * 3_600_000).toISOString().slice(0, 19).replace('T', ' '),
      serial_number: 'Email: akun@contoh.test | Password: Rahasia|123 | Profile: Slot 2', ...premiumkita.order,
    };
    premiumkita.orders.unshift(order);
  }
  await premiumkita.after?.();
  return Response.json({ status: 'success', data: order });
}

let lock = Promise.resolve();
// PGlite hanya punya satu koneksi, jadi transaksi dijalankan bergiliran.
pool.connect = async () => {
  const previous = lock;
  let release;
  lock = new Promise((resolve) => { release = resolve; });
  await previous;
  return { query: (sql, params) => db.query(sql, params), release };
};
pool.query = async (sql, params) => {
  const client = await pool.connect();
  try { return await client.query(sql, params); } finally { client.release(); }
};

let db;
const realFetch = globalThis.fetch;
const realError = console.error;
before(async () => {
  db = await PGlite.create();
  const schema = readFileSync(new URL('../../database/schema.sql', import.meta.url), 'utf8');
  await db.exec(schema);
  await db.exec(schema); // skema harus aman dijalankan ulang
  await db.exec(`INSERT INTO users (name, email, phone, role) VALUES ('Demo Member', 'demo@ppob.local', '081234567890', 'user');
    INSERT INTO wallets (user_id, balance) SELECT id, 250000 FROM users`);
  await db.exec(`INSERT INTO products (buyer_sku_code, product_name, category, brand, product_type, base_price, markup_price, supplier)
    VALUES ('tsel20', 'Pulsa Telkomsel 20.000', 'Pulsa', 'TELKOMSEL', 'prepaid', 20000, 1000, 'vipayment'),
           ('tipis', 'Pulsa margin tipis', 'Pulsa', 'TELKOMSEL', 'prepaid', 20000, 100, 'vipayment')`);
  console.error = () => {};
  globalThis.fetch = async (url, options) => {
    if (String(url).startsWith('https://meldapay.com/api/v1/')) return gatewayFetch(url, options);
    if (String(url) === 'https://premiumkita.com/app/') return premiumkitaFetch(options);
    if (!String(url).startsWith('https://vip-reseller.co.id/api/')) throw new Error('URL uji tidak dikenal');
    const body = Object.fromEntries(new URLSearchParams(options.body));
    if (body.type === 'services') {
      const type = new URL(url).pathname.endsWith('/game-feature') ? 'game' : 'prepaid';
      return Response.json({ result: true, data: supplier.catalog[type] });
    }
    supplier.sent.push(body);
    const reply = typeof supplier.reply === 'function' ? await supplier.reply(body) : supplier.reply;
    const data = { trxid: body.trxid || 'VP' + supplier.sent.length, status: vipStatus(reply.status), note: reply.sn };
    return Response.json({ result: true, message: reply.message, data: body.type === 'status' ? [data] : data });
  };
});
beforeEach(async () => {
  supplier.sent = [];
  supplier.reply = { status: 'Sukses', sn: 'TOKEN-RAHASIA' };
  supplier.catalog = { prepaid: [], game: [] };
  Object.assign(gateway, { calls: [], bills: new Map(), before: null, after: null, busy: 0, buyerPaysFee: false });
  Object.assign(premiumkita, { products: [], orders: [], calls: [], order: {}, before: null, after: null, busy: 0 });
  await db.exec('TRUNCATE team_members, team_sessions, team_events, team_refunds, request_limits, settings, refund_targets, order_resolutions, payments, wallet_mutations, transactions, webhook_logs, early_access_accounts, early_access_invites RESTART IDENTITY; UPDATE wallets SET balance = 250000');
  await db.exec("DELETE FROM users WHERE email <> 'demo@ppob.local'");
});
after(async () => {
  globalThis.fetch = realFetch;
  console.error = realError;
  await db.close();
});

let visitors = 0;
/** Browser mini: menyimpan cookie sesi seperti pelanggan sungguhan, dengan alamat internet sendiri. */
export function visitor(address = `10.0.${Math.floor((visitors += 1) / 250)}.${visitors % 250}`) {
  let cookie = '';
  return async (path, body) => {
    const res = await app.request(`/api/orders${path}`, {
      method: body ? 'POST' : 'GET',
      headers: { 'Content-Type': 'application/json', ...(cookie ? { cookie } : {}) },
      body: body && JSON.stringify(body),
    }, { incoming: { socket: { remoteAddress: address } } });
    const set = res.headers.getSetCookie()[0];
    if (set) cookie = set.split(';')[0];
    return { status: res.status, json: await res.json(), set };
  };
}
const vipStatus = status => ({ Sukses:'success', Gagal:'error', Pending:'waiting' }[status] || status);
export async function webhook(data) {
  const trxid = data.trxid || (await row(data.ref_id))?.provider_rc || 'unknown';
  const body = JSON.stringify({ data: { trxid, status: vipStatus(data.status), note: data.sn } });
  const signature = createHash('md5').update('vip-ujikunci-vip-uji').digest('hex');
  return app.request('/api/webhooks/vipayment', { method: 'POST', body, headers: { 'x-client-signature': signature } });
}
/** Kabar pembayaran dari MeldaPay untuk satu tagihan. sign menerima fungsi tanda tangan, untuk membuat yang palsu. */
export function paidWebhook({ invoice_id, amount, fee, total, net_amount }, { event = 'deposit.paid', sign, ...change } = {}) {
  const body = JSON.stringify({
    event, data: { invoice_id, amount, fee, total, net_amount, status: 'paid', ...change }, timestamp: new Date().toISOString(),
  });
  const hmac = (secret, text = body) => createHmac('sha256', secret).update(text).digest('hex');
  const signature = sign ? sign(hmac) : hmac(MELDAPAY_SECRET);
  return app.request('/api/webhooks/meldapay', { method: 'POST', body, headers: signature ? { 'x-signature': signature } : {} });
}
/** Pembayaran sah tanpa melewati MeldaPay, untuk menguji aturan pesanan dan pengiriman saja. */
export async function pay(ref, payment) {
  const order = await withTransaction((client) => service.claimPaidOrder(client, ref, payment));
  return order ? service.sendPaidOrder(order) : row(ref);
}
export const query = (sql, params) => pool.query(sql, params);
export const demo = async () => (await query('SELECT u.id, w.balance FROM users u JOIN wallets w ON w.user_id = u.id')).rows[0];
export const row = async (ref) => (await query('SELECT * FROM transactions WHERE ref_id = $1', [ref])).rows[0];
