/**
 * Session H — genuine multi-window acceptance.
 *
 * Every journey launches the real production app, opens actual Electron
 * BrowserWindows, and drives the same IPC/UI a user does. No window is faked.
 */

import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { basename, join } from 'node:path'
import { expect, test, type Page } from 'playwright/test'
import { closeApp, enterApp, enterCode, launchApp, openFolder } from './harness'
import {
  configureWindowAiProvider,
  makeWindowAiProject,
  openWindowSelection,
  startWindowAiProvider
} from './ai-window-fixture'
import { buildFixtureVsix } from './vsix-fixture'
import { captureView, stabilize } from './visual-capture'

const makeProject = async (
  name: string,
  file: string,
  content: string,
  scripts: Record<string, string> = {}
): Promise<string> => {
  const root = join(await mkdtemp(join(tmpdir(), `sxclaw-multi-${name}-`)), name)
  await mkdir(join(root, 'src'), { recursive: true })
  await writeFile(join(root, 'package.json'), JSON.stringify({ name, version: '1.0.0', private: true, scripts }, null, 2), 'utf8')
  await writeFile(join(root, 'src', file), content, 'utf8')
  return root
}

const trustWorkspace = async (page: Page): Promise<void> => {
  const trust = page.locator('.trust-bar-state')
  if ((await trust.getAttribute('data-trust')) !== 'trusted') await trust.click()
  await expect(trust).toHaveAttribute('data-trust', 'trusted', { timeout: 10_000 })
}

interface TaskProbe {
  readonly runId: string
  readonly state: string
  readonly exitCode: number | null
  readonly events: Array<{ type: string; runId?: string; run?: { id: string }; chunk?: string; stream?: string }>
}

const runTaskAndCollect = async (page: Page, taskId: string): Promise<TaskProbe> => {
  return await page.evaluate(async (id) => {
    const api = (window as unknown as {
      desktopApi: {
        codetasks: {
          detect: () => Promise<unknown>
          run: (input: { taskId: string }) => Promise<{ ok: boolean; data?: { id: string }; error?: { message: string } }>
          getState: () => Promise<{ ok: boolean; data?: { runs: Array<{ id: string; state: string; exitCode: number | null }> } }>
          onEvent: (listener: (event: { type: string; runId?: string; run?: { id: string }; chunk?: string; stream?: string }) => void) => () => void
        }
      }
    }).desktopApi
    const events: Array<{ type: string; runId?: string; run?: { id: string }; chunk?: string; stream?: string }> = []
    const off = api.codetasks.onEvent((event) => events.push(event))
    await api.codetasks.detect()
    const started = await api.codetasks.run({ taskId: id })
    if (!started.ok || started.data === undefined) {
      off()
      return { runId: '', state: `error:${started.error?.message ?? 'unknown'}`, exitCode: null, events }
    }
    const runId = started.data.id
    let state = 'running'
    let exitCode: number | null = null
    for (let attempt = 0; attempt < 200; attempt += 1) {
      const snapshot = await api.codetasks.getState()
      const run = snapshot.data?.runs.find((candidate) => candidate.id === runId)
      if (run !== undefined) { state = run.state; exitCode = run.exitCode }
      if (state !== 'running' && state !== 'queued') break
      await new Promise((resolve) => setTimeout(resolve, 100))
    }
    off()
    return { runId, state, exitCode, events }
  }, taskId)
}

test('AI context and proposals stay in their originating window', async () => {
  test.setTimeout(300_000)
  const provider = await startWindowAiProvider()
  const projectA = makeWindowAiProject('A')
  const projectB = makeWindowAiProject('B')
  const running = await launchApp()
  const { app, page } = running
  const prepareProposal = async (target: Page): Promise<void> => {
    await openWindowSelection(target)
    await target.keyboard.press('Control+I')
    await target.locator('.code-inline-edit-action', { hasText: 'Fix code' }).click()
    const review = target.locator('.code-ai-review')
    await expect(review).toBeVisible({ timeout: 30_000 })
    await review.getByTestId('ai-run-action').click()
    // Session K: a proposal never opens Changes on its own. The originating
    // window still owns it; opening the review is the explicit user step.
    await expect(target.locator('.code-ai-action-card[data-state="proposal"]').first()).toBeVisible({ timeout: 60_000 })
    await target.keyboard.press('Control+Shift+C')
    await expect(target.locator('.code-changes-overlay')).toBeVisible({ timeout: 30_000 })
  }
  try {
    await enterApp(page)
    await configureWindowAiProvider(page, provider.baseUrl)
    await enterCode(page)
    await openFolder(page, projectA.root)

    const secondPromise = app.waitForEvent('window')
    await page.evaluate(async (path) => await (window as unknown as {
      desktopApi: { window: { openNew: (input: { path: string }) => Promise<unknown> } }
    }).desktopApi.window.openNew({ path }), projectB.root)
    const second = await secondPromise
    await second.waitForLoadState('domcontentloaded')
    await enterSecondWindow(second)
    await enterCode(second)
    interface PatchRow { id: string; status: string; ops: Array<{ path: string }> }
    const listPatches = async (target: Page): Promise<PatchRow[]> => await target.evaluate(async () => {
      const result = await (window as unknown as {
        desktopApi: { codepatch: { list: (input: { turnId: null; status: null; limit: number }) => Promise<{ ok: boolean; data?: { patches: PatchRow[] } }> } }
      }).desktopApi.codepatch.list({ turnId: null, status: null, limit: 50 })
      return result.ok ? result.data?.patches ?? [] : []
    })
    await prepareProposal(page)
    const afterA = await listPatches(page)
    expect(afterA).toHaveLength(1)
    await prepareProposal(second)
    const afterB_A = await listPatches(page)
    const afterB_B = await listPatches(second)
    expect(afterB_A).toHaveLength(1)
    expect(afterB_B).toHaveLength(1)

    const patchesA = await listPatches(page)
    const patchesB = await listPatches(second)
    expect(patchesA).toHaveLength(1)
    expect(patchesB).toHaveLength(1)
    expect(patchesA[0]?.id).not.toBe(patchesB[0]?.id)
    expect(patchesA[0]?.ops[0]?.path).toBe('src/app.ts')
    expect(patchesB[0]?.ops[0]?.path).toBe('src/app.ts')
    await page.keyboard.press('Escape')
    await second.keyboard.press('Escape')

    // B cannot even read or apply A's proposal.
    const crossRead = await second.evaluate(async (patchId) => await (window as unknown as {
      desktopApi: { codepatch: { get: (input: { patchId: string }) => Promise<{ ok: boolean; error?: { code: string } }> } }
    }).desktopApi.codepatch.get({ patchId }), patchesA[0]?.id ?? '')
    expect(crossRead.ok).toBe(false)
    const crossApply = await second.evaluate(async (patchId) => await (window as unknown as {
      desktopApi: { codepatch: { apply: (input: { patchId: string }) => Promise<{ ok: boolean; error?: { code: string } }> } }
    }).desktopApi.codepatch.apply({ patchId }), patchesA[0]?.id ?? '')
    expect(crossApply.ok).toBe(false)
    expect(crossApply.error?.code).toMatch(/WORKSPACE|NOT-FOUND/u)

    // A's own approval writes A only.
    const applied = await page.evaluate(async (patchId) => await (window as unknown as {
      desktopApi: { codepatch: { apply: (input: { patchId: string }) => Promise<{ ok: boolean }> } }
    }).desktopApi.codepatch.apply({ patchId }), patchesA[0]?.id ?? '')
    expect(applied.ok).toBe(true)
    expect(await readFile(join(projectA.root, 'src', 'app.ts'), 'utf8')).toContain('window-A-fixed')
    expect(await readFile(join(projectB.root, 'src', 'app.ts'), 'utf8')).toContain('const answer = 41')
    expect(await readFile(join(projectB.root, 'src', 'app.ts'), 'utf8')).not.toContain('window-A-fixed')
  } finally {
    await closeApp(running).catch(() => undefined)
    provider.close()
    projectA.cleanup()
    projectB.cleanup()
  }
})

