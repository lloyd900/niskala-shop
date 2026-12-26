// Lihat art/sources.json untuk sumber ikon. Jangan gunakan gambar judul lain sebagai cadangan.
const files=import.meta.glob<string>('./art/logo/*.{webp,png,jpg,svg}',{eager:true,import:'default'})
const images=new Map(Object.entries(files).map(([path,src])=>[path.split('/').pop()!.split('.')[0],src]))
const aliases:Record<string,string>={
  'by-u':'byu','3':'tri','go-pay':'gopay','shopee-pay':'shopeepay','link-aja':'linkaja',
  'token-pln':'pln','e-book':'ebook','k-vision-dan-gol':'k-vision','gemini':'google-gemini',
  'amazon-prime-video':'prime-video','amazon-prime':'prime-video','vidio-premier':'vidio',
  'alfamart-voucher':'alfamart','garena-voucher':'garena-shell','steam-wallet-code':'steam-wallet',
  'playstation':'psn','playstation-network':'psn','google-play-us-region':'google-play',
  'horizon-forbidden-west':'horizon','mobile-legend':'mobile-legends','pubg-mobile':'pubg',
  'pubg-new-state-mobile':'new-state','honkai-impact-3':'honkai-impact','honkai-impact-3rd':'honkai-impact',
  'astral-guardians-cyber-fantasy':'astral-guardians','dynasty-warriors-overlords':'dynasty-warriors',
  'arena-breakout-infinite-pc':'arena-breakout-infinite','delta-force-garena':'delta-force',
  'call-of-duty-mobile':'call-of-duty',
  'light-of-thel-new-era':'light-of-thel','magic-chess-go-go':'magic-chess',
  'ragnarok-m-eternal-love':'ragnarok-m','ragnarok-origin-classic':'ragnarok-origin',
  'ragnarok-x-next-generation':'ragnarok-x','revelation-infinite-journey':'revelation',
  'state-of-survival-zombie-war':'state-of-survival','zenless-zone-zero-zzz':'zenless-zone-zero',
  'roblox-via-login':'roblox','roblox-via-username':'roblox','mobile-legends-gift':'mobile-legends',
  'mobile-legends-a':'mobile-legends','mobile-legends-b':'mobile-legends',
}
const markets:Record<string,string>={
  global:'Global',id:'ID',indonesia:'ID',brazil:'BR',malaysia:'MY',philippines:'PH',russia:'RU',
  singapore:'SG',turkey:'TR',europe:'EU',latam:'LATAM',sea:'SEA'
}
const editions:Record<string,string>={
  'mobile-legends-a':'A','mobile-legends-b':'B','mobile-legends-gift':'Gift',
  'roblox-via-login':'Login','roblox-via-username':'Username','google-play-us-region':'US',
  'delta-force-garena':'Garena','delta-force-steam':'Steam','arena-breakout-infinite-pc':'PC',
  'canva-pro':'Pro','capcut-pro':'Pro','vidio-premier':'Premier','amazon-prime-video':'Amazon',
}
const wordmarks=new Set(['axis','byu','indosat','smartfren','telkomsel','tri','xl','alfamart','google-play','k-vision','pb-zepetto','megaxus','razer-gold','garena-shell'])
const portraits=new Set(['delta-force-steam','horizon','dragonheir-silent-gods','arena-breakout-infinite'])

export function logoOf(brand:string){
  const slug=brand.toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'')
  const market=markets[slug.split('-').at(-1)!]
  const base=(market?slug.slice(0,slug.lastIndexOf('-')):slug)
    .replace(/^voucher-/,'').replace(/-(premium|pro)$/,'')
  const key=images.has(slug)?slug:aliases[base]??base
  const edition=editions[slug]??market??(slug.endsWith('-premium')?'Premium':slug.startsWith('voucher-')&&images.has(base)?'Voucher':undefined)
  return {key,src:images.get(key),edition,wordmark:wordmarks.has(key),portrait:portraits.has(key)}
}
