// Dashboard admin sungguhan. Semua aturan dan pemeriksaan ada di server (src/routes/admin.js).
import { useEffect, useState, type FormEvent } from 'react'
import { ChevronDown, Copy, Eye, EyeOff, ExternalLink, LoaderCircle, LockKeyhole, LogOut, MessageCircleMore, RefreshCw, Search, UserPlus, UserRoundX } from 'lucide-react'
import { admin, socials, type EarlyAccessAdmin, type FooterData, ApiError, type AdminProduct, type Dashboard } from './api'
import { rp } from './catalog'
import { wib } from './LiveInvoice'
import { Issues } from './LiveIssues'
import { TeamGate } from './Team'
import { Orders } from './LiveOrders'
import { useTask } from './PayForm'

/** Perkiraan biaya QRIS MeldaPay, dibaca dari sandbox pada 24 Desember 2026: 0,7% + Rp100, atau 0,8% di atas Rp100.000. */
const qrisFee=(price:number)=>Math.ceil(Math.max(price*0.007+100,price*0.008))
const digits=(value:string)=>value.replace(/\D/g,'')
const suppliers=[['','Semua'],['premiumkita','PremiumKita'],['vipayment','VIPayment']] as const

type Task=ReturnType<typeof useTask>
function Result({task,done}:{task:Task,done:string}){
  if(task.error)return <p className="notice alert" role="alert">{task.error}</p>
  return done?<small role="status" className="lime">{done}</small>:null
}
const Busy=({task,children}:{task:Task,children:string})=><button className="btn" disabled={task.busy}>{task.busy&&<LoaderCircle size={17} className="spin"/>}{children}</button>

function Login({enter}:{enter:()=>Promise<void>}){
  const [token,setToken]=useState('')
  const task=useTask()
  return <form className="narrow box pay" onSubmit={e=>{e.preventDefault();task.run(async()=>{await admin.login(token.trim());await enter()})}}>
    <LockKeyhole className="lime mb-3" size={32}/><h2>Masuk admin</h2>
    <label>Token admin<input type="password" required autoComplete="current-password" value={token} onChange={e=>setToken(e.target.value)}/></label>
    <small>Token ini adalah ADMIN_API_TOKEN di pengaturan server. Sesi berakhir setelah 8 jam.</small>
    {task.error&&<p className="notice alert" role="alert">{task.error}</p>}
    <div className="mt-4"><Busy task={task}>Masuk</Busy></div>
  </form>
}

function ContactCard({data,saved}:{data:Dashboard,saved:(d:Dashboard)=>void}){
  const [value,setValue]=useState(data.whatsapp?'0'+data.whatsapp.slice(2):'')
  const [done,setDone]=useState('')
  const task=useTask()
  function save(e:FormEvent){
    e.preventDefault()
    setDone('')
    task.run(async()=>{
      const next=await admin.saveWhatsapp(value)
      saved(next)
      setValue(next.whatsapp?'0'+next.whatsapp.slice(2):'')
      setDone(next.whatsapp?'Tersimpan. Kontak ini tampil di halaman Bantuan dan invoice.':'Kontak dihapus dari toko.')
    })
  }
  return <form className="box pay" onSubmit={save}>
    <h3>Kontak toko</h3>
    <label>Nomor WhatsApp<input inputMode="tel" autoComplete="tel" placeholder="081234567890" value={value} onChange={e=>setValue(e.target.value)}/></label>
    {!data.whatsapp&&<small className="warn">Belum diisi. Pembeli hanya melihat "Hubungi toko" tanpa nomor.</small>}
    <Result task={task} done={done}/>
    <div className="mt-4"><Busy task={task}>Simpan kontak</Busy></div>
  </form>
}

