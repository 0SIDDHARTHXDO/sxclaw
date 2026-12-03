/**
 * Session X: real Electron Android metadata/navigation and safe unavailable builds.
 * Fixtures are source-only, never a fake SDK/JDK/Gradle distribution or APK.
 * The poisoned launchers MUST NOT execute; their only behavior is a sentinel write.
 */
import { createHash } from 'node:crypto'
import { existsSync } from 'node:fs'
import { chmod, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { chooseCustomOption } from './custom-select'
import { expect, test, type Locator, type Page } from 'playwright/test'
import { closeApp, enterApp, enterCode, launchApp, openFolder, projectRoot, type RunningApp } from './harness'

const evidenceRoot = join(projectRoot, 'docs', 'implementation', 'session-x-evidence')
const clean = (path: string) => rm(path, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 })
const write = async (root: string, path: string, text: string): Promise<void> => {
  const file = join(root, path); await mkdir(dirname(file), { recursive: true }); await writeFile(file, text, 'utf8')
}
const sdkEnv = (root: string): Record<string, string> => ({
  // These locations deliberately do not exist. Nothing impersonates installed tools.
  JAVA_HOME: join(root, 'absent-jdk'), ANDROID_HOME: join(root, 'absent-sdk'), ANDROID_SDK_ROOT: join(root, 'absent-sdk'),
  GRADLE_HOME: join(root, 'absent-gradle'), GRADLE_USER_HOME: join(root, 'absent-gradle-cache')
})
const manifest = '<manifest xmlns:android="http://schemas.android.com/apk/res/android"><application android:label="@string/app_name"><activity android:name=".MainActivity" android:exported="true"><intent-filter><action android:name="android.intent.action.MAIN"/><category android:name="android.intent.category.LAUNCHER"/></intent-filter></activity></application></manifest>\n'

