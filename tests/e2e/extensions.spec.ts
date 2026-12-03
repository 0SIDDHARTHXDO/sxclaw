/**
 * A25 §25 E2E — declarative extension lifecycle in the real app.
 *
 * A loopback Open VSX server serves a search result, version metadata and a real
 * `.vsix` archive. The journey installs through the Extensions sidebar (real IPC →
 * verified zip extraction → SQLite row), asserts the activated contributions, disables
 * and re-enables it, proves the state survives a restart, then uninstalls it.
 *
 * This deliberately does NOT fake the service: the archive is extracted by the app's
 * CRC-verified zip reader and the row is read back from the profile's database.
 */

import { createHash } from 'node:crypto'
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs'
import { createServer, type Server } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { crc32 } from 'node:zlib'
import { expect, test } from 'playwright/test'
import { closeApp, enterApp, enterCode, launchApp, openFolder } from './harness'

const u16le = (value: number): Buffer => {
  const buffer = Buffer.alloc(2)
  buffer.writeUInt16LE(value & 0xffff, 0)
  return buffer
}
const u32le = (value: number): Buffer => {
  const buffer = Buffer.alloc(4)
  buffer.writeUInt32LE(value >>> 0, 0)
  return buffer
}

/** A minimal STORED-method zip writer (the .vsix is a plain zip). */
const buildZip = (entries: readonly { name: string; data: Buffer }[]): Buffer => {
  const body: Buffer[] = []
  const central: Array<{ name: Buffer; crc: number; size: number; offset: number }> = []
  let offset = 0
  for (const entry of entries) {
    const name = Buffer.from(entry.name, 'utf8')
    const crc = crc32(entry.data) >>> 0
    const local = Buffer.concat([
      u32le(0x04034b50), u16le(20), u16le(0), u16le(0), u16le(0), u16le(0),
      u32le(crc), u32le(entry.data.length), u32le(entry.data.length),
      u16le(name.length), u16le(0), name
    ])
    central.push({ name, crc, size: entry.data.length, offset })
    body.push(local, entry.data)
    offset += local.length + entry.data.length
  }
  const records = central.map((item) => Buffer.concat([
    u32le(0x02014b50), u16le(0x031e), u16le(20), u16le(0), u16le(0), u16le(0), u16le(0),
    u32le(item.crc), u32le(item.size), u32le(item.size),
    u16le(item.name.length), u16le(0), u16le(0), u16le(0), u16le(0),
    u32le(0), u32le(item.offset), item.name
  ]))
  const centralSize = records.reduce((sum, record) => sum + record.length, 0)
  const eocd = Buffer.concat([
    u32le(0x06054b50), u16le(0), u16le(0), u16le(central.length), u16le(central.length),
    u32le(centralSize), u32le(offset), u16le(0)
  ])
  return Buffer.concat([...body, ...records, eocd])
}

const sampleVsix = (): Buffer =>
  buildZip([
    {
      name: 'extension/package.json',
      data: Buffer.from(JSON.stringify({
        name: 'sample-language',
        publisher: 'acme',
        version: '1.0.0',
        displayName: 'Sample Language',
        description: 'Adds the .sample language and one snippet.',
        contributes: {
          languages: [{ id: 'sample', extensions: ['.sample'], aliases: ['Sample'] }],
          snippets: [{ language: 'sample', path: './snippets/sample.json' }],
          themes: [{ label: 'Night', path: './themes/night.json', uiTheme: 'vs-dark' }]
        }
      }), 'utf8')
    },
    {
      name: 'extension/snippets/sample.json',
      data: Buffer.from(JSON.stringify({
        'Hello sample': { prefix: 'hello', body: ['hello from sample'], description: 'Greeting' }
      }), 'utf8')
    },
    {
      name: 'extension/themes/night.json',
      data: Buffer.from(JSON.stringify({
        name: 'Night',
        type: 'dark',
        colors: { 'editor.background': '#123456', 'editor.foreground': '#eeeeee' },
        tokenColors: [{ scope: 'keyword', settings: { foreground: '#abcdef' } }]
      }), 'utf8')
    }
  ])

