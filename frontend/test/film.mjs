// Capture browser frames with their real intervals. Held frames are repeated at 25 fps by FFmpeg.
import {mkdirSync,writeFileSync,rmSync, mkdtempSync} from 'node:fs'
import {fileURLToPath} from 'node:url'
import {spawnSync} from 'node:child_process'
import {join} from 'node:path'
export const checks=fileURLToPath(new URL('../.checks/',import.meta.url))
export const workspace=fileURLToPath(new URL('../../../',import.meta.url))
export async function record(page, output){
  const ff=process.env.FFMPEG_PATH||'ffmpeg'
  if(spawnSync(ff,['-version'],{windowsHide:true}).status!==0)throw Error('Atur FFMPEG_PATH ke FFmpeg lokal.')
  mkdirSync(checks,{recursive:true})
  const dir=mkdtempSync(join(checks,'capture-'))
  const session=await page.context().newCDPSession(page)
  const frames=[]
  session.on('Page.screencastFrame',({data,sessionId,metadata})=>{
    session.send('Page.screencastFrameAck',{sessionId}).catch(()=>{})
    const time=metadata.timestamp
    if(frames.length && time-frames.at(-1).time<0.032)return
    const name=String(frames.length)+'.jpg'
    writeFileSync(join(dir,name),Buffer.from(data,'base64'))
    frames.push({name,time})
  })
  await session.send('Page.startScreencast',{format:'jpeg',quality:93,everyNthFrame:1})
  return async()=>{
    await session.send('Page.stopScreencast')
    const end=Date.now()/1000
    if(frames.length<5)throw Error('Rekaman tidak lengkap')
    const duration=end-frames[0].time
    const sequence=frames.map(({name,time},i)=>"file '"+name+"'\nduration "+Math.max(0.04,(frames[i+1]?.time??end)-time).toFixed(4)).join('\n')
    writeFileSync(join(dir,'frames.txt'),sequence+"\nfile '"+frames.at(-1).name+"'\n")
    console.log('Rekaman',frames.length,'frame,',duration.toFixed(1),'detik. Ekspor MP4…')
    const proc=spawnSync(ff,['-hide_banner','-loglevel','error','-f','concat','-safe','1','-i','frames.txt','-vf','fps=25,format=yuv420p','-an','-c:v','libx264','-threads','4','-crf','17','-preset','veryfast','-movflags','+faststart','-y',join(workspace,output)],{cwd:dir,windowsHide:true,stdio:'inherit'})
    if(proc.status!==0)throw Error('Ekspor gagal')
    rmSync(dir,{recursive:true})
    console.log(output)
  }
}
