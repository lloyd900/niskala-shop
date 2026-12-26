import { ChatButton } from './TawkChat'
// Status pesanan dari server. Halaman ini tidak pernah menyimpulkan "lunas" dari alamat URL.
import { useEffect, useRef, useState, type FormEvent } from 'react'
import { BadgeCheck, ChevronRight, CircleAlert, Clock3, Copy, ExternalLink, LoaderCircle, Printer, ReceiptText, RefreshCw, Search } from 'lucide-react'
import { ApiError, forget, getOrder, openInvoice, remember, savedOrders, sendRefundTarget, serverNow, startPayment, type Tx } from './api'
import { rp } from './catalog'
import { Row } from './Checkout'
import { PayForm, useTask } from './PayForm'
import { productId } from './products'
import { Qris } from './Qris'
import { useSupport } from './support'

const HOUR=3_600_000
export const wib=(iso:string)=>new Date(iso).toLocaleString('id-ID',{dateStyle:'medium',timeStyle:'short',timeZone:'Asia/Jakarta'})+' WIB'
/** Cukup untuk dikenali pemiliknya, tanpa menampilkan nama lengkap. */
export const maskName=(name:string)=>name.split(/\s+/).map(w=>w.slice(0,2)+'•'.repeat(Math.max(w.length-2,1))).join(' ')

const titles={
  waiting:'Menunggu pembayaran',unpaid:'Belum dibayar',ended:'Tagihan berakhir',stale:'Pesanan kedaluwarsa',
  processing:'Sedang diproses',success:'Berhasil',failed:'Pesanan gagal',refunded:'Dana dikembalikan'
}
function stageOf(tx:Tx):keyof typeof titles{
  if(tx.status==='pending')return 'processing'
  if(tx.status!=='unpaid')return tx.status
  if(tx.payment)return 'waiting'
  // Server menolak membuat tagihan untuk pesanan yang lebih tua dari 1 jam
  if(serverNow()-Date.parse(tx.created_at)>HOUR)return 'stale'
  return savedOrders().find(o=>o.ref===tx.ref_id)?.until?'ended':'unpaid'
}

function Countdown({until,done}:{until:string,done:()=>void}){
  const read=()=>Math.max(Math.floor((Date.parse(until)-serverNow())/1000),0)
  const [left,setLeft]=useState(read)
  useEffect(()=>{
    if(!left){done();return}
    const timer=setTimeout(()=>setLeft(read()),1000)
    return ()=>clearTimeout(timer)
  },[left])
  return <p className="text-center">Bayar sebelum {wib(until)}<br/>Sisa waktu <b className="lime">{Math.floor(left/60)}:{String(left%60).padStart(2,'0')}</b></p>
}

/** Memuat pesanan, lalu memperbaruinya sendiri selama pembayaran atau pengiriman masih ditunggu. */
function useOrder(ref:string){
  const [tx,setTx]=useState<Tx|null>(null)
  const [error,setError]=useState<ApiError|null>(null)
  const [loading,setLoading]=useState(true)
  const reload=useRef(async()=>{})
  useEffect(()=>{
    let alive=true
    let running=false
    let count=0
    let timer:ReturnType<typeof setTimeout>|undefined
    async function read(){
      if(running)return
      running=true
      clearTimeout(timer)
      let again:boolean
      try{
        const latest=await getOrder(ref)
        if(!alive)return
        remember(ref,latest.payment?.expires_at)
        setTx(latest)
        setError(null)
        // Uang bisa masuk sesaat setelah tagihan berakhir, jadi tahap itu ikut dipantau
        again=['waiting','ended','processing'].includes(stageOf(latest))
      }catch(e){
        if(!alive)return
        setError(e as ApiError)
        again=(e as ApiError).status!==404
      }
      running=false
      setLoading(false)
      count+=1
      // Tiap 5 detik selama 5 menit pertama, lalu tiap 20 detik sampai sekitar 1 jam
      if(again&&count<225)timer=setTimeout(()=>{if(!document.hidden)read()},count<60?5_000:20_000)
    }
    // Pembeli kembali dari aplikasi bank
    const wake=()=>{if(!document.hidden)read()}
    reload.current=read
    document.addEventListener('visibilitychange',wake)
    window.addEventListener('pageshow',wake)
    read()
    return ()=>{
      alive=false
      clearTimeout(timer)
      document.removeEventListener('visibilitychange',wake)
      window.removeEventListener('pageshow',wake)
    }
  },[ref])
  // Hanya pengecekan manual yang ditandai di tombol, supaya pembaruan otomatis tidak berkedip
  return {tx,error,loading,reload:()=>{setLoading(true);return reload.current()}}
}