function ChatCard({data,saved}:{data:Dashboard,saved:(d:Dashboard)=>void}){
  const {chat}=data
  const [link,setLink]=useState(chat.link)
  const [enabled,setEnabled]=useState(chat.can_enable&&chat.enabled)
  const [done,setDone]=useState('')
  const task=useTask()
  const active=chat.can_enable&&chat.enabled
  function save(e:FormEvent){
    e.preventDefault()
    setDone('')
    task.run(async()=>{
      const next=await admin.saveChat(link.trim(),enabled)
      saved(next)
      setLink(next.chat.link)
      setEnabled(next.chat.enabled)
      setDone(next.chat.enabled?'Live chat aktif di toko.':next.chat.link?'Tautan tersimpan. Live chat masih nonaktif.':'Tautan dihapus. Live chat nonaktif.')
    })
  }
  return <form className="box pay chat-editor" aria-label="Pengaturan tawk.to" onSubmit={save}>
    <div className="between">
      <h3 className="flex items-center gap-2"><MessageCircleMore size={22} className="lime"/>Live chat tawk.to</h3>
      <span className={'tag'+(active?' lime':'')}>{active?'Aktif':'Nonaktif'}</span>
    </div>
    <p>Salin Direct Chat Link dari menu Administration → Chat Widget di
      {' '}<a className="lime" href="https://dashboard.tawk.to/" rel="noopener noreferrer" target="_blank">dashboard tawk.to <ExternalLink size={14} className="inline"/></a>.
      Balas pesan dari dashboard atau aplikasi tawk.to.</p>
    <label>Direct Chat Link
      <input type="url" placeholder="https://tawk.to/chat/…" autoComplete="off" spellCheck={false} maxLength={256}
        disabled={task.busy} required={enabled} value={link} onChange={e=>{
          setLink(e.target.value);setDone('')
          if(!e.target.value.trim())setEnabled(false)
        }}/>
    </label>
    <small>Gunakan tautan publik saja. Kosongkan dan simpan untuk menghapus tautan.</small>
    <label className="chat-switch"><input type="checkbox" checked={enabled} disabled={!chat.can_enable||!link.trim()||task.busy}
      onChange={e=>{setEnabled(e.target.checked);setDone('')}}/>Tampilkan chat di toko</label>
    {!chat.can_enable&&<small>Hanya bisa diaktifkan saat toko terbuka untuk pembeli dalam mode production.</small>}
    <Result task={task} done={done}/>
    <div className="mt-4"><Busy task={task}>Simpan pengaturan chat</Busy></div>
  </form>
}

function FooterCard({data,saved}:{data:Dashboard,saved:(d:Dashboard)=>void}){
  const [fields,setFields]=useState<FooterData>(data.footer??{})
  const [done,setDone]=useState('')
  const task=useTask()
  function save(e:FormEvent){
    e.preventDefault()
    setDone('')
    task.run(async()=>{
      const next=await admin.saveFooter(fields)
      setFields(next.footer)
      saved(next)
      setDone('Footer toko diperbarui.')
    })
  }
  return <form className="box pay footer-editor" onSubmit={save}>
    <h3>Footer toko</h3>
    <p>Email dan akun yang diisi akan terlihat oleh pembeli. Kosongkan kolom untuk menyembunyikannya.</p>
    <div className="footer-fields">
      {Object.entries({email:'Email bantuan',...socials}).map(([key,label])=>
        <label key={key}>{label}
          <input type={key==='email'?'email':'url'} maxLength={key==='email'?254:500}
            placeholder={key==='email'?'cs@contoh.id':key==='discord'?'https://discord.gg/undangan':'https://'+key+'.com/'+(key==='tiktok'?'@':'')+'namatoko'}
            value={fields[key as keyof FooterData]??''} disabled={task.busy}
            onChange={e=>{setDone('');setFields({...fields,[key]:e.target.value})}}/>
        </label>)}
    </div>
    <Result task={task} done={done}/>
    <div className="mt-4"><Busy task={task}>Simpan footer</Busy></div>
  </form>
}

