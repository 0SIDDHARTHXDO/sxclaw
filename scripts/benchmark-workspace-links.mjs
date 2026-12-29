// Compare two SXCLAW engine revisions against the same installed npm workspaces.
// No model, network, generated packages or execution of the indexed source.
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { readFile, writeFile, realpath, mkdir, mkdtemp, rm } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { isAbsolute, join, relative, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { parse } from '@babel/parser'
import { build } from 'esbuild'

const baseline='bba8d8e7df1d0c1d200a7fb8b0f241acea1c135b'
const git=(...args)=>execFileSync('git',args,{encoding:'utf8',windowsHide:true,maxBuffer:16*1024*1024})
const hash=text=>createHash('sha256').update(text).digest('hex')
const root=await realpath(process.cwd())
const engine=join(root,'apps/desktop/src/main')
const tracked = git('ls-files','-z','--','apps','packages','services').split('\0')
  .filter(f=>/\.[cm]?[jt]sx?$/.test(f) && !f.includes('/node_modules/'))

async function reference() {
  const pairs=[]
  let unsupported=0
  for (const file of tracked) {
    const path=join(root,file)
    const source=await readFile(path,'utf8').catch(()=>null)
    if (!source?.includes('@openassist/')) continue
    let nodes
    try {
      nodes=parse(source,{sourceType:'unambiguous',plugins:['typescript','decorators-legacy',...(file.endsWith('x')?['jsx']:[])]}).program.body
    } catch { unsupported++; continue }
    const names=new Set(nodes.filter(n=>n.type==='ImportDeclaration'||n.type==='ExportAllDeclaration'||n.type==='ExportNamedDeclaration')
      .map(n=>n.source?.value).filter(name=>/^@openassist\/[\w-]+$/.test(name)))
    const resolver=createRequire(path)
    for (const name of names) {
      const target=relative(root,await realpath(resolver.resolve(name))).replaceAll('\\','/')
      if (!target.startsWith('packages/') && !target.startsWith('services/')) throw Error('Unexpected resolver target for '+name)
      pairs.push({file,name,target})
    }
  }
  if(!pairs.length) throw Error('No reference links')
  return {pairs,unsupported}
}

async function evaluate(input,directory,key) {
  const output=join(directory,key+'.mjs')
  const entry=key==='baseline'
    ? {stdin:{contents:git('show',baseline+':apps/desktop/src/main/code-project-lens.ts'),resolveDir:engine,loader:'ts'}}
    : {entryPoints:[join(engine,'code-project-lens.ts')]}
  // Node cannot resolve the workspace's extensionless TypeScript imports.
  // Bundle local workspace modules and load installed libraries normally.
  await build({...entry,platform:'node',format:'esm',bundle:true,outfile:output,
    plugins:[{name:'external-libraries',setup(builder) {
      builder.onResolve({filter:/^[a-zA-Z@]/}, ({path}) => {
        if (!isAbsolute(path) && !path.startsWith('@openassist/')) return {path,external:true}
      })
    }}]})
  const {ProjectLens}=await import(pathToFileURL(output).href)
  const lens=new ProjectLens(root)
  const stats=await lens.refresh(new AbortController().signal)
  const results=new Map()
  for(const {file} of input.pairs) if(!results.has(file)) {
    const links=lens.query('',file).matches[0]?.related ?? []
    results.set(file,new Set(links.filter(item=>item.via==='import').map(item=>item.path)))
  }
  const preview=input.pairs.filter(({file,target})=>results.get(file).has(target)).length
  const misses=input.pairs.filter(({file,name,target})=>!lens.query(name,file).matches[0]?.related?.some(link=>link.via==='import'&&link.path===target))
  return {indexed:stats.indexed, preview, found:input.pairs.length-misses.length, missed:misses.length, misses}
}

const input=await reference()
await mkdir('.local',{recursive:true})
const directory=await mkdtemp(resolve('.local','workspace-benchmark-'))
try {
  const old=await evaluate(input,directory,'baseline')
  const current=await evaluate(input,directory,'current')
  const regressed=current.misses.filter(row=>!old.misses.includes(row))
  const report={
    metric:'Static workspace package entrypoints present among six related files. Preview counts the unfiltered query. Found counts the exact importing path plus module specifier query. Reference uses installed Node resolution.',
    baseline, links:input.pairs.length, sourceFiles:new Set(input.pairs.map(p=>p.file)).size,
    skippedParse:input.unsupported, corpusSHA256:hash(JSON.stringify(input.pairs)),
    previous:{indexed:old.indexed,preview:old.preview,found:old.found,missed:old.missed},current,regressed
  }
  await writeFile(join(root,'docs/SXCLAW-workspace-links.json'),JSON.stringify(report,null,2)+'\n')
  console.log({files:report.sourceFiles,links:report.links,previous:old.found,current:current.found,regressed:regressed.length,skippedParse:input.unsupported})
  if(regressed.length || old.indexed!==current.indexed) process.exitCode=1
} finally {
  await rm(directory,{recursive:true,force:true,maxRetries:3})
}
