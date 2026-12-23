import { dropdownValues, pickDropdown } from './custom-select'
import { createHash } from 'node:crypto'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, test } from 'playwright/test'
import { closeApp, enterApp, enterCode, launchApp, openFolder } from './harness'

test('Rainglow applies the last of 325 palettes and restores the workspace theme', async () => {
  test.skip(!process.env.SXCLAW_VSIX_CORPUS)
  const vsix = join(process.env.SXCLAW_VSIX_CORPUS!, 'daylerees.rainglow.vsix')
  expect(createHash('sha256').update(await readFile(vsix)).digest('hex')).toBe('333729207f0edfe9b20c76643677db6bf9c4ad862ebbabab191880e5c3dc9133')
  const root = await mkdtemp(join(tmpdir(),'sxclaw-theme-pack-'))
  await writeFile(join(root, 'sample.js'), 'const price = 42')
  const running = await launchApp({env:{OPENASSIST_E2E_PICK_VSIX:vsix}})
  const {page} = running
  try {
    await enterApp(page)
    await enterCode(page)
    await openFolder(page,root)
    const trust = page.locator('.trust-bar-state')
    if (await trust.getAttribute('data-trust') !== 'trusted') await trust.click()
    await page.locator('.code-tree').getByText('sample.js',{exact:true}).click()
    const editor = page.locator('.monaco-editor').first()
    await expect(editor).toBeVisible()
    const color = () => editor.evaluate(el => getComputedStyle(el).backgroundColor)
    const original = await color()
    await page.locator('.code-activity-button[data-tool="extensions"]').click()
    await page.locator('.code-extensions-install-vsix').click()
    const themes = page.locator('.code-ext-themes .ap-select-trigger')
    await expect(themes).toBeVisible({timeout:60000})
    expect(await dropdownValues(themes)).toHaveLength(326)
    await pickDropdown(themes, {index:325})
    await expect(themes).toHaveAttribute('data-value', /Zacks Light/)
    await expect.poll(color).toBe('rgb(255, 255, 255)')
    await pickDropdown(themes, {index:0})
    await expect.poll(color).toBe(original)
  } finally {
    await closeApp(running)
    await rm(root,{recursive:true,force:true,maxRetries:5})
  }
})
