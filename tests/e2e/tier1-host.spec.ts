/**
 * Tier 1 host E2E (Milestone 41).
 *
 * A real `.vsix` opts into `sxclaw.tier: 1`, is installed from a loopback Open VSX
 * server, and its code is started ONLY after the user approves the declared permissions.
 * The running extension reads a workspace file through the granted API and reports what
 * it can see: `require`/`process` must be undefined inside the sandbox. Then Stop and
 * Revoke prove the grant is the boundary.
 */

import { createHash } from 'node:crypto'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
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

const EXTENSION_SOURCE = `
exports.activate = function (context) {
  context.subscriptions.push(sxclaw.commands.registerCommand('acme.readme', async function () {
    var text = await sxclaw.workspace.readTextFile('README.md')
    sxclaw.window.showInformationMessage('read ' + text.trim())
    return text.trim()
  }))
  context.subscriptions.push(sxclaw.commands.registerCommand('acme.probe', function () {
    var fs = 'allowed'
    try { require('fs') } catch (error) { fs = 'denied' }
    return typeof require + ',' + typeof process + ',' + fs
  }))
}
`

const tierOneVsix = (): Buffer =>
  buildZip([
    {
      name: 'extension/package.json',
      data: Buffer.from(JSON.stringify({
        name: 'tier-one',
        publisher: 'acme',
        version: '1.0.0',
        displayName: 'Tier One',
        description: 'A command extension that runs in the sandboxed host.',
        main: './out/extension.js',
        sxclaw: { tier: 1, permissions: ['commands', 'notifications', 'workspace-read'] },
        contributes: {}
      }), 'utf8')
    },
    { name: 'extension/out/extension.js', data: Buffer.from(EXTENSION_SOURCE, 'utf8') }
  ])

