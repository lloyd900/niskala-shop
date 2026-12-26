// Pencarian pesanan di dashboard admin, dan persetujuan pengembalian dana untuk pesanan yang tercatat berhasil.
import { useEffect, useState, type FormEvent } from 'react'
import { LoaderCircle, Search } from 'lucide-react'
import { admin, call, type AdminOrder } from './api'
import { rp } from './catalog'
import { wib } from './LiveInvoice'
import { useTask } from './PayForm'

const statuses:Record<AdminOrder['status'],string>={
  unpaid:'Belum dibayar',pending:'Diproses',processing:'Diproses',success:'Berhasil',failed:'Gagal',refunded:'Dana dikembalikan'
}

function OrderRow({order,approved,requestOnly}:{order:AdminOrder,approved:()=>void,requestOnly:boolean}){
  const [open,setOpen]=useState(false)
  const [amount,setAmount]=useState(String(order.amount))
  const [note,setNote]=useState('')
  const task=useTask()
  const save=(e:FormEvent)=>{e.preventDefault();task.run(async()=>{
    if(requestOnly)await call('/team/requests',{ref_id:order.ref_id,amount:Number(amount),note},true)
    else await admin.approveRefund(order.ref_id,Number(amount),note)
    approved()
  })}
  return <article className="issue" aria-label={'Pesanan '+order.ref_id}>
    <div className="between"><div><b>{order.product_name}</b><small>{order.ref_id} · {order.customer_no}</small></div>
      <div className="text-right"><b>{rp(order.amount)}</b><small className={order.status==='failed'?'warn':''}>{statuses[order.status]}</small></div></div>
    <small>{order.paid_at?'Dibayar '+wib(order.paid_at):'Dibuat '+wib(order.created_at)}{order.payment_ref&&' · '+order.payment_ref}</small>
    {order.is_open&&<small className="warn">Ada di daftar Pesanan bermasalah.</small>}
    {order.can_refund&&!open&&<button type="button" className="soft mt-3" onClick={()=>setOpen(true)}>{requestOnly?'Ajukan refund':'Setujui pengembalian dana'}</button>}
    {open&&<form className="pay" onSubmit={save}>
      <label>Jumlah (Rp)<input required inputMode="numeric" value={amount} onChange={e=>setAmount(e.target.value.replace(/\D/g,''))}/></label>
      <label>Alasan<input required autoFocus minLength={3} maxLength={300} value={note} onChange={e=>setNote(e.target.value)}/></label>
      <small>{requestOnly?'Pengajuan memerlukan persetujuan pemeriksa lain.':'Pembeli akan diminta mengisi rekening di invoice. Belum ada uang yang dikirim.'}</small>
      {task.error&&<p className="notice alert" role="alert">{task.error}</p>}
      <div className="flex flex-wrap gap-3 mt-4"><button className="btn" disabled={task.busy}>{task.busy&&<LoaderCircle size={17} className="spin"/>}{requestOnly?'Kirim pengajuan':'Setujui'}</button>
        <button type="button" className="soft" disabled={task.busy} onClick={()=>setOpen(false)}>Batal</button></div>
    </form>}
  </article>
}

export function Orders({approved,requestOnly=false,exact=false}:{approved:()=>void,requestOnly?:boolean,exact?:boolean}){
  const [search,setSearch]=useState('')
  const [version,setVersion]=useState(0)
  const [list,setList]=useState<{total:number,items:AdminOrder[]}|null>(null)
  const [saved,setSaved]=useState('')
  const task=useTask()
  useEffect(()=>{
    let alive=true
    // Jeda singkat supaya tidak meminta data pada setiap ketikan
    const timer=setTimeout(()=>{admin.orders(search).then(r=>{if(alive)setList(r)}).catch(()=>{if(alive)setList({total:0,items:[]})})},250)
    return ()=>{alive=false;clearTimeout(timer)}
  },[search,version])
  const more=()=>task.run(async()=>{
    const next=await admin.orders(search,list!.items.length)
    setList({total:next.total,items:[...list!.items,...next.items]})
  })
  return <section className="box mt-6" aria-label="Cari pesanan">
    <h3>Pesanan</h3><p>{exact?'Ketik nomor invoice lengkap. Nomor tujuan disamarkan.':'Cari saat pembeli menghubungi toko. Tanpa kata kunci, yang tampil adalah pesanan terbaru yang sudah dibayar.'}</p>
    <label className="search"><Search size={19}/><input type="search" aria-label="Cari pesanan" placeholder={exact?'Nomor invoice lengkap':'Nomor invoice, tujuan, atau ID pembayaran...'} value={search} onChange={e=>setSearch(e.target.value)}/></label>
    {saved&&<small role="status" className="lime">{saved}</small>}
    {!list?<p role="status">Memuat pesanan…</p>:!list.items.length?<p>Tidak ada pesanan yang cocok.</p>:
      list.items.map(o=><OrderRow requestOnly={requestOnly} key={o.ref_id+o.can_refund} order={o} approved={()=>{
        setSaved(o.ref_id+(requestOnly?' menunggu persetujuan di menu Refund.':': pengembalian disetujui. Lanjutkan di Pesanan bermasalah.'))
        setVersion(v=>v+1)
        approved()
      }}/>)}
    {task.error&&<p className="notice alert" role="alert">{task.error}</p>}
    {!!list&&list.items.length<list.total&&<button className="soft w-full mt-4" disabled={task.busy} onClick={more}>Tampilkan lagi ({list.total-list.items.length})</button>}
  </section>
}
