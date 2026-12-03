/**
 * Session Y: real Electron Flutter/Dart metadata/navigation and safe unavailable runtime.
 * Fixtures are source/package metadata only; they never impersonate a Flutter SDK, device,
 * VM service or debug adapter. No Pub download, Flutter command or runtime process is started.
 */
import { createHash } from 'node:crypto'
import { existsSync } from 'node:fs'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { expect, test, type Locator, type Page } from 'playwright/test'
import { closeApp, enterApp, enterCode, launchApp, openFolder, projectRoot, type RunningApp } from './harness'

const evidenceRoot = join(projectRoot, 'docs', 'implementation', 'session-y-evidence')
const clean = (path: string): Promise<void> => rm(path, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 })
const write = async (root: string, path: string, text: string): Promise<void> => {
  const file = join(root, path); await mkdir(dirname(file), { recursive: true }); await writeFile(file, text, 'utf8')
}
const missingToolEnv = (root: string): Record<string, string> => ({
  FLUTTER_ROOT: join(root, 'absent-flutter'),
  DART_SDK: join(root, 'absent-dart'),
  PUB_CACHE: join(root, 'absent-pub-cache')
})

async function flutterFixture(root: string, name = 'SessionYFlutter'): Promise<string[]> {
  const files: Record<string, string> = {
    'pubspec.yaml': [
      `name: ${name.toLowerCase()}`, 'description: Session Y bounded fixture', 'version: 0.1.0',
      'environment:', '  sdk: ">=3.0.0 <4.0.0"', '  flutter: ">=3.24.0"',
      'dependencies:', '  flutter:', '    sdk: flutter', '  provider: ^6.1.0', '  local_helper:', '    path: packages/helper',
      'dev_dependencies:', '  flutter_test:', '    sdk: flutter',
      'flutter:', '  uses-material-design: true', '  assets:', '    - assets/data/', '  fonts:', '    - family: SessionY'
    ].join('\n'),
    'pubspec.lock': 'packages:\n  provider:\n    source: hosted\nsdks:\n  dart: ">=3.0.0 <4.0.0"\n  flutter: ">=3.24.0"\n',
    '.dart_tool/package_config.json': JSON.stringify({
      configVersion: 2,
      packages: [
        { name: 'provider', rootUri: '../hosted/pub.dev/provider-6.1.0' },
        { name: 'local_helper', rootUri: '../packages/helper' }
      ]
    }),
    'hosted/pub.dev/provider-6.1.0/README.md': 'SESSION_Y_PACKAGE_FIXTURE\n',
    'packages/helper/README.md': 'SESSION_Y_PATH_FIXTURE\n',
    '.metadata': 'project_type: app\nandroid: true\nweb: true\nwindows: true\n',
    'analysis_options.yaml': 'include: package:flutter_lints/flutter.yaml\n',
    'lib/main.dart': "import 'package:flutter/material.dart';\nconst SESSION_Y_ONLY = 'FLUTTER_Y_CONTEXT';\nvoid main() { runApp(const SizedBox()); }\n",
    'lib/model.dart': 'class SessionYModel { final String value = "FLUTTER_Y_MODEL"; }\n',
    'test/widget_test.dart': 'import "package:flutter_test/flutter_test.dart";\n',
    'integration_test/app_test.dart': 'import "package:integration_test/integration_test.dart";\n',
    'assets/data/config.json': '{"fixture":"SESSION_Y_ASSET"}\n',
    'android/README.md': 'SESSION_Y_ANDROID_DIRECTORY\n',
    'web/index.html': '<!doctype html><title>Session Y</title>\n',
    'windows/README.md': 'SESSION_Y_WINDOWS_DIRECTORY\n'
  }
  for (const [path, content] of Object.entries(files)) await write(root, path, content)
  return Object.keys(files)
}
async function dartFixture(root: string): Promise<string[]> {
  const files: Record<string, string> = {
    'pubspec.yaml': 'name: session_y_dart\nenvironment:\n  sdk: ">=3.0.0 <4.0.0"\nexecutables:\n  cli:\n',
    'bin/cli.dart': 'const DART_Y_ONLY = "DART_Y_CONTEXT";\nvoid main() {}\n',
    'test/cli_test.dart': 'test metadata only\n'
  }
  for (const [path, content] of Object.entries(files)) await write(root, path, content)
  return Object.keys(files)
}
async function digestSources(root: string, paths: readonly string[]): Promise<string> {
  const hash = createHash('sha256')
  for (const path of [...paths].sort()) { hash.update(path); hash.update(await readFile(join(root, path))) }
  return hash.digest('hex')
}
async function trust(page: Page): Promise<void> {
  const button = page.locator('.trust-bar-state')
  await expect(button).toBeEnabled()
  if (await button.getAttribute('data-trust') !== 'trusted') await button.click()
  await expect(button).toHaveAttribute('data-trust', 'trusted')
}
async function hierarchy(page: Page): Promise<Locator> {
  if (!await page.locator('.code-sidebar[aria-label="Explorer"]').isVisible()) await page.getByRole('button', { name: 'Explorer', exact: true }).click()
  const tree = page.locator('.code-project-hierarchy')
  await expect(tree).toBeVisible({ timeout: 30_000 })
  if (await tree.getAttribute('open') === null) await tree.locator(':scope > summary').click()
  return tree
}
async function openTreeFile(page: Page, tree: Locator, path: string, content: string): Promise<void> {
  await tree.getByRole('textbox', { name: 'Search project files', exact: true }).fill(path)
  const button = tree.getByRole('button', { name: path, exact: true }).first()
  await expect(button).toBeVisible()
  await button.click()
  await expect(page.locator('.code-monaco-host .view-lines')).toContainText(content, { timeout: 25_000 })
}
async function capture(running: RunningApp, page: Page, name: string): Promise<void> {
  await mkdir(evidenceRoot, { recursive: true })
  await page.bringToFront()
  await page.evaluate(() => new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))))
  const handle = await running.app.browserWindow(page)
  const encoded = await handle.evaluate(async (window) => (await window.webContents.capturePage()).toPNG().toString('base64'))
  await handle.dispose()
  expect(encoded.length).toBeGreaterThan(1_000)
  await writeFile(join(evidenceRoot, name), Buffer.from(encoded, 'base64'))
  await writeFile(join(evidenceRoot, name.replace(/\.png$/u, '.txt')), await page.locator('body').innerText(), 'utf8')
}
async function expectNoTask(page: Page): Promise<void> {
  const state = await page.evaluate(() => window.desktopApi.codetasks.getState())
  expect(state.ok).toBe(true)
  if (!state.ok) throw new Error(state.error.message)
  expect(state.data.runs).toEqual([])
}

