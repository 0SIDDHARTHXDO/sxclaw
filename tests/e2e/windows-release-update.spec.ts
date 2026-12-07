import { createHash, randomUUID } from 'node:crypto'
import { createReadStream } from 'node:fs'
import { createServer } from 'node:http'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { parse } from 'yaml'
import type { AddressInfo } from 'node:net'
import { expect, test } from 'playwright/test'
import { launchApp, enterApp, closeApp } from './harness'

test('Windows release feed, green sidebar, checksum rejection, download retry and installer handoff', async ({}, info) => {
  test.setTimeout(180_000)
  const cache = await mkdtemp(join(tmpdir(), 'sxclaw-update-cache-'))
  const payload = Buffer.from('SXCLAW inert installer handoff fixture ' + randomUUID())
  const output = dirname(dirname(process.env.SXCLAW_PACKAGED_EXECUTABLE!))
  const metadata = await readFile(join(output, 'latest.yml'), 'utf8').catch(() => null)
  const artifact = metadata ? parse(metadata).files[0] as { url: string; sha512: string; size: number } : null
  const sha512 = artifact?.sha512 ?? createHash('sha512').update(payload).digest('base64')
  const size = artifact?.size ?? payload.length
  let version = '0.0.1'
  let corrupt = true
  let requests = 0
  const server = createServer(async (req, res) => {
    if (req.url?.includes('latest.yml')) {
      requests++
      const filename = 'SXCLAW-Setup-' + version + '-x64.exe'
      res.end(JSON.stringify({ version, releaseNotes: 'Open large files in the editor.', path: filename, sha512, files: [{ url: filename, sha512, size }] }))
    } else if (req.url?.includes('.exe')) {
      res.writeHead(200, { 'content-length': corrupt ? payload.length : size, 'content-type': 'application/octet-stream' })
      if (!corrupt && artifact) {
        const stream = createReadStream(join(output, artifact.url), {highWaterMark:1024*1024})
        let chunks = 0
        for await (const chunk of stream) {
          if (res.destroyed) break
          res.write(chunk)
          if (++chunks <= 8) await new Promise(resolve => setTimeout(resolve, 325))
        }
        res.end()
      }
      else res.end(corrupt ? Buffer.alloc(payload.length) : payload)
    } else { res.writeHead(404); res.end() }
  })
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve))
  const running = await launchApp({ env: { LOCALAPPDATA: cache } })
  const { page, app } = running
  try {
    await app.evaluate(({ session, shell }, port) => {
      const updateSession = session.fromPartition('electron-updater', { cache: false })
      updateSession.webRequest.onBeforeRequest({ urls: ['https://sxclawai.com/updates/windows/*'] }, (req, callback) => {
        callback({ redirectURL: 'http://127.0.0.1:' + port + new URL(req.url).pathname })
      })
      // Capture the last OS boundary without changing the installed app on this PC.
      shell.openPath = async path => { (globalThis as { openedInstaller?: string }).openedInstaller = path; return 'Test desktop has no installer handler' }
    }, (server.address() as AddressInfo).port)
    await enterApp(page)
    const side = page.locator('.right-panel')
    if (!(await side.getByRole('tab', {name:'About',exact:true}).isVisible())) await side.locator('button').first().click()
    await side.getByRole('tab', {name:'About',exact:true}).click()
    await expect(side.getByRole('button',{name:/Check for updates/i})).toBeVisible()
    await side.getByRole('tab', {name:'Profile',exact:true}).click()
    const profilePanel = side.getByRole('tabpanel',{name:'Profile'})
    await expect(profilePanel).toBeVisible()
    const edit = profilePanel.getByRole('button',{name:'Edit profile'})
    await edit.click()
    const displayName = profilePanel.getByLabel('Display name', {exact:true})
    // Capture the native menu at the OS boundary to exercise the real renderer right click.
    await app.evaluate(({ Menu }) => {
      const original = Menu.prototype.popup
      Menu.prototype.popup = function () {
        ;(globalThis as { profileMenu?: string[] }).profileMenu = this.items.map(item => item.role ?? '')
        Menu.prototype.popup = original
      }
    })
    await displayName.click({button:'right'})
    await expect.poll(() => app.evaluate(() => (globalThis as { profileMenu?: string[] }).profileMenu)).toEqual(expect.arrayContaining(['copy','paste']))
    await displayName.fill('Profile fixture')
    await profilePanel.getByRole('button',{name:'Cancel',exact:true}).click()
    await expect(displayName).toHaveCount(0)
    await expect(profilePanel.locator('.profile-identity-copy strong')).not.toHaveText('Profile fixture')
    await edit.click()
    await displayName.fill('Profile fixture')
    await profilePanel.getByRole('button',{name:'Save changes'}).click()
    await expect(profilePanel.locator('.profile-identity-copy strong')).toHaveText('Profile fixture')
    await expect(edit).toBeVisible()
    await side.getByRole('tab', {name:'Settings',exact:true}).click()
    const categories = side.locator('.settings-categories')
    await categories.getByRole('button',{name:'Appearance'}).click()
    await expect(side.getByRole('heading',{name:'Appearance',exact:true})).toBeVisible()
    await categories.getByRole('button',{name:'Advanced'}).click()
    await expect(side.getByRole('heading',{name:'Appearance',exact:true})).toHaveCount(0)
    await expect.poll(() => requests).toBeGreaterThan(0)
    const check = () => page.evaluate(async () => {
      const result = await window.desktopApi.app.checkUpdates()
      window.dispatchEvent(new Event('sxclaw:update-checked'))
      return result.ok ? result.data.phase : result.error.message
    })
    expect(await check()).toBe('current')
    const badge = page.locator('.release-update-button')
    await expect(badge).toHaveCount(0)
    await page.evaluate(() => window.desktopApi.profile.update({ displayName: 'Morgan' }))
    version = '9.0.0'
    expect(await check()).toBe('available')
    const panel = page.getByRole('dialog', { name: 'Windows update' })
    await expect(panel).toContainText(version)
    await expect(panel).toContainText('MB')
    await panel.getByRole('button', {name:'Close Windows update'}).or(panel.locator('header button')).first().click()
    await badge.click()
    await expect(panel).toContainText('Morgan,')
    await expect(panel).toContainText('Open large files in the editor.')
    await page.screenshot({ path: info.outputPath('update-available.png') })
    await panel.getByRole('button', { name: 'Download update' }).click()
    await expect(panel).toContainText('Download it again')
    corrupt = false
    await panel.getByRole('button', { name: 'Download update' }).click()
    if (artifact) {
      await expect(panel.locator('.update-transfer')).toContainText(/MB.*MB.*MB\/s/)
      await expect.poll(() => page.evaluate(async () => {
        const result = await window.desktopApi.app.checkUpdates('status')
        return result.ok && (result.data.transferred ?? 0) > 0 && (result.data.bytesPerSecond ?? 0) > 0
      })).toBe(true)
    }
    const install = panel.getByRole('button', { name: 'Close SXCLAW and open installer' })
    await expect(install).toBeVisible({ timeout: 90_000 })
    await page.screenshot({ path: info.outputPath('update-ready.png') })
    await install.click()
    await expect.poll(() => app.evaluate(() => (globalThis as { openedInstaller?: string }).openedInstaller), { timeout: 30_000 }).toMatch(/\.exe$/i)
    await info.attach('verified-installer', { body: JSON.stringify({ artifact, size, sha512 }), contentType: 'application/json' })
    await expect(panel).toContainText('Download it again')
  } finally {
    await closeApp(running)
    server.closeAllConnections()
    await new Promise<void>(resolve => server.close(() => resolve()))
    await rm(cache, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 })
  }
})
