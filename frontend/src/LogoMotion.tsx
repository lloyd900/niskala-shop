import { useEffect, useRef, useState, type CSSProperties } from 'react'
import { Gamepad2, Gem, Heart, Pointer, ShoppingCart } from 'lucide-react'
import { brand } from './catalog'

// Simpul Niskala sebagai garis, digambar searah jarum jam. Separuh kedua adalah separuh pertama yang diputar 180 derajat
const half=[
  'M12.8 44C4.7 28.3 4.4 9.4 22.1 7.4 40.3 5.3 56.8 22 70.7 39.3',
  'M10.4 24.9C29 12.4 46.4 28.8 61.5 49.8',
  'M19.6 21Q21.4 32 23.7 39.9',
  'M53.8 14C70.8 4.2 92.1 4.4 92.7 24.2 93.3 42.1 80.6 60.8 64.3 70.1',
  'M72.5 6.2C88.7 26.5 76.1 47.6 54.4 61.7',
  'M75 20.3Q67 20.1 58.9 26'
]
const knot=[...half,...half.map(d=>d.replace(/[\d.]+/g,n=>(100-Number(n)).toFixed(1)))]
const lines=knot.map((d,i)=><path key={d} d={d} pathLength={1} style={at(i)}/>)

const tiles=[Gamepad2,ShoppingCart,Gem,Heart]
const words=brand.toUpperCase().split(' ')
const letters=words.flatMap((word,w)=>[...word].map(char=>({char,accent:w>0})))

function at(i:number){return {'--i':i} as CSSProperties}

/** Logo bergerak di halaman Tentang Kami. simpul tergambar, lalu menjadi deretan ikon di atas nama toko. Diam bila tidak terlihat. */
export function LogoMotion(){
  const box=useRef<HTMLAnchorElement>(null)
  const [play,setPlay]=useState(false)
  useEffect(()=>{
    const watch=new IntersectionObserver(([entry])=>setPlay(entry.isIntersecting),{threshold:.3})
    watch.observe(box.current!)
    return ()=>watch.disconnect()
  },[])
  return <a ref={box} className={'motion'+(play?' play':'')} href="#beranda" aria-label={brand}>
    <span className="stage" aria-hidden="true">
      <svg className="draw" viewBox="0 0 100 100">
        <linearGradient id="simpul" gradientUnits="userSpaceOnUse" x1="10" y1="0" x2="90" y2="100"><stop/><stop offset="1"/></linearGradient>
        <g className="head">{lines}</g><g className="ink">{lines}</g>
      </svg>
      <span className="tile" style={at(0)}><span><svg className="knot" viewBox="0 0 100 100">{lines}</svg></span></span>
      {tiles.map((Icon,i)=><span className="tile" style={at(i+1)} key={i}><span><Icon size={25}/></span></span>)}
      <span className="word">{letters.map(({char,accent},i)=><span className={accent?'lime':''} style={at(i-(letters.length-1)/2)} key={i}>{char}</span>)}</span>
      <Pointer className="hand" size={21}/>
    </span>
  </a>
}