test('Y-PROJECT: Flutter/Dart metadata, dependency state, Explorer navigation and restart selection', async () => {
  test.setTimeout(240_000)
  const root = await mkdtemp(join(tmpdir(), 'sxclaw-y-project-'))
  const paths = await flutterFixture(root)
  const original = await digestSources(root, paths)
  let running = await launchApp({ env: { OPENASSIST_E2E_WORKSPACE: root, ...missingToolEnv(root) } })
  try {
    let page = running.page
    await enterApp(page); await enterCode(page); await openFolder(page, root); await trust(page)
    const tree = await hierarchy(page)
    await expect(tree).toContainText('sessionyflutter')
    await expect(tree).toContainText('flutter application · static')
    await expect(tree).toContainText('Pub dependencies (4)')
    await expect(tree).toContainText('Dart source')
    await expect(tree).toContainText('Tests')
    await expect(tree).toContainText('Declared assets')
    await expect(tree).toContainText('Platform directories')
    await openTreeFile(page, tree, 'lib/main.dart', 'FLUTTER_Y_CONTEXT')
    await openTreeFile(page, tree, 'lib/model.dart', 'FLUTTER_Y_MODEL')
    await openTreeFile(page, tree, 'test/widget_test.dart', 'flutter_test')
    await openTreeFile(page, tree, 'integration_test/app_test.dart', 'integration_test')
    if (!await page.locator('.code-sidebar[aria-label="Explorer"]').isVisible()) await page.getByRole('button', { name: 'Explorer', exact: true }).click()
    await page.locator('.code-tree').getByText('assets', { exact: true }).click()
    await page.locator('.code-tree').getByText('data', { exact: true }).click()
    await page.locator('.code-tree').getByText('config.json', { exact: true }).click()
    await expect(page.locator('.code-monaco-host .view-lines')).toContainText('SESSION_Y_ASSET', { timeout: 25_000 })
    if (!await page.locator('.code-sidebar[aria-label="Explorer"]').isVisible()) await page.getByRole('button', { name: 'Explorer', exact: true }).click()
    await openTreeFile(page, tree, 'pubspec.yaml', 'local_helper')
    await openTreeFile(page, tree, 'pubspec.lock', 'provider')
    await openTreeFile(page, tree, '.dart_tool/package_config.json', 'local_helper')
    await tree.getByRole('textbox', { name: 'Search project files', exact: true }).fill('')
    await tree.locator('details.code-project-node').first().getByRole('button', { name: 'Select project in Flutter tools', exact: true }).click()
    const panel = page.locator('.code-android')
    await expect(panel).toBeVisible()
    await panel.getByRole('button', { name: 'Check Flutter', exact: true }).click()
    const modelsAfterCheck = await page.evaluate(() => window.desktopApi.env.developmentModels())
    expect(modelsAfterCheck.ok).toBe(true)
    if (!modelsAfterCheck.ok) throw new Error(modelsAfterCheck.error.message)
    expect(modelsAfterCheck.data.some((model) => model.flutterProject?.kind === 'flutter-application')).toBe(true)
    await expect(panel.getByRole('button', { name: 'Flutter project', exact: true })).toHaveAttribute('data-value', '.', { timeout: 30_000 })
    await expect(panel.getByRole('region', { name: 'Flutter', exact: true })).toContainText(/not installed|not available|missing/i, { timeout: 30_000 })
    await expect(panel.getByRole('button', { name: 'Flutter run', exact: true })).toHaveCount(0)
    await expect(panel.getByRole('button', { name: 'Hot reload', exact: true })).toHaveCount(0)
    await expect(panel.getByRole('button', { name: 'Hot restart', exact: true })).toHaveCount(0)
    await panel.scrollIntoViewIfNeeded()
    await capture(running, page, 'flutter-blocked-runtime.png')
    const projects = await page.evaluate(() => window.desktopApi.env.developmentModels())
    expect(projects.ok).toBe(true)
    if (!projects.ok) throw new Error(projects.error.message)
    const flutter = projects.data.find((model) => model.kind === 'flutter')?.flutterProject
    expect(flutter).toMatchObject({ kind: 'flutter-application', state: 'static', name: 'sessionyflutter' })
    expect(flutter?.packageConfig).toMatchObject({ present: true, parsed: true, packages: 2, missingPackages: [], unavailableRoots: 0 })
    expect(flutter?.entryCandidates).toEqual(['lib/main.dart'])
    expect(await page.evaluate(() => window.desktopApi.codetasks.getState())).toBeTruthy()
    await expectNoTask(page)
    const saved = await page.evaluate((workspace) => JSON.parse(localStorage.getItem(`sxclaw.flutter-selection.v1:${workspace.replace(/\\/gu, '/')}`) ?? 'null'), root)
    expect(saved).toMatchObject({ project: '', target: 'lib/main.dart', deviceId: null })
    const profile = running.profile
    await closeApp(running, false)
    running = await launchApp({ profile, env: { OPENASSIST_E2E_WORKSPACE: root, ...missingToolEnv(root) } })
    page = running.page
    if (!await page.locator('.app-shell').isVisible()) await enterApp(page)
    await enterCode(page)
    if (!await page.locator('.code-android').isVisible()) await page.getByRole('button', { name: 'Android', exact: true }).click()
    await page.locator('.code-android').getByRole('button', { name: 'Check Flutter', exact: true }).click()
    await expect(page.locator('.code-android').getByRole('button', { name: 'Flutter project', exact: true })).toHaveAttribute('data-value', '.', { timeout: 30_000 })
    await expect(page.locator('.code-tab[data-active="true"]')).toHaveAttribute('title', '.dart_tool/package_config.json', { timeout: 30_000 })
    await expect(page.locator('.code-monaco-host .view-lines')).toContainText('configVersion', { timeout: 30_000 })
    await page.locator('.code-android').scrollIntoViewIfNeeded()
    await capture(running, page, 'flutter-restored-selection.png')
    expect(await digestSources(root, paths)).toBe(original)
    expect(existsSync(join(root, 'absent-pub-cache'))).toBe(false)
  } finally { await closeApp(running); await clean(root) }
})

