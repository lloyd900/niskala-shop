// Single guest purchase for a recorded Fintar test. No production keys, fulfillment or deployments.
import {chromium} from 'playwright-core'
import {createServer} from 'node:http'
import {readFileSync,existsSync} from 'node:fs'
import {parseEnv} from 'node:util'
import {randomUUID} from 'node:crypto'
import {record} from './film.mjs'
import assert from 'node:assert/strict'

const api='https://api.fintar.id'
const order={external_id:'NS-'+randomUUID().slice(0,8).toUpperCase(),amount:21000}
const nonce=randomUUID()
const front=readFileSync(new URL('../../public/desain/index.html',import.meta.url),'utf8')
const logo=readFileSync(new URL('../src/art/niskala-simpul-112.webp',import.meta.url),'base64')
const config=new URL('../.env.fintar.local',import.meta.url)
const key=existsSync(config)?parseEnv(readFileSync(config,'utf8')).FINTAR_TEST_KEY:''
const auth={Authorization:'Bearer '+key}
function match(tx,id){
  return !!tx && tx.livemode===false && tx.external_id===order.external_id &&
    tx.amount===order.amount && tx.currency==='IDR' && tx.payment_method==='qris' &&
    typeof tx.id==='string' && /^payreq_[a-zA-Z0-9_-]+$/.test(tx.id) && (!id||id===tx.id)
}
function validCart(fields){
  return fields.get('nonce')===nonce && fields.get('sku')==='telkomsel' &&
    fields.get('target')==='081200000000' && fields.get('product')==='Pulsa Rp20.000' &&
    fields.get('price')===String(order.amount)
}
async function request(path,options){
  const response=await fetch(api+path,{...options,signal:AbortSignal.timeout(20000),redirect:'error'})
  if(!response.ok){
    const body=await response.json().catch(()=>({}))
    const code=body.error?.code||body.code
    throw new Error('Respons Fintar HTTP '+response.status+(/^[a-z_]{2,50}$/.test(code)?' '+code:''))
  }
  return response.status===204?{}:response.json()
}
function checkoutToken(tx){
  const url=new URL(tx.checkout_url)
  const token=url.pathname.match(/^\/p\/([a-zA-Z0-9_-]+)\/?$/)?.[1]
  if(!token||url.protocol!=='https:'||url.username||url.password||url.port||
     !(url.hostname==='fintar.id'||url.hostname.endsWith('.fintar.id')))throw Error('URL checkout tidak sesuai')
  return token
}
function receipt(tx,expectedId){
  const ok=match(tx,expectedId)&&tx.status==='succeeded'&&Boolean(expectedId)
  const state=ok?'Lunas':'Belum terverifikasi'
  return '<!doctype html><html lang="id"><meta charset="utf-8"><title>Niskala Shop · Hasil pembayaran</title>'+
    '<style>body{margin:0;background:radial-gradient(ellipse at 10% 90%,#293917,transparent 60%),#101312;color:#f9faf8;font:21px/1.5 system-ui;min-height:100vh;display:grid;place-items:center}article{width:580px;background:#1b201e;border:1px solid #496627;padding:46px;border-radius:20px}b{color:#a1f338}img{width:40px;background:#a1f338;vertical-align:middle;border-radius:10px;margin-right:12px}p{display:flex;justify-content:space-between;border-bottom:1px solid #ffffff1f;padding-bottom:18px}small{color:#c2c8c4}</style>'+
    '<article><img src="data:image/webp;base64,'+logo+'">Niskala <b>Shop</b> &nbsp; · &nbsp; Fintar Sandbox'+
    '<h1>'+state+'</h1><p>Invoice <b>'+order.external_id+'</b></p><p>Produk <span>Telkomsel · Pulsa Rp20.000</span></p>'+
    '<p>Nomor uji <span>081200000000</span></p><p>Total QRIS <b>Rp21.000</b></p>'+
    '<small>'+(ok?'Pembayaran uji dikonfirmasi oleh API Fintar.':'Status belum dapat dipastikan. Jangan bayar ulang.')+
    ' Tanpa uang nyata atau pengiriman pulsa.</small></article></html>'
}
// Shared by the recording and --check so both exercise the same server.
async function shop(){
  let origin,tx,creation,verified=false,issue
  const server=createServer(async(req,res)=>{
    res.setHeader('Cache-Control','no-store')
    // no-referrer would make Chrome send "Origin: null" with the checkout form.
    res.setHeader('Referrer-Policy','same-origin')
    res.setHeader('X-Frame-Options','DENY')
    res.setHeader('Content-Type','text/html; charset=utf-8')
    try{
      if(req.headers.host!==new URL(origin).host)return res.writeHead(403).end()
      const path=new URL(req.url,origin).pathname
      if(path==='/'&&req.method==='GET'){
        return res.end(front.replace('<head>','<head><meta name="niskala-test" content="'+nonce+'">'))
      }
      if(path==='/checkout'&&req.method==='POST'&&req.headers.origin===origin){
        let body=''
        for await(const part of req){body+=part;if(body.length>2048)return res.writeHead(413).end()}
        if(!validCart(new URLSearchParams(body)))return res.writeHead(422).end('Keranjang uji tidak sesuai.')
        creation??=request('/v1/transactions',{
          method:'POST',headers:{...auth,'Content-Type':'application/json','Idempotency-Key':nonce},
          body:JSON.stringify({...order,description:'Niskala Shop - Pulsa Telkomsel Rp20.000',
            customer:{name:'Pembeli Uji Niskala',email:'demo@example.com'},
            order_items:[{name:'Pulsa Telkomsel Rp20.000',price:order.amount,quantity:1}],
            payment_methods:['qris'],fee_bearer:'merchant',checkout:{steps:['payment']},return_url:origin+'/hasil'})
        })
        tx=await creation
        if(!match(tx)||tx.status!=='pending')throw Error('Data pembayaran uji tidak sesuai.')
        checkoutToken(tx)
        console.log('Tagihan Fintar Sandbox diterima',order.external_id)
        return res.writeHead(303,{Location:tx.checkout_url}).end()
      }
      if(path==='/hasil'&&tx&&req.method==='GET'){
        // Never trust status or id in the return URL.
        const fresh=await request('/v1/transactions/'+encodeURIComponent(tx.id),{headers:auth})
        verified=match(fresh,tx.id)&&fresh.status==='succeeded'
        return res.end(receipt(fresh,tx.id))
      }
      res.writeHead(404).end()
    }catch(err){
      issue=err.message.startsWith('Respons Fintar HTTP')?err.message:'Gagal memverifikasi data Sandbox.'
      res.writeHead(502).end(issue)
    }
  })
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve))
  origin='http://127.0.0.1:'+server.address().port
  return {origin,close:()=>server.close(),get tx(){return tx},get verified(){return verified},get issue(){return issue}}
}
async function run(){
  if(!/^ft_test_\S+$/.test(key))throw Error('Kunci Sandbox belum tersedia. Isi FINTAR_TEST_KEY di frontend/.env.fintar.local. Kunci Live ditolak.')
  if(!front.includes('niskala-test'))throw Error('Jalankan npm run build terlebih dahulu.')
  const store=await shop()
  const {origin}=store
  let browser,issue
  try{
    browser=await chromium.launch({channel:process.env.CHROME_CHANNEL||'chrome',headless:true})
    const page=await browser.newPage({viewport:{width:1440,height:1000}})
    const wait=ms=>page.waitForTimeout(ms)
    const click=async text=>{await wait(1450);await page.getByText(text,{exact:true}).first().click()}
    await page.goto(origin)
    await page.locator('.hero').waitFor()
    const finish=await record(page,'08_niskala_fintar_sandbox.mp4')
    await wait(2500)
    await page.locator('.categories a[href="#pulsa"]').click()
    await wait(2100)
    await page.locator('.product[href="#beli/telkomsel"]').click()
    await wait(1800)
    await page.locator('.steps').evaluate(el=>el.scrollIntoView({behavior:'smooth',block:'center'}))
    await wait(1100)
    await page.getByLabel('Nomor HP').pressSequentially('081200000000',{delay:130})
    await click('Pulsa Rp20.000')
    await click('Konfirmasi Pesanan')
    await wait(1900)
    await click('Bayar di Fintar Sandbox')
    await page.waitForURL(u=>u.protocol==='https:' && (u.hostname==='fintar.id'||u.hostname.endsWith('.fintar.id')),{timeout:25000})
    if(!match(store.tx))throw Error()
    await page.waitForLoadState('domcontentloaded')
    console.log('Masuk halaman Fintar Checkout')
    await page.getByText(/21[., ]000/).first().waitFor({timeout:20000})
    await page.getByText(/QRIS/i).first().waitFor({timeout:10000})
    console.log('Nominal dan QRIS terlihat')
    await wait(6000)
    await request('/api/v1/checkout/'+checkoutToken(store.tx)+'/simulate-payment',{
      method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({outcome:'succeeded'})
    })
    console.log('Simulasi pembayaran terkirim')
    try{await page.waitForURL(u=>u.origin===origin&&u.pathname==='/hasil',{timeout:12000})}
    catch{await page.goto(origin+'/hasil')}
    await page.getByRole('heading',{name:'Lunas',exact:true}).waitFor({timeout:8000})
    if(!store.verified)throw Error()
    await wait(5500)
    await finish()
  }catch(err){
    issue=err.message.startsWith('Respons Fintar HTTP')?err.message:store.issue
    console.log('Tahap terakhir:',{invoice:order.external_id,created:Boolean(store.tx),verified:store.verified})
    throw Error(issue||'Rekaman dihentikan. Periksa jaringan, FFmpeg, halaman QRIS, dan status transaksi Sandbox '+order.external_id+'.')
  }finally{
    await browser?.close()
    store.close()
  }
}
if(process.argv.includes('--check')){
  const fake={...order,id:'payreq_fixture',currency:'IDR',livemode:false,payment_method:'qris',status:'succeeded'}
  assert.match(receipt(fake,fake.id),/<h1>Lunas/)
  for(const patch of [{id:'payreq_other'},{amount:1},{livemode:true},{status:'pending'},{status:'expired'},{external_id:'abc'},{currency:'USD'},{payment_method:'va'}]){
    assert.doesNotMatch(receipt({...fake,...patch},fake.id),/<h1>Lunas/)
  }
  assert.throws(()=>checkoutToken({checkout_url:'https://notfintar.id/p/sample'}))
  assert.equal(checkoutToken({checkout_url:'https://api.fintar.id/p/sample'}),'sample')
  assert(front.includes('niskala-test'))
  // Submit the real form in Chrome. Fintar is a stub here and Chrome cannot resolve outside hosts.
  const pending={...fake,status:'pending',checkout_url:'https://app.fintar.id/p/sample'}
  const sent=[]
  globalThis.fetch=async(url,options={})=>{
    sent.push({url,method:options.method||'GET'})
    return Response.json(options.method==='POST'?pending:fake)
  }
  const store=await shop()
  let browser
  try{
    browser=await chromium.launch({channel:process.env.CHROME_CHANNEL||'chrome',headless:true,
      args:['--host-resolver-rules=MAP * ~NOTFOUND , EXCLUDE 127.0.0.1']})
    const page=await browser.newPage({viewport:{width:1440,height:1000}})
    page.setDefaultTimeout(8000)
    await page.goto(store.origin)
    await page.locator('.categories a[href="#pulsa"]').click()
    await page.locator('.product[href="#beli/telkomsel"]').click()
    await page.getByLabel('Nomor HP').fill('081200000000')
    await page.getByText('Pulsa Rp20.000',{exact:true}).click()
    await page.getByText('Konfirmasi Pesanan',{exact:true}).click()
    const fields=new URLSearchParams(await page.locator('form[action="/checkout"]').evaluate(f=>[...new FormData(f)]))
    assert(validCart(fields))
    fields.set('price','1')
    assert(!validCart(fields))
    const [response]=await Promise.all([
      page.waitForResponse(store.origin+'/checkout'),
      page.getByText('Bayar di Fintar Sandbox',{exact:true}).click()
    ])
    assert.equal(response.status(),303,'Formulir checkout ditolak server')
    assert.equal(response.headers().location,pending.checkout_url)
    const result=await browser.newPage()
    await result.goto(store.origin+'/hasil')
    await result.getByRole('heading',{name:'Lunas',exact:true}).waitFor({timeout:8000})
    assert(store.verified)
    assert.deepEqual(sent,[
      {url:api+'/v1/transactions',method:'POST'},
      {url:api+'/v1/transactions/'+fake.id,method:'GET'}
    ])
  }finally{
    await browser?.close()
    store.close()
  }
  console.log('PASS · pengujian lokal saja, tanpa jaringan')
}else run().catch(e=>{console.error(e.message);process.exitCode=1})
