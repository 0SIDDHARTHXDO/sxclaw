/**
 * Shared harness for the CODE section end-to-end journeys (PRDIDE §3.3 / §13.3).
 *
 * Every journey launches the REAL built Electron app against an isolated user
 * profile, with OPENASSIST_E2E=1 so the app runs fully offline and never touches
 * Supabase or any remote provider — the suite is deterministic and needs no
 * credentials. The app is entered through the genuine "Continue offline" control
 * (the same local-first path a build without sign-in configured offers a user),
 * not a test-only backdoor.
 */

import { mkdtemp, mkdir, writeFile, rm, appendFile, cp } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { _electron as electron, type ElectronApplication, type Page } from 'playwright'
import { expect, test } from 'playwright/test'

const projectRoot = resolve(import.meta.dirname, '../..')
const executableName = process.platform === 'win32' ? 'electron.exe' : 'electron'
const packagedExecutable = process.env.SXCLAW_PACKAGED_EXECUTABLE
export const executablePath = packagedExecutable
  ? resolve(packagedExecutable)
  : join(projectRoot, 'node_modules', 'electron', 'dist', executableName)

export interface RunningApp {
  readonly app: ElectronApplication
  readonly page: Page
  readonly profile: string
}

const appProcesses = new WeakMap<ElectronApplication, ReturnType<ElectronApplication['process']>>()

export interface LaunchOptions {
  /** Previous packaged binary for in-place migration and rollback tests only. */
  readonly previousRelease?: boolean
  readonly profile?: string
  readonly env?: Readonly<Record<string, string>>
  readonly args?: readonly string[]
}

