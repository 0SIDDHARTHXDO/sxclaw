/**
 * Session K P1 — real marketplace browse, details, trust review and installation.
 *
 * A loopback, Open VSX-compatible registry fixture supplies search pages, metadata,
 * documentation, icons and a real VSIX. The renderer, permission review and installer
 * are the production paths.
 */

import { createHash } from 'node:crypto'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createServer, type Server } from 'node:http'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { expect, test } from 'playwright/test'
import { closeApp, enterApp, enterCode, launchApp, openFolder } from './harness'
import { buildFixtureVsixFrom } from './vsix-fixture'
import { captureView, stabilize } from './visual-capture'

const shots = join(process.cwd(), '.utim_tmp', 'shots', 'session-k')
const toolsRoot = resolve(process.cwd(), 'tests', 'fixtures', 'vsix-developer-tools')

interface ExtensionEntry {
  readonly namespace: string
  readonly name: string
  readonly displayName: string
  readonly description: string
  readonly version: string
  readonly downloads: number
}

const makeIncompatibleVsix = (directory: string): string => {
  const root = join(directory, 'incompatible')
  mkdirSync(root, { recursive: true })
  writeFileSync(join(root, 'package.json'), JSON.stringify({
    name: 'incompatible',
    publisher: 'acme',
    version: '1.0.0',
    displayName: 'Incompatible Extension',
    description: 'Uses the VS Code API without opting into the SXCLAW Tier 1 host.',
    engines: {vscode:'^1.100.0'},
    main: './extension.js',
    contributes: {}
  }), 'utf8')
  writeFileSync(join(root, 'extension.js'), 'exports.activate = () => undefined\n', 'utf8')
  return buildFixtureVsixFrom(root, join(directory, 'incompatible.vsix'))
}

