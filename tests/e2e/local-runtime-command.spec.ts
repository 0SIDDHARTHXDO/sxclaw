import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, test } from 'playwright/test'
import { closeApp, enterApp, enterCode, launchApp, openFolder } from './harness'
import { buildFixtureVsixFrom } from './vsix-fixture'

test('a user-authored VSIX command edits the active buffer, supports undo and persists after restart', async () => {
  test.setTimeout(300_000)
  const root = await mkdtemp(join(tmpdir(), 'sxclaw-package-'))
  const workspace = join(root, 'project')
  const extension = join(root, 'extension')
  await mkdir(workspace)
  await mkdir(extension)
  await writeFile(join(workspace,'bill.txt'),'bill total')
  await writeFile(join(workspace, 'index.js'), 'export const answer = 42\n')
  await writeFile(join(extension, 'package.json'), JSON.stringify({
    publisher: 'local-qa', name: 'editor-check', displayName: 'Editor Check', version: '1.0.0',
    engines: { vscode: '^1.100.0' }, main: './index.js', activationEvents:['onLanguage:plaintext'], extensionKind: ['workspace'],
    contributes: { customEditors:[{viewType:'editor-check.data',displayName:'Data inspector',priority:'option',selector:[{filenamePattern:'*.js'}]}],
      views:{explorer:[{id:'editor-check.tree',name:'Shipment list'}, {id:'editor-check.orders',name:'Order history',type:'webview'}]}, commands: [{ command: 'editor-check.inspect', title: 'Inspect current editor' },
      { command: 'editor-check.choose', title: 'Choose environment' },
      { command: 'editor-check.panel', title: 'Show order panel' }] }
  }))
  await writeFile(join(extension, 'index.js'), `
    const vscode = require('vscode')
    exports.activate = context => context.subscriptions.push(
      vscode.languages.registerDocumentRangeFormattingEditProvider({language:'plaintext',scheme:'file'},{
        provideDocumentRangeFormattingEdits(document,range) {
          return [vscode.TextEdit.replace(range,document.getText(range).toUpperCase())]
        }
      }),
      vscode.commands.registerCommand('editor-check.viewItem', async item => {
        await vscode.workspace.fs.writeFile(vscode.Uri.joinPath(vscode.workspace.workspaceFolders[0].uri,'tree.txt'),Buffer.from(item))
      }),
      vscode.window.registerTreeDataProvider('editor-check.tree', {
        getChildren: parent => parent ? [] : ['Bay 42'],
        getTreeItem: value => ({label:value,command:{command:'editor-check.viewItem',title:'Select',arguments:[value]}})
      }),
      vscode.window.registerCustomEditorProvider('editor-check.data',{resolveCustomTextEditor(document,panel){
        panel.webview.options={enableScripts:true}
        panel.webview.onDidReceiveMessage(async message => {
          if(message==='read') await vscode.workspace.fs.writeFile(vscode.Uri.joinPath(vscode.workspace.workspaceFolders[0].uri,'custom.txt'),Buffer.from(document.getText()))
        })
        panel.webview.html='<button id="submit">Inspect</button><script>const api=acquireVsCodeApi();document.getElementById("submit").onclick=()=>api.postMessage("read")</script>'
      }}),
      vscode.window.registerWebviewViewProvider('editor-check.orders',{resolveWebviewView(view){
        view.webview.options={enableScripts:true}
        view.webview.onDidReceiveMessage(async message => {
          if(message==='opened') await vscode.workspace.fs.writeFile(vscode.Uri.joinPath(vscode.workspace.workspaceFolders[0].uri,'orders.txt'),Buffer.from(message))
        })
        view.webview.html='<button id="submit">Open history</button><script>const api=acquireVsCodeApi();document.getElementById("submit").onclick=()=>api.postMessage("opened")</script>'
      }}),
      vscode.commands.registerCommand('editor-check.choose', async () => {
      const selected = await vscode.window.showQuickPick(['Development', 'Staging'], {placeHolder:'Environment'})
      const name = await vscode.window.showInputBox({prompt: 'Deployment label'})
      const target = vscode.Uri.joinPath(vscode.workspace.workspaceFolders[0].uri, 'choice.txt')
      await vscode.workspace.fs.writeFile(target, Buffer.from(selected + ':' + name))
    }), vscode.commands.registerCommand('editor-check.panel', () => {
      const panel = vscode.window.createWebviewPanel('orders', 'Orders', vscode.ViewColumn.One, {enableScripts:true})
      panel.webview.onDidReceiveMessage(async message => {
        if (message === 'order-42') await vscode.workspace.fs.writeFile(vscode.Uri.joinPath(vscode.workspace.workspaceFolders[0].uri, 'panel.txt'),Buffer.from(message))
      })
      panel.webview.html = '<button id="submit">Submit order</button><script>const api=acquireVsCodeApi();document.getElementById("submit").onclick=()=>api.postMessage("order-42")</script>'
    }), vscode.commands.registerCommand('editor-check.inspect', async () => {
      const editor = vscode.window.activeTextEditor
      if (!editor) throw new Error('Expected an active editor')
      if (editor.document.getText(editor.selection) !== 'export') throw new Error('Lost the visible editor selection')
      const target = vscode.Uri.joinPath(vscode.workspace.workspaceFolders[0].uri, 'editor-check.txt')
      await vscode.workspace.fs.writeFile(target, Buffer.from(editor.document.getText()))
      await editor.edit(edit => edit.insert(new vscode.Position(0, 0), '// Extension edit\\n'))
    }))
  `)
  const archive = buildFixtureVsixFrom(extension, join(root, 'local-qa.editor-check.vsix'))
  let running = await launchApp({ env: { OPENASSIST_E2E_WORKSPACE: workspace, OPENASSIST_E2E_PICK_VSIX: archive } })
  const { page } = running
  try {
    await enterApp(page)
    await page.evaluate(() => window.desktopApi.workspace.choose())
    const trust = page.locator('.trust-bar-state')
    if (await trust.getAttribute('data-trust') !== 'trusted') await trust.click()
    await enterCode(page)
    await openFolder(page, workspace)
    await page.locator('.code-tree').getByText('index.js', { exact: true }).click()
    await page.getByRole('button', { name: 'Extensions', exact: true }).click()
    await page.locator('.code-extensions-install-vsix').click()
    const tools = page.locator('.sx-runtime-tools')
    await page.getByRole('button', { name: 'Editor Check', exact: true }).click({ timeout: 60_000 })
    await expect(tools.getByRole('button',{name:'Inspect current editor'})).toBeVisible({timeout:100_000})
    await page.locator('.code-monaco-host .view-line').first().click()
    await page.keyboard.press('Control+Home')
    for (let i=0;i<6;i++) await page.keyboard.press('Shift+ArrowRight')
    await tools.getByRole('button', { name: 'Inspect current editor' }).click()
    await expect.poll(() => readFile(join(workspace, 'editor-check.txt'), 'utf8').catch(() => ''), { timeout: 30_000 }).toBe('export const answer = 42\n')
    await expect(tools.getByRole('status')).toContainText('Completed editor-check.inspect')
    await expect(page.locator('.code-monaco-host .view-lines')).toContainText('Extension edit')
    expect(await readFile(join(workspace, 'index.js'), 'utf8')).toBe('export const answer = 42\n')
    await page.locator('.code-monaco-host .view-line').first().click()
    await page.keyboard.press('Control+z')
    await expect(page.locator('.code-monaco-host .view-lines')).not.toContainText('Extension edit')
    await page.keyboard.press('Control+y')
    await expect(page.locator('.code-monaco-host .view-lines')).toContainText('Extension edit')
    await page.locator('.code-save-button').click()
    await expect.poll(() => readFile(join(workspace, 'index.js'), 'utf8')).toBe('// Extension edit\nexport const answer = 42\n')
    await closeApp(running, false)
    running = await launchApp({ profile: running.profile })
    await enterApp(running.page)
    await enterCode(running.page)
    await openFolder(running.page, workspace)
    await running.page.getByRole('button', { name: 'Editor Check', exact: true }).click()
    await expect(running.page.getByRole('button', { name: 'Inspect current editor' })).toBeVisible({ timeout: 90_000 })
    await running.page.getByRole('button', { name: 'Choose environment' }).click()
    const prompt = () => running.app.evaluate(async ({ BrowserWindow, WebContentsView }) => {
      const view = BrowserWindow.getAllWindows()[0]?.contentView.children.find(child => child instanceof WebContentsView) as Electron.WebContentsView | undefined
      if (!view) return ''
      return view.webContents.executeJavaScript("document.querySelector('.quick-input-widget')?.innerText")
    })
    const respond = async (value: string) => running.app.evaluate(async ({ BrowserWindow, WebContentsView }, value) => {
      const view = BrowserWindow.getAllWindows()[0]!.contentView.children.find(child => child instanceof WebContentsView) as Electron.WebContentsView
      const wc = view.webContents
      if (value) await wc.insertText(value)
      for (const type of ['keyDown','keyUp'] as const) wc.sendInputEvent({type, keyCode:'Enter'})
    }, value)
    await expect.poll(prompt, {timeout:20_000}).toContain('Development')
    await respond('')
    await expect.poll(prompt, {timeout:10_000}).toContain('Deployment label')
    await respond('demo')
    await expect.poll(() => readFile(join(workspace, 'choice.txt'), 'utf8').catch(() => '')).toBe('Development:demo')
    await expect.poll(prompt).toBe('')
    await running.page.getByRole('button', {name:'Show order panel'}).click()
    const panel = (action: string) => running.app.evaluate(async ({BrowserWindow, WebContentsView}, action) => {
      const view = BrowserWindow.getAllWindows()[0]?.contentView.children.find(child => child instanceof WebContentsView) as Electron.WebContentsView | undefined
      if (!view) return 'closed'
      const wc = view.webContents
      if (action === 'state') return 'open'
      if (action === 'close') {
        const point=await wc.executeJavaScript("(() => {const b=document.querySelector('#sx-panel-bar button'); if(!b)return null; const r=b.getBoundingClientRect();const x=Math.round(r.left+r.width/2),y=Math.round(r.top+r.height/2);return document.elementFromPoint(x,y)===b?{x,y}:null})()")
        if(!point) return 'obscured'
        wc.sendInputEvent({type:'mouseDown',button:'left',clickCount:1,...point})
        wc.sendInputEvent({type:'mouseUp',button:'left',clickCount:1,...point})
        return 'clicked'
      }
      const visible = await wc.executeJavaScript("document.querySelector('iframe.sx-extension-frame')?.getBoundingClientRect().width")
      if (!(visible > 200)) return 'hidden'
      for (const frame of wc.mainFrame.framesInSubtree) {
        try {
          if (await frame.executeJavaScript("!!document.getElementById('submit')")) {
            await frame.executeJavaScript("document.getElementById('submit').click()")
            return 'sent'
          }
        } catch { /* navigating */ }
      }
      return 'loading'
    }, action)
    await expect.poll(()=>panel('submit'), {timeout:20000}).toBe('sent')
    await expect.poll(()=>readFile(join(workspace,'panel.txt'),'utf8').catch(()=>'' )).toBe('order-42')
    expect(await panel('close')).toBe('clicked')
    await expect.poll(()=>panel('state')).toBe('closed')
    await running.page.getByRole('button',{name:'Open Order history'}).click({timeout:12000})
    await expect.poll(()=>panel('submit'),{timeout:45000}).toBe('sent')
    await expect.poll(()=>readFile(join(workspace,'orders.txt'),'utf8').catch(()=>'' )).toBe('opened')
    expect(await panel('close')).toBe('clicked')
    await expect.poll(()=>panel('state')).toBe('closed')
    await running.page.getByRole('button',{name:'Open with Data inspector'}).click({timeout:12000})
    await expect.poll(()=>panel('submit'),{timeout:45000}).toBe('sent')
    await expect.poll(()=>readFile(join(workspace,'custom.txt'),'utf8').catch(()=>'' )).toBe(await readFile(join(workspace,'index.js'),'utf8'))
    expect(await panel('close')).toBe('clicked')
    await expect.poll(()=>panel('state')).toBe('closed')
    await running.page.getByRole('button',{name:'Open Shipment list'}).click({timeout:12000})
    await expect.poll(async()=>running.app.evaluate(async ({BrowserWindow, WebContentsView})=>{
      const view = BrowserWindow.getAllWindows()[0]?.contentView.children.find(child => child instanceof WebContentsView) as Electron.WebContentsView | undefined
      if (!view) return false
      const wc = view.webContents
      const point = await wc.executeJavaScript(`(() => {
        const row=[...document.querySelectorAll('.sx-extension-tree .monaco-list-row')].find(e=>e.textContent.includes('Bay 42'))
        if (!row) return null
        const r=row.getBoundingClientRect(),x=Math.round(r.left+47),y=Math.round(r.top+r.height/2)
        return row.contains(document.elementFromPoint(x,y)) ? {x,y} : null
      })()`)
      if (!point) return false
      wc.sendInputEvent({type:'mouseDown',button:'left',clickCount:1,...point})
      wc.sendInputEvent({type:'mouseUp',button:'left',clickCount:1,...point})
      return true
    }),{timeout:45000}).toBe(true)
    await expect.poll(()=>readFile(join(workspace,'tree.txt'),'utf8').catch(()=>'' )).toBe('Bay 42')
    expect(await panel('close')).toBe('clicked')
    await expect.poll(()=>panel('state')).toBe('closed')
    const stage = running.page
    await stage.getByRole('button',{name:'Explorer',exact:true}).first().click()
    await stage.locator('.code-tree').getByText('bill.txt',{exact:true}).click()
    const lines=stage.locator('.code-monaco-host .view-lines')
    await expect(lines).toContainText('bill total')
    await lines.locator('.view-line').first().click()
    await stage.keyboard.press('Control+End')
    for(let i=0;i<5;i++) await stage.keyboard.press('Shift+ArrowLeft')
    await stage.evaluate(()=>window.desktopApi.extensions.tool({action:'format',editorFile:'bill.txt'}))
    await expect(lines).toContainText('bill TOTAL')
    expect(await readFile(join(workspace,'bill.txt'),'utf8')).toBe('bill total')
    await lines.locator('.view-line').first().click()
    await stage.keyboard.press('Control+z')
    await expect(lines).toContainText('bill total')
  } finally {
    await closeApp(running)
    await rm(root, { recursive: true, force: true, maxRetries: 5 })
  }
})
