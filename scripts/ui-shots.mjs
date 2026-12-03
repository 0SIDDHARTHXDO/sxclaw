/**
 * Full-product screenshot audit (Phase 1). Drives the REAL built app through every
 * workspace and state, at recorded content sizes, into an ignored artifact folder.
 *
 * The "assistant response" shot is produced by the same deterministic loopback
 * OpenAI-compatible provider the E2E suite uses, so the transcript shown is really
 * streamed through the app (fixture model, not a hosted provider).
 *
 * Usage: node scripts/ui-shots.mjs <tag>
 */
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { _electron as electron } from 'playwright'

const root = resolve(import.meta.dirname, '..')
const outDir = join(root, '.utim_tmp', 'shots')
const tag = process.argv[2] ?? 'audit'
await mkdir(outDir, { recursive: true })

const REPLY = [
  '## Build result',
  '',
  'The project builds. Three files changed and the suite is green.',
  '',
  '- `src/app.ts` — wired the new route',
  '- `src/store.ts` — bounded the queue',
  '',
  '```ts',
  'export function retry<T>(run: () => Promise<T>, attempts = 3): Promise<T> {',
  '  return run().catch((error) => (attempts <= 1 ? Promise.reject(error) : retry(run, attempts - 1)))',
  '}',
  '```',
  '',
  '| Check | Result | Time |',
  '| --- | --- | --- |',
  '| typecheck | 0 errors | 41 s |',
  '| unit | 4592 passed | 114 s |',
  '',
  'See [the run log](https://example.com/run) for the full transcript.'
].join('\n')

const sse = (content) => `data: ${JSON.stringify({ choices: [{ delta: { content } }] })}\n\n`
const server = createServer((request, response) => {
  if ((request.method ?? 'GET') === 'GET' && (request.url ?? '').includes('/models')) {
    response.writeHead(200, { 'content-type': 'application/json' })
    response.end(JSON.stringify({ data: [{ id: 'fixture-model', name: 'fixture-model', context_window: 8192 }] }))
    return
  }
  let body = ''
  request.on('data', (chunk) => { body += chunk.toString('utf8') })
  request.on('end', () => {
    response.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache' })
    // The verification probe is short; only THIS script's prompt gets the rich reply,
    // so the screenshot shows the full renderer while verification still succeeds.
    let text = 'OK'
    try {
      const parsed = JSON.parse(body)
      const last = parsed.messages?.[parsed.messages.length - 1]
      const content = typeof last?.content === 'string' ? last.content : ''
      if (content.includes('Summarise the build')) text = REPLY
    } catch {
      text = 'OK'
    }
    for (const part of text.match(/[\s\S]{1,40}/gu) ?? []) response.write(sse(part))
    response.end('data: [DONE]\n\n')
  })
})
await new Promise((done) => server.listen(0, '127.0.0.1', () => done()))
const baseUrl = `http://127.0.0.1:${server.address().port}/v1`

const workspace = await mkdtemp(join(tmpdir(), 'sxclaw-audit-ws-'))
await writeFile(join(workspace, 'package.json'), JSON.stringify({ name: 'audit-fixture', version: '1.0.0', private: true, scripts: { build: 'node -e "console.log(1)"', test: 'node -e "console.log(1)"' } }), 'utf8')
await writeFile(join(workspace, 'index.js'), 'export const answer = 42\n', 'utf8')
await writeFile(join(workspace, 'README.md'), '# Audit fixture\n', 'utf8')

const profile = await mkdtemp(join(tmpdir(), 'sxclaw-audit-profile-'))
const app = await electron.launch({
  executablePath: join(root, 'node_modules', 'electron', 'dist', 'electron.exe'),
  args: [`--user-data-dir=${profile}`, root],
  env: { ...process.env, OPENASSIST_E2E: '1' },
  timeout: 120_000
})
const page = await app.firstWindow({ timeout: 120_000 })
const sizes = []
const shot = async (name) => {
  await page.waitForTimeout(400)
  const size = await app.evaluate(({ BrowserWindow }) => {
    const window = BrowserWindow.getAllWindows()[0]
    if (window === undefined) return '0x0'
    const [width, height] = window.getContentSize()
    return `${width}x${height}`
  })
  await page.screenshot({ path: join(outDir, `${tag}-${name}.png`) })
  sizes.push({ name, size })
  console.log(`shot ${tag}-${name}.png (${size})`)
}
/** Pass the gate if it is showing, then wait for the shell. */
const enterShell = async (options = {}) => {
  const offline = page.getByRole('button', { name: /continue offline/i })
  const which = await Promise.race([
    offline.waitFor({ state: 'visible', timeout: 60_000 }).then(() => 'gate').catch(() => 'none'),
    page.locator('.app-shell').waitFor({ state: 'visible', timeout: 60_000 }).then(() => 'shell').catch(() => 'none')
  ])
  if (which === 'gate') {
    if (options.shootFirst === true) await shot(options.shootFirstAs ?? '01-auth')
    await offline.click({ timeout: 30_000 }).catch(() => undefined)
  }
  await page.locator('.app-shell').waitFor({ state: 'visible', timeout: 60_000 })
}

