// Pesanan bermasalah di dashboard admin. Jenis masalah dan pilihan yang boleh diambil ditentukan server.
import { useEffect, useState, type FormEvent } from 'react'
import { LoaderCircle, RefreshCw } from 'lucide-react'
import { admin, type Issue, type IssueAction, type Resolution } from './api'
import { rp } from './catalog'
import { Copyable, wib } from './LiveInvoice'
import { useTask } from './PayForm'

const kinds:Record<Issue['kind'],[title:string,text:string]>={
  refund:['Kembalikan dana','Sudah dibayar, tetapi produk gagal dikirim.'],
  approved:['Kembalikan dana','Pengembalian ini Anda setujui untuk pesanan yang tercatat berhasil.'],
  extra:['Kembalikan dana','Uang masuk, tetapi tidak dipakai untuk melunasi pesanan. Biasanya karena pembeli membayar dua kali.'],
  conflict:['Pastikan ke pemasok','Kabar dari pemasok bertentangan. Jangan kembalikan dana sebelum hasilnya pasti.'],
  unsure:['Pastikan ke pemasok','Hasilnya belum pasti dan pengecekan otomatis sudah berhenti. Lihat riwayat pesanan di akun pemasok.'],
  waiting:['Masih dicek otomatis','Belum pasti lebih dari 15 menit. Jangan kembalikan dana dulu, karena produk masih bisa terkirim.'],
  check:['Perlu diperiksa','Cocokkan dengan catatan di akun MeldaPay dan pemasok.'],
}
const actions:Record<IssueAction,{button:string,done:string,label:string,help:string}>={
  refunded:{button:'Dana sudah dikembalikan',done:'Dana dikembalikan',label:'Bukti pengembalian',
    help:'Isi tanggal dan nomor referensi transfer. Catatan ini terlihat oleh pembeli di invoice. Simpan setelah uang benar-benar terkirim, karena toko tidak mengirimnya otomatis.'},
  delivered:{button:'Produk sudah diterima',done:'Produk diterima',label:'Catatan pemeriksaan',
    help:'Invoice pembeli akan berubah menjadi "Berhasil". Tulis dari mana Anda memastikannya.'},
  dismissed:{button:'Selesai diperiksa',done:'Selesai diperiksa',label:'Catatan pemeriksaan',
    help:'Tulis hasil pemeriksaan Anda. Status pesanan tidak berubah.'},
}

/** Janji toko: paling lambat 1 hari kerja setelah rekening diisi. Hari libur nasional tidak diperhitungkan. */
function deadline(iso:string){
  const day=new Date(Date.parse(iso)+7*3_600_000)
  do day.setUTCDate(day.getUTCDate()+1); while([0,6].includes(day.getUTCDay()))
  return day.toLocaleDateString('id-ID',{weekday:'long',day:'numeric',month:'long',timeZone:'UTC'})
}

/** Rekening yang diisi pembeli di invoice. */
function Target({issue,reset}:{issue:Issue,reset:()=>void}){
  const {target}=issue
  if(!target)return <p className="notice">Pembeli belum mengisi rekening. Formulirnya ada di invoice pembeli.</p>
  return <><dl>
    <div><dt>Transfer ke</dt><dd>{target.bank}<br/><Copyable text={target.account}/>a.n. {target.holder}</dd></div>
    <div><dt>Paling lambat</dt><dd>{deadline(target.sent_at)}</dd></div>
  </dl><button type="button" className="soft mt-3" onClick={reset}>Rekening salah, minta isi ulang</button></>
}

