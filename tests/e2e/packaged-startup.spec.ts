import { execFileSync } from 'node:child_process'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { _electron as electron, expect, test } from 'playwright/test'
import { closeApp, declineWorkspaceSetup, enterApp, enterCode, launchApp, makeFixtureRepo, openFolder } from './harness'

const executable = process.env.SXCLAW_PACKAGED_EXECUTABLE
test('packaged editor retries a transient file navigation in the same window', async () => {
  test.skip(!executable)
  const folder = await mkdtemp(join(tmpdir(), 'SXCLAW retry '))
  await writeFile(join(folder, 'main.cpp'), 'int main() { return 0; }')
  const running = await launchApp()
  try {
    await enterApp(running.page)
    await running.app.evaluate(({ BrowserWindow }) => {
      const original = BrowserWindow.prototype.loadFile
      // Inject one failure only in this disposable test process. The retry
      // must load the real packaged document with its original routing.
      BrowserWindow.prototype.loadFile = function (filename, options) {
        if (!filename.endsWith('index.html')) return original.call(this, filename, options)
        BrowserWindow.prototype.loadFile = original
        Object.assign(this, { failedOnce: true })
        return Promise.reject(Object.assign(new Error('ERR_FAILED (-2) loading local file'), { code: 'ERR_FAILED' }))
      }
    })
    const opened = running.app.waitForEvent('window')
    await running.page.evaluate(async path => {
      await (window as unknown as {
        desktopApi: { window: { openNew(input: { path: string }): Promise<unknown> } }
      }).desktopApi.window.openNew({ path })
    }, folder)
    const second = await opened
    await expect.poll(() => second.url()).toMatch(/^file:.*index\.html/)
    const shell = second.locator('.app-shell')
    await expect(shell.or(second.getByRole('button', { name: /continue offline/i }))).toBeVisible({ timeout: 45000 })
    if (!(await shell.isVisible())) await enterApp(second)
    await enterCode(second)
    await expect(second.locator('.code-tree')).toContainText('main.cpp', { timeout: 30000 })
    const win = await running.app.browserWindow(second)
    expect(await win.evaluate(window => Reflect.get(window, 'failedOnce'))).toBe(true)
    expect(running.app.windows()).toHaveLength(2)
    await declineWorkspaceSetup(second)
  } finally {
    await closeApp(running)
    await rm(folder, { recursive: true, force: true })
  }
})