/** Launch the production build in an isolated, offline profile. */
export const launchApp = async (options: LaunchOptions = {}): Promise<RunningApp> => {
  const profile = options.profile ?? (await mkdtemp(join(tmpdir(), 'sxclaw-e2e-')))
  // npm 12's allow-scripts policy travels through npm_config_* env vars and is
  // treated as a command-line decision, which makes a project-scoped `npm ci`
  // (the E9.1 install journey) fail with EALLOWSCRIPTS. The fixture's own .npmrc
  // governs the install; the developer's global policy must not leak in.
  const inheritedEnv = Object.fromEntries(
    Object.entries(process.env).filter(
      (entry): entry is [string, string] =>
        entry[1] !== undefined && !['npm_config_allow_scripts', 'ELECTRON_RUN_AS_NODE', 'ELECTRON_RENDERER_URL', 'OPENASSIST_E2E_RENDERER_PATH'].includes(entry[0]) &&
        !/^(?:SXCLAW_REAL_|OPENASSIST_REAL_|ANDROID_(?:HOME|SDK_ROOT|AVD_HOME|USER_HOME)|ADB_SERVER_SOCKET|JAVA_TOOL_OPTIONS|JDK_JAVA_OPTIONS|_JAVA_OPTIONS|NODE_OPTIONS|PYTHONPATH|PYTHONSTARTUP|DOTNET_STARTUP_HOOKS)$/iu.test(entry[0]) &&
        !/^(?:SXCLAW_REAL_|OPENASSIST_REAL_)/u.test(entry[0])
    )
  )
  const launchedAt = performance.now()
  const previous = process.env.SXCLAW_PREVIOUS_EXECUTABLE
  if (options.previousRelease && (!packagedExecutable || !previous)) throw new Error('Two packaged binaries are required')
  const binary = options.previousRelease ? resolve(previous!) : executablePath
  const startupTimeout = process.env.SXCLAW_QA_SLOW_HOST === '1' ? 180_000 : 45_000
  const app = await electron.launch({
    executablePath: binary,
    args: [...(packagedExecutable ? [`--user-data-dir=${profile}`] : [`--user-data-dir=${profile}`, projectRoot]), ...(options.args ?? [])],
    // Exercise a non-repository working directory without making the disposable
    // user-data directory a native process cwd (Windows may retain that handle
    // after process exit). User data remains isolated by --user-data-dir.
    cwd: packagedExecutable ? tmpdir() : projectRoot,
    // Existing journeys often leave an editor buffer dirty. A native close dialog
    // would block the worker; default the TEST seam to the explicit "Discard"
    // choice. The dedicated dirty-close journey uses a choice file to exercise
    // Cancel/Discard/Save All through the real handshake.
    env: {
      ...inheritedEnv,
      OPENASSIST_E2E: '1',
      OPENASSIST_E2E_CLOSE_CHOICE: 'discard',
      ...options.env
    },
    timeout: startupTimeout
  })
  const page = await app.firstWindow({ timeout: startupTimeout })
  if (packagedExecutable) {
    try {
      const identity = await app.evaluate(({ app }) => ({
        packaged: app.isPackaged,
        executable: process.execPath,
        appPath: app.getAppPath(),
        userData: app.getPath('userData'),
        cwd: process.cwd(),
        version: app.getVersion()
      }))
      expect(identity.packaged).toBe(true)
      expect(resolve(identity.executable).toLowerCase()).toBe(binary.toLowerCase())
      expect(resolve(identity.userData).toLowerCase()).toBe(resolve(profile).toLowerCase())
      await page.waitForURL((url) => url.protocol === 'file:' && url.pathname.includes('/app.asar/out/renderer/index.html'), { timeout: 45_000 })
      const receipt = process.env.SXCLAW_PACKAGED_LAUNCH_RECEIPTS
      if (receipt) await appendFile(receipt, `${JSON.stringify({ recordedAt: new Date().toISOString(), ...identity, renderer: page.url(), launchToRendererMs: performance.now() - launchedAt })}\n`)
    } catch (error) {
      await app.close().catch(() => undefined)
      throw error
    }
  }
  appProcesses.set(app, app.process())
  const controlLog = process.env.SXCLAW_CONTROL_AUDIT
  if (controlLog) {
    const journey = test.info().title
    await page.exposeFunction('recordWorkbenchControl', (control: object) =>
      appendFile(controlLog, JSON.stringify({ journey, ...control }) + '\n'))
    const observe = () => {
      const report = (window as unknown as {recordWorkbenchControl: (entry: object) => Promise<void>}).recordWorkbenchControl
      document.addEventListener('click', event => {
        const element = event.target instanceof Element ? event.target.closest('button,summary,[role="option"],[role="tab"],[role="menuitem"],input[type="checkbox"]') : null
        if (!element) return
        const label = (element.getAttribute('aria-label') || element.getAttribute('title') || element.textContent || '').trim().replace(/\s+/gu,' ').slice(0,120)
        if (label) void report({ label, family: document.querySelector('.code-ide')?.getAttribute('data-family') ?? 'shell' }).catch(() => undefined)
      }, true)
    }
    await page.addInitScript(observe)
    await page.evaluate(observe)
  }
  return { app, page, profile }
}

export const closeApp = async ({ app, profile }: Pick<RunningApp, 'app' | 'profile'>, removeProfile = true): Promise<void> => {
  // Drive Playwright's normal close/quit handshake and wait for native exit.
  // Playwright's Electron close handler requests app.quit() and disconnects
  // the Node debugger. Calling quit() alone can leave a Windows test process
  // waiting for the debugger even after all application services have closed.
  // Cache the handle at launch: some tests already closed the app before finally.
  // A process exit is the barrier for reopening this profile, not a timeout or
  // force-kill (which could hide an actual shutdown defect).
  const child = appProcesses.get(app) ?? app.process()
  if (child.exitCode === null && child.signalCode === null) {
    let timer: ReturnType<typeof setTimeout> | undefined
    const exited = new Promise<void>((resolve, reject) => {
      const onExit = (): void => { clearTimeout(timer); resolve() }
      child.once('exit', onExit)
      const graceSeconds = process.env.SXCLAW_QA_SLOW_HOST === '1' ? 120 : 30
      timer = setTimeout(() => {
        child.removeListener('exit', onExit)
        reject(new Error(`SXCLAW did not exit after its quit handshake within ${graceSeconds} seconds.`))
      }, graceSeconds * 1000)
    })
    // The Playwright close promise itself can linger past native process exit.
    void app.close().catch(() => undefined)
    await exited
  }
  if (packagedExecutable && process.env.SXCLAW_PACKAGED_LOGS) {
    await cp(join(profile, 'logs'), join(process.env.SXCLAW_PACKAGED_LOGS, profile.split(/[\\/]/).pop()!), { recursive: true }).catch(() => undefined)
  }
  // Windows may briefly retain file handles after Electron exits. Retry only
  // deletion of this test-owned profile; exhaustion still fails the test.
  if (removeProfile) await rm(profile, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 })
}

