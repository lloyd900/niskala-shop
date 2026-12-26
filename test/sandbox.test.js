// No network: local mode, plus sandbox mode against a fake Fintar client. Database is in memory.
import { after, before, beforeEach, test } from 'node:test'
import assert from 'node:assert/strict'
import { createHmac } from 'node:crypto'
import { PGlite } from '@electric-sql/pglite'
import { makeShop } from '../src/sandbox/app.js'
import { gateway, matches, tokenOf, verifySignature } from '../src/sandbox/gateway.js'

const origin='http://127.0.0.1:3100'
const secret='rahasia-khusus-tes'
const realFetch=globalThis.fetch
let db

before(async()=>{
  globalThis.fetch=()=>{throw Error('Tes tidak boleh memakai jaringan')}
  db=await PGlite.create()
  await makeShop({db,origin})
})
beforeEach(()=>db.exec('TRUNCATE ns_test_events, ns_test_receipts, ns_test_orders'))
after(async()=>{
  globalThis.fetch=realFetch
  await db.close()
})

const rows=async table=>(await db.query('SELECT * FROM '+table)).rows

// Minimal browser: keeps cookies and sends the headers the app checks.
function visitor(app){
  const jar=new Map()
  async function call(path,{method='GET',form,headers={}}={}){
    const res=await app.request(origin+path,{
      method,
      headers:{host:new URL(origin).host,cookie:[...jar].map(p=>p.join('=')).join('; '),
        ...(method==='POST'?{origin}:{}),...headers},
      body:form?new URLSearchParams(form):undefined
    })
    for(const line of res.headers.getSetCookie()){
      const [name,value]=line.split(';')[0].split('=')
      jar.set(name,value)
    }
    return res
  }
  return {
    call,
    async cart(patch={}){
      const page=await (await call('/toko')).text()
      const nonce=/name="niskala-test" data-mode="\w+" content="([^"]+)"/.exec(page)[1]
      return {nonce,sku:'telkomsel',product:'Pulsa Rp20.000',target:'081200000000',price:'21000',...patch}
    },
    checkout(form){return call('/checkout',{method:'POST',form})},
    async buy(){return (await this.checkout(await this.cart())).headers.get('location')}
  }
}

function fakeFintar(){
  const calls={create:0,get:0}
  const remote={status:'pending'}
  const tx=order=>({id:'payreq_'+order.invoice,external_id:order.invoice,amount:order.amount,currency:'IDR',
    livemode:false,payment_method:'qris',status:remote.status,checkout_url:'https://app.fintar.id/p/'+order.invoice})
  return {calls,remote,
    async create(order){calls.create++;if(remote.down)throw Error('timeout');return tx(order)},
    async get(order){calls.get++;return tx(order)},
    async simulate(_,outcome){remote.status=outcome}
  }
}

function webhook(app,event,{key=secret,time=Math.floor(Date.now()/1000)}={}){
  const body=JSON.stringify(event)
  const sign=createHmac('sha256',key).update(time+'.').update(body).digest('hex')
  return app.request(origin+'/api/webhooks/fintar',{method:'POST',body,headers:{'Fintar-Signature-V1':`t=${time},v1=${sign}`}})
}
const paidEvent=(order,patch={},id='evt_1')=>({id,type:'payment.paid',livemode:false,data:{
  payment_request_id:order.provider_id,external_id:order.invoice,amount:21000,currency:'IDR',status:'succeeded',...patch}})

test('lokal: beli lalu lunas mencatat satu penerimaan',async()=>{
  const v=visitor(await makeShop({db,origin}))
  const path=await v.buy()
  assert.match(path,/^\/hasil\/NS-[0-9A-F]{16}$/)
  assert.match(await (await v.call(path)).text(),/<h1>Menunggu pembayaran/)
  const action=path.replace('/hasil/','/aksi/')+'/succeeded'
  assert.equal((await v.call(action,{method:'POST'})).status,303)
  assert.match(await (await v.call(path)).text(),/<h1>Lunas/)
  assert.equal((await v.call(action,{method:'POST'})).status,409)
  assert.equal((await rows('ns_test_receipts')).length,1)
})

test('lokal: gagal dan kedaluwarsa tidak mencatat penerimaan',async()=>{
  const v=visitor(await makeShop({db,origin}))
  for(const [action,title] of [['failed','Pembayaran gagal'],['expired','Kedaluwarsa']]){
    const path=await v.buy()
    await v.call(path.replace('/hasil/','/aksi/')+'/'+action,{method:'POST'})
    assert.ok((await (await v.call(path)).text()).includes('<h1>'+title))
  }
  assert.equal((await rows('ns_test_receipts')).length,0)
})

test('klik bayar ganda memakai satu invoice dan satu tagihan',async()=>{
  const client=fakeFintar()
  const v=visitor(await makeShop({db,origin,client}))
  const cart=await v.cart()
  const [a,b]=await Promise.all([v.checkout(cart),v.checkout(cart)])
  const c=await v.checkout(cart)
  assert.equal(a.status,303)
  assert.equal(a.headers.get('location'),b.headers.get('location'))
  assert.equal(a.headers.get('location'),c.headers.get('location'))
  assert.equal((await rows('ns_test_orders')).length,1)
  assert.equal(client.calls.create,1)
})

