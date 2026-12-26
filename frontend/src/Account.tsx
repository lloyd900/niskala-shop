import { useEffect, useState, type FormEvent } from 'react'
import { KeyRound, LoaderCircle, LogOut, UserRound } from 'lucide-react'
import { account, type AccountSummary, type EarlyAccessUser } from './api'
import { useTask } from './PayForm'

const money=(value:number)=>new Intl.NumberFormat('id-ID',{style:'currency',currency:'IDR',maximumFractionDigits:0}).format(value)
const statusLabel:Record<string,string>={unpaid:'Menunggu pembayaran',pending:'Menunggu',processing:'Diproses',success:'Berhasil',failed:'Gagal',refunded:'Dana dikembalikan'}

export function Account({register=false,onLogin}:{register?:boolean,onLogin:(user:EarlyAccessUser|null)=>void}){
  const [user,setUser]=useState<EarlyAccessUser|null>(null)
  const [summary,setSummary]=useState<AccountSummary|null>(null)
  const [name,setName]=useState('')
  const [email,setEmail]=useState('')
  const [password,setPassword]=useState('')
  const [emailPassword,setEmailPassword]=useState('')
  const [passwordCurrent,setPasswordCurrent]=useState('')
  const [newEmail,setNewEmail]=useState('')
  const [newPassword,setNewPassword]=useState('')
  const [notice,setNotice]=useState('')
  const [loadError,setLoadError]=useState('')
  const [loading,setLoading]=useState(true)
  const task=useTask()

  async function loadSummary(){
    const result=await account.summary()
    setSummary(result)
  }
  useEffect(()=>{
    let active=true
    account.me().then(async member=>{
      if(!active)return
      setUser(member)
      onLogin(member)
      if(member.id!==null){
        const result=await account.summary()
        if(active)setSummary(result)
      }
    }).catch(error=>{
      if((error as {status?:number}).status!==401){
        console.error('Data akun gagal dimuat.',error)
        if(active)setLoadError('Data akun tidak dapat dimuat. Coba muat ulang halaman.')
      }
    }).finally(()=>{if(active)setLoading(false)})
    return ()=>{active=false}
  },[])

  function submit(event:FormEvent){
    event.preventDefault()
    setNotice('')
    task.run(async()=>{
      const member=register
        ?await account.register(name,email,password)
        :await account.login(email,password)
      setUser(member)
      setPassword('')
      setNotice(register?'Akun berhasil dibuat.':'Berhasil masuk.')
      onLogin(member)
      if(member.id!==null)await loadSummary()
    })
  }
  function updateEmail(event:FormEvent){
    event.preventDefault()
    setNotice('')
    task.run(async()=>{
      const member=await account.changeEmail(emailPassword,newEmail)
      setUser(member)
      setEmailPassword('')
      setNewEmail('')
      setNotice('Email berhasil diperbarui.')
      await loadSummary()
    })
  }
  function updatePassword(event:FormEvent){
    event.preventDefault()
    setNotice('')
    task.run(async()=>{
      const member=await account.changePassword(passwordCurrent,newPassword)
      setUser(member)
      setPasswordCurrent('')
      setNewPassword('')
      setNotice('Kata sandi berhasil diperbarui.')
    })
  }
  async function logout(){
    await account.logout()
    setUser(null)
    setSummary(null)
    setNotice('Kamu sudah keluar.')
    onLogin(null)
  }

  if(loading)return <div className="narrow box" role="status">Memeriksa akun…</div>
  if(loadError&&!user)return <div className="narrow box" role="alert"><h2>Akun belum bisa dimuat</h2><p>{loadError}</p></div>
  if(!user)return <div className="narrow box pay">
    <UserRound className="lime mb-3" size={34}/>
    <p className="tag">Akun Niskala Shop</p>
    <h2>{register?'Buat akun':'Masuk ke akun'}</h2>
    <p>{register?'Daftar untuk melihat riwayat transaksi dan informasi akun.':'Masuk untuk mengatur akun, melihat saldo, dan memeriksa transaksi.'}</p>
    <form onSubmit={submit}>
      {register&&<label>Nama
        <input required minLength={2} maxLength={120} autoComplete="name" value={name} onChange={e=>setName(e.target.value)}/>
      </label>}
      <label>Email
        <input type="email" required maxLength={254} autoComplete="email" value={email} onChange={e=>setEmail(e.target.value)}/>
      </label>
      <label>Kata sandi
        <input type="password" required minLength={register?8:undefined} maxLength={128}
          pattern={register?'(?=.*[A-Z])(?=.*[0-9])(?=.*[^A-Za-z0-9\\s]).{8,128}':undefined}
          title={register?'Minimal 8 karakter, dengan huruf kapital, angka, dan simbol.':undefined}
          autoComplete={register?'new-password':'current-password'} value={password} onChange={e=>setPassword(e.target.value)}/>
      </label>
      {register&&<small>Gunakan minimal 8 karakter, dengan huruf kapital, angka, dan simbol.</small>}
      {task.error&&<p className="notice alert" role="alert">{task.error}</p>}
      <button className="btn w-full mt-5" disabled={task.busy}>
        {task.busy?<LoaderCircle size={17} className="spin"/>:<KeyRound size={17}/>}
        {register?'Buat akun':'Masuk'}
      </button>
    </form>
    <p className="mt-4">{register?'Sudah punya akun?':'Belum punya akun?'}{' '}
      <a className="lime" href={register?'#akun':'#daftar'}>{register?'Masuk':'Daftar'}</a>
    </p>
    {notice&&<p className="notice" role="status">{notice}</p>}
    <p className="mt-4"><a className="lime" href="#early-access">Masuk ke Early Access</a></p>
  </div>

  return <div className="narrow account-page">
    <section className="box">
      <div className="account-heading"><div><p className="tag">Akun Niskala Shop</p><h2>Halo, {user.name}</h2>
        <p>{user.email||'Sesi admin'} · {user.role}</p></div>
        {!user.admin_session&&<button className="soft" onClick={()=>logout().catch(error=>console.error('Keluar akun gagal.',error))}><LogOut size={17}/>Keluar</button>}
      </div>
      {user.admin_session?<p className="notice">Sesi admin aktif. <a className="lime" href="#admin">Buka dashboard admin</a></p>:<>
        <h3>Saldo</h3><p className="account-balance">{summary?money(summary.balance):'Saldo tidak dapat dimuat'}</p>
        <p>Saldo hanya dapat dilihat saat ini.</p>
      </>}
      {loadError&&<p className="notice alert" role="alert">{loadError}</p>}
      {notice&&<p className="notice" role="status">{notice}</p>}
    </section>
    {user.id!==null&&<section className="box pay account-settings">
      <h2>Pengaturan akun</h2>
      {task.error&&<p className="notice alert" role="alert">{task.error}</p>}
      <form onSubmit={updateEmail}>
        <h3>Ubah email</h3>
        <label>Email baru<input type="email" required maxLength={254} autoComplete="email" value={newEmail} onChange={e=>setNewEmail(e.target.value)}/></label>
        <label>Kata sandi saat ini<input type="password" required maxLength={128} autoComplete="current-password" value={emailPassword} onChange={e=>setEmailPassword(e.target.value)}/></label>
        <button className="btn mt-4" disabled={task.busy}>Simpan email</button>
      </form>
      <form onSubmit={updatePassword}>
        <h3>Ubah kata sandi</h3>
        <label>Kata sandi saat ini<input type="password" required maxLength={128} autoComplete="current-password" value={passwordCurrent} onChange={e=>setPasswordCurrent(e.target.value)}/></label>
        <label>Kata sandi baru
          <input type="password" required minLength={8} maxLength={128} pattern="(?=.*[A-Z])(?=.*[0-9])(?=.*[^A-Za-z0-9\\s]).{8,128}"
            title="Minimal 8 karakter, dengan huruf kapital, angka, dan simbol." autoComplete="new-password"
            value={newPassword} onChange={e=>setNewPassword(e.target.value)}/>
        </label>
        <small>Minimal 8 karakter, dengan huruf kapital, angka, dan simbol.</small>
        <button className="btn mt-4" disabled={task.busy}>Simpan kata sandi</button>
      </form>
    </section>}
    {summary&&<section className="box account-history">
      <h2>Riwayat transaksi</h2>
      {!summary.transactions.length?<p>Belum ada transaksi yang terhubung dengan akun ini.</p>:
        <div className="account-list">{summary.transactions.map(tx=><article key={tx.ref_id}>
          <div><strong>{tx.product_name}</strong><p>{tx.customer_no} · {new Date(tx.created_at).toLocaleString('id-ID')}</p>
            <small>{tx.ref_id} · {statusLabel[tx.status]??tx.status}</small></div>
          <strong>{money(tx.amount)}</strong>
          <a className="lime" href={'#invoice/'+encodeURIComponent(tx.ref_id)}>Lihat</a>
        </article>)}</div>}
    </section>}
    {summary&&<section className="box account-history">
      <h2>Riwayat saldo</h2>
      {!summary.wallet_mutations.length?<p>Belum ada perubahan saldo.</p>:
        <div className="account-list">{summary.wallet_mutations.map(item=><article key={item.ref_id+item.type}>
          <div><strong>{item.description||item.type}</strong><p>{new Date(item.created_at).toLocaleString('id-ID')}</p><small>{item.ref_id}</small></div>
          <strong>{money(item.amount)}</strong><span>{money(item.balance_after)}</span>
        </article>)}</div>}
    </section>}
  </div>
}
