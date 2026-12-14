import { createHash } from 'node:crypto'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { expect, test } from 'playwright/test'
import { closeApp, enterApp, enterCode, launchApp, openFolder } from './harness'

test('Kilo Code desktop sidebar',async({},info)=>{
  test.skip(!process.env.SXCLAW_QA_KILO)
  const supervised=process.env.SXCLAW_QA_INTERACTIVE==='kilo'
  test.setTimeout(supervised ? 850000 : 340000)
  const archive=process.env.SXCLAW_QA_KILO!
  expect(createHash('sha256').update(await readFile(archive)).digest('hex')).toBe('e777ef234999ad5228c0b054dec168ff00848807dbe6375f922c0b172951ca85')
  const root=await mkdtemp(join(tmpdir(),'sx-dock-'))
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
    const id='kilocode.kilo-code'
    const icon=page.locator('[data-tool="runtime:'+id+'" i]')
    await expect(icon).toBeVisible({timeout:180000})
    await expect(icon.locator('img')).toBeVisible()
    await expect.poll(()=>icon.locator('img').evaluate(img=>(img as HTMLImageElement).naturalWidth)).toBeGreaterThan(0)
    await page.getByRole('button',{name:'Explorer',exact:true}).first().click()
    await icon.click()
    const slot=page.locator('.sx-panel-host')
    await expect(slot).toBeVisible()

    const host=()=>app.context().pages().find(p=>p.url().startsWith('http://127.0.0.1:'))
    await expect.poll(()=>!!host(),{timeout:65000}).toBe(true)
    const wc=host()!
    const actions=wc.getByRole('toolbar',{name:'Extension actions'})
    const profileButton=actions.getByRole('button',{name:'Profile',exact:true})
    await expect(profileButton).toBeVisible({timeout:95000})
    const view=wc.frameLocator('iframe.webview.sx-extension-frame').frameLocator('iframe#active-frame')
    const review=view.getByText(/^review first$/i)
    await expect(review).toBeVisible({timeout:60000})
    const close=view.getByText('Close',{exact:true})
    if(await close.isVisible())await close.click()
    await review.click()
    await expect(review).toBeHidden()
    await profileButton.click()
    const back=actions.getByRole('button',{name:'Back to extension'})
    await expect(back).toBeVisible({timeout:30000})
    const login=view.getByText('Login with Kilo Code',{exact:true})
    await expect(login).toBeVisible({timeout:25000})
    if(!supervised)await wc.screenshot({path:info.outputPath('profile.png')})
    else {
      // Only open the requested HTTPS verification page once. Never collect the code.
      await app.evaluate(({dialog,shell})=>{
        const external=shell.openExternal.bind(shell)
        const allowed=(name:string)=>['kilo.ai','kilocode.ai'].some(d=>name===d||name.endsWith('.'+d))
        dialog.showMessageBox=(async(_owner:Electron.BrowserWindow,opts:Electron.MessageBoxOptions)=>{
          const domain=/^Open ([a-z0-9.-]+) in your default browser\?$/.exec(opts?.message||'')?.[1]
          const allow=opts?.title==='Extension link' && domain && allowed(domain) && !process.env.SXCLAW_TEST_OPEN
          return {response:allow?1:0,checkboxChecked:false}
        }) as typeof dialog.showMessageBox
        shell.openExternal=async url=>{
          const u=new URL(url)
          if(u.protocol!=='https:' || !allowed(u.hostname) || process.env.SXCLAW_TEST_OPEN)throw Error('Unexpected login target')
          await external(url)
          process.env.SXCLAW_TEST_OPEN='yes'
        }
      })
      await login.click({timeout:15000})
      const open=wc.locator('.monaco-dialog-box .monaco-button').filter({hasText:/^Open$/}).first()
      let prompted=false,opened=false,loggedIn=false
      for(let i=0;i<390;i++){
        await page.waitForTimeout(1400)
        if(!opened && await app.evaluate(()=>process.env.SXCLAW_TEST_OPEN==='yes')){
          console.log('BROWSER_OPEN')
          opened=true
        }
        const browser=view.getByText('Open Browser',{exact:true})
        if(!opened && !prompted && await browser.isVisible()){
          prompted=true
          await browser.click({timeout:5000})
        }
        if(!opened && await open.isVisible())await open.click({timeout:3000})
        if(await view.getByText('Login failed',{exact:true}).isVisible())throw Error('Publisher reported login failure')
        if(await view.getByText('Log Out',{exact:true}).isVisible()){loggedIn=true;break}
        if(!opened && i>45)throw Error('Browser did not receive login request')
        if(opened && i%12===0 && await profileButton.isVisible())await profileButton.click()
      }
      expect(loggedIn).toBe(true)
      console.log('KILO_ACCOUNT_CONFIRMED')
    }
    await back.click()
    await expect(profileButton).toBeVisible()
    await expect.poll(()=>wc.evaluate(()=>document.elementFromPoint(50,100)?.matches('iframe.sx-extension-frame'))).toBe(true)
    if(!supervised){
      await profileButton.click()
      await expect(login).toBeVisible()
      await back.click()
      await expect(profileButton).toBeVisible()
    }
    await expect(editor).toContainText('amount')
    await page.getByRole('button',{name:'Close extension session'}).click()
    await expect(slot).toHaveCount(0)
  }finally{
    await closeApp(running)
    await rm(root,{recursive:true,force:true,maxRetries:4})
  }
})
