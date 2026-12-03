/**
 * Test Explorer E2E (PRD TST-001/002).
 *
 * The suite is discovered from a real `package.json` test script and its real test file,
 * then RUN through the existing managed task runner. The panel must show the real terminal
 * state and the captured output — never a fake pass.
 */
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { chooseCustomOption } from './custom-select'
import { expect, test } from 'playwright/test'
import { closeApp, enterApp, enterCode, launchApp, openFolder } from './harness'

test('discovers a suite, runs its real task, and shows the captured output', async () => {
  test.setTimeout(180_000)
  const workspace = await mkdtemp(join(tmpdir(), 'sxclaw-tests-e2e-'))
  await writeFile(
    join(workspace, 'package.json'),
    JSON.stringify({ name: 'tests-fixture', version: '1.0.0', private: true, scripts: { test: 'node run-tests.mjs' } }),
    'utf8'
  )
  await writeFile(
    join(workspace, 'run-tests.mjs'),
    [
      '// TAP-shaped output; the process exits 0 even though one case fails, so the',
      '// panel must not trust the exit code alone.',
      "console.log('TAP version 13')",
      "console.log('ok 1 - adds numbers')",
      "console.log('not ok 2 - handles null')",
      "console.log('ok 3 - skips network # SKIP offline')",
      "console.log('1..3')",
      'process.exitCode = 0',
      ''
    ].join('\n'),
    'utf8'
  )
  await writeFile(join(workspace, 'core.test.js'), 'console.log("unit")\n', 'utf8')

  const running = await launchApp({ env: { OPENASSIST_E2E_WORKSPACE: workspace } })
  const { page } = running
  try {
    await enterApp(page)
    await page.evaluate(async () => {
      await (window as unknown as { desktopApi: { workspace: { choose: () => Promise<unknown> } } })
        .desktopApi.workspace.choose()
    })
    const trust = page.locator('.trust-bar-state')
    await expect(trust).toBeEnabled({ timeout: 15_000 })
    if ((await trust.getAttribute('data-trust')) !== 'trusted') await trust.click()
    await expect(trust).toHaveAttribute('data-trust', 'trusted', { timeout: 10_000 })

    await enterCode(page)
    await openFolder(page, workspace)
    await page.getByRole('tab', { name: 'Tests', exact: true }).click()
    await expect(page.locator('.code-tests')).toBeVisible({ timeout: 20_000 })

    const suite = page.locator('.code-test-suite', { hasText: 'npm run test' })
    await expect(suite).toBeVisible({ timeout: 20_000 })
    await expect(suite).toContainText('1 test files')

    await suite.getByRole('button', { name: 'Run suite', exact: true }).click()
    // The process exits 0, but the parsed cases include a failure: the suite is FAILED.
    await expect(suite).toHaveAttribute('data-state', 'failed', { timeout: 60_000 })
    await expect(suite.locator('.code-test-cases-summary')).toHaveText('1 passed · 1 failed · 1 skipped')
    await expect(suite.locator('.code-test-note')).toContainText('exited 0')
    const cases = suite.locator('.code-test-case-list li')
    await expect(cases).toHaveCount(3)
    await expect(suite.locator('.code-test-case-list')).toContainText('handles null')
    await expect(suite.locator('.code-test-output')).toContainText('not ok 2', { timeout: 30_000 })
  } finally {
    await closeApp(running)
    await rm(workspace, { recursive: true, force: true })
  }
})


