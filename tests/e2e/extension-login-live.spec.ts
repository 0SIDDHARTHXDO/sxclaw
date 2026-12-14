import { createHash } from 'node:crypto'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { expect, test } from 'playwright/test'
import { closeApp, enterApp, enterCode, launchApp, openFolder } from './harness'

// Explicit supervised test only. Do not enable screenshots, traces, or page text collection.
test('Cline interactive sign-in in a disposable desktop profile',async()=>{
  test.skip(process.env.SXCLAW_QA_INTERACTIVE !== 'cline' || !process.env.SXCLAW_QA_CLINE)
  test.setTimeout(720000)
  const root=await mkdtemp(join(tmpdir(),'sx-dock-'))
  const archive=process.env.SXCLAW_QA_CLINE!
  expect(createHash('sha256').update(await readFile(archive)).digest('hex')).toBe('83b87f50bbe83b8192f3f19c2a6c69be12526a58adaf6dcbc6bb8a2d0e382582')
  const workspace=join(root,'orders')
  await mkdir(workspace)
  const text='export const amount = 42'
  await writeFile(join(workspace,'orders.js'),text)
  // Publishers can store onboarding state in the OS home independently of Electron userData.
  const home=join(root,'home')
  await mkdir(home)
  const running=await launchApp({env:{
    HOME:home,USERPROFILE:home,XDG_CONFIG_HOME:join(home,'config'),XDG_DATA_HOME:join(home,'data'),
    APPDATA:join(home,'Roaming'),LOCALAPPDATA:join(home,'Local'),OPENASSIST_E2E_PICK_VSIX:archive
  }})
  const {page,app}=running
  try {
    await enterApp(page)
    await enterCode(page)
    await openFolder(page,workspace)
    const trust=page.locator('.trust-bar-state')
    if(await trust.getAttribute('data-trust')!=='trusted')await trust.click()
    await page.locator('.code-tree').getByText('orders.js',{exact:true}).click()
    const editor=page.locator('.code-monaco-host .view-lines')
    await expect(editor).toContainText('amount')
    await expect(page.locator('.sx-panel-tabs')).toHaveCount(0)
    await page.getByRole('button',{name:'Extensions',exact:true}).click()
    await page.locator('.code-extensions-install-vsix').click()
    const id='saoudrizwan.claude-dev'
    const icon=page.locator('[data-tool="runtime:'+id+'" i]')
    await expect(icon).toBeVisible({timeout:75000})
    await expect(icon.locator('img')).toBeVisible()
    await expect.poll(()=>icon.locator('img').evaluate(img=>(img as HTMLImageElement).naturalWidth)).toBeGreaterThan(0)
    await page.getByRole('button',{name:'Explorer',exact:true}).first().click()
    await icon.click()
    const slot=page.locator('.sx-panel-host')
    await expect(slot).toBeVisible()
    const host=()=>app.context().pages().find(p=>p.url().startsWith('http://127.0.0.1:'))
    const panel=()=>host()?.frames().find(f=>f.url().includes('fake.html'))
    await expect.poll(async()=>!!await panel()?.getByText('Login to Cline',{exact:true}).isVisible(),{timeout:100000}).toBe(true)
    await app.evaluate(({dialog,shell})=>{
      const external=shell.openExternal.bind(shell)
      const approved=(name:string)=> name==='cline.bot'||name.endsWith('.cline.bot')
      dialog.showMessageBox=(async(_owner:Electron.BrowserWindow,opts:Electron.MessageBoxOptions)=>{
        const host=/^Open ([a-z0-9.-]+) in your default browser\?$/.exec(opts?.message||'')?.[1]
        const allow=opts?.title==='Extension link' && host && approved(host) && !process.env.SXCLAW_TEST_OPEN
        return {response:allow?1:0,checkboxChecked:false}
      }) as typeof dialog.showMessageBox
      shell.openExternal=async url=>{
        const u=new URL(url)
        if (u.protocol!=='https:' || !approved(u.hostname) || process.env.SXCLAW_TEST_OPEN) throw Error('Unexpected sign-in target')
        await external(url)
        process.env.SXCLAW_TEST_OPEN='yes'
      }
    })
    const dismiss=host()!.locator('.notifications-toasts .codicon-notifications-clear').first()
    if(await dismiss.isVisible())await dismiss.click()
    await panel()!.getByText('Login to Cline',{exact:true}).click()
    const open=host()!.locator('.monaco-dialog-box .monaco-button').filter({hasText:/^Open$/}).first()
    await expect.poll(async()=>{
      if(await open.isVisible())await open.click({timeout:2000})
      return app.evaluate(()=>process.env.SXCLAW_TEST_OPEN==='yes')
    },{timeout:30000}).toBe(true)
    console.log('BROWSER_OPEN')
    let account=false
    for(let i=0;i<300;i++){
      await page.waitForTimeout(1600)
      const frame=panel()
      if(!frame)continue
      if(await frame.getByText('Log out',{exact:true}).isVisible()){account=true;break}
      if(await frame.getByText('Login to Cline',{exact:true}).isVisible())continue
      if(i%5===0){
        const accountButton=host()!.getByRole('toolbar',{name:'Extension actions'}).getByRole('button',{name:'Account',exact:true})
        if(await accountButton.isVisible())await accountButton.click()
      }
      if(i%10===0)console.log('WAITING_FOR_ACCOUNT_CONFIRMATION')
    }
    expect(account,'Authenticated account screen must expose Log out').toBe(true)
    console.log('ACCOUNT_CONFIRMED')
  } finally {
    await closeApp(running)
    await rm(root,{recursive:true,force:true,maxRetries:4})
  }
})
