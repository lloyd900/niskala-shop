import { createHash, randomBytes } from 'node:crypto';
import { pool, withTransaction } from '../config/db.js';
import { env } from '../config/env.js';
import { PublicError } from '../utils/input.js';
import { hasAdminSession, isAdminReady } from '../utils/adminSession.js';
import {
  accountPasswordMatches, canAccessEarlyAccess, closeAccountSession, currentAccount,
  hashAccountPassword, loginAccount, normalizedAccountEmail, openAccountSession,
} from './accountService.js';

const INVITE_LIFETIME = '7 days';

export const earlyAccessReady = () => env.earlyAccess && isAdminReady();

function digest(value) {
  return createHash('sha256').update(value).digest('hex');
}

export async function requireTester(c, next) {
  if (!env.earlyAccess || await hasAdminSession(c)) return next();
  if (canAccessEarlyAccess(await currentAccount(c))) return next();
  return c.json({ ok: false, error: 'Masuk dengan akun Early Access untuk melanjutkan' }, 401);
}

export async function readEarlyAccessStatus() {
  if (!env.earlyAccess) return { enabled: false };
  const { rows } = await pool.query(
    `SELECT (SELECT COUNT(*)::int FROM users WHERE early_access) AS accounts,
            (SELECT COUNT(*)::int FROM early_access_invites WHERE redeemed_at IS NULL AND expires_at > NOW()) AS invites`
  );
  return { enabled: true, ready: earlyAccessReady(), ...rows[0] };
}

export async function registerTester(c, { invite, email, password }) {
  if (!earlyAccessReady()) throw new PublicError('Early Access belum dikonfigurasi', 503);
  if (typeof invite !== 'string' || !/^[A-Za-z0-9_-]{40,50}$/.test(invite)) {
    throw new PublicError('Tautan undangan tidak valid atau sudah digunakan', 400);
  }
  const normalized = normalizedAccountEmail(email);
  const encodedPassword = await hashAccountPassword(password);
  try {
    const account = await withTransaction(async (client) => {
      const match = await client.query(
        `SELECT id, label FROM early_access_invites
         WHERE token_hash = $1 AND expires_at > NOW() AND redeemed_at IS NULL
         FOR UPDATE`,
        [digest(invite)]
      );
      if (!match.rows.length) throw new PublicError('Tautan undangan tidak valid atau sudah digunakan', 400);

      const existing = await client.query(
        `SELECT id, name, email, phone, role, early_access, password_hash, session_version
         FROM users WHERE email = $1 FOR UPDATE`,
        [normalized]
      );
      let user = existing.rows[0];
      if (user) {
        if ((await client.query('SELECT 1 FROM team_members WHERE user_id=$1',[user.id])).rows.length) throw new PublicError('Izin pengujian staf dikelola Owner.',403);
        if (!user.password_hash && user.role !== 'user') throw new PublicError('Hubungi pemilik toko untuk mengaktifkan akun ini', 403);
        if (user.password_hash && !await accountPasswordMatches(password, user.password_hash)) {
          throw new PublicError('Email sudah memiliki akun. Masuk ke akun tersebut untuk melanjutkan', 409);
        }
        const updated = await client.query(
          `UPDATE users SET password_hash = COALESCE(password_hash, $1), early_access = TRUE
           WHERE id = $2
           RETURNING id, name, email, phone, role, early_access, session_version`,
          [encodedPassword, user.id]
        );
        user = updated.rows[0];
      } else {
        const displayName = normalized.split('@')[0].slice(0, 120);
        const created = await client.query(
          `INSERT INTO users (name, email, password_hash, role, early_access)
           VALUES ($1, $2, $3, 'user', TRUE)
           RETURNING id, name, email, phone, role, early_access, session_version`,
          [displayName, normalized, encodedPassword]
        );
        user = created.rows[0];
      }
      await client.query('INSERT INTO wallets (user_id, balance) VALUES ($1, 0) ON CONFLICT (user_id) DO NOTHING', [user.id]);
      await client.query(
        'UPDATE early_access_invites SET redeemed_at = NOW(), email = $1 WHERE id = $2',
        [normalized, match.rows[0].id]
      );
      return user;
    });
    openAccountSession(c, account);
    return {
      id: Number(account.id),
      name: account.name,
      email: account.email,
      phone: account.phone ?? null,
      role: account.role,
      early_access: true,
    };
  } catch (error) {
    if (error.code === '23505') throw new PublicError('Email tersebut sudah terdaftar', 409);
    throw error;
  }
}

export async function loginTester(c, credentials) {
  if (!earlyAccessReady()) throw new PublicError('Early Access belum dikonfigurasi', 503);
  return loginAccount(c, credentials, { requireEarlyAccess: true });
}

export async function currentTester(c) {
  const account = await currentAccount(c);
  return canAccessEarlyAccess(account) ? account : null;
}

export const closeSession = closeAccountSession;

export async function listEarlyAccess() {
  const [accounts, invites] = await Promise.all([
    pool.query('SELECT id, email, created_at FROM users WHERE early_access ORDER BY id'),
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
  const { rows } = await pool.query(
    `UPDATE users SET early_access = FALSE, session_version = session_version + 1
     WHERE id = $1 AND early_access
     RETURNING id`,
    [id]
  );
  if (!rows.length) throw new PublicError('Akun Early Access tidak ditemukan');
  return rows[0];
}

export async function revokeEarlyAccessInvite(id) {
  const { rows } = await pool.query(
    `DELETE FROM early_access_invites
     WHERE id = $1 AND redeemed_at IS NULL
     RETURNING id`,
    [id]
  );
  if (!rows.length) throw new PublicError('Undangan aktif tidak ditemukan');
  return rows[0];
}
