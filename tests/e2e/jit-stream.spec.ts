import {test,expect} from 'playwright/test'
import {launchApp,closeApp,enterApp,enterCode,openFolder} from './harness'

for (const configuration of ['Debug','Release'] as const) for (const cancel of [false,true]) test(configuration+' '+(cancel?'optimized cancellation resumes after a filtered catch':'optimized async stream and generic ValueTask retain their own positions'),async({},info)=>{
  const root=process.env.SXCLAW_STREAM_PROJECT
  test.skip(!root||process.platform!=='win32')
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
    const launch=await page.evaluate(({cancel,configuration})=>window.desktopApi.dap.launchDotnet({
      project:'StreamLedger.csproj',configuration,mixed:true,portableJit:true,build:false,stopOnEntry:false,args:[],
      breakpoints:[{path:'Program.cs',items:(cancel?[43]:[12,22]).map(line=>({line,condition:'account == '+(cancel?7:2),logMessage:null}))}]
    }),{cancel,configuration})
    if(!launch.ok)throw Error(launch.error.message)
    const id=launch.data.id
    const inspect=async()=>page.evaluate(async id=>{
      const result=await window.desktopApi.dap.listSessions()
      if(!result.ok)throw Error(result.error.message)
      return result.data.sessions.find(session=>session.id===id)
    },id)
    async function stop(line:number,name:string,action:'step-over'|'step-out'|'continue',values:Record<string,string>={}){
      await expect.poll(async()=>{
        const s=await inspect()
        return s?.error||s?.stackFrames[0]?.line||s?.output.slice(-2)
      },{timeout:35000}).toBe(line)
      const s=(await inspect())!
      const locals=Object.fromEntries(s.variables.map(v=>[v.name,v.value]))
      await info.attach('line-'+line,{body:JSON.stringify({frames:s.stackFrames.slice(0,4),locals}),contentType:'application/json'})
      expect(s.stackFrames[0]).toMatchObject({name:'StreamLedger.'+name,sourcePath:'Program.cs'})
      expect(locals).toMatchObject(values)
      if(name==='Events'||name==='PriceAsync'){
        expect(s.stackFrames[1]?.name).toBe('StreamLedger.SettleAsync')
        expect(s.stackFrames.some(frame=>frame.name==='StreamLedger.Main'&&frame.id<=-2001)).toBe(false)
      }
      const moved=await page.evaluate(({sessionId,action})=>window.desktopApi.dap.control({sessionId,action}),{sessionId:id,action})
      if(!moved.ok)throw Error(moved.error.message)
    }
    if(cancel){
      await stop(43,'CancelAsync','step-over',{account:'7'})
      await stop(44,'CancelAsync','continue')
    }else{
      await stop(12,'Events','step-over',{first:'20'})
      await stop(13,'Events','step-over')
      await stop(14,'Events','continue',{first:'20'})
      await stop(22,'PriceAsync','step-over',{amount:'40'})
      await stop(23,'PriceAsync','step-out',{amount:'40'})
      await stop(33,'SettleAsync','continue',{total:'42'})
    }
    await expect.poll(async()=>(await inspect())?.output.map(o=>o.text).join('')).toContain('Settled 84, cancelled 7, closed 1')
    await expect.poll(async()=>(await inspect())?.state).toBe('exited')
  }finally{await closeApp(app)}
})
