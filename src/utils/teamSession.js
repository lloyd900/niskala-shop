import { createHash, randomBytes } from 'node:crypto';
import { getCookie, setCookie, deleteCookie } from 'hono/cookie';
import { env } from '../config/env.js';
import { pool } from '../config/db.js';

const COOKIE = 'niskala_team';
export const digest = value => createHash('sha256').update(value).digest('hex');
export const randomToken = () => randomBytes(32).toString('base64url');

export async function ownerExists() {
  return (await pool.query("SELECT 1 FROM team_members WHERE role='owner'")).rows.length > 0;
}
export const legacyAllowed = async () => !env.bootstrapOnly && !await ownerExists();

export async function audit(actor, action, target = null, db = pool) {
  await db.query('INSERT INTO team_events(actor,role,action,target) VALUES ($1,$2,$3,$4)',
    [actor?.id ?? null, actor?.role ?? 'bootstrap', action, target == null ? null : String(target).slice(0,100)]);
}

export function teamCookie(c, token) {
  if (!token) return deleteCookie(c, COOKIE, { path: '/api' });
  setCookie(c, COOKIE, token, { path: '/api', httpOnly: true, secure: env.appBaseUrl.startsWith('https://'), sameSite: 'Strict', maxAge: 28800 });
}

export async function teamActor(c) {
  if (c.get('actor') !== undefined) return c.get('actor');
  const token = getCookie(c, COOKIE);
  let actor = null;
  if (token) {
    const { rows } = await pool.query(`
      UPDATE team_sessions s SET touched=NOW() FROM users u JOIN team_members m ON u.id=m.user_id AND u.role=m.role
      WHERE s.user_id=u.id AND s.version=u.session_version AND s.digest=$1
        AND s.expires_at>NOW() AND s.touched>NOW()-INTERVAL '30 minutes'
        AND (u.role='owner' OR (NOT $2 AND (NOT $3 OR u.early_access)))
      RETURNING u.id,u.role,u.name`, [digest(token),env.adminOnly,env.earlyAccess]);
    actor = rows[0] ?? null;
  }
  c.set('actor', actor);
  return actor;
}

export async function endTeam(c, actor) {
  await pool.query('DELETE FROM team_sessions WHERE user_id=$1',[actor.id]);
  teamCookie(c, null);
}
