import { defineConfig } from 'vite'
import { viteSingleFile } from 'vite-plugin-singlefile'
import tailwindcss from '@tailwindcss/vite'

export default defineConfig(({mode})=>{
  const presentation=mode==='presentation'
  return {
    base: presentation?'./':'/',
    plugins: [
      tailwindcss(),
      viteSingleFile({useRecommendedBuildConfig:presentation}),
      ...(presentation?[{
        name:'presentation-demo-meta',
        transformIndexHtml(html:string){
          return html.replace('<head>','<head>\n  <meta name="niskala-test" content=""/>')
        }
      }]:[])
    ],
    // Mode dev memakai API dari server toko (npm run dev di folder utama)
    server: { proxy: { '/api': 'http://localhost:3000' } },
    build: {
      outDir: presentation?'../public/vercel':'../public/desain', emptyOutDir: presentation,
      cssCodeSplit:false, assetsDir:'logos',chunkSizeWarningLimit:4000,
      rollupOptions:{maxParallelFileOps:8},
      // Keep the offline presentation self-contained. Cache covers separately on the server.
      assetsInlineLimit:(file:string)=>presentation||!file.replaceAll('\\','/').includes('/art/logo/'),
    },
  }
})
