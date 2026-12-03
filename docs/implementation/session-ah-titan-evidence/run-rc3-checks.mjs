import fs from 'node:fs'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
const out=path.resolve('docs/implementation/session-ah-titan-evidence/rc3-checks')
fs.mkdirSync(out)
const env={...process.env,MAIN_VITE_SUPABASE_URL:'',MAIN_VITE_SUPABASE_PUBLISHABLE_KEY:'',CSC_IDENTITY_AUTO_DISCOVERY:'false'}
for(const key of Object.keys(env))if(/^(?:WIN_)?CSC_(?!IDENTITY_AUTO_DISCOVERY)|^(?:AZURE_|APPLE_|GH_TOKEN$|GITHUB_TOKEN$)/.test(key))delete env[key]
const commands=[
 ['build',['C:/Program Files/nodejs/node_modules/npm/bin/npm-cli.js','run','build']],
 ['package',['docs/implementation/session-ah-titan-evidence/package-ah-03.mjs']],
 ['focused',['node_modules/playwright/cli.js','test','--config=docs/implementation/session-ah-titan-evidence/playwright.ah-packaged.config.ts','schedule-ui.spec.ts','schedule-runtime.spec.ts','renderer-security.spec.ts','voice-lifecycle.spec.ts','approval-ownership.spec.ts','packaged-startup.spec.ts']],
 ['artifact',['scripts/release-artifact-manifest.mjs','release/session-ah-rc3/win-unpacked',path.join(out,'artifacts.json'),'docs/implementation/session-ah-titan-evidence/rc2-source.json']],
 ['redaction',['scripts/redaction-gate.mjs']],
 ['freeze',['scripts/release-source-manifest.mjs','--verify','docs/implementation/session-ah-titan-evidence/rc2-source.json']]
]
Object.assign(env,{SXCLAW_PACKAGED_EXECUTABLE:path.resolve('release/session-ah-rc3/win-unpacked/SXCLAW.exe'),SXCLAW_PACKAGED_REPORT:path.join(out,'package.json'),SXCLAW_PACKAGED_RESULTS:path.join(out,'package-results')})
const receipts=[]
for(const [name,args]of commands){
 const fd=fs.openSync(path.join(out,name+'.log'),'wx');const startedAt=new Date().toISOString()
 const r=spawnSync(process.execPath,args,{env,stdio:['ignore',fd,fd],windowsHide:true,timeout:1800000});fs.closeSync(fd)
 receipts.push({name,args,startedAt,finishedAt:new Date().toISOString(),exit:r.status,error:r.error?.message??null})
 fs.writeFileSync(path.join(out,'commands.json'),JSON.stringify(receipts,null,2)+'\n');console.log(JSON.stringify(receipts.at(-1)))
 if(r.status!==0)break
}
process.exitCode=receipts.length===commands.length&&receipts.every(r=>r.exit===0)?0:1
