import { pickDropdown } from './custom-select'
import { createHash } from 'node:crypto'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { expect, test } from 'playwright/test'
import { closeApp, enterApp, enterCode, launchApp, openFolder } from './harness'
import { buildFixtureVsixFrom } from './vsix-fixture'

async function fixture(root: string) {
  const extension = join(root, 'extension')
  await mkdir(extension)
  await writeFile(join(extension, 'package.json'), JSON.stringify({
    publisher:'sxqa', name:'invoice-tools', displayName:'Invoice tools', version:'1.0.0',
    engines:{vscode:'^1.100.0'}, main:'./index.js', activationEvents:['onView:invoice.history'],
    contributes:{
      viewsContainers:{activitybar:[{id:'invoice-tools', title:'Invoices', icon:'invoice.svg'}]},
      views:{'invoice-tools':[{id:'invoice.history', type:'webview', name:'Review'}]}
    }
  }))
  await writeFile(join(extension,'invoice.svg'),'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path fill="white" d="M4 2h16v20H4z"/></svg>')
  await writeFile(join(extension,'index.js'), `
    const vscode = require('vscode')
    exports.activate = ctx => ctx.subscriptions.push(
      vscode.window.registerWebviewViewProvider('invoice.history',{resolveWebviewView(view){
        view.webview.options={enableScripts:true}
        view.webview.onDidReceiveMessage(async msg=>{
          if(msg!=='save')return
          const file=vscode.Uri.joinPath(vscode.workspace.workspaceFolders[0].uri,'review.txt')
          await vscode.workspace.fs.writeFile(file,Buffer.from(vscode.window.activeTextEditor?.document.getText()||'missing'))
        })
        view.webview.html='<button id="save">Review invoice</button><script>const api=acquireVsCodeApi();document.getElementById("save").onclick=()=>api.postMessage("save")</script>'
      }})
    )
  `)
  return buildFixtureVsixFrom(extension, join(root,'invoice.vsix'))
}

