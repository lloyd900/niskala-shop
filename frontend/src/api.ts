// Penghubung ke backend Hono. Hanya dipakai bila halaman dibuka dari server toko.

/** Berkas lokal dan halaman uji (meta niskala-test) tetap memakai simulasi dan tidak memanggil API. */
export const live=location.protocol.startsWith('http')&&!document.querySelector('meta[name="niskala-test"]')

/** Kontak layanan pelanggan, diisi admin lewat dashboard. */
export type Contact={label:string,href:string}

export type ApiProduct={
  buyer_sku_code:string, product_name:string, category:string, brand:string,
  product_type:'prepaid'|'postpaid', sell_price:string, description:string|null, available:boolean
}
export type Tx={
  ref_id:string, buyer_sku_code:string, product_name?:string, category?:string, brand?:string,
  product_type:'prepaid'|'postpaid', customer_no:string, customer_name:string|null, sell_price:string,
  status:'unpaid'|'pending'|'processing'|'success'|'failed'|'refunded', sn:string|null,
  payment_method:'direct'|'wallet', provider_message:string|null, paid_at:string|null, created_at:string, updated_at:string,
  payment?:{qr:string, expires_at:string, test_page?:string}|null
  refund?:Refund|null
}
/** due: dana yang masih harus dikembalikan. target: rekening tujuan yang disamarkan. */
export type Refund={
  due:number, target:string|null, sent_at:string|null,
  done:{amount:number, target:string|null, note:string, created_at:string}[]
}
export type RefundTarget={bank:string, account:string, holder:string}
export type Payment={paid:true}|{paid:false, qr:string, expires_at:string}

export class ApiError extends Error{
  constructor(message:string, readonly status=0){super(message)}
}

const broken='Toko sedang gangguan. Coba lagi sebentar.'
// Beberapa rute meneruskan pesan error apa adanya. Yang teknis tidak berguna bagi pembeli.
const technical=/vipayment|premiumkita|fetch|timeout|aborted|connect|ENOTFOUND|\.env|JSON|relation|column|undefined/i

let skew=0
/** Jam server, supaya hitung mundur tetap benar walau jam perangkat salah. */
export const serverNow=()=>Date.now()+skew

export async function call<T>(path:string,body?:object,raw=false,method?:string):Promise<T>{
  let res:Response
  let json:{ok?:boolean,data:T,error?:string}|null
  try{
    res=await fetch('/api'+path,{
      method:method??(body?'POST':'GET'),
      headers:body?{'Content-Type':'application/json'}:undefined,
      body:body&&JSON.stringify(body),
      // Lebih lama dari batas tunggu server ke pemasok
      signal:AbortSignal.timeout(60_000)
    })
    json=await res.json().catch(()=>null)
  }catch{
    throw new ApiError('Koneksi terputus. Periksa internetmu, lalu coba lagi.')
  }
  const date=Date.parse(res.headers.get('date')??'')
  if(date)skew=date-Date.now()
  if(res.ok&&json?.ok)return json.data
  const message=json?.error
  // Admin perlu melihat penyebab sebenarnya, pembeli tidak
  const hide=!raw&&(res.status===500||technical.test(message??''))
  throw new ApiError(!message||hide?broken:message,res.status)
}

export const getProducts=(filter:{type?:string,category?:string,search?:string,offset?:number})=>{
  const query=new URLSearchParams()
  Object.entries(filter).forEach(([key,value])=>{if(value!==undefined)query.set(key,String(value))})
  return call<ApiProduct[]>('/products?'+query)
}
export const getOrder=(ref:string)=>call<Tx>('/orders/'+encodeURIComponent(ref))
export const createOrder=(sku:string,customerNo:string,ref:string)=>
  call<Tx>('/orders/prepaid',{buyer_sku_code:sku,customer_no:customerNo,ref_id:ref,payment_method:'direct'})
export const startPayment=(ref:string)=>
  call<Payment>('/orders/'+encodeURIComponent(ref)+'/payment',{})
export const sendRefundTarget=(ref:string,target:RefundTarget)=>
  call('/orders/'+encodeURIComponent(ref)+'/refund',target)

export const socials={discord:'Discord',facebook:'Facebook',x:'X',tiktok:'TikTok',instagram:'Instagram'}
export type Social=keyof typeof socials
export type FooterData=Partial<Record<Social|'email',string>>
export const getContact=()=>call<{support:Contact|null,footer:FooterData,chat_url:string|null}>('/shop')