test('concurrent tasks run in both windows with isolated output and cancellation', async () => {
  test.setTimeout(240_000)
  const projectA = await makeProject(
    'task-a',
    'only-a.ts',
    'export const onlyA = 1\n',
    {
      hold: 'node -e "console.log(\'A-hold\'); setTimeout(() => console.log(\'A-done\'), 1800)"',
      long: 'node -e "console.log(\'A-long\'); setTimeout(() => console.log(\'A-late\'), 10000)"',
      crash: 'node -e "setTimeout(() => process.exit(7), 400)"'
    }
  )
  const projectB = await makeProject(
    'task-b',
    'only-b.ts',
    'export const onlyB = 2\n',
    {
      hold: 'node -e "console.log(\'B-hold\'); setTimeout(() => console.log(\'B-done\'), 1800)"',
      short: 'node -e "console.log(\'B-short\'); setTimeout(() => console.log(\'B-short-done\'), 900)"'
    }
  )
  const running = await launchApp()
  const { app, page } = running
  try {
    await enterApp(page)
    await enterCode(page)
    await openFolder(page, projectA)
    await trustWorkspace(page)

    const secondPromise = app.waitForEvent('window')
    await page.evaluate(async (path) => await (window as unknown as {
      desktopApi: { window: { openNew: (input: { path: string }) => Promise<unknown> } }
    }).desktopApi.window.openNew({ path }), projectB)
    const second = await secondPromise
    await second.waitForLoadState('domcontentloaded')
    await enterSecondWindow(second)
    await enterCode(second)
    await trustWorkspace(second)

    // Both scripts are held open long enough to prove genuine overlap.
    const [probeA, probeB] = await Promise.all([
      runTaskAndCollect(page, 'npm:hold'),
      runTaskAndCollect(second, 'npm:hold')
    ])
    expect(probeA.state).toBe('passed')
    expect(probeB.state).toBe('passed')
    expect(probeA.runId).not.toBe(probeB.runId)

    const outputA = probeA.events.filter((event) => event.runId === probeA.runId || event.run?.id === probeA.runId)
    const outputB = probeB.events.filter((event) => event.runId === probeB.runId || event.run?.id === probeB.runId)
    expect(outputA.some((event) => event.runId === probeB.runId)).toBe(false)
    expect(outputB.some((event) => event.runId === probeA.runId)).toBe(false)
    expect(outputA.map((event) => event.chunk ?? '').join('')).toContain('A-hold')
    expect(outputA.map((event) => event.chunk ?? '').join('')).toContain('A-done')
    expect(outputB.map((event) => event.chunk ?? '').join('')).toContain('B-hold')
    expect(outputB.map((event) => event.chunk ?? '').join('')).toContain('B-done')

    // Cancel A's long run; B's independent short run must still pass.
    const longRun = await page.evaluate(async () => await (window as unknown as {
      desktopApi: { codetasks: { run: (input: { taskId: string }) => Promise<{ ok: boolean; data?: { id: string } }> } }
    }).desktopApi.codetasks.run({ taskId: 'npm:long' }))
    expect(longRun.ok).toBe(true)
    const shortProbe = await runTaskAndCollect(second, 'npm:short')
    await page.evaluate(async (runId) => await (window as unknown as {
      desktopApi: { codetasks: { stop: (input: { runId: string }) => Promise<unknown> } }
    }).desktopApi.codetasks.stop({ runId }), longRun.data?.id ?? '')
    expect(shortProbe.state).toBe('passed')
    expect(shortProbe.events.map((event) => event.chunk ?? '').join('')).toContain('B-short-done')
    await expect.poll(async () => {
      const state = await page.evaluate(async () => await (window as unknown as {
        desktopApi: { codetasks: { getState: () => Promise<{ ok: boolean; data?: { runs: Array<{ id: string; state: string; exitCode: number | null }> } }> } }
      }).desktopApi.codetasks.getState())
      return state.data?.runs.find((run) => run.id === longRun.data?.id)?.state ?? 'missing'
    }, { timeout: 20_000 }).toMatch(/stopped|cancelled/)

    // An owned child that crashes is reported as failed and never takes down B.
    const crashProbe = await runTaskAndCollect(page, 'npm:crash')
    expect(crashProbe.state).toBe('failed')
    expect(crashProbe.exitCode).toBe(7)
    const afterCrash = await runTaskAndCollect(second, 'npm:short')
    expect(afterCrash.state).toBe('passed')
    expect(await windowCount(second)).toBe(2)
  } finally {
    await closeApp(running).catch(() => undefined)
  }
})


