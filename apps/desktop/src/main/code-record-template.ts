import { exampleRecordBrief, parseRecordBrief } from '@openassist/shared-contracts'
import type { TemplateFile } from './code-project-templates'

const server = String.raw`'use strict'
const { createServer } = require('node:http')
const { DatabaseSync } = require('node:sqlite')
const { readFileSync } = require('node:fs')
const { join } = require('node:path')
const definition = require('./app.json')
const assets = new Map([['/', ['index.html','text/html']],['/client.js',['client.js','text/javascript']],['/site.css',['site.css','text/css']]])
function createApp(file) {
  const db = new DatabaseSync(file)
  db.exec(readFileSync(join(__dirname,'schema.sql'),'utf8'))
  const shape = JSON.stringify(definition.sections)
  db.prepare('INSERT OR IGNORE INTO layout(id,shape) VALUES (1,?)').run(shape)
  if (db.prepare('SELECT shape FROM layout WHERE id=1').get().shape !== shape) {
    db.close()
    throw Error('Fields changed. Back up and migrate records.db before restarting.')
  }
  const server = createServer(async (req,res) => {
    res.setHeader('Cache-Control','no-store')
    res.setHeader('X-Content-Type-Options','nosniff')
    res.setHeader('Content-Security-Policy',"default-src 'self'; object-src 'none'; base-uri 'none'; form-action 'none'" +
      (process.argv.includes('--preview') ? '' : "; frame-ancestors 'none'"))
    const send = (status,data) => {
      res.writeHead(status,{'Content-Type':'application/json; charset=utf-8'})
      res.end(JSON.stringify(data))
    }
    try {
      const host = req.headers.host, port = server.address().port
      if (!['127.0.0.1:'+port,'localhost:'+port].includes(host) ||
          (req.headers.origin !== undefined && req.headers.origin !== 'http://'+host)) return send(403,{error:'Local access only'})
      if(req.method==='GET' && assets.has(req.url)) {
        const [path,type] = assets.get(req.url)
        const body = readFileSync(join(__dirname,path))
        res.writeHead(200,{'Content-Type':type+'; charset=utf-8'})
        return res.end(body)
      }
      if (req.method==='GET' && req.url==='/definition') return send(200,definition)
      const match = /^\/api\/(\d{1,2})(?:\/([1-9]\d{0,14}))?$/.exec(req.url)
      if (!match || !definition.sections[+match[1]]) return send(404,{error:'Unknown section'})
      const section = +match[1], id = Number(match[2])
      if(req.method==='GET' && !id) {
        const rows = db.prepare('SELECT id,revision,payload FROM records WHERE section=? ORDER BY id DESC').all(section)
        return send(200,rows.map(({id,revision,payload})=>({id,revision,values:JSON.parse(payload)})))
      }
      if (!['POST','PUT','DELETE'].includes(req.method) || (req.method==='POST')===Boolean(id)) return send(405,{error:'Invalid method'})
      if (req.headers['content-type'] !== 'application/json') return send(415,{error:'Expected JSON'})
      let body = ''
      req.setEncoding('utf8')
      for await (const chunk of req) {
        body += chunk
        if(body.length>20000) return send(413,{error:'Entry is too large'})
      }
      let entry
      try { entry = JSON.parse(body) } catch { return send(400,{error:'Invalid JSON'}) }
      if (id && !Number.isSafeInteger(entry?.revision)) return send(400,{error:'Missing revision'})
      if (req.method !== 'DELETE') {
        if (!Array.isArray(entry?.values) || entry.values.length!==definition.sections[section].fields.length ||
            !entry.values.every(v=>typeof v==='string' && v.trim() && v.length<=200)) return send(422,{error:'Fill in each field using 1 to 200 characters'})
        const payload = JSON.stringify(entry.values.map(v=>v.trim()))
        if (!id) {
          const row = db.prepare('INSERT INTO records(section,payload) VALUES (?,?)').run(section,payload)
          return send(201,{id:row.lastInsertRowid})
        }
        const result = db.prepare('UPDATE records SET payload=?, revision=revision+1 WHERE section=? AND id=? AND revision=?').run(payload,section,id,entry.revision)
        if(result.changes) return send(200,{saved:true})
      } else {
        const result = db.prepare('DELETE FROM records WHERE section=? AND id=? AND revision=?').run(section,id,entry.revision)
        if(result.changes) return send(200,{removed:true})
      }
      send(409,{error:'Record changed elsewhere. Refresh before editing.'})
    } catch { send(500,{error:'Could not complete the request. Check database access.'}) }
  })
  server.once('close',()=>db.close())
  return server
}
module.exports = {createApp}
if (require.main===module) {
  const server=createApp('records.db')
  server.listen(Number(process.env.PORT || 0),'127.0.0.1',()=>console.log('http://127.0.0.1:'+server.address().port))
}
`
const client = String.raw`'use strict'
const $ = q => document.querySelector(q)
const el = (tag, text) => {const node=document.createElement(tag); node.textContent=text;return node}
const notify = text => {$('#status').textContent=text}
let index=0, rows=[], draft=null, generation=0, busy=false
const request = async (path,method='GET',data) => {
  const response=await fetch(path,data?{method,body:JSON.stringify(data),headers:{'Content-Type':'application/json'}}:{})
  const result=await response.json()
  if(!response.ok) throw Error(result.error)
  return result
}
function edit(row) {
  draft=row
  document.querySelectorAll('#fields input').forEach((field,i)=>field.value=row?.values[i]??'')
  $('#save').textContent=row?'Save changes':'Add record'
  $('#cancel').hidden=!row
}
function list() {
  const term=$('#search').value.toLowerCase()
  const filtered=rows.filter(row=>row.values.some(v=>v.toLowerCase().includes(term)))
  $('#count').textContent=filtered.length+' of '+rows.length
  $('#rows').replaceChildren()
  if(!filtered.length) $('#rows').append(el('p',rows.length?'No matches':'Add your first record to get started.'))
  for(const row of filtered) {
    const article=el('article','')
    for(const v of row.values) article.append(el('span',v))
    const update=el('button','Edit'), remove=el('button','Delete')
    update.onclick=()=>{edit(row);$('#fields input').focus()}
    remove.onclick=()=>{if(confirm('Delete this record?')) mutate('DELETE',row)}
    article.append(update,remove)
    $('#rows').append(article)
  }
}
async function load() {
  const current=++generation
  try {
    const data=await request('/api/'+index)
    if(current===generation) {rows=data;list()}
  } catch(e) {if(current===generation)notify(e.message)}
}
async function mutate(method,row) {
  if(busy || (method!=='DELETE' && !$('#form').reportValidity())) return
  busy=true
  $('main').inert=true
  try {
    const values=Array.from(document.querySelectorAll('#fields input'),node=>node.value)
    await request('/api/'+index+(row?'/'+row.id:''),method,{values,revision:row?.revision})
    if(method!=='DELETE'||draft?.id===row.id) edit(null)
    $('#search').value=''
    notify(method==='DELETE'?'Record removed':'Record saved')
    await load()
  }catch(e){notify(e.message)}finally{busy=false;$('main').inert=false}
}
request('/definition').then(({title,sections})=>{
  document.title=title
  $('h1').textContent=title
  for(const [i,section] of sections.entries()){
    const button=el('button',section.title)
    button.onclick=()=>{
      index=i;rows=[];notify('');$('#search').value=''
      for(const tab of document.querySelectorAll('nav button'))tab.setAttribute('aria-pressed',String(tab===button))
      $('#fields').replaceChildren(...section.fields.map(name=>{
        const label=el('label',name),field=el('input','')
        field.required=true;field.maxLength=200;label.append(field)
        return label
      }))
      edit(null);list();load()
    }
    $('nav').append(button)
  }
  $('nav button').click()
}).catch(e=>notify(e.message))
$('#form').onsubmit=event=>{event.preventDefault();mutate(draft?'PUT':'POST',draft)}
$('#save').onclick=event=>{event.preventDefault();mutate(draft?'PUT':'POST',draft)}
$('#cancel').onclick=()=>edit(null)
$('#search').oninput=list
$('#refresh').onclick=()=>{notify('');edit(null);load()}
`

