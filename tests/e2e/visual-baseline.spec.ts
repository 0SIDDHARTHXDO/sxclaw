/**
 * Session O — deterministic professional-workbench visual baseline.
 *
 * Real Electron, real Monaco, real task runner, real Node debugger and a
 * deterministic local AI provider. Screenshots are written with a checksum
 * manifest; this first run ESTABLISHES the baseline. It does not pretend to
 * compare against a baseline that never existed.
 */
import { createHash } from 'node:crypto'
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { delimiter, join } from 'node:path'
import { chooseCustomOption } from './custom-select'
import { expect, test, type Page } from 'playwright/test'
import { closeApp, enterApp, enterCode, launchApp, openFolder } from './harness'

const shots = join(process.cwd(), 'docs', 'visual-baseline', 'session-q', 'current')
const manifest: Array<Record<string, unknown>> = []

const pngSize = (path: string): { width: number; height: number; bytes: number; sha256: string } => {
  const buffer = readFileSync(path)
  expect(buffer.subarray(0, 8).toString('hex')).toBe('89504e470d0a1a0a')
  return {
    width: buffer.readUInt32BE(16),
    height: buffer.readUInt32BE(20),
    bytes: buffer.length,
    sha256: createHash('sha256').update(buffer).digest('hex')
  }
}

const capture = async (
  page: Page,
  app: Parameters<typeof closeApp>[0]['app'],
  name: string,
  view: string,
  theme: 'dark' | 'light'
): Promise<void> => {
  const path = join(shots, name)
  // Toasts are real product feedback but they are time-sensitive overlays; a
  // deterministic baseline captures the workbench without them.
  await page.mouse.move(1, 1)
  for (let index = 0; index < 12; index += 1) {
    const dismiss = page.locator('.code-notif-dismiss').first()
    if (await dismiss.count() === 0) break
    await dismiss.click().catch(() => undefined)
  }
  // Chromium's CDP screenshot intermittently stalls after Monaco/window resizes
  // on this host. Capture through the real BrowserWindow instead.
  const base64 = await app.evaluate(async ({ BrowserWindow }) => {
    const window = BrowserWindow.getAllWindows()[0]
    if (window === undefined) return ''
    await new Promise((resolve) => setTimeout(resolve, 150))
    const image = await window.webContents.capturePage()
    return image.toPNG().toString('base64')
  })
  expect(base64.length).toBeGreaterThan(1_000)
  writeFileSync(path, Buffer.from(base64, 'base64'))
  const size = pngSize(path)
  expect(size.width).toBeGreaterThan(1_000)
  expect(size.height).toBeGreaterThan(600)
  const overflow = await page.evaluate(() => ({ scrollWidth: document.body.scrollWidth, innerWidth }))
  expect(overflow.scrollWidth, `${name} horizontal overflow`).toBeLessThanOrEqual(overflow.innerWidth + 1)
  manifest.push({ file: name, view, theme, ...size })
}

const resize = async (page: Page, app: Parameters<typeof closeApp>[0]['app'], width: number, height: number): Promise<void> => {
  await app.evaluate(({ BrowserWindow }, size) => {
    const window = BrowserWindow.getAllWindows()[0]
    if (window?.isMaximized() === true) window.unmaximize()
    // setSize can be ignored while a maximize transition is settling; setBounds
    // is the reliable path for the fixed baseline sizes.
    window?.setBounds({ x: 40, y: 40, width: size.width, height: size.height })
    window?.setSize(size.width, size.height)
    window?.show()
    window?.focus()
    window?.moveTop()
  }, { width, height })
  await page.bringToFront()
  await page.waitForTimeout(500)
}

