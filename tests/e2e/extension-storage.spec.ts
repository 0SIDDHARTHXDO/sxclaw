import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, test } from 'playwright/test'
import { launchApp, closeApp, enterApp, enterCode, openFolder } from './harness'
import { buildFixtureVsixFrom } from './vsix-fixture'

test('publisher secret survives a full restart in one desktop profile and sign-out removes it', async ({},info)=>{
  test.setTimeout(360000)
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
          try {
            const existing=await ctx.secrets.get('session')
            if(existing==='sxclaw-fixture-only'){
              await ctx.secrets.delete('session')
              if(await ctx.secrets.get('session')!==undefined)throw Error()
              view.webview.html='<p>Session restored and deleted</p>'
            }else{
              await ctx.secrets.store('session','sxclaw-fixture-only')
              view.webview.html='<p>Session created</p>'
            }
          }catch{view.webview.html='<p>Storage failed</p>'}
        }
      }))
    `)
    const archive=buildFixtureVsixFrom(ext,join(root,'session.vsix'))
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
        await icon.click()
        await expect(page.locator('.sx-panel-host')).toBeVisible()
        const host=()=>app.context().pages().find(p=>p.url().startsWith('http://127.0.0.1:'))
        await expect.poll(()=>!!host(),{timeout:65000}).toBe(true)
        const body=host()!.frameLocator('iframe.sx-extension-frame').frameLocator('#active-frame').locator('body')
        await expect(body).toHaveText(pass===0?'Session created':'Session restored and deleted',{timeout:55000})
        const vault=join(profile,'extension-accounts')
        const files=(await readdir(vault)).filter(n=>n.endsWith('.bin'))
        expect(files).toHaveLength(1)
        const bytes=await readFile(join(vault,files[0]!))
        expect(bytes.includes('sxclaw-fixture-only')).toBe(false)
        await info.attach('profile-pass-'+pass,{body:await body.innerText(),contentType:'text/plain'})
        await page.getByRole('button',{name:'Close extension session'}).click()
        await expect(page.locator('.sx-panel-host')).toHaveCount(0)
      } finally {await closeApp(running,false)}
    }
  } finally {await rm(root,{recursive:true,force:true,maxRetries:4})}
})
