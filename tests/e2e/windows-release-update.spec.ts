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

test('MSIX validation payload keeps all EXE update actions disabled', async () => {
  test.skip(process.env.SXCLAW_QA_MSIX !== '1', 'Requires the unpacked local MSIX')
  const running = await launchApp()
  try {
    await enterApp(running.page)
    for (const action of ['status', 'check', 'download', 'install'] as const) {
      const result = await running.page.evaluate(a => window.desktopApi.app.checkUpdates(a), action)
      expect(result).toMatchObject({ ok: true, data: {
        phase: 'idle', upToDate: false, message: expect.stringContaining('local MSIX')
      } })
    }
  } finally { await closeApp(running) }
})

test('Windows release feed, green sidebar, checksum rejection, download retry and installer handoff', async ({}, info) => {
  test.skip(process.env.SXCLAW_QA_MSIX === '1', 'NSIS feed is not available for MSIX')
  test.setTimeout(180_000)
  const cache = await mkdtemp(join(tmpdir(), 'sxclaw-update-cache-'))
  const payload = Buffer.from('SXCLAW inert installer handoff fixture ' + randomUUID())
  // An older installed build can check the real next release without publishing anything.
  const next = process.env.SXCLAW_QA_NEXT_RELEASE
  const output = next || dirname(dirname(process.env.SXCLAW_PACKAGED_EXECUTABLE!))
  const metadata = await readFile(join(output, 'latest.yml'), 'utf8').catch(() => null)
  const artifact = metadata ? parse(metadata).files[0] as { url: string; sha512: string; size: number } : null
  const actualNotes: string | undefined = next && metadata ? parse(metadata).releaseNotes : undefined
  const noteLines = actualNotes?.split(/\r?\n/).map(line => line.trim()).filter(line => /^[•*-] /.test(line)) ?? []
  const nextVersion = next && metadata ? parse(metadata).version : undefined
  if (next) {
    expect(nextVersion).toMatch(/^\d+\.\d+\.\d+$/)
    expect(['SXCLAW-Setup-' + nextVersion + '-x64.exe', 'SXCLAW-Setup-' + nextVersion + '-x64-unsigned.exe']).toContain(artifact?.url)
  }
  const sha512 = artifact?.sha512 ?? createHash('sha512').update(payload).digest('base64')
  const size = artifact?.size ?? payload.length
  let version = '0.0.1'
  let corrupt = true
  let requests = 0
  const server = createServer(async (req, res) => {
    if (req.url?.includes('latest.yml')) {
      requests++
      const filename = version === nextVersion && artifact ? artifact.url : 'SXCLAW-Setup-' + version + '-x64.exe'
      const releaseNotes = actualNotes ?? [
        'SXCLAW ' + version + ' for Windows x64',
        '• Open large files in the editor.',
        ...Array.from({ length: 24 }, (_, i) => '• Change ' + (i + 1) + ' improves the workspace and project editing experience.')
      ].join('\n')
      res.end(JSON.stringify({ version, releaseNotes, path: filename, sha512, files: [{ url: filename, sha512, size }] }))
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
    version = nextVersion || '9.0.0'
    expect(await check()).toBe('available')
    const panel = page.getByRole('dialog', { name: 'Windows update' })
    await expect(panel).toContainText(version)
    await expect(panel).toContainText('MB')
    await panel.getByRole('button', {name:'Close Windows update'}).or(panel.locator('header button')).first().click()
    await badge.click()
    await expect(panel).toContainText('Morgan,')
    if (actualNotes) expect(noteLines.length).toBeGreaterThan(0)
    await expect(panel).toContainText(actualNotes ? noteLines[0]!.slice(2) : 'Open large files in the editor.')
    const notes = panel.getByRole('region', {name:'What’s new'})
    await expect(notes.getByRole('listitem')).toHaveCount(actualNotes ? noteLines.length : 25)
    const action = panel.locator('.release-action')
    for (const theme of ['light', 'dark']) {
      await page.evaluate(theme => { document.documentElement.dataset.theme = theme }, theme)
      const contrast = () => action.evaluate(button => {
        const style = getComputedStyle(button)
        function luminance(color: string) {
          const channels = color.match(/[0-9.]+/g)!.slice(0, 3).map(Number).map(value => {
            const fraction = value / 255
            return fraction <= 0.04045 ? fraction / 12.92 : ((fraction + 0.055) / 1.055) ** 2.4
          })
          return channels[0]! * 0.2126 + channels[1]! * 0.7152 + channels[2]! * 0.0722
        }
        const ink = luminance(style.color)
        const fill = luminance(style.backgroundColor)
        return (Math.max(ink, fill) + 0.05) / (Math.min(ink, fill) + 0.05)
      })
      await expect.poll(contrast).toBeGreaterThanOrEqual(4.5)
      await page.screenshot({ path: info.outputPath('update-' + theme + '.png') })
    }
    const position = await action.boundingBox()
    await notes.focus()
    await notes.press('End')
    if (!actualNotes || await notes.evaluate(el => el.scrollHeight > el.clientHeight)) {
      await expect.poll(() => notes.evaluate(el => el.scrollTop)).toBeGreaterThan(0)
    }
    expect((await action.boundingBox())?.y).toBeCloseTo(position!.y, 0)
    await expect(panel.locator('header')).toBeInViewport()
    await expect(action).toBeInViewport()
    await page.screenshot({ path: info.outputPath('update-available.png') })
    const viewport = await page.evaluate(() => ({ width: innerWidth, height: innerHeight }))
    await page.setViewportSize({ width: 500, height: 420 })
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await expect(panel).toHaveCSS('animation-name', 'none')
    await expect(panel.locator('header')).toBeInViewport({ ratio: 1 })
    await expect(action).toBeInViewport({ ratio: 1 })
    await page.setViewportSize(viewport)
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