test('install → disable → enable → restart → uninstall a declarative extension', async () => {
  test.setTimeout(240_000)
  const vsix = sampleVsix()
  const vsixUpdate = buildZip([
    {
      name: 'extension/package.json',
      data: Buffer.from(JSON.stringify({
        name: 'sample-language',
        publisher: 'acme',
        version: '1.1.0',
        displayName: 'Sample Language',
        description: 'Adds the .sample language and one snippet.',
        contributes: {
          languages: [{ id: 'sample', extensions: ['.sample'], aliases: ['Sample'] }],
          snippets: [{ language: 'sample', path: './snippets/sample.json' }]
        }
      }), 'utf8')
    },
    {
      name: 'extension/snippets/sample.json',
      data: Buffer.from(JSON.stringify({
        'Hello sample': { prefix: 'hello', body: ['hello from sample v1.1'], description: 'Greeting' }
      }), 'utf8')
    }
  ])
  const sha = createHash('sha256').update(vsix).digest('hex')
  const shaUpdate = createHash('sha256').update(vsixUpdate).digest('hex')
  let base = ''
  const server: Server = createServer((request, response) => {
    if (request.url?.startsWith('/api/-/search') === true) {
      response.setHeader('content-type', 'application/json')
      response.end(JSON.stringify({
        extensions: [{
          namespace: 'acme',
          name: 'sample-language',
          version: '1.0.0',
          displayName: 'Sample Language',
          description: 'Adds the .sample language and one snippet.',
          downloadCount: 7,
          files: {}
        }]
      }))
      return
    }
    // Latest-version metadata (no version segment) for the §25.2 update check.
    if (request.url === '/api/acme/sample-language') {
      response.setHeader('content-type', 'application/json')
      response.end(JSON.stringify({
        namespace: 'acme', name: 'sample-language', version: '1.1.0',
        displayName: 'Sample Language', description: 'Adds the .sample language and one snippet.',
        downloadCount: 7, averageRating: null, reviewCount: null, timestamp: '2026-11-06T00:00:00Z',
        categories: ['Programming Languages'], allVersions: { '1.1.0': `${base}/api/acme/sample-language/1.1.0` },
        repository: 'https://example.com/repository', files: {}
      }))
      return
    }
    const versionMatch = /^\/api\/acme\/sample-language\/([A-Za-z0-9._+-]+)$/u.exec(request.url ?? '')
    if (versionMatch !== null) {
      const bytes = versionMatch[1] === '1.1.0' ? vsixUpdate : vsix
      response.setHeader('content-type', 'application/json')
      response.end(JSON.stringify({
        namespace: 'acme', name: 'sample-language', version: versionMatch[1],
        displayName: 'Sample Language', description: 'Adds the .sample language and one snippet.',
        downloadCount: 7, averageRating: null, reviewCount: null, timestamp: '2026-11-06T00:00:00Z',
        categories: ['Programming Languages'], allVersions: { [versionMatch[1]]: `${base}/api/acme/sample-language/${versionMatch[1]}` },
        repository: 'https://example.com/repository',
        files: { download: `${base}/package-${versionMatch[1]}.vsix`, sha256: versionMatch[1] === '1.1.0' ? shaUpdate : sha }
      }))
      return
    }
    if (request.url === '/package-1.0.0.vsix') {
      response.setHeader('content-type', 'application/octet-stream')
      response.end(vsix)
      return
    }
    if (request.url === '/package-1.1.0.vsix') {
      response.setHeader('content-type', 'application/octet-stream')
      response.end(vsixUpdate)
      return
    }
    response.statusCode = 404
    response.end('not found')
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  const address = server.address()
  if (address === null || typeof address === 'string') throw new Error('no loopback address')
  base = `http://127.0.0.1:${address.port}`

  const workspace = mkdtempSync(join(tmpdir(), 'sxclaw-ext-workspace-'))
  mkdirSync(join(workspace, 'src'), { recursive: true })
  writeFileSync(join(workspace, 'package.json'), JSON.stringify({ name: 'ext-fixture', version: '1.0.0', private: true }), 'utf8')
  writeFileSync(join(workspace, 'src', 'demo.sample'), 'hello from sample\n', 'utf8')

  let profile = mkdtempSync(join(tmpdir(), 'sxclaw-ext-profile-'))
  try {
    let running = await launchApp({ profile, env: { OPENASSIST_OPENVSX_BASE: base } })
    try {
      await enterApp(running.page)
      await enterCode(running.page)
      await openFolder(running.page, workspace)

      const page = running.page
      // The sidebar tab is persisted. A blind click would toggle it CLOSED when it is
      // already the active tab after a restart, so open it only when it is not visible.
      if (!(await page.locator('.code-extensions').isVisible().catch(() => false))) {
        await page.getByRole('button', { name: 'Extensions', exact: true }).click()
      }
      await expect(page.locator('.code-extensions')).toBeVisible()

      // Discover through the loopback registry, then install for real.
      await page.getByLabel('Search extensions').fill('sample')
      await page.locator('.code-ext-search').getByRole('button', { name: 'Search', exact: true }).click()
      await expect(page.getByText('Sample Language', { exact: true })).toBeVisible({ timeout: 20_000 })
      await page.locator('.code-ext-card', { hasText: 'sample-language' }).getByRole('button', { name: 'Review before install', exact: true }).click()
      const market = page.locator('.code-marketplace')
      await expect(market.locator('.code-market-detail')).toContainText('Sample Language', { timeout: 30_000 })
      await market.locator('.code-market-detail').getByRole('button', { name: 'Review install', exact: true }).click()
      const review = market.locator('.code-market-review')
      await expect(review).toBeVisible({ timeout: 40_000 })
      await review.getByRole('button', { name: 'Confirm install', exact: true }).click()
      await expect(market.getByText(/Installed acme\.sample-language@1\.0\.0/u)).toBeVisible({ timeout: 40_000 })
      await market.getByRole('button', { name: 'Close marketplace', exact: true }).click()

      const installed = page.locator('.code-ext-card', { hasText: 'Sample Language' }).first()
      await expect(installed).toHaveAttribute('data-enabled', 'true', { timeout: 30_000 })
      await expect(installed.locator('.code-ext-compat')).toHaveAttribute('data-status', 'verified-compatible')
      await expect(installed.getByText('Verified compatible', { exact: true })).toBeVisible()
      await expect(installed.getByText('Snippets: 1', { exact: true })).toBeVisible()

      // Tier 2 themes APPLY for real: open a file so an editor instance exists, apply
      // the contributed theme, and assert Monaco's actual background color changed.
      await page.getByRole('button', { name: 'Explorer', exact: true }).click()
      await page.locator('.code-tree').getByText('src', { exact: true }).click()
      await page.locator('.code-tree').getByText('demo.sample', { exact: true }).click()
      await expect(page.locator('.code-monaco-host .monaco-editor')).toBeVisible({ timeout: 25_000 })
      // The contributed language association is real: the editor's language indicator
      // reads the extension's id for .sample files.
      await expect(page.locator('.code-file-lang')).toHaveText('sample', { timeout: 15_000 })
      await page.getByRole('button', { name: 'Extensions', exact: true }).click()
      // The button's accessible name includes the theme label, so match by class/text.
      await installed.locator('.code-ext-themes button', { hasText: 'Use theme' }).click()
      await installed.locator('.code-ext-themes button[data-in-use="true"]').waitFor({ timeout: 15_000 })
      const background = await page.evaluate(() => {
        const editor = document.querySelector('.monaco-editor')
        return editor === null ? null : getComputedStyle(editor).backgroundColor
      })
      expect(background).toBe('rgb(18, 52, 86)')

      // §25.2 Update: check → the registry's 1.1.0 is offered → update replaces it.
      await page.getByRole('button', { name: 'Check for updates', exact: true }).click()
      const updateButton = installed.getByRole('button', { name: 'Update to 1.1.0' })
      await expect(updateButton).toBeVisible({ timeout: 20_000 })
      await updateButton.click()
      const updateReview = page.getByTestId('extension-update-review')
      await expect(updateReview).toBeVisible({ timeout: 30_000 })
      await expect(updateReview).toContainText('Update 1.0.0 → 1.1.0')
      mkdirSync(join(process.cwd(), '.utim_tmp', 'shots', 'session-l'), { recursive: true })
      await page.screenshot({ timeout: 90_000, path: join(process.cwd(), '.utim_tmp', 'shots', 'session-l', '04-extension-update-review.png') })
      await updateReview.getByRole('button', { name: 'Confirm update' }).click()
      await expect(installed).toContainText('1.1.0', { timeout: 30_000 })
      await expect(page.getByTestId('extension-rollback')).toBeVisible()

      // Disable removes the contributions from activation; enable restores them.
      await installed.getByRole('button', { name: 'Disable', exact: true }).click()
      await expect(installed).toHaveAttribute('data-enabled', 'false')
      await expect(installed.getByText('No active contributions', { exact: true })).toBeVisible()
      await installed.getByRole('button', { name: 'Enable', exact: true }).click()
      await expect(installed).toHaveAttribute('data-enabled', 'true')
      await expect(installed.getByText('Languages: sample', { exact: true })).toBeVisible()

      // Restart the same profile: the registry row is the durable truth.
      await closeApp(running, false)
      running = await launchApp({ profile, env: { OPENASSIST_OPENVSX_BASE: base } })
      await enterApp(running.page)
      await enterCode(running.page)
      await openFolder(running.page, workspace)
      if (!(await running.page.locator('.code-extensions').isVisible().catch(() => false))) {
        await running.page.getByRole('button', { name: 'Extensions', exact: true }).click()
      }
      await expect(running.page.locator('.code-extensions')).toBeVisible()
      const afterRestart = running.page.locator('.code-ext-card', { hasText: 'Sample Language' }).first()
      await expect(afterRestart).toHaveAttribute('data-enabled', 'true', { timeout: 20_000 })

      // Uninstall removes the row and files; the empty state is honest.
      await afterRestart.getByRole('button', { name: 'Uninstall', exact: true }).click()
      await expect(running.page.getByText('No extensions installed', { exact: true })).toBeVisible({ timeout: 20_000 })
    } finally {
      await closeApp(running, false)
    }
  } finally {
    server.close()
    rmSync(workspace, { recursive: true, force: true })
    rmSync(profile, { recursive: true, force: true })
  }
})
