/**
 * Session Q — bounded 100-cycle reliability soak.
 *
 * Balanced schedule (real operations, bounded concurrency):
 *  30 task cycles (10 build passes, 10 slow start/stop, 10 Python process tasks)
 *  20 editor-model open/close cycles
 *  20 project switches
 *  10 Node debugger launch/disconnect cycles
 *  10 AI chat session create/delete cycles
 *  10 editor edit+save cycles
 * = 100 cycles.
 *
 * Extension-host/webview and preview-server repeats are NOT included here; they are
 * covered by their own lifecycle suites and are named as a remaining soak gap.
 */
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, test } from 'playwright/test'
import { closeApp, enterApp, enterCode, launchApp, openFolder } from './harness'

const project = async (name: string): Promise<string> => {
  const root = await mkdtemp(join(tmpdir(), `sxclaw-q100-${name}-`))
  await mkdir(join(root, '.vscode'), { recursive: true })
  await mkdir(join(root, 'src'), { recursive: true })
  await writeFile(join(root, 'package.json'), JSON.stringify({
    name: `q100-${name}`,
    version: '1.0.0',
    private: true,
    scripts: { build: 'node build.js', slow: 'node slow.js' }
  }, null, 2), 'utf8')
  await writeFile(join(root, '.vscode', 'tasks.json'), JSON.stringify({
    version: '2.0.0',
    tasks: [{ label: 'Python check', type: 'process', command: 'python', args: ['-c', 'print("q100-python")'] }]
  }, null, 2), 'utf8')
  await writeFile(join(root, 'build.js'), "console.log('q100-build')\n", 'utf8')
  await writeFile(join(root, 'slow.js'), 'setTimeout(() => {}, 30000)\n', 'utf8')
  await writeFile(join(root, 'app.js'), ['function add(a, b) {', '  const answer = a + b', '  return answer', '}', 'setTimeout(() => {}, 30000)', ''].join('\n'), 'utf8')
  for (let index = 0; index < 10; index += 1) {
    await writeFile(join(root, 'src', `model-${index}.ts`), `export const value${index} = ${index}\n`, 'utf8')
  }
  return root
}

