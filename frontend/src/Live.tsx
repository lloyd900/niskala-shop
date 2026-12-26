// Toko dan dashboard admin. Akun pembeli memiliki profil serta riwayat; saldo hanya-baca.
import { useEffect, useState } from 'react'
import { Headset, Home as HomeIcon, Info, PackageOpen, ReceiptText, RefreshCw } from 'lucide-react'
import { account, getContact, getShopStatus, type Contact, type EarlyAccessUser, type FooterData } from './api'
import type { Shop } from './catalog'
import { FAQ, Home, ProductSearch } from './Home'
import { Account } from './Account'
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
  const [member,setMember]=useState<EarlyAccessUser|null>(null)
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
          const signedIn=await account.me()
          if(active)setMember(signedIn)
        }catch(error){
          if((error as {status?:number}).status!==401)throw error
          if(active)setMember(null)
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
    if(accessState!=='ready'||(earlyAccessEnabled&&!member?.early_access))return
    load()
    loadContact()
  },[accessState,earlyAccessEnabled,member?.early_access,member?.role])

  function content(){
    if(page==='admin')return <LiveAdmin changed={()=>{if(!earlyAccessEnabled||member?.early_access){loadContact();load()}}}/>
    if(accessState==='loading')return <div className="narrow box" role="status">Memeriksa akses Early Access…</div>
    if(accessState==='error')return <div className="narrow box"><h2>Akses belum bisa dimuat</h2><p>{accessError}</p></div>
    if(page==='akun'||page==='daftar')return <Account register={page==='daftar'} onLogin={setMember}/>
    if(page==='deposit')return <div className="narrow box"><h2>Belum tersedia</h2><p>Deposit mandiri belum dibuka. Kamu bisa melihat saldo dan riwayat di akun.</p><a className="btn mt-4" href="#akun">Buka akun</a></div>
    if(earlyAccessEnabled&&!member?.early_access){
      if(page==='early-access')return <EarlyAccess invite={id} onLogin={member=>{setMember(member);location.hash='beranda'}}/>
      return <div className="narrow box early-access">
        <p className="tag">Early Access</p><h2>Akses terbatas</h2>
        <p>Niskala Shop sedang dalam uji coba terbatas. Masuk dengan akun tester atau gunakan tautan undangan dari admin.</p>
        <a className="btn mt-5" href="#early-access">Masuk ke Early Access</a>
        <p className="mt-4">Pengaturan akun umum tersedia di <a className="lime" href="#akun">Akun</a>.</p>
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
    if(page==='early-access')return <EarlyAccess onLogin={member=>{setMember(member);location.hash='beranda'}}/>
    // Halaman di bawah ini membutuhkan katalog
    if(error&&!shop)return <div className="narrow box empty"><Info size={36}/><h2>Katalog belum bisa dimuat</h2><p>{error}</p>
      <button className="btn" onClick={load}><RefreshCw size={17}/>Coba lagi</button></div>
    if(!shop)return <div className="narrow box" role="status">Memuat produk…</div>
    if(!shop.products.length)return <div className="narrow box empty"><PackageOpen size={36}/><h2>Belum ada produk</h2>
      <p>Belum ada produk yang bisa dibeli saat ini. Coba lagi nanti.</p>
      <button className="btn" onClick={load}><RefreshCw size={17}/>Muat ulang</button></div>
    if(page==='cari')return <><h2>Cari produk</h2><ProductSearch shop={shop}/></>
    if(page==='beli'){
      // Tautan lama tetap berlaku hanya jika mereknya tidak ambigu.
      const oldSlug=id.slice(id.indexOf('-')+1).replace(/^google-gemini$/,'gemini')
      const matches=shop.products.filter(p=>p.id.slice(p.id.indexOf('-')+1)===oldSlug)
      const product=shop.products.find(p=>p.id===id)??(matches.length===1?matches[0]:undefined)
      return product?<LiveCheckout product={product} groups={shop.groups} testing={testing}/>:
        <div className="narrow box empty"><Info size={36}/><h2>Produk tidak tersedia</h2><p>Produk ini sedang gangguan atau sudah tidak dijual.</p><a className="btn" href="#beranda">Lihat produk lain</a></div>
    }
    return <Home member={false} filter={page} shop={shop}/>
  }
  const home=page==='beranda'||page==='beli'||!!shop?.groups.some(g=>g.id===page)
  const logout=async()=>{
    await account.logout()
    setMember(null)
    location.hash='early-access'
  }
  return <Support.Provider value={support}><Shell route={route} links={links} active={page==='invoice'?'transaksi':home?'beranda':page} back={!home} tag={earlyAccessEnabled?'Early Access':testing?'Mode uji':undefined}
    account={<>{member?.early_access&&!member.admin_session&&<button className="soft" onClick={()=>logout().catch(error=>console.error('Keluar akun gagal.',error))}>Keluar</button>}
      <a className="btn" href={member?'#akun':earlyAccessEnabled?'#early-access':'#akun'}>{member?'Akun':earlyAccessEnabled?'Masuk':'Masuk ke akun'}</a></>}
    note={testing?'Mode uji · Pembayaran dan pengiriman hanya tes, tanpa uang nyata.':'Pembayaran QRIS diproses oleh MeldaPay.'} footer={footer} groups={shop?.groups} chatUrl={testing||adminOnly?null:chatUrl}>
    {shop&&loadingShop&&<p className="narrow box" role="status">Produk awal sudah tampil; sedang memuat katalog lainnya…</p>}
    {shop&&error&&<div className="narrow box" role="alert"><h2>Katalog belum selesai dimuat</h2><p>{error}</p><button className="btn" onClick={load}><RefreshCw size={17}/>Coba lagi</button></div>}
    {content()}
  </Shell></Support.Provider>
}