const shotsDirectory = join(process.cwd(), '.utim_tmp', 'shots', 'session-h')

const enterSecondWindow = async (page: Page): Promise<void> => {
  const shell = page.locator('.app-shell')
  const offline = page.getByRole('button', { name: /continue offline/i })
  // A new/restored renderer may still be hydrating auth when the load event fires.
  // Wait for one real entry state instead of treating a momentarily absent shell
  // as proof that the offline gate must appear.
  await expect(shell.or(offline)).toBeVisible({ timeout: 45_000 })
  if (!(await shell.isVisible())) await enterApp(page)
  await expect(shell).toBeVisible({ timeout: 45_000 })
}

const openDirtyFile = async (page: Page, file: string): Promise<void> => {
  const target = page.locator('.code-tree').getByText(file, { exact: true })
  if (!(await target.isVisible().catch(() => false))) {
    await page.locator('.code-tree').getByText('src', { exact: true }).click()
  }
  await target.click()
  const editor = page.locator('.code-monaco-host .monaco-editor').first()
  await editor.waitFor({ state: 'visible', timeout: 25_000 })
  await page.locator('.code-monaco-host .view-line').nth(0).click()
  await page.keyboard.type('// unsaved window edit ')
  await expect(page.locator('.code-file-dirty-badge')).toBeVisible({ timeout: 15_000 })
}

const windowCount = async (page: Page): Promise<number> => {
  const state = await page.evaluate(async () => await (window as unknown as {
    desktopApi: { window: { getState: () => Promise<{ ok: boolean; data?: { windows: unknown[] } }> } }
  }).desktopApi.window.getState())
  return state.data?.windows.length ?? -1
}

test('a restart restores both project windows, layouts and open tabs without restarting work', async () => {
  test.setTimeout(300_000)
  const projectA = await makeProject('persist-a', 'only-a.ts', 'export const onlyA = 1\n')
  const projectB = await makeProject('persist-b', 'only-b.ts', 'export const onlyB = 2\n')
  const profile = await mkdtemp(join(tmpdir(), 'sxclaw-multi-profile-'))
  const first = await launchApp({ profile })
  const { app, page } = first
  try {
    await enterApp(page)
    await enterCode(page)
    await openFolder(page, projectA)
    const secondPromise = app.waitForEvent('window')
    await page.evaluate(async (path) => await (window as unknown as {
      desktopApi: { window: { openNew: (input: { path: string }) => Promise<unknown> } }
    }).desktopApi.window.openNew({ path }), projectB)
    const second = await secondPromise
    await second.waitForLoadState('domcontentloaded')
    await enterSecondWindow(second)
    await enterCode(second)

    const openFile = async (target: Page, file: string): Promise<void> => {
      const entry = target.locator('.code-tree').getByText(file, { exact: true })
      if (!(await entry.isVisible().catch(() => false))) {
        await target.locator('.code-tree').getByText('src', { exact: true }).click()
      }
      await entry.click()
      await expect(target.locator('.code-tab-name', { hasText: file })).toBeVisible({ timeout: 20_000 })
    }
    await openFile(page, 'only-a.ts')
    await openFile(second, 'only-b.ts')
    const setLayout = async (target: Page, name: string): Promise<void> => {
      await target.locator('.code-layout-trigger').click()
      await target.getByRole('option', { name, exact: true }).click()
      await expect(target.locator('.code-layout-trigger')).toContainText(name)
    }
    await setLayout(page, 'Review')
    await setLayout(second, 'Focus')
    await expect(page.locator('.code-monaco-host .view-lines')).toContainText('onlyA', { timeout: 20000 })
    await expect(second.locator('.code-monaco-host .view-lines')).toContainText('onlyB', { timeout: 20000 })
    await stabilize(page)
    await captureView(app, page, '20-multiwindow-project-b.png', { view: 'Multi-window project B', theme: 'dark', fixture: 'persist-b', expected: ['project B title', 'only-b.ts', 'Focus layout'] }, 0)
    await stabilize(second)
    await captureView(app, second, '21-multiwindow-project-a.png', { view: 'Multi-window project A', theme: 'dark', fixture: 'persist-a', expected: ['project A title', 'only-a.ts', 'Review layout'] }, 1)
    await closeApp(first, false)
  } catch (error) {
    await closeApp(first).catch(() => undefined)
    throw error
  }

  const restarted = await launchApp({ profile })
  try {
    await expect.poll(() => restarted.app.windows().length, { timeout: 45_000 }).toBe(2)
    const pages = restarted.app.windows()
    for (const target of pages) {
      await target.waitForLoadState('domcontentloaded').catch(() => undefined)
      await enterSecondWindow(target)
      await enterCode(target)
    }
    const pageFor = async (name: string): Promise<Page> => {
      for (const target of pages) {
        if ((await target.locator('.code-workspace-name').textContent().catch(() => null)) === name) return target
      }
      throw new Error(`restored window for ${name} was not found`)
    }
    const restoredA = await pageFor(basename(projectA))
    const restoredB = await pageFor(basename(projectB))
    await expect(restoredA.locator('.code-layout-trigger')).toContainText('Review', { timeout: 30_000 })
    await expect(restoredB.locator('.code-layout-trigger')).toContainText('Focus', { timeout: 30_000 })
    await expect(restoredA.locator('.code-tab-name', { hasText: 'only-a.ts' })).toBeVisible({ timeout: 30_000 })
    await expect(restoredB.locator('.code-tab-name', { hasText: 'only-b.ts' })).toBeVisible({ timeout: 30_000 })
    await expect(restoredA.locator('.code-tab-name', { hasText: 'only-b.ts' })).toHaveCount(0)
    await expect(restoredB.locator('.code-tab-name', { hasText: 'only-a.ts' })).toHaveCount(0)

    // Recovery restores views, never privileged work.
    const tasks = await restoredA.evaluate(async () => await (window as unknown as {
      desktopApi: { codetasks: { getState: () => Promise<{ ok: boolean; data?: { runs: unknown[] } }> } }
    }).desktopApi.codetasks.getState())
    expect(tasks.data?.runs).toHaveLength(0)
  } finally {
    await closeApp(restarted).catch(() => undefined)
  }
})

