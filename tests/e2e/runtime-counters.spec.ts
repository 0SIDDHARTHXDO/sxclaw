import { test,expect } from 'playwright/test'
import { readdir } from 'node:fs/promises'
import { closeApp,enterApp,enterCode,launchApp,openFolder } from './harness'

test('runtime counters capture managed memory and separate GC generations',async({},info)=>{
  test.skip(process.env.SXCLAW_REAL_COUNTERS!=='1')
  const root=process.env.SXCLAW_QA_PROFILE_APP
  test.skip(!root,'Requires a compiled Orders.csproj Debug fixture with CalculateTotals() and dotnet-counters.')
  const before=new Set(await readdir(root!))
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
    for(const prefix of ['dotnet:counters:']){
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
      },result.data.id),{intervals:[200],timeout:60000}).toBe('passed')
      console.log(taskId,Date.now()-start,'ms')
    }
    const file=(await readdir(root!)).find(f=>!before.has(f)&&f.endsWith('.counters.json'))
    expect(file).toBeTruthy()
    await page.locator('.code-tree').getByText(file!,{exact:true}).click({timeout:12000})
    await page.getByRole('button',{name:'Runtime counters',exact:true}).click()
    const ui=page.getByRole('region',{name:'Runtime counters'})
    await expect(ui.locator('strong').last()).toContainText('working_set')
    await expect(ui.getByRole('img')).toBeVisible()
    await ui.getByLabel('Filter counters').fill('dotnet.gc')
    await expect(ui.locator('tbody')).toContainText('gen0')
    await expect(ui.locator('tbody')).toContainText('gen2')
    await ui.locator('tbody button').filter({hasText:'gen2'}).first().click()
    await expect(ui.locator('.sx-counters-plot')).toContainText('gen2')
    await ui.getByLabel('Filter counters').fill('memory')
    await ui.locator('tbody button').filter({hasText:'working_set'}).click()
    await ui.screenshot({path:info.outputPath('memory.png')})
  }finally{await closeApp(r)}
})
