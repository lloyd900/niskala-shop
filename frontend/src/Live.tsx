// Toko sungguhan untuk pembeli tamu, dan dashboard admin di #admin.
// Akun reseller, saldo dan OTP belum punya backend, jadi tidak ditampilkan.
import { useEffect, useState } from 'react'
import { Headset, Home as HomeIcon, Info, PackageOpen, ReceiptText, RefreshCw } from 'lucide-react'
import { getContact, getShopStatus, type Contact, type FooterData } from './api'
import { earlyAccess, type EarlyAccessUser } from './api'
import type { Shop } from './catalog'
import { FAQ, Home, ProductSearch } from './Home'
import { EarlyAccess } from './EarlyAccess'
import { LiveAdmin } from './LiveAdmin'
import { LiveCheckout } from './LiveCheckout'
import { LiveHistory, LiveInvoice } from './LiveInvoice'
import { LivePolicy, policies } from './LivePolicies'
import { loadShop } from './products'
import { Shell, useRoute, type NavLink } from './Shell'
import { ChatButton } from './TawkChat'
import { Support } from './support'

const links:NavLink[]=[['beranda','Beranda',HomeIcon],['transaksi','Transaksi',ReceiptText],['bantuan','Bantuan',Headset]]

export function Live(){
  const {route,page,id}=useRoute()
  const [shop,setShop]=useState<Shop|null>(null)
  const [error,setError]=useState('')
  const [loadingShop,setLoadingShop]=useState(false)
  const [testing,setTesting]=useState(false)
  const [adminOnly,setAdminOnly]=useState(false)
  const [accessState,setAccessState]=useState<'loading'|'ready'|'error'>('loading')
  const [earlyAccessEnabled,setEarlyAccessEnabled]=useState(false)
  const [tester,setTester]=useState<EarlyAccessUser|null>(null)
  const [accessError,setAccessError]=useState('')
  const [support,setSupport]=useState<Contact|null>(null)
  const [chatUrl,setChatUrl]=useState<string|null>(null)
  const [footer,setFooter]=useState<FooterData>({})
  const loadContact=()=>getContact().then(result=>{
    setSupport(result.support)
    setFooter(result.footer??{})
    setChatUrl(result.chat_url??null)
  }).catch(()=>{})
  function load(){
    setShop(null)
    setError('')
    setLoadingShop(true)
    loadShop(setShop).then(setShop).catch(e=>setError(e.message)).finally(()=>setLoadingShop(false))
  }
  useEffect(()=>{
    let active=true
    getShopStatus().then(async status=>{
      setTesting(status.testing)
      setAdminOnly(status.adminOnly)
      setEarlyAccessEnabled(status.earlyAccess)
      if(status.earlyAccess){
        try{
          const account=await earlyAccess.me()
          if(active)setTester(account)
        }catch(error){
          if((error as {status?:number}).status!==401)throw error
          if(active)setTester(null)
        }
      }
      if(active)setAccessState('ready')
    }).catch(error=>{
      console.error('Status akses toko gagal dimuat.',error)
      if(active){setAccessError('Status akses tidak dapat dimuat. Coba muat ulang halaman.');setAccessState('error')}
    })
    return ()=>{active=false}
  },[])
  useEffect(()=>{
    if(accessState!=='ready'||(earlyAccessEnabled&&!tester))return
    load()
    loadContact()
  },[accessState,earlyAccessEnabled,tester])

  function content(){
    if(page==='admin')return <LiveAdmin changed={()=>{if(!earlyAccessEnabled||tester){loadContact();load()}}}/>
    if(accessState==='loading')return <div className="narrow box" role="status">Memeriksa akses Early Access…</div>
    if(accessState==='error')return <div className="narrow box"><h2>Akses belum bisa dimuat</h2><p>{accessError}</p></div>
    if(earlyAccessEnabled&&!tester){
      if(page==='early-access')return <EarlyAccess invite={id} onLogin={account=>{setTester(account);location.hash='beranda'}}/>
      return <div className="narrow box early-access">
        <p className="tag">Early Access</p><h2>Akses terbatas</h2>
        <p>Niskala Shop sedang dalam uji coba terbatas. Masuk dengan akun tester atau gunakan tautan undangan dari admin.</p>
        <a className="btn mt-5" href="#early-access">Masuk ke Early Access</a>
      </div>
    }
    if(adminOnly)return <div className="narrow box">
      <h2>Mode admin-only</h2>
      <p>Belanja dinonaktifkan. Gunakan dashboard admin untuk pengujian pengaturan toko.</p>
      <a className="btn mt-5" href="#admin">Masuk dashboard admin</a>
    </div>
    if(page==='invoice'&&id)return <LiveInvoice id={id}/>
    if(page==='invoice'||page==='transaksi')return <LiveHistory/>
    if(page==='bantuan')return <div className="narrow"><div className="box"><Headset size={32} className="lime mb-3"/><h2>Pusat Bantuan</h2>
      <p>Jika dana sudah terpotong, periksa invoice sebelum memesan lagi. Jangan bagikan PIN, kode OTP, atau token PLN.</p>
      <ChatButton/>
      {support&&<p>Hubungi <a className="lime" href={support.href}>{support.label}</a> dan sebutkan nomor invoice.</p>}
      <a className="btn mt-5" href="#transaksi">Cek transaksi</a></div><FAQ/></div>
    if(Object.hasOwn(policies,page))return <LivePolicy id={page}/>
    if(page==='early-access')return <EarlyAccess onLogin={account=>{setTester(account);location.hash='beranda'}}/>
    if(['akun','daftar','deposit'].includes(page))return <div className="narrow box"><h2>Belum tersedia</h2>
      <p>Akun reseller dan saldo belum dibuka. Kamu tetap bisa membeli sebagai tamu dan membayar dengan QRIS.</p>
      <a className="btn mt-5" href="#beranda">Lihat produk</a></div>
    // Halaman di bawah ini membutuhkan katalog
    if(error&&!shop)return <div className="narrow box empty"><Info size={36}/><h2>Katalog belum bisa dimuat</h2><p>{error}</p>
      <button className="btn" onClick={load}><RefreshCw size={17}/>Coba lagi</button></div>
    if(!shop)return <div className="narrow box" role="status">Memuat produk…</div>
    if(!shop.products.length)return <div className="narrow box empty"><PackageOpen size={36}/><h2>Belum ada produk</h2>
      <p>Belum ada produk yang bisa dibeli saat ini. Coba lagi nanti.</p>
      <button className="btn" onClick={load}><RefreshCw size={17}/>Muat ulang</button></div>
    if(page==='cari')return <><h2>Cari produk</h2><ProductSearch shop={shop}/></>
    if(page==='beli'){
      const product=shop.products.find(p=>p.id===id)
      return product?<LiveCheckout product={product} groups={shop.groups} testing={testing}/>:
        <div className="narrow box empty"><Info size={36}/><h2>Produk tidak tersedia</h2><p>Produk ini sedang gangguan atau sudah tidak dijual.</p><a className="btn" href="#beranda">Lihat produk lain</a></div>
    }
    return <Home member={false} filter={page} shop={shop}/>
  }
  const home=page==='beranda'||page==='beli'||!!shop?.groups.some(g=>g.id===page)
  const logout=async()=>{
    await earlyAccess.logout()
    setTester(null)
    location.hash='early-access'
  }
  return <Support.Provider value={support}><Shell route={route} links={links} active={page==='invoice'?'transaksi':home?'beranda':page} back={!home} tag={earlyAccessEnabled?'Early Access':testing?'Mode uji':undefined}
    account={earlyAccessEnabled?(tester?<button className="soft" onClick={()=>logout().catch(error=>console.error('Keluar Early Access gagal.',error))}>Keluar</button>:<a className="btn" href="#early-access">Masuk</a>):undefined}
    note={testing?'Mode uji · Pembayaran dan pengiriman hanya tes, tanpa uang nyata.':'Pembayaran QRIS diproses oleh MeldaPay.'} footer={footer} groups={shop?.groups} chatUrl={testing||adminOnly?null:chatUrl}>
    {shop&&loadingShop&&<p className="narrow box" role="status">Produk awal sudah tampil; sedang memuat katalog lainnya…</p>}
    {shop&&error&&<div className="narrow box" role="alert"><h2>Katalog belum selesai dimuat</h2><p>{error}</p><button className="btn" onClick={load}><RefreshCw size={17}/>Coba lagi</button></div>}
    {content()}
  </Shell></Support.Provider>
}