test('Y-WIN: closing Flutter A preserves the real running Node debugger and AI/file state in B', async () => {
  test.setTimeout(180_000)
  const rootA = await mkdtemp(join(tmpdir(), 'sxclaw-y-window-flutter-'))
  const rootB = await mkdtemp(join(tmpdir(), 'sxclaw-y-window-node-'))
  await flutterFixture(rootA, 'FlutterWindowA')
  await write(rootB, 'package.json', JSON.stringify({ name: 'node-window-y', private: true }))
  const nodeSource = 'const NODE_Y_ONLY = "NODE_WINDOW_Y_CONTEXT";\nsetInterval(() => { void NODE_Y_ONLY }, 1000);\n'
  await write(rootB, 'app.js', nodeSource)
  const running = await launchApp({ env: { OPENASSIST_E2E_WORKSPACE: rootA, ...missingToolEnv(rootA) } })
  try {
    const pageA = running.page
    await enterApp(pageA); await enterCode(pageA); await openFolder(pageA, rootA); await trust(pageA)
    const pending = running.app.waitForEvent('window')
    const opened = await pageA.evaluate((path) => window.desktopApi.window.openNew({ path }), rootB)
    expect(opened.ok).toBe(true)
    const pageB = await pending; await pageB.waitForLoadState('domcontentloaded')
    if (!await pageB.locator('.app-shell').isVisible()) await enterApp(pageB)
    await enterCode(pageB); await trust(pageB)
    if (!await pageB.locator('.code-sidebar[aria-label="Explorer"]').isVisible()) await pageB.getByRole('button', { name: 'Explorer', exact: true }).click()
    await pageB.locator('.code-tree').getByText('app.js', { exact: true }).click()
    await expect(pageB.locator('.code-monaco-host .view-lines')).toContainText('NODE_WINDOW_Y_CONTEXT', { timeout: 25_000 })
    const aiToggle = pageB.getByRole('button', { name: 'Toggle AI dock', exact: true })
    if (await aiToggle.getAttribute('aria-pressed') !== 'true') await aiToggle.click()
    const aiInput = pageB.locator('.code-ai-input')
    await expect(aiInput).toBeVisible()
    await expect(aiInput).toBeDisabled()
    await expect(aiInput).toHaveValue('')
    const aiContext = () => pageB.evaluate(() => window.desktopApi.codeai.context({ message: '', modelRef: null, activeFile: 'app.js', selection: null, openTabs: ['app.js'], mentions: [], includeOpenTabs: false, includeProject: false, includeDiagnostics: false, includeBuild: false, includeTests: false, searchQuery: null, budgetTokens: 1000 }))
    const beforeContext = await aiContext()
    expect(beforeContext.ok).toBe(true)
    if (!beforeContext.ok) throw new Error(beforeContext.error.message)
    expect(beforeContext.data.items.some((item) => item.path === 'app.js' && item.content.includes('NODE_WINDOW_Y_CONTEXT'))).toBe(true)
    expect(JSON.stringify(beforeContext.data)).not.toContain('FLUTTER_Y_CONTEXT')
    const beforeSessions = await pageB.evaluate(() => window.desktopApi.codechat.listSessions())
    expect(beforeSessions.ok).toBe(true)
    const debug = await pageB.evaluate(() => window.desktopApi.dap.launch({ adapterId: 'node-inspector', program: 'app.js', args: [], stopOnEntry: false, breakpoints: [] }))
    expect(debug.ok).toBe(true)
    if (!debug.ok) throw new Error(debug.error.message)
    await expect.poll(async () => { const result = await pageB.evaluate(() => window.desktopApi.dap.listSessions()); return result.ok ? result.data.sessions.find((session) => session.id === debug.data.id)?.state : 'error' }).toBe('running')
    const flutterStatus = await pageA.evaluate(() => window.desktopApi.codeandroid.flutterStatus())
    expect(flutterStatus.ok).toBe(true)
    if (!flutterStatus.ok) throw new Error(flutterStatus.error.message)
    expect(flutterStatus.data.available).toBe(false)
    expect(flutterStatus.data.devices).toEqual([])
    const flutterA = await pageA.evaluate(() => window.desktopApi.env.developmentModels())
    const flutterB = await pageB.evaluate(() => window.desktopApi.env.developmentModels())
    expect(flutterA.ok && flutterA.data.some((model) => model.flutterProject?.name === 'flutterwindowa')).toBe(true)
    expect(flutterB.ok && flutterB.data.some((model) => model.flutterProject !== undefined)).toBe(false)
    await pageA.getByRole('button', { name: 'Android', exact: true }).click()
    await pageA.getByRole('region', { name: 'Flutter', exact: true }).getByRole('button', { name: 'Check Flutter', exact: true }).click()
    await expect(pageA.getByRole('region', { name: 'Flutter', exact: true })).toContainText(/not installed|not available|missing/i, { timeout: 30_000 })
    await expect(pageA.locator('.code-android').getByRole('button', { name: 'Flutter run', exact: true })).toHaveCount(0)
    await pageA.locator('.code-android').scrollIntoViewIfNeeded()
    await capture(running, pageA, 'flutter-window-a-blocked.png')
    await pageA.close()
    await expect.poll(async () => { const result = await pageB.evaluate(() => window.desktopApi.dap.listSessions()); return result.ok ? result.data.sessions.find((session) => session.id === debug.data.id)?.state : 'error' }).toBe('running')
    await expect(aiInput).toBeDisabled()
    await expect(aiInput).toHaveValue('')
    await expect(pageB.locator('.code-monaco-host .view-lines')).toContainText('NODE_WINDOW_Y_CONTEXT')
    const afterContext = await aiContext()
    expect(afterContext).toEqual(beforeContext)
    expect(await pageB.evaluate(() => window.desktopApi.codechat.listSessions())).toEqual(beforeSessions)
    expect(await readFile(join(rootB, 'app.js'), 'utf8')).toBe(nodeSource)
    await capture(running, pageB, 'node-window-b-survives-flutter-close.png')
    const stopped = await pageB.evaluate((sessionId) => window.desktopApi.dap.control({ sessionId, action: 'disconnect' }), debug.data.id)
    expect(stopped.ok).toBe(true)
  } finally { await closeApp(running); await clean(rootA); await clean(rootB) }
})

