import type { TemplateFile } from './code-project-templates'

// Keep user input out of executable source. The demo only serves loopback.
const files: Record<string,string> = {
  'schema.sql': String.raw`PRAGMA foreign_keys = ON;
PRAGMA busy_timeout = 5000;
CREATE TABLE IF NOT EXISTS events(
  id INTEGER PRIMARY KEY,
  capacity INTEGER NOT NULL CHECK(capacity BETWEEN 1 AND 100)
);
CREATE TABLE IF NOT EXISTS registrations(
  id INTEGER PRIMARY KEY,
  event INTEGER NOT NULL REFERENCES events(id),
  school TEXT NOT NULL,
  confirmed INTEGER NOT NULL CHECK(confirmed IN (0,1)),
  UNIQUE(event,school)
);
CREATE INDEX IF NOT EXISTS seats ON registrations(event,confirmed);
INSERT OR IGNORE INTO events VALUES(1, 1);
`,

  'store.cjs': String.raw`const {DatabaseSync} = require('node:sqlite')
const {readFileSync} = require('node:fs')
const {join} = require('node:path')

function open(file) {
  const db = new DatabaseSync(file)
  db.exec(readFileSync(join(__dirname, 'schema.sql'), 'utf8'))
  const latest = db.prepare('SELECT id,capacity FROM events ORDER BY id DESC LIMIT 1')
  const rows = db.prepare('SELECT school,confirmed FROM registrations WHERE event=? ORDER BY id')
  const count = db.prepare('SELECT COUNT(*) AS n FROM registrations WHERE event=? AND confirmed=1')
  const insert = db.prepare('INSERT INTO registrations(event,school,confirmed) VALUES (?,?,?) ON CONFLICT(event,school) DO NOTHING')
  const create = db.prepare('INSERT INTO events(capacity) VALUES (?)')
  function transaction(mode, task) {
    db.exec('BEGIN ' + mode)
    try {
      const result = task()
      db.exec('COMMIT')
      return result
    } catch (error) { db.exec('ROLLBACK'); throw error }
  }
  function current() {
    const event = latest.get()
    return {...event, schools:rows.all(event.id)}
  }
  function change(input) {
    return transaction('IMMEDIATE', () => {
      const {id,capacity} = latest.get()
      if (input.event !== id) throw Error('STALE')
      if (input.action === 'create') {
        if (!Number.isInteger(input.capacity) || input.capacity < 1 || input.capacity > 100) throw Error('VALUE')
        create.run(input.capacity)
      } else {
        if (input.action !== 'register' || typeof input.school !== 'string') throw Error('VALUE')
        const school = input.school.trim().replace(/ +/g, ' ').toUpperCase()
        if (!/^[A-Z0-9][A-Z0-9 -]{0,39}$/.test(school)) throw Error('VALUE')
        // Read and reserve the seat while holding the same SQLite write lock.
        const available = count.get(id).n < capacity
        insert.run(id, school, Number(available))
      }
      return current()
    })
  }
  return { change, read: () => transaction('DEFERRED', current), close: () => db.close() }
}
module.exports = {open}
`,

  'server.cjs': String.raw`const http = require('node:http')
const {join} = require('node:path')
const {readFileSync} = require('node:fs')
const {open} = require('./store.cjs')

function application(file = join(__dirname, 'fair.db')) {
  const store = open(file)
  const assets = new Map([['/', ['index.html','text/html']], ['/app.js',['app.js','text/javascript']], ['/style.css',['style.css','text/css']]])
  const server = http.createServer(async (req,res) => {
    const send = (code,body) => {
      res.writeHead(code,{'Content-Type':'application/json'})
      res.end(JSON.stringify(body))
    }
    const port = server.address().port
    const host = req.headers.host
    res.setHeader('Cache-Control','no-store')
    res.setHeader('X-Content-Type-Options','nosniff')
    res.setHeader('Content-Security-Policy',"default-src 'self'; base-uri 'none'; form-action 'none'; object-src 'none'" +
      (process.argv.includes('--preview') ? '' : "; frame-ancestors 'none'"))
    if ((host !== '127.0.0.1:'+port && host !== 'localhost:'+port) ||
        (req.headers.origin !== undefined && req.headers.origin !== 'http://' + host)) return send(403,{error:'Local preview only'})
    try {
      if (req.method === 'GET' && assets.has(req.url)) {
        const [asset,type] = assets.get(req.url)
        res.setHeader('Content-Type',type+'; charset=utf-8')
        return res.end(readFileSync(join(__dirname,'public',asset)))
      }
      if (req.url === '/api/fair') {
        if (req.method === 'GET') return send(200,store.read())
        if (req.method !== 'POST' || req.headers['content-type'] !== 'application/json') return send(415,{error:'Expected JSON'})
        let body=''
        for await (const chunk of req.setEncoding('utf8')) {
          body += chunk
          if (body.length > 1024) return send(413,{error:'Request too large'})
        }
        const input = JSON.parse(body)
        if (!input || typeof input !== 'object') throw Error('VALUE')
        return send(200,store.change(input))
      }
      send(404,{error:'Page unavailable'})
    } catch (error) {
      if (error.message === 'STALE') return send(409,{error:'A new round has begun. Refresh before trying again.'})
      if (error.message === 'VALUE' || error instanceof SyntaxError) return send(400,{error:'Check the seat count or school code.'})
      send(500,{error:'Storage unavailable. Refresh to verify the last action.'})
    }
  })
  server.once('close',store.close)
  return server
}
module.exports = {application}
if (require.main === module) {
  const server = application()
  server.listen(Number(process.env.PORT || 0),'127.0.0.1',()=>console.log('http://127.0.0.1:'+server.address().port))
}
`,

  'check.cjs': String.raw`const {test} = require('node:test')
const assert = require('node:assert/strict')
const {mkdtempSync,rmSync} = require('node:fs')
const {tmpdir} = require('node:os')
const {join} = require('node:path')
const {once} = require('node:events')
const {DatabaseSync} = require('node:sqlite')
const {application} = require('./server.cjs')
const {open} = require('./store.cjs')

test('Concurrent clients, retries, isolation and a cold restart',async t => {
  const folder = mkdtempSync(join(tmpdir(),'sxclaw-fair-'))
  const file = join(folder,'test.db')
  const servers = [application(file),application(file)]
  t.after(async () => {
    for (const server of servers) if (server.listening) await new Promise(resolve => server.close(resolve))
    rmSync(folder,{recursive:true,force:true,maxRetries:3})
  })
  for (const server of servers) {
    server.listen(0,'127.0.0.1')
    await once(server,'listening')
  }
  const request = (body,i=0,extra={}) => fetch('http://127.0.0.1:'+servers[i%2].address().port+'/api/fair',{
    method:'POST',headers:{'Content-Type':'application/json',...extra},body:JSON.stringify(body)
  })
  const payload = {event:1,action:'register',school:'Delta'}
  assert.equal((await request(payload,0,{Origin:'https://example.invalid'})).status,403)
  assert.equal((await request({...payload,school:'<script>'})).status,400)
  let event = 1
  for (const capacity of [1,2,3]) {
    const created = await request({action:'create',event,capacity})
    assert.equal(created.status,200)
    event = (await created.json()).id
    const results = await Promise.all(Array.from({length:32},(_,i) =>
      request({...payload,event,school:'Team '+(i%16)},i)))
    assert.ok(results.every(r=>r.ok))
    await Promise.all(results.map(r=>r.json()))
    assert.equal((await request(payload)).status,409)
    assert.equal((await request({...payload,event,school:' team  0 '})).status,200)
    const db = new DatabaseSync(file,{readOnly:true})
    try {
      const check = db.prepare('SELECT sum(confirmed) AS seats,count(*) AS n FROM registrations WHERE event=?').get(event)
      assert.equal(check.seats,capacity,'Overbooking detected')
      assert.equal(check.n,16,'A retry duplicated a registration')
    } finally { db.close() }
  }
  for (const server of servers) await new Promise(resolve => server.close(resolve))
  const reopened = open(file)
  try { assert.equal(reopened.read().schools.length,16) } finally { reopened.close() }
})
`,

  'build.cjs': String.raw`const {readFileSync,writeFileSync,mkdirSync} = require('node:fs')
const {join,dirname} = require('node:path')
const {execFileSync} = require('node:child_process')
const {createHash} = require('node:crypto')
const manifest = {}
for (const name of ['server.cjs','store.cjs','schema.sql','public/index.html','public/app.js','public/style.css','check.cjs']) {
  const path=join(__dirname,name)
  if (name.endsWith('js')) execFileSync(process.execPath,['--check',path])
  const content=readFileSync(path)
  const dest=join(__dirname,'dist',name)
  mkdirSync(dirname(dest),{recursive:true})
  writeFileSync(dest,content)
  manifest[name]=createHash('sha256').update(content).digest('hex')
}
writeFileSync(join(__dirname,'dist','manifest.json'),JSON.stringify(manifest,null,2))
console.log('Built '+Object.keys(manifest).length+' runtime and test files')
`,

  '.gitignore': String.raw`*.db*
dist/
node_modules/
`,

  'README.md': String.raw`# District Science Fair

A local-only registration exercise for fictional school codes. Requires Node.js 24 or newer. No npm downloads, personal information or external services.

- Run npm run dev and open the printed local URL in SXCLAW Preview.
- Pick one, two or three seats, start a new round, and race four fictional schools. Previous rounds stay in fair.db. Retrying a code cannot create a second entry.
- Run npm test for an independent API and database check on an isolated database. Run npm run check to build and test the output too.
- For a safe debugging exercise, change the strict less-than comparison in store.cjs to less-than-or-equal in a disposable copy. Run npm test, then ask the IDE to fix the failing case without changing tests. Review the diff. Restore the passing comparison before sharing the project.

The demo binds only to loopback. It has no public account system. A real deployment would need authenticated school accounts, authorization, rate limits and managed storage.
`,

  'public/index.html': String.raw`<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>District Science Fair · Admissions</title>
<link rel="stylesheet" href="/style.css">
<script defer src="/app.js"></script>
</head>
<body>
<header><div class="brand"><svg width="32" height="32" viewBox="0 0 32 32" aria-hidden="true"><g fill="none" stroke="currentColor" stroke-width="1.8"><ellipse cx="16" cy="16" rx="15" ry="6" transform="rotate(-38 16 16)"/><ellipse cx="16" cy="16" rx="15" ry="6" transform="rotate(38 16 16)"/></g><circle cx="16" cy="16" r="3" fill="currentColor"/></svg>District Science Fair</div><span class="badge">Local demo</span></header>
<main>
<section class="intro">
<div><small id="round">ADMISSIONS</small><h1>Registration desk</h1><p>One entry per school. Extra teams join the waiting list.</p></div>
<div id="setup" role="group" aria-label="Round settings"><label for="capacity">Seats</label><select id="capacity"><option>1</option><option>2</option><option>3</option></select><button type="button" id="newRound">New round</button></div>
</section>
<div class="layout">
<section class="panel overview">
<small>EXHIBITION HALL</small>
<div class="seat"><strong id="taken">–</strong><span id="total"></span></div>
<div class="track" id="track" aria-hidden="true"></div>
<div class="stats"><span>Confirmed <b id="confirmed">–</b></span><span>Waiting <b id="waiting">–</b></span></div>
<button class="primary" id="race" type="button">Run 4 school requests <span aria-hidden="true">↗</span></button>
<p>Send four requests together and check the saved results.</p>
</section>
<section class="panel">
<div class="bar"><h2>Schools</h2><button id="refresh" type="button">Refresh</button></div>
<div id="signup" role="group" aria-label="Register a school"><label for="school">Sample school code</label><div class="row"><input id="school" placeholder="e.g. TEAM 05" maxlength="40" required autocomplete="off"><button type="button" id="register">Register</button></div></div>
<ol id="entries"></ol>
</section>
</div>
<footer><output id="message" role="status">Loading results…</output><button id="save" type="button" aria-expanded="false" aria-controls="report">View report</button></footer>
<section id="report" class="panel" hidden><label for="receipt">Saved round · select and copy</label><textarea id="receipt" rows="8" readonly></textarea></section>
<p id="verified" role="status" hidden>Registration requests checked against the saved list.</p>
</main>
</body></html>
`,

  'public/style.css': String.raw`*{box-sizing:border-box}
:root{color-scheme:dark;--accent:#c4b5fd;--muted:#b0afbc;--line:#37363e;--mint:#85e1bf}
body{margin:0;color:#f7f6fa;font:15px/1.5 "Segoe UI",system-ui,sans-serif;background:radial-gradient(ellipse at 18% -25%,#2d2542,transparent 56%),#141418;min-height:100vh}
header,main{width:min(92%,1000px);margin:auto}
header,.brand,.intro,.bar,footer,.stats,.row,#setup,li{display:flex;align-items:center;justify-content:space-between;gap:12px}
header{padding:22px 0;border-bottom:1px solid var(--line)}
.brand{font-weight:650;letter-spacing:-.025em;font-size:18px}
svg,small{color:var(--accent)}
.badge,.status{padding:4px 10px;border-radius:20px;background:#20362f;color:var(--mint);font-size:13px;font-weight:600}
.badge{white-space:nowrap;background:#302c40;color:var(--accent)}
.intro{margin:44px 0 26px;align-items:flex-end;flex-wrap:wrap}
small{font-size:11px;font-weight:700;letter-spacing:.16em}
h1,h2,p{margin:0}
h1{font-size:clamp(30px,5vw,46px);line-height:1.2;letter-spacing:-.045em;margin:6px 0}
h2{font-size:21px;letter-spacing:-.03em}
p,label,footer,.stats,#entries:empty:after{color:var(--muted)}
button,input,select{border:1px solid #44434f;color:inherit;background:#2a2a33;font:600 14px "Segoe UI",sans-serif;border-radius:10px;padding:0 14px;height:44px;transition:background .15s,transform .15s}
button,select{cursor:pointer}
button:hover:not(:disabled){background:#3e3c4b}
button:active:not(:disabled){transform:scale(.975)}
:focus-visible{outline:3px solid var(--accent);outline-offset:3px}
:disabled{opacity:.6;cursor:wait}
.layout{display:grid;grid-template-columns:minmax(0, .95fr) minmax(0,1.25fr);align-items:start;gap:18px}
.panel{padding:clamp(18px,3vw,28px);background:#1f1f25;border:1px solid var(--line);border-radius:20px;box-shadow:0 14px 34px #0002}
.overview{background:linear-gradient(125deg,#2c263d,#1e1e24 70%);border-color:#464056}
.seat{margin:12px 0;color:var(--muted);font-size:20px}
strong{font-size:68px;color:white;line-height:1.16;letter-spacing:-.06em;font-weight:600}
.track{display:flex;gap:6px;margin:22px 0 14px}
.track i{height:9px;flex:1;background:#45424d;border-radius:8px}
.track .filled{background:var(--accent)}
b{color:#fff;margin-left:4px}
.primary{background:var(--accent);color:#191527;margin:32px 0 12px;width:100%;height:48px;text-align:left;font-size:15px}
.primary span{float:right}
.primary:hover:not(:disabled){background:#ded4ff}
.overview p,label{font-size:14px}
#signup{margin:20px 0}
.row{margin-top:6px;gap:8px}
input{flex:1;min-width:0;background:#16161b;font-weight:400}
ol{list-style:none;padding:0;margin:0}
#entries:empty:after{content:'Waiting for the first school';display:block;padding:32px 0;text-align:center;border:1px dashed #474553;border-radius:10px}
li{border-top:1px solid var(--line);padding:13px 0;font-weight:600;overflow-wrap:anywhere}
li span{flex-shrink:0}
.wait{background:#393126;color:#f7ce90}
footer{margin:20px 0;flex-wrap:wrap;font-size:14px}
footer button,.bar button{background:transparent}
.error{color:#ffb3af}
#verified{color:var(--mint);margin:12px 0 24px}
#report{margin-bottom:24px}
#receipt{width:100%;display:block;margin-top:10px;background:#16161b;color:inherit;line-height:1.55;padding:14px;border:1px solid var(--line);border-radius:12px}
@media(max-width:740px){.layout{grid-template-columns:1fr}.intro{margin:24px 0 18px}.brand{font-size:16px;gap:6px}.badge{font-size:12px}.seat{margin:6px 0}.primary{margin:18px 0 8px}.track{margin:12px 0}#setup{margin-top:5px}.stats{font-size:14px}}
@media(prefers-reduced-motion:reduce){*{transition:none}}
`,

  'public/app.js': String.raw`const $ = id => document.getElementById(id)
let saved, busy = false
async function api(body) {
  const res = await fetch('/api/fair',body ? {method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)} : {})
  const data = await res.json()
  if (!res.ok) throw Error(data.error)
  return data
}
function show(data) {
  const count = data.schools.filter(s => s.confirmed).length
  saved = data
  $('round').textContent = 'REGISTRATION  /  ROUND '+String(data.id).padStart(2,'0')
  $('capacity').value = String(data.capacity)
  $('taken').textContent = count
  $('total').textContent = ' / '+data.capacity+' seats'
  $('confirmed').textContent = count
  $('waiting').textContent = data.schools.length-count
  $('entries').replaceChildren(...data.schools.map(s=>{
    const item=document.createElement('li'),tag=document.createElement('span')
    item.textContent=s.school
    tag.textContent=s.confirmed?'Confirmed':'Waiting'
    tag.className=s.confirmed?'status':'status wait'
    item.append(tag)
    return item
  }))
  $('track').replaceChildren(...Array.from({length:data.capacity},(_,i)=>{
    const seat=document.createElement('i')
    if(i<count) seat.className='filled'
    return seat
  }))
  if(count!==Math.min(data.capacity,data.schools.length) || new Set(data.schools.map(s=>s.school)).size!==data.schools.length){
    saved=undefined
    throw Error('Seat allocation failed verification. Inspect the saved entries.')
  }
}
async function work(action) {
  if (busy) return
  busy = true
  $('verified').hidden=true
  $('report').hidden=true
  $('save').setAttribute('aria-expanded','false')
  $('message').className=''
  $('message').textContent='Checking saved results…'
  const buttons=document.querySelectorAll('button,input,select')
  buttons.forEach(b=>b.disabled=true)
  try {
    const expected = await action()
    const data=await api()
    show(data)
    if (expected && (expected.id!==data.id || expected.codes.some(code=>!data.schools.some(row=>row.school===code)))) throw Error('Round changed. Review the current list.')
    $('verified').hidden=!expected?.codes.length
    $('message').textContent='Checked '+data.schools.length+' saved entries · Round '+data.id
  } catch(e) {
    saved=undefined
    $('message').className='error'
    $('message').textContent=e.message+' Use Refresh to check the saved state.'
  } finally {
    busy=false
    buttons.forEach(b=>b.disabled=!saved && b.id!=='refresh')
  }
}
$('newRound').onclick=()=>{
  work(async()=>({id:(await api({event:saved.id,action:'create',capacity:Number($('capacity').value)})).id,codes:[]}))
}
function register(codes) {
  return work(async()=>{
    const id=saved.id
    const results=await Promise.allSettled(codes.map(school=>api({event:id,action:'register',school})))
    const failure=results.find(r=>r.status==='rejected')
    if(failure) throw failure.reason
    return {id,codes}
  })
}
$('school').onkeydown=e=>{
  if(e.key==='Enter' && !e.isComposing && !e.repeat) {
    e.preventDefault()
    $('register').click()
  }
}
$('register').onclick=()=>{
  if (!$('school').reportValidity()) return
  register([$('school').value.trim().replace(/ +/g,' ').toUpperCase()])
}
$('race').onclick=()=>register(['NORTH','EAST','SOUTH','WEST'])
$('refresh').onclick=()=>work(async()=>{})
$('save').onclick=()=>{
  if(!saved) return
  const report=$('report')
  report.hidden=!report.hidden
  $('save').setAttribute('aria-expanded',String(!report.hidden))
  if (!report.hidden) {
    $('receipt').value=JSON.stringify(saved,null,2)
    $('receipt').select()
    report.scrollIntoView({block:'nearest'})
  }
}
$('refresh').click()
`
}

export function fairFiles(name: string): TemplateFile[] {
  const manifest = {name, private:true, version:'1.0.0', main:'server.cjs', engines:{node:'>=24'},
    scripts:{dev:'node server.cjs --preview', start:'node server.cjs', test:'node --test check.cjs',
      build:'node build.cjs', check:'npm test && npm run build && node --test dist/check.cjs'}}
  return [{path:'package.json',content:JSON.stringify(manifest,null,2)+'\n'},
    ...Object.entries(files).map(([path,content]) => ({path,content}))]
}
