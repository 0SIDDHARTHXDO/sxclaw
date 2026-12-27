/**
 * Session G acceptance — context-aware AI coding in the real app.
 *
 * A deterministic local OpenAI-compatible provider (the app's own BYOK stack)
 * scripts answers and structured file proposals. Every journey uses production
 * paths: real editor selections, real MAIN-side context collection, the real
 * patch engine, real workspace SQLite state and the real task runner. The model
 * is a fixture; that is exactly what "no live key" allows — it never fabricates
 * app-side behaviour.
 */

import { createServer, type Server, type IncomingMessage, type ServerResponse } from 'node:http'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, dirname, join, resolve } from 'node:path'
import { expect, test, type Page } from 'playwright/test'
import { closeApp, enterApp, enterCode, launchApp, openFolder } from './harness'
import { captureView, stabilize } from './visual-capture'
import { codeAIContextRequestSchema } from '../../packages/shared-contracts/src/code-ai'

const sseChunk = (content: string): string =>
  `data: ${JSON.stringify({ choices: [{ delta: { content } }] })}\n\n`

interface CapturedRequest {
  readonly model: string
  readonly lastUser: string
}

const proposalJson = (files: Array<{ path: string; action: 'create' | 'modify' | 'delete'; content?: string }>, summary = 'AI proposal'): string =>
  JSON.stringify({ summary, files })

const moneyModule = `exports.integer = (value) => {
  if (!Number.isSafeInteger(value) || value < 0) throw new RangeError('Expected non-negative integer');
  return value;
};
`
const pricingModule = `const { integer } = require('./money.cjs');
exports.quote = (items, discount = 0, taxRate = 0) => {
  if (discount < 0 || discount > 100 || !Number.isFinite(discount)) throw new RangeError('discount');
  if (taxRate < 0 || taxRate > 100 || !Number.isFinite(taxRate)) throw new RangeError('tax');
  const subtotal = integer(items.reduce((sum, row) => sum + integer(row.price) * integer(row.qty), 0));
  const saved = Math.round(subtotal * discount / 100);
  const tax = Math.round((subtotal - saved) * taxRate / 100);
  return { subtotal, saved, tax, total: integer(subtotal - saved + tax) };
};
`
const pricingTests = `const { test } = require('node:test');
const assert = require('node:assert/strict');
const { quote } = require('./src/pricing.cjs');
test('integer cents, discount before tax', () => assert.deepEqual(quote([{ price: 1299, qty: 2 }, { price: 501, qty: 1 }], 10, 18), { subtotal: 3099, saved: 310, tax: 502, total: 3291 }));
test('empty cart', () => assert.equal(quote([]).total, 0));
test('full discount', () => assert.equal(quote([{ price: 999, qty: 1 }], 100, 18).total, 0));
test('cent rounding', () => assert.equal(quote([{ price: 101, qty: 1 }], 0, 5).total, 106));
for (const value of [-1, 1.5, NaN, Infinity, Number.MAX_SAFE_INTEGER + 1]) {
  test('invalid price ' + value, () => assert.throws(() => quote([{ price: value, qty: 1 }]), RangeError));
}
test('invalid quantity', () => assert.throws(() => quote([{ price: 100, qty: -1 }]), RangeError));
test('invalid discount', () => assert.throws(() => quote([], 101), RangeError));
test('invalid tax', () => assert.throws(() => quote([], 0, NaN), RangeError));
test('overflow', () => assert.throws(() => quote([{ price: Number.MAX_SAFE_INTEGER, qty: 2 }]), RangeError));
`

const handle = (request: IncomingMessage, response: ServerResponse, requests: CapturedRequest[], onRequest?: (message: string) => void, holdStream?: () => boolean): void => {
  if ((request.method ?? 'GET') === 'GET' && (request.url ?? '').includes('/models')) {
    response.writeHead(200, { 'content-type': 'application/json' })
    response.end(JSON.stringify({
      data: [{ id: 'fixture-ai', name: 'fixture-ai', context_window: 32_768, capabilities: ['streaming'] }]
    }))
    return
  }
  let body = ''
  request.on('data', (chunk) => { body += chunk.toString('utf8') })
  request.on('end', () => {
    let lastUser = ''
    try {
      const parsed = JSON.parse(body) as { model?: unknown; messages?: Array<{ role?: unknown; content?: unknown }> }
      const messages = Array.isArray(parsed.messages) ? parsed.messages : []
      const last = messages.at(-1)
      lastUser = typeof last?.content === 'string' ? last.content : ''
      requests.push({ model: String(parsed.model ?? ''), lastUser })
    } catch {
      lastUser = ''
    }
    response.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache', connection: 'keep-alive' })
    onRequest?.(lastUser)
    let reply: string
    if (lastUser.includes('SXCLAW_CHECKOUT_REFACTOR')) {
      reply = ['```json', proposalJson([
        { path: 'src/pricing.cjs', action: 'modify', content: pricingModule },
        { path: 'src/money.cjs', action: 'create', content: moneyModule },
        { path: 'src/legacy.cjs', action: 'delete' }
      ], 'Validate checkout amounts and replace the legacy calculator'), '```'].join('\n')
    } else if (lastUser.includes('SXCLAW_HUNKS_THREE')) {
      reply = ['```json', proposalJson([
        {
          path: 'src/app.ts',
          action: 'modify',
          content: [
            '// SXCLAW_HUNKS_THREE',
            'export const a = 10',
            "export const keep1 = 'same'",
            'export const b = 20',
            "export const keep2 = 'same'",
            'export const c = 30',
            ''
          ].join('\n')
        }
      ], 'Three independent edits'), '```'].join('\n')
    } else if (lastUser.includes('SXCLAW_STREAM_CREATE')) {
      reply = proposalJson([{ path:'src/palette.ts', action:'create', content:'export const charcoal = "#242424"\nexport const menu = "#202020"\n' }])
    } else if (lastUser.includes('SXCLAW_INLINE_REPLACE')) {
      reply = ['```json', proposalJson([
        { path: 'src/app.ts', action: 'modify', content: 'const answer = 42\nexport const main = () => answer\nexport const aiAdded = true\n' }
      ], 'Inline preview change'), '```'].join('\n')
    } else if (lastUser.includes('SXCLAW_PROPOSAL_MULTI')) {
      reply = ['```json', proposalJson([
        { path: 'src/a.ts', action: 'modify', content: 'export const a = 2\n' },
        { path: 'src/b.ts', action: 'modify', content: 'export const b = 2\n' }
      ], 'Update both modules'), '```'].join('\n')
    } else if (lastUser.includes('SXCLAW_PROPOSAL_SYMLINK')) {
      reply = ['```json', proposalJson([{ path: 'link/escape.ts', action: 'modify', content: 'pwned\n' }], 'Escape attempt'), '```'].join('\n')
    } else if (lastUser.includes('SXCLAW_PROPOSAL_TRAVERSAL')) {
      reply = ['```json', proposalJson([{ path: '../escape.ts', action: 'modify', content: 'pwned\n' }], 'Traversal attempt'), '```'].join('\n')
    } else if (lastUser.includes('Fix it') || lastUser.includes('Fix code') || lastUser.includes('Find and fix')) {
      reply = ['```json', proposalJson([{ path: 'src/app.ts', action: 'modify', content: 'const answer = 42 // fixed by AI\n' }], 'Fix the answer'), '```'].join('\n')
    } else if (lastUser.includes('Review the attached file')) {
      reply = 'DEFAULT ANSWER\n' + Array.from({length:90}, (_, i) => 'Review line ' + (i + 1)).join('\n')
    } else if (lastUser.includes('Use the second provider')) {
      reply = 'SECOND PROVIDER ANSWER'
    } else if (lastUser.includes('SyntaxError: build exploded')) {
      reply = 'The build failed because `build.js` throws `SyntaxError: build exploded`; the smallest safe fix is to correct that line.'
    } else if (lastUser.includes('const answer = 41')) {
      reply = 'EXPLAINED: the selected line assigns 41 to the answer constant.'
    } else {
      reply = 'DEFAULT ANSWER'
    }
    if (lastUser.includes('SXCLAW_INLINE_REPLACE') || lastUser.includes('SXCLAW_STREAM_CREATE')) {
      const pieces = reply.match(/[\s\S]{1,28}/gu) ?? []
      const interval = setInterval(() => {
        // Keep the final SSE packet pending until the test has observed the
        // transient Monaco view zone. Slow machines can otherwise skip the
        // entire streaming phase between two Playwright visibility polls.
        if (pieces.length === 1 && holdStream?.()) return
        const part = pieces.shift()
        if (part === undefined) { clearInterval(interval); response.end('data: [DONE]\n\n'); return }
        response.write(sseChunk(part))
      }, 220)
      response.on('close', () => clearInterval(interval))
      return
    }
    for (const part of reply.match(/[\s\S]{1,60}/gu) ?? []) response.write(sseChunk(part))
    response.end('data: [DONE]\n\n')
  })
}

