import { Hono } from 'hono'
import { getCookie, setCookie } from 'hono/cookie'
import { bodyLimit } from 'hono/body-limit'
import { randomUUID, createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { first, apply, localResult, reserve } from './orders.js'
import { verifySignature } from './gateway.js'
import { home, receipt } from './pages.js'

const front=readFileSync(new URL('../../public/desain/index.html',import.meta.url),'utf8')
const sql=readFileSync(new URL('../../database/sandbox.sql',import.meta.url),'utf8')

export async function makeShop({db,origin,client,secret}){
  const app=new Hono()
  const mode=client?'sandbox':'local'
  const active=new Map()
  const checks=new Map()
  await db.exec(sql)

  function start(order){
    if(order.status!=='creating')return order
    if(!active.has(order.invoice)){
      const task=async()=>{
        const tx=client?await client.create(order,origin):localResult(order,'pending')
        return apply(db,order,tx)
      }
      active.set(order.invoice,task().finally(()=>active.delete(order.invoice)))
    }
    return active.get(order.invoice)
  }
  app.use('*',bodyLimit({maxSize:65536}))
  app.use('*',async(c,next)=>{
    c.header('Cache-Control','no-store')
    // no-referrer makes browsers send "Origin: null" on form posts, which the origin check rejects.
    c.header('Referrer-Policy','same-origin')
    c.header('X-Frame-Options','DENY')
    if(c.req.path==='/api/webhooks/fintar')return next()
    if(c.req.header('host')!==new URL(origin).host)return c.text('Host tidak sesuai',403)
    if(c.req.method==='POST' && c.req.header('origin')!==origin)return c.text('Asal tidak sesuai',403)
    let session=getCookie(c,'ns_test')
    if(!session){
      session=randomUUID()
      setCookie(c,'ns_test',session,{httpOnly:true,sameSite:'Lax',path:'/'})
    }
    c.set('owner',createHash('sha256').update(session).digest('hex'))
    await next()
  })
  app.onError((_,c)=>c.text('Permintaan belum selesai. Periksa riwayat sebelum mencoba lagi.',503))
  app.get('/',async c=>{
    const result=await db.query('SELECT invoice,status FROM ns_test_orders WHERE owner_hash=$1 AND mode=$2 ORDER BY created_at DESC LIMIT 20',[c.get('owner'),mode])
    return c.html(home(mode,result.rows))
  })
  app.get('/toko',c=>{
    const nonce=randomUUID()
    setCookie(c,'ns_intent',nonce,{httpOnly:true,sameSite:'Strict',path:'/'})
    return c.html(front.replace('<head>',`<head><meta name="niskala-test" data-mode="${mode}" content="${nonce}">`))
  })
  app.post('/checkout',async c=>{
    const f=await c.req.parseBody()
    if(!f.nonce||f.nonce!==getCookie(c,'ns_intent')||f.sku!=='telkomsel'||f.product!=='Pulsa Rp20.000'||
      f.target!=='081200000000'||f.price!=='21000')return c.text('Data uji tidak valid. Buka kembali halaman uji.',422)
    const order=await reserve(db,c.get('owner'),mode,f.nonce)
    if(!order)return c.notFound()
    const result=await start(order).catch?.(()=>order) ?? order
    return c.redirect(result.checkout_url || '/hasil/'+order.invoice,303)
  })
  const owned=c=>first(db,'SELECT * FROM ns_test_orders WHERE invoice=$1 AND owner_hash=$2 AND mode=$3',c.req.param('id'),c.get('owner'),mode)
  app.get('/hasil/:id',async c=>{
    let order=await owned(c)
    if(!order)return c.notFound()
    if(client&&order.provider_id&&!['succeeded','review'].includes(order.status)){
      const last=checks.get(order.invoice)||0
      if(Date.now()-last>1500){
        checks.set(order.invoice,Date.now())
        try{order=await apply(db,order,await client.get(order))}
        catch{return c.html(receipt(order,true),502)}
      }
    }
    return c.html(receipt(order))
  })
  app.post('/aksi/:id/:action',async c=>{
    const order=await owned(c)
    if(!order)return c.notFound()
    const action=c.req.param('action')
    const path='/hasil/'+order.invoice
    if(action==='retry'&&order.status==='creating'){
      const current=await start(order).catch(()=>order)
      return c.redirect(current.checkout_url||path,303)
    }
    if(order.status!=='pending'||!['succeeded','expired','failed'].includes(action)||
      (client&&action==='failed'))return c.text('Aksi tidak tersedia.',409)
    if(client){
      await client.simulate(order,action)
      checks.delete(order.invoice)
    }else await apply(db,order,localResult(order,action))
    return c.redirect(path,303)
  })
  app.post('/api/webhooks/fintar',async c=>{
    if(!client||!secret)return c.notFound()
    const raw=Buffer.from(await c.req.arrayBuffer())
    if(!verifySignature(raw,c.req.header('Fintar-Signature-V1'),secret))return c.text('Signature tidak cocok',401)
    let event
    try{event=JSON.parse(raw.toString('utf8'))}catch{return c.text('JSON invalid',400)}
    const data=event?.data
    if(event?.livemode!==false||!/^evt_[\w-]+$/.test(event.id)||!data?.payment_request_id||
       !['payment.paid','payment.failed','payment.expired'].includes(event.type))return c.text('Event tidak sesuai',422)
    const order=await first(db,"SELECT * FROM ns_test_orders WHERE invoice=$1 AND mode='sandbox'",data.external_id)
    if(!order||!order.provider_id)return c.text('Referensi belum tersedia',503)
    if(order.provider_id!==data.payment_request_id||data.currency!=='IDR'||order.amount!==data.amount)
      return c.text('Bukti tidak cocok',422)
    // Webhooks do not include a QRIS method. Correlate with the previously checked provider ID.
    await apply(db,order,{...data,id:data.payment_request_id,livemode:false,payment_method:'qris'},event.id)
    return c.json({ok:true})
  })
  return app
}
