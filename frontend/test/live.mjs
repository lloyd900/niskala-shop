// Alur pembeli di Chrome dengan backend asli. Database di memori, MeldaPay, VIPayment dan PremiumKita tiruan.
// Chrome tidak bisa membuka alamat luar, jadi tes ini tidak pernah membuat transaksi sungguhan.
import { after, afterEach, before, beforeEach, test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync,readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { serve } from '@hono/node-server'
import { chromium } from 'playwright-core'
import { app, bills, env, gateway, paidWebhook, premium, premiumkita, query, row, supplier } from '../../test/support/shop.js'

const path=to=>fileURLToPath(new URL(to,import.meta.url))
const shots=path('../.checks/')
const HP={width:390,height:844}
const DESKTOP={width:1366,height:920}
// down: rute API yang diputus sebelum atau sesudah server memprosesnya
const down={before:null,after:null}
let server,origin,browser,problems
let visitors=0

before(async()=>{
  mkdirSync(shots,{recursive:true})
  await new Promise(done=>{
    // Tiap tes memakai alamat pengunjung sendiri, supaya batas jumlah permintaan tidak terbawa ke tes lain
    server=serve({fetch:request=>app.fetch(request,{incoming:{socket:{remoteAddress:'10.1.0.'+visitors}}}),port:0,hostname:'127.0.0.1'},done)
  })
  origin='http://127.0.0.1:'+server.address().port
  env.appBaseUrl=origin
  browser=await chromium.launch({channel:process.env.CHROME_CHANNEL||'chrome',headless:true,
    args:['--host-resolver-rules=MAP * ~NOTFOUND , EXCLUDE 127.0.0.1']})
  await query(`INSERT INTO products (buyer_sku_code, product_name, category, brand, product_type, supplier, base_price, markup_price, description) VALUES
    ('tsel5','Telkomsel 5.000','Pulsa','TELKOMSEL','prepaid','vipayment',5000,1000,'Masa aktif 7 hari'),
    ('tseldata','Telkomsel Data 2 GB / 7 Hari','Data','TELKOMSEL','prepaid','vipayment',12000,1500,'2 GB, 7 hari, seluruh Indonesia'),
    ('tri10','Tri 10.000','Pulsa','TRI','prepaid','vipayment',10000,1000,'-'),
    ('pln50','PLN 50.000','PLN','PLN','prepaid','vipayment',50000,1500,NULL),
    ('pln1jt','PLN 1.000.000','PLN','PLN','prepaid','vipayment',1000000,2500,NULL),
    ('ml86','MOBILELEGEND - 86 Diamond','Games','MOBILE LEGENDS','prepaid','vipayment',20000,1500,'[vipayment-game] user_id dan zone_id'),
    ('dana20','DANA 20.000','E-Money','DANA','prepaid','vipayment',20000,1000,NULL),
    ('mati','Indosat 5.000','Pulsa','INDOSAT','prepaid','vipayment',5000,1000,NULL)`)
})
beforeEach(async()=>{
  problems=[]
  visitors+=1
  Object.assign(down,{before:null,after:null})
  env.meldapay.apiKey='SBX_uji'
  env.mode='development'
  await query(`DELETE FROM products WHERE supplier='premiumkita'`)
  await query(`UPDATE products SET base_price=20000, buyer_product_status=TRUE, seller_product_status=(buyer_sku_code<>'mati') WHERE buyer_sku_code='tsel20'`)
  await query(`UPDATE products SET seller_product_status=FALSE WHERE buyer_sku_code='mati'`)
})
afterEach(async()=>{
  await Promise.all(browser.contexts().map(c=>c.close()))
  assert.deepEqual(problems,[],'galat di halaman')
})
after(async()=>{
  await browser?.close()
  server.closeAllConnections?.()
  server.close()
})

/** Browser pembeli baru dengan cookie sendiri. Halaman simulasi MeldaPay diganti halaman tiruan. */
async function buyer(viewport=DESKTOP){
  const context=await browser.newContext({viewport})
  const page=await context.newPage()
  page.setDefaultTimeout(7000)
  page.on('pageerror',e=>problems.push(e.message))
  page.on('console',m=>{if(/Content Security Policy/i.test(m.text()))problems.push(m.text())})
  page.on('request',r=>{
    const url=new URL(r.url())
    if(url.protocol.startsWith('http')&&url.origin!==origin&&url.hostname!=='meldapay.com')problems.push(r.url())
  })
  await context.route('https://meldapay.com/**',route=>route.fulfill({contentType:'text/html',body:'<h1>MeldaPay tiruan</h1>'}))
  await context.route(url=>url.pathname.startsWith('/api/'),async route=>{
    const url=route.request().url()
    if(down.before?.test(url))return route.abort()
    if(down.after?.test(url)){await route.fetch();return route.abort()}
    return route.continue()
  })
  const see=text=>page.getByText(text).first().waitFor()
  return {
    page,see,
    go:async hash=>{await page.goto(origin+'/#'+hash);await page.waitForSelector('main')},
    title:text=>page.getByRole('heading',{name:text,exact:true}).waitFor(),
    press:text=>page.getByRole('button',{name:text}).first().click(),
    shot:async name=>{
      await page.evaluate(()=>document.fonts.ready)
      const overflow=await page.evaluate(()=>document.documentElement.scrollWidth-window.innerWidth)
      assert.equal(overflow,0,name+' meluber ke samping')
      await page.screenshot({path:shots+'live-'+name+'.png'})
    },
  }
}
/** Dari halaman produk sampai jendela konfirmasi pulsa Rp21.000. */
async function pickPulsa(b){
  await b.go('beli/pulsa-telkomsel')
  await b.page.getByLabel('Nomor HP',{exact:true}).fill('+62 812-0000-0000')
  await b.page.getByRole('button',{name:/Pulsa Telkomsel 20\.000/}).click()
  await b.press('Konfirmasi Pesanan')
}
/** QR tampil di invoice tanpa meninggalkan toko. */
async function atQr(b){
  await b.title('Menunggu pembayaran')
  await b.page.getByRole('img',{name:'Kode QRIS'}).waitFor()
}
const recheck=b=>b.press('Cek status')
const orders=async()=>(await query('SELECT * FROM transactions ORDER BY id')).rows
const allowCheck=()=>query(`UPDATE payments SET checked_at = NOW() - INTERVAL '11 seconds'`)
const pay=async ref=>paidWebhook((await bills(ref)).at(-1))
// Lewat cabang pemasok tiruan test/support/shop.js. Mode development selalu mengirim kode contoh.
function mockSupplierOrders(){
  env.mode='production'
  env.meldapay.apiKey='kunci-asli-uji'
}

test('prabayar: dari katalog API sampai SN, status di URL diabaikan',async()=>{
  mockSupplierOrders()
  const b=await buyer()
  await b.go('beranda')
  await b.page.locator('.product[href="#beli/pulsa-telkomsel"]').waitFor()
  await b.shot('beranda')
  await b.page.locator('.product[href="#beli/pulsa-indosat"]').getByText('Stok habis / tidak tersedia').waitFor()
  assert.equal(await b.page.getByText(/^(Demo|Demo staf|Masuk|Akun)$|simulasi/i).count(),0,'fitur simulasi terlihat')
  await pickPulsa(b)
  assert.equal(await b.page.getByLabel('Nomor HP',{exact:true}).inputValue(),'081200000000')
  await b.shot('konfirmasi')
  await b.press('Bayar Rp21.000')
  await atQr(b)
  await b.see('Pastikan totalnya Rp21.000')
  assert.equal(supplier.sent.length,0,'produk terkirim sebelum dibayar')
  assert.equal(await b.page.getByLabel('Nama pembeli').count(),0,'data yang tidak dibutuhkan masih diminta')
  const saved=b.page.waitForEvent('download')
  await b.press('Simpan gambar QR')
  const file=await saved
  assert.match(file.suggestedFilename(),/^QRIS-PRE-.+\.png$/)
  await file.saveAs(shots+'live-qr-tersimpan.png')
  assert.equal(await b.page.getByRole('link',{name:'Simulasikan pembayaran uji'}).count(),0)
  const [order]=await orders()
  assert.equal(b.page.url(),`${origin}/#invoice/${order.ref_id}`)
  await b.shot('menunggu')

  ;(await bills(order.ref_id))[0].status='paid'
  supplier.reply={status:'Pending',message:'Transaksi Pending'}
  await allowCheck()
  await b.press('Cek status')
  await b.title('Sedang diproses')
  await query(`UPDATE transactions SET status='success', sn='SN-12345' WHERE ref_id=$1`,[order.ref_id])
  await b.title('Berhasil')
  await b.see('SN-12345')
  await b.shot('berhasil')
  assert.equal((await orders()).length,1)
  assert.equal(supplier.sent.length,1)

  await b.go('transaksi')
  await b.see(order.ref_id)
  await b.shot('transaksi')
  const other=await buyer()
  await other.go('invoice/'+order.ref_id)
  await other.title('Invoice tidak bisa dibuka')
})

test('tagihan kedaluwarsa: peringatan muncul, tagihan baru hanya setelah yang lama berakhir',async()=>{
  const b=await buyer(HP)
  await pickPulsa(b)
  await b.press('Bayar Rp21.000')
  await atQr(b)
  assert.equal(await b.page.getByRole('link',{name:'Simulasikan pembayaran uji'}).getAttribute('href'),'https://meldapay.com/payment/SBX-INV-0001')
  const [{ref_id:ref}]=await orders()
  await query(`UPDATE payments SET expires_at = NOW() - INTERVAL '1 minute'`)
  await recheck(b)
  await b.title('Tagihan berakhir')
  await b.see('Jika dana terpotong, cek status dulu')
  await b.shot('hp-berakhir')
  await b.press('Buat tagihan baru')
  await b.see('Tagihan sebelumnya sedang dipastikan')
  assert.equal((await bills(ref)).length,1)

  ;(await bills(ref))[0].status='expired'
  await b.press('Buat tagihan baru')
  await atQr(b)
  assert.equal((await bills(ref)).length,2)
  assert.equal((await orders()).length,1)
  await pay(ref)
  await recheck(b)
  await b.title('Berhasil')
})

test('pembayaran belum tersedia: pesanan tersimpan dan bisa dibayar kemudian',async()=>{
  env.meldapay.apiKey=''
  const b=await buyer(HP)
  await pickPulsa(b)
  await b.press('Bayar Rp21.000')
  await b.see('Pembayaran belum tersedia')
  await b.shot('hp-503')
  const [{ref_id:ref}]=await orders()
  await b.page.getByRole('link',{name:ref}).click()
  await b.title('Belum dibayar')
  await b.shot('hp-belum-dibayar')
  await b.press('Bayar Rp21.000')
  await b.see('Pembayaran belum tersedia')
  env.meldapay.apiKey='SBX_uji'
  await b.press('Bayar Rp21.000')
  await atQr(b)
  assert.equal((await orders()).length,1)
})

test('pesanan gagal setelah dibayar meminta pengembalian dana, bukan bayar ulang',async()=>{
  mockSupplierOrders()
  const b=await buyer()
  await pickPulsa(b)
  await b.press('Bayar Rp21.000')
  await atQr(b)
  const [{ref_id:ref}]=await orders()
  supplier.reply={status:'Gagal',rc:'54',message:'Nomor Tujuan Salah'}
  await pay(ref)
  await recheck(b)
  await b.title('Pesanan gagal')
  await b.see('Dana perlu dikembalikan')
  await b.see('Nomor Tujuan Salah')
  assert.equal(await b.page.getByRole('button',{name:/Bayar/}).count(),0)
  await b.shot('gagal')
})

test('harga naik dan produk hilang saat memesan',async()=>{
  const b=await buyer()
  await pickPulsa(b)
  await query(`UPDATE products SET base_price=21000 WHERE buyer_sku_code='tsel20'`)
  await b.press('Bayar Rp21.000')
  await b.see('Harga berubah dari Rp21.000 menjadi Rp22.000')
  assert.equal(gateway.calls.length,0,'ditagih tanpa persetujuan harga baru')
  await b.shot('harga-berubah')
  await b.press('Bayar Rp22.000')
  await atQr(b)
  await b.see('Pastikan totalnya Rp22.000')

  const c=await buyer()
  await pickPulsa(c)
  await query(`UPDATE products SET buyer_product_status=FALSE WHERE buyer_sku_code='tsel20'`)
  await c.press('Bayar Rp2')
  await c.see('Produk prabayar tidak ditemukan atau sedang gangguan')
  assert.equal((await orders()).length,1)
  await c.page.locator('dialog').waitFor({state:'detached'})
  assert.ok(await c.page.getByRole('button',{name:/Pulsa Telkomsel 20\.000/}).isDisabled())
})

test('klik ganda dan koneksi putus tetap satu pesanan dan satu tagihan',async()=>{
  const b=await buyer()
  await pickPulsa(b)
  down.after=/orders\/prepaid/
  await b.press('Bayar Rp21.000')
  await b.see('Koneksi terputus')
  down.after=null
  await b.page.getByRole('button',{name:'Bayar Rp21.000'}).dblclick()
  await atQr(b)
  assert.equal(gateway.bills.size,1)
  assert.equal((await query(`SELECT 1 FROM payments WHERE status='pending'`)).rows.length,1)
})

test('katalog kosong, katalog gagal dimuat, dan produk tidak dikenal',async()=>{
  const b=await buyer(HP)
  down.before=/api\/products/
  await b.go('beranda')
  await b.title('Katalog belum bisa dimuat')
  down.before=null
  await b.press('Coba lagi')
  await b.page.locator('.product').first().waitFor()
  await b.go('beli/pulsa-tidakada')
  await b.title('Produk tidak tersedia')

  const active=(await query('SELECT buyer_sku_code FROM products WHERE shop_active')).rows.map(r=>r.buyer_sku_code)
  await query('UPDATE products SET shop_active=FALSE')
  try{
    const c=await buyer(HP)
    await c.go('beranda')
    await c.title('Belum ada produk')
    await c.shot('hp-kosong')
  }finally{
    await query('UPDATE products SET shop_active=TRUE WHERE buyer_sku_code=ANY($1)',[active])
  }
})

test('login dan registrasi dapat dibuka, deposit belum tersedia',async()=>{
  const b=await buyer()
  await b.go('akun')
  await b.title('Masuk ke akun')
  await b.go('daftar')
  await b.title('Buat akun')
  await b.go('deposit')
  await b.title('Belum tersedia')
  await b.shot('belum-tersedia')
})

test('game, token PLN, dan semua halaman rapi di layar 320 sampai 1366',async()=>{
  const b=await buyer()
  await b.go('beli/game-mobile-legends')
  await b.page.getByLabel('ID Player').fill('1020304')
  await b.page.getByLabel('ID Server').fill('1002')
  await b.press(/86 Diamond/)
  await b.press('Konfirmasi Pesanan')
  await b.press('Bayar Rp21.500')
  await atQr(b)
  const [{ref_id:ref,customer_no}]=await orders()
  assert.equal(customer_no,'1020304|1002')
  await query(`UPDATE transactions SET buyer_sku_code='pln50', status='success', sn='1234-5678-9012-3456-7890/BUDI/R1/900VA/33,3' WHERE ref_id=$1`,[ref])
  for(const width of [320,390,768,1366]){
    await b.page.setViewportSize({width,height:844})
    for(const page of ['beranda','pulsa','beli/pulsa-telkomsel','beli/pln-pln','beli/emoney-dana','cari','transaksi','bantuan','invoice/'+ref]){
      await b.go(page)
      if(page.startsWith('invoice'))await b.see('1234-5678-9012-3456-7890')
      else await b.page.locator('main h2').first().waitFor()
      await b.shot(width+'-'+page.split('/')[0]+(page.startsWith('beli')?'-'+page.split('/')[1]:''))
    }
  }
  assert.equal((await row(ref)).status,'success')
})

test('aplikasi premium: pilih paket, bayar, lalu data akun muncul di invoice',async()=>{
  env.mode='production'
  env.meldapay.apiKey='kunci-asli-uji'
  premiumkita.products=[
    {id_produk:'101',nama_kategori:'Aplikasi Premium',nama_produk:'Netflix 1 Bulan Antilimit',harga:23000,stok:1,deskripsi:'Akun berbagi, 1 profil<br>Garansi selama masa aktif'},
    {id_produk:'102',nama_kategori:'Aplikasi Premium',nama_produk:'Netflix 2 Bulan Antilimit',harga:40000,stok:9},
    {id_produk:'201',nama_kategori:'Aplikasi Premium',nama_produk:'Canva Pro 1 Bulan Undangan Email',harga:5000,stok:3},
  ]
  await premium.syncPremiumProducts()
  const b=await buyer(HP)
  await b.go('premium')
  await b.page.locator('.product[href="#beli/premium-canva"]').waitFor()
  await b.shot('hp-premium')
  await b.page.locator('.product[href="#beli/premium-netflix"]').click()
  const email=b.page.getByLabel('Email penerima')
  await email.fill('bukan-email')
  await b.press(/Netflix 1 Bulan/)
  await b.see('Garansi selama masa aktif')
  await b.press('Konfirmasi Pesanan')
  assert.equal(await email.evaluate(e=>e.validity.valid),false)
  assert.equal(await b.page.locator('dialog').count(),0)
  await email.fill('penerima@contoh.test')
  await b.shot('hp-premium-paket')
  await b.press('Konfirmasi Pesanan')
  await b.shot('hp-premium-konfirmasi')
  await b.press('Bayar Rp24.500')
  await atQr(b)
  const [{ref_id:ref}]=await orders()

  premiumkita.order={status_pesanan:'proses',serial_number:''}
  await pay(ref)
  await recheck(b)
  await b.title('Sedang diproses')
  await query(`UPDATE transactions SET paid_at = NOW() - INTERVAL '20 minutes' WHERE ref_id=$1`,[ref])
  await b.press('Cek status')
  await b.see('mungkin sedang dikerjakan admin penyedia')
  await b.shot('hp-premium-proses')
  await query(`UPDATE transactions SET status='success', sn='Email: akun@contoh.test | Password: Rahasia|123 | Profile: Slot 2'||chr(10)||'Dilarang mengganti nama profil' WHERE ref_id=$1`,[ref])
  await b.title('Berhasil')
  await b.page.getByRole('button',{name:'Rahasia|123'}).waitFor()
  await b.see('Slot 2')
  await b.see('Dilarang mengganti nama profil')
  assert.equal(await b.page.getByRole('button',{name:/Dilarang/}).count(),0)
  await b.shot('hp-premium-berhasil')
  for(const width of [320,768,1366]){
    await b.page.setViewportSize({width,height:844})
    for(const page of ['premium','beli/premium-netflix','invoice/'+ref]){
      await b.go(page)
      await b.page.locator('main h2').first().waitFor()
      await b.shot(width+'-premium-'+page.split('/')[0])
    }
  }

  // Stok terakhir habis saat pembeli lain sedang memesan
  const c=await buyer()
  premiumkita.products[2].stok=0
  await c.go('beli/premium-canva')
  await c.page.getByLabel('Email penerima').fill('penerima@contoh.test')
  await c.press('Konfirmasi Pesanan')
  await c.press('Bayar Rp6.500')
  await c.page.getByText('Stok habis / tidak tersedia').first().waitFor()
  assert.equal(await c.page.locator('.option:enabled').count(),0)
  assert.equal(gateway.bills.size,1)
  await query(`UPDATE products SET buyer_product_status=FALSE WHERE supplier='premiumkita'`)
})

test('dashboard admin: masuk, atur kontak, margin dan produk, lalu toko ikut berubah',async()=>{
  premiumkita.products=[
    {id_produk:'101',nama_kategori:'Aplikasi Premium',nama_produk:'Netflix 1 Bulan Antilimit',harga:23000,stok:5},
    {id_produk:'201',nama_kategori:'Aplikasi Premium',nama_produk:'Canva Pro 1 Bulan Undangan',harga:500,stok:5},
  ]
  const b=await buyer()
  await b.go('beranda')
  assert.equal(await b.page.locator('a[href="#admin"]').count(),0,'pembeli melihat tautan admin')
  const token=env.adminApiToken
  env.adminApiToken='ganti-dengan-admin-token-rahasia'
  await b.go('admin')
  await b.see('Ganti ADMIN_API_TOKEN di .env')
  env.adminApiToken=token
  await b.press('Coba lagi')
  await b.title('Masuk admin')
  await b.page.getByLabel('Token admin').fill('salah')
  await b.press('Masuk')
  await b.see('Token admin salah')
  await b.page.getByLabel('Token admin').fill(token)
  await b.press('Masuk')
  await b.title('Dashboard Admin')

  await b.page.getByLabel('Nomor WhatsApp').fill('123')
  await b.press('Simpan kontak')
  await b.see('Isi nomor WhatsApp yang benar')
  await b.page.getByLabel('Nomor WhatsApp').fill('+62 812-3456-7890')
  await b.press('Simpan kontak')
  await b.see('Tersimpan. Kontak ini tampil')
  await b.press('Perbarui stok')
  await b.see('2 paket tersedia, 0 dilewati')
  await b.page.getByLabel('Margin semua paket').fill('5.000')
  await b.press('Terapkan margin')
  await b.see('Margin Rp5.000 diterapkan ke 2 paket')

  await b.press(/^PremiumKita$/)
  const premiumCategory=b.page.locator('.admin-category summary').filter({hasText:'Aplikasi Premium'})
  await premiumCategory.click()
  const canva=b.page.getByRole('form',{name:'Canva Pro 1 Bulan Undangan'})
  await canva.getByText('Rp5.500').waitFor()
  await premiumCategory.click()
  await canva.getByText('Rp5.500').waitFor({state:'hidden'})
  await premiumCategory.click()
  await canva.getByText('Rp5.500').waitFor()
  await canva.getByRole('textbox').fill('100')
  await canva.getByText('Rugi Rp').waitFor()
  await canva.getByRole('textbox').fill('2500')
  await canva.getByRole('button',{name:'Simpan'}).click()
  await canva.getByRole('button',{name:'Simpan'}).waitFor({state:'detached'})
  const netflix=b.page.getByRole('form',{name:'Netflix 1 Bulan Antilimit'})
  await netflix.getByRole('button',{name:'Tampil'}).click()
  await netflix.getByRole('button',{name:'Disembunyikan'}).waitFor()
  for(const width of [320,390,768,1366]){
    await b.page.setViewportSize({width,height:920})
    await b.shot('admin-'+width)
  }

  await b.page.evaluate(()=>{location.hash='premium'})
  await b.page.locator('.product[href="#beli/premium-canva"]').waitFor()
  assert.equal(await b.page.locator('.product[href="#beli/premium-netflix"]').count(),0,'produk tersembunyi masih tampil')
  await b.go('beli/premium-canva')
  await b.see('Rp3.000')
  const c=await buyer(HP)
  await c.go('bantuan')
  assert.equal(await c.page.getByRole('main').getByRole('link',{name:'WhatsApp 0812-3456-7890'}).getAttribute('href'),'https://wa.me/6281234567890')

  await b.go('admin')
  await b.title('Dashboard Admin')
  await b.press('Keluar')
  await b.title('Masuk admin')
  await query(`DELETE FROM products WHERE supplier='premiumkita'`)
})

test('mode admin-only: dashboard dapat dibuka, tetapi pesanan dan webhook ditolak',async()=>{
  env.adminOnly=true
  const b=await buyer()
  try{
    await b.go('beranda')
    await b.page.getByRole('link',{name:'Masuk dashboard admin'}).click()
    await b.title('Masuk admin')
    await b.page.getByLabel('Token admin').fill(env.adminApiToken)
    await b.press('Masuk')
    await b.title('Dashboard Admin')
    const orders=await b.page.evaluate(async()=>{
      const response=await fetch('/api/orders/prepaid',{method:'POST',headers:{'Content-Type':'application/json'},body:'{}'})
      return {status:response.status,body:await response.json()}
    })
    assert.equal(orders.status,503)
    assert.equal(orders.body.error,'Pemesanan dinonaktifkan dalam mode admin-only')
    const webhook=await b.page.evaluate(async()=>{
      const response=await fetch('/api/webhooks/meldapay',{method:'POST',headers:{'Content-Type':'application/json'},body:'{}'})
      return response.status
    })
    assert.equal(webhook,503)
  }finally{env.adminOnly=false}
})

test('dashboard admin: pesanan gagal ditangani, lalu invoice pembeli dan riwayat ikut berubah',async()=>{
  mockSupplierOrders()
  const b=await buyer(HP)
  await pickPulsa(b)
  await b.press('Bayar Rp21.000')
  await atQr(b)
  const [{ref_id:ref}]=await orders()
  supplier.reply={status:'Gagal',rc:'54',message:'Nomor Tujuan Salah'}
  await pay(ref)
  await recheck(b)
  await b.title('Pesanan gagal')

  const a=await buyer()
  await a.go('admin')
  await a.page.getByLabel('Token admin').fill(env.adminApiToken)
  await a.press('Masuk')
  await a.title('Pesanan bermasalah (1)')
  const issue=a.page.getByRole('article',{name:ref+' Kembalikan dana'})
  await issue.getByText('Nomor Tujuan Salah').waitFor()
  assert.equal(await issue.getByText('Dibayar dengan uang uji').count(),0)
  await issue.getByText((await bills(ref))[0].invoice_id).waitFor()
  await issue.getByText('Pembeli belum mengisi rekening').waitFor()

  // Pembeli mengisi rekening di HP, admin meminta isi ulang, lalu pembeli memperbaikinya
  const fill=async account=>{
    await b.page.getByLabel('Bank atau dompet digital').fill('BCA')
    await b.page.getByLabel('Nomor rekening atau nomor HP').fill(account)
    await b.page.getByLabel('Nama pemilik').fill('Budi Santoso')
  }
  await fill('123')
  await b.press('Kirim rekening')
  assert.equal(await b.page.getByLabel('Nomor rekening atau nomor HP').evaluate(e=>e.validity.valid),false)
  await fill('1234-567-890')
  await b.page.getByLabel('Pengembalian dana').scrollIntoViewIfNeeded()
  await b.shot('hp-refund-isi')
  await b.press('Kirim rekening')
  await b.see('BCA ••••7890')
  await a.press('Muat ulang pesanan bermasalah')
  await issue.getByText('a.n. Budi Santoso').waitFor()
  await issue.getByText('Paling lambat').waitFor()
  await issue.getByRole('button',{name:'minta isi ulang'}).click()
  await a.see(ref+': pembeli diminta mengisi rekening lagi.')
  await b.page.reload()
  await fill('5555 666 777')
  await b.press('Kirim rekening')
  await b.see('BCA ••••6777')
  await b.shot('hp-refund-terkirim')
  await a.press('Muat ulang pesanan bermasalah')
  await issue.getByText('5555666777').waitFor()
  for(const width of [320,390,768,1366]){
    await a.page.setViewportSize({width,height:920})
    await a.page.evaluate(()=>scrollTo(0,0))
    await a.shot('masalah-'+width)
  }
  await issue.getByRole('button',{name:'Dana sudah dikembalikan'}).click()
  await issue.getByLabel('Bukti pengembalian').fill('BCA 24 Des ref 123')
  await a.shot('masalah-isi')

  // Kabar baru dari pemasok masuk saat formulir masih terbuka
  await query(`UPDATE transactions SET review_at = NOW() + INTERVAL '1 second' WHERE ref_id = $1`,[ref])
  await issue.getByRole('button',{name:'Simpan'}).click()
  await issue.getByText('Ada kabar baru untuk pesanan ini').waitFor()
  assert.equal((await row(ref)).status,'failed')
  await a.press('Muat ulang pesanan bermasalah')
  await issue.getByRole('button',{name:'Dana sudah dikembalikan'}).click()
  await issue.getByLabel('Bukti pengembalian').fill('BCA 24 Des ref 123')
  await issue.getByRole('button',{name:'Simpan'}).click()
  await a.see('Tidak ada pesanan yang perlu ditangani')
  await a.see(ref+': dana dikembalikan. Tercatat.')
  await a.press('Riwayat')
  await a.see('BCA 24 Des ref 123')
  await a.shot('masalah-riwayat')

  await a.see('BCA ••••6777')
  await b.page.reload()
  await b.title('Dana dikembalikan')
  await b.see('Rp21.000 sudah dikembalikan')
  await b.see('BCA 24 Des ref 123')
  await b.shot('hp-refund-selesai')
  assert.equal((await query('SELECT 1 FROM refund_targets')).rows.length,0)
})

test('dashboard admin: mencari pesanan, menyetujui pengembalian sebagian, dan peringatan pembayaran',async()=>{
  const b=await buyer(HP)
  await pickPulsa(b)
  await b.press('Bayar Rp21.000')
  await atQr(b)
  const [{ref_id:ref}]=await orders()
  await pay(ref)
  await recheck(b)
  await b.title('Berhasil')

  env.meldapay.apiKey=''
  const a=await buyer()
  await a.go('admin')
  await a.page.getByLabel('Token admin').fill(env.adminApiToken)
  await a.press('Masuk')
  await a.see('Pembayaran belum aktif. Isi MELDAPAY_API_KEY')
  const found=a.page.getByRole('article',{name:'Pesanan '+ref})
  await a.page.getByLabel('Cari pesanan').last().fill('tidak ada')
  await a.see('Tidak ada pesanan yang cocok')
  await a.page.getByLabel('Cari pesanan').last().fill(ref.toLowerCase())
  await found.getByRole('button',{name:'Setujui pengembalian dana'}).click()
  await found.getByLabel('Jumlah (Rp)').fill('99.000')
  await found.getByLabel('Alasan').fill('Nomor tidak menerima pulsa')
  await found.getByRole('button',{name:'Setujui'}).click()
  await found.getByText('Belum bisa disetujui').waitFor()
  await found.getByLabel('Jumlah (Rp)').fill('10.000')
  for(const width of [320,1366]){
    await a.page.setViewportSize({width,height:920})
    await found.scrollIntoViewIfNeeded()
    await a.shot('pesanan-'+width)
  }
  await found.getByRole('button',{name:'Setujui'}).click()
  await a.title('Pesanan bermasalah (1)')
  await found.getByText('Ada di daftar Pesanan bermasalah').waitFor()
  await a.page.getByRole('article',{name:ref+' Kembalikan dana'}).getByText('Nomor tidak menerima pulsa').waitFor()

  await b.page.reload()
  await b.title('Berhasil')
  await b.see('untuk menerima Rp10.000')
  await b.see('MODE-UJI')
  assert.equal(supplier.sent.length,0)
})

test('e-book: tampil setelah diizinkan admin, lalu isi pesanan muncul di invoice',async()=>{
  env.mode='production'
  env.meldapay.apiKey='kunci-asli-uji'
  premiumkita.products=[
    {id_produk:'900',nama_kategori:'E-Book',nama_produk:'Paket e-book uji',harga:4000,stok:9,deskripsi:'1 paket isi 10 e-book'},
    {id_produk:'901',nama_kategori:'E-Book',nama_produk:'E-book uji kedua',harga:5000,stok:9},
  ]
  await premium.syncPremiumProducts()
  const b=await buyer(HP)
  await b.go('beranda')
  await b.page.locator('.product').first().waitFor()
  assert.equal(await b.page.locator('a[href*="ebook"]').count(),0,'e-book tampil sebelum diizinkan')
  await query(`UPDATE products SET shop_active=TRUE WHERE category='E-Book'`)
  await b.page.reload()
  await b.go('ebook')
  await b.page.locator('.product[href="#beli/ebook-e-book"]').click()
  await b.page.getByLabel('Email penerima').fill('penerima@contoh.test')
  await b.press(/Paket e-book uji/)
  await b.see('1 paket isi 10 e-book')
  await b.title('Pilih E-Book')
  assert.equal(await b.page.getByText('Paket 1 bulan bisa aktif').count(),0)
  await b.shot('hp-ebook')
  await b.press('Konfirmasi Pesanan')
  await b.press('Bayar Rp5.500')
  await atQr(b)
  const [{ref_id:ref}]=await orders()
  premiumkita.order={serial_number:'Link: https://contoh.test/unduh/buku'}
  await pay(ref)
  await recheck(b)
  await b.title('Berhasil')
  await b.see('Isi pesanan')
  await b.page.getByRole('button',{name:'https://contoh.test/unduh/buku'}).waitFor()
  assert.equal(await b.page.getByText('klaim garansi').count(),0)
  await b.shot('hp-ebook-berhasil')
  await query(`UPDATE products SET buyer_product_status=FALSE WHERE supplier='premiumkita'`)
})

test('aplikasi premium dalam mode uji: bisa dibayar sampai selesai, isinya contoh, tanpa order ke PremiumKita',async()=>{
  premiumkita.products=[{id_produk:'101',nama_kategori:'Aplikasi Premium',nama_produk:'Canva Pro 1 Bulan',harga:5000,stok:3}]
  await premium.syncPremiumProducts()
  const b=await buyer()
  await b.go('beli/premium-canva')
  await b.page.getByLabel('Email penerima').fill('penerima@contoh.test')
  await b.press(/Canva Pro 1 Bulan/)
  await b.press('Konfirmasi Pesanan')
  await b.see('gunakan pembayaran uji, bukan uang nyata')
  const consent=b.page.getByRole('link',{name:'Syarat Layanan'}).first()
  assert.equal(await consent.getAttribute('target'),'_blank','tautan kebijakan menutup formulir')
  await b.press('Bayar Rp6.500')
  await atQr(b)
  const [{ref_id:ref}]=await orders()
  await pay(ref)
  await recheck(b)
  await b.title('Berhasil')
  await b.page.getByRole('button',{name:'MODE-UJI'}).waitFor()
  await b.see('Tidak ada produk sungguhan yang dibeli atau dikirim')
  await b.shot('premium-mode-uji')
  assert.equal(premiumkita.calls.filter(c=>c.koneksi==='order').length,0)
})

test('pesanan dan kebijakan: tiga halaman terbuka dari footer dan rapi di layar 320 sampai 1366',async()=>{
  await query(`INSERT INTO settings (key, value) VALUES ('whatsapp', '6281234567890')`)
  const b=await buyer()
  for(const width of [320,390,1366]){
    await b.page.setViewportSize({width,height:844})
    await b.go('beranda')
    for(const [id,name] of [['syarat','Syarat Layanan'],['privasi','Kebijakan Privasi'],['pengembalian','Pengembalian Dana']]){
      await b.page.locator('footer').getByRole('link',{name}).click()
      await b.title(name)
      await b.page.locator('.policy a[href^="https://wa.me/6281234567890"]').waitFor()
      await b.shot(width+'-'+id)
    }
  }
})

test('footer toko: kontak admin tampil setelah disimpan dan hilang setelah dikosongkan',async()=>{
  const b=await buyer(HP)
  await b.go('admin')
  await b.page.getByLabel('Token admin').fill(env.adminApiToken)
  await b.press('Masuk')
  await b.title('Footer toko')
  const editor=b.page.locator('.footer-editor')
  const footer=b.page.locator('footer')
  await editor.getByLabel('Email bantuan').fill('cs@example.com')
  await editor.getByLabel('Discord').fill('https://discord.gg/toko')
  await b.press('Simpan footer')
  await footer.locator('a[href="mailto:cs@example.com"]').waitFor()
  await footer.locator('a[href="https://discord.gg/toko"]').waitFor()
  await b.page.reload()
  await b.title('Footer toko')
  assert.equal(await editor.getByLabel('Email bantuan').inputValue(),'cs@example.com')
  await editor.getByLabel('Discord').fill('')
  await editor.getByLabel('Email bantuan').fill('')
  await b.press('Simpan footer')
  await b.see('Footer toko diperbarui.')
  await footer.locator('.profile-links').waitFor({state:'detached'})
  assert.equal(await footer.locator('[href^="mailto:"]').count(),0)
  assert.equal(await b.page.evaluate(()=>document.documentElement.scrollWidth-window.innerWidth),0)
})

test('tim password: aktivasi owner, daftar pengguna, undangan staf dan log di ponsel',async()=>{
  const {hashAccountPassword}=await import('../../src/services/accountService.js')
  await query("UPDATE users SET password_hash=$1 WHERE email='demo@ppob.local'",[await hashAccountPassword('TestStaf123!')])
  const b=await buyer(HP)
  const page=b.page
  await b.go('admin')
  await b.title('Aktifkan Owner')
  await page.getByLabel('Token aktivasi Owner').fill(env.adminApiToken)
  await page.getByLabel('Email tim').fill('qa-owner@example.test')
  await page.getByLabel('Kata sandi',{exact:true}).fill('TestOwner123!')
  await b.press('Aktifkan Owner')
  await b.press('Pengguna & akses')
  await b.title('Manajemen Pengguna & Hak Akses')
  await b.see('Demo Member')
  const header=await page.locator('.team-head').boundingBox()
  const metrics=await page.locator('.team-stats').boundingBox()
  assert.ok(header.y+header.height<=metrics.y)
  await b.shot('team-mobile')
  await page.setViewportSize(DESKTOP)
  await b.shot('team-desktop')
  await b.press('Kelola')
  await page.getByLabel('Peran akun').selectOption('mod')
  page.once('dialog',d=>d.accept())
  await b.press('Simpan peran')
  await b.see('Sampaikan kode sekali pakai')
  const invitation=await page.locator('.team-action code').textContent()
  const cs=await buyer(HP)
  await cs.go('admin')
  await cs.press('Aktivasi staf')
  await cs.page.getByLabel('Email tim').fill('demo@ppob.local')
  await cs.page.getByLabel('Kata sandi',{exact:true}).fill('TestStaf123!')
  await cs.page.getByLabel('Kode undangan Owner').fill(invitation)
  await cs.page.getByRole('button',{name:'Aktivasi staf',exact:true}).last().click()
  await cs.see('Cari invoice lengkap dengan tujuan disamarkan')
  assert.equal(await cs.page.getByText('Pengguna & akses').count(),0)
  await cs.shot('team-cs')
  await b.press('Aktivitas')
  await b.see('Aktivasi Owner')
  await b.press('Keluar')
  await b.title('Akses tim')
})

test('243 kartu Early Access punya aset, kategori tujuan dan tautan lama',async()=>{
  const groups=JSON.parse(readFileSync(path('catalog-brands.json'),'utf8'))
  const items=Object.entries(groups).flatMap(([category,names])=>names.split(' ').map(name=>[category,name]))
  assert.equal(items.length,243)
  const {catalogGroup}=await import('../../src/utils/catalog.js')
  const expected=new Set()
  for(const [i,[category,slug]] of items.entries()){
    const brand=slug.replaceAll('-',' ')
    expected.add(catalogGroup({category,brand})+'-'+slug)
    await query(`INSERT INTO products(buyer_sku_code,product_name,brand,category,product_type,supplier,base_price,markup_price)
      VALUES($1,$2,$2,$3,'prepaid','vipayment',10000,1000)`,['logo'+i,brand,category])
  }
  const b=await buyer(DESKTOP)
  await b.go('beranda')
  await b.page.locator('a[href="#beli/premium-gemini"]').waitFor()
  await b.page.locator('a[href="#beli/international-vietnam-topup"]').waitFor()
  const cards=await b.page.locator('main .product').evaluateAll(async links=>Promise.all(links.map(async link=>{
    const image=link.querySelector('img')
    if(image){image.loading='eager';try{await image.decode()}catch{return [link.hash.slice(6),0]}}
    return [link.hash.slice(6),image?.naturalWidth??0]
  })))
  const found=new Map(cards)
  const missing=[...expected].filter(slug=>!found.get(slug))
  assert.deepEqual(missing,[])
  console.log('Katalog',items.length,'asal,',expected.size,'setelah penggabungan, tanpa gambar',missing.length)
  for(const key of ['premium-perplexity-ai','premium-telegram-premium','voucher-apple-gift-card','tv-orange-tv','emoney-bri-brizzi','pulsa-telkomsel','social-likee','game-arena-of-valor','game-point-blank-id'])assert.ok(found.get(key),key)
  assert.equal(catalogGroup({category:'Aplikasi Premium',brand:'Mobile Legends B'}),'game')
  await b.page.locator('main .product[href="#beli/premium-gemini"]').scrollIntoViewIfNeeded()
  await b.shot('logos-apps')
  await b.go('beli/game-gemini')
  await b.page.locator('h2').filter({hasText:'Google Gemini'}).first().waitFor()
  await b.page.getByLabel('Email penerima').waitFor()
  assert.equal(await b.page.getByLabel('ID Player').count(),0)
})
