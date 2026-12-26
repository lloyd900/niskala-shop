import { createHash, createHmac, randomBytes, scrypt as scryptCallback } from 'node:crypto';
import { promisify } from 'node:util';
import { deleteCookie, getCookie, setCookie } from 'hono/cookie';
import { pool, withTransaction } from '../config/db.js';
import { env } from '../config/env.js';
import { PublicError, isEmail } from '../utils/input.js';
import { isAdminReady } from '../utils/adminSession.js';
import { clientAddress, counter } from '../utils/visitor.js';
import { safeEqual } from '../utils/crypto.js';

const scrypt = promisify(scryptCallback);
const COOKIE = 'niskala_tester';
const MAX_AGE = 7 * 24 * 60 * 60;
const INVITE_LIFETIME = '7 days';
const wrong = counter(10, 15);
const dummySalt = Buffer.alloc(16);
const dummyHash = Buffer.alloc(64);

export const earlyAccessReady = () => env.earlyAccess && isAdminReady();

function digest(value) {
  return createHash('sha256').update(value).digest('hex');
}

function normalizedEmail(value) {
  if (typeof value !== 'string') throw new PublicError('Isi alamat email yang benar');
  const email = value.trim().toLowerCase();
  if (!isEmail(email) || email.length > 254) throw new PublicError('Isi alamat email yang benar');
  return email;
}

async function passwordHash(password) {
  if (typeof password !== 'string' || password.length < 8 || password.length > 128 ||
      !/[A-Z]/.test(password) || !/[0-9]/.test(password) || !/[^A-Za-z0-9\s]/.test(password)) {
    throw new PublicError('Kata sandi harus minimal 8 karakter dan mengandung huruf kapital, angka, dan simbol');
  }
  const salt = randomBytes(16);
  const hash = await scrypt(password, salt, 64);
  return `scrypt:${salt.toString('base64url')}:${hash.toString('base64url')}`;
}

async function passwordMatches(password, stored) {
  const [algorithm, saltText, hashText] = String(stored || '').split(':');
  const valid = algorithm === 'scrypt' && saltText && hashText;
  const salt = valid ? Buffer.from(saltText, 'base64url') : dummySalt;
  const expected = valid ? Buffer.from(hashText, 'base64url') : dummyHash;
  const actual = await scrypt(password, salt, expected.length);
  return valid && safeEqual(actual.toString('base64url'), expected.toString('base64url'));
}

function sessionSignature(accountId, expires) {
  return createHmac('sha256', env.adminApiToken).update(`early-access.${accountId}.${expires}`).digest('hex');
}

function openSession(c, accountId) {
  const expires = Math.floor(Date.now() / 1000) + MAX_AGE;
  setCookie(c, COOKIE, `${accountId}.${expires}.${sessionSignature(accountId, expires)}`, {
    httpOnly: true,
    sameSite: 'Strict',
    secure: env.appBaseUrl.startsWith('https://'),
    path: '/',
    maxAge: MAX_AGE,
  });
}

export const closeSession = (c) => deleteCookie(c, COOKIE, { path: '/' });

async function accountFromSession(c) {
  if (!earlyAccessReady()) return null;
  const [accountIdText, expiresText, signature] = String(getCookie(c, COOKIE) || '').split('.');
  const accountId = Number(accountIdText);
  const expires = Number(expiresText);
  if (!Number.isSafeInteger(accountId) || accountId < 1 || expires <= Date.now() / 1000 ||
      !safeEqual(signature, sessionSignature(accountIdText, expiresText))) return null;
  const { rows } = await pool.query(
    'SELECT id, email FROM early_access_accounts WHERE id = $1',
    [accountId]
  );
  return rows[0] || null;
}

export async function requireTester(c, next) {
  if (!env.earlyAccess) return next();
  if (await accountFromSession(c)) return next();
  return c.json({ ok: false, error: 'Masuk dengan akun Early Access untuk melanjutkan' }, 401);
}

export async function readEarlyAccessStatus() {
  if (!env.earlyAccess) return { enabled: false };
  const { rows } = await pool.query(
    `SELECT (SELECT COUNT(*)::int FROM early_access_accounts) AS accounts,
            (SELECT COUNT(*)::int FROM early_access_invites WHERE redeemed_at IS NULL AND expires_at > NOW()) AS invites`
  );
  return { enabled: true, ready: earlyAccessReady(), ...rows[0] };
}

