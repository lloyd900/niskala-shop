import { pool, withTransaction } from '../config/db.js';
import { PublicError, readNote } from '../utils/input.js';
import { audit } from '../utils/teamSession.js';
import { saveSetting } from './settingsService.js';
import { env } from '../config/env.js';

export async function controls() {
  const {rows} = await pool.query("SELECT key,value FROM settings WHERE key IN ('order_pause','pause_request','reseller_discount')");
  const data = Object.fromEntries(rows.map(r=>[r.key,r.value]));
  return {paused:data.order_pause==='1',request:data.pause_request||null,discount:Number(data.reseller_discount)||0};
}

export async function configure(actor,{action,value,note}) {
  await withTransaction(async db=>{
    if (action==='request' && actor.role==='developer') {
      await saveSetting('pause_request',readNote(note),db);
      await audit(actor,'Usul pemeliharaan',null,db);
      return;
    }
    if (actor.role!=='owner') throw new PublicError('Khusus Owner',403);
    if (action==='pause' && typeof value==='boolean') {
      await saveSetting('order_pause',value?'1':null,db);
      await saveSetting('pause_request',null,db);
      await audit(actor,value?'Jeda pesanan baru':'Buka pesanan baru',null,db);
    } else if (action==='discount' && Number.isSafeInteger(value) && value>=0 && value<=1000000) {
      await saveSetting('reseller_discount',value,db);
      await audit(actor,'Diskon reseller (Rp)',value,db);
    } else throw new PublicError('Pengaturan tidak valid');
  });
}

export async function resellerDiscount(db,id) {
  if (!id) return 0;
  const {rows}=await db.query("SELECT value FROM settings WHERE key='reseller_discount' AND EXISTS (SELECT 1 FROM users WHERE id=$1 AND role='reseller')",[id]);
  return Math.max(0,Number(rows[0]?.value)||0);
}
export function salePrice(product,discount) {
  const regular=Number(product.sell_price);
  const room=Math.max(0,Math.floor(regular-Number(product.base_price)-Math.max(0,env.minMarginIdr)));
  return regular-Math.min(room,discount);
}

export async function proposeAdjustment(actor,{customer,delta,note}) {
  if (actor.role!=='finance') throw new PublicError('Pengajuan khusus Finance',403);
  if (!/^[1-9]\d{0,17}$/.test(String(customer)) || !Number.isSafeInteger(delta) || !delta || Math.abs(delta)>2147483647)
    throw new PublicError('Periksa ID pelanggan dan nominal rupiah');
  await withTransaction(async db=>{
    const {rows}=await db.query(`INSERT INTO team_adjustments(customer,requester,delta,balance_before,note)
      SELECT w.user_id,$1,$2::integer,w.balance,$3 FROM wallets w JOIN users u ON u.id=w.user_id
      WHERE w.user_id=$4 AND u.role IN ('user','reseller') AND w.balance+$2::integer>=0
      ON CONFLICT DO NOTHING RETURNING id`,[actor.id,delta,readNote(note),customer]);
    if (!rows.length) throw new PublicError('Periksa ID, saldo, atau pengajuan yang masih tertunda.',409);
    await audit(actor,'Ajukan koreksi saldo','#'+rows[0].id,db);
  });
}

export async function reviewAdjustment(actor,{id,decision}) {
  if (actor.role!=='owner') throw new PublicError('Khusus Owner',403);
  if (!['approved','rejected'].includes(decision)||!/^\d{1,18}$/.test(String(id))) throw new PublicError('Keputusan tidak valid');
  await withTransaction(async db=>{
    const change=(await db.query(`UPDATE team_adjustments SET decision=$1,reviewer=$2,decided_at=NOW()
      WHERE id=$3 AND decision IS NULL AND requester<>$2 RETURNING *`,[decision,actor.id,id])).rows[0];
    if (!change) throw new PublicError('Pengajuan sudah diputuskan atau dibuat sendiri',409);
    if (decision==='approved') {
      const {rows}=await db.query(`UPDATE wallets SET balance=balance+$1::integer,updated_at=NOW()
        WHERE user_id=$2 AND balance=$3 AND balance+$1::integer>=0
        AND EXISTS(SELECT 1 FROM users WHERE id=$2 AND role IN ('user','reseller')) RETURNING balance`,
        [change.delta,change.customer,change.balance_before]);
      if (!rows.length) throw new PublicError('Saldo atau peran sudah berubah. Tolak dan ajukan kembali.',409);
      await db.query(`INSERT INTO wallet_mutations(user_id,ref_id,type,amount,balance_before,balance_after,description)
        VALUES ($1,$2,$3,$4,$5,$6,$7)`,[change.customer,'ADJ-'+id,change.delta>0?'deposit':'debit',
        Math.abs(change.delta),change.balance_before,rows[0].balance,'Koreksi saldo disetujui Owner']);
    }
    await audit(actor,decision==='approved'?'Setujui koreksi saldo':'Tolak koreksi saldo','#'+id,db);
  });
}

export async function adjustments() {
  return (await pool.query(`SELECT a.id,a.customer,u.name,a.delta,a.balance_before::float8 AS balance_before,a.note,
    a.created_at,a.decision FROM team_adjustments a JOIN users u ON u.id=a.customer
    ORDER BY (a.decision IS NULL) DESC,a.id DESC LIMIT 100`)).rows;
}
