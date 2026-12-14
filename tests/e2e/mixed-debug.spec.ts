import {test,expect} from 'playwright/test'
import {closeApp,enterApp,enterCode,launchApp,openFolder} from './harness'

// The fixture must be an explicitly prepared Debug build, never an arbitrary workspace.
test('Windows mixed breakpoint stack across managed and native code',async({},info)=>{
  const root=process.env.SXCLAW_MIXED_PROJECT
  test.skip(!root || process.platform!=='win32','Requires the local Interop fixture and Visual Studio workloads')
  test.setTimeout(180000)
  const running=await launchApp({env:{OPENASSIST_E2E_WORKSPACE:root!}})
  const {page}=running
  try{
    await enterApp(page)
    await page.evaluate(()=>window.desktopApi.workspace.choose())
    const trust=page.locator('.trust-bar-state')
    await expect(trust).toBeEnabled()
    if(await trust.getAttribute('data-trust')!=='trusted')await trust.click()
    await enterCode(page)
    await openFolder(page,root!)
    const launched=await page.evaluate(()=>window.desktopApi.dap.launchDotnet({
      project:'Interop.csproj',configuration:'Debug',mixed:true,build:false,stopOnEntry:false,args:[],
      breakpoints:[{path:'Program.cs',items:[{line:7,condition:null,logMessage:null}]},
        {path:'Counter.cpp',items:[{line:2,condition:null,logMessage:null}]}]
    }))
    if(!launched.ok)throw Error(launched.error.message)
    const id=launched.data.id
    const inspect=()=>page.evaluate(async id=>{
      const list=await window.desktopApi.dap.listSessions()
      if(!list.ok)throw Error(list.error.message)
      return list.data.sessions.find(s=>s.id===id)
    },id)
    for(const expected of ['Demo.Main','Add']){
      try{
        await expect.poll(async()=>{
          const session=await inspect()
          if(session?.error)throw Error(session.error)
          return session?.stackFrames[0]?.name
        },{timeout:35000}).toContain(expected)
      }catch(error){
        const s=await inspect()
        const diagnostic=JSON.stringify({expected,top:s?.stackFrames[0],error:s?.error,output:s?.output.slice(-6)})
        console.log(diagnostic)
        await info.attach('Stop diagnostics',{body:diagnostic,contentType:'application/json'})
        throw error
      }
      const snapshot=await inspect()
      expect(snapshot?.adapterId).toBe('windows-mixed')
      if(expected==='Add')expect(snapshot?.stackFrames.some(frame=>frame.name.includes('Demo.Main'))).toBeTruthy()
      await info.attach(expected,{body:JSON.stringify(snapshot?.stackFrames.slice(0,5)),contentType:'application/json'})
      if(expected==='Add'){
        const stepped=await page.evaluate(sessionId=>window.desktopApi.dap.control({sessionId,action:'step-over'}),id)
        if(!stepped.ok)throw Error(stepped.error.message)
        await expect.poll(async()=>(await inspect())?.stackFrames[0]?.line,{timeout:20000}).toBe(3)
        const vars=(await inspect())?.variables
        await info.attach('native-variables',{body:JSON.stringify(vars),contentType:'application/json'})
        expect(vars?.some(v=>v.name==='total' && v.value==='42')).toBeTruthy()
        const back=await page.evaluate(sessionId=>window.desktopApi.dap.control({sessionId,action:'step-out'}),id)
        if(!back.ok)throw Error(back.error.message)
        await expect.poll(async()=>(await inspect())?.stackFrames[0]?.name,{timeout:20000}).toContain('Demo.Main')
      }
      const continued=await page.evaluate(sessionId=>window.desktopApi.dap.control({sessionId,action:'continue'}),id)
      if(!continued.ok)throw Error(continued.error.message)
    }
    await expect.poll(async()=>(await inspect())?.output.map(row=>row.text).join(''),{timeout:15000}).toContain('42')
  }finally{await closeApp(running)}
})
