import { createHash } from 'node:crypto'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, test } from 'playwright/test'
import { closeApp, enterApp, enterCode, launchApp, openFolder } from './harness'

test('formats with the published Prettier VSIX and keeps the file unchanged until Save',async ({},info)=>{
  test.setTimeout(240000)
  const archive=process.env.SXCLAW_QA_PRETTIER
  test.skip(!archive,'Set SXCLAW_QA_PRETTIER to the Open VSX esbenp.prettier-vscode 12.4.0 archive')
  expect(createHash('sha256').update(await readFile(archive!)).digest('hex'))
    .toBe('fb730ea4306d09cdc0a3aaa9e9baae28058cc97a4fbfce8b056b377a0639a9fe')
  const root=await mkdtemp(join(tmpdir(),'sx-format-'))
  const file=join(root,'orders.js')
  const source='const order={name:"Ravi",total:42};\n'
  await writeFile(file,source)
  await mkdir(join(root,'.vscode'))
  await writeFile(join(root,'.vscode','settings.json'),JSON.stringify({'[javascript]':{'editor.defaultFormatter':'esbenp.prettier-vscode'}}))
  await writeFile(join(root,'.prettierrc'),JSON.stringify({semi:false,singleQuote:true}))
  const running=await launchApp({env:{OPENASSIST_E2E_PICK_VSIX:archive!}})
  const {page}=running
  try {
    await enterApp(page)
    await enterCode(page)
    await openFolder(page,root)
    const trust=page.locator('.trust-bar-state')
    if(await trust.getAttribute('data-trust')!=='trusted') await trust.click()
    await expect(trust).toHaveAttribute('data-trust','trusted')
    await page.locator('.code-tree').getByText('orders.js',{exact:true}).click()
    const lines=page.locator('.code-monaco-host .view-lines')
    await expect(lines).toContainText('Ravi')
    await page.getByRole('button',{name:'Extensions',exact:true}).click()
    await page.locator('.code-extensions-install-vsix').click()
    const tools=page.locator('.sx-runtime-tools')
    await expect(tools.getByRole('list',{name:'Runtime packages'})).toContainText('Prettier',{timeout:90000})
    await tools.getByRole('button',{name:'Format with extensions'}).click()
    await expect(tools.locator('[role=status],[role=alert]')).not.toHaveText(/Loading/,{timeout:95000})
    await expect(tools.locator('[role=status],[role=alert]')).toContainText('Formatted file')
    await expect(lines).toContainText("name: 'Ravi'")
    expect(await readFile(file,'utf8')).toBe(source)
    await page.locator('.code-save-button').click()
    await expect.poll(async()=>(await readFile(file,'utf8')).trim()).toBe("const order = { name: 'Ravi', total: 42 }")
    await page.screenshot({path:info.outputPath('prettier.png')})
    await tools.getByRole('button',{name:'Extension workspace',exact:true}).click()
    const workspaceState=()=>running.app.evaluate(async({BrowserWindow,WebContentsView})=>{
      const view=BrowserWindow.getAllWindows()[0]!.contentView.children.find(c=>c instanceof WebContentsView) as Electron.WebContentsView|undefined
      if(!view)return ''
      return view.webContents.executeJavaScript("document.querySelector('.monaco-workbench') && document.getElementById('sx-return')?.textContent")
    })
    await expect.poll(workspaceState,{timeout:90000}).toBe('Extensions  ·  Return to SXCLAW')
    expect(await running.app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows().length)).toBe(1)
    const linkReview=await running.app.evaluate(async({BrowserWindow,WebContentsView,dialog,shell})=>{
      const view=BrowserWindow.getAllWindows()[0]!.contentView.children.find(c=>c instanceof WebContentsView) as Electron.WebContentsView
      const ask=dialog.showMessageBox, open=shell.openExternal
      const prompts:string[]=[],opened:string[]=[]
      try {
        dialog.showMessageBox=(async(_parent:Electron.BrowserWindow,opts:Electron.MessageBoxOptions)=>{
          prompts.push(opts.message)
          return {response:prompts.length===1?0:1,checkboxChecked:false}
        }) as typeof ask
        shell.openExternal=async url=>{ opened.push(url) }
        for(const url of ['https://127.0.0.1/blocked','https://example.org/cancel','https://example.org/device?request=sample']){
          await view.webContents.executeJavaScript('window.open('+JSON.stringify(url)+'); true',true)
          await new Promise(resolve=>setTimeout(resolve,120))
        }
        return {prompts,opened}
      } finally { dialog.showMessageBox=ask; shell.openExternal=open }
    })
    expect(linkReview.prompts).toEqual(['Open example.org in your default browser?','Open example.org in your default browser?'])
    expect(linkReview.opened).toEqual(['https://example.org/device?request=sample'])
    await running.app.evaluate(async({BrowserWindow,WebContentsView})=>{
      const view=BrowserWindow.getAllWindows()[0]!.contentView.children.find(c=>c instanceof WebContentsView) as Electron.WebContentsView
      await view.webContents.executeJavaScript("document.getElementById('sx-return').click()")
    })
    await expect.poll(workspaceState).toBe('')
    await expect(lines).toContainText("name: 'Ravi'")
  } finally {
    await closeApp(running)
    await rm(root,{recursive:true,force:true,maxRetries:5})
  }
})
