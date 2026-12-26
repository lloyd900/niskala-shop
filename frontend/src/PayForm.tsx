import { useRef, useState, type ReactNode } from 'react'
import { LoaderCircle, QrCode } from 'lucide-react'

/** Satu permintaan pada satu waktu: klik ganda diabaikan, dan kegagalan menjadi pesan di layar. */
export function useTask(){
  const running=useRef(false)
  const [busy,setBusy]=useState(false)
  const [error,setError]=useState('')
  async function run(job:()=>Promise<void>){
    if(running.current)return
    running.current=true
    setBusy(true)
    setError('')
    try{await job()}
    catch(e){setError((e as Error).message)}
    finally{running.current=false;setBusy(false)}
  }
  return {busy,error,run}
}

/** MeldaPay hanya membutuhkan jumlah tagihan, jadi nama dan kontak pembeli tidak diminta. */
export function PayForm({label,task,pay,children}:{label:string,task:ReturnType<typeof useTask>,pay:()=>Promise<void>,children?:ReactNode}){
  return <form className="pay" onSubmit={e=>{e.preventDefault();task.run(pay)}}>
    {children}
    {task.error&&<p className="notice alert" role="alert">{task.error}</p>}
    <button className="btn w-full mt-4" disabled={task.busy}>{task.busy?<><LoaderCircle size={18} className="spin"/>Menyiapkan QRIS…</>:<><QrCode size={18}/>{label}</>}</button>
  </form>
}