for (const published of [false,true]) test(published ? 'published Cline opens onboarding without a second window' : 'installed webview shares a project and switches with chat',async({},info)=>{
  test.skip(published && !process.env.SXCLAW_QA_CLINE,'Optional published VSIX')
  test.setTimeout(230000)
  const root=await mkdtemp(join(tmpdir(),'sx-dock-'))
  const archive=published ? process.env.SXCLAW_QA_CLINE! : await fixture(root)
  if (published) expect(createHash('sha256').update(await readFile(archive)).digest('hex')).toBe('83b87f50bbe83b8192f3f19c2a6c69be12526a58adaf6dcbc6bb8a2d0e382582')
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
    const id=published?'saoudrizwan.claude-dev':'sxqa.invoice-tools'
    const icon=page.locator('[data-tool="runtime:'+id+'" i]')
    await expect(icon).toBeVisible({timeout:75000})
    await expect(icon.locator('img')).toBeVisible()
    await expect.poll(()=>icon.locator('img').evaluate(img=>(img as HTMLImageElement).naturalWidth)).toBeGreaterThan(0)
    await page.getByRole('button',{name:'Explorer',exact:true}).first().click()
    await icon.click()
    const slot=page.locator('.sx-panel-host')
    await expect(slot).toBeVisible()
    const inspect=()=>app.evaluate(async({BrowserWindow,WebContentsView})=>{
      const view=BrowserWindow.getAllWindows()[0]?.contentView.children.find(c=>c instanceof WebContentsView) as Electron.WebContentsView|undefined
      if(!view || !view.getVisible())return null
      const wc=view.webContents
      for (const frame of wc.mainFrame.framesInSubtree) {
        if(frame===wc.mainFrame)continue
        try{
          const text=await frame.executeJavaScript("document.body?.innerText?.slice(0,400)")
          if(text && /Review invoice|Cline|Get started|Sign in/i.test(text) && !text.includes('ExtensionHostWorker'))return {text,bounds:view.getBounds(),id:wc.id}
        }catch{}
      }
      return null
    })
    await expect.poll(async()=>{
      const error=await page.locator('.sx-panel-error').allTextContents()
      if(error.length)throw Error(error.join(' '))
      return (await inspect())?.text ?? ''
    },{timeout:100000}).toMatch(published?/How will you use Cline/:/Review invoice/)
    const first=await inspect()
    await expect.poll(async()=>app.evaluate(async({BrowserWindow,WebContentsView})=>{
      const view=BrowserWindow.getAllWindows()[0]!.contentView.children.find(c=>c instanceof WebContentsView) as Electron.WebContentsView
      const wc=view.webContents
      const visible=await wc.executeJavaScript("document.elementFromPoint(45,90)?.matches('iframe.sx-extension-frame')")
      if(!visible)return false
      const shot=await wc.capturePage()
      const {width,height}=shot.getSize()
      const image=shot.crop({x:0,y:0,width,height:Math.floor(height*0.68)}).toBitmap()
      return new Set(image).size>8
    }),{timeout:12000}).toBe(true)
    const snapshot=await app.evaluate(async({BrowserWindow,WebContentsView})=>{
      const view=BrowserWindow.getAllWindows()[0]!.contentView.children.find(c=>c instanceof WebContentsView) as Electron.WebContentsView
      return (await view.webContents.capturePage()).toPNG().toString('base64')
    })
    await writeFile(info.outputPath('view.png'),Buffer.from(snapshot,'base64'))
    await page.screenshot({path:info.outputPath('dock.png')})
    const rect=await slot.boundingBox()
    expect(Math.abs(first!.bounds.x-rect!.x)).toBeLessThan(3)
    expect(Math.abs(first!.bounds.height-rect!.height)).toBeLessThan(3)
    await expect(editor).toBeVisible()
    await expect(page.locator('.code-tree')).toBeVisible()
    await page.locator('.sx-panel-tabs').getByRole('button',{name:'SXCLAW',exact:true}).click()
    await expect.poll(inspect).toBeNull()
    await expect(page.locator('.code-ai-dock')).toBeVisible()
    await pickDropdown(page.getByRole('button',{name:'Open extension panel',exact:true}), {index:0})
    await expect.poll(async()=>(await inspect())?.id).toBe(first!.id)
    await app.evaluate(({BrowserWindow})=>{const w=BrowserWindow.getAllWindows()[0]!;w.unmaximize();w.setSize(1200,770)})
    await expect.poll(async()=>Math.abs(((await inspect())?.bounds.x??0)-(await slot.boundingBox())!.x)).toBeLessThan(3)
    expect(await app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows().length)).toBe(1)
    // Route real pointer input through Chromium to the nested webview.
    const host = app.context().pages().find(p=>p.url().startsWith('http://127.0.0.1:'))
    const target = host?.frames().find(f=>f.url().includes('fake.html'))
    if (!target) throw Error('No extension webview')
    if(published){
      await expect(target.getByText('Login to Cline',{exact:true})).toBeVisible()
      const actions=host!.getByRole('toolbar',{name:'Extension actions'})
      for(const name of ['Account','History','Settings'])await expect(actions.getByRole('button',{name,exact:true})).toBeVisible()
      if (process.env.SXCLAW_QA_CLINE_LINK === '1') {
        // Only exercise the consent boundary. No tokens, browser session or account.
        await app.evaluate(({dialog,shell})=>{
          const original=dialog.showMessageBox
          dialog.showMessageBox=((owner:Electron.BrowserWindow,opts:Electron.MessageBoxOptions)=>{
            if(opts.title!=='Extension link')return original(owner,opts)
            process.env.SXCLAW_TEST_REVIEWED=opts.message
            return Promise.resolve({response:0,checkboxChecked:false})
          }) as typeof original
          shell.openExternal=async()=>{process.env.SXCLAW_TEST_LAUNCH='unexpected'}
        })
        const dismiss=host!.locator('.notifications-toasts .codicon-notifications-clear').first()
        if(await dismiss.isVisible())await dismiss.click()
        await target.getByText('Login to Cline',{exact:true}).click()
        const open=host!.locator('.monaco-dialog-box .monaco-button').filter({hasText:/^Open$/}).first()
        await expect.poll(async()=>{
          if(await open.isVisible())await open.click({timeout:2000})
          return app.evaluate(()=>process.env.SXCLAW_TEST_REVIEWED||'')
        },{timeout:18000}).toMatch(/^Open [a-z0-9.-]*cline\.bot in your default browser/)
        expect(await app.evaluate(()=>process.env.SXCLAW_TEST_LAUNCH)).toBeUndefined()
      } else {
        await target.getByText('Bring my own API key',{exact:true}).click()
        await target.getByText('Continue',{exact:true}).click()
        await expect(target.getByText('Configure your provider',{exact:true})).toBeVisible()
        await info.attach('setup',{body:await target.locator('body').innerText(),contentType:'text/plain'})
      }
    } else {
      await target.getByRole('button',{name:'Review invoice'}).click()
      await expect.poll(()=>readFile(join(workspace,'review.txt'),'utf8').catch(()=>'')).toBe(text)
    }
    await info.attach('panel',{body:JSON.stringify(first),contentType:'application/json'})
    await page.getByRole('button',{name:'Close extension session'}).click()
    await expect(slot).toHaveCount(0)
    await expect(page.locator('.code-ai-dock')).toBeVisible()
    await expect.poll(inspect).toBeNull()
  } finally {
    await closeApp(running)
    await rm(root,{recursive:true,force:true,maxRetries:4})
  }
})
