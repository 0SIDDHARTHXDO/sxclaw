/**
 * Session Q — deterministic 18,000-record catalog benchmark.
 * This is a scale fixture, not a claim about any live registry's inventory.
 */
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { createServer, type Server } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, test } from 'playwright/test'
import { closeApp, enterApp, enterCode, launchApp, openFolder } from './harness'

test('a 18,000-record catalog stays virtualized and search-responsive', async () => {
  test.setTimeout(300_000)
  const count = 18_000
  const entries = Array.from({ length: count }, (_, index) => ({
    namespace: 'scale',
    name: `ext-${String(index).padStart(5, '0')}`,
    displayName: `Scale Extension ${String(index).padStart(5, '0')}`,
    description: `Deterministic scale fixture ${index}`,
    version: '1.0.0',
    downloads: count - index
  }))
  let base = ''
  const server: Server = createServer((request, response) => {
    const url = new URL(request.url ?? '/', 'http://127.0.0.1')
    if (url.pathname === '/icon.svg') {
      response.setHeader('content-type', 'image/svg+xml')
      response.end('<svg xmlns="http://www.w3.org/2000/svg" width="160" height="40" viewBox="0 0 160 40"><rect width="160" height="40" fill="#76b5ab"/><text x="10" y="27" font-size="22">Extension</text></svg>')
      return
    }
    if (url.pathname !== '/api/-/search') { response.statusCode = 404; response.end('not found'); return }
    const query = (url.searchParams.get('query') ?? '').toLowerCase()
    const offset = Number(url.searchParams.get('offset') ?? '0')
    const size = Math.min(100, Number(url.searchParams.get('size') ?? '24'))
    const matches = entries.filter((entry) => query.length === 0 || `${entry.namespace}.${entry.name} ${entry.displayName}`.toLowerCase().includes(query))
    response.setHeader('content-type', 'application/json')
    response.end(JSON.stringify({
      totalSize: matches.length,
      extensions: matches.slice(offset, offset + size).map((entry) => ({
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
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  const address = server.address()
  if (address === null || typeof address === 'string') throw new Error('no loopback address')
  base = `http://127.0.0.1:${address.port}`
  const parent = mkdtempSync(join(tmpdir(), 'sxclaw-market-scale-'))
  const workspace = join(parent, 'scale-workspace')
  mkdirSync(join(workspace, 'src'), { recursive: true })
  writeFileSync(join(workspace, 'package.json'), JSON.stringify({ name: 'scale-workspace', version: '1.0.0', private: true }), 'utf8')
  writeFileSync(join(workspace, 'src', 'index.ts'), 'export const answer = 42\n', 'utf8')

  const running = await launchApp({ env: { OPENASSIST_OPENVSX_BASE: base } })
  const { app, page } = running
  const evidence: Record<string, unknown> = { dataset: count, note: 'deterministic scale fixture, not live inventory' }
  try {
    await enterApp(page)
    await enterCode(page)
    await openFolder(page, workspace)
    await page.getByRole('button', { name: 'Extensions', exact: true }).click()
    const openStart = Date.now()
    await page.getByRole('button', { name: 'Extensions Marketplace', exact: true }).click()
    const market = page.locator('.code-marketplace')
    await expect(market.locator('.code-market-row').first()).toBeVisible({ timeout: 40_000 })
    evidence.firstPaintMs = Date.now() - openStart
    await expect(market.locator('.code-market-results-head')).toContainText('18000 results')
    const initialRows = await market.locator('.code-market-row').count()
    evidence.initialDomRows = initialRows
    await expect.poll(() => market.locator('img.code-market-icon').first().evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth === 160)).toBe(true)
    await expect(market.locator('img.code-market-icon').first()).toHaveCSS('object-fit', 'contain')
    expect(initialRows).toBeLessThan(40)
    const unique = new Set(await market.locator('.code-market-row .code-market-row-main strong').allTextContents())
    expect(unique.size).toBe(initialRows)

    const search = market.getByLabel('Search extensions')
    const searchStart = Date.now()
    await search.fill('Scale Extension 17999')
    await market.locator('.code-market-search').getByRole('button', { name: 'Search extensions', exact: true }).click()
    await expect(market.locator('.code-market-results-head')).toContainText('1 result', { timeout: 30_000 })
    evidence.searchMs = Date.now() - searchStart
    await expect(market.locator('.code-market-row')).toHaveCount(1)
    await expect(market.locator('.code-market-row')).toContainText('Scale Extension 17999')
    evidence.searchRows = await market.locator('.code-market-row').count()

    await search.fill('')
    await market.locator('.code-market-search').getByRole('button', { name: 'Search extensions', exact: true }).click()
    await expect(market.locator('.code-market-results-head')).toContainText('18000 results', { timeout: 30_000 })
    const moreStart = Date.now()
    await market.getByRole('button', { name: 'Load more', exact: true }).click()
    await expect(market.getByRole('button', { name: 'Load more', exact: true })).toBeEnabled({ timeout: 30_000 })
    await expect(market.locator('.code-market-results-head')).toContainText('18000 results')
    evidence.loadMoreMs = Date.now() - moreStart
    evidence.domAfterMore = await market.locator('.code-market-row').count()
    expect(evidence.domAfterMore as number).toBeLessThan(60)
    // Cross the old 120-result ceiling through the real UI.
    for (let index = 0; index < 5; index++) {
      await market.getByRole('button', { name: 'Load more', exact: true }).click()
      await expect(market.getByRole('button', { name: 'Load more', exact: true })).toBeEnabled()
    }

    const scrollStart = Date.now()
    await market.locator('.code-market-list').evaluate((element) => { element.scrollTop = element.scrollHeight })
    await page.waitForTimeout(200)
    await expect(market.locator('.code-market-row').last()).toContainText('Scale Extension 00167')
    await page.screenshot({ path: join(process.cwd(), '.local', 'marketplace-18000.png') })
    evidence.scrollMs = Date.now() - scrollStart
    evidence.metrics = await app.evaluate(({ app }) => ({ rss: process.memoryUsage().rss, processes: app.getAppMetrics().length }))
    evidence.result = 'pass'
    mkdirSync(join(process.cwd(), 'docs', 'perf'), { recursive: true })
    writeFileSync(join(process.cwd(), 'docs', 'perf', 'session-q-marketplace.json'), `${JSON.stringify(evidence, null, 2)}\n`, 'utf8')
  } finally {
    await closeApp(running)
    server.close()
    rmSync(parent, { recursive: true, force: true })
  }
})