function Contact({id}:{id:string}){
  const support=useSupport()
  return support?<>Hubungi <a className="lime" href={support.href}>{support.label}</a> dengan nomor invoice {id}.</>:<>Hubungi toko dengan nomor invoice {id}.</>
}
export function Copyable({text}:{text:string}){
  const [note,setNote]=useState('')
  async function copy(){
    try{await navigator.clipboard.writeText(text);setNote('Berhasil disalin')}
    catch{setNote('Pilih teks lalu salin secara manual.')}
  }
  return <><button type="button" onClick={copy} className="copy">{text} <Copy size={15}/></button><small role="status">{note}</small></>
}
const isPremium=(tx:Tx)=>tx.brand&&tx.category
  ?productId({brand:tx.brand,category:tx.category,product_type:tx.product_type}).startsWith('premium-')
  :tx.category==='Aplikasi Premium'
const isEbook=(tx:Tx)=>tx.category==='E-Book'
/** PremiumKita mengirim data akun sebagai "Email: a | Password: b | Profile: c", kadang diikuti aturan pakai. */
function Account({tx}:{tx:Tx}){
  const support=useSupport()
  return <><div className="proof account"><span>{isEbook(tx)?'Isi pesanan':'Data akun'}</span>{tx.sn!.split(/\s+\|\s+|\s*\n\s*/).filter(Boolean).map((line,i,lines)=>{
    const [,label,value]=/^([^:]{1,30}):\s+(.+)$/.exec(line)??[,'',line]
    // Kalimat aturan pakai tidak perlu tombol salin
    if(value!.length>80&&/\s/.test(value!)||!label&&lines.length>1&&/\s/.test(line))return <p key={i}>{line}</p>
    return <div key={i}>{label&&<small>{label}</small>}<Copyable text={value!}/></div>
  })}</div>
  <p className="notice">Simpan data ini sekarang. Invoice bisa dibuka dari browser pemesan atau akun yang dipakai saat membuat pesanan, paling lama 30 hari.{isPremium(tx)&&' Setelah masuk ke aplikasi, simpan tangkapan layarnya karena penyedia memintanya untuk klaim garansi.'}</p>
  {support&&isPremium(tx)&&<p className="notice"><span>Butuh kode OTP atau bantuan masuk? <Contact id={tx.ref_id}/></span></p>}</>
}
/** SN token PLN dari pemasok berbentuk token/nama/tarif/daya/kWh. */
function Proof({tx}:{tx:Tx}){
  if(!tx.sn)return <p className="notice">{tx.category==='PLN'&&tx.product_type==='prepaid'
    ?<span>Token belum diterima dari pemasok. Jangan beli ulang. <Contact id={tx.ref_id}/></span>
    :'Produk ini tidak disertai nomor seri. Simpan invoice sebagai bukti.'}</p>
  if(isPremium(tx)||isEbook(tx))return <Account tx={tx}/>
  const token=tx.category==='PLN'&&tx.product_type==='prepaid'
  const [main,...rest]=token?tx.sn.split('/'):[tx.sn]
  return <div className="proof"><span>{token?'Token listrik':tx.product_type==='postpaid'?'Nomor referensi':'SN / kode produk'}</span><Copyable text={main}/>{!!rest.length&&<small>{rest.join(' · ')}</small>}</div>
}

/** Rekening diisi pembeli, dana ditransfer sendiri oleh admin, lalu buktinya tampil di sini. */
function RefundBox({tx,reload}:{tx:Tx,reload:()=>Promise<void>}){
  const [form,setForm]=useState({bank:'',account:'',holder:''})
  const task=useTask()
  const {due,target,sent_at,done}=tx.refund!
  const set=(part:Partial<typeof form>)=>setForm({...form,...part})
  const send=(e:FormEvent)=>{e.preventDefault();task.run(async()=>{await sendRefundTarget(tx.ref_id,form);await reload()})}
  return <section className="refund" aria-label="Pengembalian dana">
    {done.map(d=><div key={d.created_at} className="proof"><span>{rp(d.amount)} sudah dikembalikan</span><b>{d.note}</b><small>{d.target&&d.target+' · '}{wib(d.created_at)}</small></div>)}
    {!!due&&target&&<p className="notice"><span>{rp(due)} akan ditransfer ke <b>{target}</b>, paling lambat 1 hari kerja setelah rekening dikirim pada {wib(sent_at!)}. Rekening salah? <Contact id={tx.ref_id}/></span></p>}
    {!!due&&!target&&<form className="pay" onSubmit={send}>
      <h3>Ke mana dana dikembalikan?</h3>
      <p>Isi rekening atau dompet digital untuk menerima {rp(due)}. Dana ditransfer paling lambat 1 hari kerja.</p>
      <label>Bank atau dompet digital<input required minLength={2} maxLength={40} placeholder="Contoh BCA atau DANA" value={form.bank} onChange={e=>set({bank:e.target.value})}/></label>
      <label>Nomor rekening atau nomor HP<input required inputMode="numeric" autoComplete="off" pattern="[0-9 .\-]{6,25}" title="6–20 angka" value={form.account} onChange={e=>set({account:e.target.value})}/></label>
      <label>Nama pemilik<input required minLength={3} maxLength={80} autoComplete="name" value={form.holder} onChange={e=>set({holder:e.target.value})}/></label>
      <small>Periksa lagi sebelum mengirim, karena hanya bisa diisi sekali. Toko tidak pernah meminta PIN atau kode OTP.</small>
      {task.error&&<p className="notice alert" role="alert">{task.error}</p>}
      <button className="btn w-full mt-4" disabled={task.busy}>{task.busy&&<LoaderCircle size={18} className="spin"/>}Kirim rekening</button>
    </form>}
  </section>
}