try {
  await enterShell({ shootFirst: true, shootFirstAs: '01-auth' })
  await shot('02-agent-empty')

  // A real streamed response in the real app, through the fixture provider.
  await page.evaluate(async (url) => {
    const api = window.desktopApi.providers
    const created = await api.create({ kind: 'local', label: 'Audit fixture', baseUrl: url, defaultModel: 'fixture-model' })
    if (created.ok) {
      await api.update({ id: created.data.id, defaultModel: 'fixture-model', enabled: true })
      await api.verifyModel({ id: created.data.id, model: 'fixture-model' })
      await api.setDefaultModel({ id: created.data.id, model: 'fixture-model' })
    }
  }, baseUrl)
  await page.reload()
  await enterShell()
  const providerState = await page.evaluate(async () => {
    const list = await window.desktopApi.providers.list()
    const providers = list.ok ? list.data : []
    return providers.map((provider) => ({
      kind: provider.kind,
      enabled: provider.enabled,
      configured: provider.configured,
      model: provider.defaultModel,
      verification: provider.verification?.modelId ?? null
    }))
  })
  console.log('providers after reload:', JSON.stringify(providerState))
  console.log('toolbar:', (await page.locator('.composer-toolbar').innerText()).replace(/\n/gu, ' '))
  await page.locator('.composer textarea').fill('Summarise the build and show the retry helper.')
  await page.locator('.composer textarea').press('Enter')
  await page.locator('.message-row[data-role="assistant"] .code-block').first().waitFor({ state: 'visible', timeout: 90_000 })
  await shot('03-agent-response')

  // Code workspace: project, editor, terminal, tasks.
  await page.getByRole('button', { name: 'Code', exact: true }).click()
  await page.locator('.code-root').waitFor({ state: 'visible', timeout: 30_000 })
  await page.evaluate(async (path) => { await window.desktopApi.codefs.openFolder({ path }) }, workspace)
  await page.locator('.code-ide').waitFor({ state: 'visible', timeout: 30_000 })
  // A freshly opened fixture folder raises the trust disclosure, which is modal
  // over the IDE. This audit only records screenshots; decline through the real
  // control (Keep read-only) instead of fighting the backdrop.
  try {
    await page.locator('.trustflow-dialog').waitFor({ state: 'visible', timeout: 8_000 })
    await page.locator('.trustflow-dialog').getByRole('button', { name: /^(Keep read-only|Close)$/u }).click()
    await page.locator('.trustflow-backdrop').waitFor({ state: 'hidden', timeout: 10_000 })
  } catch { /* no disclosure this run */ }
  await page.locator('.code-tree').getByText('index.js', { exact: true }).click()
  await page.locator('.code-monaco-host .monaco-editor').first().waitFor({ state: 'visible', timeout: 30_000 })
  await shot('04-code-editor')
  await page.getByRole('tab', { name: 'Terminal', exact: true }).click()
  await page.waitForTimeout(800)
  await shot('05-code-terminal')
  await page.getByRole('tab', { name: 'Tasks', exact: true }).click()
  await page.waitForTimeout(500)
  await shot('06-code-tasks')

  // Computer workspace.
  await page.getByRole('button', { name: 'Computer', exact: true }).click()
  await page.locator('.computer-workspace').waitFor({ state: 'visible', timeout: 20_000 })
  await shot('07-computer-device')
  await page.locator('.computer-nav-item', { hasText: 'Skills' }).click()
  await page.waitForTimeout(600)
  await shot('08-computer-skills')
  await page.locator('.computer-nav-item', { hasText: 'Cloud computers' }).click()
  await page.waitForTimeout(300)
  await shot('09-computer-cloud')

  // Meetings.
  await page.getByRole('button', { name: 'Meeting Notes', exact: true }).click()
  await page.waitForTimeout(700)
  await shot('10-meetings')

  // Settings.
  await page.getByRole('button', { name: /^AI Agent$/ }).click()
  await page.locator('.right-panel [role="tab"]', { hasText: 'Settings' }).click()
  await page.waitForTimeout(700)
  await shot('11-settings')

  // Theme toggle, if present.
  const themeButton = page.getByRole('button', { name: /theme/i }).first()
  if ((await themeButton.count()) > 0) {
    await themeButton.click()
    await page.waitForTimeout(600)
    await shot('12-alt-theme')
    await themeButton.click()
    await page.waitForTimeout(300)
  }

  // Trust states: the bar's security indicator, read-only vs trusted.
  await page.getByRole('button', { name: 'Code', exact: true }).click()
  await page.waitForTimeout(500)
  await shot('16-trust-readonly')
  const trustToggle = page.locator('.trust-bar-state')
  if ((await trustToggle.getAttribute('data-trust')) !== 'trusted') {
    await trustToggle.click()
    await page.waitForTimeout(400)
  }
  await shot('17-trust-trusted')

  // Window sizes.
  await app.evaluate(({ BrowserWindow }) => { BrowserWindow.getAllWindows()[0]?.setSize(1104, 700) })
  await page.waitForTimeout(700)
  await shot('13-min-window')
  await app.evaluate(({ BrowserWindow }) => { BrowserWindow.getAllWindows()[0]?.setSize(1440, 620) })
  await page.waitForTimeout(700)
  await shot('14-short-window')
  await app.evaluate(({ BrowserWindow }) => { BrowserWindow.getAllWindows()[0]?.setSize(1440, 900) })
  await page.getByRole('button', { name: 'Code', exact: true }).click()
  await page.waitForTimeout(800)
  await shot('15-resized-code')

  await writeFile(join(outDir, `${tag}-meta.json`), `${JSON.stringify({
    capturedAt: new Date().toISOString(),
    tag,
    sizes,
    note: '03-agent-response streams through the deterministic loopback fixture provider, not a hosted model'
  }, null, 2)}\n`, 'utf8')
  console.log('meta written')
} finally {
  await app.close().catch(() => undefined)
  await rm(profile, { recursive: true, force: true }).catch(() => undefined)
  await rm(workspace, { recursive: true, force: true }).catch(() => undefined)
  server.close()
}
