import { Hono } from 'hono';
import { readBody, PublicError } from '../utils/input.js';
import { limitVisits } from '../utils/visitor.js';
import {
  changeAccountEmail, changeAccountPassword, closeAccountSession, currentAccount,
  loginAccount, readAccountSummary, registerAccount,
} from '../services/accountService.js';

export const accountRoute = new Hono();

accountRoute.onError((error, c) => {
  if (error instanceof PublicError) return c.json({ ok: false, error: error.message }, error.status);
  console.error('Account:', error.message);
  return c.json({ ok: false, error: 'Akun sedang gangguan. Coba lagi.' }, 500);
});

accountRoute.get('/me', async (c) => {
  const account = await currentAccount(c);
  if (!account) return c.json({ ok: false, error: 'Silakan masuk ke akun' }, 401);
  return c.json({ ok: true, data: account });
});

accountRoute.post('/register', limitVisits(20, 15), async (c) =>
  c.json({ ok: true, data: await registerAccount(c, await readBody(c)) }, 201));

accountRoute.post('/login', limitVisits(30, 15), async (c) =>
  c.json({ ok: true, data: await loginAccount(c, await readBody(c)) }));

accountRoute.post('/logout', async (c) => {
  await closeAccountSession(c);
  return c.json({ ok: true, data: {} });
});

accountRoute.get('/summary', async (c) =>
  c.json({ ok: true, data: await readAccountSummary(c) }));

accountRoute.post('/email', limitVisits(20, 15), async (c) =>
  c.json({ ok: true, data: await changeAccountEmail(c, await readBody(c)) }));

accountRoute.post('/password', limitVisits(20, 15), async (c) =>
  c.json({ ok: true, data: await changeAccountPassword(c, await readBody(c)) }));
