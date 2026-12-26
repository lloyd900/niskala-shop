// Mengubah daftar SKU dari API menjadi kartu produk per merek.
import { groups, moreGroups, type Product, type Shop, type Sku } from './catalog'
import { getProducts, type ApiProduct } from './api'

// Batas halaman GET /api/products. Lihat listActiveProducts di src/services/productService.js.
const LIMIT=250
const PAGE_CONCURRENCY=4

import { catalogGroup as groupOf } from '../../src/utils/catalog.js'
type Listing=Pick<ApiProduct,'product_type'|'category'|'brand'>
const canonical=(brand:string)=>brand.trim().replace(/^google gemini$/i,'Gemini')
export const productId=(p:Listing)=>groupOf(p)+'-'+canonical(p.brand).toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'')

function toSku(p:ApiProduct):Sku{
  const note=p.description?.trim()
  const name=displaySkuName(p.brand,p.product_name)
  return {code:p.buyer_sku_code,name,category:p.category,price:Number(p.sell_price),available:p.available,note:note&&note!=='-'?note:undefined}
}

function displayBrandName(brand:string):string{
  const text=brand.trim()
  if(/\b(joki|vilog|promo|slow|membership)\b/i.test(text))return text
  if(/^pubgm\b/i.test(text))return text.replace(/^pubgm/i,'PUBG Mobile')
  if(/^gemini$/i.test(text))return 'Google Gemini'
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
      const name=displayBrandName(canonical(row.brand))
      const mlbb=group==='game'&&/^mobile legends?\b/i.test(row.brand)
      const art=mlbb?'mlbb':/^google play\b/i.test(row.brand)?'play':undefined
      card={id,group,name,brand:canonical(row.brand),art,zone:mlbb,skus:[]}
      cards.set(id,card)
    }
    card.skus!.push(toSku(row))
  }
  return [...cards.values()].sort((a,b)=>Number(b.skus!.some(s=>s.available))-Number(a.skus!.some(s=>s.available))||a.name.localeCompare(b.name,'id'))
}

export function createShop(rows:ApiProduct[]):Shop{
  const products=toProducts(rows)
  return {products,groups:[...groups,...moreGroups].filter(g=>products.some(p=>p.group===g.id))}
}

async function loadType(type:'prepaid',progress?:(rows:ApiProduct[])=>void){
  const rows:ApiProduct[]=[]
  let page=await getProducts({type,offset:0})
  rows.push(...page)
  progress?.(rows)
  let offset=LIMIT
  while(page.length===LIMIT){
    const pages=await Promise.all(Array.from({length:PAGE_CONCURRENCY},(_,index)=>
      getProducts({type,offset:offset+index*LIMIT})
    ))
    for(const next of pages){
      rows.push(...next)
      page=next
      if(page.length<LIMIT){
        progress?.(rows)
        return rows
      }
    }
    progress?.(rows)
    offset+=PAGE_CONCURRENCY*LIMIT
  }
  return rows
}
export async function loadShop(progress?:(shop:Shop)=>void):Promise<Shop>{
  return createShop(await loadType('prepaid',rows=>progress?.(createShop(rows))))
}
/** Harga dan ketersediaan terbaru untuk satu merek. Kosong berarti sudah tidak dijual. */
export async function loadSkus(p:Product):Promise<Sku[]>{
  const rows=await getProducts({type:'prepaid',search:p.brand!})
  return rows.filter(r=>productId(r)===p.id).map(toSku)
}