interface FixtureProvider {
  readonly baseUrl: string
  readonly requests: readonly CapturedRequest[]
  readonly close: () => void
}

const startFixtureProvider = (onRequest?: (message: string) => void, holdStream?: () => boolean): Promise<FixtureProvider> =>
  new Promise((resolve) => {
    const requests: CapturedRequest[] = []
    const server: Server = createServer((request, response) => handle(request, response, requests, onRequest, holdStream))
    server.listen(0, '127.0.0.1', () => {
      const address = server.address()
      if (address === null || typeof address === 'string') throw new Error('no loopback address')
      resolve({
        baseUrl: `http://127.0.0.1:${address.port}/v1`,
        requests,
        close: () => server.close()
      })
    })
  })

const configureProvider = async (page: Page, baseUrl: string): Promise<void> => {
  const created = await page.evaluate(async (url: string) => {
    const api = window.desktopApi.providers
    const result = await api.create({ kind: 'local', label: 'AI fixture', baseUrl: url, defaultModel: 'fixture-ai' })
    if (!result.ok) return { ok: false as const, error: result.error }
    await api.update({ id: result.data.id, defaultModel: 'fixture-ai', enabled: true })
    const verified = await api.verifyModel({ id: result.data.id, model: 'fixture-ai' })
    if (!verified.ok) return { ok: false as const, error: verified.error }
    await api.setDefaultModel({ id: result.data.id, model: 'fixture-ai' })
    return { ok: true as const }
  }, baseUrl)
  if (!created.ok) throw new Error(`provider setup failed: ${JSON.stringify(created.error)}`)
}

interface WorkspaceFixture {
  readonly root: string
  readonly cleanup: () => void
}

const makeWorkspace = (name: string, options: { marker?: string; build?: boolean; tests?: boolean } = {}): WorkspaceFixture => {
  const parent = mkdtempSync(join(tmpdir(), `sxclaw-ai-${name}-`))
  const root = join(parent, name)
  mkdirSync(join(root, 'src'), { recursive: true })
  writeFileSync(join(root, 'package.json'), JSON.stringify({
    name,
    version: '1.0.0',
    private: true,
    scripts: {
      ...(options.build === true ? { build: 'node build.js' } : {}),
      ...(options.tests === true ? { test: 'node test.js' } : {})
    }
  }, null, 2), 'utf8')
  const marker = options.marker === undefined ? '' : ` // ${options.marker}\n`
  writeFileSync(join(root, 'src', 'app.ts'), `${marker}const answer = 41\nexport const main = () => answer\n`, 'utf8')
  writeFileSync(join(root, 'src', 'a.ts'), 'export const a = 1\n', 'utf8')
  writeFileSync(join(root, 'src', 'b.ts'), 'export const b = 1\n', 'utf8')
  if (options.build === true) {
    writeFileSync(join(root, 'build.js'), 'console.error("SyntaxError: build exploded")\nprocess.exit(1)\n', 'utf8')
  }
  if (options.tests === true) {
    writeFileSync(join(root, 'test.js'), 'console.log("TAP version 13\\n1..1\\nok 1 fixture test ran")\n', 'utf8')
  }
  return { root, cleanup: () => {
    const target = resolve(parent)
    if (dirname(target) !== resolve(tmpdir()) || !basename(target).startsWith('sxclaw-ai-')) throw new Error('Invalid fixture cleanup path')
    // Windows can retain task/file-watcher handles briefly after app shutdown.
    // Retry only the owned disposable fixture; persistent locks still fail.
    rmSync(target, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 })
  } }
}

const openSelection = async (page: Page): Promise<void> => {
  const appFile = page.locator('.code-tree').getByText('app.ts', { exact: true })
  if (!(await appFile.isVisible().catch(() => false))) {
    await page.locator('.code-tree').getByText('src', { exact: true }).click()
  }
  await appFile.click()
  const editor = page.locator('.code-monaco-host .monaco-editor').first()
  await editor.waitFor({ state: 'visible', timeout: 25_000 })
  await page.locator('.code-monaco-host .view-line').nth(0).click()
  await page.keyboard.press('Shift+ArrowDown')
  await page.keyboard.press('Control+I')
  await expect(page.locator('.code-inline-edit')).toBeVisible()
}

const runReviewedAction = async (page: Page): Promise<void> => {
  const review = page.locator('.code-ai-review')
  await expect(review).toBeVisible({ timeout: 30_000 })
  await review.getByTestId('ai-run-action').click()
}

const openChanges = async (page: Page): Promise<void> => {
  await page.keyboard.press('Control+Shift+C')
  await expect(page.locator('.code-changes-overlay')).toBeVisible({ timeout: 30_000 })
}

// Explicitly attach every existing target. A provider must not modify files it
// never received, even when a scripted fixture knows their contents in advance.
const proposeWithFiles = async (page: Page, message: string, paths: string[]) => {
  const models = await page.evaluate(() => window.desktopApi.codechat.listModels())
  if (!models.ok || !models.data.defaultRef) throw new Error('No fixture model configured')
  const modelRef = models.data.defaultRef
  const context = codeAIContextRequestSchema.parse({ message, modelRef, mentions: paths })
  const disclosure = await page.evaluate(input => window.desktopApi.codeai.context(input), context)
  if (!disclosure.ok) throw new Error(disclosure.error.message)
  expect(disclosure.data.items.map(item => item.path)).toEqual(expect.arrayContaining(paths))
  const result = await page.evaluate(input => window.desktopApi.codeai.runAction(input), {
    action: 'fix' as const, modelRef, context, contextFingerprint: disclosure.data.fingerprint
  })
  if (!result.ok || result.data.kind !== 'proposal') throw new Error(JSON.stringify(result))
  return result.data
}

