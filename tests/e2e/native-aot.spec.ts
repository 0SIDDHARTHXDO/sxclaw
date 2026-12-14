import {test,expect} from 'playwright/test'
import {closeApp,enterApp,enterCode,launchApp,openFolder} from './harness'

test('C# NativeAOT and C++ stop in the same LLDB session', async ({},info)=>{
  const root=process.env.SXCLAW_QA_AOT
  test.skip(!root || process.platform!=='win32')
  test.setTimeout(240000)
  const running=await launchApp({env:{OPENASSIST_E2E_WORKSPACE:root!}})
  const {page}=running
  try {
    await enterApp(page)
    await page.evaluate(()=>window.desktopApi.workspace.choose())
    const trust=page.locator('.trust-bar-state')
    if(await trust.getAttribute('data-trust')!=='trusted')await trust.click()
    await enterCode(page)
    await openFolder(page,root!)
    const task=await page.evaluate(async()=>{
      const tasks=await window.desktopApi.codetasks.detect()
      if(!tasks.ok)throw Error(tasks.error.message)
      const taskId=tasks.data.tasks.find(t=>t.id.startsWith('dotnet:aot:'))?.id
      if(!taskId)throw Error('No publish task')
      const start=await window.desktopApi.codetasks.run({taskId,allowNetwork:true})
      if(!start.ok)throw Error(start.error.message)
      return start.data.id
    })
    await expect.poll(()=>page.evaluate(async id=>{
      const state=await window.desktopApi.codetasks.getState()
      if(!state.ok)throw Error(state.error.message)
      const run=state.data.runs.find(r=>r.id===id)
      if(run?.state==='failed')throw Error(JSON.stringify(run).slice(-1200))
      return run?.state
    },task),{timeout:145000}).toBe('passed')
    const args=['West coast','', 'folder\\','a"b']
    const launch=await page.evaluate(args=>window.desktopApi.dap.launchNative({
      project:null,executable:'bin/SXCLAW-AOT/Interop/Interop.exe',target:null,adapterId:'lldb-dap',configuration:'Debug',build:false,stopOnEntry:false,args,
      breakpoints:[{path:'Program.cs',items:[{line:7,condition:null,logMessage:null}]},
        {path:'prices.cpp',items:[{line:2,condition:null,logMessage:null}]}]
    }),args)
    if(!launch.ok)throw Error(launch.error.message)
    const sessionId=launch.data.id
    const inspect=()=>page.evaluate(async sessionId=>{
      const list=await window.desktopApi.dap.listSessions()
      if(!list.ok)throw Error(list.error.message)
      const current=list.data.sessions.find(s=>s.id===sessionId)
      if(current?.error) throw Error(current.error)
      return current
    },sessionId)
    const resume=async(action:'continue'|'step-over'|'step-out')=>{
      const result=await page.evaluate(data=>window.desktopApi.dap.control(data),{sessionId,action})
      if(!result.ok)throw Error(result.error.message)
    }
    const stopAt=async (name:string,line?:number)=>{
      await expect.poll(async()=>{
        const top=(await inspect())?.stackFrames[0]
        return top?.name.includes(name) && (!line || top.line===line)
      },{timeout:55000}).toBe(true).catch(async error=>{
        const s=await inspect()
        console.log(JSON.stringify({expected:name,top:s?.stackFrames[0],error:s?.error,output:s?.output.slice(-6)}))
        throw error
      })
      return (await inspect())!
    }

    const managed=await stopAt('Ledger__Main',7)
    expect(managed.stackFrames[0]!.sourcePath).toContain('Program.cs')
    await resume('continue')
    const native=await stopAt('Price',2)
    expect(native.stackFrames[0]!.sourcePath).toContain('prices.cpp')
    await info.attach('NativeAOT stack',{body:JSON.stringify(native.stackFrames.slice(0,8)),contentType:'application/json'})
    expect(native.stackFrames.some(f=>f.name.includes('Ledger__Main'))).toBe(true)
    await resume('step-over')
    await stopAt('Price',3)
    await resume('continue')
    await expect.poll(async()=> (await inspect())?.output.map(o=>o.text).join(''),{timeout:15000}).toContain('1050')
  }finally{await closeApp(running)}
})