test('keranjang yang diubah ditolak',async()=>{
  const v=visitor(await makeShop({db,origin}))
  for(const patch of [{price:'1'},{target:'081299999999'},{sku:'xl'},{product:'Pulsa Rp50.000'},{nonce:'palsu'}]){
    assert.equal((await v.checkout(await v.cart(patch))).status,422)
  }
  assert.equal((await rows('ns_test_orders')).length,0)
})

test('invoice orang lain, host asing dan origin asing ditolak',async()=>{
  const app=await makeShop({db,origin})
  const path=await visitor(app).buy()
  const other=visitor(app)
  await other.call('/')
  assert.equal((await other.call(path)).status,404)
  assert.equal((await other.call(path.replace('/hasil/','/aksi/')+'/succeeded',{method:'POST'})).status,404)
  assert.equal((await other.call('/',{headers:{host:'jahat.test'}})).status,403)
  assert.equal((await other.call('/checkout',{method:'POST',headers:{origin:'https://jahat.test'}})).status,403)
  assert.equal((await rows('ns_test_orders'))[0].status,'pending')
})

test('timeout saat membuat tagihan dipulihkan dengan invoice yang sama',async()=>{
  const client=fakeFintar()
  client.remote.down=true
  const v=visitor(await makeShop({db,origin,client}))
  const path=await v.buy()
  assert.match(await (await v.call(path)).text(),/<h1>Tagihan belum pasti/)
  client.remote.down=false
  const retry=await v.call(path.replace('/hasil/','/aksi/')+'/retry',{method:'POST'})
  assert.equal(retry.headers.get('location'),'https://app.fintar.id/p/'+path.split('/').at(-1))
  assert.equal((await rows('ns_test_orders')).length,1)
})

test('webhook sah berulang mencatat satu penerimaan dan status tidak mundur',async()=>{
  const app=await makeShop({db,origin,client:fakeFintar(),secret})
  await visitor(app).buy()
  const [order]=await rows('ns_test_orders')
  for(const id of ['evt_1','evt_1','evt_2'])assert.equal((await webhook(app,paidEvent(order,{},id))).status,200)
  const late={...paidEvent(order,{status:'expired'},'evt_3'),type:'payment.expired'}
  assert.equal((await webhook(app,late)).status,200)
  assert.equal((await rows('ns_test_orders'))[0].status,'succeeded')
  assert.equal((await rows('ns_test_receipts')).length,1)
  assert.equal((await rows('ns_test_events')).length,3)
})

test('webhook palsu, usang atau tidak cocok tidak mengubah pesanan',async()=>{
  const app=await makeShop({db,origin,client:fakeFintar(),secret})
  await visitor(app).buy()
  const [order]=await rows('ns_test_orders')
  const good=paidEvent(order)
  assert.equal((await webhook(app,good,{key:'salah'})).status,401)
  assert.equal((await webhook(app,good,{time:Math.floor(Date.now()/1000)-600})).status,401)
  assert.equal((await webhook(app,{...good,livemode:true})).status,422)
  assert.equal((await webhook(app,paidEvent(order,{amount:1}))).status,422)
  assert.equal((await webhook(app,paidEvent(order,{payment_request_id:'payreq_lain'}))).status,422)
  assert.equal((await rows('ns_test_orders'))[0].status,'pending')
  assert.equal((await rows('ns_test_receipts')).length,0)
})

test('dana masuk setelah kedaluwarsa ditahan untuk pemeriksaan',async()=>{
  const app=await makeShop({db,origin,client:fakeFintar(),secret})
  await visitor(app).buy()
  const [order]=await rows('ns_test_orders')
  await webhook(app,{...paidEvent(order,{status:'expired'},'evt_1'),type:'payment.expired'})
  await webhook(app,paidEvent(order,{},'evt_2'))
  assert.equal((await rows('ns_test_orders'))[0].status,'review')
  assert.equal((await rows('ns_test_receipts')).length,1)
})

test('gateway menolak kunci live, URL asing dan transaksi tidak cocok',()=>{
  assert.throws(()=>gateway('ft_live_contoh'))
  assert.throws(()=>gateway(''))
  assert.throws(()=>tokenOf('https://notfintar.id/p/abc'))
  assert.equal(tokenOf('https://app.fintar.id/p/abc'),'abc')
  assert.equal(verifySignature(Buffer.from('{}'),'',secret),false)
  const order={invoice:'NS-1',amount:21000}
  const tx={id:'payreq_1',external_id:'NS-1',amount:21000,currency:'IDR',livemode:false,payment_method:'qris',status:'pending'}
  assert.ok(matches(order,tx))
  for(const patch of [{amount:1},{livemode:true},{currency:'USD'},{external_id:'NS-2'},{status:'aneh'}])
    assert.ok(!matches(order,{...tx,...patch}))
})

test('kebijakan referrer tidak membuat form browser mengirim Origin null',async()=>{
  const v=visitor(await makeShop({db,origin}))
  assert.equal((await v.call('/toko')).headers.get('referrer-policy'),'same-origin')
  assert.equal((await v.call('/checkout',{method:'POST',headers:{origin:'null'}})).status,403)
})
