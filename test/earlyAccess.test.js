import { afterEach, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { app, env } from './support/shop.js';

const TOKEN = env.adminApiToken;
const post = (body) => ({ method: 'POST', body: JSON.stringify(body), headers: { 'content-type': 'application/json' } });
const original = { earlyAccess: env.earlyAccess, adminOnly: env.adminOnly };

beforeEach(() => {
  env.earlyAccess = true;
  env.adminOnly = false;
});
afterEach(() => Object.assign(env, original));

async function admin(path, options = {}, cookie = '') {
  const res = await app.request(`/api/admin${path}`, {
    ...options,
    headers: { ...options.headers, ...(cookie ? { cookie } : {}) },
  });
  return { status: res.status, set: res.headers.getSetCookie()[0], ...(await res.json()) };
}

async function adminSession() {
  const result = await admin('/login', post({ token: TOKEN }));
  assert.equal(result.status, 200);
  const cookie = result.set.split(';')[0];
  return (path, options = {}) => admin(path, options, cookie);
}

test('Early Access hanya menerima akun dari undangan admin dan tidak membatasi jumlahnya menjadi tiga', async () => {
  const as = await adminSession();
  const invites = [];
  for (let i = 1; i <= 4; i += 1) {
    const result = await as('/early-access/invites', post({ label: `Tester ${i}` }));
    assert.equal(result.status, 201);
    assert.match(result.data.token, /^[A-Za-z0-9_-]{40,50}$/);
    invites.push(result.data);
  }

  const listed = await as('/early-access');
  assert.equal(listed.data.invites.length, 4);
  assert.equal('token' in listed.data.invites[0], false);

  for (let i = 0; i < invites.length; i += 1) {
    const email = `tester${i + 1}@example.test`;
    const registered = await app.request('/api/early-access/register', post({
      invite: invites[i].token, email, password: 'Tester123!',
    }));
    assert.equal(registered.status, 201);
    assert.equal((await registered.json()).data.email, email);
    const repeated = await app.request('/api/early-access/register', post({
      invite: invites[i].token, email: `other${i + 1}@example.test`, password: 'Tester123!',
    }));
    assert.equal(repeated.status, 400);
  }

  assert.deepEqual((await (await app.request('/api/early-access/status')).json()).data.accounts, 4);
  assert.equal((await app.request('/api/early-access/register', post({
    email: 'random@example.test', password: 'Tester123!',
  }))).status, 400);
});

test('password tester memerlukan 8 karakter, huruf kapital, angka, dan simbol', async () => {
  const as = await adminSession();
  const invite = (await as('/early-access/invites', post({ label: 'Uji password' }))).data.token;
  for (const password of ['Ab1!cde', 'abcdefg1!', 'Abcdefghi!', 'Abcdefghi1']) {
    const result = await app.request('/api/early-access/register', post({
      invite, email: 'password@example.test', password,
    }));
    assert.equal(result.status, 400, password);
  }
  const accepted = await app.request('/api/early-access/register', post({
    invite, email: 'password@example.test', password: 'Ab1!cdef',
  }));
  assert.equal(accepted.status, 201);
});

test('login tester membuka API toko, dan admin dapat langsung mencabut sesi tester', async () => {
  const as = await adminSession();
  const invite = await as('/early-access/invites', post({ label: 'Tester akses' }));
  const token = invite.data.token;
  await app.request('/api/early-access/register', post({
    invite: token, email: 'tester@example.test', password: 'Tester123!',
  }));

  assert.equal((await app.request('/api/products')).status, 401);
  assert.equal((await app.request('/api/shop')).status, 401);
  assert.equal((await app.request('/api/orders/prepaid', post({}))).status, 401);

  const login = await app.request('/api/early-access/login', post({
    email: 'TESTER@example.test', password: 'Tester123!',
  }));
  assert.equal(login.status, 200, await login.clone().text());
  const cookie = login.headers.getSetCookie()[0].split(';')[0];
  const products = await app.request('/api/products', { headers: { cookie } });
  assert.equal(products.status, 200, await products.text());
  assert.equal((await app.request('/api/shop', { headers: { cookie } })).status, 200);
  assert.equal((await app.request('/api/early-access/login', post({
    email: 'tester@example.test', password: 'password-salah',
  }))).status, 401);

  const accountId = (await login.json()).data.id;
  assert.equal((await as(`/early-access/accounts/${accountId}`, { method: 'DELETE' })).status, 200);
  assert.equal((await app.request('/api/products', { headers: { cookie } })).status, 401);
});

test('admin dapat mencabut undangan dan undangan yang dicabut tidak dapat didaftarkan', async () => {
  const as = await adminSession();
  const invite = await as('/early-access/invites', post({ label: 'Cabut undangan' }));
  assert.equal((await as(`/early-access/invites/${invite.data.id}`, { method: 'DELETE' })).status, 200);
  const result = await app.request('/api/early-access/register', post({
    invite: invite.data.token, email: 'tester@example.test', password: 'Tester123!',
  }));
  assert.equal(result.status, 400);
});

test('sesi admin tetap mendapat akses Early Access dengan cookie API yang sesuai', async () => {
  const login = await admin('/login', post({ token: TOKEN }));
  assert.equal(login.status, 200);
  assert.match(login.set, /Path=\/api(?:;|$)/);
  const cookie = login.set.split(';')[0];
  const account = await app.request('/api/account/me', { headers: { cookie } });
  assert.equal(account.status, 200);
  const data = (await account.json()).data;
  assert.equal(data.admin_session, true);
  assert.equal(data.early_access, true);
  assert.equal((await app.request('/api/products', { headers: { cookie } })).status, 200);
});