test('marketplace searches with pagination, opens real details and installs a verified package', async () => {
  test.setTimeout(300_000)
  mkdirSync(shots, { recursive: true })
  const parent = mkdtempSync(join(tmpdir(), 'sxclaw-market-'))
  const toolsVsix = buildFixtureVsixFrom(toolsRoot, join(parent, 'tools.vsix'))
  const incompatibleVsix = makeIncompatibleVsix(parent)
  const toolsSha = createHash('sha256').update(readFileSync(toolsVsix)).digest('hex')
  const workspace = join(parent, 'market-workspace')
  mkdirSync(join(workspace, 'src'), { recursive: true })
  writeFileSync(join(workspace, 'package.json'), JSON.stringify({ name: 'market-workspace', version: '1.0.0', private: true }), 'utf8')
  writeFileSync(join(workspace, 'src', 'index.ts'), 'export const answer = 42\n', 'utf8')

  const entries: ExtensionEntry[] = [
    { namespace: 'sxclaw', name: 'fixture-developer-tools', displayName: 'SXCLAW Developer Tools', description: 'Real tools fixture from the registry.', version: '1.0.0', downloads: 900 },
    { namespace: 'acme', name: 'incompatible', displayName: 'Incompatible Extension', description: 'A package requiring unsupported APIs.', version: '1.0.0', downloads: 500 },
    ...Array.from({ length: 53 }, (_, index) => ({
      namespace: 'acme',
      name: `ext-${String(index).padStart(2, '0')}`,
      displayName: `Sample Extension ${index}`,
      description: `Deterministic catalog fixture ${index}`,
      version: '1.0.0',
      downloads: 400 - index
    }))
  ]
  let base = ''
  const server: Server = createServer((request, response) => {
    const url = new URL(request.url ?? '/', 'http://127.0.0.1')
    if (url.pathname === '/api/-/search') {
      const query = (url.searchParams.get('query') ?? '').toLowerCase()
      const offset = Number(url.searchParams.get('offset') ?? '0')
      const size = Number(url.searchParams.get('size') ?? '24')
      const matches = entries.filter((entry) =>
        query.length === 0 || `${entry.namespace}.${entry.name} ${entry.displayName}`.toLowerCase().includes(query))
      const page = matches.slice(offset, offset + size)
      response.setHeader('content-type', 'application/json')
      response.end(JSON.stringify({
        totalSize: matches.length,
        extensions: page.map((entry) => ({
          namespace: entry.namespace,
          name: entry.name,
          version: entry.version,
          displayName: entry.displayName,
          description: entry.description,
          downloadCount: entry.downloads,
          categories: ['Programming Languages'],
          timestamp: '2026-10-01T00:00:00Z',
          files: { icon: '/icon.svg' }
        }))
      }))
      return
    }
    if (url.pathname === '/icon.svg') {
      response.setHeader('content-type', 'image/svg+xml')
      response.end('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><rect width="24" height="24" rx="5" fill="#3A3F46"/><text x="12" y="16" text-anchor="middle" font-family="sans-serif" font-size="9" fill="#E6E6E6">SX</text></svg>')
      return
    }
    if (url.pathname === '/docs/readme.md') {
      response.setHeader('content-type', 'text/markdown')
      response.end('# Developer Tools\n\n<script>window.__marketPwned = true</script>\n\nReads a real registry README.')
      return
    }
    if (url.pathname === '/docs/changelog.md') {
      response.setHeader('content-type', 'text/markdown')
      response.end('## 1.0.0 — Initial release')
      return
    }
    if (url.pathname === '/docs/license.txt') {
      response.setHeader('content-type', 'text/plain')
      response.end('MIT')
      return
    }
    if (url.pathname === '/download/tools.vsix') {
      response.setHeader('content-type', 'application/octet-stream')
      response.end(readFileSync(toolsVsix))
      return
    }
    if (url.pathname === '/download/incompatible.vsix') {
      response.setHeader('content-type', 'application/octet-stream')
      response.end(readFileSync(incompatibleVsix))
      return
    }
    const detail = /^\/api\/([^/]+)\/([^/]+)\/([^/]+)$/u.exec(url.pathname)
    if (detail !== null) {
      const [, namespace, name, version] = detail
      const isTools = namespace === 'sxclaw' && name === 'fixture-developer-tools'
      const isIncompatible = namespace === 'acme' && name === 'incompatible'
      response.setHeader('content-type', 'application/json')
      response.end(JSON.stringify({
        namespace,
        name,
        version,
        displayName: isTools ? 'SXCLAW Developer Tools' : isIncompatible ? 'Incompatible Extension' : `Sample Extension ${name}`,
        description: isTools ? 'Real tools fixture from the registry.' : 'Registry metadata fixture.',
        downloadCount: isTools ? 900 : 100,
        averageRating: isTools ? 4.6 : null,
        reviewCount: isTools ? 12 : null,
        timestamp: '2026-10-01T00:00:00Z',
        categories: ['Programming Languages'],
        allVersions: { '1.0.0': `${base}/api/${namespace}/${name}/1.0.0` },
        repository: 'https://example.com/repository',
        files: isTools
          ? {
              download: `${base}/download/tools.vsix`,
              sha256: toolsSha,
              readme: '/docs/readme.md',
              changelog: '/docs/changelog.md',
              license: '/docs/license.txt',
              icon: '/icon.svg'
            }
          : isIncompatible
            ? { download: `${base}/download/incompatible.vsix`, icon: '/icon.svg' }
            : { icon: '/icon.svg' }
      }))
      return
    }
    response.statusCode = 404
    response.end('not found')
  })
  await new Promise<void>((resolveListen) => server.listen(0, '127.0.0.1', resolveListen))
  const address = server.address()
  if (address === null || typeof address === 'string') throw new Error('no loopback address')
  base = `http://127.0.0.1:${address.port}`

  const running = await launchApp({ env: { OPENASSIST_OPENVSX_BASE: base } })
  const { app, page } = running
  try {
    await enterApp(page)
    await enterCode(page)
    await openFolder(page, workspace)
    const trust = page.locator('.trust-bar-state')
    if (await trust.getAttribute('data-trust') !== 'trusted') await trust.click()
    await expect(trust).toHaveAttribute('data-trust','trusted')
    await page.getByRole('button', { name: 'Extensions', exact: true }).click()
    await page.getByRole('button', { name: 'Extensions Marketplace', exact: true }).click()
    const market = page.locator('.code-marketplace')
    await expect(market).toBeVisible({ timeout: 20_000 })
    await expect(market.locator('.code-market-row').first()).toBeVisible({ timeout: 30_000 })
    await expect(market.locator('.code-market-results-head')).toContainText('55 results')
    // Virtualized: only the visible window is in the DOM.
    expect(await market.locator('.code-market-row').count()).toBeLessThan(20)
    await stabilize(page)
    await captureView(app, page, '11-marketplace-browse.png', { view: 'Marketplace browse', theme: 'dark', fixture: 'loopback-registry-55', expected: ['search', 'virtualized rows', 'trust wording', 'last visible row hovered'] }, 0, async () => {
      // The approved browse capture includes this partially visible row's hover.
      // Pin that real interaction state instead of inheriting the OS pointer.
      const row = market.locator('.code-market-row', { hasText: 'Sample Extension 5' })
      const bounds = await row.boundingBox()
      if (bounds === null) throw new Error('Marketplace hover row is not rendered')
      await page.mouse.move(bounds.x + 12, bounds.y + 8)
      // Resolve the actual theme token to check the hover across palettes.
      const expected = await row.evaluate(el => {
        const sample = document.createElement('span')
        sample.style.backgroundColor = 'var(--surface-2)'
        el.append(sample)
        const color = getComputedStyle(sample).backgroundColor
        sample.remove()
        return color
      })
      // The virtualized list can replace the row element mid-assertion, so re-hover
      // on every poll instead of relying on one mouse move to stick.
      await expect.poll(async () => {
        await page.mouse.move(bounds.x + 12, bounds.y + 8)
        return row.evaluate((el) => el.matches(':hover') ? getComputedStyle(el).backgroundColor : '')
      }, { timeout: 15_000 }).toBe(expected)
    })
    await market.getByRole('button', { name: 'Load more', exact: true }).click()
    await expect(market.locator('.code-market-results-head')).toContainText('55 results')
    await expect(market.locator('.code-market-row', { hasText: 'Sample Extension 40' })).toHaveCount(0)

    // Real detail: metadata, unavailable verification, checksum and sanitized README.
    await market.locator('.code-market-row', { hasText: 'SXCLAW Developer Tools' }).click()
    const detail = market.locator('.code-market-detail')
    await expect(detail).toBeVisible({ timeout: 20_000 })
    await expect(detail).toContainText('SXCLAW Developer Tools')
    await expect(detail).toContainText('Not provided by Open VSX')
    await expect(detail).toContainText('SHA-256 provided by the registry')
    await expect(detail.locator('.code-market-markdown')).toContainText('Reads a real registry README.')
    await expect(detail.locator('.code-market-markdown')).not.toContainText('window.__marketPwned')
    expect(await page.evaluate(() => (window as unknown as { __marketPwned?: boolean }).__marketPwned)).toBeUndefined()
    await stabilize(page)
    await captureView(app, page, '12-marketplace-detail.png', { view: 'Marketplace details', theme: 'dark', fixture: 'loopback-registry-tools', expected: ['real metadata', 'sanitized README', 'checksum honesty'] })

    await detail.getByRole('button', { name: 'Review install', exact: true }).click()
    const review = market.locator('.code-market-review')
    await expect(review).toBeVisible({ timeout: 40_000 })
    await expect(review).toContainText('workspace-read')
    await expect(review).toContainText('workspace-edit')
    await expect(review).toContainText('workspace-save')
    await expect(review.locator('li code')).toHaveCount(10)
    await expect(review).toContainText('SHA-256 provided by the registry')
    await page.screenshot({ path: join(shots, '06b-install-review.png') })
    await stabilize(page)
    await captureView(app, page, '13-marketplace-permission-review.png', { view: 'Marketplace permission review', theme: 'dark', fixture: 'loopback-registry-tools', expected: ['8 permissions', 'checksum', 'confirm action'] })
    await review.getByRole('button', { name: 'Confirm install', exact: true }).click()
    await expect(market.getByText(/Installed sxclaw\.fixture-developer-tools@1\.0\.0/u)).toBeVisible({ timeout: 40_000 })
    await expect(market.locator('.code-market-installed').first()).toBeVisible()
    await page.screenshot({ path: join(shots, '07-marketplace-installed.png') })
    await stabilize(page)
    await captureView(app, page, '14-marketplace-installed.png', { view: 'Marketplace installed state', theme: 'dark', fixture: 'loopback-registry-tools', expected: ['installed package', 'verified install action'] })

    // The real installation appears in the installed panel with permission review.
    await market.getByRole('button', { name: 'Close marketplace', exact: true }).click()
    await expect(page.locator('.code-extensions')).toBeVisible()
    const card = page.locator('.code-ext-card', { hasText: 'SXCLAW Developer Tools' }).first()
    await expect(card).toBeVisible({ timeout: 20_000 })
    await expect(card.locator('.code-ext-permission-row')).toHaveCount(10)
    await expect(card.getByRole('button', { name: 'Run extension', exact: true })).toBeDisabled()

    // A regular VS Code API package requires explicit host review, then appears as installed.
    await page.getByRole('button', { name: 'Extensions Marketplace', exact: true }).click()
    await expect(market).toBeVisible()
    await market.getByLabel('Search extensions').fill('incompatible')
    await page.locator('.code-market-search').getByRole('button', { name: 'Search extensions', exact: true }).click()
    await market.locator('.code-market-row', { hasText: 'Incompatible Extension' }).click()
    await expect(market.locator('.code-market-detail')).toContainText('Incompatible Extension')
    await market.locator('.code-market-detail').getByRole('button', { name: 'Review install', exact: true }).click()
    await expect(review).toContainText('Workspace extension runtime',{timeout:40000})
    await review.getByRole('button',{name:'Confirm install',exact:true}).click()
    await expect(detail).toContainText('Installed · 1.0.0',{timeout:80000})
    await expect(detail.getByRole('button',{name:'Review install',exact:true})).toHaveCount(0)
    await expect(market.locator('.code-market-row',{hasText:'Incompatible Extension'}).first()).toHaveAttribute('data-installed','true')
  } finally {
    await closeApp(running)
    server.close()
    rmSync(parent, { recursive: true, force: true })
  }
})

