// Creates fresh rehearsal material from the desktop app's current generators.
// Does not include accounts, a provider connection, a release feed or a binary.
import { build } from 'esbuild'
import { resultsPage } from './competition-results.mjs'
import { mkdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createHash } from 'node:crypto'
import { spawnSync } from 'node:child_process'
import assert from 'node:assert/strict'
import { fairFiles } from '../apps/desktop/src/main/code-fair-template.ts'

const source = dirname(fileURLToPath(import.meta.url))
const root = resolve(source,'..')
const out = resolve(process.argv[2] || join(root,'release','SXCLAW-Competition-73'))
if (existsSync(out)) throw Error('Choose a new folder. Existing practice files are preserved.')
if (Number(process.versions.node.split('.')[0]) < 24) throw Error('Node.js 24+ is required')
const compiled = await build({
  entryPoints:[join(root,'apps/desktop/src/main/code-record-template.ts')],
  platform:'node',bundle:true,format:'esm',write:false
})
const { recordAppFiles } = await import('data:text/javascript;base64,'+Buffer.from(compiled.outputFiles[0].contents).toString('base64'))
const files = fairFiles('district-fair')
const club = recordAppFiles('club-desk','Club desk','Teams: School, Project, Category\nRooms: Lab, Capacity')
const save = (path,data) => {
  assert.match(path,/^(?:[a-z0-9_. -]+\/)*[a-z0-9_. -]+$/i)
  assert.ok(!path.split('/').includes('..'))
  const file = join(out,path)
  mkdirSync(dirname(file),{recursive:true})
  writeFileSync(file,data,{flag:'wx'})
}
const digest = text => createHash('sha256').update(text).digest('hex')
const hashes = {}
for (const {path,content} of files) {
  save('ScienceFair/'+path,content)
  hashes[path]=digest(content)
  const practice = path==='store.cjs' ? content.replace('count.get(id).n < capacity','count.get(id).n <= capacity') : content
  if(path==='store.cjs') assert.notEqual(content,practice)
  save('Rehearsal/'+path,practice)
}
for (const {path,content} of club) save('ClubDesk/'+path,content)
save('Evidence/baseline.json',JSON.stringify(hashes,null,2))
save('Load test.mjs',readFileSync(join(source,'qa-fair-race.mjs')))
save('verify.mjs',readFileSync(join(source,'verify-science-fair-demo.mjs')))
save('Open First.html',readFileSync(join(source,'competition-rehearsal.html')))
for (const [label,command] of [
  ['Check practice','node verify.mjs Rehearsal'],
  ['Reset practice','node verify.mjs reset'],
  ['Check reference','node verify.mjs ScienceFair'],
  ['Test 200 requests','node "Load test.mjs" Rehearsal'],
  ['Start fair','cd ScienceFair && node server.cjs'],
  ['Start club desk','cd ClubDesk && node server.cjs']
]) {
  save(label+'.cmd','@echo off\r\ncd /d "%~dp0" || exit /b 1\r\n'+command+'\r\npause\r\n')
}
const run = (dir,args,expected=0) => {
  const result=spawnSync(process.execPath,args,{cwd:join(out,dir),encoding:'utf8',windowsHide:true,timeout:30_000})
  if(result.error)throw result.error
  assert.equal(result.status,expected,result.stderr.slice(-500))
  return result.stdout
}
assert.match(run('',['verify.mjs','Rehearsal'],1),/Two teams got one seat/)
assert.match(run('',['verify.mjs','ScienceFair']),/Source and output passed/)
run('ClubDesk',['--test','records.test.cjs'])
run('ClubDesk',['build.cjs'])
const load = JSON.parse(run('', ['Load test.mjs','ScienceFair','--json']))
assert.equal(load.rounds.at(-1).requests,200)
save('Evidence/load-test.json', JSON.stringify(load,null,2))
save('Results.html', resultsPage(out, load))
console.log('Verified the deliberate failure, reference source and build, ClubDesk API and build.',out)