test('100 real mixed cycles keep processes and tasks bounded', async ({}, testInfo) => {
  test.setTimeout(600_000)
  const a = await project('a')
  const b = await project('b')
  const running = await launchApp({ env: { OPENASSIST_E2E_WORKSPACE: a } })
  const { app, page } = running
  const evidence: Record<string, unknown> = {
    host: process.platform,
    schedule: { task: 30, tab: 20, projectSwitch: 20, debugger: 10, aiSession: 10, editSave: 10 }
  }
  let cycles = 0
  const checkpoints: Array<Record<string, number>> = []
  const metrics = async (): Promise<void> => {
    const value = await app.evaluate(({ app }) => ({ rss: process.memoryUsage().rss, processes: app.getAppMetrics().length }))
    checkpoints.push({ cycle: cycles, ...value })
  }
  try {
    await enterApp(page)
    await enterCode(page)
    await page.evaluate(() => {
      const events: unknown[] = []
      ;(window as unknown as { __soakTaskEvents: unknown[] }).__soakTaskEvents = events
      window.desktopApi.codetasks.onEvent(event => {
        events.push({ at: Date.now(), event })
        if (events.length > 500) events.shift()
      })
    })
    await openFolder(page, a)
    const trust = page.locator('.trust-bar-state')
    await expect(trust).toBeEnabled({ timeout: 15_000 })
    if ((await trust.getAttribute('data-trust')) !== 'trusted') await trust.click()
    await expect(trust).toHaveAttribute('data-trust', 'trusted', { timeout: 10_000 })
    await page.getByRole('tab', { name: 'Tasks', exact: true }).click()
    await expect(page.locator('.code-task-row[data-task-id="npm:build"]')).toBeVisible({ timeout: 20_000 })
    await metrics()

    for (let index = 0; index < 10; index += 1) {
      // build pass
      await page.locator('.code-task-row[data-task-id="npm:build"] .code-task-run').click()
      await expect(page.locator('.code-task-run-row[data-task-id="npm:build"]').first()).toHaveAttribute('data-state', 'passed', { timeout: 60_000 })
      cycles += 1
      // slow start/stop
      await page.locator('.code-task-row[data-task-id="npm:slow"] .code-task-run').click()
      const slow = page.locator('.code-task-run-row[data-task-id="npm:slow"]').first()
      await expect(slow).toHaveAttribute('data-state', 'running', { timeout: 30_000 })
      // Diagnostic timing sweep crosses npm's child-spawn window; disabled in
      // acceptance runs and never used to relax the terminal-state assertion.
      if (process.env.SXCLAW_CANCEL_TIMING_SWEEP === '1') await page.waitForTimeout([0, 100, 150, 200, 225, 250, 275, 300, 350, 400][index]!)
      await page.locator('.code-task-row[data-task-id="npm:slow"]').getByRole('button', { name: 'Stop', exact: true }).click()
      await expect(slow).toHaveAttribute('data-state', 'stopped', { timeout: 30_000 })
      cycles += 1
      // Python process task
      await page.locator('.code-task-row[data-task-id="vscode:Python-check"] .code-task-run').click()
      await expect(page.locator('.code-task-run-row[data-task-id="vscode:Python-check"]').first()).toHaveAttribute('data-state', 'passed', { timeout: 60_000 })
      cycles += 1
      if (index === 4) await metrics()
    }

    // 20 tab cycles: open and close 10 models.
    await page.getByRole('button', { name: 'Explorer', exact: true }).click()
    if (!(await page.locator('.code-sidebar').isVisible())) await page.getByRole('button', { name: 'Explorer', exact: true }).click()
    await page.locator('.code-tree').getByText('src', { exact: true }).click()
    for (let index = 0; index < 10; index += 1) {
      const name = `model-${index}.ts`
      await page.locator('.code-tree').getByText(name, { exact: true }).click()
      await expect(page.locator('.code-crumb[data-file="true"]')).toHaveAttribute('title', `src/${name}`, { timeout: 20_000 })
      cycles += 1
      await page.locator('.code-tab[title="src/' + name + '"] .code-tab-close').click()
      await expect(page.locator('.code-tab[title="src/' + name + '"]')).toHaveCount(0, { timeout: 15_000 })
      cycles += 1
    }

    // 20 project switches.
    for (let index = 0; index < 20; index += 1) {
      await openFolder(page, index % 2 === 0 ? b : a)
      cycles += 1
    }
    await metrics()

    // 10 debugger launch/disconnect cycles.
    await openFolder(page, a)
    await page.getByRole('button', { name: 'Explorer', exact: true }).click()
    if (!(await page.locator('.code-sidebar').isVisible())) await page.getByRole('button', { name: 'Explorer', exact: true }).click()
    await page.locator('.code-tree').getByText('app.js', { exact: true }).click()
    await page.locator('.code-monaco-host .monaco-editor').first().waitFor({ state: 'visible', timeout: 20_000 })
    for (let index = 0; index < 10; index += 1) {
      await page.getByRole('button', { name: 'Run and Debug', exact: true }).click()
      if (!(await page.locator('.code-debug-panel').isVisible())) await page.getByRole('button', { name: 'Run and Debug', exact: true }).click()
      await page.getByRole('button', { name: 'Launch debugger', exact: true }).click()
      const live = page.locator('.code-debug-session[data-state="running"], .code-debug-session[data-state="stopped"], .code-debug-session[data-state="launching"]').first()
      await expect(live).toBeVisible({ timeout: 90_000 })
      await live.getByRole('button', { name: 'Disconnect', exact: true }).click()
      await expect.poll(async () => await page.locator('.code-debug-session[data-state="running"], .code-debug-session[data-state="stopped"], .code-debug-session[data-state="launching"]').count(), { timeout: 15_000 }).toBe(0)
      cycles += 1
    }
    await metrics()

    // 10 AI session create/delete cycles through the real workspace-scoped service.
    for (let index = 0; index < 10; index += 1) {
      const created = await page.evaluate(async (n) => {
        const result = await window.desktopApi.codechat.createSession({ title: `Q100 ${n}`, modelRef: null })
        return result.ok ? result.data.id : null
      }, index)
      expect(created).not.toBeNull()
      const deleted = await page.evaluate(async (id) => {
        const result = await window.desktopApi.codechat.deleteSession({ sessionId: id as string })
        return result.ok
      }, created)
      expect(deleted).toBe(true)
      cycles += 1
    }

    // 10 editor edit+save cycles on a scratch file.
    await openFolder(page, a)
    await page.getByRole('button', { name: 'Explorer', exact: true }).click()
    if (!(await page.locator('.code-sidebar').isVisible())) await page.getByRole('button', { name: 'Explorer', exact: true }).click()
    await page.locator('.code-tree').getByText('src', { exact: true }).click()
    await page.locator('.code-tree').getByText('model-0.ts', { exact: true }).click()
    await page.locator('.code-monaco-host .monaco-editor').first().waitFor({ state: 'visible', timeout: 20_000 })
    for (let index = 0; index < 10; index += 1) {
      await page.locator('.code-monaco-host .monaco-editor').click()
      await page.keyboard.press('End')
      await page.keyboard.type(` // q${index}`)
      await page.locator('.code-save-button').click()
      await expect(page.locator('.code-file-dirty-badge')).toHaveCount(0, { timeout: 15_000 })
      cycles += 1
    }
    await metrics()

    const taskState = await page.evaluate(async () => {
      const result = await window.desktopApi.codetasks.getState()
      return result.ok ? { runs: result.data.runs.length, running: result.data.runs.filter((run) => run.state === 'running').length } : null
    })
    const sessions = await page.evaluate(async () => {
      const result = await window.desktopApi.dap.listSessions()
      return result.ok ? result.data.sessions.filter((session) => ['starting', 'launching', 'running', 'stopped'].includes(session.state)).length : null
    })
    evidence.cycles = cycles
    evidence.checkpoints = checkpoints
    evidence.taskState = taskState
    evidence.liveDebugSessions = sessions
    expect(cycles).toBe(100)
    expect(taskState?.running).toBe(0)
    expect(sessions).toBe(0)
    const first = checkpoints[0]
    const last = checkpoints.at(-1)
    expect(last).toBeDefined()
    expect((last?.processes ?? 0) - (first?.processes ?? 0)).toBeLessThanOrEqual(2)
    await mkdir(join(process.cwd(), 'docs', 'perf'), { recursive: true })
    await writeFile(join(process.cwd(), 'docs', 'perf', 'session-q-soak-100.json'), `${JSON.stringify(evidence, null, 2)}\n`, 'utf8')
  } catch (error) {
    const taskDiagnostics = await page.evaluate(async () => ({
      state: await window.desktopApi.codetasks.getState(),
      events: (window as unknown as { __soakTaskEvents?: unknown[] }).__soakTaskEvents,
      rows: [...document.querySelectorAll('.code-task-run-row')].map(row => ({ id: row.getAttribute('data-run-id'), task: row.getAttribute('data-task-id'), state: row.getAttribute('data-state') }))
    })).catch(() => null)
    await testInfo.attach('task-lifecycle-failure', { body: Buffer.from(JSON.stringify({ cycles, taskDiagnostics }, null, 2)), contentType: 'application/json' })
    throw error
  } finally {
    await closeApp(running)
    await rm(a, { recursive: true, force: true })
    await rm(b, { recursive: true, force: true })
  }
})