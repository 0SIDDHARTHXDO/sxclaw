import type { TemplateFile } from './code-project-templates'

// Embedded, network-free scaffold. Keep project names out of executable files.
const sources: Record<string,string> = {
  'schema.sql': String.raw`BEGIN IMMEDIATE;
CREATE TABLE IF NOT EXISTS accounts (
  id INTEGER PRIMARY KEY, name TEXT NOT NULL UNIQUE, salt TEXT NOT NULL, digest TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS sessions (
  hash TEXT PRIMARY KEY, account INTEGER NOT NULL REFERENCES accounts(id), expires INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS tasks (
  id INTEGER PRIMARY KEY AUTOINCREMENT, owner INTEGER NOT NULL REFERENCES accounts(id),
  title TEXT NOT NULL CHECK(length(title) BETWEEN 1 AND 160),
  stage INTEGER NOT NULL DEFAULT 0 CHECK(stage BETWEEN 0 AND 2),
  version INTEGER NOT NULL DEFAULT 1
);
CREATE INDEX IF NOT EXISTS by_owner ON tasks(owner, id);
PRAGMA user_version=1;
COMMIT;
`,

  'store.cjs': String.raw`const { DatabaseSync } = require('node:sqlite')
const { readFileSync, mkdirSync } = require('node:fs')
const { join, dirname } = require('node:path')

function openStore(filename) {
  if (filename !== ':memory:') mkdirSync(dirname(filename), { recursive: true })
  const db = new DatabaseSync(filename)
  try {
    db.exec('PRAGMA foreign_keys=ON; PRAGMA busy_timeout=3000')
    const {user_version} = db.prepare('PRAGMA user_version').get()
    if (user_version > 1) throw Error('Database is newer than this server. Restore a matching backup.')
    if (!user_version) db.exec(readFileSync(join(__dirname, 'schema.sql'), 'utf8'))
    return db
  } catch (error) {
    db.close()
    throw error
  }
}
module.exports = { openStore }
`,

  'server.cjs': String.raw`const { createServer } = require('node:http')
const { join } = require('node:path')
const { readFileSync } = require('node:fs')
const { randomBytes, createHash, scrypt, timingSafeEqual } = require('node:crypto')
const derive = require('node:util').promisify(scrypt)
const { openStore } = require('./store.cjs')
const sha = value => createHash('sha256').update(value).digest('hex')
const assets = new Map([['/', ['index.html','text/html']], ['/app.js',['app.js','text/javascript']], ['/style.css',['style.css','text/css']]])

function application(file = process.env.BOARD_DB || join(__dirname, 'data', 'board.db')) {
  const db = openStore(file)
  const preview = process.argv.includes('--preview') && process.env.BOARD_CONTAINER !== '1'
  const attempts = new Map()
  let hashing = 0
  const server = createServer(async (req, res) => {
    res.setHeader('X-Content-Type-Options','nosniff')
    res.setHeader('Content-Security-Policy',"default-src 'self'; base-uri 'none'; form-action 'self'; frame-ancestors " + (preview ? "file:" : "'none'"))
    res.setHeader('Cache-Control','no-store')
    const send = (status, data) => {
      res.writeHead(status, {'Content-Type':'application/json; charset=utf-8'})
      res.end(JSON.stringify(data))
    }
    try {
      const path = req.url
      const method = req.method
      const host = req.headers.host ?? ''
      if (!/^(127\.0\.0\.1|localhost)(:\d{1,5})?$/.test(host)) return send(403,{error:'Local access only'})
      if (method === 'GET' && assets.has(path)) {
        const [name,mime] = assets.get(path)
        const body = readFileSync(join(__dirname, 'public', name))
        res.writeHead(200, {'Content-Type':mime+'; charset=utf-8'})
        return res.end(body)
      }
      if (method === 'GET' && path === '/health') return send(200,db.prepare('SELECT 1 AS ready').get())
      const embedded = preview && req.headers['x-orbit-preview'] === '1'
      const keyName = embedded ? '__Host-orbitPreview' : 'board'
      const cookieFlags = embedded ? '; HttpOnly; Path=/; Secure; SameSite=None; Partitioned' : '; HttpOnly; Path=/; SameSite=Strict'
      const session = (req.headers.cookie || '').split(/;\s*/).find(text => text.startsWith(keyName+'='))
      const sid = sha(session?.slice(keyName.length+1) || '')
      let body = {}
      if (method !== 'GET') {
        if (req.headers.origin !== 'http://' + host || req.headers['content-type'] !== 'application/json')
          return send(403,{error:'Use this app from its local address'})
        let raw = ''
        req.setEncoding('utf8')
        for await (const chunk of req) {
          raw += chunk
          if (raw.length > 4096) return send(413,{error:'Request too large'})
        }
        try { body = JSON.parse(raw) } catch { return send(400,{error:'Invalid JSON'}) }
        if (!body || typeof body !== 'object' || Array.isArray(body)) return send(400,{error:'Invalid request'})
      }
      if (method === 'POST' && (path === '/api/register' || path === '/api/login')) {
        const ip = req.socket.remoteAddress
        const now = Date.now()
        const times = (attempts.get(ip) || []).filter(t => t > now - 60000)
        if (times.length >= 12 || hashing >= 2) return send(429,{error:'Please try again in a minute'})
        attempts.set(ip,[...times,now])
        const {name, password} = body
        if (typeof name !== 'string' || !/^[a-zA-Z0-9_-]{3,32}$/.test(name) ||
          typeof password !== 'string' || password.length < 12 || password.length > 128)
          return send(400,{error:'Use 3–32 letters, digits, _ or - and a password of 12–128 characters'})
        const account = name.toLowerCase()
        const previous = db.prepare('SELECT * FROM accounts WHERE name=?').get(account)
        const salt = previous?.salt ?? randomBytes(16).toString('hex')
        hashing++
        let key
        try { key = await derive(password, salt, 64, {N:131072,r:8,p:1,maxmem:192*1024*1024}) }
        finally { hashing-- }
        let id = previous?.id
        if (path === '/api/register') {
          const created = db.prepare('INSERT OR IGNORE INTO accounts(name,salt,digest) VALUES (?,?,?)').run(account,salt,key.toString('hex'))
          if (!created.changes) return send(409,{error:'Choose another username'})
          id = created.lastInsertRowid
        } else if (!previous || !timingSafeEqual(key,Buffer.from(previous.digest,'hex'))) {
          return send(401,{error:'Check your username and password'})
        }
        const token = randomBytes(32).toString('hex')
        db.prepare('DELETE FROM sessions WHERE expires<=? OR hash=?').run(now,sid)
        db.prepare('INSERT INTO sessions VALUES(?,?,?)').run(sha(token),id,now+28800000)
        res.setHeader('Set-Cookie',keyName+'='+token+cookieFlags+'; Max-Age=28800')
        return send(200,{name:account})
      }
      const user = db.prepare('SELECT a.id,a.name FROM accounts a JOIN sessions s ON s.account=a.id WHERE s.hash=? AND s.expires>?').get(sid,Date.now())
      if (!user) return send(401,{error:'Please sign in'})
      if (method === 'POST' && path === '/api/logout') {
        db.prepare('DELETE FROM sessions WHERE hash=?').run(sid)
        res.setHeader('Set-Cookie',keyName+'='+cookieFlags+'; Max-Age=0')
        return send(200,{signedOut:true})
      }
      if (method === 'GET' && (path === '/api/tasks' || path.startsWith('/api/tasks?'))) {
        const cursor = /^\/api\/tasks(?:\?before=([1-9]\d{0,15}))?$/.exec(path)
        const before = Number(cursor?.[1] ?? Number.MAX_SAFE_INTEGER)
        if (!cursor || !Number.isSafeInteger(before)) return send(400,{error:'Invalid page'})
        const page = db.prepare('SELECT id,title,stage,version FROM tasks WHERE owner=? AND id<? ORDER BY id DESC LIMIT 61').all(user.id,before)
        return send(200,{name:user.name,tasks:page.slice(0,60),next:page.length>60 ? page[59].id : null})
      }
      if (method === 'POST' && path === '/api/tasks') {
        const title = typeof body.title === 'string' ? body.title.trim() : ''
        if (!title || title.length > 160) return send(400,{error:'Enter a task of 1–160 characters'})
        const row = db.prepare('INSERT INTO tasks(owner,title) VALUES(?,?)').run(user.id,title)
        return send(201,{id:row.lastInsertRowid})
      }
      const match = /^\/api\/tasks\/(\d+)$/.exec(path)
      if (match && (method === 'PATCH' || method === 'DELETE')) {
        const {stage,version} = body
        const rename = method === 'PATCH' && Object.hasOwn(body,'title')
        const title = typeof body.title === 'string' ? body.title.trim() : ''
        if (!Number.isSafeInteger(version) || version < 1 ||
            (method === 'PATCH' && (rename ? !title || title.length > 160 || stage !== undefined : ![0,1,2].includes(stage))))
          return send(400,{error:'Invalid change'})
        const args = [match[1],user.id,version]
        const row = method === 'DELETE'
          ? db.prepare('DELETE FROM tasks WHERE id=? AND owner=? AND version=?').run(...args)
          : rename ? db.prepare('UPDATE tasks SET title=?,version=version+1 WHERE id=? AND owner=? AND version=?').run(title,...args)
          : db.prepare('UPDATE tasks SET stage=?,version=version+1 WHERE id=? AND owner=? AND version=?').run(stage,...args)
        return row.changes ? send(200,{saved:true}) : send(409,{error:'Task unavailable or changed. Reload and try again.'})
      }
      send(404,{error:'No such route'})
    } catch {
      if (!res.headersSent) send(500,{error:'Could not complete the request'})
      else res.destroy()
    }
  })
  server.once('close', () => db.close())
  return server
}
module.exports = {application}
if (require.main === module) {
  const server = application()
  const host = process.env.BOARD_CONTAINER === '1' ? '0.0.0.0' : '127.0.0.1'
  server.listen(Number(process.env.PORT ?? 0),host,() => console.log('Board ready at http://127.0.0.1:' + server.address().port))
}
`,

  'public/index.html': String.raw`<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
  <title>Orbit · Project board</title>
  <link rel="stylesheet" href="/style.css"><script src="/app.js" defer></script>
</head>
<body>
  <header><span class="brand"><i></i>Orbit</span><span id="name"></span><button id="logout" hidden>Sign out</button></header>
  <main>
    <section id="account" hidden>
      <div class="art" aria-hidden="true"><div class="planet"></div><b></b><i></i><i></i><i></i></div>
      <div class="welcome">
        <small>PERSONAL WORKSPACE</small><h1>Your next move.</h1>
        <p>Plan your day and follow each task through to completion.</p>
        <form id="auth">
          <label>Username<input name="name" autocomplete="username" required minlength="3" maxlength="32" pattern="[a-zA-Z0-9_\-]+"></label>
          <label>Password<input id="password" type="password" name="password" autocomplete="current-password" required minlength="12" maxlength="128"></label>
          <p id="hint">Use at least 12 characters.</p>
          <button class="primary" id="submit">Sign in</button>
        </form>
        <button id="switch">Create a new account</button>
      </div>
    </section>
    <section id="board" hidden>
      <small>MY WORKSPACE</small><h1>Project board</h1>
      <p id="summary" aria-live="polite"></p>
      <form id="add"><input type="text" id="title" aria-label="Task title" placeholder="What needs doing?" name="title" required maxlength="160"><button class="primary" id="create"><span aria-hidden="true">+</span> Add task</button></form>
      <nav id="pages" aria-label="Board pages" hidden><button id="newer">Newer</button><span id="page"></span><button id="older">Older</button></nav>
      <div id="columns"></div>
    </section>
    <p id="alert" role="alert"></p>
  </main>
</body></html>
`,

  'public/style.css': String.raw`*{box-sizing:border-box}
:root{font:16px/1.5 "Segoe UI",system-ui,sans-serif;color:#202621;background:#f8f8f4;--fern:#144635;--stone:#e0e4dc}
body{margin:0}
body [hidden],#board[hidden],#account[hidden]{display:none}
header,.brand,#add,.actions{display:flex;align-items:center;gap:12px}
header{padding:16px 5vw;border-bottom:1px solid var(--stone);min-height:76px}
.brand{margin-right:auto;font-size:24px;font-weight:700;letter-spacing:-1px}
.brand i{width:27px;height:27px;background:var(--fern);border-radius:100%;position:relative}
.brand i:before{content:'';position:absolute;inset:8px -6px;border:2px solid #bf552b;border-radius:100%;transform:rotate(-32deg)}
main{width:min(1180px,90vw);margin:clamp(32px,7vh,90px) auto}
#account{display:grid;grid-template-columns:1fr 1fr;background:white;border-radius:24px;overflow:hidden;border:1px solid var(--stone)}
.welcome{padding:clamp(28px,5vw,78px)}
.art{background:#123b30;position:relative;overflow:hidden;isolation:isolate}
.art:before{content:'';position:absolute;inset:0;background:radial-gradient(#dbe7da55 .85px,transparent 1px) 0 0/24px 24px}
.planet,.art i,.art b{position:absolute;border-radius:50%;top:50%;left:50%;transform:translate(-50%,-50%) rotate(-34deg)}
.planet{width:61%;aspect-ratio:1;background:radial-gradient(circle at 33% 25%,#ffe1a9,#ec8951 40%,#b44923 65%,#522815 95%);box-shadow:0 36px 80px #06181277}
.art i{width:98%;height:23%;border:1px solid #ffebcdc7;border-top-color:transparent}
.art i:nth-last-child(2){width:113%;height:34%}
.art i:last-child{width:132%;height:46%}
.art b{width:6%;aspect-ratio:1;background:#f0e6cd;left:85%;top:40%}
small{font-size:12px;font-weight:700;letter-spacing:.14em;color:#487664}
h1{font-size:clamp(32px,4vw,56px);letter-spacing:-.055em;line-height:1.08;margin:14px 0}
p{color:#555f59;margin:10px 0 26px}
button,input{font:inherit;min-height:44px;border-radius:10px;border:1px solid #cdd5ce;padding:9px 14px;background:white;color:inherit}
button{font-weight:600;cursor:pointer;transition:background .14s,box-shadow .14s}
button:hover{background:#eef2ee;box-shadow:0 2px 8px #152b2312}
button:active{box-shadow:inset 0 1px 4px #142a2533}
:focus-visible{outline:3px solid #b7652e;outline-offset:2px}
.primary{background:var(--fern);color:white;border-color:transparent}
.primary:hover{background:#20654e}
button:disabled{opacity:.65;cursor:wait}
input{width:100%;min-width:0;margin-top:6px}
label{display:block;font-size:14px;font-weight:600;margin-top:16px}
#auth input{font-size:16px;font-weight:400}
#hint{font-size:14px;margin:6px 0 22px}
#submit,#switch{width:100%}
#switch{margin-top:10px;border:0;color:var(--fern)}
#columns{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:18px}
#add{max-width:590px;margin-bottom:32px}
#add input{margin:0}
#add button{white-space:nowrap}
#pages{margin:0 0 20px;text-align:right}
#page{margin:0 12px;font-size:14px}
button:disabled{opacity:.55;cursor:default}
#columns section{background:#eef0eb;border:1px solid var(--stone);border-radius:16px;padding:16px;min-height:224px}
h2{font-size:16px;margin:0 0 16px;display:flex;align-items:center;gap:8px}
h2:before{content:'';width:9px;height:9px;background:#7b8384;border-radius:50%}
section:nth-child(2)>h2:before{background:#cd6e33}
section:nth-child(3)>h2:before{background:#298457}
article{background:white;padding:16px;border-radius:12px;border:1px solid var(--stone);box-shadow:0 2px 5px #1d332009;margin-bottom:12px}
article p{color:inherit;overflow-wrap:anywhere;margin:0 0 18px;font-weight:500}
.actions{flex-wrap:wrap;gap:6px}
.actions button{font-size:14px;padding:7px 11px}
#alert{color:#982b25;margin:12px auto;text-align:center}
#name{max-width:32vw;overflow:hidden;text-overflow:ellipsis}
@media(max-width:780px){#account,#columns{grid-template-columns:1fr}.art{height:135px}.planet{max-width:180px}#columns section{min-height:100px}#name{font-size:14px}}
`,

  'public/app.js': String.raw`const $ = id => document.getElementById(id)
const stages = ['To do','In progress','Done']
let registration = false, busy = false
const cursors = []
async function api(path, body, method = 'POST') {
  const headers = {}
  if (window.self !== window.top) headers['X-Orbit-Preview'] = '1'
  if (body !== undefined) headers['Content-Type'] = 'application/json'
  const response = await fetch(path, {headers,method:body === undefined ? 'GET' : method,body:JSON.stringify(body)})
  const data = await response.json()
  if (response.status === 401 && path.startsWith('/api/tasks')) return null
  if (!response.ok) throw Error(data.error || 'Request failed')
  return data
}
function button(text, action) {
  const el = document.createElement('button')
  el.textContent = text
  el.onclick = () => perform(action)
  return el
}
async function refresh() {
  const data = await api('/api/tasks'+(cursors.length ? '?before='+cursors.at(-1) : ''))
  if (data && !data.tasks.length && cursors.length) {
    cursors.pop()
    return refresh()
  }
  $('account').hidden = !!data
  $('board').hidden = $('logout').hidden = !data
  $('name').textContent = data?.name || ''
  $('columns').replaceChildren()
  if (!data) {
    cursors.length = 0
    $('pages').hidden = true
    $('summary').textContent = ''
    $('add').reset()
    return
  }
  const {tasks,next} = data
  $('pages').hidden = !next && !cursors.length
  $('page').textContent = 'Page ' + (cursors.length+1)
  $('newer').disabled = !cursors.length
  $('older').disabled = !next
  $('newer').onclick = () => perform(() => cursors.pop())
  $('older').onclick = () => perform(() => cursors.push(next))
  $('summary').textContent = tasks.length ? tasks.filter(task=>task.stage===2).length+' of '+tasks.length+' complete'+($('pages').hidden?'':' on this page') : 'Add your first task to get started.'
  stages.forEach((label,stage) => {
    const lane = document.createElement('section')
    const heading = document.createElement('h2')
    const items = tasks.filter(task => task.stage === stage)
    heading.textContent = label + ' · ' + items.length
    lane.append(heading)
    for (const task of items) {
      const card = document.createElement('article')
      const title = document.createElement('p')
      title.textContent = task.title
      const actions = document.createElement('div')
      actions.className = 'actions'
      const change = next => api('/api/tasks/'+task.id,{stage:next,version:task.version},'PATCH')
      if (stage > 0) actions.append(button('Back',()=>change(stage-1)))
      if (stage < 2) actions.append(button(stage ? 'Finish' : 'Start',()=>change(stage+1)))
      const edit = document.createElement('button')
      edit.textContent = 'Edit'
      edit.onclick = () => {
        const field = document.createElement('input')
        field.setAttribute('aria-label','Edit task title')
        field.value = task.title
        field.maxLength = 160
        const cancel = document.createElement('button')
        cancel.textContent = 'Cancel'
        const original = [...actions.children]
        cancel.onclick = () => { title.textContent = task.title; actions.replaceChildren(...original); edit.focus() }
        const save = button('Save',()=>api('/api/tasks/'+task.id,{title:field.value,version:task.version},'PATCH'))
        field.oninput = () => { save.disabled = !field.value.trim() }
        field.onkeydown = event => {
          if (event.isComposing) return
          if (event.key === 'Enter') save.click()
          if (event.key === 'Escape') cancel.click()
        }
        title.replaceChildren(field)
        actions.replaceChildren(save,cancel)
        field.select()
      }
      actions.append(edit)
      const remove = document.createElement('button')
      remove.textContent = 'Delete'
      remove.onclick = () => {
        const confirm = button('Confirm delete',()=>api('/api/tasks/'+task.id,{version:task.version},'DELETE'))
        actions.replaceChildren(confirm,button('Cancel',()=>{}))
        confirm.focus()
      }
      actions.append(remove)
      card.append(title,actions)
      lane.append(card)
    }
    $('columns').append(lane)
  })
}
async function perform(action) {
  if (busy) return
  busy = true
  // Make pending operations visible. A second click on a stale card or
  // sign-out button must not silently disappear during a refresh.
  const enabled = document.querySelectorAll('button:enabled')
  enabled.forEach(button => { button.disabled = true })
  document.body.setAttribute('aria-busy','true')
  $('alert').textContent = ''
  let refreshed = false
  try { await action(); await refresh(); refreshed = true }
  catch (error) {
    $('alert').textContent = error.message
    try { await refresh(); refreshed = true } catch { $('alert').textContent = 'Connection lost. Reload to reconnect.' }
  } finally {
    busy = false
    document.body.removeAttribute('aria-busy')
    enabled.forEach(button => {
      if (button.isConnected && (!refreshed || (button.id !== 'older' && button.id !== 'newer'))) button.disabled = false
    })
  }
}
function mode(create) {
  registration = create
  $('submit').textContent = create ? 'Create account' : 'Sign in'
  $('switch').textContent = create ? 'Back to sign in' : 'Create a new account'
  $('password').autocomplete = create ? 'new-password' : 'current-password'
  $('alert').textContent = ''
}
$('switch').onclick = () => mode(!registration)
// The IDE sandbox intentionally disallows native form navigation.
if (window.self !== window.top) {
  for (const form of [$('auth'),$('add')]) {
    const submit = form.querySelector('button')
    submit.type = 'button'
    submit.onclick = () => {
      if (form.reportValidity()) form.dispatchEvent(new Event('submit',{cancelable:true}))
    }
    form.onkeydown = e => {
      if (e.key === 'Enter' && e.target.matches('input')) { e.preventDefault(); submit.click() }
    }
  }
}
$('auth').onsubmit = e => {
  e.preventDefault()
  perform(async () => {
    await api(registration ? '/api/register' : '/api/login',Object.fromEntries(new FormData($('auth'))))
    $('auth').reset()
    mode(false)
  })
}
$('logout').onclick = () => perform(() => api('/api/logout',{}))
$('add').onsubmit = e => {
  e.preventDefault()
  perform(async () => {
    await api('/api/tasks',Object.fromEntries(new FormData($('add'))))
    cursors.length = 0
    $('add').reset()
  })
}
perform(async () => {})
`,

  'test/board.test.cjs': String.raw`const {test} = require('node:test')
const assert = require('node:assert/strict')
const {randomBytes} = require('node:crypto')
const {once} = require('node:events')
const {mkdtempSync,rmSync} = require('node:fs')
const {join} = require('node:path')
const {tmpdir} = require('node:os')
const {application} = require('../server.cjs')
const {openStore} = require('../store.cjs')
async function withApp(file, run) {
  const server = application(file)
  server.listen(0,'127.0.0.1')
  await once(server,'listening')
  const origin = 'http://127.0.0.1:'+server.address().port
  const request = (path, body, cookie='', method='POST') => fetch(origin+path, {
    method:body===undefined?'GET':method, headers:{cookie,origin,'content-type':'application/json'},
    body:JSON.stringify(body)
  })
  try { await run(request,origin) }
  finally { await new Promise(resolve => server.close(resolve)) }
}
test('health, unauthenticated routes and cross-origin requests', async () => {
  await withApp(':memory:', async (send,origin) => {
    assert.equal((await send('/health')).status,200)
    assert.equal((await send('/api/tasks')).status,401)
    assert.equal((await fetch(origin+'/api/login',{method:'POST',headers:{origin:'https://outside.invalid'}})).status,403)
    assert.equal((await send('/api/register',{name:'bad',password:'tiny'})).status,400)
  })
})
test('sessions, account boundaries, concurrent changes, restart and deletion', async t => {
  const directory = mkdtempSync(join(tmpdir(),'orbit-test-'))
  t.after(()=>rmSync(directory,{force:true,recursive:true,maxRetries:3}))
  const db = join(directory,'test.db')
  const user = {name:'tester',password:randomBytes(20).toString('hex')}
  const cookie = res => res.headers.get('set-cookie').split(';')[0]
  let id
  await withApp(db,async send => {
    const a = cookie(await send('/api/register',user))
    const b = cookie(await send('/api/register',{...user,name:'second'}))
    assert.equal((await send('/api/register',user)).status,409)
    assert.equal((await send('/api/tasks',{title:'   '},a)).status,400)
    id = (await (await send('/api/tasks',{title:'Deploy'},a)).json()).id
    assert.deepEqual((await (await send('/api/tasks',undefined,b)).json()).tasks,[])
    const path = '/api/tasks/'+id
    const edit = {version:1,stage:1}
    assert.equal((await send(path,edit,b,'PATCH')).status,409)
    assert.equal((await send(path,edit,b,'DELETE')).status,409)
    assert.equal((await send(path,edit,a,'PATCH')).status,200)
    assert.equal((await send(path,edit,a,'PATCH')).status,409)
    await send('/api/logout',{},a)
    assert.equal((await send('/api/tasks',undefined,a)).status,401)
  })
  await withApp(db,async send => {
    assert.equal((await send('/api/login',{...user,password:'incorrect example'})).status,401)
    const c = cookie(await send('/api/login',user))
    const {tasks} = await (await send('/api/tasks',undefined,c)).json()
    assert.deepEqual(tasks,[{id,title:'Deploy',stage:1,version:2}])
    assert.equal((await send('/api/tasks/'+id,{version:2},c,'DELETE')).status,200)
    const next = (await (await send('/api/tasks',{title:'New task'},c)).json()).id
    assert.notEqual(next,id)
    const updated = '/api/tasks/'+next
    assert.equal((await send(updated,{title:' ',version:1},c,'PATCH')).status,400)
    assert.equal((await send(updated,{title:'Edited',version:1},c,'PATCH')).status,200)
    assert.equal((await send(updated,{title:'Outdated',version:1},c,'PATCH')).status,409)
    assert.equal((await (await send('/api/tasks',undefined,c)).json()).tasks[0].title,'Edited')
  })
  const newer = openStore(db)
  newer.exec('PRAGMA user_version=2')
  newer.close()
  assert.throws(()=>openStore(db),/newer/)
})
test('1,201 tasks across pages, with another insert between reads', async t => {
  const directory = mkdtempSync(join(tmpdir(),'orbit-pages-'))
  t.after(()=>rmSync(directory,{force:true,recursive:true,maxRetries:3}))
  const file = join(directory,'tasks.db')
  await withApp(file,async send => {
    const session = await send('/api/register',{name:'reader',password:randomBytes(20).toString('hex')})
    const cookie = session.headers.get('set-cookie').split(';')[0]
    const db = openStore(file)
    try {
      db.exec("WITH RECURSIVE n(i) AS (VALUES(1) UNION ALL SELECT i+1 FROM n WHERE i<1201) INSERT INTO tasks(owner,title) SELECT 1,'Task '||i FROM n")
    } finally { db.close() }
    const seen = []
    let before = null
    do {
      const page = await (await send('/api/tasks'+(before ? '?before='+before : ''),undefined,cookie)).json()
      assert.ok(page.tasks.length>0 && page.tasks.length<=60)
      if (!before) assert.equal((await send('/api/tasks',{title:'New arrival'},cookie)).status,201)
      seen.push(...page.tasks.map(task=>task.id))
      assert.ok(seen.length<=1201)
      before = page.next
    } while (before)
    assert.deepEqual(seen,Array.from({length:1201},(_,i)=>1201-i))
    assert.equal((await send('/api/tasks?before=-1',undefined,cookie)).status,400)
  })
})
`,

  'build.cjs': String.raw`const fs = require('node:fs')
const {join} = require('node:path')
const {createHash} = require('node:crypto')
const {execFileSync} = require('node:child_process')
const files = ['server.cjs','store.cjs','schema.sql','public/index.html','public/app.js','public/style.css','package.json']
// Validate every source before touching the last build.
const hashes = {}
const payload = new Map()
for (const file of files) {
  if (file.endsWith('.js') || file.endsWith('.cjs')) execFileSync(process.execPath,['--check',file],{stdio:'inherit'})
  const data = fs.readFileSync(file)
  payload.set(file,data)
  hashes[file] = createHash('sha256').update(data).digest('hex')
}
payload.set('checksums.json',JSON.stringify(hashes,null,2)+'\n')
for (const [file,data] of payload) {
  const path = join('dist',file)
  const folder = file.startsWith('public/') ? 'dist/public' : 'dist'
  for (const dir of ['dist',folder]) {
    if (!fs.existsSync(dir)) fs.mkdirSync(dir)
    if (fs.lstatSync(dir).isSymbolicLink()) throw Error('Use a local build folder')
  }
  if (fs.existsSync(path) && (fs.lstatSync(path).isSymbolicLink() || fs.statSync(path).nlink !== 1)) throw Error('Unexpected link')
  const temp = path + '.new'
  fs.writeFileSync(temp,data,{flag:'wx'})
  fs.renameSync(temp,path)
}
console.log(JSON.stringify(hashes,null,2))
console.log('Built '+files.length+' runtime files. Start with node dist/server.cjs')
`,

  'smoke.cjs': String.raw`const assert = require('node:assert/strict')
const {createHash} = require('node:crypto')
const {readFileSync} = require('node:fs')
const {once} = require('node:events')
const {join} = require('node:path')

async function check() {
  const manifest = JSON.parse(readFileSync(join(__dirname,'dist','checksums.json'),'utf8'))
  for (const file of ['server.cjs','store.cjs','schema.sql','public/index.html','public/app.js','public/style.css','package.json']) {
    const hash = createHash('sha256').update(readFileSync(join(__dirname,'dist',file))).digest('hex')
    assert.equal(hash,manifest[file],file+' changed after build')
  }
  const app = require('./dist/server.cjs').application(':memory:')
  app.listen(0,'127.0.0.1')
  await once(app,'listening')
  try {
    const origin = 'http://127.0.0.1:'+app.address().port
    const get = path => fetch(origin+path,{signal:AbortSignal.timeout(5000),redirect:'error'})
    assert.equal((await (await get('/health')).json()).ready,1)
    assert.equal((await get('/api/tasks')).status,401)
    const page = await get('/')
    assert.equal(page.status,200)
    assert.match(page.headers.get('content-security-policy'),/frame-ancestors 'none'/)
    assert.match(await page.text(),/id="board"/)
    for (const asset of ['/app.js','/style.css']) assert.equal((await get(asset)).status,200)
    console.log('Verified runtime files, local health, account boundary and assets.')
  } finally { app.closeAllConnections(); app.close() }
}
check().catch(err=>{console.error(err.message);process.exitCode=1})
`,

  'Dockerfile': String.raw`FROM node:24-bookworm-slim AS check
WORKDIR /build
COPY package.json server.cjs store.cjs build.cjs smoke.cjs schema.sql ./
COPY public ./public
COPY test ./test
RUN npm test && npm run build && npm run smoke
FROM node:24-bookworm-slim
WORKDIR /app
COPY --from=check /build/dist/ ./
RUN mkdir /data && chown node:node /data
USER node
ENV BOARD_CONTAINER=1 PORT=3000 BOARD_DB=/data/board.db
HEALTHCHECK --interval=20s --timeout=4s CMD node -e "fetch('http://127.0.0.1:3000/health').then(r=>process.exit(r.ok?0:1))"
CMD ["node","server.cjs"]
`,

  'compose.yaml': String.raw`services:
  board:
    build: .
    ports: ["127.0.0.1:3000:3000"]
    volumes: ["board-data:/data"]
    restart: unless-stopped
volumes:
  board-data: {}
`,

  '.dockerignore': String.raw`*
!server.cjs
!store.cjs
!schema.sql
!package.json
!build.cjs
!smoke.cjs
!test/
!test/**
!public/
!public/**
`,

  '.github/workflows/check.yml': String.raw`name: Board checks
on: [push, pull_request]
permissions:
  contents: read
jobs:
  test:
    runs-on: ubuntu-latest
    timeout-minutes: 10
    steps:
      - uses: actions/checkout@v4
        with:
          persist-credentials: false
      - uses: actions/setup-node@v4
        with:
          node-version: 24
      - run: npm test
      - run: npm run build
      - run: npm run smoke
      - run: docker build --tag board-check .
`,

  '.gitignore': String.raw`data/
dist/
.env*
node_modules/
*.db*
`,

  '.sxclaw/rules.json': String.raw`{
  "allowDelete": false,
  "domains": [
    {
      "words": [
        "account",
        "signup",
        "login",
        "auth"
      ],
      "paths": [
        "server.cjs",
        "test"
      ]
    },
    {
      "words": [
        "board",
        "kanban",
        "task"
      ],
      "paths": [
        "public",
        "server.cjs",
        "schema.sql"
      ]
    }
  ]
}
`,

  'README.md': String.raw`# Orbit project board

Use Node.js 24 or newer. No package installation is required. Run npm run dev and open the printed local address in your browser. Register a test account with a unique test password. Separate accounts have separate boards. Sessions expire after eight hours. Different ports on the same host share browser cookies. Sign out after use.

## Develop

For SXCLAW Preview use npm run dev. The development flag allows embedding by the desktop app and uses separate partitioned cookies. Use npm start or node dist/server.cjs for a standalone server, where framing is blocked.

Run npm run check to test the API, build runtime files, verify their checksums, and smoke-test the build on a temporary local port with an in-memory database. Checksums detect changes after the build. They do not establish publisher identity.

Edit public/app.js and public/style.css, then reload the browser. Restart the server for API changes. Use npm test for isolated API tests, npm run build for a runtime copy in dist and npm run check for both. Run node dist/server.cjs to smoke test the build. A server uses data/board.db relative to its own folder. Use BOARD_DB with an absolute filename to keep the same data location when switching builds. The health probe is GET /health.

## Local staging

Run docker compose up --build and visit http://127.0.0.1:3000. Stop with docker compose down to retain the named volume. The workflow in .github/workflows runs checks on GitHub pushes and pull requests if Actions is enabled.

The first start applies schema.sql in a transaction. Before a migration, stop the app and copy the database to a protected backup outside the checkout. Test migration on a copy. If a new build fails, stop it and restore the matching database and previous build together. A newer database schema is refused.

This starter is for local development. Avoid exposing it to the internet. Before public deployment, implement a reviewed HTTPS and cookie configuration for your domain, account recovery, limits and monitoring. Restrict database access, test backups, and check the login, error and logout flows in staging.
`
}

export function fullStackFiles(name: string): TemplateFile[] {
  const manifest = {
    name, private:true, version:'0.1.0', engines:{node:'>=24'}, main:'server.cjs',
    scripts:{dev:'node server.cjs --preview',start:'node server.cjs',test:'node --test test/board.test.cjs',
      build:'node build.cjs',smoke:'node smoke.cjs',check:'npm test && npm run build && npm run smoke'}
  }
  return [{path:'package.json',content:JSON.stringify(manifest,null,2)+'\n'},
    ...Object.entries(sources).map(([path,content]) => ({path,content}))]
}