export type Dashboard={
  chat:{link:string, enabled:boolean, can_enable:boolean},
  footer:FooterData,
  early_access_enabled:boolean,
  whatsapp:string|null, premium_markup:number, premium_ready:boolean, mode:string,
  vipayment_ready:boolean,
  payment_ready:boolean, payment_error:string|null,
  premium:{total:number, sold:number, updated_at:string|null}
}
export type AdminProduct={
  buyer_sku_code:string, product_name:string, brand:string, category:string, product_type:'prepaid'|'postpaid',
  supplier:string, base_price:number, markup_price:number, shop_active:boolean, available:boolean
}
export type IssueAction='refunded'|'delivered'|'dismissed'
export type Issue={
  type:'order'|'payment', id:string, ref_id:string, kind:'refund'|'approved'|'extra'|'conflict'|'unsure'|'waiting'|'check', actions:IssueAction[],
  product_name:string, customer_no:string, customer_name:string|null, amount:number, reason:string|null,
  payment_ref:string|null, livemode:boolean|null, review_at:string, next_check_at:string|null,
  target:RefundTarget&{sent_at:string}|null, version:string
}
export type AdminOrder={
  ref_id:string, product_name:string, customer_no:string, status:Tx['status'], amount:number,
  created_at:string, paid_at:string|null, payment_ref:string|null, is_open:boolean, can_refund:boolean
}
export type Resolution={id:number, ref_id:string, action:IssueAction, amount:number, note:string, target:string|null, created_at:string, product_name:string}
/** Dijaga cookie sesi admin di server. */
export const admin={
  login:(token:string)=>call('/admin/login',{token},true),
  logout:()=>call('/admin/logout',{},true),
  dashboard:()=>call<Dashboard>('/admin/dashboard',undefined,true),
  saveChat:(link:string,enabled:boolean)=>call<Dashboard>('/admin/chat',{link,enabled},true),
  saveFooter:(data:FooterData)=>call<Dashboard>('/admin/footer',data,true),
  earlyAccess:()=>call<EarlyAccessAdmin>('/admin/early-access',undefined,true),
  createEarlyAccessInvite:(label:string)=>call<EarlyAccessInvite>('/admin/early-access/invites',{label},true),
  removeEarlyAccessAccount:(id:number)=>call('/admin/early-access/accounts/'+id,undefined,true,'DELETE'),
  revokeEarlyAccessInvite:(id:number)=>call('/admin/early-access/invites/'+id,undefined,true,'DELETE'),
  saveWhatsapp:(whatsapp:string)=>call<Dashboard>('/admin/whatsapp',{whatsapp},true),
  saveMarkup:(markup_price:number)=>call<{updated:number}>('/admin/premium/markup',{markup_price},true),
  sync:()=>call<{synced:number,skipped:number,hidden:number}>('/admin/premium/sync',{},true),
  syncVipayment:()=>call<{synced:number,hidden:number,prepaidCount:number,gameCount:number}>('/admin/vipayment/sync',{},true),
  products:(filter:Record<string,string>)=>call<{total:number,items:AdminProduct[]}>('/admin/products?'+new URLSearchParams(filter),undefined,true),
  issues:(offset:number)=>call<{total:number,items:Issue[]}>('/admin/issues?offset='+offset,undefined,true),
  resolutions:(offset:number)=>call<{total:number,items:Resolution[]}>('/admin/issues?done=1&offset='+offset,undefined,true),
  /** seen membuat server menolak keputusan bila keadaan pesanan sudah berubah. */
  settle:({type,id,version}:Issue,action:IssueAction,note:string)=>call('/admin/issues',{type,id,action,note,seen:version},true),
  orders:(search:string,offset=0)=>call<{total:number,items:AdminOrder[]}>('/admin/orders?'+new URLSearchParams({search,offset:String(offset)}),undefined,true),
  approveRefund:(ref_id:string,amount:number,note:string)=>call('/admin/refunds',{ref_id,amount,note},true),
  resetTarget:(ref_id:string)=>call('/admin/refunds/reset',{ref_id},true),
  saveProduct:(sku:string,change:{markup_price?:number,shop_active?:boolean})=>call<AdminProduct>('/admin/products',{sku,...change},true),
}

