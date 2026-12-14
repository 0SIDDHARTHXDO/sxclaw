/**
 * E9.1 end-to-end: the dependency install journey through real surfaces.
 *
 * The fixture is a zero-dependency Node project, so `npm ci` completes fully
 * OFFLINE: nothing is fetched, no lifecycle scripts exist, and the run exercises
 * the real task runner (spawn → exit → real exit code) plus the environment
 * analyzer's real re-read after it. The panel's Install action, the detected
 * `deps:install` task, the trusted-workspace gate, and the deps-state flip from
 * "Not installed" to "Installed" are all real.
 */

import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, test } from 'playwright/test'
import { closeApp, enterApp, launchApp } from './harness'

const makeInstallFixture = async (): Promise<string> => {
  const dir = await mkdtemp(join(tmpdir(), 'sxclaw-env-install-'))
  // Keep npm completely offline and quiet.
  const npmrc = ['audit=false', 'fund=false', 'offline=true', 'progress=false'].join('\n')
  await writeFile(join(dir, '.npmrc'), npmrc, 'utf8')
  // A real (file:) dependency: the install has something to place, yet nothing to
  // fetch — the whole journey runs offline.
  await mkdir(join(dir, 'local-pkg'), { recursive: true })
  await writeFile(
    join(dir, 'local-pkg', 'package.json'),
    `${JSON.stringify({ name: 'local-pkg', version: '1.0.0', private: true }, null, 2)}
`,
    'utf8'
  )
  await writeFile(
    join(dir, 'package.json'),
    `${JSON.stringify({
      name: 'sxclaw-env-install',
      version: '1.0.0',
      private: true,
      dependencies: { 'local-pkg': 'file:./local-pkg' }
    }, null, 2)}
`,
    'utf8'
  )
  // Generate the lockfile the way a real project would have one, without installing:
  // `--package-lock-only` resolves the file: dependency and writes package-lock.json
  // only. This is fixture setup, like `git init` in the checkpoint fixture.
  const { execSync } = await import('node:child_process')
  try {
    // A MINIMAL environment: the repo's own npm config (npm 12 allow-scripts policy)
    // must not leak into the fixture's install.
    const minimalEnv: NodeJS.ProcessEnv = {}
    for (const [key, value] of Object.entries(process.env)) {
      if (key.startsWith('npm_config_')) continue
      minimalEnv[key] = value
    }
    execSync('npm install --package-lock-only --offline --no-audit --no-fund', {
      cwd: dir,
      env: { ...minimalEnv, npm_config_progress: 'false' },
      stdio: ['ignore', 'ignore', 'pipe'],
      timeout: 120_000
    })
  } catch (error) {
    const detail = error instanceof Error && 'stderr' in error ? String(error.stderr) : ''
    throw new Error(`fixture setup failed: ${detail.slice(0, 400)}`)
  }
  if (!existsSync(join(dir, 'package-lock.json'))) {
    throw new Error('fixture setup: package-lock.json was not generated')
  }
  return dir
}

