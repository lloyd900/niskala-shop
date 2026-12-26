import { useEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { ChevronRight, Headset, Home as HomeIcon, Gamepad2, LayoutDashboard, ReceiptText, Search, ShieldCheck, UserRound, Wallet } from 'lucide-react'
import { live } from './api'
import { demoShop, groups, orderTime, pending, rp, type Order, type Shop } from './catalog'
import { FAQ, Home, ProductSearch } from './Home'
import { Checkout, Invoice, Row, type Create } from './Checkout'
import '@fontsource-variable/outfit/index.css'
import { LivePolicy, policies } from './LivePolicies'
import { Live } from './Live'
import { Shell, useRoute, type NavLink } from './Shell'
import { createShop } from './products'
import type { ApiProduct } from './api'
import './style.css'

function History({orders}:{orders:Order[]}){
  const [search,setSearch]=useState('')
  const shown=orders.filter(o=>(o.id+' '+o.product).toLowerCase().includes(search.trim().toLowerCase()))
  return <div className="narrow box">
    <h2>Transaksi</h2><p>Riwayat pesanan demo selama halaman ini terbuka.</p>
    <label className="search"><Search size={19}/><input type="search" aria-label="Cari transaksi" placeholder="Cari invoice atau produk" value={search} onChange={e=>setSearch(e.target.value)}/></label>
    {shown.map(o=><a key={o.id} href={'#invoice/'+o.id} className="record">
      <div><b>{o.product}</b><small>{o.id} · {orderTime(o)}</small></div>
      <div className="text-right">{rp(o.price)}<small className="lime">{o.status}</small></div><ChevronRight size={17}/>
    </a>)}
    {!shown.length&&<div className="empty"><ReceiptText size={36}/>{search?'Transaksi tidak ditemukan.':'Kamu belum punya pesanan.'}<a className="btn" href="#beranda">Jelajahi produk</a></div>}
  </div>
}

function Login({login}:{login:()=>void}){
  return <div className="narrow box">
    <div className="tabs mb-6"><a href="#akun" aria-current={location.hash!=='#daftar'?'page':undefined}>Masuk</a><a href="#daftar" aria-current={location.hash==='#daftar'?'page':undefined}>Daftar</a></div>
    <h2>{location.hash==='#daftar'?'Daftar reseller':'Masuk sebagai reseller'}</h2>
    <p>{location.hash==='#daftar'?'Pendaftaran pilot melalui undangan. Akun contoh ini dapat langsung dicoba.':'Coba harga reseller, pembelian dengan saldo dan riwayat mutasi.'}</p>
    <Row name="Akun contoh">demo@example.com</Row>
    <p className="notice"><ShieldCheck size={19}/>Pratinjau tanpa kata sandi atau data asli.</p>
    <button className="btn w-full" onClick={login}>Gunakan akun demo</button>
  </div>
}

function Dashboard({balance,orders,logout}:{balance:number,orders:Order[],logout:()=>void}){
  return <div className="narrow">
    <div className="box">
      <div className="between"><h2>Reseller</h2><button onClick={logout}>Keluar</button></div>
      <p>demo@example.com</p>
      <div className="lightning"><Wallet size={24}/><div>Saldo tersedia<h2>{rp(balance)}</h2></div></div>
      <div className="flex gap-2"><a className="btn grow" href="#deposit">Isi saldo</a><a className="soft grow" href="#beranda">Beli produk</a></div>
    </div>
    <div className="box mt-5">
      <h3>Mutasi saldo</h3>
      {orders.filter(o=>o.status==='Berhasil'||o.status==='Sedang diproses').map(o=><a href={'#invoice/'+o.id} key={o.id}><Row name={o.product+' · '+o.id}>{o.deposit?'+':'−'}{rp(o.price)}</Row></a>)}
      <Row name="Saldo awal demo">Rp75.000</Row>
      <a className="lime block mt-4" href="#transaksi">Lihat transaksi →</a>
    </div>
  </div>
}

function Deposit({balance,create}:{balance:number,create:Create}){
  const [amount,setAmount]=useState(50000)
  return <div className="box narrow">
    <h2>Isi saldo reseller</h2>
    <p>Pilih nominal deposit dengan QRIS.</p>
    <div className="options my-6">{[50000,100000,200000].map(n=><button key={n} className="option" onClick={()=>setAmount(n)} aria-pressed={n===amount}>{rp(n)}</button>)}</div>
    <Row name="Saldo sekarang">{rp(balance)}</Row>
    <Row name="Saldo setelah deposit">{rp(balance+amount)}</Row>
    <button className="btn w-full mt-5" onClick={()=>create({product:'Deposit',target:'Saldo reseller',label:rp(amount),deposit:true,price:amount})}>Buat QRIS demo</button>
  </div>
}

function Operations(){
  const [stage,next]=useState(0)
  const stages=['Periksa transaksi','Ajukan refund','Setujui dengan password','Verifikasi bukti transfer','Selesai']
  const actors=['Operasional','Keuangan · Dini','Penyetuju · Raka','Keuangan · Dini','Operasional']
  return <div className="narrow box">
    <h2>Antrean operasional</h2>
    <p>Simulasi staf · Kasus terpisah dari pesananmu.</p>
    <Row name="Invoice">INV-024</Row><Row name="Nominal">Rp52.000</Row>
    <Row name="Hasil pemasok">Gagal definitif</Row>
    <Row name="Kanal asal">Refund tidak tersedia</Row>
    {stage>=1&&<Row name="Tujuan terverifikasi">Bank ••9021</Row>}
    <Row name="Petugas">{actors[stage]}</Row>
    {stage>=3&&<p className="notice">{stage===3?'Transfer menunggu bukti. Jangan transfer ulang.':'Dana dikembalikan · RF-024'}</p>}
    <button className="btn w-full mt-5" onClick={()=>next((stage+1)%5)}>{stage===4?'Ulangi simulasi':stages[stage]}</button>
    {stage===2&&<button className="soft w-full mt-2" onClick={()=>next(1)}>Kembalikan untuk koreksi</button>}
  </div>
}

/** Simulasi untuk berkas lokal dan halaman uji QRIS. Tidak memanggil API toko. */
function Demo({shop=demoShop}:{shop?:Shop}={}){
  const {route,page,id}=useRoute()
  const [member,setMember]=useState(false)
  const [orders,save]=useState<Order[]>([])
  const visible=orders.filter(o=>o.member===member)
  const balance=75000+orders.reduce((n,o)=>n+(!o.member?0:o.deposit?(o.status==='Berhasil'?o.price:0):o.status==='Dikembalikan'?0:-o.price),0)
  const create:Create=(item)=>{
    if(member&&!item.deposit&&item.price>balance)return
    const order:Order={...item,member,id:'INV-'+String(101+orders.length),
      created:Date.now(),status:member&&!item.deposit?'Sedang diproses':pending}
    save([order,...orders])
    location.hash='invoice/'+order.id
  }
  function update(key:string,status:Order['status']){
    const now=Date.now()
    save(old=>old.map(o=>o.id===key&&o.status===pending?{...o,status:now>=o.created+900_000?'Kedaluwarsa':status}:o))
  }
  useEffect(()=>{
    const waiting=orders.filter(o=>o.status===pending)
    if(!waiting.length)return
    const firstExpiry = Math.min(...waiting.map(o=>o.created+900_000))
    const timer=setTimeout(()=>{
      const now=Date.now()
      save(old=>old.map(o=>o.status===pending&&now>=o.created+900_000?{...o,status:'Kedaluwarsa'}:o))
    },Math.max(0, firstExpiry-Date.now()))
    return ()=>clearTimeout(timer)
  },[orders])
  useEffect(()=>{
    const active=orders.filter(o=>o.status==='Sedang diproses')
    if(!active.length)return
    const timer=setTimeout(()=>save(old=>old.map(o=>active.some(a=>a.id===o.id)?{...o,status:'Berhasil'}:o)),1600)
    return ()=>clearTimeout(timer)
  },[orders])
  const product=shop.products.find(p=>p.id===id)
  const invoice=visible.find(o=>o.id===id)
  const active=page==='beli'?product?.group:page==='invoice'?'transaksi':page==='deposit'?'akun':page
  const links:NavLink[]=[
    ['beranda','Beranda',HomeIcon],['transaksi','Transaksi',ReceiptText],['game','Game',Gamepad2],
    ['bantuan','Bantuan',Headset],['akun','Akun',UserRound]
  ]
  function content(){
    if(Object.hasOwn(policies,page))return <LivePolicy id={page}/>
    if(page==='beli'&&product)return <Checkout product={product} member={member} balance={balance} create={create}/>
    if(page==='cari')return <><h2>Cari produk</h2><ProductSearch shop={shop}/></>
    if(page==='invoice'&&invoice)return <Invoice order={invoice} update={s=>update(invoice!.id,s)}/>
    if(page==='invoice'||page==='transaksi')return <History orders={visible}/>
    if(page==='bantuan')return <div className="narrow"><div className="box"><Headset size={32} className="lime mb-3"/><h2>Pusat Bantuan</h2>
      <p>Jika dana sudah terpotong, periksa invoice sebelum memesan lagi. Jangan bagikan PIN, kode OTP, atau token PLN.</p>
      <a className="btn mt-5" href="#transaksi">Cek transaksi</a></div><FAQ/></div>
    if(page==='admin')return <Operations/>
    if(page==='deposit'&&member)return <Deposit balance={balance} create={create}/>
    if(['akun','daftar','deposit'].includes(page))return member?<Dashboard balance={balance} orders={visible} logout={()=>{setMember(false);location.hash='beranda'}}/>:<Login login={()=>{setMember(true);location.hash='akun'}}/>
    return <Home member={member} filter={page} shop={shop}/>
  }
  const home=page==='beranda'||page==='beli'||groups.some(g=>g.id===page)
  return <Shell groups={shop.groups} route={route} links={links} active={active??''} back={!home} tag="Demo"
    account={<a href="#akun" className="btn"><UserRound size={17}/>{member?rp(balance):'Masuk'}</a>}
    note="Pratinjau UI · Harga, akun, dan transaksi hanya simulasi."
    extra={<a href="#admin" className="flex items-center gap-1"><LayoutDashboard size={15}/>Demo staf</a>}>
    {content()}
  </Shell>
}

function Presentation(){
  const [shop,setShop]=useState<Shop|null>(null)
  const [failed,setFailed]=useState(false)
  useEffect(()=>{
    let active=true
    fetch('./presentation-products.json')
      .then(response=>{
        if(!response.ok)throw new Error(`Katalog presentasi gagal dimuat: HTTP ${response.status}`)
        return response.json() as Promise<ApiProduct[]>
      })
      .then(rows=>{if(active)setShop(createShop(rows))})
      .catch(error=>{
        console.error('Katalog presentasi gagal dimuat.',error)
        if(active)setFailed(true)
      })
    return ()=>{active=false}
  },[])
  if(failed)return <div className="narrow box" role="alert"><h2>Katalog tidak tersedia</h2><p>Bangun ulang snapshot katalog sebelum deployment.</p></div>
  if(!shop)return <div className="narrow box" role="status">Memuat katalog presentasi…</div>
  return <Demo shop={shop}/>
}

const root=createRoot(document.getElementById('root')!)
if(live)root.render(<Live/>)
else if(import.meta.env.MODE==='presentation')root.render(<Presentation/>)
else root.render(<Demo/>)