// Standalone Dart is metadata/navigation only in this session; no Dart SDK acceptance is claimed.
test('Y-DART: a standalone Dart package stays distinct and offers no Flutter runtime action', async () => {
  test.setTimeout(180_000)
  const root = await mkdtemp(join(tmpdir(), 'sxclaw-y-dart-'))
  const paths = await dartFixture(root)
  const original = await digestSources(root, paths)
  const running = await launchApp({ env: { OPENASSIST_E2E_WORKSPACE: root, ...missingToolEnv(root) } })
  try {
    const page = running.page
    await enterApp(page); await enterCode(page); await openFolder(page, root); await trust(page)
    const tree = await hierarchy(page)
    await expect(tree).toContainText('session_y_dart')
    await expect(tree).toContainText('dart console package · static')
    await expect(tree).toContainText('Application entry points')
    await openTreeFile(page, tree, 'bin/cli.dart', 'DART_Y_CONTEXT')
    await openTreeFile(page, tree, 'test/cli_test.dart', 'test metadata only')
    const models = await page.evaluate(() => window.desktopApi.env.developmentModels())
    expect(models.ok).toBe(true)
    if (!models.ok) throw new Error(models.error.message)
    const dart = models.data.find((model) => model.kind === 'dart')?.flutterProject
    expect(dart).toMatchObject({ kind: 'dart-console-package', entryCandidates: ['bin/cli.dart'] })
    const detected = await page.evaluate(() => window.desktopApi.codetasks.detect())
    expect(detected.ok).toBe(true)
    if (!detected.ok) throw new Error(detected.error.message)
    const tasks = await page.evaluate(() => window.desktopApi.codetasks.getState())
    expect(tasks.ok).toBe(true)
    if (!tasks.ok) throw new Error(tasks.error.message)
    expect(tasks.data.tasks.filter((task) => task.source === 'flutter').map((task) => task.argv)).toEqual([
      ['dart', 'pub', 'get'],
      ['dart', 'test'],
      ['dart', 'test', 'test/cli_test.dart']
    ])
    await expect(page.getByRole('region', { name: 'Flutter', exact: true })).toHaveCount(0)
    await expect(page.locator('.code-android')).toHaveCount(0)
    await expect(page.locator('.code-languages-error')).toHaveCount(0)
    await expectNoTask(page)
    await capture(running, page, 'dart-package-distinct.png')
    expect(await digestSources(root, paths)).toBe(original)
  } finally { await closeApp(running); await clean(root) }
})
