// Copy into the presentation kit alongside ScienceFair/ and Rehearsal/.
// Validate only the known fixture and one exact repair. No user scripts run.
import { createHash } from 'node:crypto'
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { tmpdir } from 'node:os'
import { fileURLToPath } from 'node:url'
import assert from 'node:assert/strict'

const here = dirname(fileURLToPath(import.meta.url))
const root = existsSync(join(here,'ScienceFair')) ? here : resolve(here,'..','release','SXCLAW-Finalist-Kit')
const selected = process.argv[2] || 'Rehearsal'
assert.ok(['Rehearsal','ScienceFair','reset'].includes(selected), 'Choose Rehearsal, ScienceFair or reset')
const entries = JSON.parse(readFileSync(join(root,'Evidence','baseline.json'),'utf8'))
const digest = content => createHash('sha256').update(content).digest('hex')
const read = (folder, file) => readFileSync(resolve(root,folder,file),'utf8')
const current = read('Rehearsal','store.cjs')
const fixed = read('ScienceFair','store.cjs')
assert.equal(digest(fixed),entries['store.cjs'],'The reference file changed. Return to a fresh copy of the kit.')
const broken = fixed.replace('count.get(id).n < capacity','count.get(id).n <= capacity')
assert.notEqual(fixed,broken)
if (selected === 'reset') {
  assert.ok(current===fixed || current===broken,'There are other edits. Preserve this folder and extract the kit separately.')
  if (current === fixed) {
    const file=join(root,'Rehearsal','store.cjs')
    writeFileSync(file+'.'+Date.now()+'.bak',current,{flag:'wx'})
    writeFileSync(file,broken)
  }
  console.log('Practice case ready. Your database and working example are unchanged.')
} else {
  const temp = mkdtempSync(join(tmpdir(),'sxclaw-test-'))
  try {
    const hashes = {}
    for (const [path,hash] of Object.entries(entries)) {
      assert.match(path,/^(public\/)?[a-z0-9_.-]+$/i)
      const data = read(selected,path)
      hashes[path] = digest(data)
      if (path !== 'store.cjs' || data !== broken) assert.equal(hashes[path],hash,'Unexpected change in '+path+'. Check the diff before testing.')
      const file=join(temp,path)
      mkdirSync(dirname(file),{recursive:true})
      writeFileSync(file,data,{flag:'wx'})
    }
    // Separate copies allow the test runner to check source and output on the exact revision.
    const run = (...args) => {
      const result=spawnSync(process.execPath,args,{cwd:temp,encoding:'utf8',windowsHide:true,timeout:30000})
      if (result.error) throw result.error
      return result
    }
    const first=run('--test','--test-reporter=tap','check.cjs')
    const revision=digest(JSON.stringify(hashes))
    const pass = first.status===0
    if (pass) {
      assert.equal(hashes['store.cjs'],entries['store.cjs'])
      assert.equal(run('build.cjs').status,0,'Build failed')
      assert.equal(run('--test','dist/check.cjs').status,0,'Output failed verification')
    } else {
      assert.match(first.stdout,/Overbooking detected/)
      assert.equal(read(selected,'store.cjs'),broken)
    }
    for (const [file,hash] of Object.entries(hashes)) assert.equal(digest(read(selected,file)),hash,'Revision changed while checking. Run again.')
    const record={project:selected,revision,checkedAt:new Date().toISOString(),unchangedCheck:hashes['check.cjs'],sourcePassed:pass,buildPassed:pass?true:null,
      outcome:pass?'PASS   Source and output passed.':'FAIL   Two teams got one seat.'}
    const dir=join(root,'Runs')
    if(!existsSync(dir)) mkdirSync(dir)
    writeFileSync(join(dir,Date.now()+'-'+selected+'.json'),JSON.stringify(record,null,2),{flag:'wx'})
    console.log('\n'+record.outcome+'\n\nRevision   '+revision.slice(0,12)+'\nTest       '+hashes['check.cjs'].slice(0,12)+'\n\nEvidence saved in Runs.')
    if(!pass) process.exitCode=1
  } finally {rmSync(temp,{force:true,recursive:true,maxRetries:3})}
}