export function LiveInvoice({id}:{id:string}){
  const {tx,error,loading,reload}=useOrder(id)
  const task=useTask()
  if(!tx)return error?
    error.status===404?<div className="narrow box"><h2>Invoice tidak bisa dibuka</h2>
      <p>Nomor {id} tidak ditemukan. Pastikan kamu memakai browser pemesan atau masuk ke akun yang dipakai saat membuat pesanan.</p>
      <p>Jika dana sudah terpotong, jangan pesan ulang. <Contact id={id}/></p>
      <a className="btn mt-5" href="#transaksi">Ke daftar transaksi</a></div>:
    <div className="narrow box"><h2>Status belum bisa dimuat</h2><p>{error.message}</p>
      <button className="btn mt-5" disabled={loading} onClick={reload}><RefreshCw size={17}/>Coba lagi</button></div>:
    <div className="narrow box" role="status">Memuat invoice…</div>

  const stage=stageOf(tx)
  const total=rp(Number(tx.sell_price))
  const slow=stage==='processing'&&!!tx.paid_at&&serverNow()-Date.parse(tx.paid_at)>HOUR/4
  const Icon=stage==='success'?BadgeCheck:['failed','stale'].includes(stage)?CircleAlert:Clock3
  const recheck=<button type="button" className="soft w-full mt-3 no-print" disabled={loading} onClick={reload}>{loading?<LoaderCircle size={17} className="spin"/>:<RefreshCw size={17}/>}Cek status</button>
  return <div className="narrow box invoice">
    <Icon size={42} className={stage==='failed'?'warn':'lime'}/>
    <h2 aria-live="polite">{titles[stage]}</h2>
    <p>{wib(tx.created_at)}</p>
    <div className="between row"><span>Invoice</span><div className="text-right"><Copyable text={tx.ref_id}/></div></div>
    <Row name="Produk">{tx.product_name||tx.buyer_sku_code}</Row>
    <Row name={(isPremium(tx)||isEbook(tx))&&tx.customer_no.includes('@')?'Email penerima':'Tujuan'}>{tx.customer_no}</Row>
    {tx.customer_name&&<Row name="Nama pelanggan">{maskName(tx.customer_name)}</Row>}
    <Row name="Pembayaran">{tx.payment_method==='wallet'?'Saldo':'QRIS'}</Row>
    <Row name="Total">{total}</Row>

    {stage==='waiting'&&<>
      <Qris text={tx.payment!.qr} name={tx.ref_id}/>
      <Countdown until={tx.payment!.expires_at} done={reload}/>
      <p className="notice">Pindai QR dengan aplikasi bank atau dompet digital. Memakai satu ponsel? Simpan gambarnya, lalu buka dari aplikasi pembayaranmu. Pastikan totalnya {total}.</p>
      {tx.payment!.test_page&&<a className="btn w-full mt-4 no-print" href={tx.payment!.test_page} target="_blank" rel="noreferrer">Simulasikan pembayaran uji <ExternalLink size={17}/></a>}
      {recheck}
      <small>Halaman ini diperbarui otomatis setelah pembayaran diterima. Jika dana sudah terpotong, jangan bayar lagi.</small>
    </>}
    {(stage==='unpaid'||stage==='ended')&&<>
      <p className="notice">{stage==='ended'
        ?'QR sudah berakhir. Jika dana terpotong, cek status dulu dan jangan bayar lagi. Tagihan baru hanya dibuat setelah tagihan lama dipastikan tidak terbayar.'
        :'Produk dikirim setelah pembayaran diterima. Kamu belum dikenai biaya.'}</p>
      {stage==='ended'&&recheck}
      <PayForm label={stage==='ended'?'Buat tagihan baru':'Bayar '+total} task={task} pay={async()=>{
        openInvoice(tx.ref_id,await startPayment(tx.ref_id))
        await reload()
      }}/>
    </>}
    {stage==='stale'&&<>
      <p className="notice">Pesanan ini sudah lewat 1 jam dan tidak bisa dibayar lagi. Jika dana terpotong, cek status dulu sebelum memesan ulang.</p>
      {recheck}
      <a className="btn w-full mt-3" href={tx.brand&&tx.category?'#beli/'+productId({product_type:tx.product_type,category:tx.category,brand:tx.brand}):'#beranda'}>Buat pesanan baru</a>
    </>}
    {stage==='processing'&&<>
      <p className="notice">{slow&&isPremium(tx)
        ?<span>Paket ini mungkin sedang dikerjakan admin penyedia. Dana sudah diterima, jadi jangan bayar atau pesan ulang. Data akun akan muncul di halaman ini. <Contact id={tx.ref_id}/></span>
        :slow
        ?<span>Kami sedang menelusuri transaksi ini. Dana sudah diterima, jadi jangan bayar atau pesan ulang. <Contact id={tx.ref_id}/></span>
        :'Pembayaran diterima. Produk sedang diproses. Jangan bayar ulang.'}</p>
      <small>Pembaruan terakhir {wib(tx.updated_at)}</small>
      {recheck}
    </>}
    {stage==='success'&&<>
      <Proof tx={tx}/>
      <button onClick={()=>window.print()} className="btn w-full mt-5"><Printer size={18}/>Cetak struk</button>
    </>}
    {stage==='failed'&&<>
      <p className="notice alert"><span>Pembayaran {total} sudah diterima, tetapi produk gagal dikirim. Dana perlu dikembalikan oleh toko. Jangan bayar ulang.{!tx.refund&&<> <Contact id={tx.ref_id}/></>}</span></p>
      {tx.provider_message&&<Row name="Keterangan pemasok">{tx.provider_message}</Row>}
    </>}
    {stage==='refunded'&&!tx.refund&&<p className="notice">{total} sudah dikembalikan.</p>}
    {stage==='refunded'&&tx.sn&&<Proof tx={tx}/>}
    {tx.refund&&<RefundBox tx={tx} reload={reload}/>}
    {error&&<p className="notice alert" role="alert">Belum bisa memperbarui. Ini status terakhir yang diterima.</p>}
    <ChatButton/>
    <div className="between mt-4 no-print"><a className="lime" href="#transaksi">Semua transaksi</a><a href="#bantuan">Bantuan</a></div>
  </div>
}