const check = String.raw`const {test} = require('node:test')
const assert = require('node:assert/strict')
const {once} = require('node:events')
const {createApp} = require('./server.cjs')
const {sections} = require('./app.json')
test('all sections support isolated changes and reject stale writes',async t=>{
  const server=createApp(':memory:')
  server.listen(0,'127.0.0.1')
  await once(server,'listening')
  t.after(()=>server.close())
  const origin='http://127.0.0.1:'+server.address().port
  for(const [i,section] of sections.entries()){
    const url=origin+'/api/'+i
    const send=(method,path,body)=>fetch(path,{method,body:JSON.stringify(body),headers:{'Content-Type':'application/json'}})
    const list=async()=> (await fetch(url)).json()
    assert.deepEqual(await list(),[])
    const values=section.fields.map((_,n)=>'sample '+n)
    assert.equal((await send('POST',url,{values:[]})).status,422)
    const response=await send('POST',url,{values})
    assert.equal(response.status,201)
    const path=url+'/'+(await response.json()).id
    assert.deepEqual((await list())[0].values,values)
    const change={values:values.map(v=>v+' revised'),revision:1}
    assert.equal((await send('PUT',path,change)).status,200)
    assert.equal((await send('PUT',path,change)).status,409)
    assert.deepEqual((await list())[0].values,change.values)
    assert.equal((await send('DELETE',path,{revision:2})).status,200)
    const replacement=await send('POST',url,{values})
    const newPath=url+'/'+(await replacement.json()).id
    assert.notEqual(newPath,path)
    assert.equal((await send('PUT',path,change)).status,409)
    assert.equal((await send('DELETE',newPath,{revision:1})).status,200)
    assert.deepEqual(await list(),[])
  }
})
`