test('two windows debug independently and stopping one leaves the other at its breakpoint', async () => {
  test.setTimeout(300_000)
  const program = [
    'function add(a, b) {',
    '  const total = a + b',
    '  return total',
    '}',
    'const result = add(2, 40)',
    'console.log(`result=${result}`)',
    ''
  ].join('\n')
  const projectA = await makeProject('debug-a', 'main.js', program)
  const projectB = await makeProject('debug-b', 'main.js', program)
  const running = await launchApp()
  const { app, page } = running
  const launchDebug = async (target: Page): Promise<void> => {
    const entry = target.locator('.code-tree').getByText('main.js', { exact: true })
    if (!(await entry.isVisible().catch(() => false))) {
      await target.locator('.code-tree').getByText('src', { exact: true }).click()
    }
    await entry.click()
    const editor = target.locator('.code-monaco-host .monaco-editor').first()
    await editor.waitFor({ state: 'visible', timeout: 25_000 })
    await target.locator('.code-monaco-host .view-line').nth(2).click()
    await target.keyboard.press('F9')
    await target.getByRole('button', { name: 'Run and Debug', exact: true }).click()
    await expect(target.locator('.code-debug-bp-row')).toHaveAttribute('title', 'src/main.js:3', { timeout: 15_000 })
    await target.locator('#code-debug-program').fill('src/main.js')
    await target.getByRole('button', { name: 'Launch debugger', exact: true }).click()
    await expect(target.locator('.code-debug-frame').first()).toHaveAttribute('title', 'src/main.js:3', { timeout: 90_000 })
    await expect(target.locator('.code-debug-session .status-badge')).toContainText('Ready', { timeout: 30_000 })
    await expect(target.locator('.code-debug-var', { hasText: 'total' }).first().locator('.code-debug-var-value')).toContainText('42', { timeout: 30_000 })
  }
  try {
    await enterApp(page)
    await enterCode(page)
    await openFolder(page, projectA)
    await trustWorkspace(page)
    const secondPromise = app.waitForEvent('window')
    await page.evaluate(async (path) => await (window as unknown as {
      desktopApi: { window: { openNew: (input: { path: string }) => Promise<unknown> } }
    }).desktopApi.window.openNew({ path }), projectB)
    const second = await secondPromise
    await second.waitForLoadState('domcontentloaded')
    await enterSecondWindow(second)
    await enterCode(second)
    await trustWorkspace(second)

    await Promise.all([launchDebug(page), launchDebug(second)])
    // Stopping A must not stop or replace B's own session.
    await page.getByRole('button', { name: 'Continue', exact: true }).click()
    await expect(page.locator('.code-debug-session .status-badge')).toContainText('Stopped', { timeout: 60_000 })
    await page.getByRole('button', { name: 'Disconnect', exact: true }).click()
    await expect(second.locator('.code-debug-session .status-badge')).toContainText('Ready')
    await expect(second.locator('.code-debug-frame').first()).toHaveAttribute('title', 'src/main.js:3')
    await second.getByRole('button', { name: 'Disconnect', exact: true }).click()
    await expect(second.locator('.code-debug-session .status-badge')).toContainText('Disconnect', { timeout: 30_000 })
  } finally {
    await closeApp(running).catch(() => undefined)
  }
})

test('both projects can build at the same time without sharing scheduler state', async () => {
  test.setTimeout(240_000)
  const projectA = await makeProject('build-a', 'only-a.ts', 'export const onlyA = 1\n', {
    build: 'node -e "console.log(\'A-build\'); setTimeout(() => {}, 1200)"'
  })
  const projectB = await makeProject('build-b', 'only-b.ts', 'export const onlyB = 2\n', {
    build: 'node -e "console.log(\'B-build\'); setTimeout(() => {}, 1200)"'
  })
  const running = await launchApp()
  const { app, page } = running
  const build = async (target: Page): Promise<{ ok: boolean; id: string; output: string; error?: string }> => await target.evaluate(async () => {
    const result = await (window as unknown as {
      desktopApi: { build: { start: (input: { configuration: 'debug' }) => Promise<{ ok: boolean; data?: { id: string; nodes: Array<{ output: string }> }; error?: { message: string } }> } }
    }).desktopApi.build.start({ configuration: 'debug' })
    return {
      ok: result.ok,
      id: result.data?.id ?? '',
      output: result.data?.nodes.map((node) => node.output).join('\n') ?? '',
      ...(result.ok ? {} : { error: result.error?.message ?? 'unknown' })
    }
  })
  try {
    await enterApp(page)
    await enterCode(page)
    await openFolder(page, projectA)
    await trustWorkspace(page)
    const secondPromise = app.waitForEvent('window')
    await page.evaluate(async (path) => await (window as unknown as {
      desktopApi: { window: { openNew: (input: { path: string }) => Promise<unknown> } }
    }).desktopApi.window.openNew({ path }), projectB)
    const second = await secondPromise
    await second.waitForLoadState('domcontentloaded')
    await enterSecondWindow(second)
    await enterCode(second)
    await trustWorkspace(second)

    const [runA, runB] = await Promise.all([build(page), build(second)])
    expect(runA.ok).toBe(true)
    expect(runB.ok).toBe(true)
    expect(runA.id).not.toBe(runB.id)
    expect(runA.output).toContain('A-build')
    expect(runA.output).not.toContain('B-build')
    expect(runB.output).toContain('B-build')
    expect(runB.output).not.toContain('A-build')
    const stateA = await page.evaluate(async () => await (window as unknown as {
      desktopApi: { build: { state: () => Promise<{ ok: boolean; data?: { run: { id: string } | null; history: unknown[] } }> } }
    }).desktopApi.build.state())
    const stateB = await second.evaluate(async () => await (window as unknown as {
      desktopApi: { build: { state: () => Promise<{ ok: boolean; data?: { run: { id: string } | null; history: unknown[] } }> } }
    }).desktopApi.build.state())
    expect(stateA.data?.run?.id).toBe(runA.id)
    expect(stateB.data?.run?.id).toBe(runB.id)
  } finally {
    await closeApp(running).catch(() => undefined)
  }
})

