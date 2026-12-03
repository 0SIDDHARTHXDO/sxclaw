/**
 * Session O — bounded, reproducible workload measurements on the real app.
 *
 * These are measurements of THIS host, not universal performance guarantees.
 * The assertions cover lifecycle bounds and responsiveness; the numbers are
 * written to docs/perf/session-o-measurements.json for the report.
 */
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, test } from 'playwright/test'
import { closeApp, enterApp, enterCode, launchApp, openFolder } from './harness'

const makeWorkspace = async (): Promise<string> => {
  const root = await mkdtemp(join(tmpdir(), 'sxclaw-perf-'))
  await mkdir(join(root, 'src'), { recursive: true })
  for (let index = 0; index < 120; index += 1) {
    await writeFile(join(root, 'src', `file-${String(index).padStart(3, '0')}.ts`), `export const value${index} = ${index}\n`, 'utf8')
  }
  await writeFile(join(root, 'package.json'), JSON.stringify({
    name: 'perf-fixture',
    version: '1.0.0',
    private: true,
    scripts: {
      build: 'node build.js',
      slow: 'node slow.js'
    }
  }, null, 2), 'utf8')
  await writeFile(join(root, 'build.js'), "console.log('perf-build-ok')\n", 'utf8')
  await writeFile(join(root, 'slow.js'), 'setTimeout(() => {}, 30000)\n', 'utf8')
  await writeFile(join(root, 'app.js'), [
    'function add(a, b) {',
    '  const answer = a + b',
    '  return answer',
    '}',
    'setTimeout(() => console.log(add(2, 40)), 250)',
    'setTimeout(() => {}, 30000)',
    ''
  ].join('\n'), 'utf8')
  return root
}

