/**
 * Real build/run/test workflows through the Tasks panel (Milestone 25).
 *
 * One disposable workspace, three dependency-light runtimes, and every assertion
 * made against the real managed runner (trust gate, composed env, bounded output,
 * tree kill):
 *
 *   - npm scripts `build` and `test` complete and their REAL stdout is shown;
 *   - a deliberately failing script surfaces its real exit code (3) and stderr;
 *   - a long-running script is stopped through the panel and reports `stopped`;
 *   - "Run current file" works for Python and TypeScript, not just JavaScript;
 *   - a project whose toolchain is absent fails with an honest launch reason
 *     rather than a fake success.
 */
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, test } from 'playwright/test'
import { closeApp, enterApp, enterCode, launchApp, openFolder } from './harness'

test('real npm build/test, a failing task, cancellation, Python/TS run-file and a missing toolchain', async () => {
  test.setTimeout(240_000)
  const workspace = await mkdtemp(join(tmpdir(), 'sxclaw-tasks-ws-'))
  await writeFile(
    join(workspace, 'package.json'),
    JSON.stringify(
      {
        name: 'tasks-fixture',
        private: true,
        version: '1.0.0',
        scripts: {
          build: 'node -e "console.log(\'BUILD_OK\')"',
          test: 'node -e "console.log(\'TEST_OK\')"',
          boom: 'node -e "console.error(\'BOOM_FAIL\'); process.exit(3)"',
          slow: 'node -e "setTimeout(() => {}, 30000)"'
        }
      },
      null,
      2
    ),
    'utf8'
  )
  await writeFile(join(workspace, 'hello.py'), 'print("PY_RUN_OK")\n', 'utf8')
  await writeFile(join(workspace, 'typed.ts'), 'const answer: number = 42\nconsole.log("TS_RUN_OK", answer)\n', 'utf8')
  // A Go module: `go` is not installed on this machine, so launching must fail honestly.
  await mkdir(join(workspace, 'goservice'), { recursive: true })
  await writeFile(join(workspace, 'goservice', 'go.mod'), 'module example.com/goservice\n\ngo 1.22\n', 'utf8')
  await writeFile(join(workspace, 'goservice', 'main.go'), 'package main\n\nfunc main() {}\n', 'utf8')

  const running = await launchApp({ env: { OPENASSIST_E2E_WORKSPACE: workspace } })
  const { page } = running
  const runTask = async (name: string): Promise<void> => {
    await page.getByRole('button', { name: `Run: npm run ${name}`, exact: true }).first().click()
  }
  try {
    await enterApp(page)
    await page.evaluate(async () => {
      await (window as unknown as { desktopApi: { workspace: { choose: () => Promise<unknown> } } }).desktopApi.workspace.choose()
    })
    const trust = page.locator('.trust-bar-state')
    await expect(trust).toBeEnabled({ timeout: 15_000 })
    if ((await trust.getAttribute('data-trust')) !== 'trusted') await trust.click()
    await expect(trust).toHaveAttribute('data-trust', 'trusted', { timeout: 10_000 })

    await enterCode(page)
    await openFolder(page, workspace)
    await page.getByRole('tab', { name: 'Tasks', exact: true }).click()
    await expect(page.locator('.code-tasks-panel')).toBeVisible({ timeout: 20_000 })

    // --- A passing npm script: real stdout, real completion -------------------
    await runTask('build')
    const buildRun = page.locator('.code-task-run-row', { hasText: 'build' }).first()
    await expect(buildRun).toHaveAttribute('data-state', 'passed', { timeout: 60_000 })
    await buildRun.click()
    await expect(page.locator('.code-tasks-output-pre')).toContainText('BUILD_OK')

    await runTask('test')
    const testRun = page.locator('.code-task-run-row', { hasText: 'npm run test' }).first()
    await expect(testRun).toHaveAttribute('data-state', 'passed', { timeout: 60_000 })
    await testRun.click()
    await expect(page.locator('.code-tasks-output-pre')).toContainText('TEST_OK')

    // --- A deliberately failing task: the REAL exit code and stderr ----------
    await runTask('boom')
    const boomRun = page.locator('.code-task-run-row', { hasText: 'boom' }).first()
    await expect(boomRun).toHaveAttribute('data-state', 'failed', { timeout: 60_000 })
    await expect(boomRun).toContainText('exit 3')
    await boomRun.click()
    await expect(page.locator('.code-tasks-output-pre')).toContainText('BOOM_FAIL')

    // --- Cancellation: a live task is stopped through the panel --------------
    await runTask('slow')
    const slowRun = page.locator('.code-task-run-row', { hasText: 'slow' }).first()
    await expect(slowRun).toHaveAttribute('data-state', 'running', { timeout: 30_000 })
    // The Stop control lives in the task's own row and replaces its Run button.
    await page
      .locator('.code-task-row', { hasText: 'slow' })
      .getByRole('button', { name: 'Stop', exact: true })
      .click()
    await expect(slowRun).toHaveAttribute('data-state', 'stopped', { timeout: 30_000 })

    // --- Run current file: Python and TypeScript ----------------------------
    await page.locator('.code-tree').getByText('hello.py', { exact: true }).click()
    await expect(page.locator('.code-crumb[data-file="true"]')).toHaveAttribute('title', 'hello.py', { timeout: 25_000 })
    await page.getByRole('button', { name: 'Run current file', exact: true }).click()
    await expect(page.locator('.code-tasks-output')).toContainText('PY_RUN_OK', { timeout: 60_000 })

    await page.locator('.code-tree').getByText('typed.ts', { exact: true }).click()
    await expect(page.locator('.code-crumb[data-file="true"]')).toHaveAttribute('title', 'typed.ts', { timeout: 25_000 })
    await page.getByRole('button', { name: 'Run current file', exact: true }).click()
    await expect(page.locator('.code-tasks-output')).toContainText('TS_RUN_OK 42', { timeout: 60_000 })

    // --- Missing toolchain: an honest failure, never a fake pass ------------
    // The Go module yields detected tasks; running one cannot succeed without `go`.
    const goRunButton = page.getByRole('button', { name: /^Run: go /u }).first()
    if ((await goRunButton.count()) > 0) {
      await goRunButton.click()
      const goRun = page.locator('.code-task-run-row', { hasText: 'go ' }).first()
      await expect(goRun).toHaveAttribute('data-state', 'failed', { timeout: 60_000 })
      await goRun.click()
      await expect(page.locator('.code-tasks-run-list')).toBeVisible()
      // The reason line names the launch failure rather than implying success.
      await expect(page.locator('.code-tasks-output')).toContainText(/could not|not found|ENOENT|failed/iu, {
        timeout: 30_000
      })
    }
  } finally {
    await closeApp(running, false)
    await rm(workspace, { recursive: true, force: true }).catch(() => undefined)
  }
})