export type EarlyAccessUser={
  id:number|null,name:string,email:string|null,phone:string|null,
  role:'user'|'reseller'|'admin'|'mod'|'owner'|'developer'|'finance',
  early_access:boolean,admin_session?:boolean
}
export type AccountTransaction={
  ref_id:string,buyer_sku_code:string,product_name:string,customer_no:string,amount:number,
  payment_method:'wallet'|'direct',status:Tx['status'],created_at:string,paid_at:string|null
}
export type WalletMutation={
  ref_id:string,type:'deposit'|'debit'|'refund',amount:number,balance_after:number,
  description:string|null,created_at:string
}
export type AccountSummary={
  account:EarlyAccessUser,balance:number,transactions:AccountTransaction[],wallet_mutations:WalletMutation[]
}
export const account={
  register:(name:string,email:string,password:string)=>call<EarlyAccessUser>('/account/register',{name,email,password},true),
  login:(email:string,password:string)=>call<EarlyAccessUser>('/account/login',{email,password},true),
  me:()=>call<EarlyAccessUser>('/account/me',undefined,true),
  logout:()=>call('/account/logout',{},true),
  summary:()=>call<AccountSummary>('/account/summary',undefined,true),
  changeEmail:(currentPassword:string,email:string)=>call<EarlyAccessUser>('/account/email',{currentPassword,email},true),
  changePassword:(currentPassword:string,newPassword:string)=>call<EarlyAccessUser>('/account/password',{currentPassword,newPassword},true),
}
export type EarlyAccessInvite={id:number,label:string,expires_at:string,token?:string}
export type EarlyAccessAdmin={
  accounts:Array<{id:number,email:string,created_at:string}>,
  invites:Array<EarlyAccessInvite&{created_at:string}>
}
export const earlyAccess={
  status:()=>call<{enabled:boolean,ready?:boolean,accounts?:number,invites?:number}>('/early-access/status'),
  me:()=>call<EarlyAccessUser>('/early-access/me',undefined,true),
  login:(email:string,password:string)=>call<EarlyAccessUser>('/early-access/login',{email,password},true),
  register:(invite:string,email:string,password:string)=>call<EarlyAccessUser>('/early-access/register',{invite,email,password},true),
  logout:()=>call('/early-access/logout',{},true),
}

/** Status toko yang juga dipakai untuk menonaktifkan belanja pada deployment admin-only. */
export const getShopStatus=async()=>{
  const response=await fetch('/api/health')
  if(!response.ok)throw new ApiError('Status toko tidak dapat dimuat.',response.status)
  const status=await response.json()
  return {testing:status.app_mode!=='production',adminOnly:status.admin_only===true,earlyAccess:status.early_access===true}
}

/** Nomor pesanan dibuat di browser, sehingga percobaan ulang setelah koneksi putus memakai pesanan yang sama. */
export function newRef(){
  // Bukan randomUUID, karena itu tidak ada di alamat http selain localhost
  const random=[...crypto.getRandomValues(new Uint8Array(6))].map(n=>n.toString(16).padStart(2,'0')).join('')
  return ('PRE-'+Date.now().toString(36)+'-'+random).toUpperCase()
}

// Daftar nomor invoice di browser ini. Isinya tetap diambil dari server, yang memeriksa cookie pemesan.
type Saved={ref:string, until?:string}
const KEY='niskala-invoice'
export function savedOrders():Saved[]{
  try{
    const list=JSON.parse(localStorage.getItem(KEY)||'[]')
    return Array.isArray(list)?list.filter(o=>typeof o?.ref==='string'):[]
  }catch{return []}
}
const store=(list:Saved[])=>{try{localStorage.setItem(KEY,JSON.stringify(list.slice(0,30)))}catch{/* penyimpanan ditutup browser */}}
/** until: batas bayar tagihan terakhir, untuk membedakan "belum ditagih" dari "tagihan berakhir". */
export function remember(ref:string,until?:string){
  const list=savedOrders()
  const known=list.find(o=>o.ref===ref)
  if(known&&(!until||known.until===until))return
  store([{ref,until:until??known?.until},...list.filter(o=>o.ref!==ref)])
}
export const forget=(ref:string)=>store(savedOrders().filter(o=>o.ref!==ref))

/** QR ditampilkan di invoice. */
export function openInvoice(ref:string,payment:Payment){
  remember(ref,payment.paid?undefined:payment.expires_at)
  location.hash='invoice/'+ref
}
