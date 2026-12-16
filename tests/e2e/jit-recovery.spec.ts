import {test,expect} from 'playwright/test'
import {launchApp,closeApp,enterApp,enterCode,openFolder} from './harness'

for (const configuration of ['Debug','Release'] as const) test(configuration+' across a library, filtered retry, finally and deferred disposal',async({},info)=>{
  const root=process.env.SXCLAW_RECOVERY_PROJECT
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
    const launch=await page.evaluate(configuration=>window.desktopApi.dap.launchDotnet({
      project:'AsyncRecovery.csproj',configuration,mixed:true,portableJit:true,build:false,stopOnEntry:false,args:[],
      breakpoints:[{path:'Ledger/Invoice.cs',items:[{line:20,condition:'batch == 56',logMessage:null}]},
        {path:'Program.cs',items:[{line:26,condition:null,logMessage:null}]}]
    }),configuration)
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
      expect(s.stackFrames[0]).toMatchObject({name,sourcePath:name.startsWith('Invoice.')?'Ledger/Invoice.cs':'Program.cs'})
      expect(locals).toMatchObject(values)
      if(name==='Invoice.ReadAsync')expect(s.stackFrames[1]?.name).toBe('Reconcile.RunAsync')
      const moved=await page.evaluate(({sessionId,action})=>window.desktopApi.dap.control({sessionId,action}),{sessionId:id,action})
      if(!moved.ok)throw Error(moved.error.message)
    }
    await stop(20,'Invoice.ReadAsync','step-over',{batch:'56'})
    if(configuration==='Debug')await stop(21,'Invoice.ReadAsync','step-over',{batch:'56'})
    await stop(22,'Invoice.ReadAsync','step-over',{batch:'56'})
    if(configuration==='Debug')await stop(23,'Invoice.ReadAsync','step-over',{batch:'56'})
    await stop(24,'Invoice.ReadAsync','step-out',{batch:'56'})
    await stop(8,'Reconcile.RunAsync','continue',{batch:'56'})
    await stop(26,'Reconcile.Main','continue',{released:'129'})
    await expect.poll(async()=>(await inspect())?.output.map(o=>o.text).join('')).toContain('Posted 99072, recovered 16, released 128')
    await expect.poll(async()=>(await inspect())?.output.map(o=>o.text).join('')).toContain('Approval cancelled, released 129')
    await expect.poll(async()=>(await inspect())?.state).toBe('exited')
  }finally{await closeApp(app)}
})