const startProvider = (): Promise<{ baseUrl: string; close: () => void }> => new Promise((resolve) => {
  const handle = (request: IncomingMessage, response: ServerResponse): void => {
    if (request.method === 'GET' && (request.url ?? '').includes('/models')) {
      response.writeHead(200, { 'content-type': 'application/json' })
      response.end(JSON.stringify({ data: [{ id: 'visual-fixture', name: 'Visual Fixture', context_window: 32_768 }] }))
      return
    }
    request.resume()
    request.on('end', () => {
      response.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache', connection: 'keep-alive' })
      for (const part of ['Visual baseline reply from a deterministic local provider.']) {
        response.write(`data: ${JSON.stringify({ choices: [{ delta: { content: part } }] })}\n\n`)
      }
      response.end('data: [DONE]\n\n')
    })
  }
  const server: Server = createServer(handle)
  server.listen(0, '127.0.0.1', () => {
    const address = server.address()
    if (address === null || typeof address === 'string') throw new Error('no loopback address')
    resolve({ baseUrl: `http://127.0.0.1:${address.port}/v1`, close: () => server.close() })
  })
})

const configureProvider = async (page: Page, baseUrl: string): Promise<void> => {
  const result = await page.evaluate(async (url: string) => {
    const api = window.desktopApi.providers
    const created = await api.create({ kind: 'local', label: 'Visual fixture', baseUrl: url, defaultModel: 'visual-fixture' })
    if (!created.ok) return { ok: false as const, error: created.error }
    await api.update({ id: created.data.id, defaultModel: 'visual-fixture', enabled: true })
    const verified = await api.verifyModel({ id: created.data.id, model: 'visual-fixture' })
    if (!verified.ok) return { ok: false as const, error: verified.error }
    await api.setDefaultModel({ id: created.data.id, model: 'visual-fixture' })
    return { ok: true as const }
  }, baseUrl)
  if (!result.ok) throw new Error(`provider setup failed: ${JSON.stringify(result.error)}`)
}

const makeWorkspace = (): string => {
  const root = join(mkdtempSync(join(tmpdir(), 'sxclaw-visual-')), 'visual-workspace')
  mkdirSync(join(root, 'src'), { recursive: true })
  writeFileSync(join(root, 'package.json'), JSON.stringify({
    name: 'visual-workspace',
    version: '1.0.0',
    private: true,
    scripts: { build: 'node build.js', test: 'node -e "console.log(1)"' }
  }, null, 2), 'utf8')
  writeFileSync(join(root, 'build.js'), "require('node:fs').writeFileSync('visual-built.txt', 'ok')\nconsole.log('visual build complete')\n", 'utf8')
  writeFileSync(join(root, 'app.js'), [
    'function add(a, b) {',
    '  const answer = a + b',
    '  return answer',
    '}',
    'console.log(add(2, 40))',
    ''
  ].join('\n'), 'utf8')
  writeFileSync(join(root, 'src', 'app.ts'), 'export const answer = 42\nexport const main = () => answer\n', 'utf8')
  return root
}

const makeMultiLanguageWorkspace = (): string => {
  const root = join(mkdtempSync(join(tmpdir(), 'sxclaw-visual-multi-')), 'multi-workspace')
  mkdirSync(join(root, 'csharp'), { recursive: true })
  writeFileSync(join(root, 'csharp', 'app.csproj'), '<Project Sdk="Microsoft.NET.Sdk"><PropertyGroup><OutputType>Exe</OutputType><TargetFramework>net9.0</TargetFramework></PropertyGroup></Project>\n', 'utf8')
  writeFileSync(join(root, 'csharp', 'Program.cs'), 'internal static class Program { private static void Main() { } }\n', 'utf8')
  mkdirSync(join(root, 'cppapp'), { recursive: true })
  writeFileSync(join(root, 'cppapp', 'CMakeLists.txt'), 'cmake_minimum_required(VERSION 3.16)\nproject(cppapp C)\nadd_executable(cppapp main.c)\n', 'utf8')
  writeFileSync(join(root, 'cppapp', 'main.c'), 'int main(void) { return 0; }\n', 'utf8')
  mkdirSync(join(root, 'flutterapp', 'lib'), { recursive: true })
  writeFileSync(join(root, 'flutterapp', 'pubspec.yaml'), 'name: flutterapp\nenvironment:\n  sdk: ">=3.0.0 <4.0.0"\ndependencies:\n  flutter:\n    sdk: flutter\n', 'utf8')
  writeFileSync(join(root, 'flutterapp', 'lib', 'main.dart'), 'void main() {}\n', 'utf8')
  mkdirSync(join(root, 'androidapp'), { recursive: true })
  writeFileSync(join(root, 'androidapp', 'settings.gradle'), "include ':app'\n", 'utf8')
  writeFileSync(join(root, 'androidapp', 'AndroidManifest.xml'), '<manifest package="com.example.androidapp" />\n', 'utf8')
  writeFileSync(join(root, 'androidapp', 'gradlew.bat'), '@echo off\n', 'utf8')
  return root
}

