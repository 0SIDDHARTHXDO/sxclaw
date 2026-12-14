import {test,expect} from 'playwright/test'
import {closeApp,enterApp,enterCode,launchApp,openFolder} from './harness'

test('mixed order ledger stops at conditional native breakpoint and watches both frames', async ({},info)=>{
  const root=process.env.SXCLAW_QA_PROFILE_APP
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
    const args=['West coast','', 'folder\\','a"b']
    const launch=await page.evaluate(args=>window.desktopApi.dap.launchDotnet({
      project:'Orders.csproj',configuration:'Debug',mixed:true,build:false,stopOnEntry:false,args,
      breakpoints:[{path:'Program.cs',items:[{line:10,condition:null,logMessage:null}]},
        {path:'Quotes.cpp',items:[{line:71,condition:'region == 2',logMessage:null}]}]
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
    const watch=async(expression:string,frameId:number)=>{
      const r=await page.evaluate(data=>window.desktopApi.dap.evaluate(data),{sessionId,frameId,expression})
      if(!r.ok)throw Error(r.error.message)
      return r.data.result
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
    const managed=await stopAt('Orders.Main',10)
    expect(managed.capabilities.conditionalBreakpoints).toBe(true)
    expect(await watch('first',managed.stackFrames[0]!.id)).toBe('648')
    await resume('continue')
    const native=await stopAt('Quote',71)
    expect(await watch('region',native.stackFrames[0]!.id)).toBe('2')
    expect(await watch('subtotal',native.stackFrames[0]!.id)).toBe('754')
    const caller=native.stackFrames.find(f=>f.name.includes('Orders.Main'))
    expect(caller).toBeTruthy()
    expect(await watch('first',caller!.id)).toBe('648')
    await info.attach('Interop stack',{body:JSON.stringify(native.stackFrames.slice(0,8)),contentType:'application/json'})
    await resume('step-over')
    const next=await stopAt('Quote',72)
    expect(await watch('total',next.stackFrames[0]!.id)).toBe('779')
    await resume('step-out')
    await stopAt('Orders.Main')
    await resume('continue')
    await expect.poll(async()=> (await inspect())?.output.map(o=>o.text).join(''),{timeout:15000}).toContain('Quotes 648 779')
    await expect.poll(async()=> (await inspect())?.output.map(o=>o.text).join(''),{timeout:15000}).toMatch(/Args \[.*\]/)
    const output=(await inspect())!.output.map(o=>o.text).join('')
    expect(JSON.parse(output.match(/Args (\[[^\r\n]*\])/)![1]!)).toEqual(args)
  } finally {await closeApp(running)}
})
