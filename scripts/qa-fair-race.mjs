// Run with Node 24+. Two independent services compete for a single SQLite file.
// Only generated code runs, inside a temporary directory with no accounts.
import { createHash } from 'node:crypto'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { mkdtemp, mkdir, writeFile, readFile, rm } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { tmpdir } from 'node:os'
import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'

// Use the same test against the repository generator or a verified kit copy.
// Never execute the working tree directly or touch the presenter's database.
async function source() {
  if (process.argv[2] === undefined) {
    const { fairFiles } = await import('../apps/desktop/src/main/code-fair-template.ts')
    return fairFiles('fair-race')
  }
  const project = process.argv[2]
  assert.ok(['Rehearsal','ScienceFair'].includes(project), 'Choose Rehearsal or ScienceFair')
  const entries = JSON.parse(await readFile(new URL('./Evidence/baseline.json',import.meta.url),'utf8'))
  const files = []
  for (const [path, hash] of Object.entries(entries)) {
    assert.match(path,/^(public\/)?[a-z0-9_.-]+$/i)
    const content = await readFile(new URL('./'+project+'/'+path,import.meta.url))
    assert.equal(createHash('sha256').update(content).digest('hex'),hash,
      'Check the saved repair before testing concurrent requests. File changed in '+path)
    files.push({path,content})
  }
  return files
}

const cwd = await mkdtemp(join(tmpdir(), 'science-fair-dual-'))
const children = new Set()
async function boot() {
  const child = spawn(process.execPath, ['server.cjs'], {
    cwd, env:{...process.env, PORT:'0'}, windowsHide:true, stdio:['ignore','pipe','inherit']
  })
  children.add(child)
  child.once('exit', () => children.delete(child))
  const [line] = await once(child.stdout, 'data', {signal:AbortSignal.timeout(15000)})
  const url = String(line).trim()
  assert.match(url, /^http:\/\/127\.0\.0\.1:\d+$/)
  return url + '/api/fair'
}
async function stop() {
  await Promise.all([...children].map(async child => {
    const closed = once(child,'close')
    child.kill()
    await closed
  }))
}
async function post(url, body, status = 200) {
  const result = await fetch(url, {method:'POST', headers:{'Content-Type':'application/json'},
    body:JSON.stringify(body), signal:AbortSignal.timeout(15000)})
  const data = await result.json()
  assert.equal(result.status,status, 'Event '+body.event+' / '+body.action+' expected HTTP '+status+
    ', received HTTP '+result.status+' '+(data.error ?? ''))
  return data
}
try {
  for (const {path,content} of await source()) {
    const file=join(cwd,path)
    await mkdir(dirname(file), {recursive:true})
    await writeFile(file, content, {flag:'wx'})
  }
  // The two-process stress run shares one disposable DB. Establish WAL before
  // either server starts, so readers do not block writers. The application
  // template and its own default single-process database are untouched.
  const setup = new DatabaseSync(join(cwd,'fair.db'))
  let journal
  try {
    journal = setup.prepare('PRAGMA journal_mode=WAL').get().journal_mode
    assert.equal(journal,'wal')
  } finally { setup.close() }
  const urls = [await boot(),await boot()]
  assert.notEqual(urls[0],urls[1])
  let event = 1
  const receipts=[]
  for (const [distinct,capacity] of [[2,1],[4,2],[4,3],[50,1],[100,60]]) {
    const previous = event
    event = (await post(urls[0], {action:'create',event,capacity})).id
    const school = i => ({action:'register',school:'School '+i,event})
    await Promise.all(Array.from({length:distinct}, (_,i) =>
      Promise.all([post(urls[i%2],school(i)),post(urls[1-i%2],school(i))])))
    await post(urls[1], {...school(0),event:previous},409)
    const db=new DatabaseSync(join(cwd,'fair.db'),{readOnly:true})
    try {
      const row=db.prepare('SELECT count(*) AS total, count(DISTINCT school) AS schools, sum(confirmed) AS confirmed FROM registrations WHERE event=?').get(event)
      assert.deepEqual({...row},{total:distinct,schools:distinct,confirmed:capacity})
      receipts.push({event,requests:distinct*2,capacity,...row,waiting:row.total-row.confirmed})
    } finally {db.close()}
  }
  await stop()
  const reopened = await (await fetch(await boot())).json()
  assert.equal(reopened.id,event)
  assert.equal(reopened.schools.length,100)
  assert.equal(reopened.schools.filter(s=>s.confirmed).length,60)
  const result = {services:2,journal,restart:true,rounds:receipts}
  if (process.argv[2] && !process.argv.includes('--json')) {
    console.log('\n'+process.argv[2]+'  /  Two local servers  /  SQLite WAL  /  Two requests per school\n')
    console.table(receipts.map(({event,...row})=>row))
    console.log('PASS   No duplicate records, no excess seats. Final totals survived restart.')
  } else console.log(JSON.stringify(result,null,2))
} finally {
  await stop()
  await rm(cwd,{recursive:true,force:true,maxRetries:5})
}