test('Run All executes two independent suites and reports the failing one honestly', async () => {
  test.setTimeout(180_000)
  const workspace = await mkdtemp(join(tmpdir(), 'sxclaw-runall-'))
  const writeFixture = async (folder: string, name: string, script: string, content: string): Promise<void> => {
    await mkdir(join(workspace, 'packages', folder), { recursive: true })
    await writeFile(join(workspace, 'packages', folder, 'package.json'), JSON.stringify({ name, version: '1.0.0', private: true, scripts: { test: 'node run.js' } }), 'utf8')
    await writeFile(join(workspace, 'packages', folder, 'run.js'), content, 'utf8')
  }
  await writeFixture('passes', 'pkg-passes', 'pass', "console.log('ok 1 - passes'); process.exitCode = 0\n")
  await writeFixture('fails', 'pkg-fails', 'fail', "console.log('not ok 1 - fails'); process.exitCode = 1\n")

  const running = await launchApp({ env: { OPENASSIST_E2E_WORKSPACE: workspace } })
  const { page } = running
  try {
    await enterApp(page)
    await page.evaluate(async () => {
      await (window as unknown as { desktopApi: { workspace: { choose: () => Promise<unknown> } } })
        .desktopApi.workspace.choose()
    })
    const trust = page.locator('.trust-bar-state')
    await expect(trust).toBeEnabled({ timeout: 15_000 })
    if ((await trust.getAttribute('data-trust')) !== 'trusted') await trust.click()
    await expect(trust).toHaveAttribute('data-trust', 'trusted', { timeout: 10_000 })
    await enterCode(page)
    await openFolder(page, workspace)
    await page.getByRole('tab', { name: 'Tests', exact: true }).click()
    await expect(page.locator('.code-tests')).toBeVisible({ timeout: 20_000 })

    await page.getByRole('button', { name: 'Run all', exact: true }).click()
    const rows = page.locator('.code-test-run-suites > li')
    await expect(rows).toHaveCount(2, { timeout: 30_000 })
    await expect(page.locator('.code-tests-overall')).toHaveAttribute('data-state', 'failed', { timeout: 120_000 })
    await expect(page.locator('.code-test-run-suites > li[data-root="packages/passes"]')).toHaveAttribute('data-state', 'passed')
    await expect(page.locator('.code-test-run-suites > li[data-root="packages/fails"]')).toHaveAttribute('data-state', 'failed')
    await expect(page.locator('.code-test-run-suites > li[data-root="packages/fails"]')).toContainText('exit 1')
  } finally {
    await closeApp(running)
    await rm(workspace, { recursive: true, force: true })
  }
})

test('streams live output and cancels ONE suite while the other completes', async () => {
  test.setTimeout(300_000)
  const workspace = await mkdtemp(join(tmpdir(), 'sxclaw-live-cancel-'))
  const fixture = async (folder: string, name: string, body: string): Promise<void> => {
    await mkdir(join(workspace, 'packages', folder), { recursive: true })
    await writeFile(join(workspace, 'packages', folder, 'package.json'), JSON.stringify({ name, version: '1.0.0', private: true, scripts: { test: 'node run.js' } }), 'utf8')
    await writeFile(join(workspace, 'packages', folder, 'run.js'), body, 'utf8')
  }
  await fixture('slow', 'pkg-slow', "console.log('ok 1 - slow-live'); setTimeout(() => {}, 600000)\n")
  await fixture('quick', 'pkg-quick', "console.log('ok 1 - quick'); process.exitCode = 0\n")

  const running = await launchApp({ env: { OPENASSIST_E2E_WORKSPACE: workspace } })
  const { page } = running
  try {
    await enterApp(page)
    await page.evaluate(async () => {
      await (window as unknown as { desktopApi: { workspace: { choose: () => Promise<unknown> } } })
        .desktopApi.workspace.choose()
    })
    const trust = page.locator('.trust-bar-state')
    await expect(trust).toBeEnabled({ timeout: 15_000 })
    if ((await trust.getAttribute('data-trust')) !== 'trusted') await trust.click()
    await expect(trust).toHaveAttribute('data-trust', 'trusted', { timeout: 10_000 })
    await enterCode(page)
    await openFolder(page, workspace)
    await page.getByRole('tab', { name: 'Tests', exact: true }).click()
    await expect(page.locator('.code-tests')).toBeVisible({ timeout: 20_000 })

    await page.getByRole('button', { name: 'Run all', exact: true }).click()
    // Identify each suite by its project ROOT, not by text. `pkg-slow` only
    // appears once npm flushes its banner; under load the process may still be
    // starting, so a text filter can miss a row that exists and is running.
    const slow = page.locator('.code-test-run-suites > li[data-root="packages/slow"]')
    const quick = page.locator('.code-test-run-suites > li[data-root="packages/quick"]')
    await expect(slow).toHaveAttribute('data-state', 'running', { timeout: 90_000 })
    // Live output arrives BEFORE the process finishes.
    await expect(slow.locator('.code-test-output')).toContainText('slow-live', { timeout: 30_000 })
    // Cancel ONLY the running suite; the queued independent suite must then run and pass.
    await slow.getByRole('button', { name: 'Cancel suite', exact: true }).click()
    await expect(slow).toHaveAttribute('data-state', 'cancelled', { timeout: 30_000 })
    await expect(quick).toHaveAttribute('data-state', 'passed', { timeout: 90_000 })
    await expect(page.locator('.code-tests-overall')).toHaveAttribute('data-state', 'cancelled', { timeout: 30_000 })
  } finally {
    await closeApp(running)
    await rm(workspace, { recursive: true, force: true })
  }
})

