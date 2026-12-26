import { useLayoutEffect, useRef, useState } from 'react'
import { ArrowRight, ChevronRight, ChevronLeft, Gamepad2, Rocket, ChevronDown, Search, Zap, ReceiptText, Headset, ShieldCheck, TicketPercent, Smartphone } from 'lucide-react'
import { Art, brand, Cover, type Product, type Shop } from './catalog'
import { logoOf } from './logos'
import { live } from './api'

const slides = [
  {title:'Top Up Game & Voucher',accent:'Tanpa Ribet',text:'Pilih nominal, bayar dengan QRIS, dan pantau pesananmu.',action:'Top Up Game',icon:Gamepad2,id:'game'},
  {title:'Isi Pulsa & Data',accent:'Tetap Terhubung',text:'Cek paket dan harga operator selulermu dalam satu tempat.',action:'Pilih Operator',icon:Smartphone,id:'pulsa'},
  {title:'Voucher Digital',accent:'Untuk Hiburanmu',text:'Temukan voucher aplikasi dan layanan streaming pilihanmu.',action:'Pilih Voucher',icon:TicketPercent,id:'voucher'},
]
function Hero({member,shop}:{member:boolean,shop:Shop}){
  const [index,setIndex]=useState(0)
  // Jangan mengiklankan kategori yang tidak dijual
  const shown=slides.filter(s=>shop.groups.some(g=>g.id===s.id))
  if(!shown.length)return null
  const slide=shown[index%shown.length]
  const art=slides.indexOf(slide)
  return <section className="hero-wrap" aria-label="Pilihan layanan">
    <div className={'hero slide-'+art} key={art}>
      <div className="hero-image">
        {art===0?<Art source="pulsa" rect={[642,155,385,188]}/>:
         art===1?<div className="floating">{shop.products.filter(p=>p.group==='pulsa').slice(0,3).map(p=><div key={p.id}><Cover product={p}/></div>)}</div>:
         <Art rect={[195,1906,460,310]}/>}
      </div>
      <div className="hero-copy">
        <h1>{slide.title}<br/><em>{slide.accent}</em></h1>
        <p>{member&&art===0?'Gunakan saldo reseller untuk pesananmu.':slide.text}</p>
        <a className="btn" href={'#'+slide.id}><slide.icon size={19}/>{slide.action}<ArrowRight size={17}/></a>
      </div>
    </div>
    {shown.length>1&&<div className="dots">
      <button aria-label="Sebelumnya" onClick={()=>setIndex((index+shown.length-1)%shown.length)}><ChevronLeft size={17}/></button>
      {shown.map((s,i)=><button key={s.id} onClick={()=>setIndex(i)} aria-label={'Banner '+(i+1)} aria-pressed={i===index}><span/></button>)}
      <button aria-label="Berikutnya" onClick={()=>setIndex((index+1)%shown.length)}><ChevronRight size={17}/></button>
    </div>}
  </section>
}

// Setiap merek cukup sekali di beranda. Seluruh varian tetap tersedia lewat kategori dan pencarian.
function featured(items:Product[]){
  const seen=new Set<string>()
  return items.filter(p=>{
    const {key}=logoOf(p.brand??p.name)
    if(seen.has(key))return false
    seen.add(key)
    return true
  }).slice(0,6)
}