/** Cross past the auth gate through the real local-only "Continue offline" path. */
export const enterApp = async (page: Page): Promise<void> => {
  const offline = page.getByRole('button', { name: /continue offline/i })
  await offline.click({ timeout: 45_000 })
  await expect(page.locator('.app-shell')).toBeVisible({ timeout: 45_000 })
  if (packagedExecutable) {
    // A real package hydrates its bundled runtime on first run. Complete that
    // same user-facing step instead of clicking through or hiding the modal.
    const latestSetup = () => page.evaluate(async () => {
      const jobs = await window.desktopApi.env.installJobs()
      return jobs.ok ? jobs.data.filter(job => job.trigger === 'setup').sort((a,b) => b.startedAt - a.startedAt)[0] : undefined
    })
    await expect.poll(async () => (await latestSetup())?.state, {timeout:240_000}).toMatch(/^(ready|failed)$/)
    const initial = await latestSetup()
    if (initial?.state === 'failed') {
      console.log('Bundled setup retry', initial.errorCode, initial.error?.raw ?? initial.error?.message)
      await page.getByRole('button',{name:'Retry setup', exact:true}).click()
      await expect.poll(async () => (await latestSetup())?.state, {timeout:240_000}).toBe('ready')
    }
    const dismissed = await page.evaluate(async () => {
      const jobs = await window.desktopApi.env.installJobs()
      const job = jobs.ok ? jobs.data.filter(entry => entry.trigger === 'setup').sort((a,b) => b.startedAt-a.startedAt)[0] : undefined
      return job !== undefined && localStorage.getItem(`sxclaw.setup.dismissed.${job.id}`) === '1'
    })
    if (!dismissed) {
      const setup = page.locator('.setup-progress-card')
      await expect(setup).toHaveAttribute('data-phase', 'complete', { timeout: 20_000 })
      await expect(setup.locator('.setup-progress-steps li[data-state="done"]')).toHaveCount(4)
      await setup.getByRole('button', { name: 'Continue', exact: true }).click()
      await expect(setup).toHaveCount(0)
    }
  }
}

/**
 * Finish the actual post-open decision before a test interacts with the editor.
 * A visible IDE precedes the async trust lookup, so an immediate isVisible() can
 * miss the dialog. Wait for that workspace's dialog OR the app's existing
 * dismissal receipt. Receipts are read-only; only the visible buttons dismiss.
 * This never grants trust, chooses tools, accepts licences, or starts an install.
 */
