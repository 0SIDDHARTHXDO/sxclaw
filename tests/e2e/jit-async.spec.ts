import {test,expect} from 'playwright/test'
import {launchApp,closeApp,enterApp,enterCode,openFolder} from './harness'

for(const batch of [false,true])test(batch?'generic async debugger follows a nested call in a 256-task fan-out':'async Step Over follows only the selected order across a worker thread',async({},info)=>{
  const root=batch?process.env.SXCLAW_BATCH_PROJECT:process.env.SXCLAW_ASYNC_PROJECT
  test.skip(!root||process.platform!=='win32','Requires a built AsyncOrders Debug fixture and Windows LLDB')
  const app=await launchApp({env:{OPENASSIST_E2E_WORKSPACE:root!}})
  const {page}=app
  try{
    await enterApp(page)
    await page.evaluate(()=>window.desktopApi.workspace.choose())
    const trust=page.locator('.trust-bar-state')
    await expect(trust).toBeEnabled()
    if(await trust.getAttribute('data-trust')!=='trusted')await trust.click()
    await enterCode(page)
    await openFolder(page,root!)
    const launched=await page.evaluate(project=>window.desktopApi.dap.launchDotnet({
      project,configuration:'Debug',mixed:true,portableJit:true,build:false,stopOnEntry:false,args:[],
      breakpoints:[{path:'Program.cs',items:[{line:11,condition:'customer == 2',logMessage:null}]}]
    }),batch?'AsyncBatch.csproj':'AsyncOrders.csproj')
    if(!launched.ok)throw Error(launched.error.message)
    const id=launched.data.id
    const inspect=()=>page.evaluate(async id=>{
      const list=await window.desktopApi.dap.listSessions()
      if(!list.ok)throw Error(list.error.message)
      return list.data.sessions.find(s=>s.id===id)
    },id)
    const resume=async(action:'continue'|'step-over'|'step-out')=>{
      const result=await page.evaluate(({sessionId,action})=>window.desktopApi.dap.control({sessionId,action}),{sessionId:id,action})
      if(!result.ok)throw Error(result.error.message)
    }
    const threads:number[]=[]
    for(const line of [11,12,13,14]){
      await expect.poll(async()=>{
        const s=await inspect()
        return s?.error||s?.stackFrames[0]?.line||s?.output.slice(-2)
      },{timeout:30000}).toBe(line)
      const s=(await inspect())!
      const frame=s.stackFrames[0]!
      const values=Object.fromEntries(s.variables.map(v=>[v.name,v.value]))
      await info.attach('order-'+line,{body:JSON.stringify({frame,thread:s.lastStop?.threadId,values}),contentType:'application/json'})
      expect(frame.name).toBe('Demo.QuoteAsync')
      expect(values).toMatchObject({customer:'2',cents:'25',subtotal:'50','fees[0]':'2'})
      if(line>=12)expect(values.discount).toBe('10')
      if(line===14){
        expect(s.stackFrames[1]).toMatchObject({name:'Demo.OrderAsync',line:19,sourcePath:'Program.cs'})
        if(batch){
          expect(s.stackFrames[2]).toMatchObject({name:'Demo.ConfirmAsync',line:26,sourcePath:'Program.cs'})
          const callers=s.stackFrames.filter(row=>row.id<=-2001)
          expect(callers).toHaveLength(8)
          expect(callers.slice(2).map(row=>row.name)).toEqual(Array(6).fill('Demo.ApproveAsync'))
          await info.attach('logical-callers',{body:JSON.stringify(callers),contentType:'application/json'})
        }
        expect(values.total).toBe('42')
        expect(values.before).not.toBe(values.after)
        const watch=await page.evaluate(sessionId=>window.desktopApi.dap.evaluate({sessionId,frameId:null,expression:'subtotal - discount + fees[0] == total'}),id)
        expect(watch.ok&&watch.data.result).toBe('true')
      }
      threads.push(s.lastStop!.threadId!)
      await resume(line===14?'step-out':'step-over')
    }
    await expect.poll(async()=>(await inspect())?.stackFrames[0]?.line,{timeout:30000}).toBe(20)
    const parent=(await inspect())!
    expect(parent.stackFrames[0]?.name).toBe('Demo.OrderAsync')
    expect(Object.fromEntries(parent.variables.map(v=>[v.name,v.value]))).toMatchObject({customer:'2',quote:'42'})
    await info.attach('parent',{body:JSON.stringify(parent.stackFrames[0]),contentType:'application/json'})
    if(batch){
      await resume('step-out')
      await expect.poll(async()=>(await inspect())?.stackFrames[0]?.line,{timeout:30000}).toBe(27)
      const outer=(await inspect())!
      expect(outer.stackFrames[0]?.name).toBe('Demo.ConfirmAsync')
      expect(Object.fromEntries(outer.variables.map(v=>[v.name,v.value]))).toMatchObject({id:'2',value:'42'})
      await info.attach('outer',{body:JSON.stringify(outer.stackFrames[0]),contentType:'application/json'})
    }
    await resume('continue')
    expect(threads[0]).toBeGreaterThan(0)
    expect(threads[1]).toBeGreaterThan(0)
    expect(threads[1]).not.toBe(threads[0])
    await expect.poll(async()=>(await inspect())?.output.map(o=>o.text).join('')).toContain(batch?'Grand total 10752':'Grand total 64')
    await expect.poll(async()=>(await inspect())?.state).toBe('exited')
  }finally{await closeApp(app)}
})