test('developer edits made while the provider responds survive review and apply', async ({}, info) => {
  test.setTimeout(180_000)
  const workspace = makeWorkspace('inflight-edit')
  const edited = 'const answer = 99 // developer edit during provider response\n'
  const provider = await startFixtureProvider(message => {
    if (message.includes('Fix it')) writeFileSync(join(workspace.root, 'src/app.ts'), edited)
  })
  const running = await launchApp()
  try {
    await enterApp(running.page)
    await configureProvider(running.page, provider.baseUrl)
    await enterCode(running.page)
    await openFolder(running.page, workspace.root)
    const trust = running.page.locator('.trust-bar-state')
    if (await trust.getAttribute('data-trust') !== 'trusted') await trust.click()
    await expect(trust).toHaveAttribute('data-trust', 'trusted')
    const proposal = await proposeWithFiles(running.page, 'Fix it', ['src/app.ts'])
    expect(proposal.issues).toEqual(expect.arrayContaining([expect.objectContaining({ code: 'conflict', path: 'src/app.ts' })]))
    await openChanges(running.page)
    await expect(running.page.locator('.code-changes-overlay')).toContainText('changed on disk')
    const applied = await running.page.evaluate(patchId => window.desktopApi.codepatch.apply({ patchId, dirtyPaths: [] }), proposal.patchId)
    await info.attach('conflicted-apply', { body: JSON.stringify(applied), contentType: 'application/json' })
    expect(applied.ok).toBe(true)
    if (!applied.ok) throw new Error(applied.error.message)
    expect(applied.data.appliedPaths).toEqual([])
    expect(applied.data.issues).toEqual(expect.arrayContaining([expect.objectContaining({ code: 'conflict' })]))
    expect(readFileSync(join(workspace.root, 'src/app.ts'), 'utf8')).toBe(edited)
    await running.page.screenshot({ path: info.outputPath('inflight-edit-preserved.png') })
  } finally {
    await closeApp(running)
    provider.close()
    workspace.cleanup()
  }
})

/**
 * A proposal is never auto-displayed; wait for it, then explicitly open review.
 * The proposal's id is captured BEFORE the overlay opens, because the floating
 * card is intentionally hidden while Changes is visible.
 */
const openProposalForReview = async (page: Page): Promise<string | null> => {
  const card = page.locator('.code-ai-action-card[data-state="proposal"]').first()
  await expect(card).toBeVisible({ timeout: 60_000 })
  const patchId = await card.getAttribute('data-patch-id')
  await openChanges(page)
  return patchId
}

test('explain selection sends the real selection to the provider and shows the answer', async () => {
  test.setTimeout(240_000)
  const provider = await startFixtureProvider()
  const workspace = makeWorkspace('explain')
  const running = await launchApp()
  const { page } = running
  try {
    await enterApp(page)
    await configureProvider(page, provider.baseUrl)
    await enterCode(page)
    await openFolder(page, workspace.root)
    await openSelection(page)
    await page.locator('.code-inline-edit-action', { hasText: 'Explain selection' }).click()
    const review = page.locator('.code-ai-review')
    await expect(review).toBeVisible({ timeout: 30_000 })
    await expect(review.locator('.code-ai-context-item', { hasText: 'selection src/app.ts:1-2' })).toBeVisible()
    await runReviewedAction(page)
    const answer = page.locator('.code-ai-action-card[data-state="answer"]')
    await expect(answer).toContainText('EXPLAINED: the selected line assigns 41', { timeout: 60_000 })
    await expect(answer).toContainText('Context: ')
    const captured = provider.requests.at(-1)
    expect(captured?.lastUser).toContain('const answer = 41')
    expect(captured?.lastUser).toContain('--- context: selection')
    await page.screenshot({ timeout: 90_000, path: join(process.cwd(), '.utim_tmp', 'shots', 'ai-session-g', '01-explain-selection.png') })
  } finally {
    await closeApp(running)
    provider.close()
    workspace.cleanup()
  }
})

test('AI chat reviews the same exact context before streaming a real reply', async () => {
  test.setTimeout(240_000)
  const provider = await startFixtureProvider()
  const workspace = makeWorkspace('chat')
  const running = await launchApp()
  const { page } = running
  try {
    await enterApp(page)
    await configureProvider(page, provider.baseUrl)
    await enterCode(page)
    await openFolder(page, workspace.root)
    await openSelection(page)
    await page.locator('.code-inline-edit').press('Escape')
    if (!(await page.locator('.code-ai-dock').isVisible())) await page.getByRole('button', { name: 'Toggle AI dock', exact: true }).click()
    const input = page.locator('.code-ai-input')
    await expect(input).toBeVisible({ timeout: 20_000 })
    // Context review is optional; attach exactly the selected snapshot first.
    // Merely opening the dock must not attach the active editor implicitly.
    const dock = page.locator('.code-ai-dock')
    await expect(dock.locator('.code-ai-chip')).toHaveCount(0)
    await dock.getByText('Attach context', { exact: true }).click()
    // A manual snapshot contains the actual selection (not expanded file lines).
    await page.locator('.code-monaco-host .view-line').nth(0).click()
    await page.keyboard.press('Control+Home')
    await page.keyboard.press('Shift+ArrowDown')
    await dock.getByRole('button', { name: '@selection', exact: true }).click()
    await expect(dock.locator('.code-ai-chip')).toContainText('src/app.ts (2 lines)')
    const requestsBeforeReview = provider.requests.length
    await input.fill('How does this code work?')
    await dock.getByRole('button', { name: 'Review context', exact: true }).click()
    const review = dock.locator('.code-ai-review')
    await expect(review).toBeVisible({ timeout: 30_000 })
    const selectedContext = review.locator('.code-ai-context-item[data-kind="selection"]')
    await expect(selectedContext).toHaveCount(1)
    await expect(selectedContext).toContainText('src/app.ts (2 lines)')
    await selectedContext.locator('summary').click()
    await expect(selectedContext.locator('.code-ai-context-body')).toContainText('const answer = 41')
    expect(provider.requests).toHaveLength(requestsBeforeReview)
    await review.getByTestId('ai-run-action').click()
    await expect(page.locator('.code-ai-message[data-role="assistant"]').last()).toContainText('EXPLAINED: the selected line assigns 41', { timeout: 60_000 })
    // Grounded activity: model, the exact attached context, the real provider
    // request and its completion — all from MAIN's event stream.
    const activity = page.locator('.code-ai-activity')
    await expect(activity.locator('.code-ai-activity-row[data-kind="model"]')).toBeVisible()
    await expect(activity.locator('.code-ai-activity-row[data-kind="context"]', { hasText: 'selection: src/app.ts' })).toBeVisible()
    await expect(activity.locator('.code-ai-activity-row[data-kind="request"]')).toBeVisible()
    await expect(activity.locator('.code-ai-activity-row[data-kind="complete"]')).toBeVisible({ timeout: 60_000 })
    const captured = provider.requests.at(-1)
    expect(captured?.lastUser).toContain('How does this code work?')
    expect(captured?.lastUser).toContain('const answer = 41')
  } finally {
    await closeApp(running)
    provider.close()
    workspace.cleanup()
  }
})

