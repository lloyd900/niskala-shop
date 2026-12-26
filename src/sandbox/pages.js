import {html} from 'hono/html'
import {readFileSync} from 'node:fs'

const icon=readFileSync(new URL('../../frontend/src/art/niskala-simpul-112.webp',import.meta.url),'base64')
const text={
  creating:['Tagihan belum pasti','Periksa kembali dengan referensi yang sama. Jangan buat pesanan baru.'],
  pending:['Menunggu pembayaran','Total QRIS Rp21.000. Jika sudah membayar, cek status tanpa membayar ulang.'],
  succeeded:['Lunas','Pembayaran uji dicatat satu kali. Tidak ada pengiriman pulsa.'],
  expired:['Kedaluwarsa','QR tidak berlaku lagi. Periksa status sebelum membuat pesanan baru.'],
  canceled:['Dibatalkan','Permintaan pembayaran telah dibatalkan.'],
  failed:['Pembayaran gagal','Permintaan ini gagal. Jika saldo terpotong, jangan bayar lagi.'],
  review:['Perlu pemeriksaan','Dana terdeteksi setelah tagihan ditutup. Pesanan ditahan untuk diperiksa.']
}
const shell=(mode,body)=>html`<!doctype html>
<html lang="id"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Niskala Shop · Uji pembayaran</title><style>
*{box-sizing:border-box}body{margin:0;min-height:100vh;color:#f6f8f5;background:radial-gradient(ellipse at 90% 5%,#103c32,transparent 50%),#101310;font:16px/1.55 system-ui,sans-serif}
main{max-width:690px;padding:5vh 18px;margin:auto}
header,section,a,button{display:flex;align-items:center;gap:10px}header{font-size:23px;font-weight:800;margin-bottom:34px}
img{width:40px;border-radius:12px;background:#a1f338;padding:3px}b,small{color:#a1f338}
article{background:#1a1e1c;border:1px solid #a1f33840;padding:clamp(18px,4vw,34px);border-radius:18px}
h1{font-size:clamp(24px,4vw,33px);letter-spacing:-1px;line-height:1.25;margin:12px 0}p{color:#c7d1cd}
small{font-weight:700;letter-spacing:.07em}a,button{font:inherit;font-weight:600;cursor:pointer;border:0;text-decoration:none;color:white}
a:hover,button:hover{opacity:.83}section{display:flex;justify-content:space-between;border-top:1px solid #ffffff20;padding:14px 0;flex-wrap:wrap}
nav{display:flex;gap:8px;flex-wrap:wrap;margin:20px 0}
nav a,button{padding:11px 16px;border-radius:9px;background:#323a36}
.action{background:#a1f338;color:#0f2107}
footer{margin-top:22px;color:#bec9c2;font-size:14px}
</style></head><body><main>
<header><img alt="" src="data:image/webp;base64,${icon}"><span>Niskala <b>Shop</b></span></header>
<article><small>${mode==='local'?'SIMULASI LOKAL · TANPA FINTAR':'FINTAR SANDBOX · QRIS'}</small>
${body}</article><footer>Mode uji · Tanpa uang nyata dan tanpa pengiriman produk.</footer></main></body></html>`

export function home(mode,rows){
  return shell(mode,html`<h1>Uji pembayaran pulsa</h1>
    <p>Gunakan nomor uji 081200000000 dan pilih pulsa Telkomsel Rp20.000. Harga jual Rp21.000.</p>
    <nav><a class="action" href="/toko#beli/telkomsel">Pilih pulsa →</a><a href="/toko">Lihat katalog</a></nav>
    <h2>Invoice sesi ini</h2>
    ${rows.length?rows.map(o=>html`<section><a href="/hasil/${o.invoice}">${o.invoice}</a><b>${text[o.status][0]}</b></section>`):html`<p>Pesanan uji akan muncul di sini.</p>`}`)
}
export function receipt(o,error=false) {
  const [title,detail]=text[o.status]
  const action=(path,label)=>html`<form method="post" action="/aksi/${o.invoice}/${path}"><button>${label}</button></form>`
  return shell(o.mode,html`<h1>${title}</h1><p>${detail}</p>
    ${error?html`<p role="alert">Pembaruan belum terverifikasi. Ini status terakhir yang tersimpan.</p>`:''}
    <section>Invoice <b>${o.invoice}</b></section>
    <section>Telkomsel · 081200000000 <span>Pulsa Rp20.000</span></section>
    <section>Total <b>Rp21.000</b></section>
    <nav>
    ${o.status==='creating'?action('retry','Periksa tagihan lama'):''}
    ${o.status==='pending'?html`${o.checkout_url?html`<a class="action" href="${o.checkout_url}">Buka QRIS Sandbox</a>`:''}
    ${action('succeeded','Simulasikan sukses')}${action('expired','Simulasikan kedaluwarsa')}
    ${o.mode==='local'?action('failed','Simulasikan gagal'):''}`:''}
    ${o.mode==='sandbox'&&o.provider_id&&!['succeeded','review'].includes(o.status)?html`<a href="/hasil/${o.invoice}">Cek status</a>`:''}
    </nav><a href="/">← Riwayat uji</a>`)
}
