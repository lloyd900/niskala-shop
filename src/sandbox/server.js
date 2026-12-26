// Test shop only. Default mode is fully local; `--fintar` opts in to Fintar Sandbox.
import { serve } from '@hono/node-server'
import { PGlite } from '@electric-sql/pglite'
import { existsSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { parseEnv } from 'node:util'
import { makeShop } from './app.js'
import { gateway } from './gateway.js'

const port=Number(process.env.SANDBOX_PORT||3100)
const origin='http://127.0.0.1:'+port
const dataDir=process.env.SANDBOX_DATA_DIR||fileURLToPath(new URL('../../.sandbox-data',import.meta.url))

let client,secret
if(process.argv.includes('--fintar')){
  const file=new URL('../../frontend/.env.fintar.local',import.meta.url)
  const config=existsSync(file)?parseEnv(readFileSync(file,'utf8')):{}
  client=gateway(config.FINTAR_TEST_KEY||'')
  secret=config.FINTAR_TEST_WEBHOOK_SECRET
}

const db=await PGlite.create(dataDir)
const app=await makeShop({db,origin,client,secret})
const server=serve({fetch:app.fetch,port,hostname:'127.0.0.1'},()=>{
  console.log('Toko uji Niskala: '+origin+' ('+(client?'Fintar Sandbox':'simulasi lokal, tanpa Fintar')+')')
})
server.on('error',async err=>{
  console.error(err.code==='EADDRINUSE'?'Port '+port+' sedang dipakai. Atur SANDBOX_PORT ke port lain.':err.message)
  await db.close()
  process.exit(1)
})

let closing=false
for(const signal of ['SIGINT','SIGTERM'])process.on(signal,()=>{
  if(closing)return
  closing=true
  server.close(async()=>{
    await db.close()
    process.exit(0)
  })
  server.closeAllConnections?.()
})
