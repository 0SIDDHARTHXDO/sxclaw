// Static triage across the registry snapshot. No publisher code runs here.
// node scripts/openvsx-qualification.mjs <snapshot-dir> <packaged-code-workbench-dir> <output-dir>
import { readFileSync, readdirSync, writeFileSync, mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { satisfies, validRange, valid } from 'semver'
const [source, host, dest] = process.argv.slice(2)
const read = path => JSON.parse(readFileSync(path,'utf8'))
const version = valid(read(join(host,'package.json')).version)
if(!version) throw Error('Missing host version')
const bundled = new Set()
for(const entry of readdirSync(join(host,'extensions'),{withFileTypes:true})){
  if(!entry.isDirectory())continue
  try{
    const pkg = read(join(host,'extensions',entry.name,'package.json'))
    if(pkg.publisher && pkg.name) bundled.add((pkg.publisher+'.'+pkg.name).toLowerCase())
  }catch(e){if(e.code!=='ENOENT')throw e}
}
let offset=0, total
const pages=[], catalog=new Map()
const target='win32-x64'
do{
  const {rows, ...info} = read(join(source,offset+'.json'))
  if(info.offset!==offset || !rows.length || !Number.isInteger(info.total))throw Error('Invalid registry page')
  for(const row of rows){
    const key=(row.namespace+'.'+row.name).toLowerCase()
    if(!catalog.has(key)) catalog.set(key,[])
    catalog.get(key).push(row)
  }
  pages.push({...info,count:rows.length})
  total=info.total
  offset+=rows.length
}while(offset<total)
if(offset!==total)throw Error('Snapshot ended outside the final registry page')
const windows = rows=>rows.filter(p=>p.platform===target || p.platform==='universal')
const results=[]
for(const [id,rows] of catalog){
  const options=windows(rows)
  const builds=options.map(row=>{
    const engine=typeof row.engine==='string' && row.engine.trim() ? validRange(row.engine) : null
    const dependencies=row.dependencies.filter(dep=>!bundled.has(dep) && !windows(catalog.get(dep)??[]).some(r=>r.downloadable))
    const issues=[]
    if(!row.downloadable)issues.push('no-download')
    if(!row.checksum)issues.push('no-checksum-reference')
    if(!engine)issues.push('unknown-engine')
    else if(!satisfies(version,engine))issues.push('api-range-review')
    if(dependencies.length)issues.push('dependency-review')
    if(!/^[a-z0-9][a-z0-9._-]{0,79}$/i.test(row.namespace)||!/^[a-z0-9][a-z0-9._-]{0,119}$/i.test(row.name)||
      !/^[a-z0-9][a-z0-9._+-]{0,39}$/i.test(row.version))issues.push('identifier-review')
    if(row.deprecated)issues.push('deprecated')
    if(row.preRelease)issues.push('pre-release')
    return {version:row.version,platform:row.platform,engine:row.engine,issues,dependencies,pack:row.pack}
  })
  const status=!options.length?'no-windows-artifact':builds.some(b=>!b.issues.length)?'metadata-match':'review'
  results.push({id,status,builds,...(!options.length?{targets:rows.map(r=>r.platform)}:{})})
}
const countBy=values=>{
  const counts=Object.create(null)
  for(const value of values) counts[value]=(counts[value]??0)+1
  return counts
}
const summary={
  scope:'Open VSX registry metadata only. No installation or runtime result is implied.',
  version,target,bundled:bundled.size,firstPageAt:pages[0].at,lastPageAt:pages.at(-1).at,
  totalsSeen:[...new Set(pages.map(p=>p.total))],rows:offset,uniqueIds:catalog.size,
  duplicateTargetRows:offset-new Set([...catalog].flatMap(([id,rows])=>rows.map(r=>id+'@'+r.platform))).size,
  outcomes:countBy(results.map(r=>r.status)),
  overlappingFlagsOnReviewIds:countBy(results.filter(r=>r.status==='review').flatMap(r=>[...new Set(r.builds.flatMap(b=>b.issues))]))
}
mkdirSync(dest,{recursive:true})
writeFileSync(join(dest,'catalog.json'),JSON.stringify({summary,pages,results}))
writeFileSync(join(dest,'summary.json'),JSON.stringify(summary,null,2)+'\n')
console.log(JSON.stringify(summary,null,2))
