import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from 'react'
import { ExternalLink, Headset, LoaderCircle, MessageCircleMore, Minus, X } from 'lucide-react'
import { useSupport } from './support'

const OpenChat=createContext<null|(()=>void)>(null)

export function ChatButton({floating=false}:{floating?:boolean}){
  const open=useContext(OpenChat)
  if(!open)return null
  return <button type="button" className={floating?'chat-fab no-print':'chat-inline no-print'}
    aria-label="Chat admin" aria-haspopup="dialog" onClick={open}>
    <MessageCircleMore size={floating?23:19}/><span>Chat admin</span>
  </button>
}

// Satu frame terpisah untuk seluruh toko. Jangan berikan URL invoice, data akun, atau isi pesanan.
export function TawkChat({url,page,children}:{url?:string|null,page:string,children:ReactNode}){
  const dialog=useRef<HTMLDialogElement>(null)
  const [started,setStarted]=useState<string|null>(null)
  const [loading,setLoading]=useState(false)
  const support=useSupport()
  const link=page!=='admin'&&url&&/^https:\/\/tawk\.to\/chat\/[a-f0-9]{24}\/[a-z0-9_-]{1,64}$/i.test(url)?url:null
  useEffect(()=>{if(started!==link)setStarted(null)},[link,started])
  const inline=['beli','invoice','bantuan'].includes(page)
  function open(){
    if(!link)return
    if(started!==link){
      setStarted(link)
      setLoading(true)
    }
    dialog.current?.showModal()
  }
  return <OpenChat.Provider value={link?open:null}>
    {children}
    {link&&<>
      {!inline&&<ChatButton floating/>}
      <dialog ref={dialog} aria-label="Live chat Niskala Shop" className="chat-window no-print">
        <div className="chat-bar">
          <Headset size={22} className="lime"/>
          <div><b>Tim Niskala</b><small>Live chat via tawk.to</small></div>
          <button type="button" className="square" aria-label="Minimalkan chat" onClick={()=>dialog.current?.close()}><Minus size={18}/></button>
          <button type="button" className="square" aria-label="Tutup panel chat" onClick={()=>{
            dialog.current?.close()
            setStarted(null)
          }}><X size={18}/></button>
        </div>
        <div className="chat-content">
          {started===link&&<iframe title="Chat tawk.to" referrerPolicy="no-referrer"
            sandbox="allow-scripts allow-same-origin allow-forms allow-popups" src={link} onLoad={()=>setLoading(false)}/>}
          {loading&&<div role="status"><LoaderCircle size={20} className="spin"/>Membuka chat…</div>}
        </div>
        <div className="chat-bottom">
          <small>Jangan bagikan PIN, OTP, kata sandi, atau kode voucher.</small>
          <div className="between">
            <a href={link} target="_blank" rel="noopener noreferrer">Buka di tab baru <ExternalLink size={14}/></a>
            {support&&<a href={support.href} target="_blank" rel="noopener noreferrer">WhatsApp toko</a>}
          </div>
        </div>
      </dialog>
    </>}
  </OpenChat.Provider>
}