test('extension discovery requires review; direct registry installation is refused', async () => {
  test.setTimeout(240_000)
  const parent = mkdtempSync(join(tmpdir(), 'sxclaw-market-review-'))
  const workspace = join(parent, 'review-workspace')
  mkdirSync(join(workspace, 'src'), { recursive: true })
  writeFileSync(join(workspace, 'package.json'), JSON.stringify({ name: 'review-workspace', version: '1.0.0', private: true }), 'utf8')
  writeFileSync(join(workspace, 'src', 'index.ts'), 'export const answer = 42\n', 'utf8')
  let searches = 0
  const server: Server = createServer((request, response) => {
    const url = new URL(request.url ?? '/', 'http://127.0.0.1')
    if (url.pathname === '/api/-/search') {
      searches += 1
      response.setHeader('content-type', 'application/json')
      response.end(JSON.stringify({
        totalSize: 1,
        extensions: [{
          namespace: 'sxclaw',
          name: 'fixture-developer-tools',
          version: '1.0.0',
          displayName: 'SXCLAW Developer Tools',
          description: 'Review-first discovery fixture.',
          downloadCount: 12,
          categories: ['Programming Languages'],
          timestamp: '2026-11-06T00:00:00Z',
          files: {}
        }]
      }))
      return
    }
    const detailReview = /^\/api\/([^/]+)\/([^/]+)(?:\/([^/]+))?$/u.exec(url.pathname)
    if (detailReview !== null) {
      const [, namespace, name] = detailReview
      response.setHeader('content-type', 'application/json')
      response.end(JSON.stringify({
        namespace, name, version: '1.0.0', displayName: 'SXCLAW Developer Tools',
        description: 'Review-first discovery fixture.', downloadCount: 12,
        averageRating: null, reviewCount: null, timestamp: '2026-11-06T00:00:00Z',
        categories: ['Programming Languages'], allVersions: { '1.0.0': url.toString() },
        repository: 'https://example.com/repository', files: {}
      }))
      return
    }
    response.statusCode = 404
    response.end('not found')
  })
  await new Promise<void>((resolveListen) => server.listen(0, '127.0.0.1', resolveListen))
  const address = server.address()
  if (address === null || typeof address === 'string') throw new Error('no loopback address')
  const running = await launchApp({ env: { OPENASSIST_OPENVSX_BASE: `http://127.0.0.1:${address.port}` } })
  try {
    const { page } = running
    await enterApp(page)
    await enterCode(page)
    await openFolder(page, workspace)
    await page.getByRole('button', { name: 'Extensions', exact: true }).click()
    await page.locator('.code-ext-search input').fill('developer tools')
    await page.locator('.code-ext-search').getByRole('button', { name: 'Search', exact: true }).click()
    const result = page.locator('.code-ext-card', { hasText: 'SXCLAW Developer Tools' })
    await expect(result).toBeVisible({ timeout: 30_000 })
    await expect(result.getByRole('button', { name: 'Review before install', exact: true })).toBeVisible()
    await expect(result.getByRole('button', { name: 'Install', exact: true })).toHaveCount(0)

    // The IPC boundary itself refuses a direct registry install: no download, no row.
    const direct = await page.evaluate(() => window.desktopApi.extensions.installFromRegistry({
      namespace: 'sxclaw', name: 'fixture-developer-tools', version: '1.0.0'
    }))
    expect(direct.ok).toBe(false)
    if (direct.ok) throw new Error('direct registry install unexpectedly succeeded')
    expect(direct.error.code).toBe('E-EXT-REVIEW-REQUIRED')
    await page.getByRole('button', { name: 'Review before install', exact: true }).click()
    const market = page.locator('.code-marketplace')
    await expect(market).toBeVisible({ timeout: 30_000 })
    await expect(market.locator('.code-market-detail')).toContainText('SXCLAW Developer Tools', { timeout: 30_000 })
    await expect(market.locator('.code-market-detail')).toContainText('Compatibility review')
    await expect(market.locator('.code-market-detail')).toContainText('Permission review')
    await expect(market.locator('.code-market-detail')).toContainText('Runtime activation')
    await expect(market.locator('.code-market-detail')).toContainText('Not reviewed')
  } finally {
    await closeApp(running)
    server.close()
    rmSync(parent, { recursive: true, force: true })
  }
})
