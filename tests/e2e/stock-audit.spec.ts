import {test,expect} from 'playwright/test'
import {closeApp,enterApp,enterCode,launchApp,openFolder} from './harness'

test('StockAudit shows the WinForms layout and inspects the returned million-row totals', async ({},info)=>{
  const root=process.env.SXCLAW_STOCK_AUDIT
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
    const close=page.locator('.trustflow-dialog').getByRole('button',{name:'Close',exact:true})
    await page.addLocatorHandler(close,()=>close.click())
    await page.locator('.code-tree').getByText('AuditForm.Designer.cs',{exact:true}).click()
    await page.getByRole('button',{name:'Form layout',exact:true}).click()
    const ui=page.getByRole('region',{name:'Windows Forms layout'})
    await expect(ui.getByTitle('Button · open')).toBeVisible()
    await expect(ui.getByTitle('Label · results')).toBeVisible()
    await ui.screenshot({path:info.outputPath('audit-form.png')})
    const args=['Warehouse ledger 2026.csv']
    const launch=await page.evaluate(args=>window.desktopApi.dap.launchDotnet({
      project:'StockAudit.csproj',configuration:'Debug',mixed:true,build:false,stopOnEntry:false,args,
      breakpoints:[{path:'Program.cs',items:[{line:19,condition:null,logMessage:null}]},
        {path:'inventory.cpp',items:[{line:54,condition:null,logMessage:null}]}]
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

    const native=await stopAt('audit',54)
    await info.attach('Native stack',{body:JSON.stringify(native.stackFrames.slice(0,8)),contentType:'application/json'})
    expect(native.stackFrames.some(f=>f.name.includes('Program.Check'))).toBe(true)
    await resume('continue')
    const managed=await stopAt('Program.Check',19)
    const frame=managed.stackFrames[0]!.id
    expect(await watch('totals.rows',frame)).toBe('1000000')
    expect(await watch('totals.negative',frame)).toBe('36152')
    expect(await watch('totals.units',frame)).toBe('14')
    await resume('continue')
    await expect.poll(async()=> (await inspect())?.output.map(o=>o.text).join(''),{timeout:20000}).toContain('Negative positions 36152')
  } finally {await closeApp(running)}
})
