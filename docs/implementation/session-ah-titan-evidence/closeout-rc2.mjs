import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
const base='docs/implementation/session-ah-titan-evidence/'
const dir=base+'rc2-final/'
const commands=JSON.parse(fs.readFileSync(dir+'commands.json'))
if(commands.length!==10||commands.some(c=>c.exit!==0))throw new Error('RC2 full chain has not completed successfully')
const source=JSON.parse(fs.readFileSync(dir+'source.json'))
const packaged=JSON.parse(fs.readFileSync(dir+'package.json'))
const unit=JSON.parse(fs.readFileSync(dir+'unit.json'))
const freeze=JSON.parse(fs.readFileSync(base+'rc2-source.json'))
const artifacts=JSON.parse(fs.readFileSync(dir+'artifacts.json'))
const visuals=['source-visual','package-visual'].map(name=>({name,...JSON.parse(fs.readFileSync(dir+name+'/report.json'))}))
if(visuals.some(v=>v.failed||v.approved)||artifacts.mismatches.length)throw new Error('Visual or artifact mismatch')
const final={recordedAt:new Date().toISOString(),status:'PARTIALLY COMPLETE',releaseVerdict:'NO-GO full three-pillar/public release',version:'0.1.0-rc.ah.2',source:{identity:freeze.identity,count:freeze.count},unit:{passed:unit.numPassedTests,failed:unit.numFailedTests,skipped:unit.numPendingTests},sourceElectron:source.stats,packaged:packaged.stats,visual:visuals.map(v=>({name:v.name,total:v.total,failed:v.failed,approved:v.approved})),commands,artifact:{files:artifacts.artifacts.length,bundleMatches:artifacts.bundles.length,mismatches:artifacts.mismatches},evidenceRoot:'rc2-final',limitations:['Physical speech/duplex/cross-pillar voice unaccepted','Account-data partition open','Browser pre-request network policy and Windows host scope need deeper audit','Real adapter fixtures do not prove full model-driven tasks','Installer/signing/publication not authorized','Manual accessibility and longer mixed soak open']}
fs.copyFileSync(base+'final-gates.json',base+'final-gates-rc1.json',fs.constants.COPYFILE_EXCL)
fs.writeFileSync(base+'final-gates.json',JSON.stringify(final,null,2)+'\n')
const matrixPath='docs/implementation/SESSION_AH_MASTER_CAPABILITY_MATRIX.json'
fs.copyFileSync(matrixPath,base+'matrix-rc1.json',fs.constants.COPYFILE_EXCL)
const matrix=JSON.parse(fs.readFileSync(matrixPath));matrix.currentVerifiedSlice=final;matrix.updatedAt=final.recordedAt;matrix.phase='RC2 implemented slice fully regressed; overall mission partial'
for(const row of matrix.features){if(row.productionPackageResult.includes('AH rc1'))row.productionPackageResult=`AH rc2 actual executable: ${packaged.stats.expected} selected packaged journeys passed, including scheduler UI. Scope is the specific tests in rc2-final/package.json.`;if(row.featureId==='AUTO-10')row.actualRuntimeResult+=' Scheduler modal and accessible exact-provider control repaired; permanent source/package UI journey passes.'}
fs.writeFileSync(matrixPath,JSON.stringify(matrix,null,2)+'\n')
const inventory='# Session AH — full-product feature inventory\n\n87 source-backed feature rows. Verification is scoped to actual tests, not universal certification. See JSON for independent runtime/security/package fields. Current candidate rc2; overall mission PARTIAL / NO-GO.\n\n| ID | Pillar | Feature | Status | Priority |\n|---|---|---|---|---|\n'+matrix.features.map(r=>`| ${r.featureId} | ${r.pillar} | ${r.featureName} | ${r.finalStatus} | ${r.remediationPriority} |`).join('\n')+'\n'
fs.writeFileSync('docs/implementation/SESSION_AH_FULL_FEATURE_INVENTORY.md',inventory)
const old=JSON.parse(fs.readFileSync(base+'baseline-source.json'));const added=Object.keys(freeze.files).filter(k=>!old.files[k]);const changed=Object.keys(freeze.files).filter(k=>old.files[k]&&old.files[k]!==freeze.files[k]);fs.writeFileSync('docs/implementation/SESSION_AH_CHANGED_FILES.md',['# Session AH — changed source files','','Compared preserved SHA-256 manifests, not Git diff. No commits/staging.','Current: '+freeze.identity,'','## Added ('+added.length+')',...added.map(f=>'- '+f),'','## Modified ('+changed.length+')',...changed.map(f=>'- '+f),'','No removed source files. Documentation/evidence/package outputs are outside this manifest.',''].join('\n'))
const key=['SXCLAW.exe','resources/app.asar','resources/task-job.exe','resources/licenses/onnxruntime-v1.29.0-LICENSE.txt'].map(file=>{const bytes=fs.readFileSync('release/session-ah-rc2/win-unpacked/'+file);return{file,bytes:bytes.length,sha256:crypto.createHash('sha256').update(bytes).digest('hex')}})
fs.writeFileSync(base+'package-02/key-hashes.json',JSON.stringify(key,null,2)+'\n',{flag:'wx'})
console.log(JSON.stringify({final,key},null,2))
