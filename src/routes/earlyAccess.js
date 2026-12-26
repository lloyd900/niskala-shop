import { limitVisits } from '../utils/visitor.js';
import { Hono } from 'hono';
import { readBody, PublicError } from '../utils/input.js';
import {
  closeSession, currentTester, loginTester, readEarlyAccessStatus, registerTester,
} from '../services/earlyAccessService.js';

export const earlyAccessRoute = new Hono();

earlyAccessRoute.onError((error, c) => {
  if (error instanceof PublicError) return c.json({ ok: false, error: error.message }, error.status);
  console.error('Early Access:', error.message);
  return c.json({ ok: false, error: 'Early Access sedang gangguan. Coba lagi.' }, 500);
});

earlyAccessRoute.get('/status', async (c) => c.json({ ok: true, data: await readEarlyAccessStatus() }));
earlyAccessRoute.get('/me', async (c) => {
  const account = await currentTester(c);
  if (!account) return c.json({ ok: false, error: 'Silakan masuk ke Early Access' }, 401);
  return c.json({ ok: true, data: account });
});
earlyAccessRoute.post('/register', limitVisits(20, 15), async (c) => {
  const account = await registerTester(c, await readBody(c));
  return c.json({ ok: true, data: account }, 201);
});
earlyAccessRoute.post('/login', limitVisits(30, 15), async (c) => {
  const account = await loginTester(c, await readBody(c));
  return c.json({ ok: true, data: account });
});
earlyAccessRoute.post('/logout', async (c) => {
  await closeSession(c);
  return c.json({ ok: true, data: {} });
});
