// Mengubah daftar SKU dari API menjadi kartu produk per merek.
import { groups, moreGroups, type Category, type Product, type Shop, type Sku } from './catalog'
import { getProducts, type ApiProduct } from './api'

// Batas baris GET /api/products. Lihat listActiveProducts di src/services/productService.js.
const LIMIT=250
// Kategori prabayar VIPayment, dipakai hanya bila katalog tidak muat dalam satu jawaban
const CATEGORIES=['Aplikasi Premium','E-Book','Pulsa','Data','PLN','Game','Games','Voucher','E-Money','Streaming','TV','Paket SMS & Telpon','Masa Aktif','Aktivasi Voucher','Aktivasi Perdana','Gas']
const GAME_SEARCHES=['Mobile Legends','Free Fire','PUBG','Call of Duty','Arena of Valor','Genshin Impact','Honor of Kings','Valorant','Roblox','Honkai']

const rules:[RegExp,Category][]=[
  [/^aplikasi premium$/i,'premium'],
  [/^e-?book$/i,'ebook'],
  [/voucher|streaming|\btv\b/i,'voucher'],
  [/pulsa|data|sms|masa aktif|perdana|esim|roaming/i,'pulsa'],
  [/pln/i,'pln'],
  [/e-?money|e-?wallet/i,'emoney'],
  [/game/i,'game'],
]
const premiumBrands=/alight motion|bstation|canva|capcut|amazon prime|netflix|spotify|youtube|prime video|disney|chatgpt|adobe|grammarly|viu|wetv|vidio|viki|zoom|duolingo|loklok|iqiyi|picsart|hbo|max vpn|crunchyroll/i
const voucherBrands=/google play|voucher|steam wallet|garena.*(shell|voucher)|alfamart|point blank|megaxus|zepetto|playstation|psn|razer gold/i
const pulsaBrands=/^telkomsel|^xl\b|^indosat|^axis|^smartfren|^by\.?u|^tri\b|pulsa|paket data/i
const emoneyBrands=/go ?pay|ovo|dana|link ?aja|shopee ?pay/i
type Listing=Pick<ApiProduct,'product_type'|'category'|'brand'>
const groupOf=(p:Listing):Category=>{
  const text=`${p.category} ${p.brand}`
  if(premiumBrands.test(text))return 'premium'
  if(voucherBrands.test(text))return 'voucher'
  if(pulsaBrands.test(text))return 'pulsa'
  if(emoneyBrands.test(text))return 'emoney'
  if(/mobile legends?|free fire|pubg|call of duty|arena of valor|genshin|honor of kings|valorant|roblox|honkai/i.test(text))return 'game'
  return rules.find(([r])=>r.test(text))?.[1]??'lainnya'
}
export const productId=(p:Listing)=>groupOf(p)+'-'+p.brand.toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'')

function toSku(p:ApiProduct):Sku{
  const note=p.description?.trim()
  const name=displaySkuName(p.brand,p.product_name)
  return {code:p.buyer_sku_code,name,category:p.category,price:Number(p.sell_price),note:note&&note!=='-'?note:undefined}
}

function displayBrandName(brand:string):string{
  const text=brand.trim()
  if(/^tri\b/i.test(text)) return 'Tri'
  if(/^go ?pay$/i.test(text)) return 'GoPay'
  if(/^dana$/i.test(text)) return 'DANA'
  if(/^linkaja$/i.test(text)) return 'LinkAja'
  if(/^ovo$/i.test(text)) return 'OVO'
  if(/^shopee ?pay$/i.test(text)) return 'ShopeePay'
  if(/^e-?book$/i.test(text)) return 'E-Book'
  if(/^point blank$/i.test(text)) return 'Point Blank (ID)'
  if(/^youtube$/i.test(text))return 'YouTube'
  if(/^youtube premium$/i.test(text))return 'YouTube Premium'
  if(/^mobile legends/i.test(text)){
    const region=text.match(/\(([^)]+)\)$/)?.[1] || text.match(/\b(Brazil|Global|Malaysia|Philippines|Russia|Singapore|Turkey)\s*$/i)?.[1]
    if(/mobile legends\s+[ab]\s*$/i.test(text)){const variant=text.match(/([ab])$/i)?.[1];return `Mobile Legends (${variant?.toUpperCase()})`}
    return region?`Mobile Legends (${region})`:text
  }
  if(/free fire/i.test(text)){
    const max=/\bmax\b/i.test(text)
    const region=text.match(/\(([^)]+)\)$/)?.[1] || text.match(/\b(Europe|Latam|Global)\s*$/i)?.[1]
    return `Free Fire${max?' Max':''}${region?` (${region})`:''}`
  }
  if(/arena breakout:\s*infinite/i.test(text)){
    const region=text.match(/\(([^)]+)\)$/)?.[1]
    return region?`Arena Breakout: Infinite (${region})`:'Arena Breakout: Infinite'
  }
  if(/pubg mobile/i.test(text)){
    const region=text.match(/\(([^)]+)\)$/)?.[1] || (/\bGLOBAL\b/i.test(text)?'GLOBAL':/\bID\b/i.test(text)?'ID':undefined)
    return region?`PUBG Mobile (${region})`:'PUBG Mobile'
  }
  if(/call of duty/i.test(text)){
    const region=text.match(/\(([^)]+)\)$/)?.[1]
    return region?`Call of Duty (${region})`:'Call of Duty'
  }
  return text
}

function displaySkuName(brand:string,productName:string):string{
  const brandName=displayBrandName(brand)
  const region=brandName.match(/\(([^)]+)\)$/)?.[1]?.trim()
  if(!region)return productName
  if(productName.includes(`(${region})`)||productName.endsWith(region))return productName
  return `${productName} — ${region}`
}
function toProducts(rows:ApiProduct[]):Product[]{
  const cards=new Map<string,Product>()
  for(const row of rows){
    const id=productId(row)
    let card=cards.get(id)
    if(!card){
      const group=groupOf(row)
      const name=displayBrandName(row.brand)
      const mlbb=/^mobile legends?\b/i.test(row.brand)
      const art=mlbb?'mlbb':/^google play\b/i.test(row.brand)?'play':undefined
      card={id,group,name,brand:row.brand,art,zone:mlbb,skus:[]}
      cards.set(id,card)
    }
    card.skus!.push(toSku(row))
  }
  return [...cards.values()]
}

export function createShop(rows:ApiProduct[]):Shop{
  const products=toProducts(rows)
  return {products,groups:[...groups,...moreGroups].filter(g=>products.some(p=>p.group===g.id))}
}

async function loadType(type:'prepaid'){
  const rows=await getProducts({type})
  // Jawaban terpotong menurut abjad kategori, jadi minta tiap kategori supaya yang belakang tidak hilang
  const names=[...new Set([...CATEGORIES,...rows.map(r=>r.category)])]
  const parts=await Promise.all([
    ...names.map(category=>getProducts({type,category})),
    ...GAME_SEARCHES.map(search=>getProducts({type,search}))
  ])
  return [...new Map([...rows,...parts.flat()].map(r=>[r.buyer_sku_code,r])).values()]
}
export async function loadShop():Promise<Shop>{
  return createShop(await loadType('prepaid'))
}
/** Harga dan ketersediaan terbaru untuk satu merek. Kosong berarti sudah tidak dijual. */
export async function loadSkus(p:Product):Promise<Sku[]>{
  const rows=await getProducts({type:'prepaid',search:p.brand!})
  return rows.filter(r=>productId(r)===p.id).map(toSku)
}
