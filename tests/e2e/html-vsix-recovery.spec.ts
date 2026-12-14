import { test, expect } from 'playwright/test'
import { createHash } from 'node:crypto'
import { mkdtemp, rm, readFile, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { launchApp, enterApp, enterCode, openFolder, closeApp } from './harness'

test('HTML developer can recover from a comments-only publisher archive, insert and save a working snippet',async ({},info)=>{
  const corpus=process.env.SXCLAW_VSIX_CORPUS
  test.skip(!corpus)
  const files=[join(corpus!,'abusaidm.html-snippets.vsix'),join(corpus!,'eventyret.bootstrap-4-cdn-snippet.vsix')]
  const hashes=['3b435e98112a9302f1b3c1611948b1e5bb594252337a96a24641b36b92a0fbf8','b3beb079c851ebd8d73806f56264ee84689ff554cdbf971b2a5cf25b3325afd8']
  for(const [i,path] of files.entries()) expect(createHash('sha256').update(await readFile(path)).digest('hex')).toBe(hashes[i])
  const workspace=await mkdtemp(join(tmpdir(),'sx-qa-html-'))
  const file=join(workspace,'index.html')
  await writeFile(file,'')
  const running=await launchApp({env:{OPENASSIST_E2E_PICK_VSIX:files.join(';')}})
  const {page}=running
  try {
    await enterApp(page)
    await enterCode(page)
    await openFolder(page,workspace)
    await page.locator('.code-tree').getByText('index.html',{exact:true}).click()
    await page.getByRole('button',{name:'Extensions',exact:true}).click()
    const install=page.locator('.code-extensions-install-vsix')
    await install.click()
    await expect(page.locator('.code-ext-error')).toContainText(/only contains comments/i)
    await expect(page.locator('.code-ext-card')).toHaveCount(0)
    await install.click()
    await expect(page.locator('.code-ext-card[data-extension-id="eventyret.bootstrap-4-cdn-snippet"]')).toBeVisible()
    await expect(page.locator('.code-ext-error')).toHaveCount(0)
    await page.locator('.code-activity-button[data-tool="explorer"]').click()
    const editor=page.locator('.code-monaco-host .monaco-editor').first()
    await editor.click()
    await page.keyboard.type('!bcdn')
    await page.keyboard.press('Control+Space')
    const suggestions=page.locator('.suggest-widget.visible')
    await expect(suggestions).toBeVisible()
    // Monaco virtualizes fuzzy matches. Find this exact contribution, even when it is below the fold.
    const entry=suggestions.getByText('Bootstrap 4 Starter Template CDN',{exact:true}).first()
    for(let n=0;n<20 && !await entry.isVisible();n++){
      await page.keyboard.press('PageDown')
      await page.evaluate(()=>new Promise<void>(resolve=>requestAnimationFrame(()=>resolve())))
    }
    await expect(entry).toBeVisible()
    await entry.click()
    if(await suggestions.isVisible())await page.keyboard.press('Enter')
    await page.keyboard.press('Escape')
    await page.keyboard.press('Control+s')
    await expect.poll(()=>readFile(file,'utf8')).toContain('twitter-bootstrap/4.6.0/css/bootstrap.min.css')
    expect((await readFile(file,'utf8')).trimStart()).toMatch(/^<!DOCTYPE html>/i)
    await page.screenshot({path:info.outputPath('html-recovered.png')})
  }finally {
    await closeApp(running)
    await rm(workspace,{recursive:true,force:true,maxRetries:4})
  }
})
