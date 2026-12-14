import { createHash } from 'node:crypto'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, test } from 'playwright/test'
import { closeApp, enterApp, enterCode, launchApp, openFolder } from './harness'
import { buildFixtureVsixFrom } from './vsix-fixture'
const packages = JSON.parse(await readFile(new URL('../fixtures/openvsx-workspace.json',import.meta.url),'utf8')) as Array<{id:string; version:string; sha256:string}>

// Ask the real extension host, not the installed index. The probe only runs
// on these pinned VSIX files in an empty disposable workspace.
test('published workspace extensions activate together and format a real document',async ({},info)=>{
  const source = process.env.SXCLAW_QA_WORKSPACE_VSIX
  test.skip(!source,'Set SXCLAW_QA_WORKSPACE_VSIX to the pinned Open VSX directory')
  test.setTimeout(600_000)
  const paths = []
  for (const item of packages) {
    const file = join(source!, item.id+'.vsix')
    expect(createHash('sha256').update(await readFile(file)).digest('hex')).toBe(item.sha256)
    paths.push(file)
  }
  const root=await mkdtemp(join(tmpdir(),'sx-activation-'))
  const ext=join(root,'extension'), workspace=join(root,'project')
  await mkdir(ext)
  await mkdir(workspace)
  await writeFile(join(workspace,'package.json'),'{"name":"product-list","private":true}')
  await writeFile(join(workspace,'index.html'),'<link rel="stylesheet" href="style.css"><div class="basket">Basket</div>')
  await writeFile(join(workspace,'style.css'),'.basket { display: flex }')
  await writeFile(join(workspace,'items.js'),'const basket={quantity:2};\n')
  await writeFile(join(workspace,'.editorconfig'),'root = true\n[*]\nindent_style = space\nindent_size = 3\n')
  await writeFile(join(ext,'package.json'),JSON.stringify({
    publisher:'local-qa',name:'host-probe',displayName:'Host probe',version:'1.0.0',
    engines:{vscode:'^1.100.0'},main:'./index.js',extensionKind:['workspace'],
    contributes:{commands:[{command:'local-qa.checkHost',title:'Check workspace extensions'}]}
  }))
  await writeFile(join(ext,'index.js'),`
    const vscode = require('vscode')
    const ids = ${JSON.stringify(packages.map(p=>p.id))}
    exports.activate = ctx => ctx.subscriptions.push(vscode.commands.registerCommand('local-qa.checkHost',async()=>{
      const root = vscode.workspace.workspaceFolders[0].uri
      const rows = []
      for(const id of ids){
        const ext = vscode.extensions.getExtension(id)
        try {
          if(!ext) throw Error('Extension not found in workspace')
          await ext.activate()
          rows.push({id,version:ext.packageJSON.version,active:ext.isActive})
        } catch(e){
          rows.push({id,error:String(e.message).slice(0,180)})
        }
      }
      const write = (name,data)=>vscode.workspace.fs.writeFile(vscode.Uri.joinPath(root,name),Buffer.from(JSON.stringify(data)))
      await write('activation.json',rows)
      const docs = await vscode.commands.executeCommand('vscode.executeFormatDocumentProvider',
        vscode.window.activeTextEditor.document.uri,{tabSize:3,insertSpaces:true})
      const editor=vscode.window.activeTextEditor
      const applied=await editor.edit(builder=>docs.forEach(edit=>builder.replace(edit.range,edit.newText)))
      await write('edits.json',{applied,count:docs.length,text:editor.document.getText()})
    }))
  `)
  paths.push(buildFixtureVsixFrom(ext,join(root,'host-probe.vsix')))
  const running=await launchApp({env:{OPENASSIST_E2E_WORKSPACE:workspace,OPENASSIST_E2E_PICK_VSIX:paths.join(';')}})
  const {page}=running
  try {
    await enterApp(page)
    await page.evaluate(()=>window.desktopApi.workspace.choose())
    const trust=page.locator('.trust-bar-state')
    if(await trust.getAttribute('data-trust')!=='trusted')await trust.click()
    await enterCode(page)
    await openFolder(page,workspace)
    await page.locator('.code-tree').getByText('items.js',{exact:true}).click()
    await page.getByRole('button',{name:'Extensions',exact:true}).click()
    for(const id of [...packages.map(p=>p.id),'local-qa.host-probe']){
      await page.locator('.code-extensions-install-vsix').click()
      await expect.poll(()=>page.evaluate(async()=> (await window.desktopApi.extensions.tool({action:'list'})).map(p=>p.id.toLowerCase())),{timeout:90000,message:id}).toContain(id)
    }
    await page.getByRole('button',{name:'Host probe',exact:true}).click()
    await page.getByRole('button',{name:'Check workspace extensions',exact:true}).click({timeout:90000})
    const output=(name:string)=>readFile(join(workspace,name),'utf8').catch(()=>'')
    await expect.poll(()=>output('activation.json'),{timeout:95000}).not.toBe('')
    const body=await output('activation.json')
    await info.attach('activation',{body,contentType:'application/json'})
    await writeFile(info.outputPath('activation.json'),body)
    expect(JSON.parse(body)).toEqual(packages.map(({id,version})=>({id,version,active:true})))
    await expect.poll(()=>output('edits.json'),{timeout:30000}).not.toBe('')
    const edits=JSON.parse(await output('edits.json'))
    await writeFile(info.outputPath('edits.json'),JSON.stringify(edits))
    expect(edits.applied).toBe(true)
    expect(edits.count).toBeGreaterThan(0)
    expect(edits.text.trim()).toBe('const basket = { quantity: 2 };')
    await expect(page.locator('.code-monaco-host .view-lines')).toContainText('quantity: 2')
    await page.locator('.code-save-button').click()
    await expect.poll(async()=>(await output('items.js')).trim()).toBe('const basket = { quantity: 2 };')
    await page.screenshot({path:info.outputPath('extensions.png')})
  } catch(error) {
    console.log((await page.locator('.sx-runtime-tools, .code-ext-error, .code-ext-host-error').allTextContents()).join(' ').slice(-600))
    throw error
  } finally {
    await closeApp(running)
    await rm(root,{recursive:true,force:true,maxRetries:4})
  }
})