export async function registerTester({ invite, email, password }) {
  if (!earlyAccessReady()) throw new PublicError('Early Access belum dikonfigurasi', 503);
  if (typeof invite !== 'string' || !/^[A-Za-z0-9_-]{40,50}$/.test(invite)) {
    throw new PublicError('Tautan undangan tidak valid atau sudah digunakan', 400);
  }
  const normalized = normalizedEmail(email);
  const encodedPassword = await passwordHash(password);
  try {
    const { rows } = await withTransaction(async (client) => {
      const match = await client.query(
        `SELECT id, label FROM early_access_invites
         WHERE token_hash = $1 AND expires_at > NOW() AND redeemed_at IS NULL
         FOR UPDATE`,
        [digest(invite)]
      );
      if (!match.rows.length) throw new PublicError('Tautan undangan tidak valid atau sudah digunakan', 400);
      const account = await client.query(
        `INSERT INTO early_access_accounts (email, password_hash)
         VALUES ($1, $2) RETURNING id, email`,
        [normalized, encodedPassword]
      );
      await client.query(
        'UPDATE early_access_invites SET redeemed_at = NOW(), email = $1 WHERE id = $2',
        [normalized, match.rows[0].id]
      );
      return account;
    });
    return rows[0];
  } catch (error) {
    if (error.code === '23505') throw new PublicError('Email tersebut sudah terdaftar', 409);
    throw error;
  }
}

export async function loginTester(c, { email, password }) {
  if (!earlyAccessReady()) throw new PublicError('Early Access belum dikonfigurasi', 503);
  const address = clientAddress(c);
  const wait = wrong.wait(address);
  if (wait) throw new PublicError(`Terlalu banyak percobaan. Coba lagi ${wait} menit lagi`, 429);
  const normalized = normalizedEmail(email);
  if (typeof password !== 'string' || password.length > 128) {
    await passwordMatches('', null);
    wrong.add(address);
    throw new PublicError('Email atau kata sandi salah', 401);
  }
  const { rows } = await pool.query(
    'SELECT id, email, password_hash FROM early_access_accounts WHERE email = $1',
    [normalized]
  );
  const account = rows[0];
  if (!await passwordMatches(password, account?.password_hash)) {
    wrong.add(address);
    throw new PublicError('Email atau kata sandi salah', 401);
  }
  wrong.clear(address);
  openSession(c, account.id);
  return { id: account.id, email: account.email };
}

export async function currentTester(c) {
  return accountFromSession(c);
}

export async function listEarlyAccess() {
  const [accounts, invites] = await Promise.all([
    pool.query('SELECT id, email, created_at FROM early_access_accounts ORDER BY id'),
    pool.query(
      `SELECT id, label, expires_at, created_at
       FROM early_access_invites
       WHERE redeemed_at IS NULL AND expires_at > NOW()
       ORDER BY id`
    ),
  ]);
  return { accounts: accounts.rows, invites: invites.rows };
}

export async function createEarlyAccessInvite(label) {
  const name = typeof label === 'string' ? label.trim() : '';
  if (name.length < 2 || name.length > 80) throw new PublicError('Nama tester harus 2 sampai 80 karakter');
  const token = randomBytes(32).toString('base64url');
  const result = await pool.query(
    `INSERT INTO early_access_invites (token_hash, label, expires_at)
     VALUES ($1, $2, NOW() + INTERVAL '${INVITE_LIFETIME}')
     RETURNING id, label, expires_at`,
    [digest(token), name]
  );
  return { ...result.rows[0], token };
}

export async function removeEarlyAccessAccount(id) {
  const { rows } = await pool.query('DELETE FROM early_access_accounts WHERE id = $1 RETURNING id', [id]);
  if (!rows.length) throw new PublicError('Akun Early Access tidak ditemukan');
  return rows[0];
}

export async function revokeEarlyAccessInvite(id) {
  const { rows } = await pool.query(
    'DELETE FROM early_access_invites WHERE id = $1 AND redeemed_at IS NULL RETURNING id',
    [id]
  );
  if (!rows.length) throw new PublicError('Undangan aktif tidak ditemukan');
  return rows[0];
}