test('AI file attachment sends the latest unsaved buffer and refreshes a reattached snapshot', async () => {
  test.setTimeout(240_000)
  const provider = await startFixtureProvider()
  const workspace = makeWorkspace('unsaved-context')
  const running = await launchApp()
  const { page } = running
  try {
    await enterApp(page)
    await configureProvider(page, provider.baseUrl)
    await enterCode(page)
    await openFolder(page, workspace.root)
    await page.locator('.code-tree').getByText('src', { exact: true }).click()
    await page.locator('.code-tree').getByText('app.ts', { exact: true }).click()
    const editor = page.locator('.code-monaco-host .monaco-editor')
    await expect(editor).toBeVisible({ timeout: 25_000 })
    if (!(await page.locator('.code-ai-dock').isVisible())) await page.getByRole('button', { name: 'Toggle AI dock', exact: true }).click()
    const dock = page.locator('.code-ai-dock')
    await dock.getByText('Attach context', { exact: true }).click()
    for (const marker of ['UNSAVED_FIRST', 'UNSAVED_LATEST']) {
      await editor.click()
      await page.keyboard.press('Control+A')
      await page.keyboard.type(`export const marker = "${marker}"\n`)
      await dock.getByRole('button', { name: '@file', exact: true }).click()
      await dock.getByRole('group', { name: 'Attach an open file' }).getByRole('button', { name: 'src/app.ts', exact: true }).click()
    }
    await expect(dock.locator('.code-ai-chip')).toHaveCount(1)
    expect(readFileSync(join(workspace.root, 'src/app.ts'), 'utf8')).not.toContain('UNSAVED_LATEST')
    await dock.locator('.code-ai-input').fill('Review the attached file')
    await dock.getByRole('button', { name: 'Review context', exact: true }).click()
    const review = dock.locator('.code-ai-review')
    await expect(review).toBeVisible()
    const file = review.locator('.code-ai-context-item[data-kind="file"]')
    await file.locator('summary').click()
    await expect(file.locator('pre')).toContainText('UNSAVED_LATEST')
    await expect(file.locator('pre')).not.toContainText('UNSAVED_FIRST')
    await review.getByTestId('ai-run-action').click()
    await expect.poll(() => provider.requests.at(-1)?.lastUser).toContain('UNSAVED_LATEST')
    expect(provider.requests.at(-1)?.lastUser).not.toContain('UNSAVED_FIRST')
    await expect(dock.locator('.code-ai-message[data-role="assistant"]').last()).toContainText('DEFAULT ANSWER')
    const reply = dock.locator('.code-ai-message[data-role="assistant"]').last()
    // Round-trip through the OS clipboard, restoring all original formats afterwards.
    const log = dock.locator('.code-ai-transcript')
    await expect.poll(() => log.evaluate(node => node.scrollHeight - node.clientHeight)).toBeGreaterThan(200)
    await log.evaluate(node => {node.scrollTop = 0})
    await expect.poll(() => log.evaluate(node => node.scrollTop)).toBe(0)
    await log.evaluate(node => {node.scrollTop = node.scrollHeight})
    await expect.poll(() => log.evaluate(node => node.scrollHeight - node.clientHeight - node.scrollTop)).toBeLessThan(2)
    const saved = await running.app.evaluateHandle(async ({clipboard, ClipboardItem}) => {
      const original = await clipboard.read()
      return Promise.all(original.map(async item => {
        const entries = await Promise.all(item.types.map(async type => [type, await item.getType(type)] as const))
        return new ClipboardItem(Object.fromEntries(entries))
      }))
    })
    try {
      await reply.getByRole('button', {name:'Copy', exact:true}).first().click()
      await expect(reply.getByRole('button', {name:'Copied', exact:true}).first()).toBeVisible()
      expect(await running.app.evaluate(({clipboard}) => clipboard.readText())).toContain('DEFAULT ANSWER')
    } finally {
      await running.app.evaluate(async ({clipboard}, data) => {
        if (data.length) await clipboard.write(data)
        else clipboard.clear()
      }, saved)
      await saved.dispose()
    }
    await dock.getByRole('button', {name:'Mode', exact:true}).click()
    const modes = page.getByRole('listbox').last()
    await expect(modes.getByRole('option')).toHaveCount(3)
    await modes.getByRole('option', {name:'Code',exact:true}).click()
    const conversation = dock.getByRole('region', {name:'Conversation',exact:true})
    await expect(conversation).toBeVisible()
    expect(await conversation.evaluate(node => node.clientHeight)).toBeGreaterThan(100)
    expect(['auto', 'scroll']).toContain(await conversation.evaluate(node => getComputedStyle(node).overflowY))
    await page.screenshot({ path: test.info().outputPath('unsaved-ai-context.png') })
  } finally {
    await closeApp(running)
    provider.close()
    workspace.cleanup()
  }
})

test('a custom-model provider configured outside CODE appears in IDE chat and receives the selected request', async () => {
  test.setTimeout(300_000)
  const first = await startFixtureProvider()
  const second = await startFixtureProvider()
  const workspace = makeWorkspace('provider-switch')
  mkdirSync(join(process.cwd(), '.utim_tmp', 'shots', 'session-l'), { recursive: true })
  const running = await launchApp()
  const { page } = running
  try {
    await enterApp(page)
    await configureProvider(page, first.baseUrl)
    const secondSetup = await page.evaluate(async (baseUrl: string) => {
      const api = window.desktopApi.providers
      const created = await api.create({
        kind: 'local',
        label: 'Fixture Two',
        baseUrl,
        defaultModel: 'fixture-ai-2'
      })
      if (!created.ok) return created
      return await api.verifyModel({ id: created.data.id, model: 'fixture-ai-2' })
    }, second.baseUrl)
    expect(secondSetup.ok).toBe(true)

    await enterCode(page)
    await openFolder(page, workspace.root)
    await openSelection(page)
    await page.locator('.code-inline-edit').press('Escape')
    await page.getByRole('button', { name: 'Toggle AI dock', exact: true }).click()
    const modelButton = page.locator('.code-ai-dock').getByRole('button', { name: 'Switch model', exact: true })
    await expect(modelButton).toBeVisible({ timeout: 20_000 })
    await modelButton.click()
    const menu = page.getByRole('listbox', { name: 'Switch model', exact: true })
    const secondModel = menu.getByRole('group', { name: 'Fixture Two', exact: true }).getByRole('option', { name: 'fixture-ai-2 Local', exact: true })
    await expect(secondModel).toBeVisible({ timeout: 20_000 })
    await secondModel.click()
    await expect(menu).toHaveCount(0)
    await expect(modelButton).toBeFocused()
    await expect(modelButton).toContainText('Fixture Two · fixture-ai-2')
    await expect(page.locator('select')).toHaveCount(0)
    await page.screenshot({ timeout: 90_000, path: join(process.cwd(), '.utim_tmp', 'shots', 'session-l', '03-shared-model-selector.png') })

    const firstBefore = first.requests.length
    const secondBefore = second.requests.length
    await page.locator('.code-ai-input').fill('Use the second provider')
    await page.getByRole('button', { name: 'Send message', exact: true }).click()
    await expect(page.locator('.code-ai-review')).toHaveCount(0)
    await expect(page.locator('.code-ai-message[data-role="assistant"]').last()).toContainText('SECOND PROVIDER ANSWER', { timeout: 60_000 })
    await expect(page.locator('.code-ai-review')).toHaveCount(0)
    expect(second.requests.length).toBeGreaterThan(secondBefore)
    expect(first.requests.length).toBe(firstBefore)
    expect(second.requests.at(-1)?.lastUser).toContain('Use the second provider')
    expect(second.requests.at(-1)?.lastUser).not.toContain('--- context:')
    expect(second.requests.at(-1)?.lastUser).not.toContain('const answer = 41')
  } finally {
    await closeApp(running)
    first.close()
    second.close()
    workspace.cleanup()
  }
})

test('fix code proposes a reviewable patch; accepting writes exactly the approved file', async () => {
  test.setTimeout(240_000)
  const provider = await startFixtureProvider()
  const workspace = makeWorkspace('fix')
  const running = await launchApp()
  const { page } = running
  try {
    await enterApp(page)
    await configureProvider(page, provider.baseUrl)
    await enterCode(page)
    await openFolder(page, workspace.root)
    await openSelection(page)
    await page.locator('.code-inline-edit-action', { hasText: 'Fix code' }).click()
    await runReviewedAction(page)
    await openProposalForReview(page)
    const changes = page.locator('.code-changes-overlay')
    await expect(changes.locator('.code-changes-file-row', { hasText: 'src/app.ts' })).toBeVisible()
    await changes.getByRole('button', { name: 'Accept file' }).click()
    await page.keyboard.press('Escape')
    await expect(page.locator('.code-ai-floating .code-ai-action-card[data-state="proposal"]')).toContainText('src/app.ts', { timeout: 20_000 })
    expect(readFileSync(join(workspace.root, 'src', 'app.ts'), 'utf8')).toContain('fixed by AI')
    await page.screenshot({ timeout: 90_000, path: join(process.cwd(), '.utim_tmp', 'shots', 'ai-session-g', '02-fix-accepted.png') })
  } finally {
    await closeApp(running)
    provider.close()
    workspace.cleanup()
  }
})