test('dirty window close offers Cancel, Discard or Save All without silent data loss', async () => {
  test.setTimeout(300_000)
  const projectA = await makeProject('dirty-a', 'only-a.ts', 'export const onlyA = 1\n')
  const projectB = await makeProject('dirty-b', 'only-b.ts', 'export const onlyB = 2\n')
  const choiceDirectory = await mkdtemp(join(tmpdir(), 'sxclaw-close-choice-'))
  const choiceFile = join(choiceDirectory, 'choice.txt')
  await writeFile(choiceFile, 'cancel', 'utf8')
  const running = await launchApp({ env: { OPENASSIST_E2E_CLOSE_CHOICE_FILE: choiceFile } })
  const { app, page } = running
  try {
    await enterApp(page)
    await enterCode(page)
    await openFolder(page, projectA)
    await openDirtyFile(page, 'only-a.ts')

    const secondPromise = app.waitForEvent('window')
    await page.evaluate(async (path) => await (window as unknown as {
      desktopApi: { window: { openNew: (input: { path: string }) => Promise<unknown> } }
    }).desktopApi.window.openNew({ path }), projectB)
    const second = await secondPromise
    await second.waitForLoadState('domcontentloaded')
    await enterSecondWindow(second)
    await enterCode(second)

    // Cancel: the dirty window stays open and the file remains untouched.
    await page.evaluate(() => { document.title = 'DIRTY_A' })
    await app.evaluate(({ BrowserWindow }, title) => {
      BrowserWindow.getAllWindows().find((candidate) => candidate.getTitle().includes(title))?.close()
    }, 'DIRTY_A')
    await expect.poll(async () => await windowCount(second), { timeout: 10_000 }).toBe(2)
    expect(await readFile(join(projectA, 'src', 'only-a.ts'), 'utf8')).toBe('export const onlyA = 1\n')

    // Discard: only that window closes; the other window and disk are untouched.
    await writeFile(choiceFile, 'discard', 'utf8')
    await app.evaluate(({ BrowserWindow }, title) => {
      BrowserWindow.getAllWindows().find((candidate) => candidate.getTitle().includes(title))?.close()
    }, 'DIRTY_A')
    await expect.poll(async () => await windowCount(second), { timeout: 15_000 }).toBe(1)
    expect(await readFile(join(projectA, 'src', 'only-a.ts'), 'utf8')).toBe('export const onlyA = 1\n')
    await expect(second.locator('.code-workspace-name')).toHaveText(basename(projectB))

    // The project library can reopen A; then Save All really writes the buffer.
    await writeFile(choiceFile, 'save', 'utf8')
    const reopenPromise = app.waitForEvent('window')
    await second.evaluate(async (path) => await (window as unknown as {
      desktopApi: { window: { openNew: (input: { path: string }) => Promise<unknown> } }
    }).desktopApi.window.openNew({ path }), projectA)
    const reopened = await reopenPromise
    await reopened.waitForLoadState('domcontentloaded')
    await enterSecondWindow(reopened)
    await enterCode(reopened)
    await openDirtyFile(reopened, 'only-a.ts')
    await reopened.evaluate(() => { document.title = 'DIRTY_A' })
    await app.evaluate(({ BrowserWindow }, title) => {
      BrowserWindow.getAllWindows().find((candidate) => candidate.getTitle().includes(title))?.close()
    }, 'DIRTY_A')
    await expect.poll(async () => await windowCount(second), { timeout: 15_000 }).toBe(1)
    expect(await readFile(join(projectA, 'src', 'only-a.ts'), 'utf8')).toContain('// unsaved window edit')
  } finally {
    await closeApp(running).catch(() => undefined)
  }
})