function EarlyAccessCard({enabled}:{enabled:boolean}){
  const [list,setList]=useState<EarlyAccessAdmin|null>(null)
  const [label,setLabel]=useState('')
  const [inviteUrl,setInviteUrl]=useState('')
  const [copied,setCopied]=useState(false)
  const [loadError,setLoadError]=useState('')
  const task=useTask()
  async function reload(){
    try{setList(await admin.earlyAccess());setLoadError('')}
    catch(e){setLoadError((e as Error).message)}
  }
  useEffect(()=>{reload()},[])
  function create(e:FormEvent){
    e.preventDefault()
    setInviteUrl('')
    setCopied(false)
    task.run(async()=>{
      const invite=await admin.createEarlyAccessInvite(label.trim())
      setInviteUrl(`${location.origin}/#early-access/${invite.token}`)
      setLabel('')
      await reload()
    })
  }
  function copy(){
    task.run(async()=>{
      if(!inviteUrl||!navigator.clipboard)throw new Error('Pilih dan salin tautan undangan secara manual.')
      await navigator.clipboard.writeText(inviteUrl)
      setCopied(true)
    })
  }
  return <section className="box mt-6 early-access-admin">
    <h3>Early Access</h3>
    <p>Buat undangan sekali pakai. Setiap tester membuat akun dan kata sandinya sendiri. Jumlah akun mengikuti undangan yang dibuat admin.</p>
    {!enabled&&<p className="notice warn">Aktifkan EARLY_ACCESS_MODE di konfigurasi server sebelum membagikan undangan.</p>}
    <form className="flex flex-wrap gap-3 mt-4" onSubmit={create}>
      <label className="grow">Nama tester
        <input required minLength={2} maxLength={80} value={label} onChange={e=>setLabel(e.target.value)} placeholder="Contoh: Tester 1"/>
      </label>
      <button className="btn self-end" disabled={task.busy||!enabled}><UserPlus size={17}/>Buat undangan</button>
    </form>
    {inviteUrl&&<div className="invite-result mt-4">
      <label>Tautan undangan · berlaku 7 hari
        <input readOnly value={inviteUrl} onFocus={e=>e.currentTarget.select()}/>
      </label>
      <button className="soft mt-2" disabled={task.busy} onClick={copy}><Copy size={17}/>{copied?'Tersalin':'Salin tautan'}</button>
    </div>}
    {loadError&&<p className="notice alert" role="alert">{loadError}</p>}
    {task.error&&<p className="notice alert" role="alert">{task.error}</p>}
    {!list?<p role="status">Memuat akun tester…</p>:<>
      <h4 className="mt-5">Akun aktif ({list.accounts.length})</h4>
      {!list.accounts.length&&<small>Belum ada akun tester.</small>}
      {list.accounts.map(account=><div className="invite-row" key={account.id}>
        <span><b>{account.email}</b><small>Dibuat {wib(account.created_at)}</small></span>
        <button className="soft warn" aria-label={'Cabut akses '+account.email} onClick={()=>task.run(async()=>{
          await admin.removeEarlyAccessAccount(account.id);await reload()
        })}><UserRoundX size={17}/>Cabut akses</button>
      </div>)}
      <h4 className="mt-5">Undangan aktif ({list.invites.length})</h4>
      {!list.invites.length&&<small>Tidak ada undangan yang menunggu.</small>}
      {list.invites.map(invite=><div className="invite-row" key={invite.id}>
        <span><b>{invite.label}</b><small>Berlaku sampai {wib(invite.expires_at)}</small></span>
        <button className="soft warn" aria-label={'Cabut undangan '+invite.label} onClick={()=>task.run(async()=>{
          await admin.revokeEarlyAccessInvite(invite.id);await reload()
        })}><UserRoundX size={17}/>Cabut undangan</button>
      </div>)}
    </>}
  </section>
}

function PremiumCard({data,changed}:{data:Dashboard,changed:()=>Promise<void>}){
  const [value,setValue]=useState(String(data.premium_markup))
  const [done,setDone]=useState('')
  const task=useTask()
  const act=(job:()=>Promise<string>)=>{setDone('');task.run(async()=>{const text=await job();await changed();setDone(text)})}
  return <form className="box pay" onSubmit={e=>{e.preventDefault();act(async()=>{
    const {updated}=await admin.saveMarkup(Number(value))
    return `Margin ${rp(Number(value))} diterapkan ke ${updated} paket dan paket baru berikutnya.`
  })}}>
    <h3>Produk PremiumKita</h3>
    <p>{data.premium.sold} dari {data.premium.total} paket dijual.{data.premium.updated_at&&' Diperbarui '+wib(data.premium.updated_at)+'.'}</p>
    <label>Margin semua paket (Rp)<input inputMode="numeric" required value={value} onChange={e=>setValue(digits(e.target.value))}/></label>
    <small>Mengganti margin semua paket, termasuk yang sudah diatur satu per satu.</small>
    <small>E-book baru masuk sebagai Disembunyikan. Tampilkan dari daftar Produk setelah Anda memastikan bukunya boleh dijual.</small>
    {!data.premium_ready&&<small className="warn">ID dan kunci PremiumKita belum diisi di server.</small>}
    <Result task={task} done={done}/>
    <div className="flex flex-wrap gap-3 mt-4"><Busy task={task}>Terapkan margin</Busy>
      <button type="button" className="soft" disabled={task.busy||!data.premium_ready} onClick={()=>act(async()=>{
        const r=await admin.sync()
        return `${r.synced} paket tersedia, ${r.skipped} dilewati, ${r.hidden} habis.`
      })}><RefreshCw size={17}/>Perbarui stok</button></div>
  </form>
}

