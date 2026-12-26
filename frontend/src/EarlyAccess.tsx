import { useState, type FormEvent } from 'react'
import { KeyRound, LoaderCircle, ShieldCheck } from 'lucide-react'
import { earlyAccess, type EarlyAccessUser } from './api'
import { useTask } from './PayForm'

export function EarlyAccess({invite,onLogin}:{invite?:string,onLogin:(user:EarlyAccessUser)=>void}){
  const [email,setEmail]=useState('')
  const [password,setPassword]=useState('')
  const task=useTask()
  const registering=Boolean(invite)
  function submit(event:FormEvent){
    event.preventDefault()
    task.run(async()=>{
      const account=registering
        ?await earlyAccess.register(invite!,email,password)
        :await earlyAccess.login(email,password)
      onLogin(account)
    })
  }
  return <div className="narrow box pay early-access">
    <ShieldCheck className="lime mb-3" size={34}/>
    <p className="tag">Early Access</p>
    <h2>{registering?'Buat akun tester':'Masuk ke Early Access'}</h2>
    <p>{registering
      ?'Undangan ini hanya bisa digunakan satu kali. Buat kata sandi pribadi untuk akun tester.'
      :'Akses terbatas untuk tester yang menerima undangan dari admin.'}</p>
    <form onSubmit={submit}>
      <label>Email tester
        <input type="email" required autoComplete="email" maxLength={254} value={email} onChange={e=>setEmail(e.target.value)}/>
      </label>
      <label>Kata sandi
        <input type="password" required minLength={registering?8:undefined} maxLength={128}
          pattern={registering?'(?=.*[A-Z])(?=.*[0-9])(?=.*[^A-Za-z0-9\\s]).{8,128}':undefined}
          title={registering?'Minimal 8 karakter, dengan huruf kapital, angka, dan simbol.':undefined}
          autoComplete={registering?'new-password':'current-password'} value={password} onChange={e=>setPassword(e.target.value)}/>
      </label>
      {registering&&<small>Gunakan minimal 8 karakter, dengan huruf kapital, angka, dan simbol.</small>}
      {task.error&&<p className="notice alert" role="alert">{task.error}</p>}
      <button className="btn w-full mt-5" disabled={task.busy}>
        {task.busy?<LoaderCircle size={17} className="spin"/>:<KeyRound size={17}/>}
        {registering?'Aktifkan akun':'Masuk'}
      </button>
    </form>
    {registering&&<p className="mt-4">Sudah punya akun? <a className="lime" href="#early-access">Masuk</a></p>}
  </div>
}