async function androidFixture(root: string, name = 'SessionXAndroid'): Promise<string[]> {
  const files: Record<string, string> = {
    'settings.gradle.kts': `pluginManagement { repositories { google(); mavenCentral(); gradlePluginPortal() } }\nrootProject.name = "${name}"\ninclude(":app", ":lib")\n`,
    'build.gradle.kts': 'plugins {\n id("com.android.application") version "8.7.3" apply false\n id("com.android.library") version "8.7.3" apply false\n}\n',
    'app/build.gradle.kts': 'plugins { id("com.android.application") }\nandroid {\n namespace = "com.sessionx.app"\n compileSdk = 35\n defaultConfig { applicationId = "com.sessionx.app"; minSdk = 24; targetSdk = 35 }\n}\n',
    'lib/build.gradle.kts': 'plugins { id("com.android.library") }\nandroid { namespace = "com.sessionx.lib"; compileSdk = 35; defaultConfig { minSdk = 24 } }\n',
    'app/src/main/AndroidManifest.xml': manifest,
    'lib/src/main/AndroidManifest.xml': '<manifest/>\n',
    'app/src/main/kotlin/MainActivity.kt': 'package com.sessionx.app\nclass MainActivity : android.app.Activity() { val androidWindowMarker = "ANDROID_X_ONLY" }\n',
    'app/src/main/java/Helper.java': 'package com.sessionx.app;\npublic final class Helper { public static final String VALUE = "ANDROID_JAVA_X"; }\n',
    'app/src/main/res/values/strings.xml': '<resources><string name="app_name">Session X resource</string></resources>\n',
    'app/src/main/assets/config.json': '{"fixture":"SESSION_X_ASSET"}\n',
    'app/src/test/java/LocalTest.java': 'package com.sessionx.app;\npublic class LocalTest { }\n',
    'app/src/androidTest/kotlin/DeviceTest.kt': 'package com.sessionx.app\nclass DeviceTest\n',
    'lib/src/main/kotlin/Library.kt': 'package com.sessionx.lib\nclass Library { val identity = "LIBRARY_X_ONLY" }\n',
    'gradle/wrapper/gradle-wrapper.properties': `distributionUrl=https\\://services.gradle.org/distributions/gradle-8.9-bin.zip\ndistributionSha256Sum=${'0'.repeat(64)}\n`
  }
  // The checksum is an unfulfilled fixture declaration, not evidence of a real archive.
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
async function tree(page: Page): Promise<Locator> {
  if (!await page.locator('.code-sidebar[aria-label="Explorer"]').isVisible()) await page.getByRole('button', { name: 'Explorer', exact: true }).click()
  const hierarchy = page.locator('.code-project-hierarchy')
  await expect(hierarchy).toBeVisible({ timeout: 30_000 })
  if (await hierarchy.getAttribute('open') === null) await hierarchy.locator(':scope > summary').click()
  return hierarchy
}
async function openTreeFile(page: Page, hierarchy: Locator, path: string, content: string): Promise<void> {
  await hierarchy.getByRole('textbox', { name: 'Search project files', exact: true }).fill(path)
  const button = hierarchy.getByRole('button', { name: path, exact: true })
  await expect(button).toBeVisible()
  await button.click()
  await expect(page.locator('.code-monaco-host .view-lines')).toContainText(content, { timeout: 25_000 })
}
async function capture(running: RunningApp, page: Page, name: string): Promise<void> {
  await mkdir(evidenceRoot, { recursive: true })
  await page.bringToFront()
  // Electron capturePage may otherwise return the pre-scroll compositor frame.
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
async function assertUnavailable(page: Page, module = 'app', variant = 'debug'): Promise<void> {
  const readiness = await page.evaluate(({ module, variant }) => window.desktopApi.codeandroid.buildReadiness({ project: '', module, variant }), { module, variant })
  expect(readiness.ok).toBe(true)
  if (!readiness.ok) throw new Error(readiness.error.message)
  expect(readiness.data).toMatchObject({ ready: false, gradleVersion: '8.9', agpVersion: '8.7.3', distributionState: 'missing' })
  await expect(readiness.data.blockers).not.toEqual([])
  expect(readiness.data.blockers).toEqual(expect.arrayContaining([expect.stringContaining('E-ANDROID-GRADLE-DISTRIBUTION')]))
  for (const action of ['assemble', 'test', 'clean', 'rebuild'] as const) {
    const result = await page.evaluate(({ module, variant, action }) => window.desktopApi.codeandroid.build({ project: '', module, variant, action }), { module, variant, action })
    expect(result.ok).toBe(false)
    if (!result.ok) expect(result.error.message).toContain('No verified exact local Gradle distribution exists')
  }
  await expectNoTask(page)
}

test('X-PROJECT: Android app/library Explorer navigation, blocked offline actions and restart selection', async () => {
  test.setTimeout(240_000)
  const root = await mkdtemp(join(tmpdir(), 'sxclaw-x-project-'))
  const paths = await androidFixture(root)
  const original = await digestSources(root, paths)
  let running = await launchApp({ env: { OPENASSIST_E2E_WORKSPACE: root, ...sdkEnv(root) } })
  try {
    let page = running.page
    await enterApp(page); await enterCode(page); await openFolder(page, root); await trust(page)
    const hierarchy = await tree(page)
    await expect(hierarchy).toContainText('SessionXAndroid')
    await expect(hierarchy.locator('summary').filter({ hasText: /^:app/ })).toContainText('application')
    await expect(hierarchy.locator('summary').filter({ hasText: /^:lib/ })).toContainText('library')
    await expect(hierarchy).toContainText('Unit tests · test')
    await expect(hierarchy).toContainText('Instrumented tests · androidTest')
    await openTreeFile(page, hierarchy, 'app/src/main/kotlin/MainActivity.kt', 'ANDROID_X_ONLY')
    await openTreeFile(page, hierarchy, 'app/src/main/java/Helper.java', 'ANDROID_JAVA_X')
    await openTreeFile(page, hierarchy, 'app/src/main/res/values/strings.xml', 'Session X resource')
    await capture(running, page, 'android-resource-navigation.png')
    await openTreeFile(page, hierarchy, 'app/src/main/assets/config.json', 'SESSION_X_ASSET')
    await openTreeFile(page, hierarchy, 'app/src/main/AndroidManifest.xml', 'android.intent.action.MAIN')
    await openTreeFile(page, hierarchy, 'app/build.gradle.kts', 'com.sessionx.app')
    await openTreeFile(page, hierarchy, 'app/src/test/java/LocalTest.java', 'LocalTest')
    await openTreeFile(page, hierarchy, 'app/src/androidTest/kotlin/DeviceTest.kt', 'DeviceTest')
    await openTreeFile(page, hierarchy, 'lib/src/main/kotlin/Library.kt', 'LIBRARY_X_ONLY')
    await hierarchy.getByRole('textbox', { name: 'Search project files', exact: true }).fill('')
    await capture(running, page, 'android-project-explorer.png')
    const library = hierarchy.locator('details.code-project-node').filter({ has: page.locator(':scope > summary').filter({ hasText: /^:lib/ }) })
    await expect(library).toHaveCount(1)
    await library.getByRole('button', { name: 'Select module in Android tools', exact: true }).click()
    const panel = page.locator('.code-android')
    await expect(panel.getByLabel(/^Module/u)).toHaveAttribute('data-value', 'lib')
    await chooseCustomOption(page, panel.getByLabel(/^Build variant/u), 'release')
    await expect(panel).toContainText('8.7.3')
    await expect(panel).toContainText('E-ANDROID-GRADLE-DISTRIBUTION', { timeout: 30_000 })
    // Scope to the action row: the variant field's own label is "Build variant" too, so a
    // panel-wide role query would also match that select trigger.
    const actions = panel.locator('.code-android-actions')
    for (const name of ['Build variant', 'Rebuild', 'Clean', 'Test (local JVM)', 'Test (instrumented)']) await expect(actions.getByRole('button', { name, exact: true })).toBeDisabled()
    await expect(panel.locator('.code-android-apk')).toHaveCount(0)
    await assertUnavailable(page, 'lib', 'release')
    await panel.getByLabel(/^Build variant/u).scrollIntoViewIfNeeded()
    await capture(running, page, 'android-blocked-library-release.png')
    const saved = await page.evaluate((workspace) => JSON.parse(localStorage.getItem(`sxclaw.android-selection.v1:${workspace.replace(/\\/gu, '/')}`) ?? 'null'), root)
    expect(saved).toMatchObject({ project: '', module: 'lib', variant: 'release', serial: null })
    const profile = running.profile
    await closeApp(running, false)
    running = await launchApp({ profile, env: { OPENASSIST_E2E_WORKSPACE: root, ...sdkEnv(root) } })
    page = running.page
    if (!await page.locator('.app-shell').isVisible()) await enterApp(page)
    await enterCode(page)
    await expect(page.locator('.code-ide')).toBeVisible()
    if (!await page.locator('.code-android').isVisible()) await page.getByRole('button', { name: 'Android', exact: true }).click()
    await expect(page.locator('.code-android').getByLabel(/^Module/u)).toHaveAttribute('data-value', 'lib', { timeout: 30_000 })
    await expect(page.locator('.code-android').getByLabel(/^Build variant/u)).toHaveAttribute('data-value', 'release')
    await expect(page.locator('.code-monaco-host .view-lines')).toContainText('LIBRARY_X_ONLY', { timeout: 30_000 })
    await expect(page.locator('.code-android-actions').getByRole('button', { name: 'Build variant', exact: true })).toBeDisabled()
    await page.locator('.code-android').getByLabel(/^Build variant/u).scrollIntoViewIfNeeded()
    await capture(running, page, 'android-restored-selection.png')
    expect(await digestSources(root, paths)).toBe(original)
    expect(existsSync(join(root, 'gradle/wrapper/gradle-wrapper.jar'))).toBe(false)
    expect(existsSync(join(root, 'absent-gradle-cache'))).toBe(false)
  } finally { await closeApp(running); await clean(root) }
})

test('X-SAFE: trusted Android status never runs poisoned workspace version probes or Gradle bootstrap', async () => {
  test.setTimeout(180_000)
  const root = await mkdtemp(join(tmpdir(), 'sxclaw-x-poison-'))
  const paths = await androidFixture(root, 'PoisonedAndroid')
  const sentinel = join(root, 'UNAUTHORIZED_PROBE_EXECUTED.txt')
  const bin = join(root, 'node_modules', '.bin')
  await mkdir(bin, { recursive: true })
  for (const name of ['java', 'javac', 'gradle', 'kotlinc', 'adb', 'emulator', 'sdkmanager', 'avdmanager']) {
    if (process.platform === 'win32') {
      const path = `node_modules/.bin/${name}.cmd`
      await write(root, path, `@echo off\r\n>>"${sentinel}" echo ${name}\r\nexit /b 79\r\n`); paths.push(path)
    } else {
      const path = `node_modules/.bin/${name}`
      await write(root, path, `#!/bin/sh\nprintf '%s\\n' '${name}' >> '${sentinel}'\nexit 79\n`); await chmod(join(root, path), 0o755); paths.push(path)
    }
  }
  // No Gradle bootstrap script or JAR is supplied. Metadata is real; execution is unavailable.
  const original = await digestSources(root, paths)
  const pathKey = Object.keys(process.env).find((key) => key.toLowerCase() === 'path') ?? 'PATH'
  const inherited = process.env[pathKey] ?? ''
  const running = await launchApp({ env: { OPENASSIST_E2E_WORKSPACE: root, ...sdkEnv(root), [pathKey]: `${bin}${process.platform === 'win32' ? ';' : ':'}${inherited}` } })
  try {
    const page = running.page
    await enterApp(page); await enterCode(page); await openFolder(page, root); await trust(page)
    expect(existsSync(sentinel)).toBe(false)
    for (let i = 0; i < 2; i += 1) {
      const status = await page.evaluate(() => window.desktopApi.codeandroid.status())
      expect(status.ok).toBe(true)
      if (!status.ok) throw new Error(status.error.message)
      expect(status.data.projects[0]).toMatchObject({ name: 'PoisonedAndroid', metadata: 'static' })
      expect(status.data.environment.ready.gradle).toBe(false)
      expect(status.data.environment.gradle).toEqual({ path: null, version: null })
      expect(status.data.environment.kotlin).toEqual({ path: null, version: null })
      expect(existsSync(sentinel)).toBe(false)
    }
    await assertUnavailable(page)
    await page.getByRole('button', { name: 'Android', exact: true }).click()
    await expect(page.locator('.code-android')).toContainText('E-ANDROID-GRADLE-DISTRIBUTION', { timeout: 30_000 })
    await expect(page.locator('.code-android-actions').getByRole('button', { name: 'Build variant', exact: true })).toBeDisabled()
    await page.locator('.code-android').getByLabel(/^Build variant/u).scrollIntoViewIfNeeded()
    await capture(running, page, 'android-poisoned-probes-refused.png')
    expect(existsSync(sentinel)).toBe(false)
    expect(await digestSources(root, paths)).toBe(original)
    expect(existsSync(join(root, 'absent-gradle-cache'))).toBe(false)
  } finally { await closeApp(running) }  // TEMP capture
})

test('X-WIN: closing Android A preserves the real running Node debugger and AI/file state in B', async () => {
  test.setTimeout(180_000)
  const rootA = await mkdtemp(join(tmpdir(), 'sxclaw-x-window-android-'))
  const rootB = await mkdtemp(join(tmpdir(), 'sxclaw-x-window-node-'))
  await androidFixture(rootA, 'AndroidWindowA')
  await write(rootB, 'package.json', JSON.stringify({ name: 'node-window-b', private: true }))
  const nodeSource = 'const NODE_B_ONLY = "NODE_WINDOW_B_CONTEXT";\nsetInterval(() => { void NODE_B_ONLY }, 1000);\n'
  await write(rootB, 'app.js', nodeSource)
  const running = await launchApp({ env: { OPENASSIST_E2E_WORKSPACE: rootA, ...sdkEnv(rootA) } })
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
    await expect(pageB.locator('.code-monaco-host .view-lines')).toContainText('NODE_WINDOW_B_CONTEXT', { timeout: 25_000 })
    const aiToggle = pageB.getByRole('button', { name: 'Toggle AI dock', exact: true })
    if (await aiToggle.getAttribute('aria-pressed') !== 'true') await aiToggle.click()
    const aiInput = pageB.locator('.code-ai-input')
    await expect(aiInput).toBeVisible()
    // No provider is configured in this offline profile; preserve the genuine blank/disabled state.
    await expect(aiInput).toBeDisabled()
    await expect(aiInput).toHaveValue('')
    const aiContext = () => pageB.evaluate(() => window.desktopApi.codeai.context({ message: '', modelRef: null, activeFile: 'app.js', selection: null, openTabs: ['app.js'], mentions: [], includeOpenTabs: false, includeProject: false, includeDiagnostics: false, includeBuild: false, includeTests: false, searchQuery: null, budgetTokens: 1000 }))
    const beforeContext = await aiContext()
    expect(beforeContext.ok).toBe(true)
    if (!beforeContext.ok) throw new Error(beforeContext.error.message)
    expect(beforeContext.data.items.some((item) => item.path === 'app.js' && item.content.includes('NODE_WINDOW_B_CONTEXT'))).toBe(true)
    expect(JSON.stringify(beforeContext.data)).not.toContain('ANDROID_X_ONLY')
    const beforeSessions = await pageB.evaluate(() => window.desktopApi.codechat.listSessions())
    expect(beforeSessions.ok).toBe(true)
    const debug = await pageB.evaluate(() => window.desktopApi.dap.launch({ adapterId: 'node-inspector', program: 'app.js', args: [], stopOnEntry: false, breakpoints: [] }))
    expect(debug.ok).toBe(true)
    if (!debug.ok) throw new Error(debug.error.message)
    await expect.poll(async () => { const result = await pageB.evaluate(() => window.desktopApi.dap.listSessions()); return result.ok ? result.data.sessions.find((session) => session.id === debug.data.id)?.state : 'error' }).toBe('running')
    const androidA = await pageA.evaluate(() => window.desktopApi.codeandroid.status())
    const androidB = await pageB.evaluate(() => window.desktopApi.codeandroid.status())
    expect(androidA.ok && androidA.data.projects[0]?.name).toBe('AndroidWindowA')
    expect(androidB.ok && androidB.data.projects).toEqual([])
    const otherDebug = await pageA.evaluate(() => window.desktopApi.dap.listSessions())
    expect(otherDebug.ok && otherDebug.data.sessions).toEqual([])
    await assertUnavailable(pageA)
    await pageA.getByRole('button', { name: 'Android', exact: true }).click()
    await expect(pageA.locator('.code-android')).toContainText('E-ANDROID-GRADLE-DISTRIBUTION', { timeout: 30_000 })
    await pageA.locator('.code-android').getByLabel(/^Build variant/u).scrollIntoViewIfNeeded()
    await capture(running, pageA, 'android-window-a-blocked.png')
    await pageA.close()
    await expect.poll(async () => { const result = await pageB.evaluate(() => window.desktopApi.dap.listSessions()); return result.ok ? result.data.sessions.find((session) => session.id === debug.data.id)?.state : 'error' }).toBe('running')
    await expect(aiInput).toBeDisabled()
    await expect(aiInput).toHaveValue('')
    await expect(pageB.locator('.code-monaco-host .view-lines')).toContainText('NODE_WINDOW_B_CONTEXT')
    const afterContext = await aiContext()
    expect(afterContext).toEqual(beforeContext)
    expect(await pageB.evaluate(() => window.desktopApi.codechat.listSessions())).toEqual(beforeSessions)
    expect(await readFile(join(rootB, 'app.js'), 'utf8')).toBe(nodeSource)
    await capture(running, pageB, 'node-window-b-survives-android-close.png')
    const stopped = await pageB.evaluate((sessionId) => window.desktopApi.dap.control({ sessionId, action: 'disconnect' }), debug.data.id)
    expect(stopped.ok).toBe(true)
  } finally { await closeApp(running); await clean(rootA); await clean(rootB) }
})
