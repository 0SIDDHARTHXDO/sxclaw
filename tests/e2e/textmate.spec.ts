/**
 * TextMate grammar activation E2E (Milestone 40).
 *
 * A loopback Open VSX server serves a real `.vsix` that contributes a new language plus
 * its TextMate grammar. The app installs it through the Extensions sidebar, opens a file
 * of that language, and the keyword span must be painted with the theme's keyword color —
 * proof that `vscode-textmate` parsed the contributed grammar and its scopes reached
 * Monaco. No stub tokenizer is involved.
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

const grammarVsix = (): Buffer =>
  buildZip([
    {
      name: 'extension/package.json',
      data: Buffer.from(JSON.stringify({
        name: 'sxlang',
        publisher: 'acme',
        version: '1.0.0',
        displayName: 'SX Language',
        description: 'A grammar-only declarative language package.',
        contributes: {
          languages: [{ id: 'sxlang', extensions: ['.sxlang'], aliases: ['SX Language'] }],
          grammars: [{ language: 'sxlang', scopeName: 'source.sxlang', path: './syntaxes/sxlang.tmLanguage.json' }]
        }
      }), 'utf8')
    },
    {
      name: 'extension/syntaxes/sxlang.tmLanguage.json',
      data: Buffer.from(JSON.stringify({
        scopeName: 'source.sxlang',
        patterns: [
          { match: '\\b(hola|adios)\\b', name: 'keyword.control.sxlang' },
          { begin: '"', end: '"', name: 'string.quoted.double.sxlang' },
          { match: '//.*$', name: 'comment.line.double-slash.sxlang' }
        ]
      }), 'utf8')
    }
  ])

test('a contributed TextMate grammar colorizes its language in the real editor', async () => {
  test.setTimeout(240_000)
  const vsix = grammarVsix()
  const sha = createHash('sha256').update(vsix).digest('hex')
  let base = ''
  const server: Server = createServer((request, response) => {
    if (request.url?.startsWith('/api/-/search') === true) {
      response.setHeader('content-type', 'application/json')
      response.end(JSON.stringify({
        extensions: [{
          namespace: 'acme',
          name: 'sxlang',
          version: '1.0.0',
          displayName: 'SX Language',
          description: 'A grammar-only declarative language package.',
          downloadCount: 3,
          files: {}
        }]
      }))
      return
    }
    const versionMatch = /^\/api\/acme\/sxlang\/([A-Za-z0-9._+-]+)$/u.exec(request.url ?? '')
    if (versionMatch !== null) {
      response.setHeader('content-type', 'application/json')
      response.end(JSON.stringify({
        namespace: 'acme', name: 'sxlang', version: versionMatch[1],
        displayName: 'SX Language', description: 'Adds an SX TextMate grammar.',
        downloadCount: 3, averageRating: null, reviewCount: null, timestamp: '2026-11-06T00:00:00Z',
        categories: ['Programming Languages'], allVersions: { [versionMatch[1]]: `${base}/api/acme/sxlang/${versionMatch[1]}` },
        repository: 'https://example.com/repository',
        files: { download: `${base}/sxlang-1.0.0.vsix`, sha256: sha }
      }))
      return
    }
    if (request.url === '/sxlang-1.0.0.vsix') {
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

  const workspace = mkdtempSync(join(tmpdir(), 'sxclaw-tm-workspace-'))
  writeFileSync(join(workspace, 'package.json'), JSON.stringify({ name: 'tm-fixture', version: '1.0.0', private: true }), 'utf8')
  writeFileSync(join(workspace, 'demo.sxlang'), 'hola "world" // note\n', 'utf8')

  const running = await launchApp({ env: { OPENASSIST_OPENVSX_BASE: base } })
  const { page } = running
  page.on('console', (message) => { if (message.type() === 'warning' || message.type() === 'error') console.log('PAGE', message.type(), message.text()) })
  try {
    await enterApp(page)
    await enterCode(page)
    await openFolder(page, workspace)

    if (!(await page.locator('.code-extensions').isVisible().catch(() => false))) {
      await page.getByRole('button', { name: 'Extensions', exact: true }).click()
    }
    await expect(page.locator('.code-extensions')).toBeVisible()
    await page.getByLabel('Search extensions').fill('sxlang')
    await page.locator('.code-ext-search').getByRole('button', { name: 'Search', exact: true }).click()
    await expect(page.getByText('SX Language', { exact: true })).toBeVisible({ timeout: 20_000 })
    await page.locator('.code-ext-card', { hasText: 'sxlang' }).getByRole('button', { name: 'Review before install', exact: true }).click()
    const market = page.locator('.code-marketplace')
    await expect(market.locator('.code-market-detail')).toContainText('SX Language', { timeout: 30_000 })
    await market.locator('.code-market-detail').getByRole('button', { name: 'Review install', exact: true }).click()
    const review = market.locator('.code-market-review')
    await expect(review).toBeVisible({ timeout: 40_000 })
    await review.getByRole('button', { name: 'Confirm install', exact: true }).click()
    await expect(market.getByText(/Installed acme\.sxlang@1\.0\.0/u)).toBeVisible({ timeout: 40_000 })
    await market.getByRole('button', { name: 'Close marketplace', exact: true }).click()
    const installed = page.locator('.code-ext-card', { hasText: 'SX Language' }).first()
    await expect(installed).toHaveAttribute('data-enabled', 'true', { timeout: 30_000 })
    // The card states the activated grammar, not just the language.
    await expect(installed.getByText('Grammars: 1', { exact: true })).toBeVisible()

    await page.getByRole('button', { name: 'Explorer', exact: true }).click()
    await page.locator('.code-tree').getByText('demo.sxlang', { exact: true }).click()
    await expect(page.locator('.code-monaco-host .monaco-editor')).toBeVisible({ timeout: 25_000 })
    await expect(page.locator('.code-file-lang')).toHaveText('sxlang', { timeout: 15_000 })

    // Poll the rendered spans until the grammar chunk has loaded and re-tokenized the
    // model; the keyword must end up with the theme's keyword color (#5b9bf0).
    await expect
      .poll(async () => page.evaluate(() => {
        const spans = [...document.querySelectorAll('.view-line span')]
        const colorOf = (text: string): string | null => {
          const span = spans.find((candidate) => candidate.textContent === text)
          return span === undefined ? null : getComputedStyle(span).color
        }
        return { keyword: colorOf('hola'), string: colorOf('"world"') }
      }), { timeout: 30_000, intervals: [250, 500, 1_000] })
      .toMatchObject({ keyword: 'rgb(91, 155, 240)', string: 'rgb(79, 179, 168)' })
    await page.screenshot({ path: join(process.cwd(), '.utim_tmp', 'shots', 'm40-textmate.png') })
  } finally {
    await closeApp(running)
    server.close()
    rmSync(workspace, { recursive: true, force: true })
  }
})