test('a streamed new file opens inside the center editor and becomes an editable file after acceptance', async () => {
  test.setTimeout(180_000)
  const provider = await startFixtureProvider()
  const workspace = makeWorkspace('new-inline', { marker: 'SXCLAW_STREAM_CREATE' })
  const running = await launchApp()
  try {
    const { page } = running
    await enterApp(page)
    await configureProvider(page, provider.baseUrl)
    await enterCode(page)
    await openFolder(page, workspace.root)
    if (!await page.locator('.code-ai-sidebar').isVisible()) await page.getByRole('button', {name:'Toggle AI dock'}).click()
    await openSelection(page)
    await page.locator('.code-inline-edit-action', { hasText: 'Fix code' }).click()
    await runReviewedAction(page)
    const file = page.locator('.code-editor-column .sx-new-file')
    await expect(file.locator('.monaco-editor .view-lines')).toContainText('charcoal')
    expect(existsSync(join(workspace.root,'src/palette.ts'))).toBe(false)
    await expect(page.locator('.code-ai-sidebar')).toBeVisible()
    await expect(page.locator('.code-changes-overlay')).toHaveCount(0)
    await file.getByRole('button',{ name:/accept/i }).click()
    await expect(file).toHaveCount(0)
    await expect(page.locator('.code-monaco-host .view-lines')).toContainText('charcoal')
    await expect(page.locator('.code-tab[data-active="true"]')).toContainText('palette.ts')
    expect(readFileSync(join(workspace.root,'src/palette.ts'),'utf8')).toContain('export const menu')
  } finally {
    await closeApp(running)
    provider.close()
    workspace.cleanup()
  }
})

test('inline preview: red/green changes render in the real editor, reject keeps bytes, accept writes only on approval', async () => {
  test.setTimeout(300_000)
  let hold = true
  const provider = await startFixtureProvider(undefined, () => hold)
  const workspace = makeWorkspace('inline', { marker: 'SXCLAW_INLINE_REPLACE' })
  mkdirSync(join(process.cwd(), '.utim_tmp', 'shots', 'session-l'), { recursive: true })
  const running = await launchApp()
  const { app, page } = running
  try {
    await enterApp(page)
    await configureProvider(page, provider.baseUrl)
    await enterCode(page)
    await openFolder(page, workspace.root)
    if (!await page.locator('.code-ai-sidebar').isVisible()) await page.getByRole('button', {name:'Toggle AI dock'}).click()
    await openSelection(page)
    await page.locator('.code-inline-edit-action', { hasText: 'Fix code' }).click()
    await runReviewedAction(page)

    const preview = page.locator('[data-testid="inline-ai-preview"]')
    try {
      await expect(page.locator('.code-editor-column .monaco-editor [data-testid="streaming-inline-code"]')).toBeVisible()
    } finally { hold = false }
    await expect(page.locator('.code-ai-sidebar')).toBeVisible()
    await expect(preview).toBeVisible({ timeout: 60_000 })
    // The detailed overlay is NOT opened; the source model is untouched.
    await expect(page.locator('.code-changes-overlay')).toHaveCount(0)
    await expect(page.locator('.monaco-editor .code-ai-inline-removed-line').first()).toBeVisible()
    await expect(page.locator('.code-ai-inline-zone', { hasText: 'export const aiAdded = true' })).toBeVisible()
    expect(readFileSync(join(workspace.root, 'src', 'app.ts'), 'utf8')).toContain('SXCLAW_INLINE_REPLACE')
    await page.screenshot({ timeout: 90_000, path: join(process.cwd(), '.utim_tmp', 'shots', 'session-l', '01-inline-red-green.png') })
    await stabilize(page)
    await captureView(app, page, '22-inline-ai-red-green.png', { view: 'Inline AI red/green preview', theme: 'dark', fixture: 'ai-inline-replace', expected: ['central Monaco', 'removed line', 'inserted view zone', 'no overlay'] })

    // Reject every hunk through the inline surface: no source write.
    await expect(preview.getByRole('button', { name: 'Reject all' })).toBeEnabled({ timeout: 20_000 })
    await preview.getByRole('button', { name: 'Reject all' }).click()
    await expect(preview.getByRole('button', { name: 'Apply decisions' })).toBeEnabled({ timeout: 20_000 })
    await preview.getByRole('button', { name: 'Apply decisions' }).click()
    await expect(preview).toHaveCount(0, { timeout: 20_000 })
    expect(readFileSync(join(workspace.root, 'src', 'app.ts'), 'utf8')).toContain('SXCLAW_INLINE_REPLACE')

    // A second proposal: accept every hunk and apply the decisions in one write.
    await openSelection(page)
    await page.locator('.code-inline-edit-action', { hasText: 'Fix code' }).click()
    await runReviewedAction(page)
    await expect(preview).toBeVisible({ timeout: 60_000 })
    await expect(preview.getByRole('button', { name: 'Accept all' })).toBeEnabled({ timeout: 20_000 })
    await preview.getByRole('button', { name: 'Accept all' }).click()
    await expect(preview.getByRole('button', { name: 'Apply decisions' })).toBeEnabled({ timeout: 20_000 })
    await preview.getByRole('button', { name: 'Apply decisions' }).click()
    await expect(preview).toHaveCount(0, { timeout: 20_000 })
    await expect.poll(
      () => readFileSync(join(workspace.root, 'src', 'app.ts'), 'utf8'),
      { timeout: 20_000 }
    ).toContain('export const aiAdded = true')
    await expect(page.locator('.code-changes-overlay')).toHaveCount(0)
    await page.screenshot({ timeout: 90_000, path: join(process.cwd(), '.utim_tmp', 'shots', 'session-l', '02-inline-accepted.png') })
  } finally {
    await closeApp(running)
    provider.close()
    workspace.cleanup()
  }
})

test('hunk-level review accepts one edit, rejects another and applies only the accepted hunks', async () => {
  test.setTimeout(300_000)
  const provider = await startFixtureProvider()
  const workspace = makeWorkspace('hunks', { marker: 'SXCLAW_HUNKS_THREE' })
  writeFileSync(join(workspace.root, 'src', 'app.ts'), [
    '// SXCLAW_HUNKS_THREE',
    'export const a = 1',
    "export const keep1 = 'same'",
    'export const b = 2',
    "export const keep2 = 'same'",
    'export const c = 3',
    ''
  ].join('\n'), 'utf8')
  const running = await launchApp()
  const { app, page } = running
  try {
    await enterApp(page)
    await configureProvider(page, provider.baseUrl)
    await enterCode(page)
    await openFolder(page, workspace.root)
    await openSelection(page)
    await page.locator('.code-inline-edit-action', { hasText: 'Fix code' }).click()
    await runReviewedAction(page)
    const preview = page.locator('[data-testid="inline-ai-preview"]')
    await expect(preview).toContainText('Change 1 of 3', { timeout: 60_000 })
    const acceptHunk = preview.getByRole('button', { name: 'Accept hunk' })
    await expect(acceptHunk).toBeEnabled({ timeout: 20_000 })
    // Keyboard activation of a hunk control, not only a pointer click.
    await acceptHunk.focus()
    await page.keyboard.press('Enter')
    await preview.getByRole('button', { name: 'Next change' }).click()
    await preview.getByRole('button', { name: 'Reject hunk' }).click()
    await preview.getByRole('button', { name: 'Next change' }).click()
    await preview.getByRole('button', { name: 'Accept hunk' }).click()
    await expect(preview.getByRole('button', { name: 'Apply decisions' })).toBeEnabled({ timeout: 20_000 })
    await stabilize(page)
    // Capture through BrowserWindow: CDP page.screenshot intermittently stalls
    // after Monaco/large inline-preview commits on this host.
    await captureView(app, page, '23-inline-ai-hunk-decisions.png', { view: 'Inline AI hunk decisions', theme: 'dark', fixture: 'ai-hunks-three', expected: ['3 hunk controls', 'accept/reject counts'] })
    await preview.getByRole('button', { name: 'Apply decisions' }).click()
    await expect(preview).toHaveCount(0, { timeout: 20_000 })
    const saved = readFileSync(join(workspace.root, 'src', 'app.ts'), 'utf8')
    expect(saved).toContain('export const a = 10')
    expect(saved).toContain('export const b = 2')
    expect(saved).not.toContain('export const b = 20')
    expect(saved).toContain('export const c = 30')
    expect(saved).toContain("export const keep1 = 'same'")
  } finally {
    await closeApp(running)
    provider.close()
    workspace.cleanup()
  }
})

