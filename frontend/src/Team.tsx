import {useEffect,useState,type ReactNode} from 'react'
import {Activity, BadgeCheck, ChevronRight, CircleDollarSign, ClipboardList, Headphones, LockKeyhole, LogOut, RefreshCw, Search, UsersRound} from 'lucide-react'
import {ApiError,call} from './api'
import {rp} from './catalog'
import {wib} from './LiveInvoice'
import {useTask} from './PayForm'
import {Orders} from './LiveOrders'

const labels={owner:'Owner',admin:'Admin',mod:'Customer Service',finance:'Finance',developer:'Developer',reseller:'Reseller',user:'Pelanggan'}
type Role=keyof typeof labels
const descriptions:Record<Role,string>={
  owner:'Mengelola toko, tim, akses dan keputusan keuangan.',
  admin:'Kelola produk dan harga, lihat pesanan, ajukan refund.',
  mod:'Cari invoice lengkap dengan tujuan disamarkan dan ajukan refund.',
  finance:'Lihat laporan dan pesanan, tinjau pengajuan refund dari orang lain.',
  developer:'Pantau antrean dan log teknis tanpa data pelanggan.',
  reseller:'Harga khusus sesuai diskon toko dan batas margin produk.',
  user:'Belanja dan kelola akun sendiri. Semua hak staf dicabut.'
}
type Person={id:string,name:string,email:string,role:Role,version:number,ready:boolean,early_access:boolean,expires_at:string|null}
type Panel={actor:{id:string,role:Role,name:string},report?:{paid:number,sales:number,margin:number,refunded:number},
  controls?:{paused:boolean,request:string|null,discount:number},
  adjustments?:{id:string,customer:string,name:string,delta:number,balance_before:number,note:string,decision:string|null}[],
  health?:{pending:number},events?:{id:string,created_at:string,author:string,role:Role,action:string,target:string}[],
  requests?:{id:string,requester:string,author:string,ref_id:string,note:string,amount:number,created_at:string}[]}
const team=<T,>(path:string,body?:object)=>call<T>('/team/'+path,body,true)
function Problem({message}:{message:string}){return message?<p className="notice alert" role="alert">{message}</p>:null}

function Auth({setup,enter}:{setup:boolean,enter:()=>void}){
  const [mode,setMode]=useState(setup?'owner':'login')
  const [credentials,setCredentials]=useState<Record<string,string>>({})
  const task=useTask()
  const owner=mode==='owner'
  const field=(label:string,key:string,type='password')=><label>{label}<input required type={type} value={credentials[key]||''}
    autoComplete={key==='email'?'username':key==='password'?(owner?'new-password':'current-password'):'off'}
    onChange={e=>setCredentials({...credentials,[key]:e.target.value})}/></label>
  return <form className="narrow box pay team" onSubmit={e=>{e.preventDefault();task.run(async()=>{
    await team('login',{...credentials,bootstrap:owner,create:owner})
    enter()
  })}}>
    <LockKeyhole className="lime" size={30}/><h2>{owner?'Aktifkan Owner':'Akses tim'}</h2>
      {!setup&&<div className="tabs">{[['login','Masuk'],['invite','Aktivasi staf']].map(([id,text])=>
        <button key={id} type="button" aria-pressed={mode===id} disabled={task.busy} onClick={()=>{setMode(id);setCredentials({})}}>{text}</button>)}</div>}
      {owner&&<><p>Gunakan akun milikmu sendiri. Email baru akan membuat akun Owner. Jika email sudah terdaftar, gunakan kata sandi akun itu. Setelah aktivasi, login token ditutup.</p>{field('Token aktivasi Owner','token')}</>}
      {field('Email tim','email','email')}{field('Kata sandi','password')}
      {owner&&<small>Untuk akun baru gunakan minimal 8 karakter, huruf kapital, angka dan simbol.</small>}
      {mode==='invite'&&field('Kode undangan Owner','invite')}
    <Problem message={task.error}/>
    <div className="flex gap-2 mt-4"><button className="btn" disabled={task.busy}>{owner?'Aktifkan Owner':mode==='login'?'Masuk ke dashboard':'Aktivasi staf'}<ChevronRight size={17}/></button></div>
  </form>
}

