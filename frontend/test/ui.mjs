import { chromium } from 'playwright-core'
import assert from 'node:assert/strict'
import { fileURLToPath } from 'node:url'
import { mkdirSync } from 'node:fs'

const browser = await chromium.launch({ channel:process.env.CHROME_CHANNEL || 'chrome', headless:true })
const url = new URL('../../public/desain/index.html',import.meta.url)
const dir=fileURLToPath(new URL('../.checks/',import.meta.url))
mkdirSync(dir,{recursive:true})
try{
  const page = await browser.newPage()
  page.setDefaultTimeout(4500)
  const errors=[]
  page.on('pageerror',e=>errors.push(e.message))
  page.on('request',r=>{if(/^https?:/.test(r.url()))errors.push(r.url())})
  const go=async (path)=>{
    await page.goto(url.href+'#'+path)
    await page.waitForSelector('main')
    await page.evaluate(()=>document.fonts.ready)
    await page.waitForTimeout(100)
  }
  const snap=async(name)=>page.screenshot({path:dir+name+'.png'})
  const check=async label=>{
    const overflow=await page.evaluate(()=>document.documentElement.scrollWidth-window.innerWidth)
    assert.equal(overflow,0,label+' overflow')
  }
  const click=async text=>page.getByText(text,{exact:true}).first().click()
  for(const width of [1366,390,320,768]){
    await page.setViewportSize({width,height:width===1366?920:844})
    await go('beranda')
    await page.locator('.hero').waitFor()
    await check('home '+width)
    if(width!==768)await snap('home'+width)
    assert.equal(await page.locator('.logo img').first().evaluate(x=>x.naturalWidth),112)
    assert.equal(await page.evaluate(()=>document.querySelector('link[rel=icon]').href.startsWith('data:image/webp;base64,') && document.querySelector('link[rel=icon]').href===document.querySelector('.logo img').src), true)
    await page.getByLabel('Banner 3').click()
    await check('slide '+width)
    await page.locator('a[href="#beli/mlbb"]').click()
    await page.getByLabel('ID Player').fill('1020304')
    await page.getByLabel('ID Server').fill('1002')
    await click('344 Diamond')
    await check('order '+width)
    if(width===1366||width===390)await snap('order'+width)
    await click('Konfirmasi Pesanan')
    await click('Simulasikan OTP & lanjut')
    await click('Simulasikan pembayaran')
    await page.getByText('Berhasil',{exact:true}).waitFor()
    await check('invoice '+width)
    for (const path of ['beli/play','pulsa','beli/token','beli/telkomsel','bantuan','akun','transaksi','admin']){
      await go(path)
      await check(path+' '+width)
      if(width===1366&&['beli/play','pulsa'].includes(path))await snap(path.replace('/',''))
    }
    console.log('PASS',width)
  }
  await go('akun')
  await click('Gunakan akun demo')
  await click('Isi saldo')
  await click('Buat QRIS demo')
  await click('Simulasikan pembayaran')
  await page.getByText('Berhasil',{exact:true}).waitFor()
  await click('Ke akun')
  await page.locator('h2').filter({hasText:'Rp125.000'}).waitFor()
  await go('beli/token')
  await page.getByLabel('Nomor meter atau ID pelanggan').fill('00000000001')
  await page.locator('.option').nth(1).click()
  await click('Konfirmasi Pesanan')
  await click('Simulasikan PIN & bayar')
  await page.getByText('Berhasil',{exact:true}).waitFor()
  await click('Ke akun')
  await page.locator('h2').filter({hasText:'Rp73.500'}).waitFor()
  assert.deepEqual(errors,[])
  console.log('PASS balance, guest, offline, no runtime errors')
} finally {await browser.close()}
