import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { expect, test } from 'playwright/test'
import { mkdtemp, mkdir, readdir, writeFile, readFile, copyFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { closeApp, enterApp, enterCode, launchApp, openFolder } from './harness'
import { projectTemplateFiles } from '../../apps/desktop/src/main/code-project-templates'

test('native scopes opt in through Tasks and open in the thread viewer',async({},info)=>{
  test.skip(process.env.SXCLAW_REAL_MSVC!=='1' || process.platform!=='win32')
  const root=await mkdtemp(join(tmpdir(),'Ledger native '))
  for(const {path,content} of projectTemplateFiles('cpp-cmake','ledger')){
    await mkdir(dirname(join(root,path)),{recursive:true})
    await writeFile(join(root,path),content)
  }
  const workload=process.env.SXCLAW_QA_PROFILE_APP
  if(workload){
    const rules=Array.from({length:64},(_,i)=>'native/rule'+(i+1)+'.cpp')
    await mkdir(join(root,'native'))
    for(const path of ['Quotes.cpp','native/Quotes.h',...rules]) await copyFile(join(workload,path),join(root,path))
    const code=(await readFile(join(workload,'native/verify.cpp'),'utf8'))
      .replace('int main(){','int main(){ sxclaw::Trace trace; sxclaw::Trace::Scope total(trace,"main");')
      .replace('for(int n=0;n<100000;n++)','for(int b=0;b<1000;b++){ sxclaw::Trace::Scope batch(trace,"quote batch"); for(int n=b*100;n<(b+1)*100;n++)')
      .replace('std::cout','} std::cout')
    await writeFile(join(root,'src/main.cpp'),'#include "sxclaw_trace.hpp"\n'+code)
    const cmake=join(root,'CMakeLists.txt')
    await writeFile(cmake,(await readFile(cmake,'utf8'))+'\nadd_library(Quotes SHARED Quotes.cpp '+rules.join(' ')+')\ntarget_link_libraries(ledger PRIVATE Quotes)\n')
  }
  const r=await launchApp()
  const page=r.page
  try {
    await enterApp(page); await enterCode(page); await openFolder(page,root!)
    const trust=page.locator('.trust-bar-state')
    if(await trust.getAttribute('data-trust')!=='trusted') await trust.click()
    await expect(trust).toHaveAttribute('data-trust','trusted')
    const closeSetup = page.locator('.trustflow-dialog').getByRole('button', {name: 'Close', exact: true})
    await page.addLocatorHandler(closeSetup, () => closeSetup.click())
    const catalog=await page.evaluate(()=>window.desktopApi.codetasks.detect())
    if (!catalog.ok) throw Error(catalog.error.message)
    for(const prefix of ['cmake:configure','cmake:build','cmake:profile']){
      expect((await readdir(root)).filter(f=>f.endsWith('.speedscope.json'))).toHaveLength(0)
      const taskId=catalog.data.tasks.find(t=>t.id.startsWith(prefix))?.id
      if(!taskId) throw Error('Missing '+prefix+' from '+catalog.data.tasks.map(t=>t.id).join(','))
      const start=Date.now()
      const result=await page.evaluate(taskId=>window.desktopApi.codetasks.run({taskId}),taskId)
      if(!result.ok) throw Error(result.error.message)
      await expect.poll(()=>page.evaluate(async id=>{
        const state=await window.desktopApi.codetasks.getState()
        if(!state.ok) throw Error(state.error.message)
        const run=state.data.runs.find(t=>t.id===id)
        if(run?.state==='failed') throw Error(JSON.stringify(run).slice(-1000))
        return run?.state
      },result.data.id),{intervals:[200],timeout:120000}).toBe('passed')
      console.log(taskId,Date.now()-start,'ms')
      if(prefix==='cmake:build'){
        const result=await promisify(execFile)(join(root,'build','Debug','ledger.exe'),[],{cwd:root,windowsHide:true,timeout:15000})
        expect(result.stdout.trim()).toBe(workload?'11613988740':'Hello from ledger')
      }
    }
    const file=(await readdir(root)).find(f=>f.startsWith('native-')&&f.endsWith('.speedscope.json'))
    expect(file).toBeTruthy()
    const raw=await readFile(join(root,file!),'utf8')
    const trace=JSON.parse(raw)
    expect(trace.profiles[0].events).toHaveLength(workload?2002:2)
    await writeFile(info.outputPath('native.speedscope.json'),raw)
    await page.locator('.code-tree').getByText(file!,{exact:true}).click({timeout:12000})
    await page.getByRole('button',{name:'Thread profile',exact:true}).click()
    const viewer=page.getByRole('region',{name:'Thread samples'})
    await expect(viewer).toBeVisible()
    await expect(viewer.locator('tbody')).toContainText(workload?'quote batch':'main')
    await viewer.getByRole('button',{name:'Call tree'}).click()
    await expect(viewer.locator('.sx-profile-flame')).toContainText(workload?'quote batch':'main')
    await viewer.screenshot({path:info.outputPath('native.png')})
  } finally {
    await closeApp(r)
    await rm(root,{recursive:true,force:true})
  }
})
