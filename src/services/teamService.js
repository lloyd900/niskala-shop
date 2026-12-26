import { pool, withTransaction } from '../config/db.js';
import { env } from '../config/env.js';
import { PublicError } from '../utils/input.js';
import { audit, digest, randomToken } from '../utils/teamSession.js';
import { safeEqual } from '../utils/crypto.js';
import { accountPasswordMatches, normalizedAccountEmail, hashAccountPassword } from './accountService.js';

const roles = ['admin','mod','finance','developer','reseller','user'];
const denied = () => new PublicError('Periksa email, kata sandi dan izin akun.',401);

// Pendaftaran pertama memakai token server. Staf berikutnya memakai password dan kode undangan.
export async function authenticate(input, bootstrap) {
  const { password, invite } = input;
  const email = normalizedAccountEmail(input.email);
  if (typeof password !== 'string' || password.length > 128) throw denied();
  const user = (await pool.query('SELECT * FROM users WHERE email=$1',[email])).rows[0];
  if (!bootstrap && !user) throw denied();
  if (user && !await accountPasswordMatches(password,user.password_hash)) throw denied();
  const member = user && (await pool.query('SELECT * FROM team_members WHERE user_id=$1',[user.id])).rows[0];
  const role = bootstrap ? 'owner' : member?.role;
  if (bootstrap && member) throw denied();
  if (!bootstrap && !member) throw denied();
  if (!bootstrap && (!member || user.role !== role || (role !== 'owner' &&
    (env.adminOnly || (env.earlyAccess && !user.early_access))))) throw denied();
  if (!bootstrap && member.invite_hash &&
      (!safeEqual(digest(String(invite)),member.invite_hash)
       || new Date(member.expires_at).getTime() <= Date.now())) throw denied();
  const version = user?.session_version ?? -1;
  const token = randomToken();
  const encoded = !user ? await hashAccountPassword(password) : null;
  await withTransaction(async db => {
    let id = user?.id;
    if (!user) {
      const created = await db.query("INSERT INTO users(name,email,password_hash,role) VALUES ('Owner',$1,$2,'owner') RETURNING id",[email,encoded]);
      id = created.rows[0].id;
      await db.query('INSERT INTO wallets(user_id,balance) VALUES ($1,0)',[id]);
    }
    const locked = (await db.query('SELECT * FROM users WHERE id=$1 FOR UPDATE',[id])).rows[0];
    if (!locked || (user && (locked.session_version !== version || locked.email !== email || locked.role !== user.role))) throw denied();
    if (bootstrap) {
      if (!(await db.query("INSERT INTO team_members(user_id,role) VALUES ($1,'owner') ON CONFLICT DO NOTHING RETURNING user_id",[id])).rows.length) throw denied();
    }
    if (!bootstrap) {
      await db.query('UPDATE team_members SET invite_hash=NULL,expires_at=NULL,updated_at=NOW() WHERE user_id=$1',[id]);
    }
    const currentVersion = locked.session_version;
    await db.query('UPDATE users SET role=$1,session_version=session_version+1 WHERE id=$2',[role,id]);
    await db.query('DELETE FROM team_sessions WHERE user_id=$1',[id]);
    await db.query("DELETE FROM team_sessions WHERE expires_at<=NOW() OR touched<NOW()-INTERVAL '30 minutes'");
    await db.query("INSERT INTO team_sessions(digest,user_id,version,expires_at) VALUES ($1,$2,$3,NOW()+INTERVAL '8 hours')",
      [digest(token),id,currentVersion+1]);
    await audit({id,role},bootstrap ? 'Aktivasi Owner' : 'Masuk',null,db);
  });
  return { token };
}

export async function directory({search='',offset=0}) {
  const result = await pool.query(`SELECT u.id,u.name,u.email,u.role,u.session_version AS version,u.early_access,
    (u.password_hash IS NOT NULL) AS ready,m.expires_at,
    count(*) OVER()::int AS total
    FROM users u LEFT JOIN team_members m ON u.id=m.user_id
    WHERE $1='' OR strpos(lower(u.name || ' ' || u.email),$1)>0 OR u.id::text=$1
    ORDER BY (m.user_id IS NOT NULL) DESC,u.id DESC LIMIT 25 OFFSET $2`,
    [search.trim().toLowerCase(),Math.min(1000000,Math.max(0,parseInt(offset)||0))]);
  return {items:result.rows,total:result.rows[0]?.total??0};
}

export async function assign(actor,{id,role,version,action}) {
  if (!roles.includes(role) || !['assign','reset','logout','tester'].includes(action) || !/^[1-9]\d{0,17}$/.test(String(id))) throw new PublicError('Peran atau tindakan tidak valid');
  return withTransaction(async db => {
    const user = (await db.query('SELECT * FROM users WHERE id=$1 FOR UPDATE',[id])).rows[0];
    if (!user || user.session_version !== version) throw new PublicError('Akun berubah. Muat ulang daftar.',409);
    if (user.role === 'owner' || String(actor.id) === String(id)) throw new PublicError('Akun Owner dilindungi',403);
    const privileged = !['reseller','user'].includes(role);
    if (action !== 'assign' && user.role !== role) throw new PublicError('Peran berubah',409);
    if (action==='reset' && !privileged) throw new PublicError('Akun ini bukan akun staf');
    if (privileged && !user.password_hash && action!=='logout') throw new PublicError('Pilih akun dengan kata sandi aktif');
    if (action==='tester' && !privileged) throw new PublicError('Gunakan undangan untuk pelanggan');
    await db.query('UPDATE users SET role=$1,session_version=session_version+1,early_access=$3 WHERE id=$2',
      [role,id,action==='tester' ? !user.early_access : user.early_access]);
    await db.query('DELETE FROM team_sessions WHERE user_id=$1',[id]);
    let invite;
    if (action === 'assign' || action === 'reset') {
      await db.query('DELETE FROM team_members WHERE user_id=$1',[id]);
      if (privileged) {
        invite = randomToken();
        await db.query("INSERT INTO team_members(user_id,role,invite_hash,expires_at) VALUES ($1,$2,$3,NOW()+INTERVAL '24 hours')",[id,role,digest(invite)]);
      }
    }
    const actions = {logout:'Cabut sesi',reset:'Reset akses staf',tester:user.early_access?'Cabut Early Access':'Beri Early Access',assign:'Peran '+user.role+' → '+role};
    await audit(actor,actions[action],'#'+id,db);
    return {invite};
  });
}

export async function changeTeamPassword(actor,{currentPassword,newPassword}) {
  const user = (await pool.query('SELECT password_hash,session_version FROM users WHERE id=$1',[actor.id])).rows[0];
  if (typeof currentPassword!=='string' || currentPassword.length>128 ||
      !await accountPasswordMatches(currentPassword,user.password_hash)) throw denied();
  const encoded = await hashAccountPassword(newPassword);
  await withTransaction(async db => {
    const result = await db.query('UPDATE users SET password_hash=$1,session_version=session_version+1 WHERE id=$2 AND session_version=$3 RETURNING id',
      [encoded,actor.id,user.session_version]);
    if (!result.rows.length) throw new PublicError('Sesi telah berubah',409);
    await db.query('DELETE FROM team_sessions WHERE user_id=$1',[actor.id]);
    await audit(actor,'Ubah kata sandi',null,db);
  });
}
