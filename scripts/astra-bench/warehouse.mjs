import {mkdtemp,cp,readFile,writeFile,rm,mkdir} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {resolve,join} from 'node:path'
import {execFileSync,spawn} from 'node:child_process'
import {setTimeout as sleep} from 'node:timers/promises'
import assert from 'node:assert/strict'

const root = await mkdtemp(join(tmpdir(),'astra-warehouse-'))
const project = join(root,'warehouse')
const report = join(root,'result.json')
const profile = join(root,'profile')
const names = ['ledger.mjs','build.mjs','ledger.test.mjs']
const code = resolve(process.env.ASTRA_CODE_PATH||'.local/astra-phase1/vscode/Code.exe')
const read = async () => Promise.all(names.map(name=>readFile(join(project,name),'utf8')))
const flags = {cwd:project,windowsHide:true,timeout:60_000,encoding:'utf8'}
function check() {
  execFileSync(process.execPath,['--test','ledger.test.mjs'],flags)
  console.log(execFileSync(process.execPath,['build.mjs'],flags).trim())
  console.log(execFileSync(process.platform==='win32'?'python':'python3',['audit.py'],flags).trim())
}
await mkdir(project)
for (const name of [...names,'package.json','audit.py']) {
  await cp(join('examples/warehouse-audit',name),join(project,name))
}
await cp('.local/qa-lsp-phase1/node_modules',join(project,'node_modules'),{recursive:true})
await writeFile(join(project,'jsconfig.json'),JSON.stringify({
  compilerOptions:{allowJs:true,module:'nodenext',target:'es2022'},include:['*.mjs']
}))
await mkdir(join(profile,'User'),{recursive:true})
await writeFile(join(profile,'User/settings.json'),JSON.stringify({
  'workbench.startupEditor':'none','telemetry.telemetryLevel':'off','update.mode':'none',
  'js/ts.tsdk.path':join(project,'node_modules/typescript/lib'),'js/ts.tsserver.useSyntaxServer':'never'
}))
const originals=await read()
const env={...process.env,ASTRA_WAREHOUSE:'1',ASTRA_MEASURE_ROOT:project,ASTRA_MEASURE_JSON:report}
delete env.ELECTRON_RUN_AS_NODE
const child=spawn(code,['--new-window','--disable-workspace-trust','--skip-welcome','--skip-release-notes',
  '--user-data-dir='+profile,'--extensions-dir='+join(root,'extensions'),
  '--extensionDevelopmentPath='+resolve('scripts/astra-bench/vscode'),project],
  {env,windowsHide:true,stdio:'ignore'})
try {
  let verified=false
  for(let i=0;i<450;i++){
    if (!verified && await readFile(report+'.changed','utf8').catch(()=>'')) {
      for (const source of await read()) assert.match(source,/\bInventoryLedger\b/u)
      check()
      verified=true
      await writeFile(report+'.verified','ok')
    }
    const result=await readFile(report,'utf8').then(JSON.parse).catch(()=>null)
    if(result) {
      if(result.error) throw Error(result.error)
      assert.ok(verified && result.undo)
      assert.deepEqual(await read(),originals)
      check()
      console.log('Verified VS Code rename, rebuild and undo',result)
      break
    }
    if(i===449 || child.exitCode!==null) throw Error('No result from VS Code')
    await sleep(200)
  }
} finally {
  for(let i=0;i<50&&child.exitCode===null;i++)await sleep(100)
  if(child.exitCode===null) child.kill()
  else await rm(root,{recursive:true,force:true,maxRetries:8,retryDelay:250})
}
