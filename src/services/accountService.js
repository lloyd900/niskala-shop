import { createHmac, randomBytes, scrypt as scryptCallback } from 'node:crypto';
import { promisify } from 'node:util';
import { deleteCookie, getCookie, setCookie } from 'hono/cookie';
import { pool, withTransaction } from '../config/db.js';
import { env } from '../config/env.js';
import { PublicError, isEmail } from '../utils/input.js';
import { safeEqual } from '../utils/crypto.js';
import { clientAddress, counter } from '../utils/visitor.js';
import { hasAdminSession, isAdminReady } from '../utils/adminSession.js';

const scrypt = promisify(scryptCallback);
const COOKIE = 'niskala_account';
const MAX_AGE = 7 * 24 * 60 * 60;
const wrong = counter(10, 15);

export function normalizedAccountEmail(value) {
  if (typeof value !== 'string') throw new PublicError('Isi alamat email yang benar');
  const email = value.trim().toLowerCase();
  if (!isEmail(email) || email.length > 254) throw new PublicError('Isi alamat email yang benar');
  return email;
}

export async function hashAccountPassword(password) {
  if (typeof password !== 'string' || password.length < 8 || password.length > 128 ||
      !/[A-Z]/.test(password) || !/[0-9]/.test(password) || !/[^A-Za-z0-9\s]/.test(password)) {
    throw new PublicError('Kata sandi harus minimal 8 karakter dan mengandung huruf kapital, angka, dan simbol');
  }
  const salt = randomBytes(16);
  const hash = await scrypt(password, salt, 64);
  return `scrypt:${salt.toString('base64url')}:${hash.toString('base64url')}`;
}

export async function accountPasswordMatches(password, stored) {
  const [algorithm, saltText, hashText] = String(stored || '').split(':');
  const valid = algorithm === 'scrypt' && saltText && hashText;
  const salt = valid ? Buffer.from(saltText, 'base64url') : Buffer.alloc(16);
  const expected = valid ? Buffer.from(hashText, 'base64url') : Buffer.alloc(64);
  const actual = await scrypt(typeof password === 'string' ? password : '', salt, expected.length);
  return Boolean(valid && safeEqual(actual.toString('base64url'), expected.toString('base64url')));
}

export const canAccessEarlyAccess = (account) =>
  account?.early_access === true;

const accountView = (row) => ({
  id: Number(row.id),
  name: row.name,
  email: row.email,
  phone: row.phone ?? null,
  role: row.role,
  early_access: canAccessEarlyAccess(row),
});

const adminView = () => ({
  id: null,
  name: 'Admin',
  email: null,
  phone: null,
  role: 'owner',
  early_access: true,
  admin_session: true,
});

function sessionSignature(id, expires, version) {
  return createHmac('sha256', env.customerSessionSecret)
    .update(`account.${id}.${expires}.${version}`)
    .digest('hex');
}

export function openAccountSession(c, row) {
  const expires = Math.floor(Date.now() / 1000) + MAX_AGE;
  const version = Number(row.session_version) || 0;
  setCookie(c, COOKIE, `${row.id}.${expires}.${version}.${sessionSignature(row.id, expires, version)}`, {
    httpOnly: true,
    sameSite: 'Strict',
    secure: env.appBaseUrl.startsWith('https://'),
    path: '/api',
    maxAge: MAX_AGE,
  });
}

export async function closeAccountSession(c) {
  const member = await readMemberSession(c);
  if (member) {
    await pool.query('UPDATE users SET session_version = session_version + 1 WHERE id = $1 AND session_version = $2',
      [member.id, member.session_version]);
  }
  deleteCookie(c, COOKIE, { path: '/api' });
}

export async function readAccountSession(c) {
  if (await hasAdminSession(c)) return adminView();
  const member = await readMemberSession(c);
  return member ? accountView(member) : null;
}

async function readMemberSession(c) {
  if (!isAdminReady()) return null;
  const [idText, expiresText, versionText, signature] = String(getCookie(c, COOKIE) || '').split('.');
  const id = Number(idText);
  const expires = Number(expiresText);
  const version = Number(versionText);
  if (!Number.isSafeInteger(id) || id < 1 || !Number.isSafeInteger(version) ||
      expires <= Date.now() / 1000 ||
      !safeEqual(signature, sessionSignature(idText, expiresText, versionText))) return null;
  const { rows } = await pool.query(
    `SELECT id, name, email, phone, role, early_access, session_version
     FROM users WHERE id = $1 AND session_version = $2`,
    [id, version]
  );
  return rows[0] ?? null;
}

export async function currentAccount(c) {
  return readAccountSession(c);
}

export async function registerAccount(c, { name, email, password }) {
  if (!isAdminReady()) throw new PublicError('Login akun belum dikonfigurasi', 503);
  const normalized = normalizedAccountEmail(email);
  const displayName = typeof name === 'string' && name.trim()
    ? name.trim()
    : normalized.split('@')[0];
  if (displayName.length < 2 || displayName.length > 120) {
    throw new PublicError('Nama harus 2 sampai 120 karakter');
  }
  const encodedPassword = await hashAccountPassword(password);
  try {
    const account = await withTransaction(async (client) => {
      const { rows } = await client.query(
        `INSERT INTO users (name, email, password_hash, role)
         VALUES ($1, $2, $3, 'user')
         RETURNING id, name, email, phone, role, early_access, session_version`,
        [displayName, normalized, encodedPassword]
      );
      await client.query('INSERT INTO wallets (user_id, balance) VALUES ($1, 0)', [rows[0].id]);
      return rows[0];
    });
    openAccountSession(c, account);
    return accountView(account);
  } catch (error) {
    if (error.code === '23505') throw new PublicError('Email tersebut sudah terdaftar', 409);
    throw error;
  }
}

