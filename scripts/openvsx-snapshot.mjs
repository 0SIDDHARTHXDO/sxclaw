// Capture public metadata only. Never extract or execute publisher packages.
// Usage: node scripts/openvsx-snapshot.mjs <new-or-resumable-cache-directory>
import { mkdir, writeFile, readFile, rename } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { createHash } from 'node:crypto'
if (!process.argv[2]) throw Error('A snapshot directory is required')
const root = resolve(process.argv[2])
await mkdir(root,{recursive:true})
const size=250
const refs = items => (items ?? []).map(row => (row.namespace+'.'+row.extension).toLowerCase())
async function page(offset) {
  const path=join(root,offset+'.json')
  try { return JSON.parse(await readFile(path,'utf8')) } catch(e) { if(e.code!=='ENOENT') throw e }
  const url='https://open-vsx.org/api/-/query?size='+size+'&offset='+offset+'&includeAllVersions=false'
  for(let trial=0;trial<5;trial++){
    try{
      const response=await fetch(url,{headers:{Accept:'application/json'},signal:AbortSignal.timeout(60000)})
      if(!response.ok){
        if(response.status===429) await delay(Math.max(10000,Number(response.headers.get('retry-after') || 30)*1000))
        throw Error('Open VSX HTTP '+response.status)
      }
      const raw=await response.text()
      const body=JSON.parse(raw)
      if(body.offset!==offset || !Number.isInteger(body.totalSize) || !body.extensions?.length ||
         body.extensions.length!==Math.min(size,body.totalSize-offset)) throw Error('Incomplete page '+offset+' '+body.extensions?.length+' / '+body.totalSize)
      const info={offset,total:body.totalSize,at:new Date().toISOString(),sha256:createHash('sha256').update(raw).digest('hex'),
        rows:body.extensions.map(p=>({
          namespace:p.namespace,name:p.name,version:p.version,platform:p.targetPlatform??'universal',
          engine:p.engines?.vscode??null,deprecated:!!p.deprecated,preRelease:!!p.preRelease,
          downloadable:p.downloadable!==false && !!p.files?.download,checksum:!!p.files?.sha256,
          dependencies:refs(p.dependencies),pack:refs(p.bundledExtensions)
        }))}
      await writeFile(path+'.tmp',JSON.stringify(info))
      await rename(path+'.tmp',path)
      return info
    }catch(e){
      console.error('Offset',offset, e.message)
      if(trial===4)throw e
      await delay(1500*2**trial)
    }
  }
}
let offset=0
let total
do{
  const data=await page(offset)
  total=data.total
  offset+=data.rows.length
  if(offset%1000===0 || offset>=total) console.log(offset,'of',total)
  await delay(250)
}while(offset<total)
