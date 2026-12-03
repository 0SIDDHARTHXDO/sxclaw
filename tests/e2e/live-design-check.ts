import { readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { chromium, expect, type Page, type TestInfo } from 'playwright/test'
import { codeAIContextRequestSchema } from '../../packages/shared-contracts/src/code-ai'

/** A CSS-only design brief checked by rendering its accepted result at two sizes. */
export async function checkLiveDesign(page: Page, workspace: string, modelRef: string, info: TestInfo): Promise<void> {
  const html = '<main><h1>Support request</h1><form><label>Product<input></label><label>Team<input></label><button>Send request</button></form></main>'
  const original = ':root{--surface:#27272a;--ink:#eeece7;--accent:#bad2a4} body{margin:0} form{display:block}'
  await writeFile(join(workspace, 'support.html'), html)
  await writeFile(join(workspace, 'support.css'), original)
  const context = codeAIContextRequestSchema.parse({
    modelRef, activeFile: 'support.css', mentions: ['support.html'],
    message: 'Style this support request form by editing support.css only. Reuse the existing surface, ink and accent tokens. Use the surface for the page background and the accent for the submit button background. At 900px the two labels should be side by side, with the button on its own row. At 360px stack the labels vertically with no horizontal overflow. Include a visible keyboard focus indicator. No external assets. Return a reviewable CSS file proposal.'
  })
  const disclosure = await page.evaluate(input => window.desktopApi.codeai.context(input), context)
  if (!disclosure.ok) throw new Error(disclosure.error.message)
  await page.evaluate(() => {
    document.body.removeAttribute('data-test-observed-editor-stream')
    const observer = new MutationObserver(() => {
      const code = document.querySelector('.code-editor-column .monaco-editor [data-testid="streaming-inline-code"]')
      const chat = document.querySelector('.code-ai-sidebar')
      if (!code?.textContent?.trim() || !code.getClientRects().length || !chat?.getClientRects().length || document.querySelector('.code-changes-overlay')) return
      document.body.setAttribute('data-test-observed-editor-stream','true')
      observer.disconnect()
    })
    observer.observe(document.body, { childList: true, subtree: true })
  })
  const result = await page.evaluate(input => window.desktopApi.codeai.runAction(input), {
    action: 'fix', modelRef, context, contextFingerprint: disclosure.data.fingerprint,
    reasoning: { mode: 'disabled' as const }
  })
  if (!result.ok) throw new Error(result.error.message)
  if (result.data.kind !== 'proposal') throw new Error('Expected a CSS proposal')
  await expect(page.locator('body')).toHaveAttribute('data-test-observed-editor-stream','true')
  await expect(page.locator('.code-tab[data-active="true"]')).toContainText('support.css')
  await page.keyboard.press('Control+Shift+C')
  const changes = page.locator('.code-changes-overlay')
  await expect(changes.locator('.code-changes-file-row')).toHaveCount(1)
  await expect(changes.locator('.code-changes-file-row')).toContainText('support.css')
  await changes.locator('.code-changes-accept-all').click()
  await expect(changes.getByTestId('patch-undo')).toBeEnabled()
  const css = await readFile(join(workspace, 'support.css'), 'utf8')
  expect(css).not.toBe(original)
  const browser = await chromium.launch(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {})
  try {
    const preview = await browser.newPage({ javaScriptEnabled: false })
    await preview.route('**/*', route => {
      if (route.request().url() === 'https://preview.invalid/support.css') return route.fulfill({ contentType: 'text/css', body: css })
      return route.abort()
    })
    await preview.setContent('<!doctype html><link rel="stylesheet" href="https://preview.invalid/support.css">' + html, { timeout: 15000 })
    for (const width of [900, 360]) {
      await preview.setViewportSize({ width, height: 640 })
      const labels = preview.locator('label')
      const [left, right, submit] = await Promise.all([labels.nth(0).boundingBox(), labels.nth(1).boundingBox(), preview.locator('button').boundingBox()])
      if (!left || !right || !submit) throw new Error('Form controls missing from preview')
      if (width === 900) {
        expect(right.x).toBeGreaterThanOrEqual(left.x + left.width - 1)
        expect(Math.abs(left.y - right.y)).toBeLessThan(2)
      } else {
        expect(right.y).toBeGreaterThanOrEqual(left.y + left.height - 1)
      }
      expect(submit.y).toBeGreaterThanOrEqual(right.y + right.height - 1)
      expect(await preview.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width)
      await expect(preview.locator('button')).toHaveCSS('background-color', 'rgb(186, 210, 164)')
      await preview.screenshot({ path: info.outputPath(`generated-form-${width}.png`) })
    }
    const firstInput = preview.locator('input').first()
    await preview.keyboard.press('Tab')
    await expect(firstInput).toBeFocused()
    expect(await firstInput.evaluate(input => {
      const style = getComputedStyle(input)
      return (style.outlineStyle !== 'none' && parseFloat(style.outlineWidth) > 0) || style.boxShadow !== 'none'
    })).toBe(true)
  } finally {
    await browser.close()
  }
}
