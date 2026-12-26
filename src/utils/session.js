import { createHash, randomUUID } from 'node:crypto';
import { getCookie, setCookie } from 'hono/cookie';
import { env } from '../config/env.js';

const COOKIE = 'ppob_sid';
const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;

const hash = (sid) => createHash('sha256').update(sid).digest('hex');

/** Hash sesi pemesan, atau null bila browser belum punya sesi yang sah. */
export function readOwner(c) {
  const sid = getCookie(c, COOKIE);
  return sid && UUID.test(sid) ? hash(sid) : null;
}

/** Sesi pemesan, dibuat bila belum ada. Masa berlakunya diperpanjang, supaya pesanan terbaru selalu bisa dibuka 30 hari. */
export function ensureOwner(c) {
  const sid = readOwner(c) ? getCookie(c, COOKIE) : randomUUID();
  setCookie(c, COOKIE, sid, {
    httpOnly: true,
    sameSite: 'Lax',
    secure: env.appBaseUrl.startsWith('https://'),
    path: '/',
    maxAge: 60 * 60 * 24 * 30,
  });
  return hash(sid);
}