test('Explorer folder invocation enters the native editor and reuses its window', async ({}, info) => {
  test.skip(!executable)
  test.setTimeout(120_000)
  const folder = await mkdtemp(join(tmpdir(), 'SXCLAW folder & project '))
  await writeFile(join(folder, 'main.cpp'), 'int main() { return 0; }')
  const running = await launchApp({ args: ['--open-folder', folder] })
  try {
    await enterApp(running.page)
    await expect(running.page.locator('.code-ide')).toHaveAttribute('data-family', 'desktop')
    await expect(running.page.locator('.code-tree')).toContainText('main.cpp')
    execFileSync(executable!, [`--user-data-dir=${running.profile}`, '--open-folder', folder], { timeout: 20000 })
    expect(running.app.windows()).toHaveLength(1)
    await declineWorkspaceSetup(running.page)
    await running.page.locator('.code-tree').getByText('main.cpp', { exact: true }).click()
    await expect(running.page.locator('.code-monaco-host .view-lines')).toContainText('int main')
    const editor = await running.page.locator('.code-editor-column').boundingBox()
    const files = await running.page.locator('.code-sidebar').boundingBox()
    const assistant = await running.page.locator('.code-ai-sidebar').boundingBox()
    expect(files && editor && files.x + files.width <= editor.x + 1).toBe(true)
    expect(editor && assistant && editor.x + editor.width <= assistant.x + 1).toBe(true)
    await expect(running.page.locator('.code-editor-column .code-bottom-panel')).toHaveAttribute('data-collapsed', 'true')
    for (const theme of ['dark', 'light']) {
      if (await running.page.locator('html').getAttribute('data-theme') !== theme) {
        await running.page.getByRole('button', { name: 'Toggle theme', exact: true }).click()
      }
      await expect(running.page.locator('html')).toHaveAttribute('data-theme', theme)
      if (theme === 'dark') {
        const projectActions = running.page.locator('.code-project-menu-button')
        await projectActions.click()
        // The project menu uses the overlay token, not the editor surface.
        await expect(running.page.getByRole('menu', { name: 'Project' })).toHaveCSS('background-color', 'rgb(37, 37, 40)')
        await projectActions.click()
        for (const selector of ['.title-bar', '.icon-rail', '.code-topbar', '.code-sidebar', '.code-ai-dock', '.monaco-editor-background']) {
          const surface = running.page.locator(selector).first()
          await expect(surface).toBeVisible()
          // Pin opaque charcoal surfaces. The shell has a slight blue tint
          // and Monaco has a separate neutral editor colour.
          await expect.poll(() => surface.evaluate(el => getComputedStyle(el).backgroundColor),
            { message: selector + ' uses a charcoal surface' })
            .toMatch(/^rgb\((23, 23, 25|28, 28, 30|33, 33, 35|36, 36, 36|37, 37, 40|41, 41, 44)\)$/)
        }
      }
      const marks = running.page.locator('img.sx-brand-symbol:visible')
      await expect.poll(() => marks.count()).toBeGreaterThanOrEqual(2)
      await expect.poll(() => marks.evaluateAll(images => images.every(image =>
        image instanceof HTMLImageElement && image.complete && image.naturalWidth > 0
      ))).toBe(true)
      await running.page.screenshot({ path: info.outputPath('desktop-' + theme + '.png') })
    }
  } finally {
    await closeApp(running)
    await rm(folder, { recursive: true, force: true })
  }
})
const protocolRegistration = (): string => {
  try { return execFileSync('reg.exe', ['query', 'HKCU\\Software\\Classes\\axiom', '/s'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }) }
  catch (error) {
    const result = error as { status?: number; stdout?: string; stderr?: string }
    if (result.status === 1) return `absent: ${result.stderr ?? ''}`
    throw error
  }
}

