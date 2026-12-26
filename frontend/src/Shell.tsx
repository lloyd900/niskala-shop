import { useEffect, useState, type ReactNode } from 'react'
import { ArrowLeft, Menu, Moon, ReceiptText, Search, Sun, X, type LucideIcon } from 'lucide-react'
import { brand, type Group } from './catalog'
import { Mail, MessageCircle, SearchCheck, Headset, QrCode, PackageCheck } from 'lucide-react'
import { socials, type FooterData, type Social } from './api'
import { useSupport } from './support'
import { LogoMotion } from './LogoMotion'
import { TawkChat } from './TawkChat'
import { PolicyLinks } from './LivePolicies'
import logo from './art/niskala-simpul-112.webp?inline'

const favicon=document.createElement('link')
favicon.rel='icon'
favicon.type='image/webp'
favicon.href=logo
document.head.append(favicon)

function Logo(){
  return <a className="logo" href="#beranda"><img src={logo} alt="" width="36" height="36"/><span>Niskala <em>Shop</em></span></a>
}

/** Rute dari hash alamat: halaman, lalu id produk atau invoice. */
export function useRoute(){
  const [route,setRoute]=useState(location.hash.slice(1))
  useEffect(()=>{
    document.title=brand+' · Top Up & Produk Digital'
    const listen=()=>{setRoute(location.hash.slice(1));window.scrollTo(0,0)}
    window.addEventListener('hashchange',listen)
    return ()=>window.removeEventListener('hashchange',listen)
  },[])
  const [page,id]=route.split('/')
  return {route,page:page||'beranda',id}
}

export type NavLink=[href:string,label:string,icon:LucideIcon]
export function Shell({route,links,active,back,tag,account,note,extra,children,footer={},groups=[],chatUrl}:{
  route:string, links:NavLink[], active:string, back:boolean, tag?:string,
  account?:ReactNode, note:ReactNode, extra?:ReactNode, children:ReactNode, footer?:FooterData, groups?:Group[], chatUrl?:string|null
}){
  const [light,setLight]=useState(false)
  const [menu,setMenu]=useState(false)
  useEffect(()=>setMenu(false),[route])
  useEffect(()=>{
    const close=(e:KeyboardEvent)=>{if(e.key==='Escape')setMenu(false)}
    window.addEventListener('keydown',close)
    return ()=>window.removeEventListener('keydown',close)
  },[])
  return <div className={'app'+(light?' light':'')}>
    <header>
      <button className="menu-trigger square" aria-label="Menu" aria-expanded={menu} onClick={()=>setMenu(!menu)}>{menu?<X/>:<Menu/>}</button>
      <Logo/>{tag&&<span className={account?'tag desktop':'tag'}>{tag}</span>}
      <div className="actions">
        <a href="#cari" className="square" aria-label="Cari produk"><Search size={21}/></a>
        <a href="#transaksi" className="soft desktop"><ReceiptText size={18}/>Cek Transaksi</a>
        {account}
      </div>
    </header>
    {menu&&<button aria-label="Tutup menu" className="shade" onClick={()=>setMenu(false)}/>}
    <nav className={'rail'+(menu?' expanded':'')}>
      {links.map(([href,label,Icon])=><a title={label} key={href} aria-label={label} href={'#'+href} aria-current={active===href?'page':undefined} onClick={()=>{setMenu(false);window.scrollTo(0,0)}}><Icon size={21}/><span>{label}</span></a>)}
      <button className="theme" title="Ganti tema" aria-label="Ganti tema" onClick={()=>setLight(!light)}>{light?<Moon/>:<Sun/>}<span>{light?'Tema gelap':'Tema terang'}</span></button>
    </nav>
    <TawkChat url={chatUrl} page={route.split('/')[0]}>
    <div className="workspace">
      <main key={route}>
        {back&&<a className="back" href="#beranda"><ArrowLeft size={16}/> Beranda</a>}
        {route==='tentang'?<AboutStore/>:children}
      </main>
      <StoreFooter info={footer} groups={groups} note={note} extra={extra}/>
    </div>
    </TawkChat>
  </div>
}

