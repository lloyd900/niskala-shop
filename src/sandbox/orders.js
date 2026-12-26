import { randomUUID } from 'node:crypto'
import { matches, tokenOf } from './gateway.js'

export async function first(db,sql,...args) {
  return (await db.query(sql,args)).rows[0]
}

export async function reserve(db,owner,mode,intent) {
  const invoice='NS-'+randomUUID().replaceAll('-','').slice(0,16).toUpperCase()
  await db.query(`INSERT INTO ns_test_orders (invoice,owner_hash,mode,intent,amount,status)
    VALUES ($1,$2,$3,$4,21000,'creating') ON CONFLICT (intent) DO NOTHING`,[invoice,owner,mode,intent])
  return first(db,'SELECT * FROM ns_test_orders WHERE owner_hash=$1 AND mode=$2 AND intent=$3',owner,mode,intent)
}

// Serialize state and accounting together. A late payment needs a review, never a second delivery.
export async function apply(db,order,tx,eventId=null) {
  return db.transaction(async conn=>{
    const row=await first(conn,'SELECT * FROM ns_test_orders WHERE invoice=$1 FOR UPDATE',order.invoice)
    if(!matches(row,tx)) throw Error('Unmatched transaction')
    if(!row.provider_id && row.mode==='sandbox' && tx.status==='pending')tokenOf(tx.checkout_url)
    if(eventId){
      const saved=await first(conn,`INSERT INTO ns_test_events (event_id,invoice,received_status)
        VALUES ($1,$2,$3) ON CONFLICT DO NOTHING RETURNING event_id`,eventId,row.invoice,tx.status)
      if(!saved)return row
    }
    const final=['succeeded','review'].includes(row.status)
    const terminated=['expired','failed','canceled'].includes(row.status)
    if(final || (terminated && tx.status!=='succeeded'))return row
    const status=terminated?'review':tx.status
    if(tx.status==='succeeded'){
      await conn.query(`INSERT INTO ns_test_receipts (invoice,provider_id,amount)
        VALUES ($1,$2,$3) ON CONFLICT (invoice) DO NOTHING`,[row.invoice,tx.id,row.amount])
    }
    return first(conn,`UPDATE ns_test_orders SET provider_id=$2,status=$3,checkout_url=$4,
      updated_at=now() WHERE invoice=$1 RETURNING *`,row.invoice,tx.id,status,
      status==='pending'?(row.checkout_url||tx.checkout_url||null):null)
  })
}

export function localResult(order,status) {
  if(order.mode!=='local')throw Error('Local only')
  return {id:'payreq_local_'+order.invoice,external_id:order.invoice,amount:order.amount,
    status,livemode:false,currency:'IDR',payment_method:'qris'}
}