test('E9.1: a Node project with a lockfile offers Install, runs the real task, and the state flips on evidence', async () => {
  // The polls below budget 120 s for a REAL `npm ci`; Playwright's 60 s default
  // must not preempt that budget under full-suite load.
  test.setTimeout(180_000)
  const fixture = await makeInstallFixture()
  // The environment panel reads the SHELL workspace (readWorkspace), which a real
  // user sets through the native folder dialog. Playwright cannot drive that dialog,
  // so the run pins the path through the app's E2E seam (OPENASSIST_E2E_WORKSPACE,
  // the same pattern as OPENASSIST_E2E_RENDERER_PATH) and the choose IPC is invoked
  // through the real preload surface below.
  const running = await launchApp({ env: { OPENASSIST_E2E_WORKSPACE: fixture } })
  const { page } = running
  try {
    await enterApp(page)

    // Set the SHELL workspace through the real choose IPC (the E2E seam makes it
    // resolve to the fixture instead of opening a native dialog). The task runner
    // and the environment panel both read this workspace — the CODE pane is not
    // involved in the install flow.
    await page.evaluate(async () => {
      await (window as unknown as { desktopApi: { workspace: { choose: () => Promise<unknown> } } })
        .desktopApi.workspace.choose()
    })

    // The task runner refuses to run in an untrusted workspace: trust it first,
    // through the same toggle a real user presses.
    const trustToggle = page.locator('.trust-bar-state')
    await expect(trustToggle).toBeEnabled({ timeout: 15_000 })
    if ((await trustToggle.getAttribute('data-trust')) !== 'trusted') {
      await trustToggle.click()
    }
    await expect(trustToggle).toHaveAttribute('data-trust', 'trusted', { timeout: 10_000 })

    // Open the Project Environment panel from the Settings right-tab (the honest
    // path for a fresh project: the status-strip env popover only exists once a
    // runtime has been resolved, and this fixture has no toolchains yet).
    await page.getByRole('tab', { name: 'Settings', exact: true }).click()
    await page.getByRole('tab', { name: 'Environment', exact: true }).click()
    // The Environment surface opens on Languages (the zero-install catalogue); this
    // journey is about per-project runtimes, so it names its own section.
    await page.getByRole('tab', { name: 'Runtimes', exact: true }).click()
    const panel = page.locator('.env-panel')
    await expect(panel).toBeVisible({ timeout: 15_000 })

    // The snapshot may predate the workspace choice: the panel's own Re-check
    // re-analyzes the CURRENT workspace (the same control a real user presses).
    await panel.locator('.env-recheck').click()
    await expect(panel.locator('.env-recheck')).toBeEnabled({ timeout: 15_000 })

    // The analyzer read the REAL manifest+lockfile: a Node requirement whose deps
    // are Not installed, with the Install action next to it (P1: it exists only
    // because there is something to install).
    // The analyzer also finds local-pkg as a sub-project ("Not checked"); the ROOT
    // project is always the first row (stable composer order).
    const rootDepsCell = panel.locator('.env-table tbody tr').first().locator('.env-check-status')
    // The workspace choice and the cached environment snapshot propagate through two
    // async main-process stores. Wait for the analyzer to see a requirement, asking
    // the real Re-check again if the first one raced the workspace commit; this never
    // fabricates a row and still fails if the manifest is genuinely not analyzed.
    await expect.poll(async () => {
      if (await rootDepsCell.count() > 0) return true
      const recheck = panel.locator('.env-recheck')
      if (await recheck.isEnabled().catch(() => false)) await recheck.click().catch(() => undefined)
      return false
    }, { timeout: 30_000 }).toBe(true)
    // EXACT text: /Installed/i would also match "Not installed".
    await expect(rootDepsCell).toHaveText(/^Not installed$/i, { timeout: 15_000 })

    // TWO actions now: the full install and the E10 skip-scripts variant (the
    // fixture's manager is npm, so both are honest offers). The full install runs.
    const installButton = panel.locator('.env-inline-action').first()
    await expect(panel.locator('.env-inline-action')).toHaveCount(2)
    // Collect the run's real output for the failure path (bounded, like the runner's).
    const outputChunks: string[] = []
    const unsubscribeOutput = await page.evaluate(() => {
      ;(window as unknown as { __installOutput: string }).__installOutput = ''
      return window.desktopApi.codetasks.onEvent((event) => {
        if (event.type === 'output') (window as unknown as { __installOutput: string }).__installOutput += event.chunk
      })
    })
    void unsubscribeOutput
    await installButton.click()

    // The install runs the REAL `npm ci` through the task runner. On completion the
    // store re-reads the analyzer, and the state flips to Installed — from evidence,
    // not optimism.
    // The real flip: the dependency is on disk and the analyzer proves it. When it
    // does not complete, the failure names the LAST RUN (state + exit code) instead
    // of a bare timeout. (After the flip the Install button disappears — that is the
    // P1 rule — so the row is addressed by position, not by the button.)
    await expect(rootDepsCell).toHaveText(/^Installed$/i, { timeout: 120_000 }).catch(async (flipError: Error) => {
      const state = await page.evaluate(async () => {
        const tasks = await window.desktopApi.codetasks.getState()
        return {
          lastRun: tasks.ok ? tasks.data.runs.at(-1) : null,
          output: String((window as unknown as { __installOutput?: string }).__installOutput ?? '').slice(-500)
        }
      })
      throw new Error(`install did not complete; last run: ${JSON.stringify(state.lastRun)}; output tail: ${JSON.stringify(state.output)}`)
    })
    expect(existsSync(join(fixture, 'node_modules', 'local-pkg', 'package.json'))).toBe(true)

    // E26.2 #7: the SAME-environment acceptance. The Verification tab runs the real
    // consumer checks and no spawn provider may report a DIFFERENT environment.
    await panel.getByRole('tab', { name: 'Verification', exact: true }).click()
    const verifyButton = panel.locator('.env-verify')
    await expect(verifyButton).toBeEnabled({ timeout: 15_000 })
    await verifyButton.click()
    await expect(panel.locator('.env-check-status').first()).toBeVisible({ timeout: 60_000 })
    const different = await panel.getByText(/^different$/i).count()
    expect(different, 'a consumer reported a DIFFERENT environment').toBe(0)

    // The run is a real recorded task: its output names the command that ran.
    const lockOnDisk = await readFile(join(fixture, 'package-lock.json'), 'utf8')
    expect(lockOnDisk).toContain('lockfileVersion')
  } finally {
    await closeApp(running)
    await rm(fixture, { recursive: true, force: true })
  }
})


