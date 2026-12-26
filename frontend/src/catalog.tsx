import { Globe2, Tv, UsersRound, BookOpen, Gamepad2, LayoutGrid, MonitorPlay, Smartphone, TicketPercent, Wallet, Zap, type LucideIcon } from 'lucide-react'
import { logoOf } from './logos'
import home from './art/home.webp'
import pulsa from './art/pulsa.webp'
import voucher from './art/voucher.webp'
import game from './art/game.webp'

export const brand = 'Niskala Shop'
export const rp = (n: number) => 'Rp' + n.toLocaleString('id-ID')
export type Category = 'game'|'voucher'|'premium'|'ebook'|'pulsa'|'pln'|'emoney'|'lainnya'|'international'|'tv'|'social'
export type Group = {id:Category, name:string, icon:LucideIcon, desc:string}
export const groups:Group[] = [
  {id:'game', name:'Top Up Game', icon:Gamepad2, desc:'Pilih game favoritmu, lalu tentukan jumlah item yang ingin diisi.'},
  {id:'voucher', name:'Voucher & Hadiah', icon:TicketPercent, desc:'Voucher digital untuk aplikasi, film, dan hiburan favoritmu.'},
  {id:'pulsa', name:'Pulsa & Paket Data', icon:Smartphone, desc:'Isi ulang pulsa atau pilih paket data sesuai operator selulermu.'},
  {id:'pln', name:'Token PLN', icon:Zap, desc:'Beli token listrik prabayar dengan nomor meter atau ID pelanggan.'}
]
/** Kategori yang hanya muncul bila ada di katalog server. */
export const moreGroups:Group[] = [
  {id:'premium', name:'Aplikasi Premium', icon:MonitorPlay, desc:'Paket aplikasi berlangganan. Data akun muncul di invoice setelah pembayaran diterima.'},
  {id:'ebook', name:'E-Book', icon:BookOpen, desc:'Buku digital. Isi pesanan muncul di invoice setelah pembayaran diterima.'},
  {id:'emoney', name:'E-Wallet & Kartu', icon:Wallet, desc:'Isi saldo dompet digital atau uang elektronikmu.'},
  {id:'social',name:'Aplikasi Sosial',icon:UsersRound,desc:'Koin dan kredit aplikasi sosial.'},
  {id:'international',name:'Pulsa Internasional',icon:Globe2,desc:'Pilih operator sesuai negara tujuan.'},
  {id:'tv',name:'TV Berlangganan',icon:Tv,desc:'Paket dan isi ulang layanan televisi.'},
  {id:'lainnya', name:'Lainnya', icon:LayoutGrid, desc:'Produk digital lain yang tersedia di toko.'}
]
export type Sku = {code:string, name:string, category:string, price:number, available:boolean, note?:string}
export type Shop = {products:Product[], groups:Group[]}
export type Product = {
  id: string
  name: string
  group: Category
  /** Hanya untuk produk dari server */
  brand?: string
  art?: string
  skus?: Sku[]
  unit?: string
  zone?: boolean
  keywords?: string
}
type Item = [string, string, string?, boolean?, string?]
function list(group:Category, rows:Item[]): Product[] {
  return rows.map(([id,name,unit,zone,keywords])=>({id,name,group,unit,zone,keywords}))
}
export const catalog:Product[] = [
  ...list('game', [
    ['cod','Call of Duty','CP',false,'codm'],
    ['mlbb','Mobile Legends','Diamond',true,'ml bang bang'],
    ['pubg','PUBG Mobile','UC'],
    ['aov','Arena of Valor','Voucher'],
    ['ff','Free Fire','Diamond'],
    ['horizon','Horizon Forbidden West','Kredit'],
  ]),
  ...list('voucher', [
    ['play','Google Play'], ['disney','Disney+'], ['netflix','Netflix'],
    ['viu','Viu'], ['wetv','WeTV'], ['vidio','Vidio'],
  ]),
  ...list('pulsa', [
    ['xl','XL'], ['telkomsel','Telkomsel'], ['indosat','Indosat'], ['smartfren','Smartfren'], ['byu','by.U'], ['axis','AXIS'],
  ]),
  ...list('pln', [['token','Token PLN']]),
]
export const demoShop:Shop = {products:catalog, groups}

