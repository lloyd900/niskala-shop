import { ChatButton } from './TawkChat'
// Pemesanan sungguhan lewat API. Versi simulasi ada di Checkout.tsx.
import { useEffect, useRef, useState } from 'react'
import { ArrowRight, Check, ChevronRight, CircleCheck, Gem, Info, QrCode, ShieldCheck } from 'lucide-react'
import { ApiError, createOrder, newRef, openInvoice, remember, startPayment, type Tx } from './api'
import { Banner, rp, type Category, type Group, type Product, type Sku } from './catalog'
import { Modal, Row } from './Checkout'
import { PayForm, useTask } from './PayForm'
import { maskName } from './LiveInvoice'
import { loadSkus } from './products'

// Batas nominal QRIS. Lihat MIN_AMOUNT dan MAX_AMOUNT di src/services/paymentService.js.
const payable=(price:number)=>price>=1_000&&price<=10_000_000

type Field={type?:'email',max?:number,label:string,placeholder:string,pattern?:string,title?:string,digits?:boolean,intro:string}
const free={pattern:'\\S.{3,49}',title:'4–50 karakter'}
const email={type:'email' as const,max:80,label:'Email penerima',placeholder:'nama@email.com',pattern:'[^\\s@]+@[^\\s@]+\\.[^\\s@]+',title:'Contoh nama@email.com'}
const fields:Record<Category,Field>={
  ebook:{...email,intro:'Isi email, lalu pilih e-book. Isi pesanan muncul di invoice setelah pembayaran diterima.'},
  premium:{...email,intro:'Isi email, lalu pilih paket. Data akun muncul di invoice, atau undangan dikirim ke email ini, sesuai keterangan paket.'},
  pulsa:{label:'Nomor HP',placeholder:'08xxxxxxxxxx',pattern:'08[0-9]{8,11}',title:'10–13 angka, awali 08',digits:true,intro:'Periksa nomor dan operator sebelum memilih pulsa atau paket data.'},
  pln:{label:'Nomor meter atau ID pelanggan',placeholder:'Contoh 52101234567',pattern:'[0-9]{11,12}',title:'11–12 angka',digits:true,intro:'Masukkan nomor meter atau ID pelanggan. Token muncul di invoice setelah pembayaran diterima.'},
  game:{label:'ID Player',placeholder:'ID Player',...free,intro:'Masukkan ID pemain, pilih nominal, lalu periksa detail akun sebelum melanjutkan.'},
  voucher:{label:'Nomor HP atau ID tujuan',placeholder:'Sesuai keterangan produk',...free,intro:'Pilih nominal, lalu isi tujuan sesuai keterangan produk. Kode muncul di invoice setelah pembayaran diterima.'},
  emoney:{label:'Nomor HP atau nomor kartu',placeholder:'Nomor yang terdaftar',pattern:'[0-9]{8,20}',title:'8–20 angka',digits:true,intro:'Masukkan nomor yang terdaftar di dompet digital atau nomor kartu uang elektronikmu.'},
  social:{label:'ID akun',placeholder:'ID akun aplikasi',...free,intro:'Gunakan ID akun sesuai petunjuk aplikasi.'},
  tv:{label:'Nomor pelanggan TV',placeholder:'ID pelanggan atau nomor dekoder',...free,intro:'Periksa layanan dan nomor pelanggan pada dekoder atau kartu TV.'},
  international:{label:'Nomor tujuan',placeholder:'Sesuai format operator',pattern:'[+]?[0-9]{6,18}',intro:'Pilih operator dan periksa kode negara serta format nomor pada paket.'},
  lainnya:{label:'Nomor tujuan',placeholder:'Sesuai keterangan produk',...free,intro:'Pilih produk, lalu isi tujuan sesuai keterangannya.'},
}
/** Nomor yang ditempel dari kontak sering memakai +62, spasi atau tanda hubung. */
function clean(value:string,group:Category){
  if(!fields[group].digits)return value
  const plain=value.replace(/[\s.()-]/g,'')
  return group==='pulsa'?plain.replace(/^\+?62/,'0'):plain
}

