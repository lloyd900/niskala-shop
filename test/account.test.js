import { test } from 'node:test';
import assert from 'node:assert/strict';
import { app, query, env } from './support/shop.js';

const post = (body, cookie = '') => ({
  method: 'POST',
  headers: { 'content-type': 'application/json', ...(cookie ? { cookie } : {}) },
  body: JSON.stringify(body),
});

test('akun baru dapat login, mengatur profil, melihat riwayat, dan menghubungkan pesanan', async () => {
  env.earlyAccess = false;
  const email = `account-${Date.now()}@example.test`;
  const registered = await app.request('/api/account/register', post({
    name: 'Akun Uji', email, password: 'Account123!',
  }));
  assert.equal(registered.status, 201, await registered.clone().text());
  const setCookie = registered.headers.getSetCookie().find((value) => value.startsWith('niskala_account='));
  assert.match(setCookie, /Path=\/api(?:;|$)/);
  const cookie = setCookie.split(';')[0];
  const created = (await registered.json()).data;
  assert.equal(created.email, email);
  assert.equal(created.role, 'user');

  const order = await app.request('/api/orders/prepaid', post({
    buyer_sku_code: 'tsel20', customer_no: '081200000000',
  }, cookie));
  assert.equal(order.status, 201, await order.clone().text());
  const reference = (await order.json()).data.ref_id;
  const row = await query('SELECT user_id FROM transactions WHERE ref_id = $1', [reference]);
  assert.equal(Number(row.rows[0].user_id), created.id);

  const invoice = await app.request(`/api/orders/${reference}`, { headers: { cookie } });
  assert.equal(invoice.status, 200, await invoice.clone().text());
  const payment = await app.request(`/api/orders/${reference}/payment`, post({}, cookie));
  assert.equal(payment.status, 200, await payment.clone().text());
  const otherAccount = await app.request('/api/account/register', post({
    name: 'Akun Lain', email: `other-${Date.now()}@example.test`, password: 'Other123!',
  }));
  const otherCookie = otherAccount.headers.getSetCookie().find((value) => value.startsWith('niskala_account=')).split(';')[0];
  assert.equal((await app.request(`/api/orders/${reference}`, {
    headers: { cookie: otherCookie },
  })).status, 404);

  const summary = await app.request('/api/account/summary', { headers: { cookie } });
  assert.equal(summary.status, 200, await summary.clone().text());
  const details = (await summary.json()).data;
  assert.equal(details.balance, 0);
  assert.equal(details.transactions[0].ref_id, reference);

  const changedEmail = `changed-${Date.now()}@example.test`;
  const emailResponse = await app.request('/api/account/email', post({
    currentPassword: 'Account123!', email: changedEmail,
  }, cookie));
  assert.equal(emailResponse.status, 200, await emailResponse.clone().text());

  const passwordResponse = await app.request('/api/account/password', post({
    currentPassword: 'Account123!', newPassword: 'Changed123!',
  }, cookie));
  assert.equal(passwordResponse.status, 200, await passwordResponse.clone().text());
  assert.equal((await app.request('/api/account/summary', { headers: { cookie } })).status, 401);

  const updatedCookie = passwordResponse.headers.getSetCookie().find((value) => value.startsWith('niskala_account=')).split(';')[0];
  const login = await app.request('/api/account/login', post({
    email: changedEmail, password: 'Changed123!',
  }));
  assert.equal(login.status, 200, await login.clone().text());
  assert.equal((await app.request('/api/account/summary', {
    headers: { cookie: updatedCookie },
  })).status, 200);
});


test('label peran dan sesi pelanggan tidak cukup untuk akses tim', async () => {
  const registration = await app.request('/api/account/register', post({
    name: 'Akun Staf', email: 'staff@example.test', password: 'TestStaff123!', role: 'owner', early_access: true,
  }));
  const cookie = registration.headers.get('set-cookie').split(';')[0];
  const member = (await registration.json()).data;
  assert.equal(member.role, 'user');
  for(const role of ['admin','mod','finance','developer','owner','reseller','user']) {
    await query('UPDATE users SET role=$1,early_access=TRUE WHERE id=$2',[role,member.id]);
    for(const path of ['admin/dashboard','admin/products','admin/orders','team/users']) {
      assert.equal((await app.request('/api/'+path,{headers:{cookie}})).status,401);
    }
  }
  assert.equal((await app.request('/api/account/logout',post({},cookie))).status,200);
  assert.equal((await app.request('/api/account/me',{headers:{cookie}})).status,401);
});
