import { createHmac, timingSafeEqual } from 'node:crypto'

const base = 'https://api.fintar.id'
const allowed = ['pending','succeeded','expired','failed','canceled']

export function verifySignature(bytes,header,secret,now=Math.floor(Date.now()/1000)) {
  if (!secret || !header) return false
  const fields = header.split(',').map(f=>f.trim())
  const times = fields.filter(f=>f.startsWith('t='))
  if (times.length!==1 || !/^t=\d{10}$/.test(times[0])) return false
  const ts = times[0].slice(2)
  if (Math.abs(now-Number(ts))>300) return false
  const expected = createHmac('sha256',secret).update(ts+'.').update(bytes).digest()
  return fields.some(f=>/^v1=[a-f0-9]{64}$/i.test(f) &&
    timingSafeEqual(expected,Buffer.from(f.slice(3),'hex')))
}

export function tokenOf(url) {
  const u = new URL(url)
  const token = /^\/p\/([a-zA-Z0-9_-]+)\/?$/.exec(u.pathname)?.[1]
  if (!token || u.protocol!=='https:' || u.username || u.password || u.port ||
    !(u.hostname==='fintar.id' || u.hostname.endsWith('.fintar.id'))) throw Error('Invalid checkout URL')
  return token
}

export function matches(order,tx) {
  return tx && tx.livemode===false && tx.external_id===order.invoice &&
    tx.amount===order.amount && tx.currency==='IDR' && tx.payment_method==='qris' &&
    typeof tx.id==='string' && /^payreq_[a-zA-Z0-9_-]+$/.test(tx.id) &&
    (!order.provider_id || order.provider_id===tx.id) && allowed.includes(tx.status)
}

export function gateway(key,send=fetch) {
  if (!/^ft_test_\S+$/.test(key)) throw Error('Hanya kunci ft_test_ yang diizinkan.')
  async function request(path,{body,intent,simulate=false}={}) {
    const headers = {'Content-Type':'application/json'}
    if (!simulate) headers.Authorization='Bearer '+key
    if (intent) headers['Idempotency-Key']=intent
    const response = await send(base+path,{
      headers,method:body?'POST':'GET',body:body?JSON.stringify(body):undefined,
      signal:AbortSignal.timeout(20000),redirect:'error'
    })
    if (!response.ok) throw Error('HTTP '+response.status)
    return simulate?undefined:response.json()
  }
  return {
    create(order,origin) {
      return request('/v1/transactions',{intent:order.intent,body:{
        external_id:order.invoice,amount:order.amount,description:'Niskala Shop - Pulsa Telkomsel Rp20.000',
        customer:{name:'Pembeli Uji Niskala',email:'demo@example.com'},
        order_items:[{name:'Pulsa Telkomsel Rp20.000',price:order.amount,quantity:1}],
        payment_methods:['qris'],fee_bearer:'merchant',checkout:{steps:['payment']},
        return_url:origin+'/hasil/'+order.invoice
      }})
    },
    get(order) {return request('/v1/transactions/'+encodeURIComponent(order.provider_id))},
    simulate(order,outcome) {
      if(order.mode!=='sandbox'||order.status!=='pending'||!['succeeded','expired'].includes(outcome))throw Error('Invalid simulation')
      return request('/api/v1/checkout/'+tokenOf(order.checkout_url)+'/simulate-payment',{body:{outcome},simulate:true})
    }
  }
}
