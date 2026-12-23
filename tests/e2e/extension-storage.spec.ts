import { spawn } from 'node:child_process'
import { cp, mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { expect, test } from 'playwright/test'
import { launchApp, closeApp, enterApp, enterCode, openFolder } from './harness'
import { buildFixtureVsixFrom } from './vsix-fixture'

test('publisher secret survives a full restart in one desktop profile and sign-out removes it', async ({},info)=>{
  const slowHost = process.env.SXCLAW_QA_SLOW_HOST === '1'
  test.setTimeout(slowHost ? 900000 : 360000)
  const root=await mkdtemp(join(tmpdir(),'sx-storage-'))
  const profile=join(root,'profile'), project=join(root,'orders'), ext=join(root,'publisher')
  try {
    for (const folder of [profile,project,ext]) await mkdir(folder)
    await writeFile(join(project,'orders.js'),'export const total = 42')
    await writeFile(join(ext,'package.json'),JSON.stringify({
      name:'session',publisher:'sxqa',version:'1.0.0',displayName:'Session',main:'./index.js',engines:{vscode:'^1.100.0'},
      activationEvents:['onView:qa.session'],contributes:{
        viewsContainers:{activitybar:[{id:'sessions',title:'Session',icon:'icon.svg'}]},
        views:{sessions:[{id:'qa.session',type:'webview',name:'Session'}]}
      }
    }))
    await writeFile(join(ext,'icon.svg'),'<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20"><circle cx="10" cy="10" r="6"/></svg>')
    await writeFile(join(ext,'index.js'),`
      const vscode=require('vscode')
      exports.activate=ctx=>ctx.subscriptions.push(vscode.window.registerWebviewViewProvider('qa.session',{
        async resolveWebviewView(view){
          // Verify through the public webview API. Sandboxed frames may
          // reject executeJavaScript even when the user can see the view.
          view.webview.options={enableScripts:true}
          const marker=vscode.Uri.joinPath(vscode.workspace.workspaceFolders[0].uri,'session-status.txt')
          view.webview.onDidReceiveMessage(text=>vscode.workspace.fs.writeFile(marker,Buffer.from(text)))
          const show=text=>{ view.webview.html='<p>'+text+'</p><script>acquireVsCodeApi().postMessage(document.querySelector("p").textContent)</script>' }
          try {
            const existing=await ctx.secrets.get('session')
            if(existing==='sxclaw-fixture-only'){
              await ctx.secrets.delete('session')
              if(await ctx.secrets.get('session')!==undefined)throw Error()
              show('Session restored and deleted')
            }else{
              await ctx.secrets.store('session','sxclaw-fixture-only')
              show('Session created')
            }
          }catch{show('Storage failed')}
        }
      }))
    `)
    const archive=buildFixtureVsixFrom(ext,join(root,'session.vsix'))
    const code = process.env.SXCLAW_COMPARE_VSCODE
    if (code) {
      // Run the same publisher source in an isolated VS Code profile.
      const extensions = join(root,'extensions')
      await cp(ext,join(extensions,'sxqa.session-1.0.0'),{recursive:true})
      const marker = join(project,'session-status.txt')
      for (const expected of ['Session created','Session restored and deleted']) {
        const report = join(root,expected+'.json')
        const child = spawn(code,[
          '--new-window', '--disable-workspace-trust', '--skip-welcome','--skip-release-notes',
          '--user-data-dir='+join(root,'official'), '--extensions-dir='+extensions,
          '--extensionDevelopmentPath='+resolve('scripts/astra-bench/vscode'),project
        ], {windowsHide:true,stdio:'ignore',timeout:85000,env:{
          ...process.env,ASTRA_MEASURE_ROOT:project,ASTRA_MEASURE_JSON:report,ASTRA_SESSION_EXPECTED:expected
        }})
        const status = await new Promise((resolve,reject)=>{
          child.once('error',reject)
          child.once('close',resolve)
        })
        expect(status).toBe(0)
        const result = JSON.parse(await readFile(report,'utf8'))
        expect(result,result.error).toMatchObject({session:expected})
        expect(await readFile(marker,'utf8')).toBe(expected)
        await rm(marker)
        console.log('VS Code',result.version,expected)
      }
    }
    for(const pass of [0,1]){
      const running=await launchApp({profile,env:{OPENASSIST_E2E_PICK_VSIX:archive,OPENASSIST_E2E_WORKSPACE:project}})
      const {app,page}=running
      try {
        await enterApp(page)
        await enterCode(page)
        if(!await page.locator('.code-tree').isVisible())await openFolder(page,project)
        const trust=page.locator('.trust-bar-state')
        if(await trust.getAttribute('data-trust')!=='trusted')await trust.click()
        if(pass===0){
          await page.getByRole('button',{name:'Extensions',exact:true}).click()
          await page.locator('.code-extensions-install-vsix').click()
        }
        const icon=page.locator('[data-tool="runtime:sxqa.session" i]')
        await expect(icon).toBeVisible({timeout:50000})
        if(pass===0){
          const card=page.locator('.code-ext-card[data-extension-id="sxqa.session" i]')
          await expect(card).toHaveCount(1)
          await expect(card).toContainText('1.0.0')
          await expect(page.getByText('No extensions installed',{exact:true})).not.toBeVisible()
          await card.getByRole('button',{name:'Open',exact:true}).click()
        }else await icon.click()
        await expect(page.locator('.sx-panel-host')).toBeVisible()
        const expected = pass===0 ? 'Session created' : 'Session restored and deleted'
        const readSession = () => readFile(join(project,'session-status.txt'),'utf8').catch(()=>'')
        await expect.poll(async()=>{
          const errors = await page.locator('.sx-panel-error').allTextContents()
          if (errors.length) throw new Error(errors.join(' '))
          return readSession()
        }, {timeout:slowHost ? 150000 : 45000}).toBe(expected)
        const vault=join(profile,'extension-accounts')
        const files=(await readdir(vault)).filter(n=>n.endsWith('.bin'))
        expect(files).toHaveLength(1)
        const bytes=await readFile(join(vault,files[0]!))
        expect(bytes.includes('sxclaw-fixture-only')).toBe(false)
        await info.attach('profile-pass-'+pass,{body:await readSession(),contentType:'text/plain'})
        await page.getByRole('button',{name:'Close extension session'}).click()
        await expect(page.locator('.sx-panel-host')).toHaveCount(0)
      } catch (error) {
        await page.screenshot({path:info.outputPath('storage.png')})
        throw error
      } finally {await closeApp(running,false)}
    }
  } finally {await rm(root,{recursive:true,force:true,maxRetries:4})}
})