export function choices(p:Product, data:boolean, member:boolean) {
  const options = p.group==='game'
    ? [5,12,19,36,44,59,86,172,185,257,344,706].map((v,i)=>({
        name:v+' '+p.unit, price:[1700,3900,5800,10700,13000,17400,24900,48900,52900,72900,97500,198000][i]
      }))
    : p.group==='pulsa' && data
    ? [2,5,10,15,25,50].map((v,i)=>({name:v+' GB · '+(i<2?7:30)+' hari',price:[12500,22000,39000,53000,75000,110000][i]}))
    : (p.group==='pln'?[20000,50000,100000,200000,500000,1000000]:[5000,10000,20000,50000,100000,200000])
      .map(v=>({name:(p.group==='pulsa'?'Pulsa ':'')+rp(v),price:v+(p.group==='pln'?2500:p.group==='voucher'?1500:1000)}))
  return options.map(({name,price})=>({name,price:price-(member?Math.min(1000,Math.round(price*0.05)):0)}))
}

// Only the supplied illustrations are shown. Positions refer to the native WebP dimensions.
const sheets = {home:[home,3775],pulsa:[pulsa,1940],voucher:[voucher,2024],game:[game,2334]} as const
export function Art({source='home', rect, className=''}:{
  source?:keyof typeof sheets, rect:[number,number,number,number], className?:string
}){
  const [file,height]=sheets[source]
  const [x,y,w,h]=rect
  return <span aria-hidden="true" className={'art '+className} style={{
    aspectRatio:w+'/'+h, backgroundImage:'url('+file+')',
    backgroundSize:(1200/w*100)+'% '+(height/h*100)+'%',
    backgroundPosition:(x/(1200-w)*100)+'% '+(y/(height-h)*100)+'%'
  }}/>
}
export function Cover({product:p}:{product:Product}){
  const brand=p.brand??p.name
  const {key,src,edition,wordmark,portrait}=logoOf(p.group==='pulsa'&&/^smart$/i.test(brand)?'smartfren':brand)
  const Icon=[...groups,...moreGroups].find(g=>g.id===p.group)!.icon
  return <span aria-hidden="true" data-brand={key} className={'brand-art '+(wordmark?'wordmark':portrait?'portrait':'')}>
    {src?<img src={src} decoding="async" loading="lazy" alt=""/>:
      <span className="brand-type"><Icon size={32}/>{key!=='ebook'&&p.name}</span>}
    {edition&&<span className="edition">{edition}</span>}
  </span>
}
export function Banner({product:p}:{product:Product}){
  const art=p.art??p.id
  if(art==='mlbb')return <Art source="game" rect={[24,134,1174,309]} className="big-art"/>
  if(art==='play')return <Art source="voucher" rect={[25,134,1173,309]} className="big-art"/>
  return <div className={'product-banner '+p.group}>
    <div><small>{[...groups,...moreGroups].find(g=>g.id===p.group)?.name}</small><h1>{p.name}</h1></div>
    <div className="feature"><Cover product={p}/></div>
  </div>
}
export type Order = {
  id:string, product:string, label:string, price:number, target:string, member:boolean,
  status:'Menunggu pembayaran'|'Berhasil'|'Kedaluwarsa'|'Dikembalikan'|'Sedang diproses',
  created:number, deposit?:boolean, token?:string
}
export const pending = 'Menunggu pembayaran'
export const orderTime = (o:Order)=>new Date(o.created).toLocaleString('id-ID',{dateStyle:'medium',timeStyle:'short',timeZone:'Asia/Jakarta'})+' WIB'
