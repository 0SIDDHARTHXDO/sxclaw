import { createHash } from 'node:crypto'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, test } from 'playwright/test'
import { closeApp, enterApp, enterCode, launchApp, openFolder } from './harness'

test('Python snippet beyond the first 500 suggestions inserts a segment tree', async () => {
  test.skip(!process.env.SXCLAW_VSIX_CORPUS)
  const vsix = join(process.env.SXCLAW_VSIX_CORPUS!, 'ericsia.pythonsnippets3.vsix')
  expect(createHash('sha256').update(await readFile(vsix)).digest('hex')).toBe('2e7f358648639620ee7f8cc58b9d0dd9c10ff6c250d0460940b9af2650169ece')
  const root = await mkdtemp(join(tmpdir(),'sxclaw-theme-pack-'))
  await writeFile(join(root, 'sample.py'), '# Example')
  const running = await launchApp({env:{OPENASSIST_E2E_PICK_VSIX:vsix}})
  const {page} = running
  try {
    await enterApp(page)
    await enterCode(page)
    await openFolder(page,root)
    const trust = page.locator('.trust-bar-state')
    if (await trust.getAttribute('data-trust') !== 'trusted') await trust.click()
    await page.locator('.code-tree').getByText('sample.py',{exact:true}).click()
    const editor = page.locator('.monaco-editor').first()
    await expect(editor).toBeVisible()
    await page.locator('.code-activity-button[data-tool="extensions"]').click()
    await page.locator('.code-extensions-install-vsix').click()
    await expect.poll(async () => {
      const state = await page.evaluate(() => window.desktopApi.extensions.state())
      return state.ok && state.data.activation.snippets.some(s => s.name === 'SegmentTree')
    }).toBe(true)
    await page.locator('.code-activity-button[data-tool="explorer"]').click()
    await editor.click()
    await page.keyboard.press('Control+End')
    await page.keyboard.press('Enter')
    await page.keyboard.type('SegmentTr')
    await page.keyboard.press('Control+Space')
    await page.locator('.suggest-widget.visible').getByText('SegmentTree',{exact:true}).first().click()
    await page.keyboard.press('Enter')
    // Monaco virtualizes long completions and scrolls to the end. Check the
    // saved model rather than searching for the first line in the viewport.
    await page.keyboard.press('Escape')
    await page.keyboard.press('Control+s')
    const saved = () => readFile(join(root,'sample.py'),'utf8')
    await expect.poll(saved).toContain('class SegmentTree:')
    expect(await saved()).toContain('def query(self, a, b):')
  } finally {
    await closeApp(running)
    await rm(root,{recursive:true,force:true,maxRetries:5})
  }
})