const icons:Record<Social,ReactNode>={
  discord:<path d="M5 5q2-1.2 4.5-1.5l.6 1.4a14 14 0 0 1 3.8 0l.6-1.4Q17 3.8 19 5q3.5 5 3.5 12-2.4 2-5.5 3l-1.2-1.9 1.8-.9-.5-.5q-5.1 2.4-10.2 0l-.5.5 1.8.9L7 20q-3.1-1-5.5-3Q1.5 10 5 5m3.6 10c2.6 0 2.6-5 0-5s-2.6 5 0 5m6.8 0c2.6 0 2.6-5 0-5s-2.6 5 0 5" fillRule="evenodd"/>,
  facebook:<path d="M14 23v-9h3l.6-3.6H14V8c0-1.2.5-1.9 2-1.9h2V2.8q-1.7-.3-3.3-.3c-3.2 0-5 2-5 5.3v2.6H6.5V14h3.2v9Z"/>,
  x:<path fillRule="evenodd" d="M2 3h6.2l5 6.7L19 3h2l-6.9 8L22 21h-6.2l-5.4-7.1L4.3 21H2.1l7.3-8.4L2 3Zm3.2 1.5 11.3 15h2.3l-11.3-15Z"/>,
  tiktok:<path d="M14 2h3c.4 3 2.1 4.8 5 5v3.6a9 9 0 0 1-5-1.7v7a6.6 6.6 0 1 1-7.5-6.5V13a3 3 0 1 0 3.9 2.9V2Z"/>,
  instagram:<g fill="none" stroke="currentColor"><rect x="3" y="3" width="18" height="18" rx="5"/><circle cx="12" cy="12" r="4"/><circle cx="17.5" cy="6.5" r=".4"/></g>
}
function StoreFooter({info,groups,note,extra}:{info:FooterData,groups:Group[],note:ReactNode,extra?:ReactNode}){
  const support=useSupport()
  const profiles=(Object.keys(socials) as Social[]).filter(key=>info[key])
  return <footer>
    <div className="footer-inner">
      <div className="footer-columns">
        <section>
          <h3>{brand}</h3>
          <a href="#tentang">Tentang Kami</a>
          {profiles.length>0?<div className="footer-follow">
            <h3>Ikuti kami</h3>
            <div className="profile-links">{profiles.map(key=>
              <a key={key} href={info[key]} className={'profile-'+key} target="_blank" rel="noopener noreferrer" aria-label={socials[key]}>
                <svg width="26" height="26" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">{icons[key]}</svg>
              </a>)}
            </div>
          </div>:<p>Top up game, voucher, pulsa, dan produk digital dalam satu toko.</p>}
        </section>
        <section>
          <h3>Navigasi</h3>
          <a href="#cari">Cari Produk</a>
          {groups.filter(g=>['game','voucher','pulsa','premium','emoney'].includes(g.id)).map(g=>
            <a key={g.id} href={'#'+g.id}>{g.name}</a>)}
        </section>
        <section><h3>Kebijakan</h3><PolicyLinks/></section>
        <section>
          <h3>Bantuan</h3>
          {support&&<a href={support.href} target="_blank" rel="noopener noreferrer"><MessageCircle/>{support.label}</a>}
          {info.email&&<a href={'mailto:'+info.email}><Mail/>{info.email}</a>}
          <a href="#bantuan"><Headset/>Pusat Bantuan</a>
          <a href="#transaksi"><SearchCheck/>Cek Transaksi</a>
          {extra}
        </section>
      </div>
      <div className="footer-brand">
        <LogoMotion/>
        <div className="store-services"><span><QrCode/>QRIS</span><span><PackageCheck/>Produk Digital</span></div>
      </div>
      <div className="footer-fine"><span>© {new Date().getFullYear()} {brand}. Hak cipta dilindungi.</span><span>{note}</span></div>
    </div>
  </footer>
}

function AboutStore(){
  return <article className="narrow box policy">
    <LogoMotion/>
    <h2>Tentang {brand}</h2>
    <p>Di {brand} kamu bisa membeli produk digital tanpa membuat akun. Pilih produk, periksa tujuan dan total harga, lalu ikuti petunjuk pembayaran di invoice.</p>
    <p>Simpan nomor invoice dan buka <a className="lime" href="#transaksi">Cek Transaksi</a> dari browser yang sama untuk melihat hasil pesanan. Jika kamu butuh bantuan, kunjungi <a className="lime" href="#bantuan">Pusat Bantuan</a>.</p>
  </article>
}