function VipaymentCard({data,changed}:{data:Dashboard,changed:()=>Promise<void>}){
  const [done,setDone]=useState('')
  const task=useTask()
  const act=(job:()=>Promise<string>)=>{setDone('');task.run(async()=>{const text=await job();await changed();setDone(text)})}
  return <section className="box pay">
    <h3>Katalog VIPayment</h3>
    <p>Perbarui katalog prabayar dan game dari pemasok.</p>
    {!data.vipayment_ready&&<small className="warn">VIPAYMENT_API_ID dan VIPAYMENT_API_KEY belum diisi di server.</small>}
    <Result task={task} done={done}/>
    <div className="mt-4"><button type="button" className="soft" disabled={task.busy||!data.vipayment_ready} onClick={()=>act(async()=>{
        const result=await admin.syncVipayment()
        return `${result.synced} produk diperbarui, ${result.hidden} tidak tersedia.`
      })}><RefreshCw size={17}/>Sinkronkan VIPayment</button></div>
  </section>
}

function ProductRow({item,saved}:{item:AdminProduct,saved:(p:AdminProduct)=>void}){
  const [value,setValue]=useState(String(item.markup_price))
  const task=useTask()
  useEffect(()=>setValue(String(item.markup_price)),[item.markup_price])
  const save=(change:{markup_price?:number,shop_active?:boolean})=>task.run(async()=>saved(await admin.saveProduct(item.buyer_sku_code,change)))
  const bill=item.product_type==='postpaid'
  const price=item.base_price+Number(value)
  const left=Number(value)-qrisFee(price)
  const edited=value!==''&&Number(value)!==item.markup_price
  return <form className="admin-row" aria-label={item.product_name} onSubmit={e=>{e.preventDefault();save({markup_price:Number(value)})}}>
    <div><b>{item.product_name}</b><small>{item.brand} · {item.available?'Tersedia':'Habis atau gangguan'}{!bill&&' · Modal '+rp(item.base_price)}</small></div>
    <div className="pay"><small aria-hidden="true">Margin (Rp)</small><input aria-label={'Margin '+item.product_name} inputMode="numeric" required value={value} onChange={e=>setValue(digits(e.target.value))}/></div>
    <div>{bill?<small>Ditambahkan ke tagihan</small>:<><b>{rp(price)}</b><small className={left<0?'warn':''}>{left<0?'Rugi '+rp(-left):'Sisa '+rp(left)} setelah QRIS</small></>}</div>
    <div className="flex gap-2 justify-end">{edited&&<button className="btn" disabled={task.busy}>Simpan</button>}
      <button type="button" className={item.shop_active?'soft':'soft warn'} disabled={task.busy} aria-pressed={item.shop_active} onClick={()=>save({shop_active:!item.shop_active})}>
        {item.shop_active?<><Eye size={17}/>Tampil</>:<><EyeOff size={17}/>Disembunyikan</>}</button></div>
    {task.error&&<p className="notice alert" role="alert">{task.error}</p>}
  </form>
}

