// Exercise the production receipt store across two real Electron processes in a disposable profile.
import { mkdtemp, writeFile, readFile, readdir, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { build } from 'esbuild'
import { spawnSync } from 'node:child_process'
import { createRequire } from 'node:module'
import assert from 'node:assert/strict'

const sandbox = await mkdtemp(join(tmpdir(),'sxclaw-storage-'))
const root = join(sandbox,'receipts')
const script = join(sandbox,'main.cjs')
try {
  await build({entryPoints:['apps/desktop/src/main/operator-progress.ts'],platform:'node',bundle:true,outfile:join(sandbox,'store.cjs')})
  await writeFile(script, String.raw`
    const {app,safeStorage}=require('electron')
    const assert=require('node:assert/strict')
    const {OperatorProgress}=require('./store.cjs')
    app.whenReady().then(async()=>{
      assert(safeStorage.isEncryptionAvailable())
      const open=(account)=>new OperatorProgress(process.env.TEST_STORE,safeStorage,account,'project','private wording',true,[])
      const saved=open('a')
      const demo=[{exe:'paint.exe',role:'button',name:'Resize'}]
      const point={completed:1,total:2,step:4,lastAction:'type',verifiedBy:['calculate (A)'],pending:true}
      if(process.env.TEST_PASS==='write'){
        await saved.saveProgress(point)
        await saved.saveWorkflow(demo)
      } else {
        assert.deepEqual(await saved.loadProgress(),point)
        assert.deepEqual(await saved.loadWorkflow(),demo)
        assert.equal(await open('b').loadWorkflow(),undefined)
        await saved.clear()
        await saved.forgetWorkflow()
      }
      app.exit(0)
    }).catch(e=>{console.error(e);app.exit(1)})
  `)
  for(const pass of ['write','read']){
    const env={...process.env,TEST_STORE:root,TEST_PASS:pass}
    delete env.ELECTRON_RUN_AS_NODE
    const child=spawnSync(createRequire(import.meta.url)('electron'),['--user-data-dir='+join(sandbox,'profile'),script],
      {env,timeout:30000,encoding:'utf8',windowsHide:true})
    assert.equal(child.status,0,child.stderr)
    const files=await readdir(root)
    assert.equal(files.length,pass==='write'?2:0)
    for(const file of files) assert.doesNotMatch(await readFile(join(root,file),'utf8'),/private wording|Resize|calculate/)
    console.log('PASS Electron safeStorage',pass)
  }
} finally {await rm(sandbox,{recursive:true,force:true,maxRetries:3})}
