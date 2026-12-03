/**
 * Session P — bounded soak: repeated real task starts/stops, debugger launches
 * and project switches, with process/RSS evidence. This is not a leak-free
 * certification; it asserts lifecycle bounds and records the observed state.
 */
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, test } from 'playwright/test'
import { closeApp, enterApp, enterCode, launchApp, openFolder } from './harness'

const makeProject = async (name: string): Promise<string> => {
  const root = await mkdtemp(join(tmpdir(), `sxclaw-soak-${name}-`))
  await writeFile(join(root, 'package.json'), JSON.stringify({
    name: `soak-${name}`,
    version: '1.0.0',
    private: true,
    scripts: {
      build: 'node build.js',
      slow: 'node slow.js'
    }
  }, null, 2), 'utf8')
  await writeFile(join(root, 'build.js'), "console.log('soak-build')\n", 'utf8')
  await writeFile(join(root, 'slow.js'), 'setTimeout(() => {}, 30000)\n', 'utf8')
  await writeFile(join(root, 'app.js'), [
    'function add(a, b) {',
    '  const answer = a + b',
    '  return answer',
    '}',
    'setTimeout(() => {}, 30000)',
    ''
  ].join('\n'), 'utf8')
  return root
}

test('repeated task, debugger and project lifecycles stay bounded', async () => {
  test.setTimeout(420_000)
  const first = await makeProject('a')
  const second = await makeProject('b')
  const running = await launchApp({ env: { OPENASSIST_E2E_WORKSPACE: first } })
  const { app, page } = running
  const metrics = async (): Promise<{ rss: number; processes: number }> => await app.evaluate(({ app }) => ({
    rss: process.memoryUsage().rss,
    processes: app.getAppMetrics().length
  }))
  const evidence: Record<string, unknown> = { host: process.platform }
  try {
    await enterApp(page)
    await enterCode(page)
    await openFolder(page, first)
    const trust = page.locator('.trust-bar-state')
    await expect(trust).toBeEnabled({ timeout: 15_000 })
    if ((await trust.getAttribute('data-trust')) !== 'trusted') await trust.click()
    await expect(trust).toHaveAttribute('data-trust', 'trusted', { timeout: 10_000 })
    evidence.before = await metrics()

    await page.getByRole('tab', { name: 'Tasks', exact: true }).click()
    await expect(page.locator('.code-task-row[data-task-id="npm:build"]')).toBeVisible({ timeout: 20_000 })
    const taskMs: number[] = []
    for (let index = 0; index < 3; index += 1) {
      const start = Date.now()
      await page.locator('.code-task-row[data-task-id="npm:build"] .code-task-run').click()
      await expect(page.locator('.code-task-run-row[data-task-id="npm:build"]').first()).toHaveAttribute('data-state', 'passed', { timeout: 60_000 })
      taskMs.push(Date.now() - start)
    }
    const stopMs: number[] = []
    for (let index = 0; index < 5; index += 1) {
      const start = Date.now()
      await page.locator('.code-task-row[data-task-id="npm:slow"] .code-task-run').click()
      const row = page.locator('.code-task-run-row[data-task-id="npm:slow"]').first()
      await expect(row).toHaveAttribute('data-state', 'running', { timeout: 30_000 })
      await page.locator('.code-task-row[data-task-id="npm:slow"]').getByRole('button', { name: 'Stop', exact: true }).click()
      await expect(row).toHaveAttribute('data-state', 'stopped', { timeout: 30_000 })
      stopMs.push(Date.now() - start)
    }
    evidence.taskRunMs = taskMs
    evidence.taskStopMs = stopMs
    evidence.mid = await metrics()

    // Project switches dispose the old watcher/tree and keep the IDE responsive.
    const switchMs: number[] = []
    for (let index = 0; index < 4; index += 1) {
      const target = index % 2 === 0 ? second : first
      const start = Date.now()
      await openFolder(page, target)
      switchMs.push(Date.now() - start)
    }
    evidence.projectSwitchMs = switchMs

    // Debugger lifecycle: launch and disconnect three times without opening a file.
    await page.locator('.code-tree').getByText('app.js', { exact: true }).click()
    await page.locator('.code-monaco-host .monaco-editor').first().waitFor({ state: 'visible', timeout: 20_000 })
    const debugMs: number[] = []
    for (let index = 0; index < 3; index += 1) {
      await page.getByRole('button', { name: 'Run and Debug', exact: true }).click()
      if (!(await page.locator('.code-debug-panel').isVisible())) {
        await page.getByRole('button', { name: 'Run and Debug', exact: true }).click()
      }
      const start = Date.now()
      await page.getByRole('button', { name: 'Launch debugger', exact: true }).click()
      const live = page.locator('.code-debug-session[data-state="running"], .code-debug-session[data-state="stopped"], .code-debug-session[data-state="launching"]').first()
      await expect(live).toBeVisible({ timeout: 90_000 })
      debugMs.push(Date.now() - start)
      await live.getByRole('button', { name: 'Disconnect', exact: true }).click()
      await expect.poll(async () => await page.locator('.code-debug-session[data-state="running"], .code-debug-session[data-state="stopped"], .code-debug-session[data-state="launching"]').count(), { timeout: 15_000 }).toBe(0)
    }
    evidence.debuggerMs = debugMs
    // Regression lock: a launch with no stop expected must not wait the old
    // 12-second initial-stop timeout.
    expect(Math.max(...debugMs)).toBeLessThan(4_000)
    evidence.after = await metrics()

    const taskState = await page.evaluate(async () => {
      const result = await window.desktopApi.codetasks.getState()
      return result.ok ? { runs: result.data.runs.length, running: result.data.runs.filter((run) => run.state === 'running').length } : null
    })
    evidence.taskState = taskState
    expect(taskState?.running).toBe(0)
    expect(taskState?.runs ?? 0).toBeLessThanOrEqual(24)
    const before = evidence.before as { processes: number; rss: number }
    const after = evidence.after as { processes: number; rss: number }
    expect(after.processes - before.processes).toBeLessThanOrEqual(2)
    await mkdir(join(process.cwd(), 'docs', 'perf'), { recursive: true })
    await writeFile(join(process.cwd(), 'docs', 'perf', 'session-p-soak.json'), `${JSON.stringify(evidence, null, 2)}\n`, 'utf8')
  } finally {
    await closeApp(running)
    await rm(first, { recursive: true, force: true })
    await rm(second, { recursive: true, force: true })
  }
})
