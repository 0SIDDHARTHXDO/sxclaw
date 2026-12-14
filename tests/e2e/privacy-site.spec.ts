import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { resolve } from 'node:path'
import { expect, test } from 'playwright/test'

test('website links to a readable static privacy policy without external assets', async ({ playwright }) => {
  const root = process.env.SXCLAW_SITE_PATH ?? resolve('website')
  const server = spawn(process.execPath, ['server.mjs'], { cwd: root, env: { ...process.env, PORT: '0' }, windowsHide: true })
  try {
    const [data] = await once(server.stdout, 'data')
    const url = String(data).match(/http:\/\/127\.0\.0\.1:\d+/)?.[0]
    if (!url) throw new Error('No local preview URL')
    const browser = await playwright.chromium.launch({ channel: 'chrome', headless: true })
    try {
      const page = await browser.newPage({ javaScriptEnabled: false })
      const unexpected: string[] = []
      await page.route('**/*', route => {
        if (new URL(route.request().url()).origin === url) return route.continue()
        unexpected.push(route.request().url())
        return route.abort()
      })
      await page.goto(url)
      await page.getByRole('link', { name: 'Privacy policy' }).click()
      await expect(page.getByRole('heading', { name: 'Privacy policy' })).toBeVisible()
      await expect(page.locator('main section')).toHaveCount(7)
      await expect(page.locator('a[href^="mailto:"]')).toBeVisible()
      for (const width of [320, 390, 1280]) {
        await page.setViewportSize({ width, height: 800 })
        expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width)
        expect(await page.evaluate(() => document.styleSheets.length)).toBeGreaterThan(0)
      }
      expect(unexpected).toEqual([])
    } finally { await browser.close() }
  } finally { server.kill() }
})
