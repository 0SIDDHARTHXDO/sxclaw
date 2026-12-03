import fs from 'node:fs'
import path from 'node:path'
import { spawnSync } from 'node:child_process'

const root=process.cwd()
const out=path.resolve('docs/implementation/session-ah-titan-evidence/rc2-final')
fs.mkdirSync(out)
const receipts=[]
const node=process.execPath
const cli='node_modules/playwright/cli.js'
const commands=[
 ['unit',['node_modules/vitest/vitest.mjs','run','--reporter=json',`--outputFile=${path.join(out,'unit.json')}`],{}],
 ['redaction',['scripts/redaction-gate.mjs'],{}],
 ['source',[cli,'test','--reporter=line,json',`--output=${path.join(out,'source-results')}`],{PLAYWRIGHT_JSON_OUTPUT_FILE:path.join(out,'source.json')}],
 ['source-visual',['scripts/visual-compare.mjs','--out',path.join(out,'source-visual')],{}],
 ['package',[cli,'test','--config=docs/implementation/session-ah-titan-evidence/playwright.ah-packaged.config.ts'],{
   SXCLAW_PACKAGED_EXECUTABLE:path.resolve('release/session-ah-rc2/win-unpacked/SXCLAW.exe'),
   SXCLAW_PACKAGED_REPORT:path.join(out,'package.json'),SXCLAW_PACKAGED_RESULTS:path.join(out,'package-results'),
   SXCLAW_PACKAGED_LAUNCH_RECEIPTS:path.join(out,'package-launches.jsonl')
 }],
 ['package-visual',['scripts/visual-compare.mjs','--out',path.join(out,'package-visual')],{}],
 ['calibration',['scripts/run-calibration.mjs'],{}],
 ['prd',['scripts/check-prd-coverage.mjs'],{}],
 ['artifacts',['scripts/release-artifact-manifest.mjs','release/session-ah-rc2/win-unpacked',path.join(out,'artifacts.json'),'docs/implementation/session-ah-titan-evidence/rc2-source.json'],{}],
 ['freeze',['scripts/release-source-manifest.mjs','--verify','docs/implementation/session-ah-titan-evidence/rc2-source.json'],{}]
]
for(const [name,args,extra] of commands){
 const fd=fs.openSync(path.join(out,name+'.log'),'wx')
 const startedAt=new Date().toISOString()
 const result=spawnSync(node,args,{cwd:root,env:{...process.env,...extra},windowsHide:true,stdio:['ignore',fd,fd],timeout:3600000})
 fs.closeSync(fd)
 receipts.push({name,command:node,args,startedAt,finishedAt:new Date().toISOString(),exit:result.status,error:result.error?.message??null})
 fs.writeFileSync(path.join(out,'commands.json'),JSON.stringify(receipts,null,2)+'\n')
 console.log(JSON.stringify(receipts.at(-1)))
 if(result.status!==0)break
 if(name==='source'||name==='package'){
   const dest=path.join(out,name+'-performance');fs.mkdirSync(dest)
   for(const file of ['session-p-performance.json','session-p-typing.json','session-q-soak-100.json','session-q-ai-typing.json'])fs.copyFileSync(path.join(root,'docs/perf',file),path.join(dest,file))
 }
}
process.exitCode=receipts.length===commands.length&&receipts.every(r=>r.exit===0)?0:1
