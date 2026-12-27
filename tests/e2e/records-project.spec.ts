import { test, expect } from 'playwright/test'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { promisify } from 'node:util'
import { execFile } from 'node:child_process'
import { launchApp, closeApp, enterApp, enterCode, declineWorkspaceSetup } from './harness'

test('build a records app from a custom brief through New project',async ({},info)=>{
  test.setTimeout(210_000)
  const parent = await mkdtemp(join(tmpdir(),'sxclaw-brief-'))
  const running = await launchApp({env:{OPENASSIST_E2E_PICK_FOLDER:parent}})
  try {
    const {page}=running
    await enterApp(page)
    await enterCode(page)
    await page.getByRole('button',{name:/^New project/u}).click()
    const dialog=page.locator('.code-new-project')
    await dialog.locator('input[value="web-records"]').check()
    const brief=dialog.locator('.ide-record-brief textarea')
    await brief.fill('Teams: School, Exhibit\nRooms: Name, Seats')
    await dialog.locator('#code-new-project-name').fill('district-exhibits')
    await page.screenshot({path:info.outputPath('project-brief.png')})
    await dialog.getByRole('button',{name:'Create project',exact:true}).click()
    await expect(page.locator('.code-ide')).toBeVisible({timeout:35_000})
    await declineWorkspaceSetup(page)
    const cwd=join(parent,'district-exhibits')
    const definition=JSON.parse(await readFile(join(cwd,'app.json'),'utf8'))
    expect(definition.sections).toEqual([{title:'Teams',fields:['School','Exhibit']},{title:'Rooms',fields:['Name','Seats']}])
    // Only this test's freshly generated source is executed.
    const run=(...args:string[])=>promisify(execFile)(process.execPath,args,{cwd,windowsHide:true,timeout:30000})
    await run('--test','records.test.cjs')
    await run('build.cjs')
    expect(await readFile(join(cwd,'dist','app.json'),'utf8')).toBe(await readFile(join(cwd,'app.json'),'utf8'))
  }finally{
    await closeApp(running)
    await rm(parent,{recursive:true,force:true,maxRetries:10,retryDelay:200})
  }
})