export function LiveCheckout({product:p,groups,testing}:{product:Product,groups:Group[],testing:boolean}){
  const specificTarget=p.group==='premium'&&/^(getcontact|telegram|likee|meitu|tiktok|vision|resso|rcti|warp|avira|hma|wink|beautyplus)/i.test(p.brand||'')
  const field=specificTarget?{...fields.lainnya,label:'Nomor atau ID akun',intro:'Ikuti petunjuk paket untuk nomor, email, atau ID tujuan. Jangan masukkan kata sandi atau OTP.'}:fields[p.group]
  const premium=p.group==='premium'
  const ebook=p.group==='ebook'
  const choose=premium?'paket':ebook?'e-book':'nominal'
  const [skus,setSkus]=useState<Sku[]>(p.skus!)
  const [code,setCode]=useState('')
  const [tab,setTab]=useState('')
  const [find,setFind]=useState('')
  const [target,setTarget]=useState('')
  const [zone,setZone]=useState('')
  const [open,setOpen]=useState(false)
  // Pesanan yang sudah dibuat server untuk isian saat ini. Isian berubah berarti pesanan baru.
  const [order,setOrder]=useState<{key:string,tx:Tx}|null>(null)
  const intent=useRef({key:'',ref:''})
  const payment=useTask()

  async function refresh(){
    const latest=await loadSkus(p).catch(()=>null)
    // Bila gagal dimuat, harga lama tetap tampil. Server memastikannya lagi saat memesan.
    if(!latest)return
    setSkus(latest)
    if(code&&!latest.some(s=>s.code===code&&s.available&&payable(s.price))){setCode('');setOpen(false)}
  }
  useEffect(()=>{refresh()},[])

  const categories=[...new Set(skus.map(s=>s.category))].sort((a,b)=>Number(b==='Pulsa')-Number(a==='Pulsa'))
  const category=categories.includes(tab)?tab:categories[0]
  const listed=skus.filter(s=>s.category===category)
  const shown=listed.filter(s=>s.name.toLowerCase().includes(find.trim().toLowerCase()))
  const sku=skus.find(s=>s.code===code&&s.available&&payable(s.price))
    ??(skus.length===1&&skus[0].available&&payable(skus[0].price)?skus[0]:undefined)
  const customerNo=target.trim()+(p.zone?'|'+zone:'')
  const key=sku?.code+'|'+customerNo
  const tx=order?.key===key?order.tx:null
  const total=tx?Number(tx.sell_price):sku?.price
  const changed=tx&&sku&&Number(tx.sell_price)!==sku.price

  function submit(){
    setOpen(true)
  }
  async function placeOrder(){
    if(intent.current.key!==key)intent.current={key,ref:newRef()}
    try{return await createOrder(sku!.code,customerNo,intent.current.ref)}
    catch(error){
      // Jawaban pertama hilang sebelum cookie sesi tersimpan, jadi pesanan itu tidak lagi milik browser ini
      if(!/ref_id/.test((error as Error).message))throw error
      intent.current={key,ref:newRef()}
      return createOrder(sku!.code,customerNo,intent.current.ref)
    }
  }
  async function pay(){
    try{
      let current=tx
      if(!current){
        current=await placeOrder()
        setOrder({key,tx:current})
        // Harga naik sejak halaman dibuka. Tampilkan dulu dan minta persetujuan lagi.
        if(Number(current.sell_price)!==sku!.price)return
      }
      remember(current.ref_id)
      openInvoice(current.ref_id,await startPayment(current.ref_id))
    }catch(error){
      // Pesanan ini tidak bisa dibayar lagi. Percobaan berikutnya memakai pesanan dan harga baru.
      if(error instanceof ApiError&&/pesanan baru|tidak tersedia|gangguan$/i.test(error.message)&&error.status!==503){
        intent.current={key:'',ref:''}
        setOrder(null)
        await refresh()
      }
      throw error
    }
  }

  if(!skus.length)return <div className="narrow box empty"><Info size={36}/><h2>{p.name} sedang tidak tersedia</h2>
    <p>Produk ini sedang gangguan atau tidak dijual. Kamu belum dikenai biaya.</p><a className="btn" href="#beranda">Lihat produk lain</a></div>
  return <>
    <div className="crumb"><a href="#beranda">Beranda</a><ChevronRight size={15}/><a href={'#'+p.group}>{groups.find(g=>g.id===p.group)?.name}</a><ChevronRight size={15}/>{p.name}</div>
    <Banner product={p}/>
    <div className="intro"><h2>{p.name}</h2><p>{field.intro}</p></div>
    <form className="checkout" onSubmit={e=>{e.preventDefault();if(sku)submit()}}>
      <div className="box steps">
        <section>
          <h3>Masukkan {field.label}</h3>
          <div className="flex gap-3">
            <input aria-label={field.label} placeholder={field.placeholder} required pattern={field.pattern} title={field.title}
              type={field.type} inputMode={field.digits?'numeric':undefined} maxLength={field.max??50} autoComplete={field.type??'off'} value={target} onChange={e=>setTarget(clean(e.target.value,p.group))}/>
            {p.zone&&<input aria-label="ID Server" className="zone" inputMode="numeric" required pattern="[0-9]{3,6}" title="3–6 angka" placeholder="ID Server" value={zone} onChange={e=>setZone(e.target.value.trim())}/>}
          </div>
        </section>
        <section>
          <h3>{premium?'Pilih Paket':ebook?'Pilih E-Book':'Pilih Nominal'}</h3>
          {categories.length>1&&<div className="tabs mb-4">{categories.map(c=><button type="button" key={c} aria-pressed={c===category} onClick={()=>{setTab(c);setCode('')}}>{c}</button>)}</div>}
          {listed.length>18&&<input className="mb-4" type="search" aria-label="Saring pilihan" placeholder="Saring pilihan…" value={find} onChange={e=>setFind(e.target.value)}/>}
          <div className="options">{shown.map(s=>
            <button key={s.code} className="option" type="button" disabled={!s.available||!payable(s.price)} aria-pressed={sku?.code===s.code} onClick={()=>setCode(s.code)}>
              <span>{s.name}</span><b>{rp(s.price)}</b>{sku?.code===s.code&&<Check size={16}/>}
              {!s.available?<small>Stok habis / tidak tersedia</small>:!payable(s.price)&&<small>Di luar batas QRIS</small>}
            </button>)}</div>
          {!shown.length&&<p>Pilihan tidak ditemukan.</p>}
          {sku?.note&&<p className="notice"><Info size={18}/><span className="note">{sku.note}</span></p>}
          {premium&&!specificTarget&&<p className="notice"><Info size={18}/><span>Paket 1 bulan bisa aktif 15 sampai 30 hari menurut ketentuan penyedia. Sebagian paket dikerjakan admin, jadi tidak selalu langsung terkirim.</span></p>}
        </section>
        <section>
          <h3>Metode Pembayaran</h3>
          <div className="paymethod"><div className="flex items-center gap-3"><QrCode/><b>QRIS</b></div><CircleCheck size={21}/></div>
          <small>Kode QR muncul setelah konfirmasi. Bayar dengan aplikasi bank atau dompet digital yang mendukung QRIS.</small>
        </section>
      </div>
      <aside className="box summary">
        <h3>Ringkasan Pesanan</h3>
        <div className="basket"><Gem size={22}/><div><b>{p.name}</b><p>{sku?.name||'Pilih '+choose}</p></div></div>
        <Row name={field.label}>{target||'—'}</Row>
        {p.zone&&<Row name="ID Server">{zone||'—'}</Row>}
        <Row name="Pembayaran">QRIS</Row>
        <div className="total between">Total <b>{total!=null?rp(total):'—'}</b></div>
        {(!open&&payment.error)&&<p className="notice alert" role="alert">{payment.error}</p>}
        <button disabled={!sku} className="btn w-full">Konfirmasi Pesanan <ArrowRight size={18}/></button>
        <small>{'Periksa tujuan dengan teliti. Produk yang sudah terkirim mungkin tidak dapat dibatalkan.'}</small>
        <ChatButton/>
      </aside>
    </form>
    {open&&sku&&total!=null&&<Modal close={()=>setOpen(false)} locked={payment.busy}>
      <ShieldCheck className="lime mb-3" size={36}/><h2>{'Periksa pesanan'}</h2>
      <Row name={p.name}>{sku.name}</Row>
      <Row name={p.zone?'Nomor tujuan':field.label}>{customerNo}</Row>
      {tx?.customer_name&&<Row name="Nama pelanggan">{maskName(tx.customer_name)}</Row>}
      <Row name="Total">{rp(total)}</Row>
      {changed&&<p className="notice alert" role="alert">Harga berubah dari {rp(sku.price)} menjadi {rp(total)}. Lanjutkan hanya jika kamu setuju.</p>}
      <PayForm label={'Bayar '+rp(total)} task={payment} pay={pay}>
        {field.type&&<small>Email penerima diteruskan ke penyedia produk.</small>}
        <small>Setelah membayar, status dan bukti pesanan ada di menu Transaksi pada browser ini.{testing&&' Toko dalam mode uji: gunakan pembayaran uji, bukan uang nyata.'}</small>
        <small>Dengan membayar, kamu menyetujui <a className="lime" href="#syarat" target="_blank">Syarat Layanan</a> dan ketentuan <a className="lime" href="#pengembalian" target="_blank">Pengembalian Dana</a>.</small>
        {tx&&payment.error&&<small>Pesanan tersimpan sebagai <a className="lime" href={'#invoice/'+tx.ref_id}>{tx.ref_id}</a>. Kamu belum dikenai biaya.</small>}
      </PayForm>
    </Modal>}
  </>
}