test('VSIX contributed views and settings stay scoped to their workspace window', async () => {
  test.setTimeout(300_000)
  const projectA = await makeProject('ext-a', 'only-a.ts', 'export const onlyA = 1\n')
  const projectB = await makeProject('ext-b', 'only-b.ts', 'export const onlyB = 2\n')
  const parent = await mkdtemp(join(tmpdir(), 'sxclaw-multi-vsix-'))
  const vsixPath = buildFixtureVsix(join(parent, 'sxclaw.fixture-explorer-1.0.0.vsix'))
  const running = await launchApp({ env: { OPENASSIST_E2E_PICK_VSIX: vsixPath } })
  const { app, page } = running
  const openExtensions = async (target: Page): Promise<void> => {
    if (!(await target.locator('.code-extensions').isVisible().catch(() => false))) {
      await target.getByRole('button', { name: 'Extensions', exact: true }).click()
    }
    await expect(target.locator('.code-extensions')).toBeVisible()
  }
  const openFixture = async (target: Page): Promise<void> => {
    const view = target.locator('.code-ext-views[data-container-id="sxclawFixture"]')
    if (!(await view.isVisible().catch(() => false))) {
      await target.locator('.code-activity-button[data-container-id="sxclawFixture"]').click()
    }
    await expect(view).toBeVisible({ timeout: 30_000 })
    return
  }
  const setPrefix = async (target: Page, value: string): Promise<void> => {
    await openExtensions(target)
    const card = target.locator('.code-ext-card', { hasText: 'SXCLAW Fixture Explorer' }).first()
    const row = card.locator('[data-config-key="fixture-explorer.prefix"]')
    await row.locator('input[type="text"]').fill(value)
    await row.getByRole('button', { name: 'Save', exact: true }).click()
    await expect(row.locator('code')).toHaveText('fixture-explorer.prefix')
  }
  try {
    await enterApp(page)
    await enterCode(page)
    await openFolder(page, projectA)
    await openExtensions(page)
    const cardA = page.locator('.code-ext-card', { hasText: 'SXCLAW Fixture Explorer' }).first()
    await page.locator('.code-extensions-install-vsix').click()
    await expect(cardA).toBeVisible({ timeout: 40_000 })
    const reviewA = cardA.locator('.code-ext-tier1')
    await reviewA.getByRole('button', { name: 'Approve selected', exact: true }).click()
    for (const permission of ['commands', 'notifications', 'views', 'configuration']) {
      await expect(reviewA.locator(`[data-permission="${permission}"]`)).toHaveAttribute('data-approved', 'true', { timeout: 20_000 })
    }
    await openFixture(page)
    const rootA = page.locator('li[data-node-id="root-alpha"] > .code-ext-tree-row')
    await expect(rootA).toContainText('Node A (alpha)', { timeout: 40_000 })
    await setPrefix(page, 'Item')
    await openFixture(page)
    await expect(rootA).toContainText('Item A (alpha)', { timeout: 30_000 })

    const secondPromise = app.waitForEvent('window')
    await page.evaluate(async (path) => await (window as unknown as {
      desktopApi: { window: { openNew: (input: { path: string }) => Promise<unknown> } }
    }).desktopApi.window.openNew({ path }), projectB)
    const second = await secondPromise
    await second.waitForLoadState('domcontentloaded')
    await enterSecondWindow(second)
    await enterCode(second)
    // The package is profile-wide, but its tree/config must use B's workspace.
    await openFixture(second)
    const rootB = second.locator('li[data-node-id="root-alpha"] > .code-ext-tree-row')
    await expect(rootB).toContainText('Node A (alpha)', { timeout: 40_000 })
    await expect(rootB).not.toContainText('Item A (alpha)')
    await setPrefix(second, 'Other')
    await openFixture(second)
    await expect(rootB).toContainText('Other A (alpha)', { timeout: 30_000 })
    await expect(page.locator('li[data-node-id="root-alpha"] > .code-ext-tree-row')).toContainText('Item A (alpha)')
    await expect(page.locator('li[data-node-id="root-alpha"] > .code-ext-tree-row')).not.toContainText('Other A (alpha)')
  } finally {
    await closeApp(running).catch(() => undefined)
  }
})

test('create project in a new window leaves the launching window untouched', async () => {
  test.setTimeout(240_000)
  const parent = await mkdtemp(join(tmpdir(), 'sxclaw-create-window-'))
  const running = await launchApp({ env: { OPENASSIST_E2E_PICK_FOLDER: parent } })
  const { app, page } = running
  try {
    await enterApp(page)
    await enterCode(page)
    const newProject = page.locator('.code-entry-quick-actions button', { hasText: 'New Project' })
    await newProject.click()
    await page.locator('#code-new-project-name').fill('brand-new-window-project')
    const checkbox = page.locator('.code-new-project-window input[type="checkbox"]')
    await checkbox.check()
    const createdPromise = app.waitForEvent('window')
    await page.locator('.code-new-project').getByRole('button', { name: 'Create project', exact: true }).click()
    const created = await createdPromise
    await created.waitForLoadState('domcontentloaded')
    await enterSecondWindow(created)
    await enterCode(created)
    await expect(created.locator('.code-workspace-name')).toHaveText('brand-new-window-project', { timeout: 30_000 })
    // The launcher is still a project-less landing surface, not silently switched.
    await expect(page.locator('.code-landing')).toBeVisible()
    expect(await windowCount(created)).toBe(2)
    expect(await readFile(join(parent, 'brand-new-window-project', 'package.json'), 'utf8')).toContain('brand-new-window-project')
  } finally {
    await closeApp(running).catch(() => undefined)
  }
})

test('light shell theme keeps the Monaco editor in the same theme', async () => {
  test.setTimeout(180_000)
  const project = await makeProject('theme-a', 'only-a.ts', 'export const onlyA = 1\n')
  const running = await launchApp()
  const { page } = running
  try {
    await enterApp(page)
    await enterCode(page)
    await openFolder(page, project)
    await page.locator('.code-tree').getByText('src', { exact: true }).click()
    await page.locator('.code-tree').getByText('only-a.ts', { exact: true }).click()
    await expect(page.locator('.code-monaco-host .monaco-editor')).toBeVisible({ timeout: 25_000 })
    const toggle = page.locator('.status-toggle').filter({ hasText: /Dark|Light/ }).first()
    await toggle.click()
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'light')
    await mkdir(shotsDirectory, { recursive: true })
    await page.screenshot({ path: join(shotsDirectory, '05-light-theme.png') })
    const colours = await page.evaluate(() => {
      const parse = (value: string): number[] => (value.match(/\d+/gu) ?? ['0', '0', '0']).slice(0, 3).map(Number)
      const luminance = (value: string): number => {
        const [r, g, b] = parse(value)
        return 0.2126 * (r ?? 0) + 0.7152 * (g ?? 0) + 0.0722 * (b ?? 0)
      }
      const background = document.querySelector('.monaco-editor-background')
      const shell = document.querySelector('.code-ide')
      const topbar = document.querySelector('.code-topbar')
      const rail = document.querySelector('.icon-rail')
      const status = document.querySelector('.status-strip')
      const rootStyle = getComputedStyle(document.documentElement)
      return {
        bgPanel: rootStyle.getPropertyValue('--bg-panel'),
        panel: rootStyle.getPropertyValue('--panel'),
        topbarBackground: topbar === null ? '' : getComputedStyle(topbar).backgroundColor,
        topbarLuminance: topbar === null ? -1 : luminance(getComputedStyle(topbar).backgroundColor),
        railBackground: rail === null ? '' : getComputedStyle(rail).backgroundImage,
        statusLuminance: status === null ? -1 : luminance(getComputedStyle(status).backgroundColor),
        editorBackground: background === null ? '' : getComputedStyle(background).backgroundColor,
        shellBackground: shell === null ? '' : getComputedStyle(shell).backgroundColor,
        editorLuminance: background === null ? -1 : luminance(getComputedStyle(background).backgroundColor),
        shellLuminance: shell === null ? -1 : luminance(getComputedStyle(shell).backgroundColor)
      }
    })
    expect(colours.editorLuminance).toBeGreaterThan(128)
    expect(colours.topbarLuminance).toBeGreaterThan(128)
    expect(Math.abs(colours.editorLuminance - colours.topbarLuminance)).toBeLessThan(40)
    expect(colours.statusLuminance).toBeGreaterThan(128)
    await toggle.click()
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark')
  } finally {
    await closeApp(running).catch(() => undefined)
  }
})