test('packaged first run uses no development variables, loads native modules and preserves protocol registration', async ({}, testInfo) => {
  test.skip(!executable, 'Requires a separately built Windows executable; source Electron is not package acceptance.')
  test.setTimeout(180_000)
  const profile = await mkdtemp(join(tmpdir(), 'sxclaw-packaged-normal-'))
  // Child processes inherit the launch directory. Keep it separate from the
  // disposable Electron profile so cleanup tests handles on the profile alone.
  const launchDirectory = tmpdir()
  const repo = await makeFixtureRepo()
  const before = protocolRegistration()
  const env = Object.fromEntries(Object.entries(process.env).filter(([key, value]) =>
    value !== undefined && !key.startsWith('OPENASSIST_') && !key.startsWith('MAIN_VITE_') &&
    !key.startsWith('ELECTRON_') && !key.startsWith('SXCLAW_')
  )) as Record<string, string>
  const start = performance.now()
  const app = await electron.launch({ executablePath: resolve(executable!), args: [`--user-data-dir=${profile}`], cwd: launchDirectory, env, timeout: 45_000 })
  try {
    const page = await app.firstWindow()
    const firstWindowMs = performance.now() - start
    const identity = await app.evaluate(({ app, safeStorage }) => {
      const { createRequire } = process.getBuiltinModule('module')
      const require = createRequire(app.getAppPath() + '/package.json')
      const Database = require('better-sqlite3')
      const database = new Database(':memory:')
      const databaseRow = database.prepare('SELECT 42 AS value').get()
      database.close()
      const onnx = require('onnxruntime-node')
      const pty = require('node-pty')
      return { packaged: app.isPackaged, appPath: app.getAppPath(), executable: process.execPath, cwd: process.cwd(), userData: app.getPath('userData'), version: app.getVersion(), e2e: process.env.OPENASSIST_E2E ?? null, rendererOverride: process.env.ELECTRON_RENDERER_URL ?? null, databaseRow, onnxLoaded: typeof onnx.InferenceSession.create === 'function', ptyLoaded: typeof pty.spawn === 'function', safeStorageAvailable: safeStorage.isEncryptionAvailable() }
    })
    expect(identity.packaged).toBe(true)
    expect(identity.e2e).toBeNull()
    expect(identity.rendererOverride).toBeNull()
    expect(identity.databaseRow).toEqual({ value: 42 })
    expect(identity.onnxLoaded).toBe(true)
    expect(identity.ptyLoaded).toBe(true)
    expect(resolve(identity.cwd)).toBe(resolve(launchDirectory))
    expect(resolve(identity.userData)).toBe(resolve(profile))
    await enterApp(page)
    await enterCode(page)
    await openFolder(page, repo)
    await page.locator('.code-tree').getByText('README.md', { exact: true }).click()
    await expect(page.locator('.code-monaco-host')).toContainText('Fixture', { timeout: 25_000 })
    const usableEditorMs = performance.now() - start
    await page.locator('.code-monaco-host .monaco-editor').click()
    await page.keyboard.press('Control+A')
    await page.keyboard.insertText('# Packaged acceptance\nSaved by the actual executable.\n')
    await page.locator('.code-save-button').click()
    await expect.poll(() => readFile(join(repo, 'README.md'), 'utf8')).toBe('# Packaged acceptance\nSaved by the actual executable.\n')
    const nativeWorkers = await page.evaluate(async () => {
      const environment = (window as unknown as { MonacoEnvironment: { getWorker: (id: string, label: string) => Worker } }).MonacoEnvironment
      const replies: Array<{ label: string; initialized: boolean }> = []
      for (const label of ['editorWorkerService', 'json', 'css', 'html', 'typescript']) {
        const worker = environment.getWorker('packaged-acceptance', label)
        try {
          const initialized = await new Promise<boolean>((resolveReply, reject) => {
            const timer = setTimeout(() => reject(new Error(`No packaged ${label} worker reply`)), 10_000)
            worker.onerror = event => { clearTimeout(timer); reject(new Error(event.message)) }
            worker.onmessage = event => {
              if (event.data.type === 1 && event.data.seq === '1') {
                clearTimeout(timer)
                if (event.data.err) reject(new Error(JSON.stringify(event.data.err)))
                else resolveReply(true)
              }
            }
            worker.postMessage('initialize')
            if (label !== 'editorWorkerService') {
              // Language workers consume their createData message before the
              // shared editor RPC bootstrap (Monaco internal/common/initialize).
              worker.postMessage({ languageId: label, languageSettings: { schemas: [] }, options: { data: {} }, compilerOptions: {}, extraLibs: {}, inlayHintsOptions: {} })
            }
            worker.postMessage({ vsWorker: 1, req: '1', channel: 'default', method: '$initialize', args: [1], type: 0 })
          })
          replies.push({ label, initialized })
        } finally { worker.terminate() }
      }
      return replies
    })
    expect(nativeWorkers).toHaveLength(5)
    expect(nativeWorkers.every(worker => worker.initialized)).toBe(true)
    const metrics = await app.evaluate(({ app }) => app.getAppMetrics().map(row => ({ type: row.type, name: row.name, workingSetSize: row.memory.workingSetSize })))
    await page.screenshot({ path: testInfo.outputPath('packaged-normal-editor.png') })
    await testInfo.attach('packaged-editor', { path: testInfo.outputPath('packaged-normal-editor.png'), contentType: 'image/png' })
    await testInfo.attach('packaged-runtime-evidence', { body: Buffer.from(JSON.stringify({ identity, firstWindowMs, usableEditorMs, nativeWorkers, metrics, renderer: page.url(), note: 'First profile, not OS-cache-cold; includes real bundled-runtime setup and UI navigation. No dev server, source app argument or E2E variables.' }, null, 2)), contentType: 'application/json' })
  } catch (error) {
    await testInfo.attach('packaged-startup-error', { body: Buffer.from(String(error instanceof Error ? error.stack : error)), contentType: 'text/plain' })
    console.error(error)
    throw error
  } finally {
    // On early startup failure no renderer close-handshake may exist. Destroy
    // only this fixture's windows, then let the app release its owned services.
    await app.evaluate(({ BrowserWindow }) => { for (const window of BrowserWindow.getAllWindows()) window.destroy() }).catch(() => undefined)
    await closeApp({ app, profile })
    const after = protocolRegistration()
    expect(after).toBe(before)
    await rm(repo, { recursive: true, force: true })
  }
})