export const declineWorkspaceSetup = async (page: Page): Promise<void> => {
  await expect(page.locator('.code-landing, .code-ide')).toBeVisible({ timeout: 25_000 })
  if (await page.locator('.code-landing').isVisible()) return

  const workspacePath = await page.locator('.code-workspace-path').innerText()
  expect(workspacePath.length).toBeGreaterThan(0)
  const trustBefore = await page.evaluate(() => window.desktopApi.workspace.trustGet())
  if (!trustBefore.ok) throw new Error(`Cannot read workspace trust: ${trustBefore.error.message}`)
  expect(trustBefore.data.workspaceAvailable).toBe(true)
  const receipt = `sxclaw.${trustBefore.data.trust === 'trusted' ? 'depsPrompt' : 'trustPrompt'}.dismissed.${workspacePath}`
  const quietProject = trustBefore.data.trust === 'trusted' && await page.evaluate(async path => {
    const result = await window.desktopApi.projectSetup.pending({workspacePath:path})
    return result.ok && !result.data.dependencies.some(row => row.status !== 'deferred' && row.entry.action !== 'manual' && row.entry.state !== 'ready')
  }, workspacePath)
  await page.waitForFunction(({ path, key, quietProject }) => {
    const dialog = document.querySelector('.trustflow-dialog')
    const showingThisWorkspace = dialog instanceof HTMLElement && dialog.getClientRects().length > 0 &&
      dialog.querySelector('.trustflow-path code')?.textContent === path
    return showingThisWorkspace || quietProject || sessionStorage.getItem(key) === '1' || localStorage.getItem(key) === '1'
  }, { path: workspacePath, key: receipt, quietProject }, { timeout: 25_000 })

  const dialog = page.locator('.trustflow-dialog')
  if (await dialog.isVisible()) {
    await expect(dialog.locator('.trustflow-path code')).toHaveText(workspacePath)
    // Trust and dependency review each expose exactly one of these decline paths.
    await dialog.getByRole('button', { name: /^(Keep read-only|Close)$/ }).click()
  }
  await expect(page.locator('.trustflow-backdrop')).toBeHidden()
  const trustAfter = await page.evaluate(() => window.desktopApi.workspace.trustGet())
  expect(trustAfter.ok && trustAfter.data.trust).toBe(trustBefore.data.trust)
}

/** Switch to CODE, including a workspace already restored in this renderer. */
export const enterCode = async (page: Page): Promise<void> => {
  await expect(page.locator('.app-shell')).toBeVisible({ timeout: 45_000 })
  // Restored/second windows can already show CODE with a modal over the rail.
  // Do not click through it merely to select the section that is already active.
  if ((await page.locator('.app-shell').getAttribute('data-section')) !== 'code') {
    await page.getByRole('button', { name: 'Code', exact: true }).click()
  }
  await expect(page.locator('.code-root')).toBeVisible({ timeout: 20_000 })
  await declineWorkspaceSetup(page)
}

/**
 * Open a folder by absolute path — no native dialog. code.openFolder accepts an
 * explicit path, and main broadcasts the resulting workspace state to the
 * already-mounted CODE view, so the IDE frame renders.
 */
export const openFolder = async (page: Page, folder: string): Promise<void> => {
  const opened = await page.evaluate((path: string) => window.desktopApi.codefs.openFolder({ path }), folder)
  if (!opened.ok) throw new Error(`Cannot open fixture workspace: ${opened.error.message}`)
  const workspace = opened.data.workspace
  expect(workspace).not.toBeNull()
  await expect(page.locator('.code-ide')).toBeVisible({ timeout: 25_000 })
  // A previous workspace can still be painted when the IPC resolves. Settle on
  // the opened path before inspecting its own trust/dependency disclosure.
  await expect(page.locator('.code-workspace-path')).toHaveText(workspace!.path)
  await declineWorkspaceSetup(page)
}

/** A small, git-free fixture project on disk. */
export const makeFixtureRepo = async (): Promise<string> => {
  const dir = await mkdtemp(join(tmpdir(), 'sxclaw-fixture-'))
  await mkdir(join(dir, 'src'), { recursive: true })
  await writeFile(join(dir, 'README.md'), '# Fixture\n\nA deterministic e2e fixture.\n', 'utf8')
  await writeFile(join(dir, 'src', 'index.js'), 'export const answer = 42\n', 'utf8')
  await writeFile(
    join(dir, 'package.json'),
    `${JSON.stringify({ name: 'sxclaw-fixture', version: '1.0.0', private: true }, null, 2)}\n`,
    'utf8'
  )
  return dir
}

export { projectRoot }

/** Open the real project website in its sandboxed frame inside the current IDE. */
export async function openSitePreview(page: Page) {
  await page.getByRole('button', {name:'Preview', exact:true}).click()
  const host = page.getByTitle('Project website', {exact:true})
  await expect(host).toBeVisible()
  await expect.poll(() => page.frames().find(frame => frame.name() === 'sxclaw-site-preview')?.url()).toMatch(/^http:\/\/127\.0\.0\.1:\d+\//)
  return page.frames().find(frame => frame.name() === 'sxclaw-site-preview')!
}