test('capture the deterministic dark/light workbench, tools, AI and debugger baseline', async () => {
  test.setTimeout(420_000)
  mkdirSync(shots, { recursive: true })
  const workspace = makeWorkspace()
  const lspBin = join(process.env.SXCLAW_E2E_LSP_FIXTURE ?? join(tmpdir(), 'sxclaw-lsp-real'), 'node_modules', '.bin')
  expect(existsSync(join(lspBin, process.platform === 'win32' ? 'typescript-language-server.cmd' : 'typescript-language-server')), 'The ready-language visual fixture requires the already installed real TypeScript LSP; nothing is downloaded by this test.').toBe(true)
  const provider = await startProvider()
  const running = await launchApp({ env: { OPENASSIST_E2E_WORKSPACE: workspace, PATH: `${lspBin}${delimiter}${process.env.PATH ?? process.env.Path ?? ''}` } })
  const { app, page } = running
  try {
    await enterApp(page)
    await enterCode(page)
    await resize(page, app, 1600, 900)
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await page.addStyleTag({ content: '*,*::before,*::after{animation:none!important;transition:none!important}' })
    await capture(page, app, '01-smart-entry-1600.png', 'Smart IDE Entry', 'dark')

    await openFolder(page, workspace)
    const trust = page.locator('.trust-bar-state')
    await expect(trust).toBeEnabled({ timeout: 15_000 })
    if ((await trust.getAttribute('data-trust')) !== 'trusted') await trust.click()
    await expect(trust).toHaveAttribute('data-trust', 'trusted', { timeout: 10_000 })
    await page.locator('.code-tree').getByText('src', { exact: true }).click()
    await page.locator('.code-tree').getByText('app.ts', { exact: true }).click()
    await page.locator('.code-monaco-host .monaco-editor').first().waitFor({ state: 'visible', timeout: 25_000 })
    await capture(page, app, '02-node-dark-1600.png', 'Node IDE', 'dark')
    await resize(page, app, 1366, 768)
    await capture(page, app, '03-node-dark-1366.png', 'Node IDE', 'dark')
    await resize(page, app, 1920, 1080)
    await capture(page, app, '04-node-dark-1920.png', 'Node IDE', 'dark')

    // Real task execution with output.
    await resize(page, app, 1600, 900)
    await page.getByRole('tab', { name: 'Tasks', exact: true }).click()
    await expect(page.locator('.code-tasks-panel')).toBeVisible({ timeout: 20_000 })
    await page.locator('.code-task-row[data-task-id="npm:build"] .code-task-run').click()
    const run = page.locator('.code-task-run-row[data-task-id="npm:build"]').first()
    await expect(run).toHaveAttribute('data-state', 'passed', { timeout: 60_000 })
    await run.click()
    await expect(page.locator('.code-tasks-output-pre')).toContainText('visual build complete')
    await capture(page, app, '05-task-execution-1600.png', 'Task execution', 'dark')
    // Close the bottom dock so the AI/debug views are captured at their normal
    // working height; the task execution evidence is already in view 05.
    await page.keyboard.press('Control+`')

    // Toolchain readiness from real probes.
    await page.getByRole('button', { name: 'Languages', exact: true }).click()
    await expect(page.locator('.code-readiness-card[data-kind="node"][data-level="ready"]')).toBeVisible({ timeout: 30_000 })
    await capture(page, app, '06-readiness-node-1600.png', 'Language readiness', 'dark')

    // AI Chat with grounded activity.
    await configureProvider(page, provider.baseUrl)
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await page.addStyleTag({ content: '*,*::before,*::after{animation:none!important;transition:none!important}' })
    await page.getByRole('button', { name: 'Toggle AI dock', exact: true }).click()
    const input = page.locator('.code-ai-input')
    await expect(input).toBeVisible({ timeout: 20_000 })
    await expect(input).toBeFocused()
    await input.fill('Show the deterministic baseline reply.')
    await page.getByRole('button', { name: 'Send message', exact: true }).click()
    const review = page.locator('.code-ai-review')
    await expect(review).toBeVisible({ timeout: 20_000 })
    await review.getByTestId('ai-run-action').click()
    await expect(review).toBeHidden({ timeout: 30_000 })
    await expect(page.locator('.code-ai-message[data-role="assistant"]').last()).toContainText('Visual baseline reply', { timeout: 60_000 })
    await expect(page.locator('.code-ai-activity-row[data-kind="complete"]')).toBeVisible({ timeout: 30_000 })
    await capture(page, app, '07-ai-chat-activity-1600.png', 'AI Chat activity', 'dark')

    // Real Node debugger stopped at a breakpoint.
    await page.getByRole('button', { name: 'Explorer', exact: true }).click()
    await page.locator('.code-tree').getByText('app.js', { exact: true }).click()
    await page.locator('.code-monaco-host .monaco-editor').first().waitFor({ state: 'visible', timeout: 25_000 })
    await page.locator('.code-monaco-host .view-line').nth(2).click()
    await page.keyboard.press('F9')
    await page.getByRole('button', { name: 'Run and Debug', exact: true }).click()
    await page.getByRole('button', { name: 'Launch debugger', exact: true }).click()
    await expect(page.locator('.code-debug-frame').first()).toHaveAttribute('title', /app\.js:3$/u, { timeout: 90_000 })
    await capture(page, app, '08-debugger-stopped-1600.png', 'Debugger stopped', 'dark')
    await page.getByRole('button', { name: 'Disconnect', exact: true }).click()

    // Light theme across the same workbench. The theme control lives in the
    // app Settings surface, so switch to the Agent workspace like a user would.
    await page.locator('.icon-rail').getByRole('button', { name: 'Chat', exact: true }).click()
    await page.keyboard.press('Control+,')
    const themeSelect = page.getByRole('button', { name: 'Theme', exact: true })
    await expect(themeSelect).toBeVisible({ timeout: 20_000 })
    await chooseCustomOption(page, themeSelect, 'light')
    await expect.poll(() => page.evaluate(() => document.documentElement.dataset.theme)).toBe('light')
    await page.keyboard.press('Escape')
    await page.keyboard.press('Escape')
    await enterCode(page)
    await expect(page.locator('.code-ide')).toBeVisible({ timeout: 25_000 })
    await expect(page.locator('.code-monaco-host .monaco-editor').first()).toBeVisible({ timeout: 25_000 })
    await capture(page, app, '09-node-light-1600.png', 'Node IDE', 'light')

    // Multi-language readiness: the honest view for toolchains that are absent.
    const multi = makeMultiLanguageWorkspace()
    await openFolder(page, multi)
    await page.getByRole('button', { name: 'Languages', exact: true }).click()
    await expect(page.locator('.code-readiness-card[data-kind="csharp"]')).toBeVisible({ timeout: 40_000 })
    // Opening a multi-language workspace legitimately starts one real re-probe. The
    // readiness section is hidden while that refresh is in flight, so wait for the
    // settled surface rather than capturing the previous/partial state.
    await page.waitForTimeout(1_500)
    await expect(page.locator('.code-readiness')).toBeVisible({ timeout: 60_000 })
    await capture(page, app, '10-multilanguage-readiness-1600.png', 'Multi-language readiness', 'light')

    writeFileSync(join(shots, 'manifest.json'), `${JSON.stringify({
      policy: 'Session Q current capture. Screenshots are captured at a fixed viewport, reduced motion, zoom 1 and an isolated profile. They are compared perceptually against session-q/baseline by scripts/visual-compare.mjs; a baseline replacement requires --approve --reason and is never automatic.',
      host: { platform: process.platform, dpr: await page.evaluate(() => window.devicePixelRatio) },
      captured: manifest
    }, null, 2)}\n`, 'utf8')
    rmSync(multi, { recursive: true, force: true })
  } finally {
    provider.close()
    await closeApp(running)
    await rmSync(workspace, { recursive: true, force: true })
  }
})
