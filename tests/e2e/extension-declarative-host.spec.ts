import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { expect, test } from 'playwright/test'
import { launchApp, closeApp, enterApp, enterCode, openFolder } from './harness'
import { buildFixtureVsixFrom } from './vsix-fixture'

test('a settings-only VSIX supplies a typed default to another extension in the workspace', async ({}, info) => {
  test.setTimeout(240000)
  const root = await mkdtemp(join(tmpdir(),'sx-host-settings-'))
  const workspace = join(root,'project')
  const paths = []
  for (const name of ['defaults','reader']) {
    const dir = join(root,name)
    await mkdir(dir)
    const common = { publisher:'sxlab', name, version:'1.0.0', engines:{ vscode:'^1.100.0' } }
    const extension = name === 'defaults' ? {
      displayName:'Invoice defaults', contributes:{
        configuration:{ title:'Invoice', properties:{
          'sxlab.invoiceLimit':{ type:'integer', default:1357, description:'Rows per export' }
        } }
      }
    } : {
      displayName:'Settings reader', main:'./index.js', extensionKind:['workspace'],
      contributes:{ commands:[{ command:'sxlab.readDefaults', title:'Read invoice defaults' }] }
    }
    await writeFile(join(dir,'package.json'),JSON.stringify({ ...common, ...extension }))
    if (name === 'reader') await writeFile(join(dir,'index.js'),`
      const vscode = require('vscode')
      exports.activate = ctx => ctx.subscriptions.push(vscode.commands.registerCommand('sxlab.readDefaults',async()=>{
        const target = vscode.Uri.joinPath(vscode.workspace.workspaceFolders[0].uri,'default.json')
        const value = vscode.workspace.getConfiguration('sxlab').inspect('invoiceLimit')?.defaultValue
        await vscode.workspace.fs.writeFile(target,Buffer.from(JSON.stringify({value})))
      }))
    `)
    paths.push(buildFixtureVsixFrom(dir,join(root,name+'.vsix')))
  }
  await mkdir(workspace)
  await writeFile(join(workspace,'package.json'),'{"name":"invoice","private":true}')
  await writeFile(join(workspace,'main.js'),'const invoice = 42\n')
  const app = await launchApp({env:{ OPENASSIST_E2E_WORKSPACE:workspace, OPENASSIST_E2E_PICK_VSIX:paths.join(';') }})
  const { page } = app
  try {
    await enterApp(page)
    await page.evaluate(()=>window.desktopApi.workspace.choose())
    const trust = page.locator('.trust-bar-state')
    if (await trust.getAttribute('data-trust') !== 'trusted') await trust.click()
    await enterCode(page)
    await openFolder(page,workspace)
    await page.locator('.code-tree').getByText('main.js',{exact:true}).click()
    await page.getByRole('button',{name:'Extensions',exact:true}).click()
    for (const id of ['sxlab.defaults','sxlab.reader']) {
      await page.locator('.code-extensions-install-vsix').click()
      await expect.poll(()=>page.evaluate(async()=>(await window.desktopApi.extensions.tool({action:'list'}))
        .map(p=>p.id.toLowerCase())),{timeout:90000,message:id}).toContain(id)
    }
    await page.getByRole('button',{name:'Settings reader',exact:true}).click()
    await page.getByRole('button',{name:'Read invoice defaults',exact:true}).click({timeout:60000})
    const output = join(workspace,'default.json')
    await expect.poll(()=>readFile(output,'utf8').catch(()=>''),{timeout:60000}).toBe('{"value":1357}')
    await writeFile(info.outputPath('default.json'),await readFile(output))
  } finally {
    await closeApp(app)
    await rm(root,{recursive:true,force:true,maxRetries:8,retryDelay:200})
  }
})
