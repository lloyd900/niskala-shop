// QRIS digambar di browser dari teksnya, jadi halaman tidak memuat gambar dari luar.
import { useMemo } from 'react'
import { Download } from 'lucide-react'
import { encode } from 'uqr'

/** Lebar gambar yang disimpan. Cukup tajam untuk dibaca aplikasi bank dari galeri. */
const PIXELS=1000

export function Qris({text,name}:{text:string,name:string}){
  const {data,size}=useMemo(()=>encode(text,{ecc:'M',border:4}),[text])
  // Pembeli yang memakai satu ponsel perlu mengimpor QR dari galeri
  function save(){
    const canvas=document.createElement('canvas')
    const cell=Math.floor(PIXELS/size)
    canvas.width=canvas.height=cell*size
    const paint=canvas.getContext('2d')!
    paint.fillStyle='#fff'
    paint.fillRect(0,0,canvas.width,canvas.height)
    paint.fillStyle='#000'
    data.forEach((line,y)=>line.forEach((dark,x)=>{if(dark)paint.fillRect(x*cell,y*cell,cell,cell)}))
    canvas.toBlob(blob=>{
      const link=document.createElement('a')
      link.href=URL.createObjectURL(blob!)
      link.download=`QRIS-${name}.png`
      link.click()
      setTimeout(()=>URL.revokeObjectURL(link.href),10_000)
    })
  }
  return <div className="qris">
    <svg viewBox={`0 0 ${size} ${size}`} role="img" aria-label="Kode QRIS" shapeRendering="crispEdges">
      <rect width={size} height={size} fill="#fff"/>
      <path fill="#000" d={data.map((line,y)=>line.map((dark,x)=>dark?`M${x} ${y}h1v1h-1z`:'').join('')).join('')}/>
    </svg>
    <button type="button" className="soft no-print" onClick={save}><Download size={17}/>Simpan gambar QR</button>
  </div>
}