test('a Tier 1 extension runs only after the grant, with no ambient authority', async () => {
  test.setTimeout(240_000)
  const vsix = tierOneVsix()
  const sha = createHash('sha256').update(vsix).digest('hex')
  let base = ''
  const server: Server = createServer((request, response) => {
    if (request.url?.startsWith('/api/-/search') === true) {
      response.setHeader('content-type', 'application/json')
      response.end(JSON.stringify({
        extensions: [{
          namespace: 'acme',
          name: 'tier-one',
          version: '1.0.0',
          displayName: 'Tier One',
          description: 'A command extension that runs in the sandboxed host.',
          downloadCount: 1,
          files: {}
        }]
      }))
      return
    }
    const tierMatch = /^\/api\/acme\/tier-one\/([A-Za-z0-9._+-]+)$/u.exec(request.url ?? '')
    if (tierMatch !== null) {
      response.setHeader('content-type', 'application/json')
      response.end(JSON.stringify({
        namespace: 'acme', name: 'tier-one', version: tierMatch[1],
        displayName: 'Tier One', description: 'Tier 1 host fixture.',
        downloadCount: 4, averageRating: null, reviewCount: null, timestamp: '2026-11-06T00:00:00Z',
        categories: ['Other'], allVersions: { [tierMatch[1]]: `${base}/api/acme/tier-one/${tierMatch[1]}` },
        repository: 'https://example.com/repository',
        files: { download: `${base}/tier-one.vsix`, sha256: sha }
      }))
      return
    }
    if (request.url === '/tier-one.vsix') {
      response.setHeader('content-type', 'application/octet-stream')
      response.end(vsix)
      return
    }
    response.statusCode = 404
    response.end('not found')
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  const address = server.address()
  if (address === null || typeof address === 'string') throw new Error('no loopback address')
  base = `http://127.0.0.1:${address.port}`

  const workspace = mkdtempSync(join(tmpdir(), 'sxclaw-tier1-workspace-'))
  writeFileSync(join(workspace, 'README.md'), 'tier-one-ok\n', 'utf8')
  writeFileSync(join(workspace, 'package.json'), JSON.stringify({ name: 'tier1-fixture', version: '1.0.0', private: true }), 'utf8')

  const running = await launchApp({ env: { OPENASSIST_OPENVSX_BASE: base } })
  const { page } = running
  try {
    await enterApp(page)
    await enterCode(page)
    await openFolder(page, workspace)
    // workspace-read requires the existing trust verdict; grant it through the real bar.
    const trust = page.locator('.trust-bar-state')
    await expect(trust).toBeEnabled({ timeout: 15_000 })
    if ((await trust.getAttribute('data-trust')) !== 'trusted') await trust.click()
    await expect(trust).toHaveAttribute('data-trust', 'trusted', { timeout: 10_000 })

    if (!(await page.locator('.code-extensions').isVisible().catch(() => false))) {
      await page.getByRole('button', { name: 'Extensions', exact: true }).click()
    }
    await expect(page.locator('.code-extensions')).toBeVisible()
    await page.getByLabel('Search extensions').fill('tier-one')
    await page.locator('.code-ext-search').getByRole('button', { name: 'Search', exact: true }).click()
    await expect(page.getByText('Tier One', { exact: true })).toBeVisible({ timeout: 20_000 })
    await page.locator('.code-ext-card', { hasText: 'tier-one' }).getByRole('button', { name: 'Review before install', exact: true }).click()
    const market = page.locator('.code-marketplace')
    await expect(market.locator('.code-market-detail')).toContainText('Tier One', { timeout: 30_000 })
    await market.locator('.code-market-detail').getByRole('button', { name: 'Review install', exact: true }).click()
    const review = market.locator('.code-market-review')
    await expect(review).toBeVisible({ timeout: 40_000 })
    await review.getByRole('button', { name: 'Confirm install', exact: true }).click()
    await expect(market.getByText(/Installed acme\.tier-one@1\.0\.0/u)).toBeVisible({ timeout: 40_000 })
    await market.getByRole('button', { name: 'Close marketplace', exact: true }).click()

    const card = page.locator('.code-ext-card[data-enabled]', { hasText: 'Tier One' }).first()
    await expect(card).toHaveAttribute('data-enabled', 'true', { timeout: 30_000 })
    await expect(card.locator('.code-ext-tier')).toHaveText('Tier 1')
    // Declared but NOT granted yet: the review rows are unapproved and nothing runs.
    for (const permission of ['commands', 'notifications', 'workspace-read']) {
      await expect(card.locator(`.code-ext-permission-row[data-permission="${permission}"]`)).toHaveAttribute('data-approved', 'false')
    }
    await expect(card.locator('.code-ext-tier1')).toHaveAttribute('data-host-state', 'stopped')
    await expect(card.getByRole('button', { name: 'Run extension', exact: true })).toBeDisabled()

    // The grant is what allows the code to start; activation is a separate explicit step.
    await card.getByRole('button', { name: 'Approve selected', exact: true }).click()
    for (const permission of ['commands', 'notifications', 'workspace-read']) {
      await expect(card.locator(`.code-ext-permission-row[data-permission="${permission}"]`)).toHaveAttribute('data-approved', 'true', { timeout: 20_000 })
    }
    await card.getByRole('button', { name: 'Run extension', exact: true }).click()
    await expect(card.locator('.code-ext-host-state')).toHaveText('Host running', { timeout: 30_000 })

    // A granted command runs in the host and reads the workspace through the API.
    const readmeRow = card.locator('.code-ext-command', { hasText: 'acme.readme' })
    await expect(readmeRow).toBeVisible({ timeout: 15_000 })
    await readmeRow.getByRole('button', { name: 'Run', exact: true }).click()
    await expect(readmeRow.locator('.code-ext-command-result')).toHaveText('tier-one-ok', { timeout: 15_000 })
    await expect(card.locator('.code-ext-host-messages')).toContainText('read tier-one-ok')

    // No ambient authority inside the sandbox.
    const probeRow = card.locator('.code-ext-command', { hasText: 'acme.probe' })
    await probeRow.getByRole('button', { name: 'Run', exact: true }).click()
    await expect(probeRow.locator('.code-ext-command-result')).toHaveText('function,undefined,denied', { timeout: 15_000 })

    await page.screenshot({ path: join(process.cwd(), '.utim_tmp', 'shots', 'm41-tier1-host.png') })

    // Stop: the process is gone and its commands can no longer be invoked.
    await card.getByRole('button', { name: 'Stop', exact: true }).click()
    await expect(card.locator('.code-ext-host-state')).toHaveText('Host stopped', { timeout: 20_000 })
    await expect(card.locator('.code-ext-commands')).toHaveCount(0)

    // Revoke: the rows return to unapproved and running is refused until granted again.
    await card.getByRole('button', { name: 'Revoke', exact: true }).click()
    await expect(card.getByRole('button', { name: 'Run extension', exact: true })).toBeDisabled({ timeout: 15_000 })
    await expect(card.locator('.code-ext-permission-row').first()).toHaveAttribute('data-approved', 'false')
  } finally {
    await closeApp(running)
    server.close()
    rmSync(workspace, { recursive: true, force: true })
  }
})