export async function loginAccount(c, { email, password }, { requireEarlyAccess = false } = {}) {
  if (!isAdminReady()) throw new PublicError('Login akun belum dikonfigurasi', 503);
  const address = clientAddress(c);
  const wait = wrong.wait(address);
  if (wait) throw new PublicError(`Terlalu banyak percobaan. Coba lagi ${wait} menit lagi`, 429);
  const normalized = normalizedAccountEmail(email);
  if (typeof password !== 'string' || password.length > 128) {
    await accountPasswordMatches('', null);
    wrong.add(address);
    throw new PublicError('Email atau kata sandi salah', 401);
  }
  const { rows } = await pool.query(
    `SELECT id, name, email, phone, role, early_access, password_hash, session_version
     FROM users WHERE email = $1`,
    [normalized]
  );
  const account = rows[0];
  if (!await accountPasswordMatches(password, account?.password_hash)) {
    wrong.add(address);
    throw new PublicError('Email atau kata sandi salah', 401);
  }
  if ((await pool.query('SELECT 1 FROM team_members WHERE user_id=$1',[account.id])).rows.length) {
    throw new PublicError('Gunakan login tim dengan password di #admin.',403);
  }
  if (requireEarlyAccess && !canAccessEarlyAccess(account)) {
    throw new PublicError('Akun ini belum mendapat akses Early Access', 403);
  }
  wrong.clear(address);
  openAccountSession(c, account);
  return accountView(account);
}

async function requireMemberAccount(c) {
  const account = await currentAccount(c);
  if (!account || account.admin_session || !account.id) {
    throw new PublicError('Silakan masuk ke akun untuk melanjutkan', 401);
  }
  return account;
}

export async function changeAccountEmail(c, { currentPassword, email }) {
  const account = await requireMemberAccount(c);
  const normalized = normalizedAccountEmail(email);
  const credentials = await pool.query(
    'SELECT password_hash FROM users WHERE id = $1',
    [account.id]
  );
  if (!await accountPasswordMatches(currentPassword, credentials.rows[0]?.password_hash)) {
    throw new PublicError('Kata sandi saat ini salah', 401);
  }
  try {
    const { rows } = await pool.query(
      `UPDATE users SET email = $1
       WHERE id = $2 AND NOT EXISTS (SELECT 1 FROM team_members WHERE user_id=$2)
       RETURNING id, name, email, phone, role, early_access`,
      [normalized, account.id]
    );
    if (!rows.length) throw new PublicError('Email akun tim dilindungi', 403);
    return accountView(rows[0]);
  } catch (error) {
    if (error.code === '23505') throw new PublicError('Email tersebut sudah digunakan', 409);
    throw error;
  }
}

export async function changeAccountPassword(c, { currentPassword, newPassword }) {
  const account = await requireMemberAccount(c);
  const credentials = await pool.query(
    'SELECT password_hash FROM users WHERE id = $1',
    [account.id]
  );
  if (!await accountPasswordMatches(currentPassword, credentials.rows[0]?.password_hash)) {
    throw new PublicError('Kata sandi saat ini salah', 401);
  }
  const encodedPassword = await hashAccountPassword(newPassword);
  const { rows } = await pool.query(
    `UPDATE users SET password_hash = $1, session_version = session_version + 1
     WHERE id = $2 AND NOT EXISTS (SELECT 1 FROM team_members WHERE user_id=$2)
     RETURNING id, name, email, phone, role, early_access, session_version`,
    [encodedPassword, account.id]
  );
  if (!rows.length) throw new PublicError('Kelola kredensial melalui akun tim',403);
  openAccountSession(c, rows[0]);
  return accountView(rows[0]);
}

export async function readAccountSummary(c) {
  const account = await requireMemberAccount(c);
  const [wallet, transactions, mutations] = await Promise.all([
    pool.query('SELECT balance::float8 AS balance FROM wallets WHERE user_id = $1', [account.id]),
    pool.query(
      `SELECT t.ref_id, t.buyer_sku_code, COALESCE(p.product_name, t.buyer_sku_code) AS product_name,
              t.customer_no, t.sell_price::float8 AS amount, t.payment_method, t.status, t.created_at, t.paid_at
       FROM transactions t LEFT JOIN products p ON p.buyer_sku_code = t.buyer_sku_code
       WHERE t.user_id = $1 ORDER BY t.created_at DESC LIMIT 50`,
      [account.id]
    ),
    pool.query(
      `SELECT ref_id, type, amount::float8 AS amount, balance_after::float8 AS balance_after,
              description, created_at
       FROM wallet_mutations WHERE user_id = $1 ORDER BY created_at DESC LIMIT 30`,
      [account.id]
    ),
  ]);
  if (!wallet.rows.length) throw new Error(`Saldo untuk akun ${account.id} tidak ditemukan`);
  return {
    account,
    balance: wallet.rows[0].balance,
    transactions: transactions.rows,
    wallet_mutations: mutations.rows,
  };
}
