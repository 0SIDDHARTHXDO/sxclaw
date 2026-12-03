import { existsSync, readFileSync } from 'node:fs'
import { mkdtemp, mkdir, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { expect, test } from 'playwright/test'
import { closeApp, enterApp, enterCode, launchApp, openFolder } from './harness'

// Official Open VSX archives, downloaded unchanged; no patched manifests or runtime opt-in.
test('six published editor extensions show logos, apply themes and insert snippets; two runtime packages install in the same window', async ({}, info) => {
  test.setTimeout(420_000)
  const archiveRoot = resolve('.local/rc81-real-extensions')
  test.skip(!existsSync(join(archiveRoot,'inventory.json')), 'Run scripts/fetch-real-extension-fixtures.mjs to qualify published packages.')
  const inventory = JSON.parse(readFileSync(join(archiveRoot,'inventory.json'),'utf8')) as Array<{id:string; version:string; filename:string; main:string|null}>
  const supported = inventory.filter(entry => entry.main === null)
  expect(supported).toHaveLength(6)
  const workspace = await mkdtemp(join(tmpdir(),'sxclaw-real-extensions-'))
  await writeFile(join(workspace,'package.json'),'{"name":"extension-qualification","private":true}')
  await writeFile(join(workspace,'sample.js'),'// Published JavaScript snippets\n')
  await writeFile(join(workspace,'sample.py'),'# Published Python snippets\n')
  const mobile = join(workspace,'mobile')
  await mkdir(mobile)
  await writeFile(join(mobile,'pubspec.yaml'),'name: mobile_fixture\nenvironment:\n  sdk: ^3.5.0\ndependencies:\n  flutter:\n    sdk: flutter\n')
  const running = await launchApp({env:{OPENASSIST_E2E_PICK_VSIX:inventory.map(entry => join(archiveRoot,entry.filename)).join(';')}})
  const {page} = running
  const report: unknown[] = []
  try {
    await enterApp(page); await enterCode(page); await openFolder(page,workspace)
    const trust = page.locator('.trust-bar-state')
    if (await trust.getAttribute('data-trust') !== 'trusted') await trust.click()
    await expect(trust).toHaveAttribute('data-trust','trusted')
    await page.locator('.code-tree').getByText('sample.js',{exact:true}).click()
    await expect(page.locator('.monaco-editor')).toBeVisible()
    await page.locator('.code-activity-button[data-tool="extensions"]').click()
    for (const entry of inventory) {
      await page.locator('.code-extensions-install-vsix').click()
      const card = page.locator(`.code-ext-card[data-extension-id="${entry.id.toLowerCase()}"]`)
      if (entry.main !== null) {
        const name = entry.id.toLowerCase() === 'ms-python.python' ? 'Python' : 'Code Runner'
        await expect(page.getByRole('list', {name:'Runtime packages'}).getByText(name, {exact:true})).toBeVisible({timeout:120000})
        expect(await running.app.evaluate(({BrowserWindow}) => BrowserWindow.getAllWindows().length)).toBe(1)
        report.push({id:entry.id, version:entry.version, result:'installed in workspace runtime'})
        continue
      }
      await expect(card).toBeVisible({timeout:30000})
      const logo = card.locator('img.code-ext-installed-logo')
      await expect(logo).toBeVisible()
      await expect.poll(() => logo.evaluate((image:HTMLImageElement) => image.naturalWidth > 0 && getComputedStyle(image).objectFit === 'contain')).toBe(true)
      const theme = card.locator('.code-ext-themes button').first()
      if (await theme.count()) {
        await theme.click()
        await expect(theme).toHaveAttribute('data-in-use','true')
        const state = await page.evaluate(() => window.desktopApi.extensions.state())
        expect(state.ok).toBe(true)
        if (!state.ok) throw new Error('No extension state')
        const selected = await page.evaluate(() => localStorage.getItem('sxclaw.editor.theme'))
        const definition = state.data.activation.themes.find(item => item.id === selected)!
        const expected = definition.colors['editor.background']
        expect(expected).toBeTruthy()
        const rgb = await page.evaluate(color => { const element=document.createElement('div'); element.style.color=color; document.body.append(element); const result=getComputedStyle(element).color; element.remove(); return result },expected!)
        await expect.poll(() => page.locator('.monaco-editor').evaluate(element => getComputedStyle(element).backgroundColor)).toBe(rgb)
        report.push({id:entry.id,version:entry.version,result:'installed; package logo decoded; theme applied to real editor',background:rgb})
        await theme.click() // restore user's default palette in this isolated test profile
      } else report.push({id:entry.id,version:entry.version,result:'installed; package logo decoded; contributes snippets'})
    }
    await expect(page.locator('.code-activity-contributed')).toHaveCount(0) // these packages do not declare sidebar GUIs
    await page.locator('.code-activity-button[data-tool="explorer"]').click()
    for (const file of ['sample.js','sample.py']) {
      await page.locator('.code-tree').getByText(file,{exact:true}).click()
      const editor = page.locator('.code-monaco-host .monaco-editor').first()
      await editor.click(); await page.keyboard.press('Control+End'); await page.keyboard.press('Enter')
      await page.keyboard.type(file.endsWith('.js') ? 'clg' : 'apply')
      await page.keyboard.press('Control+Space')
      const suggestions = page.locator('.suggest-widget.visible')
      await expect(suggestions).toBeVisible({timeout:15000})
      await info.attach(`${file}-suggestions`,{body:await suggestions.innerText(),contentType:'text/plain'})
      // Select the published extension's snippet, not a built-in language completion.
      const label = file.endsWith('.js') ? 'consoleLog' : 'apply.abs=>int'
      await suggestions.getByText(label,{exact:true}).first().click()
      await page.keyboard.press('Enter')
      await expect(editor).toContainText(file.endsWith('.js') ? 'console.log' : 'abs(-7.25)')
      await page.keyboard.press('Escape')
      await page.keyboard.press('Control+s')
      report.push({file,result:'published snippet expanded in editor'})
    }
    await page.screenshot({path:info.outputPath('workbench-real-extensions.png')})
    await openFolder(page,mobile)
    await expect(page.locator('.code-activity-bar')).toHaveAttribute('data-workspace-kind','flutter',{timeout:30000})
    await expect(page.locator('.code-activity-button[data-tool="extensions"]')).toHaveCount(0)
    await expect(page.locator('.code-activity-contributed')).toHaveCount(0)
    await page.locator('.code-tools > summary').click()
    await expect(page.locator('.code-tools-row').filter({hasText:'Extensions'})).toHaveCount(0)
    await page.keyboard.press('Escape')
    await page.screenshot({path:info.outputPath('mobile-family-tools.png')})
  } finally {
    await info.attach('qualification',{body:JSON.stringify(report,null,2),contentType:'application/json'})
    await closeApp(running)
  }
})
