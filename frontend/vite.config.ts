import { defineConfig } from 'vite'
import { viteSingleFile } from 'vite-plugin-singlefile'
import tailwindcss from '@tailwindcss/vite'

export default defineConfig(({mode})=>{
  const presentation=mode==='presentation'
  return {
    base: './',
    plugins: [
      tailwindcss(),
      viteSingleFile(),
      ...(presentation?[{
        name:'presentation-demo-meta',
        transformIndexHtml(html:string){
          return html.replace('<head>','<head>\n  <meta name="niskala-test" content=""/>')
        }
      }]:[])
    ],
    // Mode dev memakai API dari server toko (npm run dev di folder utama)
    server: { proxy: { '/api': 'http://localhost:3000' } },
    build: { outDir: presentation?'../public/vercel':'../public/desain', emptyOutDir: presentation },
  }
})