export function Cards({items}:{items:Product[]}){
  return <div className="products">{items.map(p=>
    <a className="product" key={p.id} href={'#beli/'+p.id}>
      <div className="poster"><Cover product={p}/></div>
      <div className="product-label">{p.name}</div>
    </a>
  )}</div>
}
export function ProductSearch({scope='',shop}:{scope?:string,shop:Shop}){
  const [input,setInput]=useState('')
  const results=shop.products.filter(p=>(!scope||p.group===scope)&&
    [p.name,p.keywords,p.unit,shop.groups.find(g=>g.id===p.group)?.name,...(p.skus??[]).map(s=>s.name)].join(' ').toLowerCase().includes(input.trim().toLowerCase()))
  return <>
    <label className="search"><Search size={20}/><input type="search" aria-label="Cari produk" placeholder="Cari game, voucher, atau operator…" autoFocus={!scope} value={input} onChange={e=>setInput(e.target.value)}/></label>
    {results.length ? <Cards items={results}/> : <div className="box">Produk tidak ditemukan. Coba kata kunci lain.</div>}
  </>
}
export function Home({filter,member,shop}:{filter:string,member:boolean,shop:Shop}){
  const {groups,products}=shop
  const pln=products.filter(p=>p.group==='pln')
  const category=groups.find(g=>g.id===filter)
  const tabs=useRef<HTMLDivElement>(null)
  useLayoutEffect(()=>{
    const strip=tabs.current
    const current=strip?.querySelector<HTMLElement>('[aria-current]')
    if(strip&&current)strip.scrollLeft=current.offsetLeft-(strip.clientWidth-current.clientWidth)/2
  },[filter])
  return <>
    {!category&&<Hero member={member} shop={shop}/>}
    <section className="categories">
      <h2>Kategori Produk</h2>
      <p>Temukan layanan digital sesuai kebutuhanmu.</p>
      <div className="tabs relative" ref={tabs}>
        <a href="#beranda" aria-current={!category?'page':undefined}><Rocket size={18}/>Semua</a>
        {groups.map(g=><a key={g.id} href={'#'+g.id} aria-current={filter===g.id?'page':undefined}><g.icon size={18}/>{g.name}</a>)}
      </div>
    </section>
    {category?<section className="shelf">
      <h2>{category.name}</h2><p>{category.desc}</p>
      <ProductSearch scope={category.id} shop={shop}/>
    </section>:<>
      {groups.filter(g=>g.id!=='pln').map(g=><section className="shelf" key={g.id}>
        <div className="between">
          <h2>{g.name}</h2><a className="more" href={'#'+g.id}>Lihat semua <ArrowRight size={16}/></a>
        </div>
        <p>{g.desc}</p>
        <Cards items={featured(products.filter(p=>p.group===g.id))}/>
      </section>)}
      {!!pln.length&&<a href={pln.length===1?'#beli/'+pln[0].id:'#pln'} className="lightning between"><Zap size={35} fill="currentColor"/><div className="grow"><h2>Token PLN</h2><p>Isi listrik prabayar dengan nomor meter atau ID pelanggan.</p></div><ArrowRight/></a>}
      <section className="benefits">
        <Art rect={[195,1906,460,310]}/>
        <div><h2>Belanja di {brand}</h2>
          <p><ShieldCheck/>Lihat harga akhir sebelum konfirmasi.</p>
          <p><ReceiptText/>Pantau status dan simpan struk digital.</p>
          <p><Headset/>Temukan bantuan dari halaman pesanan.</p>
        </div>
      </section>
      <FAQ/>
    </>}
  </>
}
const questions=live?[
  ['Bagaimana cara membeli produk?', 'Pilih produk, isi tujuan, lalu pilih nominal. Periksa ringkasan, lalu bayar QRIS yang muncul di invoice.'],
  ['Bisa bayar QRIS dari satu ponsel?', 'Bisa, jika aplikasi pembayaranmu mendukung impor QR dari galeri. Simpan gambar QR, buka dari aplikasi tersebut, lalu periksa nama merchant dan total sebelum menyetujui.'],
  ['Bagaimana jika saldo terpotong tetapi produk belum masuk?', 'Jangan bayar ulang. Buka Transaksi, pilih invoice terkait, lalu tekan Cek status. Jangan kirim OTP, PIN atau token produk kepada siapa pun.'],
  ['Di mana saya bisa melihat struk?', 'Buka Transaksi dan pilih pesanan yang berhasil, lalu tekan Cetak struk. Invoice hanya bisa dibuka dari browser yang dipakai memesan, paling lama 30 hari dan selama data browser tidak dihapus.'],
]:[
  ['Bagaimana cara membeli produk?', 'Pilih produk, isi tujuan, lalu pilih nominal. Periksa ringkasan dan lanjutkan verifikasi. Dalam pratinjau ini seluruh pembayaran disimulasikan.'],
  ['Bisa bayar QRIS dari satu ponsel?', 'Jika aplikasi pembayaran mendukung impor dari galeri, simpan QR lalu buka dari aplikasi tersebut. Periksa merchant dan total sebelum menyetujui pembayaran. QR contoh di sini tidak aktif.'],
  ['Bagaimana jika saldo terpotong tetapi produk belum masuk?', 'Jangan bayar ulang. Buka Transaksi, pilih invoice terkait dan cek pembaruan. Gunakan menu bantuan bila perlu. Jangan kirim OTP, PIN atau token produk kepada siapa pun.'],
  ['Di mana saya bisa melihat struk?', 'Buka Transaksi dan pilih pesanan yang berhasil. Tekan Cetak struk untuk mencetak atau menyimpan PDF. Riwayat demo hanya tersedia selama halaman ini terbuka.'],
]
export function FAQ(){
  return <section className="faq">
    <h2>Pertanyaan yang Sering Diajukan</h2>
    {questions.map(([q,a])=><details key={q}><summary>{q}<ChevronDown size={20}/></summary><p>{a}</p></details>)}
  </section>
}
