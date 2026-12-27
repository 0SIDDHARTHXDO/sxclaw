// Run with Node 24+ from the repo root. All inputs are disposable local data.
// Chrome supplies real form state. This adapter exercises the operator's wait
// logic with controlled tab identity, not a live model or Windows pointer.
import { chromium } from 'playwright'
import { readdirSync, existsSync, mkdtempSync, rmSync, cpSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { createRequire } from 'node:module'
import { once } from 'node:events'
import { setTimeout as sleep } from 'node:timers/promises'
import { DatabaseSync } from 'node:sqlite'
import assert from 'node:assert/strict'
import { waitForDesktop } from '../packages/computer-use/src/control-wait.ts'
import { spawnSync } from 'node:child_process'

const kit=resolve(process.argv[2]||'release/SXCLAW-Competition-73')
const tmp=mkdtempSync(join(tmpdir(),'sxclaw-practice-'))
const browser=await chromium.launch(existsSync(chromium.executablePath())?{}:{channel:'chrome'})
let server
try{
  for(const size of [{width:390,height:844},{width:1280,height:820}]) {
    const page=await browser.newPage({viewport:size})
    await page.goto(pathToFileURL(join(kit,'Open First.html')).href)
    assert.equal(await page.locator('aside button').count(),5)
    await page.locator('#start').click()
    await page.waitForFunction(()=>document.querySelector('#time').textContent!=='03:00')
    await page.locator('#start').click()
    assert.equal(await page.locator('#start').textContent(),'Resume')
    await page.locator('#reset').click()
    assert.equal(await page.locator('#time').textContent(),'03:00')
    for(let i=0;i<5;i++){
      assert.equal(await page.locator('aside button').nth(i).getAttribute('aria-current'),'step')
      assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth))
      if(i===0) await page.screenshot({path:'.local/competition-73-build/guide-'+size.width+'.png',fullPage:true})
      if(i===1) {
        await page.locator('#offline summary').click()
        const edit=page.locator('#offline pre')
        assert.ok(await edit.isVisible())
        assert.equal(await edit.innerText(),'/replace "count.get(id).n <= capacity" "count.get(id).n < capacity"')
        assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth))
      }
      await page.locator('#next').click()
    }
    await page.getByRole('link',{name:'Compare test results'}).click()
    await page.waitForSelector('#schools:has-text("100")')
    assert.equal(await page.locator('#waiting').innerText(),'40')
    await page.getByRole('button',{name:'4 requests for 1 seat',exact:true}).click()
    assert.equal(await page.locator('#confirmed').innerText(),'1')
    assert.equal(await page.locator('#waiting').innerText(),'1')
    const runs = readdirSync(join(kit,'Runs'))
    for(const project of ['Rehearsal','ScienceFair']){
      const file = runs.find(f=>f.endsWith('-'+project+'.json'))
      const passing = JSON.parse(readFileSync(join(kit,'Runs',file),'utf8')).sourcePassed
      await page.locator('#file').setInputFiles(join(kit,'Runs',file))
      await page.waitForFunction(label=>document.querySelector('#result').textContent.startsWith(label),project)
      assert.equal(await page.locator('#result').getAttribute('data-state'),passing?'pass':'error')
    }
    await page.locator('#file').setInputFiles(join(kit,'Evidence','baseline.json'))
    await page.waitForFunction(()=>document.querySelector('#result').textContent.includes('does not match'))
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth))
    await page.reload()
    await page.waitForSelector('#schools:has-text("100")')
    await page.screenshot({path:'.local/competition-73-build/results-'+size.width+'.png',fullPage:true})
    await page.close()
  }
  // Repeat the rehearsal on a separate copy, including the reversible reset.
  for(const folder of ['Rehearsal','ScienceFair','Evidence','verify.mjs','Load test.mjs','ClubDesk'])
    cpSync(join(kit,folder),join(tmp,folder),{recursive:true})
  const verify=(command,code)=>{
    const r=spawnSync(process.execPath,['verify.mjs',command],{cwd:tmp,encoding:'utf8',timeout:30000,windowsHide:true})
    assert.equal(r.status,code,r.stderr)
    if(code===1)assert.match(r.stdout,/Two teams got one seat/)
  }
  const original=readFileSync(join(tmp,'Rehearsal/store.cjs'),'utf8')
  verify('Rehearsal',1)
  const changed = spawnSync(process.execPath,['Load test.mjs','Rehearsal'],{cwd:tmp,encoding:'utf8',timeout:10000,windowsHide:true})
  assert.equal(changed.status,1)
  assert.match(changed.stderr,/File changed in store.cjs/)
  cpSync(join(tmp,'ScienceFair/store.cjs'),join(tmp,'Rehearsal/store.cjs'))
  verify('Rehearsal',0)
  const stress = spawnSync(process.execPath,['Load test.mjs','Rehearsal','--json'],{cwd:tmp,encoding:'utf8',timeout:45000,windowsHide:true})
  assert.equal(stress.status,0,stress.stderr)
  assert.deepEqual(JSON.parse(stress.stdout),JSON.parse(readFileSync(join(tmp,'Evidence/load-test.json'),'utf8')))
  verify('reset',0)
  assert.equal(readFileSync(join(tmp,'Rehearsal/store.cjs'),'utf8'),original)
  verify('Rehearsal',1)
  const dbPath=join(tmp,'clubs.db')
  const {createApp}=createRequire(import.meta.url)(join(tmp,'ClubDesk/dist/server.cjs'))
  server=createApp(dbPath)
  server.listen(0,'127.0.0.1')
  await once(server,'listening')
  const url='http://127.0.0.1:'+server.address().port
  const page=await browser.newPage()
  const other=await browser.newPage()
  const calls={POST:0,PUT:0,DELETE:0}
  for(const tab of [page,other]){
    await tab.route(url+'/api/**',async route=>{
      const method=route.request().method()
      if(method in calls){
        calls[method]++
        await sleep((calls[method]*31)%90)
      }
      await route.continue()
    })
    await tab.goto(url)
    await tab.locator('#save').waitFor()
  }
  const target={pid:1,hwnd:1,exe:'chrome.exe',title:await page.title(),visible:true,tier:'allowed'}
  const check=async (tab,phrase,expectChange=false)=>{
    const context={lease:{assert(){}},isPaused:()=>false,signal:new AbortController().signal,maxDurationMs:10000,
      acl:{applyToWindow:w=>w},host:{
        listWindows:async()=>[{...target,title:await tab.title()}],isWorkstationLocked:async()=>false,
        readText:async()=>tab.locator('body').innerText()
      }}
    const r=await waitForDesktop(context,target,{until_text:phrase,ms:8500,stable_ms:150},ms=>sleep(ms),()=>{},target)
    if(expectChange)assert.ok(!r.ok && /title changed/.test(r.note),r.note)
    else assert.ok(r.ok,r.note)
  }
  const rows=()=>{const db=new DatabaseSync(dbPath,{readOnly:true});try{return db.prepare('SELECT revision,payload FROM records').all()}finally{db.close()}}
  page.on('dialog',dialog=>dialog.accept())
  for(let i=0;i<20;i++){
    const key='PROJECT-'+i+'-ORIGINAL',edit='PROJECT-'+i+'-EDIT'
    await page.getByLabel('School').fill('School '+i)
    await page.getByLabel('Project').fill(key)
    await page.getByLabel('Category').fill('Science')
    await page.locator('#save').click()
    await check(page,key)
    assert.equal(rows().length,1)
    await other.reload()
    await other.getByRole('button',{name:'Edit',exact:true}).click()
    await page.getByRole('button',{name:'Edit',exact:true}).click()
    await page.getByLabel('Project').fill(edit)
    await page.locator('#save').click()
    await check(page,edit)
    assert.equal(rows()[0].revision,2)
    await other.getByLabel('Project').fill('Outdated copy')
    await other.locator('#save').click()
    await check(other,'Record changed elsewhere')
    assert.equal(JSON.parse(rows()[0].payload)[1],edit)
    await other.evaluate(()=>{document.title='Unrelated document'})
    await check(other,'Record changed elsewhere',true)
    await page.getByRole('button',{name:'Delete',exact:true}).click()
    await check(page,'Record removed')
    assert.equal(rows().length,0)
  }
  assert.deepEqual(calls,{POST:20,PUT:40,DELETE:20})
  console.log(JSON.stringify({rehearsal:'fail, repair, pass, reset, fail',guideWidths:[390,1280],rounds:20,
    expectedObservations:100,actions:['create','edit','reject stale change','reject changed title','delete'],calls}))
}finally{
  if(server?.listening) await new Promise(resolve=>server.close(resolve))
  await browser.close()
  rmSync(tmp,{recursive:true,force:true,maxRetries:4})
}
