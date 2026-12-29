import {spawn,execFileSync} from 'node:child_process'
import {readFile,writeFile,mkdir,mkdtemp,rm,access} from 'node:fs/promises'
import {createHash, randomUUID} from 'node:crypto'
import {tmpdir} from 'node:os'
import {join,resolve,dirname} from 'node:path'
import {Worker} from 'node:worker_threads'
import {setTimeout as sleep} from 'node:timers/promises'
import assert from 'node:assert/strict'
import { gradeImports } from './import-results.mjs'

const executable=resolve(process.env.ASTRA_CODE_PATH || 'D:/cursor/Cursor.exe')
const label=process.argv[2]
if(!/^[a-z0-9-]{1,24}$/.test(label??''))throw Error('Specify a short output label')
const workerFile=resolve('out/main/code-project-worker.js')
await Promise.all([access(executable),access(workerFile)])
const workerSha256 = createHash('sha256').update(await readFile(workerFile)).digest('hex')
const runId = randomUUID()
const topics=['amount','dates','items','currency','addresses','catalog','shipping','receipts']
const project=await mkdtemp(join(tmpdir(),'sx-imports-'))
const root=join(project,'workspace')
const write=async (file,content)=>{
  await mkdir(dirname(file),{recursive:true})
  await writeFile(file,typeof content==='string'?content:JSON.stringify(content,null,2))
}
const queries=[]
const sources=new Map()
sources.set('package.json',{name:'local-test',private:true,workspaces:['packages/*']})
sources.set('tsconfig.json',{compilerOptions:{module:'ESNext',moduleResolution:'Bundler',target:'ES2022'},include:['clients','packages']})
for (let i=0;i<25;i++) {
  const id='lib'+i
  const folder='packages/'+id
  const exports={'.':'./src/amount.ts','./format/*':'./src/*.ts'}
  const lines=[]
  for(const [j,topic] of topics.entries()) {
    const target=folder+'/src/'+topic+'.ts'
    const path=j===0?'':j<4?'/format/'+topic:'/'+topic
    if(j>=4) exports['.'+path]=j%2 ? {import:'./src/'+topic+'.ts',default:'./src/fallback.ts'} : './src/'+topic+'.ts'
    const spec='@bench/'+id+path
    sources.set(target,'export const '+topic+' = (input:number) => input + '+(i*8+j)+'\n')
    const file='clients/client'+i+'.ts'
    lines.push('import { '+topic+' } from "'+spec+'";')
    queries.push({file,spec,target})
  }
  sources.set(folder+'/src/fallback.ts','export const fallback = true\n')
  sources.set(folder+'/package.json',{name:'@bench/'+id,version:'1.0.0',type:'module',exports})
  if(i===0) lines.push('import {warm} from "@bench/warm";')
  sources.set('clients/client'+i+'.ts',lines.join('\n')+'\n')
}
sources.set('packages/warm/package.json',{name:'@bench/warm',version:'1.0.0',exports:'./start.ts'})
sources.set('packages/warm/start.ts','export const warm = true\n')
const sha256=createHash('sha256').update(JSON.stringify([...sources])).digest('hex')
assert.equal(new Set(queries.map(q=>q.target)).size,200)
for (const [file,content] of sources) await write(join(root,file),content)
const npm=join(dirname(process.execPath),'node_modules/npm/bin/npm-cli.js')
execFileSync(process.execPath,[npm,'install','--ignore-scripts','--offline','--no-audit','--no-fund'],{cwd:root,windowsHide:true,timeout:60_000})
const profile=join(project,'profile')
await write(join(profile,'User/settings.json'),{'workbench.startupEditor':'none','telemetry.telemetryLevel':'off',
  'update.mode':'none','extensions.autoUpdate':false,'extensions.autoCheckUpdates':false,'chat.disableAIFeatures':true})
const report=join(project,'result.json')
const env={...process.env,ASTRA_MEASURE_ROOT:root,ASTRA_MEASURE_JSON:report,ASTRA_WORKSPACE_LINKS:'1'}
delete env.ELECTRON_RUN_AS_NODE
// The fixture contains only the source emitted above. Scope trust to this
// temporary test process and profile so the bundled TS extension can load.
const child=spawn(executable,['--new-window','--disable-workspace-trust','--skip-welcome','--skip-release-notes','--user-data-dir='+profile,
  '--extensions-dir='+join(project,'extensions'),'--extensionDevelopmentPath='+resolve('scripts/astra-bench/vscode'),
  '--extensionTestsPath='+resolve('scripts/astra-bench/vscode/import-test.cjs'),root],
  {env,windowsHide:true,stdio:'ignore'})
console.log('Test workspace',project)
let cursor
for(let n=0;n<720;n++) {
  cursor=await readFile(report,'utf8').then(JSON.parse).catch(()=>null)
  if (cursor) break
  if(child.exitCode!==null) break
  await sleep(250)
}
// The test host shuts down the isolated editor after the run. Never remove
// its temporary profile if it is still active.
for(let n=0;n<100 && child.exitCode===null && !child.signalCode;n++) await sleep(200)
if (child.exitCode===null && !child.signalCode) child.unref()
if (!cursor || cursor.error) throw Error(cursor?.error??'No editor result. Check the isolated extension host.')
assert.equal(cursor.rows.length,200)
const worker=new Worker(workerFile,{workerData:{root}})
const sx={rows:[]}
try {
  let seq=0
  async function query(text,path,refresh) {
    const id=++seq
    return new Promise((yes,no)=>{
      const timeout=setTimeout(()=>no(Error('Project worker deadline')),30_000)
      const error=e=>{clearTimeout(timeout);no(e)}
      worker.once('error',error)
      worker.once('message',reply=>{
        clearTimeout(timeout)
        worker.off('error',error)
        if(reply.id!==id || !reply.value) return no(Error('Worker did not return a map'))
        yes(reply.value.map.matches[0])
      })
      worker.postMessage({id,text,path,refresh})
    })
  }
  const warm=await query('@bench/warm','clients/client0.ts',true)
  assert.ok(warm?.workspaceImports?.some(row=>row.path==='packages/warm/start.ts'))
  for (let i=0;i<200;i++) {
    const index=(i*73+17)%200
    const {spec,file}=queries[index]
    const start=performance.now()
    const row=await query(spec,file,false)
    const targets=[...new Set((row?.workspaceImports??[]).filter(x=>x.specifier===spec).map(x=>x.path))]
    sx.rows.push({index,targets,ms:performance.now()-start})
  }
} finally {await worker.terminate()}
assert.equal(createHash('sha256').update(await readFile(workerFile)).digest('hex'),workerSha256,'Worker changed during the run')
const summary={scope:'Warm module entry point resolution on 200 synthetic imports. Different APIs. No model or editing. Wall times are descriptive only.',
  runId,workerSha256,sha256,workspacePackages:26,queries:queries.length,editor:cursor.app,apiVersion:cursor.version,
  sxclaw:gradeImports(queries,sx.rows),other:gradeImports(queries,cursor.rows)}
console.log(JSON.stringify(summary))
await write(resolve('docs/SXCLAW-imports-'+label+'.json'),{...summary,items:queries,engineRows:sx.rows,editorRows:cursor.rows})
if(child.exitCode===0) await rm(project,{recursive:true,force:true,maxRetries:10})
else throw Error('The isolated editor did not close cleanly. Result saved. Profile retained at '+project)
