import { useEffect, useRef, useState, type ReactNode } from 'react'
import { ArrowRight, BadgeCheck, Check, ChevronRight, CircleCheck, Clock3, Copy, Gem, Info, Printer, QrCode, ShieldCheck, Wallet } from 'lucide-react'
import { Banner, choices, groups, orderTime, pending, rp, type Order, type Product } from './catalog'

export type Create = (item:Pick<Order,'product'|'label'|'price'|'target'|'deposit'|'token'>)=>void
export function Row({name,children}:{name:string,children:ReactNode}){
  return <div className="between row"><span>{name}</span><b>{children}</b></div>
}
export function Modal({close,locked=false,children}:{close:()=>void,locked?:boolean,children:ReactNode}){
  const dialog=useRef<HTMLDialogElement>(null)
  useEffect(()=>{
    const d=dialog.current!
    d.showModal()
    return ()=>d.close()
  },[])
  return <dialog ref={dialog} onCancel={e=>{if(locked)e.preventDefault();else close()}} aria-label="Konfirmasi">
    {children}
    <button type="button" disabled={locked} onClick={close} className="soft w-full mt-3">Kembali</button>
  </dialog>
}
export function Checkout({product:p,member,balance,create}:{product:Product,member:boolean,balance:number,create:Create}){
  const testMode = document.querySelector<HTMLMetaElement>('meta[name="niskala-test"]')
  const local = testMode?.dataset.mode==='local'
  const sandbox = testMode?.content
  const [selected,select]=useState<number|null>(null)
  const [target,setTarget]=useState('')
  const [zone,setZone]=useState('')
  const [data,setData]=useState(false)
  const [confirm,setConfirm]=useState(false)
  const skus=p.skus?.filter(s=>p.group!=='pulsa'||/\b(data|internet|kuota)\b/i.test(`${s.category} ${s.name}`)===data)
  const pack=skus?.length?skus.map(s=>({name:s.name,price:s.price})):choices(p,data,member)
  const item=selected===null?null:pack[selected]
  const insufficient=member && !!item && balance<item.price
  const isVoucher=p.group==='voucher'
  const field=p.group==='game'?'ID Player':p.group==='pln'?'Nomor meter atau ID pelanggan':isVoucher?'Email penerima':'Nomor HP'
  const destination=target+(p.zone&&zone?' ('+zone+')':'')
  if(sandbox&&(p.id!=='telkomsel'||member))return <div className="narrow box">
    <h2>Checkout uji</h2>
    <p>Pengujian tersedia untuk pembeli tamu dengan produk pulsa Telkomsel Rp20.000.</p>
    <a className="btn mt-5" href="/">Kembali ke halaman uji</a>
  </div>
  const desc=({
    game:'Masukkan ID pemain, pilih nominal, lalu periksa detail akun sebelum melanjutkan.',
    voucher:'Pilih nominal voucher untuk akun wilayah Indonesia. Kode contoh tersedia di struk transaksi.',
    pulsa:'Periksa nomor dan operator sebelum memilih pulsa atau paket data.',
    pln:'Masukkan nomor meter atau ID pelanggan. Token contoh tersedia di struk transaksi.'
  } as Record<string,string>)[p.group]
  return <>
    <div className="crumb"><a href="#beranda">Beranda</a><ChevronRight size={15}/><a href={'#'+p.group}>{groups.find(g=>g.id===p.group)?.name}</a><ChevronRight size={15}/>{p.name}</div>
    <Banner product={p}/>
    <div className="intro"><h2>{p.group==='game'?'Top Up ':isVoucher?'Voucher ':p.group==='pulsa'?'Pulsa & Data ':''}{p.name}</h2><p>{desc}</p></div>
    <form className="checkout" onSubmit={e=>{e.preventDefault(); if(item&&!insufficient) setConfirm(true)}}>
      <div className="box steps">
        <section>
          <h3>Masukkan {field}</h3>
          <div className="flex gap-3">
            <input aria-label={field} placeholder={isVoucher?'contoh@example.com':p.group==='pulsa'?'08xxxxxxxxxx':p.group==='pln'?'Contoh 52101234567':'ID Player'} required
              pattern={isVoucher?undefined:p.group==='pulsa'?'08[0-9]{8,11}':p.group==='pln'?'[0-9]{11,12}':'[0-9]{4,20}'}
              title={isVoucher?'Alamat email contoh':p.group==='pulsa'?'10–13 angka, awali 08':p.group==='pln'?'11–12 digit':'4–20 digit'}
              inputMode={isVoucher?'email':'numeric'} type={isVoucher?'email':'text'} value={target} onChange={e=>setTarget(e.target.value)} maxLength={isVoucher?100:20}/>
            {p.zone&&<input aria-label="ID Server" className="zone" inputMode="numeric" required pattern="[0-9]{3,6}" title="3–6 digit" placeholder="ID Server" value={zone} onChange={e=>setZone(e.target.value)}/>}
          </div>
          <small>{sandbox?(local?'Simulasi lokal':'MeldaPay Sandbox')+' · Nomor uji 081200000000':'Mode demo · Gunakan data fiktif untuk mencoba.'}</small>
          {sandbox&&<button type="button" className="soft mt-3" onClick={()=>setTarget('081200000000')}>Gunakan nomor uji</button>}
        </section>
        <section>
          <h3>Pilih Nominal {isVoucher?'Voucher':'Top Up'}</h3>
          {p.group==='pulsa'&&!sandbox&&<div className="tabs mb-4">{['Pulsa','Paket Data'].map((x,i)=><button type="button" key={x} onClick={()=>{setData(!!i);select(null)}} aria-pressed={!!i===data}>{x}</button>)}</div>}
          <div className="options">{pack.map((v,i)=>
            <button key={i} className="option" type="button" disabled={!!sandbox&&v.name!=='Pulsa Rp20.000'} aria-pressed={selected===i} onClick={()=>select(i)}>
              <span>{v.name}</span><b>{rp(v.price)}</b>{selected===i&&<Check size={16}/>}
            </button>)}</div>
        </section>
        <section>
          <h3>Metode Pembayaran</h3>
          <div className="paymethod"><div className="flex items-center gap-3">{member?<Wallet/>:<QrCode/>}<b>{member?'Saldo Reseller':'QRIS'}</b></div><CircleCheck size={21}/></div>
          <small>{member?'Saldo tersedia '+rp(balance):'Bayar dengan aplikasi bank atau dompet digital yang mendukung QRIS.'}</small>
        </section>
      </div>
      <aside className="box summary">
        <h3>Ringkasan Pesanan</h3>
        <div className="basket"><Gem size={22}/><div><b>{p.name}</b><p>{item?.name||'Pilih nominal'}</p></div></div>
        <Row name={field}>{target||'—'}</Row>
        {p.zone&&<Row name="ID Server">{zone||'—'}</Row>}
        <Row name="Pembayaran">{member?'Saldo':'QRIS'}</Row>
        {member&&item&&!insufficient&&<Row name="Sisa saldo">{rp(balance-item.price)}</Row>}
        <div className="total between">Total <b>{item?rp(item.price):'—'}</b></div>
        {insufficient?<a href="#deposit" className="btn w-full">Saldo kurang · Isi saldo</a>:
        <button disabled={!item} className="btn w-full">Konfirmasi Pesanan <ArrowRight size={18}/></button>}
        <small>Periksa tujuan dengan teliti. Produk yang sudah terkirim mungkin tidak dapat dibatalkan.</small>
      </aside>
    </form>
    {confirm&&item&&sandbox&&<Modal close={()=>setConfirm(false)}>
      <ShieldCheck className="lime mb-3" size={36}/><h2>Konfirmasi QRIS</h2>
      <p>{local?'Simulasi lokal tanpa koneksi ke MeldaPay.':'Niskala Shop · Pembayaran uji melalui MeldaPay Sandbox.'} Pulsa tidak dikirim.</p>
      <Row name={p.name}>{item.name}</Row><Row name="Nomor HP">{destination}</Row>
      <Row name="Total">{rp(item.price)}</Row>
      <form action="/checkout" method="post">
        <input name="nonce" type="hidden" value={sandbox}/>
        <input name="sku" type="hidden" value={p.id}/>
        <input name="product" type="hidden" value={item.name}/>
        <input name="target" type="hidden" value={target}/>
        <input name="price" type="hidden" value={item.price}/>
        <button className="btn w-full mt-4" disabled={target!=='081200000000'}>{target!=='081200000000'?'Gunakan nomor uji 081200000000':local?'Lanjut ke simulasi lokal':'Bayar di MeldaPay Sandbox'}</button>
      </form>
    </Modal>}
    {confirm&&item&&!sandbox&&<Modal close={()=>setConfirm(false)}>
      <ShieldCheck className="lime mb-3" size={36}/><h2>{member?'Verifikasi PIN':'Verifikasi email'}</h2>
      <p>{member?'Simulasikan konfirmasi menggunakan PIN reseller.':'OTP contoh untuk demo@example.com. Tidak ada email yang dikirim.'}</p>
      <Row name={p.name}>{item.name}</Row><Row name="Tujuan">{destination}</Row><Row name="Total">{rp(item.price)}</Row>
      <button className="btn w-full mt-4" onClick={()=>create({product:p.name,label:item.name,price:item.price,target:destination,
        token:p.group==='pln'?'0000 1234 5678 9012 3456':isVoucher?'DEMO-ABCD-1234':undefined
      })}>{member?'Simulasikan PIN & bayar':'Simulasikan OTP & lanjut'}</button>
    </Modal>}
  </>
}

