import { pool, withTransaction } from '../config/db.js';
import { PublicError, readNote } from '../utils/input.js';
import { audit } from '../utils/teamSession.js';
import { controls, adjustments } from './teamControls.js';
import { approveRefund } from './refundService.js';

export async function requestRefund(actor,{ref_id,amount,note}) {
  if (!Number.isSafeInteger(amount) || amount<1 || amount>2147483647) throw new PublicError('Nominal tidak valid');
  const reason = readNote(note);
  await withTransaction(async db => {
    const result = await db.query(`INSERT INTO team_refunds(ref_id,amount,note,requester)
      SELECT ref_id,$2::integer,$3,$4 FROM transactions WHERE ref_id=$1 AND paid_at IS NOT NULL
        AND status='success' AND payment_method='direct' AND review_at IS NULL AND sell_price >= $2::integer
      ON CONFLICT DO NOTHING RETURNING id`,[String(ref_id),amount,reason,actor.id]);
    if (!result.rows.length) throw new PublicError('Periksa status, nominal, atau pengajuan yang sudah ada.',409);
    await audit(actor,'Ajukan refund',ref_id,db);
  });
}

export async function decide(actor,{id,decision}) {
  if (!['approved','rejected'].includes(decision) || !/^\d{1,18}$/.test(String(id))) throw new PublicError('Keputusan tidak valid');
  await withTransaction(async db => {
    const {rows} = await db.query(`UPDATE team_refunds SET decision=$1,reviewer=$2,decided_at=NOW()
      WHERE id=$3 AND requester<>$2 AND decision IS NULL RETURNING *`,[decision,actor.id,id]);
    if (!rows.length) throw new PublicError('Pengajuan sudah diproses atau dibuat sendiri.',409);
    if (decision==='approved') await approveRefund(rows[0],db,true);
    await audit(actor,decision==='approved'?'Setujui refund':'Tolak refund',rows[0].ref_id,db);
  });
}

export async function overview(actor) {
  const {role} = actor;
  const finance = ['owner','finance'].includes(role);
  const info = { actor };
  if (role==='owner' || role==='developer') info.controls=await controls();
  if (finance) {
    info.adjustments=await adjustments();
    info.report = (await pool.query(`SELECT COUNT(*)::int AS paid,
      COALESCE(SUM(sell_price),0)::float8 AS sales,
      COALESCE(SUM(sell_price-base_price) FILTER(WHERE status='success'),0)::float8 AS margin,
      (SELECT COALESCE(SUM(amount),0)::float8 FROM order_resolutions WHERE action='refunded') AS refunded
      FROM transactions WHERE paid_at IS NOT NULL`)).rows[0];
  }
  if (role !== 'developer') {
    info.requests = (await pool.query(`SELECT r.id,r.ref_id,r.amount,r.note,r.requester,r.created_at,r.decision,
      u.name AS author FROM team_refunds r JOIN users u ON u.id=r.requester
      WHERE ($1::boolean OR r.requester=$2) AND r.decision IS NULL ORDER BY r.id`,[finance,actor.id])).rows;
  }
  if (role==='owner' || role==='developer') {
    info.events = (await pool.query(`SELECT e.id,e.action,e.created_at,e.role,
      CASE WHEN $1 THEN e.target END AS target,CASE WHEN $1 THEN u.name END AS author
      FROM team_events e LEFT JOIN users u ON u.id=e.actor
      WHERE $1 OR e.action LIKE 'HTTP 5%' OR e.action LIKE 'Sinkron%'
      ORDER BY e.id DESC LIMIT 100`,[role==='owner'])).rows;
    info.health = (await pool.query(`SELECT COUNT(*)::int AS pending FROM transactions WHERE status IN ('pending','processing')`)).rows[0];
  }
  return info;
}