test('multi-file proposal: accept one file, reject the other; the decision persists across restart', async () => {
  test.setTimeout(300_000)
  const provider = await startFixtureProvider()
  const workspace = makeWorkspace('multi', { marker: 'SXCLAW_PROPOSAL_MULTI' })
  const profile = mkdtempSync(join(tmpdir(), 'sxclaw-ai-profile-'))
  const running = await launchApp({ profile })
  const { page } = running
  try {
    await enterApp(page)
    await configureProvider(page, provider.baseUrl)
    await enterCode(page)
    await openFolder(page, workspace.root)
    await proposeWithFiles(page, 'SXCLAW_PROPOSAL_MULTI', ['src/a.ts', 'src/b.ts'])
    await openChanges(page)
    await expect(page.locator('.code-changes-file-row')).toHaveCount(2)
    await page.keyboard.press('Escape')
    if (!(await page.locator('.code-tree').getByText('a.ts', { exact: true }).isVisible())) {
      await page.locator('.code-tree').getByText('src', { exact: true }).click()
    }
    // Both affected files are marked in Explorer; opening one shows its own
    // inline preview without navigating away from the current file automatically.
    await expect(page.locator('.code-tree-ai-badge')).toHaveCount(2, { timeout: 30_000 })
    await page.locator('.code-tree').getByText('a.ts', { exact: true }).click()
    await expect(page.locator('[data-testid="inline-ai-preview"]')).toBeVisible({ timeout: 20_000 })
    await expect(page.locator('.code-ai-inline-zone', { hasText: 'export const a = 2' })).toBeVisible()
    await openChanges(page)
    const changes = page.locator('.code-changes-overlay')
    await changes.locator('.code-changes-file-row', { hasText: 'src/a.ts' }).getByRole('button', { name: 'Accept file' }).click()
    await changes.locator('.code-changes-file-row', { hasText: 'src/b.ts' }).getByRole('button', { name: 'Reject file' }).click()
    await expect(changes.locator('.code-changes-patch-meta [data-status="partially-applied"]').first()).toBeVisible({ timeout: 20_000 })
    expect(readFileSync(join(workspace.root, 'src', 'a.ts'), 'utf8')).toContain('export const a = 2')
    expect(readFileSync(join(workspace.root, 'src', 'b.ts'), 'utf8')).toBe('export const b = 1\n')

    await closeApp(running, false)
    const restarted = await launchApp({ profile })
    try {
      await enterApp(restarted.page)
      await enterCode(restarted.page)
      await openFolder(restarted.page, workspace.root)
      await openChanges(restarted.page)
      await expect(restarted.page.locator('.code-changes-patch-meta [data-status="partially-applied"]').first()).toBeVisible({ timeout: 20_000 })
      expect(readFileSync(join(workspace.root, 'src', 'a.ts'), 'utf8')).toContain('export const a = 2')
      expect(readFileSync(join(workspace.root, 'src', 'b.ts'), 'utf8')).toBe('export const b = 1\n')
    } finally {
      await closeApp(restarted, false)
    }
  } finally {
    await closeApp(running, false).catch(() => undefined)
    provider.close()
    workspace.cleanup()
    rmSync(profile, { recursive: true, force: true })
  }
})

test('a traversal proposal is refused before any file is touched', async () => {
  test.setTimeout(240_000)
  const provider = await startFixtureProvider()
  const workspace = makeWorkspace('traversal', { marker: 'SXCLAW_PROPOSAL_TRAVERSAL' })
  const outside = mkdtempSync(join(tmpdir(), 'sxclaw-ai-outside-'))
  writeFileSync(join(outside, 'escape.ts'), 'outside\n', 'utf8')
  const running = await launchApp()
  const { page } = running
  try {
    await enterApp(page)
    await configureProvider(page, provider.baseUrl)
    await enterCode(page)
    await openFolder(page, workspace.root)
    await openSelection(page)
    await page.locator('.code-inline-edit-action', { hasText: 'Fix code' }).click()
    await runReviewedAction(page)
    await expect(page.locator('.code-ai-action-card[data-state="error"]')).toContainText(/outside the workspace/i, { timeout: 60_000 })
    expect(readFileSync(join(outside, 'escape.ts'), 'utf8')).toBe('outside\n')
  } finally {
    await closeApp(running)
    provider.close()
    workspace.cleanup()
    rmSync(outside, { recursive: true, force: true })
  }
})

test('a symlink escape becomes a visible issue and cannot be accepted', async () => {
  test.setTimeout(240_000)
  const provider = await startFixtureProvider()
  const workspace = makeWorkspace('symlink', { marker: 'SXCLAW_PROPOSAL_SYMLINK' })
  const outside = mkdtempSync(join(tmpdir(), 'sxclaw-ai-outside-'))
  writeFileSync(join(outside, 'escape.ts'), 'outside\n', 'utf8')
  symlinkSync(outside, join(workspace.root, 'link'), 'junction')
  const running = await launchApp()
  const { page } = running
  try {
    await enterApp(page)
    await configureProvider(page, provider.baseUrl)
    await enterCode(page)
    await openFolder(page, workspace.root)
    await openSelection(page)
    await page.locator('.code-inline-edit-action', { hasText: 'Fix code' }).click()
    await runReviewedAction(page)
    const refusal = page.locator('.code-ai-action-card[data-state="error"]')
    await expect(refusal).toContainText(/not included in the reviewed context|outside the workspace/i, { timeout: 60_000 })
    expect(readFileSync(join(outside, 'escape.ts'), 'utf8')).toBe('outside\n')
  } finally {
    await closeApp(running)
    provider.close()
    workspace.cleanup()
    rmSync(outside, { recursive: true, force: true })
  }
})

test('a proposal that goes stale on disk is refused instead of overwriting', async () => {
  test.setTimeout(240_000)
  const provider = await startFixtureProvider()
  const workspace = makeWorkspace('stale')
  const running = await launchApp()
  const { page } = running
  try {
    await enterApp(page)
    await configureProvider(page, provider.baseUrl)
    await enterCode(page)
    await openFolder(page, workspace.root)
    await openSelection(page)
    await page.locator('.code-inline-edit-action', { hasText: 'Fix code' }).click()
    await runReviewedAction(page)
    await openProposalForReview(page)
    const changes = page.locator('.code-changes-overlay')
    // Settle the initial review against the original file before mutating disk.
    // Otherwise that in-flight review may already flag the edit and disable Apply
    // before this test can exercise apply-time stale-file protection.
    const acceptAll = changes.getByRole('button', { name: 'Accept all' })
    await expect(acceptAll).toBeEnabled()
    writeFileSync(join(workspace.root, 'src', 'app.ts'), 'const answer = 41 // user edit\nexport const main = () => answer\n', 'utf8')
    await acceptAll.click()
    await expect(changes.locator('.code-changes-file-issue', { hasText: 'changed on disk' }).first()).toBeVisible({ timeout: 20_000 })
    expect(readFileSync(join(workspace.root, 'src', 'app.ts'), 'utf8')).toContain('user edit')
  } finally {
    await closeApp(running)
    provider.close()
    workspace.cleanup()
  }
})