test('the project library reports a missing project without deleting its history', async () => {
  test.setTimeout(240_000)
  const projectA = await makeProject('library-a', 'only-a.ts', 'export const onlyA = 1\n')
  const projectB = await makeProject('library-b', 'only-b.ts', 'export const onlyB = 2\n')
  const running = await launchApp()
  const { app, page } = running
  try {
    await enterApp(page)
    await enterCode(page)
    await openFolder(page, projectA)
    const secondPromise = app.waitForEvent('window')
    await page.evaluate(async (path) => await (window as unknown as {
      desktopApi: { window: { openNew: (input: { path: string }) => Promise<unknown> } }
    }).desktopApi.window.openNew({ path }), projectB)
    const second = await secondPromise
    await second.waitForLoadState('domcontentloaded')
    await enterSecondWindow(second)
    await enterCode(second)
    await second.close()
    await expect.poll(async () => await windowCount(page), { timeout: 15_000 }).toBe(1)

    // Refresh A's recents (B was opened/closed from another renderer), then reopen
    // B through the REAL project-library "open in new window" action.
    await page.reload()
    await enterSecondWindow(page)
    await enterCode(page)
    await page.locator('.code-project-switcher-summary').click()
    const projectRow = page.locator('.code-project-row-wrap').filter({ hasText: basename(projectB) }).first()
    const reopenedPromise = app.waitForEvent('window')
    await projectRow.locator('[data-project-new-window]').click()
    const libraryWindow = await reopenedPromise
    await libraryWindow.waitForLoadState('domcontentloaded')
    await enterSecondWindow(libraryWindow)
    await enterCode(libraryWindow)
    await expect(libraryWindow.locator('.code-workspace-name')).toHaveText(basename(projectB))
    await libraryWindow.close()
    await expect.poll(async () => await windowCount(page), { timeout: 15_000 }).toBe(1)

    // The folder disappears outside the app. History stays, the row is honest.
    await expect.poll(async () => {
      try {
        await rm(projectB, { recursive: true, force: true })
        return true
      } catch {
        return false
      }
    }, { timeout: 15_000 }).toBe(true)
    await page.reload()
    await enterSecondWindow(page)
    await enterCode(page)
    await page.locator('.code-project-switcher-summary').click()
    const row = page.locator('.code-project-row[data-missing="true"]').filter({ hasText: basename(projectB) }).first()
    await expect(row).toBeVisible({ timeout: 20_000 })
    await expect(row).toBeDisabled()
    await expect(row).toContainText('Missing')
    await expect(row.locator('..').locator('button[data-project-new-window]')).toBeDisabled()
    // The current project keeps working; removing history never touches files.
    await expect(page.locator('.code-workspace-name')).toHaveText(basename(projectA))
  } finally {
    await closeApp(running).catch(() => undefined)
  }
})

