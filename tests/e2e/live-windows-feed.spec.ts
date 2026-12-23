import { test, expect } from 'playwright/test'
import { createHash } from 'node:crypto'
import { createReadStream } from 'node:fs'
import { mkdtemp, rm, readdir, stat } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { parse } from 'yaml'
import { launchApp, enterApp, closeApp } from './harness'

// Read-only production smoke test. Never call install or execute bytes from the feed.
test('packaged Windows updater checks the real public feed and verifies the offered download', async ({}, info) => {
  const expected = process.env.SXCLAW_QA_LIVE_RELEASE
  test.skip(!expected || !process.env.SXCLAW_PACKAGED_EXECUTABLE || process.platform !== 'win32')
  test.setTimeout(2100000)
  expect(expected).toMatch(/^\d+\.\d+\.\d+$/)
  const feed = await fetch('https://sxclawai.com/updates/windows/latest.yml', {signal: AbortSignal.timeout(30000)})
  expect(feed.ok).toBe(true)
  expect(['https://www.sxclawai.com','https://sxclawai.com']).toContain(new URL(feed.url).origin)
  const meta = parse(await feed.text(), {maxAliasCount:0})
  expect(meta.version).toBe(expected)
  // Older published testing builds explicitly identify unsigned installers.
  // Require the exact reviewed filename for each channel.
  const suffix = process.env.SXCLAW_QA_UNSIGNED_FEED === '1' ? '-unsigned' : ''
  expect(meta.path).toBe('SXCLAW-Setup-' + expected + '-x64' + suffix + '.exe')
  expect(meta.files).toHaveLength(1)
  const asset = meta.files[0]
  expect(asset.url).toBe(meta.path)
  expect(asset.sha512).toBe(meta.sha512)
  expect(meta.releaseNotes.trim().length).toBeGreaterThan(0)
  expect(asset.size).toBeGreaterThan(0)
  expect(asset.size).toBeLessThanOrEqual(2147483648)
  const root = await mkdtemp(join(tmpdir(), 'sxclaw-public-feed-'))
  try {
    const running = await launchApp({env:{LOCALAPPDATA:root}})
    try {
      const {page,app} = running
      const client = await app.evaluate(({app})=>app.getVersion())
      expect(client).toMatch(/^\d+\.\d+\.\d+$/)
      const newer = client.localeCompare(meta.version,'en',{numeric:true}) < 0
      await enterApp(page)
      const result = await page.evaluate(async ()=>{
        const check=await window.desktopApi.app.checkUpdates()
        window.dispatchEvent(new Event('sxclaw:update-checked'))
        return check
      })
      if (!result.ok) throw Error(result.error.message)
      expect(result.data.phase).toBe(newer ? 'available' : 'current')
      expect(result.data.version).toBe(newer ? expected : client)
      const receipt = {client, feed:feed.url, version:meta.version, phase:result.data.phase, size:asset.size, sha512:asset.sha512, downloaded:false}
      if (newer) {
        expect(result.data.releaseNotes?.trim()).toBe(meta.releaseNotes.trim())
        const badge=page.locator('.release-update-button')
        await expect(badge).toBeVisible()
        const action=page.getByRole('button',{name:'Download update'})
        if (!await action.isVisible()) await badge.click()
        await expect(action).toBeVisible()
        await page.screenshot({path:info.outputPath('live-update.png')})
        await action.click()
        const started=Date.now()
        let lastChange=started
        let received=0
        for (;;) {
          const status=await page.evaluate(()=>window.desktopApi.app.checkUpdates('status'))
          if(!status.ok) throw new Error(status.error.message)
          if(status.data.phase==='ready') break
          if(status.data.phase!=='downloading' && Date.now()-started>5000) throw new Error(status.data.message)
          if((status.data.transferred ?? 0)>received){
            received=status.data.transferred!
            lastChange=Date.now()
          }
          if(Date.now()-lastChange>120000 || Date.now()-started>1800000) throw new Error('Live download timeout, bytes received '+received)
          await new Promise(resolve=>setTimeout(resolve,1500))
        }
        const files=(await readdir(root,{recursive:true})).filter(f=>f.endsWith('.exe'))
        expect(files).toHaveLength(1)
        const path=join(root,files[0]!)
        expect((await stat(path)).size).toBe(asset.size)
        const hash=createHash('sha512')
        for await (const bytes of createReadStream(path)) hash.update(bytes)
        expect(hash.digest('base64')).toBe(asset.sha512)
        receipt.downloaded=true
        await page.screenshot({path:info.outputPath('live-ready.png')})
      } else {
        await expect(page.locator('.release-update-button')).toHaveCount(0)
      }
      await info.attach('production-check',{body:JSON.stringify(receipt),contentType:'application/json'})
      console.log(JSON.stringify(receipt))
    } finally { await closeApp(running) }
  } finally { await rm(root,{force:true,recursive:true,maxRetries:5,retryDelay:300}) }
})