test('dirty buffers block approval; project switching isolates conversations and proposals', async () => {
  test.setTimeout(300_000)
  const provider = await startFixtureProvider()
  const alpha = makeWorkspace('alpha-ai')
  const beta = makeWorkspace('beta-ai')
  const running = await launchApp()
  const { page } = running
  try {
    await enterApp(page)
    await configureProvider(page, provider.baseUrl)
    await enterCode(page)
    await openFolder(page, alpha.root)
    await openSelection(page)
    await page.locator('.code-inline-edit-action', { hasText: 'Fix code' }).click()
    await runReviewedAction(page)
    const firstPatchId = await openProposalForReview(page)
    const changes = page.locator('.code-changes-overlay')
    await page.keyboard.press('Escape')

    // Dirty buffer: the editor has unsaved changes for the same file.
    await page.locator('.code-monaco-host .view-line').nth(0).click()
    await page.keyboard.type('// unsaved')
    await openSelection(page)
    await page.locator('.code-inline-edit-action', { hasText: 'Fix code' }).click()
    await runReviewedAction(page)
    await expect(page.locator('.code-ai-action-card[data-state="proposal"]').first()).not.toHaveAttribute('data-patch-id', firstPatchId ?? '', { timeout: 60_000 })
    await openChanges(page)
    await changes.getByRole('button', { name: 'Accept file' }).click()
    await expect(changes.locator('.code-changes-file-issue', { hasText: 'unsaved editor changes' }).first()).toBeVisible({ timeout: 20_000 })
    expect(readFileSync(join(alpha.root, 'src', 'app.ts'), 'utf8')).not.toContain('fixed by AI')

    // Switching projects isolates conversations and proposals.
    await openFolder(page, beta.root)
    await expect(page.locator('.code-ai-message')).toHaveCount(0, { timeout: 20_000 })
    await openChanges(page)
    await expect(page.locator('.code-changes-patch')).toHaveCount(0)
    await page.keyboard.press('Escape')
    await openFolder(page, alpha.root)
    await openChanges(page)
    await expect(page.locator('.code-changes-patch').first()).toBeVisible({ timeout: 20_000 })
    await page.keyboard.press('Escape')
    await page.screenshot({ timeout: 90_000, path: join(process.cwd(), '.utim_tmp', 'shots', 'ai-session-g', '04-dirty-and-isolation.png') })
  } finally {
    await closeApp(running)
    provider.close()
    alpha.cleanup()
    beta.cleanup()
  }
})

test('build failure explanation and approved test runs use the real task services', async () => {
  test.setTimeout(300_000)
  const provider = await startFixtureProvider()
  const workspace = makeWorkspace('cicd', { build: true, tests: true })
  const running = await launchApp()
  const { page } = running
  try {
    await enterApp(page)
    await configureProvider(page, provider.baseUrl)
    await enterCode(page)
    await openFolder(page, workspace.root)
    // Managed build/test tasks require the existing workspace-trust verdict.
    const trust = page.locator('.trust-bar-state')
    await expect(trust).toBeEnabled({ timeout: 15_000 })
    if ((await trust.getAttribute('data-trust')) !== 'trusted') await trust.click()
    await expect(trust).toHaveAttribute('data-trust', 'trusted', { timeout: 10_000 })

    await page.getByRole('tab', { name: 'Build', exact: true }).click()
    await page.getByRole('button', { name: 'Build all', exact: true }).click()
    await expect(page.locator('.code-build-note, .code-build-artifacts').first()).toBeVisible({ timeout: 120_000 })
    await page.getByRole('button', { name: 'Output', exact: true }).first().click()
    await expect(page.locator('.code-build-output').first()).toContainText('SyntaxError: build exploded', { timeout: 120_000 })
    await page.getByRole('button', { name: 'Explain error', exact: true }).click()
    await runReviewedAction(page)
    const answer = page.locator('.code-ai-action-card[data-state="answer"]')
    await expect(answer).toContainText('build exploded', { timeout: 60_000 })
    const captured = provider.requests.at(-1)
    expect(captured?.lastUser).toContain('SyntaxError: build exploded')

    await page.getByRole('tab', { name: 'Tests', exact: true }).click()
    await page.getByRole('button', { name: 'Run all', exact: true }).click()
    await expect(page.locator('.code-bottom-panel')).toContainText('fixture test ran', { timeout: 120_000 })
    await page.screenshot({ timeout: 90_000, path: join(process.cwd(), '.utim_tmp', 'shots', 'ai-session-g', '05-build-and-tests.png') })
  } finally {
    await closeApp(running)
    provider.close()
    workspace.cleanup()
  }
})

test('without a configured provider the action refuses honestly', async () => {
  test.setTimeout(180_000)
  const workspace = makeWorkspace('noprovider')
  const running = await launchApp()
  const { page } = running
  try {
    await enterApp(page)
    await enterCode(page)
    await openFolder(page, workspace.root)
    await openSelection(page)
    await page.locator('.code-inline-edit-action', { hasText: 'Explain selection' }).click()
    const review = page.locator('.code-ai-review')
    await expect(review).toBeVisible({ timeout: 30_000 })
    await expect(review).toContainText('Configure and verify a model', { timeout: 20_000 })
    await expect(review.getByTestId('ai-run-action')).toBeDisabled()
    await page.screenshot({ timeout: 90_000, path: join(process.cwd(), '.utim_tmp', 'shots', 'ai-session-g', '06-no-provider.png') })
  } finally {
    await closeApp(running)
    workspace.cleanup()
  }
})


test('P0: an AI proposal never hijacks the editor; changes open only on explicit review', async () => {
  test.setTimeout(240_000)
  const provider = await startFixtureProvider()
  const workspace = makeWorkspace('nonintrusive')
  const running = await launchApp()
  const { page } = running
  try {
    await enterApp(page)
    await configureProvider(page, provider.baseUrl)
    await enterCode(page)
    await openFolder(page, workspace.root)
    await openSelection(page)

    const activeName = async (): Promise<string> => await page.locator('.code-tab[data-active="true"] .code-tab-name').innerText()
    const editorState = async (): Promise<{ tab: string; groups: number; status: string; scrolls: number[]; selected: string[] }> => ({
      tab: await activeName(),
      groups: await page.locator('.code-editor-body').count(),
      status: await page.locator('.code-status-bar').innerText(),
      scrolls: await page.locator('.code-editor-surface .monaco-scrollable-element').evaluateAll((elements) =>
        elements.map((element) => (element as HTMLElement).scrollTop)),
      selected: await page.locator('.code-editor-surface .selected-text').allInnerTexts()
    })
    const before = await editorState()
    expect(before.groups).toBe(1)
    await page.screenshot({ timeout: 90_000, path: join(process.cwd(), '.utim_tmp', 'shots', 'session-k', '01-ai-before-proposal.png') })

    await page.locator('.code-inline-edit-action', { hasText: 'Fix code' }).click()
    await runReviewedAction(page)
    const proposal = page.locator('.code-ai-floating .code-ai-action-card[data-state="proposal"]')
    await expect(proposal).toBeVisible({ timeout: 60_000 })
    await expect(page.locator('.code-changes-overlay')).toHaveCount(0)
    await expect(page.locator('.code-ai-sidebar')).toHaveCount(0)
    const after = await editorState()
    expect(after).toEqual(before)
    await expect(page.locator('.code-topbar .code-changes-badge')).toBeVisible({ timeout: 20_000 })
    await expect(page.locator('.code-ai-floating')).toContainText('src/app.ts')
    await page.screenshot({ timeout: 90_000, path: join(process.cwd(), '.utim_tmp', 'shots', 'session-k', '02-ai-proposal-nonintrusive.png') })

    // Explicit review opens the real comparison; closing returns to the same editor state.
    await proposal.getByRole('button', { name: 'Review changes', exact: true }).click()
    const inline = page.getByTestId('inline-ai-preview')
    await expect(inline).toBeVisible()
    await inline.getByRole('button', { name: 'Review changes', exact: true }).click()
    await expect(page.locator('.code-changes-overlay')).toBeVisible({ timeout: 20_000 })
    await page.locator('.code-changes-overlay').press('Escape')
    await expect(page.locator('.code-changes-overlay')).toHaveCount(0)
    expect(await editorState()).toEqual(before)
    await page.screenshot({ timeout: 90_000, path: join(process.cwd(), '.utim_tmp', 'shots', 'session-k', '03-ai-review-closed.png') })
  } finally {
    await closeApp(running)
    provider.close()
    workspace.cleanup()
  }
})