function Products({version,changed}:{version:number,changed:()=>void}){
  const [search,setSearch]=useState('')
  const [supplier,setSupplier]=useState('')
  const [list,setList]=useState<{total:number,items:AdminProduct[]}|null>(null)
  const task=useTask()
  const categories=new Map<string,AdminProduct[]>()
  for(const item of list?.items??[]){
    const category=item.category||'Lainnya'
    const items=categories.get(category)??[]
    items.push(item)
    categories.set(category,items)
  }
  useEffect(()=>{
    let alive=true
    // Jeda singkat supaya tidak meminta data pada setiap ketikan
    const timer=setTimeout(()=>{admin.products({search,supplier}).then(r=>{if(alive)setList(r)}).catch(()=>{if(alive)setList({total:0,items:[]})})},250)
    return ()=>{alive=false;clearTimeout(timer)}
  },[search,supplier,version])
  const more=()=>task.run(async()=>{
    const next=await admin.products({search,supplier,offset:String(list!.items.length)})
    setList({total:next.total,items:[...list!.items,...next.items]})
  })
  return <section className="box mt-6">
    <h3>Produk</h3><p>Harga jual adalah modal ditambah margin. Produk yang disembunyikan tidak bisa dibeli.</p>
    <div className="tabs">{suppliers.map(([id,name])=><button key={id} aria-pressed={supplier===id} onClick={()=>setSupplier(id)}>{name}</button>)}</div>
    <label className="search"><Search size={19}/><input type="search" aria-label="Cari produk admin" placeholder="Cari nama atau merek…" value={search} onChange={e=>setSearch(e.target.value)}/></label>
    {!list?<p role="status">Memuat produk…</p>:!list.items.length?<p>Tidak ada produk yang cocok.</p>:
      [...categories].map(([category,items])=><details className="admin-category" key={category}>
        <summary><span><b>{category}</b><small>{items.length} produk ditampilkan</small></span><ChevronDown size={18}/></summary>
        <div>{items.map(p=><ProductRow key={p.buyer_sku_code} item={p} saved={next=>{
          setList(l=>l&&{...l,items:l.items.map(i=>i.buyer_sku_code===next.buyer_sku_code?next:i)})
          changed()
        }}/>)}</div>
      </details>)}
    {task.error&&<p className="notice alert" role="alert">{task.error}</p>}
    {!!list&&list.items.length<list.total&&<button className="soft w-full mt-4" disabled={task.busy} onClick={more}>Tampilkan lagi ({list.total-list.items.length})</button>}
  </section>
}

export function LiveAdmin({changed}:{changed:()=>void}){
  return <TeamGate legacy={<StoreAdmin changed={changed}/>} store={<StoreAdmin changed={changed} team/>}
    products={<Products version={0} changed={changed}/>}/>
}

function StoreAdmin({changed,team=false}:{changed:()=>void,team?:boolean}){
  const [data,setData]=useState<Dashboard|null>(null)
  const [error,setError]=useState<ApiError|null>(null)
  const [version,setVersion]=useState(0)
  const [issues,setIssues]=useState(0)
  async function load(){
    try{setData(await admin.dashboard());setError(null)}
    catch(e){setData(null);setError(e as ApiError)}
  }
  useEffect(()=>{load()},[])
  if(error?.status===401)return team?<p>Sesi berakhir. Muat ulang halaman.</p>:<Login enter={load}/>
  if(error)return <div className="narrow box"><h2>Dashboard belum bisa dibuka</h2><p>{error.message}</p><button className="btn mt-5" onClick={load}><RefreshCw size={17}/>Coba lagi</button></div>
  if(!data)return <div className="narrow box" role="status">Memuat dashboard…</div>
  // Toko di tab yang sama ikut memakai harga dan kontak terbaru
  const refresh=async()=>{setData(await admin.dashboard());changed()}
  return <>
    <div className="between mb-6"><div><h2>Dashboard Admin</h2>{data.mode!=='production'&&<p>Mode uji. Pembayaran memakai sandbox MeldaPay, dan tidak ada produk sungguhan yang dikirim.</p>}</div>
      {!team&&<button className="soft" onClick={()=>admin.logout().finally(load)}><LogOut size={17}/>Keluar</button>}</div>
    {!data.payment_ready&&<p className="notice alert mb-6"><span>Pembayaran belum aktif. Isi MELDAPAY_API_KEY di server dengan {data.mode==='production'?'kunci asli MeldaPay':'kunci uji MeldaPay (SBX_)'}.</span></p>}
    {data.payment_ready&&data.payment_error&&<p className="notice alert mb-6"><span>Tagihan terakhir gagal dibuat. {data.payment_error}</span></p>}
    <Issues key={issues}/>
    <div className="admin-cards">
      <ContactCard data={data} saved={d=>{setData(d);changed()}}/>
      <PremiumCard data={data} changed={async()=>{await refresh();setVersion(v=>v+1)}}/>
      <VipaymentCard data={data} changed={refresh}/>
    </div>
    <ChatCard data={data} saved={d=>{setData(d);changed()}}/>
    <FooterCard data={data} saved={d=>{setData(d);changed()}}/>
    <EarlyAccessCard enabled={data.early_access_enabled}/>
    {!team&&<Orders approved={()=>setIssues(n=>n+1)}/>}
    <Products version={version} changed={()=>{refresh().catch(()=>{})}}/>
  </>
}