export function Invoice({order:o,update}:{order:Order,update:(s:Order['status'])=>void}){
  const [now,setNow]=useState(Date.now)
  const [copied,copy]=useState('')
  const left=Math.max(Math.ceil((o.created+15*60000-now)/1000),0)
  useEffect(()=>{
    if(o.status!==pending)return
    if(!left){update('Kedaluwarsa');return}
    const interval=setInterval(()=>setNow(Date.now()),1000)
    return ()=>clearInterval(interval)
  },[o.status,left===0])
  async function copyText(value:string){
    try{await navigator.clipboard.writeText(value);copy('Berhasil disalin')}
    catch{copy('Pilih teks lalu salin secara manual.')}
  }
  const success=o.status==='Berhasil'
  return <div className="narrow box invoice">
    {success?<BadgeCheck size={44} className="lime"/>:<Clock3 className="lime" size={38}/>}
    <h2>{o.status}</h2>
    <p>{orderTime(o)} · Simulasi</p>
    <Row name="Invoice"><button onClick={()=>copyText(o.id)} className="flex items-center gap-2">{o.id} <Copy size={15}/></button></Row>
    <Row name={o.product}>{o.label}</Row>
    <Row name="Tujuan">{o.target}</Row>
    <Row name="Pembayaran">{o.member&&!o.deposit?'Saldo':'QRIS'}</Row>
    <Row name="Total">{rp(o.price)}</Row>
    {o.status===pending&&<>
      <div className="qr"><QrCode size={124}/><b>QRIS · DEMO</b></div>
      <p className="text-center">Sisa waktu <b className="lime">{Math.floor(left/60)}:{String(left%60).padStart(2,'0')}</b></p>
      <p className="notice"><Info size={18}/>QR contoh tidak bisa dibayar. Jangan transfer dana.</p>
      <button className="btn w-full" onClick={()=>update('Sedang diproses')}>Simulasikan pembayaran</button>
    </>}
    {o.status==='Sedang diproses'&&<p className="notice">Pembayaran diterima. Jangan bayar ulang.</p>}
    {o.status==='Kedaluwarsa'&&<p className="notice">QR sudah berakhir. Jika dana terpotong, hubungi bantuan sebelum memesan ulang.</p>}
    {success&&<>
      {o.token&&<div className="notice"><button onClick={()=>copyText(o.token!)}>{o.token} <Copy className="inline" size={15}/></button></div>}
      <button onClick={()=>window.print()} className="btn w-full mt-5"><Printer size={18}/>Cetak struk</button>
    </>}
    {o.status==='Dikembalikan'&&<p className="notice">Dana contoh telah dikembalikan ke {o.member?'saldo':'kanal pembayaran asal'}.</p>}
    <small role="status">{copied}</small>
    <div className="between mt-4 no-print"><a className="lime" href={o.member?'#akun':'#beranda'}>{o.member?'Ke akun':'Beranda'}</a><a href="#bantuan">Bantuan</a></div>
  </div>
}