test('checkout refactor: real failing tests, approved multi-file AI edit, passing tests, dirty undo refusal and full recovery', async () => {
  test.setTimeout(360_000)
  const provider = await startFixtureProvider()
  const workspace = makeWorkspace('checkout', { marker: 'SXCLAW_CHECKOUT_REFACTOR' })
  const before = "const legacy = require('./legacy.cjs');\nexports.quote = legacy;\n"
  const legacy = "module.exports = () => ({ total: -1 });\n"
  writeFileSync(join(workspace.root, 'package.json'), JSON.stringify({ name: 'checkout', private: true, scripts: { test: 'node --test --test-reporter=tap checkout.test.cjs' } }))
  writeFileSync(join(workspace.root, 'src', 'pricing.cjs'), before)
  writeFileSync(join(workspace.root, 'src', 'legacy.cjs'), legacy)
  writeFileSync(join(workspace.root, 'checkout.test.cjs'), pricingTests)
  const running = await launchApp()
  const { page } = running
  const runTests = async (expected: 'passed' | 'failed'): Promise<void> => {
    // Clicking the selected tab intentionally collapses the bottom panel.
    const tab = page.getByRole('tab', { name: 'Tasks', exact: true })
    const bottom = page.locator('.code-bottom-panel')
    if ((await bottom.getAttribute('data-collapsed')) === 'true' || (await tab.getAttribute('aria-selected')) !== 'true') {
      await tab.click()
    }
    await expect(bottom).toHaveAttribute('data-collapsed', 'false')
    await expect(page.locator('.code-tasks-panel')).toBeVisible()
    const rows = page.locator('.code-task-run-row', { hasText: 'npm run test' })
    const count = await rows.count()
    await page.getByRole('button', { name: 'Run: npm run test', exact: true }).first().click()
    await expect(rows).toHaveCount(count + 1, { timeout: 30_000 })
    await expect(rows.first()).toHaveAttribute('data-state', expected, { timeout: 60_000 })
    await rows.first().click()
    await expect(page.locator('.code-tasks-output-pre')).toContainText(expected === 'passed' ? '# pass 13' : '# fail', { timeout: 15_000 })
  }
  try {
    await enterApp(page)
    await configureProvider(page, provider.baseUrl)
    await enterCode(page)
    await openFolder(page, workspace.root)
    const trust = page.locator('.trust-bar-state')
    await expect(trust).toBeEnabled({ timeout: 15_000 })
    if ((await trust.getAttribute('data-trust')) !== 'trusted') await trust.click()
    await expect(trust).toHaveAttribute('data-trust', 'trusted')
    await runTests('failed')
    await proposeWithFiles(page, 'SXCLAW_CHECKOUT_REFACTOR', ['src/pricing.cjs', 'src/legacy.cjs', 'checkout.test.cjs'])
    await openChanges(page)
    const changes = page.locator('.code-changes-overlay')
    await expect(changes.locator('.code-changes-file-row')).toHaveCount(3)
    await page.screenshot({ path: test.info().outputPath('checkout-review.png'), timeout: 20_000 })
    // A visible modal header must also be reachable above the command strip.
    await changes.getByRole('button', { name: 'Close', exact: true }).click()
    await expect(changes).toHaveCount(0)
    await openChanges(page)
    expect(readFileSync(join(workspace.root, 'src', 'pricing.cjs'), 'utf8')).toBe(before)
    expect(existsSync(join(workspace.root, 'src', 'money.cjs'))).toBe(false)
    await changes.locator('.code-changes-accept-all').click()
    await expect(changes.getByTestId('patch-undo')).toBeEnabled({ timeout: 20_000 })
    expect(readFileSync(join(workspace.root, 'src', 'pricing.cjs'), 'utf8')).toBe(pricingModule)
    expect(readFileSync(join(workspace.root, 'src', 'money.cjs'), 'utf8')).toBe(moneyModule)
    expect(existsSync(join(workspace.root, 'src', 'legacy.cjs'))).toBe(false)
    await page.keyboard.press('Escape')
    await runTests('passed')
    await page.screenshot({ path: test.info().outputPath('checkout-tests-passed.png'), timeout: 20_000 })

    // Editor changes are deliberately unsaved: Undo must not overwrite them.
    if (!(await page.locator('.code-tree').getByText('pricing.cjs', { exact: true }).isVisible())) {
      await page.locator('.code-tree').getByText('src', { exact: true }).click()
    }
    await page.locator('.code-tree').getByText('pricing.cjs', { exact: true }).click()
    await expect(page.locator('.code-monaco-host .view-lines').first()).toContainText('exports.quote')
    await page.locator('.code-monaco-host .view-line').first().click()
    await page.keyboard.press('Control+End')
    await page.keyboard.type('// developer note')
    await openChanges(page)
    await changes.getByTestId('patch-undo').click()
    await expect(changes).toContainText('has unsaved changes', { timeout: 15_000 })
    expect(readFileSync(join(workspace.root, 'src', 'pricing.cjs'), 'utf8')).toBe(pricingModule)
    expect(existsSync(join(workspace.root, 'src', 'money.cjs'))).toBe(true)
    await page.keyboard.press('Escape')
    await page.locator('.code-monaco-host .view-line').first().click()
    // Clear the deliberate last-line note through the editor. Monaco groups
    // typing by words, so one Ctrl+Z need not remove the entire comment.
    await page.keyboard.press('Control+End')
    await page.keyboard.press('Home')
    await page.keyboard.press('Shift+End')
    await page.keyboard.press('Backspace')
    await page.keyboard.press('Control+S')
    const overlay = page.locator('.code-dialog-overlay')
    await expect.poll(async () => {
      const title = await overlay.locator('h2').allTextContents()
      return title.length ? title : await page.locator('.code-file-dirty-badge').count()
    }, { timeout: 10_000 }).toBe(0)
    // The prior disk contents already equal pricingModule. Wait for the
    // actual write to finish before requesting Undo on the approved patch.
    await expect(page.locator('.code-file-dirty-badge')).toHaveCount(0)
    await expect(page.locator('.code-dialog-overlay')).toHaveCount(0)
    await expect.poll(() => readFileSync(join(workspace.root, 'src', 'pricing.cjs'), 'utf8')).toBe(pricingModule)
    await openChanges(page)
    await changes.getByTestId('patch-undo').click()
    await expect(changes.getByTestId('patch-undo')).toHaveCount(0, { timeout: 20_000 })
    expect(readFileSync(join(workspace.root, 'src', 'pricing.cjs'), 'utf8')).toBe(before)
    expect(readFileSync(join(workspace.root, 'src', 'legacy.cjs'), 'utf8')).toBe(legacy)
    expect(existsSync(join(workspace.root, 'src', 'money.cjs'))).toBe(false)
    await page.keyboard.press('Escape')
    await runTests('failed')
  } finally {
    await closeApp(running)
    provider.close()
    workspace.cleanup()
  }
})