function Directory({refresh}:{refresh:()=>void}){
  const [search,filter]=useState('')
  const [offset,page]=useState(0)
  const [list,setList]=useState<{total:number,items:Person[]}>()
  const [person,pick]=useState<Person>()
  const [role,select]=useState<Role>('user')
  const [notice,notify]=useState('')
  const [invite,setInvite]=useState('')
  const [version,reload]=useState(0)
  const [error,fail]=useState('')
  const task=useTask()
  useEffect(()=>{
    let current=true
    const timer=setTimeout(()=>team<typeof list>('users?search='+encodeURIComponent(search)+'&offset='+offset)
      .then(v=>{if(current){setList(v);fail('')}}).catch(e=>{if(current)fail(e.message)}),220)
    return ()=>{current=false;clearTimeout(timer)}
  },[search,offset,version])
  function act(action:'assign'|'reset'|'logout'|'tester'){
    if(!person)return
    const target=action==='assign'?role:person.role
    const what=action==='tester'?(person.early_access?'Cabut Early Access':'Beri Early Access'):action==='logout'?'Cabut semua sesi':action==='reset'?'Reset akses dan undang ulang':'Ubah peran menjadi '+labels[target]
    if(!window.confirm(what+' untuk '+person.email+'? Semua sesi akun ini akan berakhir.'))return
    task.run(async()=>{
      const result=await team<{invite?:string}>('users',{action,id:person.id,version:person.version,role:target})
      setInvite(result.invite||'');notify(what+' · '+person.email);pick(undefined);reload(n=>n+1);refresh()
    })
  }
  return <section className="box team">
    <h3>Manajemen Pengguna & Hak Akses</h3>
    <p>Verifikasi identitas sebelum memberi akses. Akun staf masuk dengan email dan password. Izin Early Access dikelola terpisah.</p>
    {notice&&<div className="team-action"><b className="lime" role="status">{notice}</b>
      {invite&&<><p>Sampaikan kode sekali pakai ini secara pribadi. Berlaku 24 jam untuk aktivasi staf di #admin.</p><code>{invite}</code></>}
      <button className="soft" onClick={()=>{notify('');setInvite('')}}>Tutup</button></div>}
    <label className="search"><Search size={18}/><input type="search" placeholder="Nama, email, atau ID akun" aria-label="Cari pengguna" value={search}
      onChange={e=>{filter(e.target.value);page(0);pick(undefined)}}/></label>
    <Problem message={error||task.error}/>
    {!list?<p>Memuat akun…</p>:<><small>{list.total} akun ditemukan</small>
      {list.items.map(p=><article key={p.id} className="team-item">
        <div className="team-line"><div><b>{p.name}</b><small>#{p.id} · {p.email}</small></div>
          <span><b>{labels[p.role]}</b><small>{p.expires_at?Date.parse(p.expires_at)>Date.now()?'Menunggu aktivasi':'Undangan habis':p.early_access?'Early Access':'Akun biasa'}</small></span>
          {p.role==='owner'?<BadgeCheck aria-label="Owner dilindungi" className="lime"/>:
          <button className="soft" disabled={task.busy||!!invite} onClick={()=>{pick(person?.id===p.id?undefined:p);select(p.role)}}>{person?.id===p.id?'Batal':'Kelola'}</button>}
        </div>
        {person?.id===p.id&&<div className="team-action">
          <label>Peran akun<select value={role} onChange={e=>select(e.target.value as Role)}>
            {(Object.keys(labels) as Role[]).filter(k=>k!=='owner').map(k=><option key={k} value={k}>{labels[k]}</option>)}</select></label>
          <p>{descriptions[role]}</p>
          {!p.ready&&<small className="warn">Akun ini belum memiliki kata sandi.</small>}
          <div className="flex flex-wrap gap-2"><button className="btn" disabled={task.busy||role===p.role} onClick={()=>act('assign')}>Simpan peran</button>
            <button className="soft" disabled={task.busy} onClick={()=>act('logout')}>Cabut sesi</button>
            {!['user','reseller'].includes(p.role)&&<button className="soft" disabled={task.busy} onClick={()=>act('tester')}>{p.early_access?'Cabut':'Beri'} Early Access</button>}
            {!['user','reseller'].includes(p.role)&&<button className="soft warn" disabled={task.busy} onClick={()=>act('reset')}>Reset akses & undang ulang</button>}</div>
        </div>}
      </article>)}
      <div className="flex gap-3 mt-4">{offset>0&&<button className="soft" onClick={()=>page(offset-25)}>Sebelumnya</button>}
        {offset+25<list.total&&<button className="soft" onClick={()=>page(offset+25)}>Berikutnya</button>}</div>
    </>}
  </section>
}

function Controls({data,refresh}:{data:Panel,refresh:()=>void}){
  const current=data.controls!
  const task=useTask()
  const [amount,setAmount]=useState(String(current.discount))
  const [note,setNote]=useState('')
  const [message,notify]=useState('')
  const save=(body:object)=>task.run(async()=>{
    notify('')
    await team('settings',body)
    notify('Perubahan tersimpan.')
    refresh()
  })
  return <div className="box team pay">
    <h3>{current.paused?'Pesanan baru dijeda':'Toko menerima pesanan'}</h3>
    <p>Jeda hanya menutup pembuatan pesanan baru. Invoice, pembayaran yang sudah dimulai dan pemeriksaan transaksi tetap berjalan.</p>
    {current.request&&<div className="team-action"><b>Usulan Developer</b><p>{current.request}</p></div>}
    {data.actor.role==='owner'?<>
      <div className="flex flex-wrap gap-2 mt-4">
        <button className="soft" disabled={task.busy} onClick={()=>{
          if(window.confirm(current.paused?'Buka kembali pemesanan?':'Jeda pemesanan baru?'))save({action:'pause',value:!current.paused})
        }}>{current.paused?'Buka pemesanan':'Jeda pemesanan'}</button>
        {current.request&&<button className="soft" disabled={task.busy} onClick={()=>save({action:'pause',value:current.paused})}>Tolak usulan</button>}
      </div>
      <h3 className="mt-6">Harga reseller</h3>
      <label>Potongan per produk (Rp)<input inputMode="numeric" value={amount} onChange={e=>setAmount(e.target.value.replace(/\D/g,''))}/></label>
      <small>Berlaku untuk pesanan baru. Diskon dibatasi agar margin minimum tetap terjaga. Isi 0 untuk menonaktifkan.</small>
      <button className="btn mt-4" disabled={!amount||task.busy} onClick={()=>save({action:'discount',value:Number(amount)})}>Simpan diskon</button>
    </>:<>
      <label>Usulan pemeliharaan<input value={note} maxLength={300} onChange={e=>setNote(e.target.value)}/></label>
      <button className="btn mt-4" disabled={task.busy||note.trim().length<3} onClick={()=>save({action:'request',note})}>Kirim ke Owner</button>
    </>}
    <Problem message={task.error}/><p role="status" className="lime">{message}</p>
  </div>
}

function Balances({data,refresh}:{data:Panel,refresh:()=>void}){
  const task=useTask()
  const [saved,notify]=useState('')
  return <section className="box team"><h3>Koreksi saldo</h3>
    <p>Finance mengajukan perubahan saldo internal. Owner memeriksa dan menyetujui. Tidak ada transfer ke rekening bank.</p>
    {data.actor.role==='finance'&&<form className="pay" onSubmit={e=>{
      e.preventDefault()
      const form=e.currentTarget
      const input=new FormData(form)
      task.run(async()=>{
        await team('adjustments',{customer:input.get('id'),delta:Number(input.get('amount'))*Number(input.get('direction')),note:input.get('note')})
        form.reset();notify('Pengajuan menunggu persetujuan Owner.');refresh()
      })
    }}>
      <label>ID pelanggan<input name="id" inputMode="numeric" required pattern="[1-9][0-9]*"/></label>
      <label>Jenis koreksi<select className="block p-2" name="direction"><option value="1">Tambah saldo</option><option value="-1">Kurangi saldo</option></select></label>
      <label>Jumlah (Rp)<input name="amount" required inputMode="numeric" pattern="[1-9][0-9]*"/></label>
      <label>Alasan dan referensi bukti<input name="note" minLength={3} maxLength={300} required/></label>
      <button className="btn mt-4" disabled={task.busy}>Ajukan koreksi</button>
    </form>}
    <Problem message={task.error}/><p className="lime" role="status">{saved}</p>
    {!data.adjustments?.length&&<small>Belum ada pengajuan.</small>}
    {data.adjustments?.map(a=><article className="team-item" key={a.id}>
      <b>#{a.customer} · {a.name}</b><p>{rp(a.balance_before)} → {rp(a.balance_before+a.delta)} · {a.note}</p>
      {a.decision?<small>{a.decision==='approved'?'Disetujui':'Ditolak'}</small>:data.actor.role==='owner'?
        <div className="flex gap-2">{['approved','rejected'].map(decision=>{
          const text=decision==='approved'?'Setujui':'Tolak'
          return <button className="soft" key={decision} disabled={task.busy} onClick={()=>{
            if(window.confirm(text+' perubahan saldo '+a.name+' menjadi '+rp(a.balance_before+a.delta)+'?'))task.run(async()=>{
              await team('adjustments/review',{id:a.id,decision});notify('Keputusan tersimpan.');refresh()
            })
          }}>{text}</button>
        })}</div>:<small>Menunggu Owner</small>}
    </article>)}
  </section>
}

function Password(){
  const task=useTask()
  return <form className="box pay narrow" onSubmit={e=>{
    e.preventDefault()
    const form=new FormData(e.currentTarget)
    task.run(async()=>{await team('password',Object.fromEntries(form));location.reload()})
  }}>
    <h3>Ubah kata sandi tim</h3><p>Semua sesi akun ini akan berakhir. Masuk kembali dengan kata sandi baru.</p>
    <label>Kata sandi saat ini<input required name="currentPassword" type="password" autoComplete="current-password"/></label>
    <label>Kata sandi baru<input required minLength={8} maxLength={128} name="newPassword" type="password" autoComplete="new-password"/></label>
    <Problem message={task.error}/><button className="btn mt-4" disabled={task.busy}>Simpan dan keluar</button>
  </form>
}

function Refunds({data,refresh}:{data:Panel,refresh:()=>void}){
  const task=useTask()
  const [notice,setNotice]=useState('')
  return <section className="box team"><h3>Persetujuan refund</h3>
    <p>Pengaju tidak dapat menyetujui pengajuan sendiri. Setelah disetujui, pembeli mengisi rekening di invoice. Owner mencatat transfer manual di Pesanan bermasalah.</p>
    <Problem message={task.error}/>{notice&&<p role="status" className="lime">{notice}</p>}
    {!data.requests?.length&&<small>Tidak ada pengajuan tertunda.</small>}
    {data.requests?.map(r=><div className="team-item" key={r.id}>
      <div className="between"><b>{r.ref_id}</b><b>{rp(r.amount)}</b></div><small>{r.author} · {wib(r.created_at)}</small><p>{r.note}</p>
      {r.requester===data.actor.id?<small>Menunggu pemeriksa lain</small>:['finance','owner'].includes(data.actor.role)&&
        <div className="flex gap-2">{['approved','rejected'].map(decision=>{
          const text=decision==='approved'?'Setujui':'Tolak'
          return <button key={decision} className={decision==='approved'?'btn':'soft'} disabled={task.busy} onClick={()=>{
            if(window.confirm(text+' pengembalian '+rp(r.amount)+' untuk '+r.ref_id+'?'))task.run(async()=>{
              await team('review',{id:r.id,decision});setNotice(r.ref_id+(decision==='approved'?' disetujui. Dana belum dikirim.':' ditolak.'));refresh()
            })
          }}>{text}</button>
        })}</div>}
    </div>)}
  </section>
}

export function TeamGate({legacy,store,products}:{legacy:ReactNode,store:ReactNode,products:ReactNode}){
  const [status,setStatus]=useState<{setup:boolean,legacy:boolean}>()
  const [data,setData]=useState<Panel>()
  const [tab,go]=useState('')
  const [error,fail]=useState('')
  const [version,setVersion]=useState(0)
  async function load(){
    try{
      fail('')
      const status=await team<{setup:boolean,legacy:boolean}>('status')
      setStatus(status)
      if(status.setup)return
      const panel=await team<Panel>('overview')
      setData(panel)
    }catch(e){
      setData(undefined)
      if(!(e instanceof ApiError&&e.status===401))fail((e as Error).message)
    }
  }
  useEffect(()=>{load()},[])
  if(error)return <section className="box narrow"><Problem message={error}/><button className="soft" onClick={load}>Coba lagi</button></section>
  if(!status)return <p role="status">Memuat akses tim…</p>
  if(!data)return <><Auth setup={status.setup} enter={()=>{go('');load()}}/>{status.legacy&&<div className="mt-6">{legacy}</div>}</>
  const {actor,report,events,health}=data
  const owner=actor.role==='owner',mod=actor.role==='mod',dev=actor.role==='developer'
  const tabs=[
    {key:'shop',name:'Toko',icon:ClipboardList,on:owner},
    {key:'users',name:'Pengguna & akses',icon:UsersRound,on:owner},
    {key:'orders',name:mod?'Layanan pelanggan':'Pesanan',icon:Headphones,on:!dev},
    {key:'products',name:'Produk',icon:ClipboardList,on:actor.role==='admin'},
    {key:'refunds',name:'Refund ('+(data.requests?.length||0)+')',icon:CircleDollarSign,on:!dev},
    {key:'events',name:dev?'Log teknis':'Aktivitas',icon:Activity,on:!!events},
    {key:'controls',name:'Operasional',icon:Activity,on:!!data.controls},
    {key:'balance',name:'Saldo',icon:CircleDollarSign,on:!!data.adjustments},
    {key:'password',name:'Keamanan',icon:LockKeyhole,on:true}
  ].filter(t=>t.on)
  const active=tab||tabs[0].key
  const refresh=()=>{setVersion(v=>v+1);load()}
  return <div className="team-shell">
    <div className="team-head"><div><small className="lime">{labels[actor.role]} · Login password</small><h2>{actor.name}</h2><p>{descriptions[actor.role]}</p></div>
      <div className="flex gap-2"><button className="soft" aria-label="Perbarui dashboard" onClick={refresh}><RefreshCw size={18}/></button>
      <button className="soft" onClick={async()=>{try{await team('logout',{});location.reload()}catch(e){fail((e as Error).message)}}}><LogOut size={17}/>Keluar</button></div></div>
    {report&&<><div className="team-stats">{[['Pesanan dibayar',report.paid],['Nilai pesanan dibayar',rp(report.sales)],['Margin kotor sukses',rp(report.margin)],['Refund tercatat',rp(report.refunded)]].map(([name,value])=>
      <article key={name} className="box"><small>{name}</small><b>{value}</b></article>)}</div>
      <small>Seluruh periode · Margin belum dikurangi biaya pembayaran dan refund.</small></>}
    <nav className="tabs team-tabs" aria-label="Menu tim">{tabs.map(t=><button key={t.key} aria-pressed={active===t.key} onClick={()=>{go(t.key);load()}}><t.icon size={16}/>{t.name}</button>)}</nav>
    {active==='shop'&&owner&&<div key={version}>{store}</div>}
    {active==='users'&&owner&&<Directory refresh={load}/>}
    {active==='balance'&&data.adjustments&&<Balances data={data} refresh={load}/>}
    {active==='controls'&&data.controls&&<Controls data={data} refresh={load}/>}
    {active==='password'&&<Password/>}
    {active==='orders'&&!dev&&<>{['mod','admin','owner'].includes(actor.role)&&<a className="soft" href="https://dashboard.tawk.to/" target="_blank" rel="noopener noreferrer"><Headphones size={17}/>Buka tawk.to</a>}
      <Orders key={version} requestOnly exact={mod} approved={load}/></>}
    {active==='products'&&actor.role==='admin'&&products}
    {active==='refunds'&&!dev&&<Refunds data={data} refresh={refresh}/>}
    {active==='events'&&events&&<section className="box team"><h3>{dev?'Log teknis':'Aktivitas tim'}</h3>
      <p>{health?.pending} pesanan dalam antrean · 100 kejadian terakhir</p>
      {!events.length&&<small>Belum ada kejadian.</small>}
      {events.map(e=><div className="team-item" key={e.id}><b>{e.action} {e.target}</b><small>{wib(e.created_at)} {e.author&&' · '+e.author+' · '+labels[e.role]}</small></div>)}</section>}
  </div>
}