export function LiveHistory(){
  const [rows,setRows]=useState<Tx[]|null>(null)
  const [missed,setMissed]=useState(false)
  const [ref,setRef]=useState('')
  const task=useTask()
  const load=()=>task.run(async()=>{
    const results=await Promise.all(savedOrders().slice(0,20).map(o=>getOrder(o.ref).catch((e:ApiError)=>{
      // Cookie pemesan sudah tidak ada, jadi invoice ini tidak akan bisa dibuka lagi dari sini
      if(e.status===404)forget(o.ref)
      return e
    })))
    setRows(results.filter((r):r is Tx=>!(r instanceof ApiError)))
    setMissed(results.some(r=>r instanceof ApiError&&r.status!==404))
  })
  useEffect(()=>{load()},[])
  return <div className="narrow box">
    <h2>Transaksi</h2><p>Pesanan yang dibuat dari browser ini.</p>
    <form className="search" onSubmit={e=>{e.preventDefault();if(ref.trim())location.hash='invoice/'+encodeURIComponent(ref.trim().toUpperCase())}}>
      <Search size={19}/><input aria-label="Nomor invoice" placeholder="Buka dengan nomor invoice" value={ref} onChange={e=>setRef(e.target.value)}/><button className="lime">Buka</button>
    </form>
    {missed&&<p className="notice alert" role="alert"><span>Sebagian transaksi belum bisa dimuat. <button className="lime" onClick={load}>Coba lagi</button></span></p>}
    {rows?.map(o=><a key={o.ref_id} href={'#invoice/'+o.ref_id} className="record">
      <div><b>{o.product_name||o.buyer_sku_code}</b><small>{o.ref_id} · {wib(o.created_at)}</small></div>
      <div className="text-right">{rp(Number(o.sell_price))}<small className="lime">{titles[stageOf(o)]}</small></div><ChevronRight size={17}/>
    </a>)}
    {!rows&&<p role="status">Memuat transaksi…</p>}
    {rows&&!rows.length&&!missed&&<div className="empty"><ReceiptText size={36}/>Belum ada pesanan di browser ini.<a className="btn" href="#beranda">Jelajahi produk</a></div>}
  </div>
}