export function recordAppFiles(name:string, title:string, brief = exampleRecordBrief): TemplateFile[] {
  const sections = parseRecordBrief(brief)
  const files = {
    'app.json': JSON.stringify({title,sections},null,2),
    'schema.sql': 'PRAGMA busy_timeout=3000;\nCREATE TABLE IF NOT EXISTS layout(id INTEGER PRIMARY KEY, shape TEXT NOT NULL);\nCREATE TABLE IF NOT EXISTS records(id INTEGER PRIMARY KEY AUTOINCREMENT, section INTEGER NOT NULL, payload TEXT NOT NULL, revision INTEGER NOT NULL DEFAULT 1);\nCREATE INDEX IF NOT EXISTS section_records ON records(section,id);',
    'server.cjs':server,
    'client.js':client,
    'index.html':`<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Records</title><link rel="stylesheet" href="/site.css"><script defer src="/client.js"></script>
<main><header>LOCAL WORKSPACE</header><h1>Records</h1><nav aria-label="Sections"></nav>
<form id="form"><div id="fields"></div><div class="actions"><button id="save">Add record</button><button type="button" id="cancel" hidden>Cancel</button></div></form>
<p id="status" role="status"></p><div class="actions"><input type="search" id="search" placeholder="Search records" aria-label="Search records">
<span id="count"></span><button id="refresh">Refresh</button></div><section id="rows"></section></main></html>`,
    'site.css':`*{box-sizing:border-box}body{margin:0;background:#151619;color:#fafafa;font:15px/1.45 system-ui}main{max-width:980px;margin:5vh auto;padding:0 22px;overflow-wrap:anywhere}header{font-size:11px;letter-spacing:.15em;color:#b8aff5}h1{margin:.35em 0 .8em}form,article{background:#212227;border:1px solid #393942;border-radius:14px;padding:18px;margin-top:12px}nav,article,.actions{display:flex;flex-wrap:wrap;gap:10px;align-items:center}#fields{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,185px),1fr));gap:12px;margin-bottom:14px}input,button{font:inherit;padding:9px 13px;max-width:100%;color:inherit;border:1px solid #484852;border-radius:8px;background:#2c2d33}button{cursor:pointer;overflow-wrap:anywhere}button:hover{border-color:#ccc2ff}button[aria-pressed=true],#save{background:#c8bcff;color:#171426;font-weight:600}input{display:block;width:100%;margin-top:5px;background:#17181b}label,#count{color:#c0bfc7;font-size:14px;min-width:0}article span,#search{flex:1 1 120px;min-width:0}article span:first-child{font-weight:600}#status{color:#d7cfff;min-height:22px}`
  }
  const scripts = {dev:'node server.cjs --preview',start:'node server.cjs',test:'node --test records.test.cjs',build:'node build.cjs',check:'npm test && npm run build'}
  return [...Object.entries(files).map(([path,content])=>({path,content:content+'\n'})),
    {path:'package.json',content:JSON.stringify({name,private:true,version:'0.1.0',main:'server.cjs',engines:{node:'>=24'},scripts},null,2)+'\n'},
    {path:'records.test.cjs',content:check},
    {path:'build.cjs',content:`const fs=require('node:fs')
fs.mkdirSync('dist',{recursive:true})
for(const file of ${JSON.stringify(Object.keys(files))}) fs.copyFileSync(file,'dist/'+file)
console.log('Built local web app. Run node dist/server.cjs')
`},
    {path:'.gitignore',content:'records.db*\ndist/\nnode_modules/\n'},
    {path:'README.md',content:'# Records workspace\n\nUse Node.js 24 or later. Run npm run check, then npm run dev. The database stays in your working directory. Use sample data only. This local prototype has no authentication. Never expose it to the public internet. Back up records.db and migrate existing entries before changing the fields in app.json.\n'}]
}
