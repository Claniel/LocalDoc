import { copyFileSync, readdirSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { join, basename } from 'node:path'
import { createRequire } from 'node:module'

const require=createRequire(import.meta.url)
const {PNG}=require('pngjs')
const {GIFEncoder,quantize,applyPalette}=require('gifenc')
const folder=process.argv[2] ?? 'test-results'
const captures=readdirSync(folder,{recursive:true})
const files=captures.filter(f=>/^demo-\d\.png$/.test(basename(f))).sort()
const english=captures.find(f=>basename(f)==='demo-en.png')
const comparison=captures.find(f=>basename(f)==='compare.png' && f.startsWith('compare-'))
const privacy=captures.find(f=>basename(f)==='privacy.png' && f.startsWith('privacy-'))
const compression=files.find(f=>basename(f)==='demo-5.png')
if(files.length!==6 || !compression) throw new Error('Run npm run test:e2e before generating the preview.')
const gif=GIFEncoder()
for(const file of files){
  const png=PNG.sync.read(readFileSync(join(folder,file)))
  const pixels=new Uint8ClampedArray(png.data)
  const palette=quantize(pixels,256)
  gif.writeFrame(applyPalette(pixels,palette),png.width,png.height,{palette,delay:2100,repeat:0})
}
gif.finish()
mkdirSync('docs',{recursive:true})
writeFileSync('docs/demo.gif',gif.bytes())
copyFileSync(join(folder,compression),'docs/demo-compression.png')
if(english)copyFileSync(join(folder,english),'docs/demo-en.png')
if(comparison)copyFileSync(join(folder,comparison),'docs/demo-compare.png')
if(privacy)copyFileSync(join(folder,privacy),'docs/demo-privacy.png')