test('large tree, many tabs, repeated tasks and debugger sessions stay bounded', async () => {
  test.setTimeout(360_000)
  const workspace = await makeWorkspace()
  const running = await launchApp({ env: { OPENASSIST_E2E_WORKSPACE: workspace } })
  const { app, page } = running
  const measurements: Record<string, unknown> = { host: process.platform, workload: 'session-o' }
  const metrics = async (): Promise<{ rss: number; processes: number }> => await app.evaluate(({ app }) => ({
    rss: process.memoryUsage().rss,
    processes: app.getAppMetrics().length
  }))
  try {
    await enterApp(page)
    await enterCode(page)
    const before = await metrics()
    const openStarted = Date.now()
    await openFolder(page, workspace)
    measurements.projectOpenMs = Date.now() - openStarted
    const trust = page.locator('.trust-bar-state')
    await expect(trust).toBeEnabled({ timeout: 15_000 })
    if ((await trust.getAttribute('data-trust')) !== 'trusted') await trust.click()
    await expect(trust).toHaveAttribute('data-trust', 'trusted', { timeout: 10_000 })

    // Large tree: expanding a 120-file directory must stay interactive.
    const treeStarted = Date.now()
    await page.locator('.code-tree').getByText('src', { exact: true }).click()
    await expect(page.locator('.code-tree').getByText('file-119.ts', { exact: true })).toBeVisible({ timeout: 20_000 })
    measurements.largeTreeExpandMs = Date.now() - treeStarted

    // Many editor models, switched through real tabs.
    const switchStarted = Date.now()
    for (let index = 0; index < 8; index += 1) {
      await page.locator('.code-tree').getByText(`file-${String(index).padStart(3, '0')}.ts`, { exact: true }).click()
      await expect(page.locator('.code-crumb[data-file="true"]')).toHaveAttribute('title', `src/file-${String(index).padStart(3, '0')}.ts`, { timeout: 20_000 })
    }
    measurements.eightTabSwitchesMs = Date.now() - switchStarted

    // Task lifecycle: three real runs, then a real cancel.
    await page.getByRole('tab', { name: 'Tasks', exact: true }).click()
    await expect(page.locator('.code-task-row[data-task-id="npm:build"]')).toBeVisible({ timeout: 20_000 })
    const runLatencies: number[] = []
    for (let index = 0; index < 3; index += 1) {
      const started = Date.now()
      await page.locator('.code-task-row[data-task-id="npm:build"] .code-task-run').click()
      const row = page.locator('.code-task-run-row[data-task-id="npm:build"]').first()
      await expect(row).toHaveAttribute('data-state', 'passed', { timeout: 60_000 })
      runLatencies.push(Date.now() - started)
    }
    measurements.taskRunMs = runLatencies
    const slowStarted = Date.now()
    await page.locator('.code-task-row[data-task-id="npm:slow"] .code-task-run').click()
    const slowRow = page.locator('.code-task-run-row[data-task-id="npm:slow"]').first()
    await expect(slowRow).toHaveAttribute('data-state', 'running', { timeout: 30_000 })
    await page.locator('.code-task-row[data-task-id="npm:slow"]').getByRole('button', { name: 'Stop', exact: true }).click()
    await expect(slowRow).toHaveAttribute('data-state', 'stopped', { timeout: 30_000 })
    measurements.taskStopMs = Date.now() - slowStarted

    const taskState = await page.evaluate(async () => {
      const result = await window.desktopApi.codetasks.getState()
      return result.ok ? { runs: result.data.runs.length, running: result.data.runs.filter((run) => run.state === 'running').length } : null
    })
    expect(taskState?.running).toBe(0)
    expect(taskState?.runs ?? 0).toBeLessThanOrEqual(24)

    // Debugger lifecycle: two real Node launches and disconnects.
    await page.getByRole('button', { name: 'Explorer', exact: true }).click()
    if (!(await page.locator('.code-sidebar').isVisible())) {
      await page.getByRole('button', { name: 'Explorer', exact: true }).click()
    }
    await page.locator('.code-tree').getByText('app.js', { exact: true }).click()
    await page.locator('.code-monaco-host .monaco-editor').first().waitFor({ state: 'visible', timeout: 20_000 })
    await page.locator('.code-monaco-host .view-line').nth(2).click()
    await page.keyboard.press('F9')
    const debugLatencies: number[] = []
    for (let index = 0; index < 2; index += 1) {
      await page.getByRole('button', { name: 'Run and Debug', exact: true }).click()
      if (!(await page.locator('.code-debug-panel').isVisible())) {
        await page.getByRole('button', { name: 'Run and Debug', exact: true }).click()
      }
      const started = Date.now()
      await page.getByRole('button', { name: 'Launch debugger', exact: true }).click()
      const live = page.locator('.code-debug-session[data-state="running"], .code-debug-session[data-state="stopped"], .code-debug-session[data-state="launching"]').first()
      await expect(live).toBeVisible({ timeout: 90_000 })
      debugLatencies.push(Date.now() - started)
      await live.getByRole('button', { name: 'Disconnect', exact: true }).click()
    }
    measurements.debuggerInitMs = debugLatencies

    // Responsiveness after the workload: the renderer still handles a click/type.
    const responsiveStarted = Date.now()
    await page.locator('.code-monaco-host .view-line').first().click()
    await page.keyboard.type(' ')
    measurements.postWorkloadInputMs = Date.now() - responsiveStarted
    expect(measurements.postWorkloadInputMs as number).toBeLessThan(5_000)

    const after = await metrics()
    measurements.mainRssBefore = before.rss
    measurements.mainRssAfter = after.rss
    measurements.electronProcessesBefore = before.processes
    measurements.electronProcessesAfter = after.processes
    measurements.rendererHeap = await page.evaluate(() => {
      const memory = (performance as unknown as { memory?: { usedJSHeapSize: number } }).memory
      return memory?.usedJSHeapSize ?? null
    })
    measurements.taskState = taskState

    await mkdir(join(process.cwd(), 'docs', 'perf'), { recursive: true })
    await writeFile(join(process.cwd(), 'docs', 'perf', 'session-o-measurements.json'), `${JSON.stringify(measurements, null, 2)}\n`, 'utf8')
  } finally {
    await closeApp(running)
    await rm(workspace, { recursive: true, force: true })
  }
})
