// Login admin memakai ADMIN_API_TOKEN. Cookie-nya ditandatangani, jadi mengganti token langsung menutup semua sesi.
import { legacyAllowed, teamActor } from './teamSession.js';
import { pool } from '../config/db.js';
import { createHmac, randomBytes } from 'node:crypto';
import { deleteCookie, getCookie, setCookie } from 'hono/cookie';
import { env } from '../config/env.js';
import { safeEqual } from './crypto.js';
import { clientAddress, counter } from './visitor.js';

const COOKIE = 'ppob_admin';
const PATH = '/api';
const LEGACY_PATH = '/api/admin';
const MAX_AGE = 8 * 60 * 60;
const EXAMPLE_TOKEN = 'ganti-dengan-admin-token-rahasia';
const wrong = counter(10, 15);

/** Token contoh dari .env.example diketahui semua orang, jadi tidak pernah diterima. */
export const isAdminReady = () => env.adminApiToken.length >= 20 && env.adminApiToken !== EXAMPLE_TOKEN;
const isAdminToken = (token) => isAdminReady() && safeEqual(token, env.adminApiToken);

/** Semua token yang dikirim pengunjung diperiksa di sini, supaya batas percobaannya tidak bisa dilewati dari rute lain. */
export function tryAdminToken(c, token) {
  const address = clientAddress(c);
  const wait = wrong.wait(address);
  if (wait) return { ok: false, status: 429, error: `Terlalu banyak percobaan. Coba lagi ${wait} menit lagi` };
  if (isAdminToken(token)) {
    wrong.clear(address);
    return { ok: true };
  }
  wrong.add(address);
  return { ok: false, status: 401, error: 'Token admin salah' };
}

async function generation() {
  const { rows } = await pool.query("SELECT value FROM settings WHERE key = 'admin_session_generation'");
  return rows[0]?.value ?? "initial";
}

const sign = (expires, version) => createHmac('sha256', env.adminSessionSecret).update(`admin.${expires}.${version}.${env.adminApiToken}`).digest('hex');

export async function openAdminSession(c) {
  const expires = Math.floor(Date.now() / 1000) + MAX_AGE;
  setCookie(c, COOKIE, `${expires}.${sign(expires, await generation())}`, {
    httpOnly: true,
    sameSite: 'Strict',
    secure: env.appBaseUrl.startsWith('https://'),
    path: PATH,
    maxAge: MAX_AGE,
  });
  deleteCookie(c, COOKIE, { path: LEGACY_PATH });
}

export async function closeAdminSession(c) {
  await pool.query(
    `INSERT INTO settings (key, value) VALUES ('admin_session_generation', $1)
     ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = NOW()`,
    [randomBytes(32).toString('hex')]
  );
  deleteCookie(c, COOKIE, { path: PATH });
  deleteCookie(c, COOKIE, { path: LEGACY_PATH });
}

export async function hasAdminSession(c) {
  const actor = await teamActor(c);
  if (actor) return actor.role === 'owner';
  const [expires, signature] = String(getCookie(c, COOKIE) ?? '').split('.');
  return isAdminReady() && Number(expires) > Date.now() / 1000 && safeEqual(signature, sign(expires, await generation())) && await legacyAllowed();
}