test('bounded parallelism: limits 1-4 are genuine process concurrency and a fifth suite waits', async () => {
  test.setTimeout(600_000)
  const workspace = await mkdtemp(join(tmpdir(), 'sxclaw-concurrency-'))
  const names = ['alpha', 'beta', 'gamma', 'delta', 'epsilon']
  for (const name of names) {
    const dir = join(workspace, 'packages', name)
    await mkdir(dir, { recursive: true })
    await writeFile(join(dir, 'package.json'), JSON.stringify({ name: `pkg-${name}`, version: '1.0.0', private: true, scripts: { test: 'node run.js' } }), 'utf8')
    await writeFile(join(dir, "run.js"), [
      "const fs = require('node:fs')",
      "const marks = require('node:path').join(__dirname, 'marks.txt')",
      "fs.appendFileSync(marks, 'start ' + Date.now() + '\\n')",
      "setTimeout(() => { fs.appendFileSync(marks, 'end ' + Date.now() + '\\n') }, 1200)",
      ''
    ].join('\n'), 'utf8')
  }
  const readIntervals = async (): Promise<Array<{ start: number; end: number }>> => {
    const intervals: Array<{ start: number; end: number }> = []
    for (const name of names) {
      const text = await readFile(join(workspace, 'packages', name, 'marks.txt'), 'utf8')
      const start = /start (\d+)/u.exec(text)
      const end = /end (\d+)/u.exec(text)
      if (start !== null && end !== null) intervals.push({ start: Number(start[1]), end: Number(end[1]) })
    }
    return intervals
  }
  const maxConcurrent = (intervals: Array<{ start: number; end: number }>): number => {
    const events = intervals.flatMap((interval) => [{ at: interval.start, delta: 1 }, { at: interval.end, delta: -1 }])
    events.sort((left, right) => left.at - right.at || left.delta - right.delta)
    let active = 0
    let max = 0
    for (const event of events) { active += event.delta; max = Math.max(max, active) }
    return max
  }

  const running = await launchApp({ env: { OPENASSIST_E2E_WORKSPACE: workspace } })
  const { page } = running
  try {
    await enterApp(page)
    await page.evaluate(async () => {
      await (window as unknown as { desktopApi: { workspace: { choose: () => Promise<unknown> } } })
        .desktopApi.workspace.choose()
    })
    const trust = page.locator('.trust-bar-state')
    await expect(trust).toBeEnabled({ timeout: 15_000 })
    if ((await trust.getAttribute('data-trust')) !== 'trusted') await trust.click()
    await expect(trust).toHaveAttribute('data-trust', 'trusted', { timeout: 10_000 })
    await enterCode(page)
    await openFolder(page, workspace)
    await page.getByRole('tab', { name: 'Tests', exact: true }).click()
    await expect(page.locator('.code-tests')).toBeVisible({ timeout: 20_000 })

    const selector = page.locator('.code-tests-concurrency button[aria-haspopup="listbox"]')
    const overall = page.locator('.code-tests-overall')
    for (const limit of [1, 2, 3, 4]) {
      for (const name of names) await rm(join(workspace, 'packages', name, 'marks.txt'), { force: true })
      await chooseCustomOption(page, selector, String(limit))
      await page.getByRole('button', { name: 'Run all', exact: true }).click()
      // The previous run already says passed; wait for THIS run to actually start.
      await expect(overall).toHaveAttribute('data-state', 'running', { timeout: 30_000 })
      await expect(overall).toHaveAttribute('data-state', 'passed', { timeout: 240_000 })
      // The panel shows the limit the run ACTUALLY started with.
      await expect(page.locator('.code-tests-counts')).toContainText(`limit ${limit}`)

      const intervals = await readIntervals()
      expect(intervals).toHaveLength(names.length)
      expect(maxConcurrent(intervals)).toBe(limit)
      // Five suites at limit 4: at least one had to wait for a slot, so it started
      // after another process had already ended.
      const lastStart = Math.max(...intervals.map((interval) => interval.start))
      const firstEnd = Math.min(...intervals.map((interval) => interval.end))
      expect(lastStart).toBeGreaterThanOrEqual(firstEnd)
    }
  } finally {
    await closeApp(running)
    await rm(workspace, { recursive: true, force: true })
  }
})