function IssueRow({issue,settled}:{issue:Issue,settled:(text:string)=>Promise<void>}){
  const [action,setAction]=useState<IssueAction|null>(null)
  const [note,setNote]=useState('')
  const task=useTask()
  const [title,text]=kinds[issue.kind]
  const save=(e:FormEvent)=>{e.preventDefault();task.run(async()=>{
    await admin.settle(issue,action!,note)
    await settled(`${issue.ref_id}: ${actions[action!].done.toLowerCase()}. Tercatat.`)
  })}
  return <article className="issue" aria-label={issue.ref_id+' '+title}>
    <div className="between"><div><b className={issue.kind==='waiting'?'':'warn'}>{title}</b><small>{issue.product_name}</small></div><b>{rp(issue.amount)}</b></div>
    <p>{text}</p>
    {issue.livemode===false&&<p className="notice">Dibayar dengan uang uji, jadi tidak ada uang sungguhan yang perlu ditransfer.</p>}
    <dl>
      <div><dt>Invoice</dt><dd><Copyable text={issue.ref_id}/></dd></div>
      <div><dt>Tujuan</dt><dd>{issue.customer_no}{issue.customer_name&&' · '+issue.customer_name}</dd></div>
      {issue.payment_ref&&<div><dt>ID di MeldaPay</dt><dd><Copyable text={issue.payment_ref}/></dd></div>}
      {issue.reason&&<div><dt>Keterangan</dt><dd>{issue.reason}</dd></div>}
      <div><dt>{issue.kind==='waiting'?'Cek berikutnya':'Ditandai'}</dt><dd>{wib(issue.kind==='waiting'?issue.next_check_at!:issue.review_at)}</dd></div>
    </dl>
    {issue.actions.includes('refunded')&&<Target issue={issue} reset={()=>task.run(async()=>{
      await admin.resetTarget(issue.ref_id)
      await settled(`${issue.ref_id}: pembeli diminta mengisi rekening lagi.`)
    })}/>}
    {!action&&task.error&&<p className="notice alert" role="alert">{task.error}</p>}
    {!action&&!!issue.actions.length&&<div className="flex flex-wrap gap-3 mt-4">{issue.actions.map(a=><button key={a} className="soft" onClick={()=>setAction(a)}>{actions[a].button}</button>)}</div>}
    {action&&<form className="pay" onSubmit={save}>
      <label>{actions[action].label}<input required autoFocus minLength={3} maxLength={300} value={note} onChange={e=>setNote(e.target.value)}/></label>
      <small>{actions[action].help}</small>
      {task.error&&<p className="notice alert" role="alert">{task.error}</p>}
      <div className="flex flex-wrap gap-3 mt-4"><button className="btn" disabled={task.busy}>{task.busy&&<LoaderCircle size={17} className="spin"/>}Simpan: {actions[action].done.toLowerCase()}</button>
        <button type="button" className="soft" disabled={task.busy} onClick={()=>setAction(null)}>Batal</button></div>
    </form>}
  </article>
}

type List={total:number,issues:Issue[],past:Resolution[]}
export function Issues(){
  const [done,setDone]=useState(false)
  const [list,setList]=useState<List|null>(null)
  const [saved,setSaved]=useState('')
  const task=useTask()
  const read=async(past:boolean,offset=0):Promise<List>=>{
    if(past){const r=await admin.resolutions(offset);return {total:r.total,issues:[],past:r.items}}
    const r=await admin.issues(offset);return {total:r.total,issues:r.items,past:[]}
  }
  const load=(past:boolean)=>task.run(async()=>setList(await read(past)))
  const show=(past:boolean)=>{if(task.busy)return;setDone(past);setSaved('');setList(null);load(past)}
  useEffect(()=>{load(false)},[])
  const more=()=>task.run(async()=>{
    const next=await read(done,list!.issues.length+list!.past.length)
    setList({total:next.total,issues:[...list!.issues,...next.issues],past:[...list!.past,...next.past]})
  })
  const left=list?list.total-list.issues.length-list.past.length:0
  return <section className="box mb-6" aria-label="Pesanan bermasalah">
    <div className="between"><h3>Pesanan bermasalah{!done&&!!list?.total&&` (${list.total})`}</h3>
      <button className="soft" aria-label="Muat ulang pesanan bermasalah" disabled={task.busy} onClick={()=>show(done)}><RefreshCw size={17} className={task.busy?'spin':''}/></button></div>
    <div className="tabs"><button aria-pressed={!done} onClick={()=>show(false)}>Perlu ditangani</button><button aria-pressed={done} onClick={()=>show(true)}>Riwayat</button></div>
    {saved&&<small role="status" className="lime">{saved}</small>}
    {task.error&&<p className="notice alert" role="alert">{task.error}</p>}
    {!list&&!task.error&&<p role="status">Memuat pesanan…</p>}
    {list&&!list.total&&<p>{done?'Belum ada keputusan yang dicatat.':'Tidak ada pesanan yang perlu ditangani.'}</p>}
    {!!list?.issues.length&&list.issues.some(i=>i.actions.includes('refunded'))&&<p className="mb-4">Pembayaran QRIS tidak bisa ditarik kembali, jadi transfer sendiri ke rekening yang diisi pembeli, lalu catat buktinya di sini.</p>}
    {list?.issues.map(i=><IssueRow key={i.type+i.id+i.version} issue={i} settled={async text=>{setList(await read(false));setSaved(text)}}/>)}
    {list?.past.map(r=><div key={r.id} className="issue"><div className="between"><div><b>{actions[r.action].done}</b><small>{r.product_name} · {r.ref_id}</small></div><b>{rp(r.amount)}</b></div><p>{r.note}</p><small>{r.target&&r.target+' · '}{wib(r.created_at)}</small></div>)}
    {left>0&&<button className="soft w-full mt-4" disabled={task.busy} onClick={more}>Tampilkan lagi ({left})</button>}
  </section>
}