test('two native windows keep independent projects, files, layouts and same-project focus policy', async () => {
  test.setTimeout(180_000)
  await mkdir(shotsDirectory, { recursive: true })
  const projectA = await makeProject('window-a', 'only-a.ts', 'export const onlyA = 1\n')
  const projectB = await makeProject('window-b', 'only-b.ts', 'export const onlyB = 2\n')
  // Make B a Flutter project so the adaptive rail must differ from A's Node rail.
  await rm(join(projectB, 'package.json'))
  await writeFile(join(projectB, 'pubspec.yaml'), 'name: window_b\ndependencies:\n  flutter:\n    sdk: flutter\n', 'utf8')
  const running = await launchApp()
  const { app, page } = running

  try {
    await enterApp(page)
    await enterCode(page)
    await openFolder(page, projectA)
    await page.screenshot({ path: join(shotsDirectory, '01-single-window.png') })
    const rendererCount = async (): Promise<number> => await app.evaluate(({ app }) =>
      app.getAppMetrics().filter((metric) => metric.type === 'Tab').length
    )
    const renderersWithOneWindow = await rendererCount()

    const secondPromise = app.waitForEvent('window')
    const opened = await page.evaluate(async (path) => {
      return await (window as unknown as {
        desktopApi: { window: { openNew: (input: { path: string }) => Promise<{ ok: boolean; data?: { opened: boolean } }> } }
      }).desktopApi.window.openNew({ path })
    }, projectB)
    expect(opened.ok).toBe(true)
    const second = await secondPromise
    await second.waitForLoadState('domcontentloaded')
    await enterSecondWindow(second)
    await enterCode(second)
    await expect.poll(rendererCount).toBe(renderersWithOneWindow + 1)

    // Each renderer sees exactly its own project.
    await expect(page.locator('.code-workspace-name')).toHaveText(basename(projectA))
    await expect(second.locator('.code-workspace-name')).toHaveText(basename(projectB))
    await expect(page.locator('.code-workspace-path')).toHaveText(projectA)
    await expect(second.locator('.code-workspace-path')).toHaveText(projectB)
    // Adaptive tools reflect each project independently: Node hides Android,
    // Flutter exposes it in the other window.
    await expect(page.locator('.code-activity-bar')).toHaveAttribute('data-workspace-kind', 'node', { timeout: 30_000 })
    await expect(second.locator('.code-activity-bar')).toHaveAttribute('data-workspace-kind', 'flutter', { timeout: 30_000 })
    await page.screenshot({ path: join(shotsDirectory, '02-window-a-node.png') })
    await second.screenshot({ path: join(shotsDirectory, '03-window-b-flutter.png') })
    await expect(page.getByRole('button', { name: 'Android', exact: true })).toHaveCount(0)
    await expect(second.getByRole('button', { name: 'Android', exact: true })).toHaveCount(1)

    // Independent named layouts, persisted per workspace and never shared.
    const applyLayout = async (target: Page, name: string): Promise<void> => {
      await target.locator('.code-layout-trigger').click()
      await target.getByRole('option', { name, exact: true }).click()
      await expect(target.locator('.code-layout-trigger')).toContainText(name)
    }
    await applyLayout(page, 'Review')
    await applyLayout(second, 'Focus')
    await page.locator('.code-project-switcher-summary').click()
    await page.screenshot({ path: join(shotsDirectory, '04-open-projects-library.png') })
    await page.keyboard.press('Escape')
    await expect(page.locator('.code-layout-trigger')).toContainText('Review')
    await expect(second.locator('.code-layout-trigger')).toContainText('Focus')
    await expect(page.locator('.code-bottom-panel')).toHaveAttribute('data-collapsed', 'false')
    await expect(second.locator('.code-bottom-panel')).toHaveAttribute('data-collapsed', 'true')

    // Reloading B restores B's layout without touching A.
    await second.reload()
    await enterSecondWindow(second)
    await enterCode(second)
    await expect(second.locator('.code-layout-trigger')).toContainText('Focus', { timeout: 30_000 })
    await expect(page.locator('.code-layout-trigger')).toContainText('Review')
    await expect(page.locator('.code-bottom-panel')).toHaveAttribute('data-collapsed', 'false')

    const [stateA, stateB] = await Promise.all([
      page.evaluate(async () => await (window as unknown as { desktopApi: { window: { getState: () => Promise<{ ok: boolean; data?: { windows: Array<{ id: string }>; currentWindowId: string } }> } } }).desktopApi.window.getState()),
      second.evaluate(async () => await (window as unknown as { desktopApi: { window: { getState: () => Promise<{ ok: boolean; data?: { windows: Array<{ id: string }>; currentWindowId: string } }> } } }).desktopApi.window.getState())
    ])
    expect(stateA.ok && stateA.data?.windows.length).toBe(2)
    expect(stateB.ok && stateB.data?.windows.length).toBe(2)
    expect(stateA.data?.windows.map((entry) => entry.id).sort()).toEqual(stateB.data?.windows.map((entry) => entry.id).sort())
    expect(stateA.data?.currentWindowId).not.toBe(stateB.data?.currentWindowId)

    // Different file trees: each window lists only its own source file.
    const readA = await page.evaluate(async () => await (window as unknown as { desktopApi: { codefs: { listDir: (input: { dir: string }) => Promise<{ ok: boolean; data?: { entries: Array<{ name: string }> } }> } } }).desktopApi.codefs.listDir({ dir: 'src' }))
    const readB = await second.evaluate(async () => await (window as unknown as { desktopApi: { codefs: { listDir: (input: { dir: string }) => Promise<{ ok: boolean; data?: { entries: Array<{ name: string }> } }> } } }).desktopApi.codefs.listDir({ dir: 'src' }))
    expect(readA.data?.entries.map((entry) => entry.name)).toEqual(['only-a.ts'])
    expect(readB.data?.entries.map((entry) => entry.name)).toEqual(['only-b.ts'])

    // Opening A again from B focuses the existing A window; it never creates a duplicate.
    const conflictPromise = app.waitForEvent('window', { timeout: 1_500 }).catch(() => null)
    const conflict = await second.evaluate(async (path) => await (window as unknown as {
      desktopApi: { window: { openNew: (input: { path: string }) => Promise<{ ok: boolean; data?: { opened: boolean; focusedExisting: boolean; window: { id: string } } }> } }
    }).desktopApi.window.openNew({ path }), projectA)
    expect(conflict.ok).toBe(true)
    expect(conflict.data?.opened).toBe(false)
    expect(conflict.data?.focusedExisting).toBe(true)
    expect(await conflictPromise).toBeNull()
    const after = await second.evaluate(async () => await (window as unknown as { desktopApi: { window: { getState: () => Promise<{ ok: boolean; data?: { windows: unknown[] } }> } } }).desktopApi.window.getState())
    expect(after.data?.windows).toHaveLength(2)
    // Switching the CURRENT window onto a project owned by another window is
    // refused; the existing owner is focused instead.
    const crossOpen = await second.evaluate(async (path) => await (window as unknown as {
      desktopApi: { codefs: { openFolder: (input: { path: string }) => Promise<{ ok: boolean; error?: { code: string } }> } }
    }).desktopApi.codefs.openFolder({ path }), projectA)
    expect(crossOpen.ok).toBe(false)
    expect(crossOpen.error?.code).toBe('E-WINDOW-PROJECT-OPEN')
    await expect(second.locator('.code-workspace-name')).toHaveText(basename(projectB))

    // Closing the second window leaves the first project untouched and open.
    await second.close()
    await expect.poll(async () => {
      const state = await page.evaluate(async () => await (window as unknown as {
        desktopApi: { window: { getState: () => Promise<{ ok: boolean; data?: { windows: unknown[] } }> } }
      }).desktopApi.window.getState())
      return state.data?.windows.length ?? -1
    }).toBe(1)
    await expect(page.locator('.code-workspace-name')).toHaveText(basename(projectA))
    await expect.poll(rendererCount, { timeout: 20_000 }).toBe(renderersWithOneWindow)
  } finally {
    await closeApp(running).catch(() => undefined)
  }
})