test('E10: the skip-scripts variant runs npm ci --ignore-scripts and the state still flips', async () => {
  // Same real-install budget as E9.1: the inner waits allow 120 s, so the test
  // itself must not be capped at the 60 s Playwright default.
  test.setTimeout(180_000)
  const fixture = await makeInstallFixture()
  const running = await launchApp({ env: { OPENASSIST_E2E_WORKSPACE: fixture } })
  const { page } = running
  try {
    await enterApp(page)
    await page.evaluate(async () => await window.desktopApi.workspace.choose())
    const trustToggle = page.locator('.trust-bar-state')
    await expect(trustToggle).toBeEnabled({ timeout: 15_000 })
    if ((await trustToggle.getAttribute('data-trust')) !== 'trusted') await trustToggle.click()
    // The install task is refused in an untrusted workspace. Waiting for the
    // actual verdict (as E9.1 does) prevents this journey from polling a refusal
    // for 120 s and calling it a slow install when the click was lost.
    await expect(trustToggle).toHaveAttribute('data-trust', 'trusted', { timeout: 10_000 })
    await page.getByRole('tab', { name: 'Settings', exact: true }).click()
    await page.getByRole('tab', { name: 'Environment', exact: true }).click()
    // The Environment surface opens on Languages (the zero-install catalogue); this
    // journey is about per-project runtimes, so it names its own section.
    await page.getByRole('tab', { name: 'Runtimes', exact: true }).click()
    const panel = page.locator('.env-panel')
    await expect(panel).toBeVisible({ timeout: 15_000 })
    const recheck = panel.locator('.env-recheck')
    const requestedAt = Date.now()
    await recheck.click()

    // TWO honest offers (the fixture's manager is npm). The SKIP-SCRIPTS one runs:
    // its real output names the flag, and the install still completes.
    const actions = panel.locator('.env-inline-action')
    try {
      await expect(actions).toHaveCount(2, { timeout: 15_000 })
    } finally {
      // Capture timing and counts only. Never add paths or tool output to CI logs.
      const elapsedMs = Date.now() - requestedAt
      const busy = await recheck.getAttribute('aria-busy', { timeout: 1000 }).catch(() => null)
      const rows = await panel.locator('.env-table tbody tr').count()
      const offers = await actions.count()
      console.log('Dependency offer check', JSON.stringify({ elapsedMs, busy, rows, offers }))
    }
    const safeButton = actions.nth(1)
    await expect(safeButton).toHaveText(/skip scripts/i)
    const unsubscribeOutput = await page.evaluate(() => {
      ;(window as unknown as { __installOutput: string }).__installOutput = ''
      return window.desktopApi.codetasks.onEvent((event) => {
        if (event.type === 'output') (window as unknown as { __installOutput: string }).__installOutput += event.chunk
      })
    })
    void unsubscribeOutput
    await safeButton.click()

    // The run needs a moment; poll the real state until it settles. A failure
    // reports the last run's state/exit plus the captured output, so a slow or
    // refused install is diagnosable instead of an opaque poll timeout.
    await expect.poll(async () => {
      const tasks = await page.evaluate(async () => await window.desktopApi.codetasks.getState())
      return tasks.ok ? tasks.data.runs.at(-1)?.state : null
    }, { timeout: 120_000 }).toBe('passed').catch(async (pollError: Error) => {
      const state = await page.evaluate(async () => {
        const tasks = await window.desktopApi.codetasks.getState()
        return {
          lastRun: tasks.ok ? tasks.data.runs.at(-1) : null,
          output: String((window as unknown as { __installOutput?: string }).__installOutput ?? '').slice(-500)
        }
      })
      throw new Error(`${pollError.message}; last run: ${JSON.stringify(state.lastRun)}; output tail: ${JSON.stringify(state.output)}`)
    })
    // npm's stdout does not echo the command: the run's own LABEL is the record of
    // what ran ("npm ci --ignore-scripts …").
    const lastRun = await page.evaluate(async () => {
      const tasks = await window.desktopApi.codetasks.getState()
      return tasks.ok ? tasks.data.runs.at(-1) : null
    })
    expect(lastRun?.label).toContain('--ignore-scripts')
    // The dependency is on disk and the analyzer proves it.
    const rootDepsCell = panel.locator('.env-table tbody tr').first().locator('.env-check-status')
    await expect(rootDepsCell).toHaveText(/^Installed$/i, { timeout: 120_000 })
    expect(existsSync(join(fixture, 'node_modules', 'local-pkg', 'package.json'))).toBe(true)
  } finally {
    await closeApp(running)
    await rm(fixture, { recursive: true, force: true })
  }
})
