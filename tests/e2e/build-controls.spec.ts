import { execFileSync } from 'node:child_process'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { expect, test } from 'playwright/test'
import { launchApp, closeApp, enterApp, enterCode, openFolder } from './harness'

test('Android build actions, project picker and Git branch stay aligned', async ({}, info) => {
  test.setTimeout(150000)
  const root = await mkdtemp(join(tmpdir(),'sx-layout-'))
  const project = join(root,'android55')
  await mkdir(join(project,'app','src','main'),{recursive:true})
  await writeFile(join(project,'settings.gradle'),"include ':app'")
  await writeFile(join(project,'app','build.gradle'),"plugins { id 'com.android.application' }")
  await writeFile(join(project,'app','src','main','AndroidManifest.xml'),'<manifest package="org.example.invoice"><application /></manifest>')
  const branch='feature/long-branch-name-for-width-checks-in-sxclaw-android-projects'
  execFileSync('git',['init','-b',branch],{cwd:project,windowsHide:true})
  const running=await launchApp({env:{OPENASSIST_E2E_WORKSPACE:project}})
  const {page,app}=running
  try {
    await enterApp(page)
    await enterCode(page)
    await openFolder(page,project)
    const trust=page.locator('.trust-bar-state')
    if(await trust.getAttribute('data-trust')!=='trusted')await trust.click()
    await page.locator('.code-bottom-tab',{hasText:'Build'}).click()
    const status=page.locator('.code-status-branch')
    const cancel=page.getByRole('button',{name:'Cancel build',exact:true})
    await expect(cancel).toBeDisabled()
    await expect(status).toHaveText(branch,{timeout:30000})
    await expect(status).toHaveAttribute('title',new RegExp(branch))
    for(const width of [1600, 1200, 1024]){
      await app.evaluate(({BrowserWindow},width)=>{
        const w=BrowserWindow.getAllWindows()[0]!
        w.unmaximize()
        w.setContentSize(width,820)
      },width)
      const dock = page.locator('.code-ai-dock')
      if (await dock.isVisible() !== (width === 1600)) {
        await page.getByRole('button', { name: 'Toggle AI dock', exact: true }).click()
      }
      if (width === 1600) await expect(dock).toBeVisible()
      await page.waitForTimeout(600)
      for(const control of [status,cancel,page.locator('.code-project-switcher-summary')]){
        const bounds=await control.evaluate(button=>{
          const icon=button.querySelector('svg')!.getBoundingClientRect()
          const text=button.querySelector('span')!.getBoundingClientRect()
          return {dy:Math.abs(icon.top+icon.height/2-text.top-text.height/2),gap:Math.max(text.left-icon.right,icon.left-text.right),overflow:button.scrollWidth-button.clientWidth}
        })
        expect(bounds.dy).toBeLessThanOrEqual(2)
        expect(bounds.gap).toBeGreaterThanOrEqual(4)
        expect(bounds.overflow).toBeLessThanOrEqual(1)
      }
      await expect.poll(()=>page.locator('.code-build').evaluate(e=>e.scrollWidth-e.clientWidth)).toBeLessThanOrEqual(1)
      const header=await page.locator('.code-topbar').evaluate(node=>{
        const project=node.querySelector('.code-workspace-name')!.getBoundingClientRect()
        const context=node.querySelector('.code-topbar-profile')!.getBoundingClientRect()
        return {name:project.width,gap:node.querySelector('.code-topbar-actions')!.getBoundingClientRect().left-context.right}
      })
      expect(header.name).toBeGreaterThan(45)
      expect(header.gap).toBeGreaterThanOrEqual(2)
      if (width === 1600) {
        const gap = await dock.locator('.code-ai-model-row').evaluate(row => {
          const [model, mode] = [...row.querySelectorAll('.ap-select-trigger')]
          return mode!.getBoundingClientRect().left - model!.getBoundingClientRect().right
        })
        expect(gap).toBeGreaterThanOrEqual(4)
      }
      const dismiss = page.locator('.code-notif-dismiss').first()
      if (await dismiss.isVisible()) {
        await dismiss.click({timeout:1000}).catch(() => undefined)
        await expect(page.locator('.code-notif').first()).toBeHidden({timeout:10000})
      }
      await page.screenshot({path:info.outputPath('layout-'+width+'.png')})
    }
    await status.click()
    await expect(page.locator('.code-build')).toBeVisible()
  } finally {
    await closeApp(running)
    await rm(root,{recursive:true,force:true,maxRetries:4})
  }
})
