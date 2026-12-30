import { createHash } from 'node:crypto'
import { createReadStream } from 'node:fs'
import { mkdtemp, readdir, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, test } from 'playwright/test'
import { closeApp, enterApp, launchApp } from './harness'

// Opt in with a packaged previous version and a digest from the local build.
// No intercepted requests, installer launch or writes to the regular update cache.
test('previous desktop release downloads the expected installer over the public feed', async () => {
  const version = process.env.SXCLAW_QA_LIVE_FEED_VERSION
  const digest = process.env.SXCLAW_QA_LIVE_FEED_SHA256
  test.skip(!version || !digest || !process.env.SXCLAW_PACKAGED_EXECUTABLE, 'Requires a published Windows build')
  test.setTimeout(600_000)
  expect(version).toMatch(/^\d+\.\d+\.\d+$/)
  expect(digest).toMatch(/^[a-f0-9]{64}$/i)
  const cache = await mkdtemp(join(tmpdir(), 'sxclaw-public-feed-'))
  try {
    const running = await launchApp({env: {LOCALAPPDATA:cache}})
    const {app, page} = running
    try {
      const from = await app.evaluate(({app}) => app.getVersion())
      expect(from).not.toBe(version)
      await enterApp(page)
      const status = async (action: 'check' | 'download' | 'status') => {
        const result = await page.evaluate(a => window.desktopApi.app.checkUpdates(a), action)
        if (!result.ok) throw Error(result.error.message)
        return result.data
      }
      const update = await status('check')
      expect(update).toMatchObject({version, phase:'available'})
      expect(update.releaseNotes).toContain('SXCLAW ' + version)
      await page.evaluate(() => window.dispatchEvent(new Event('sxclaw:update-checked')))
      const panel = page.getByRole('dialog', {name:'Windows update'})
      if (!await panel.isVisible()) {
        const badge = page.locator('.release-update-button')
        await expect(badge).toBeVisible()
        if (!await panel.isVisible()) await badge.click()
      }
      await expect(panel).toContainText(version!)
      await panel.getByRole('button', {name:'Download update'}).click()
      await expect.poll(async () => (await status('status')).phase, {
        timeout: 510_000, intervals: [500, 1000, 2000]
      }).toMatch(/^(ready|failed)$/)
      const result = await status('status')
      expect(result, result.message).toMatchObject({version, phase:'ready', transferred:update.total})
      const files = (await readdir(cache, {recursive:true})).filter(name => /\.exe$/i.test(name))
      expect(files).toHaveLength(1)
      const hash = createHash('sha256')
      for await (const chunk of createReadStream(join(cache, files[0]!))) hash.update(chunk)
      expect(hash.digest('hex')).toBe(digest!.toLowerCase())
      console.log('Verified public upgrade', from, '→', version, result.transferred, 'bytes')
    } finally {
      await closeApp(running)
    }
  } finally {
    await rm(cache, {recursive:true, force:true, maxRetries:5, retryDelay:300})
  }
})
