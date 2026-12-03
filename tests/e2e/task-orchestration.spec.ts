/**
 * Session N — real task dependency orchestration through the Tasks panel.
 *
 * One workspace, one managed runner: sequential prerequisites, a genuine
 * background readiness marker, problem-matcher diagnostics and an explicitly
 * approved shell task. Every marker file is written by a real child process.
 */
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, test } from 'playwright/test'
import { closeApp, enterApp, enterCode, launchApp, openFolder } from './harness'

const append = (name: string, value: string): string =>
  `require('node:fs').appendFileSync(${JSON.stringify(name)}, ${JSON.stringify(value)})\n`

test('dependency order, background readiness, problem matchers and reviewed shell execution', async () => {
  test.setTimeout(300_000)
  const workspace = await mkdtemp(join(tmpdir(), 'sxclaw-task-graph-e2e-'))
  await mkdir(join(workspace, '.vscode'), { recursive: true })
  await writeFile(join(workspace, '.vscode', 'tasks.json'), JSON.stringify({
    version: '2.0.0',
    tasks: [
      { label: 'First', type: 'process', command: 'node', args: ['first.js'] },
      { label: 'Second', type: 'process', command: 'node', args: ['second.js'] },
      {
        label: 'All',
        type: 'process',
        command: 'node',
        args: ['all.js'],
        dependsOn: ['First', 'Second'],
        dependsOrder: 'sequence'
      },
      {
        label: 'Watch',
        type: 'process',
        command: 'node',
        args: ['watch.js'],
        isBackground: true,
        problemMatcher: { background: { endsPattern: '^READY$' } }
      },
      { label: 'After watch', type: 'process', command: 'node', args: ['after-watch.js'], dependsOn: ['Watch'] },
      { label: 'Typecheck', type: 'process', command: 'node', args: ['typecheck.js'], problemMatcher: '$tsc' },
      { label: 'Shell reviewed', type: 'shell', command: 'node shell.js' },
      { label: 'Cross source', type: 'process', command: 'node', args: ['cross.js'], dependsOn: ['task:npm:dep'] }
    ]
  }, null, 2), 'utf8')
  await writeFile(join(workspace, 'first.js'), append('order.txt', 'First\n'), 'utf8')
  await writeFile(join(workspace, 'second.js'), append('order.txt', 'Second\n'), 'utf8')
  await writeFile(join(workspace, 'all.js'), append('order.txt', 'All\n'), 'utf8')
  await writeFile(join(workspace, 'watch.js'), [
    "console.log('starting watcher')",
    "setTimeout(() => console.log('READY'), 200)",
    'setInterval(() => {}, 1000)',
    ''
  ].join('\n'), 'utf8')
  await writeFile(join(workspace, 'after-watch.js'), append('after-watch.txt', 'ran\n'), 'utf8')
  await mkdir(join(workspace, 'src'), { recursive: true })
  await writeFile(join(workspace, 'src', 'app.ts'), 'export const answer: number = 1\n', 'utf8')
  await writeFile(join(workspace, 'typecheck.js'), [
    "console.log('src/app.ts(1,14): error TS2322: Type string is not assignable to type number.')",
    'process.exit(1)',
    ''
  ].join('\n'), 'utf8')
  await writeFile(join(workspace, 'shell.js'), append('shell.txt', 'approved\n'), 'utf8')
  await writeFile(join(workspace, 'package.json'), JSON.stringify({
    name: 'task-graph-e2e',
    version: '1.0.0',
    private: true,
    scripts: { dep: 'node dep-npm.js' }
  }), 'utf8')
  await writeFile(join(workspace, 'dep-npm.js'), append('cross-order.txt', 'npm-dep\n'), 'utf8')
  await writeFile(join(workspace, 'cross.js'), append('cross-order.txt', 'vscode-root\n'), 'utf8')

  const running = await launchApp({ env: { OPENASSIST_E2E_WORKSPACE: workspace } })
  const { page } = running
  try {
    await enterApp(page)
    await enterCode(page)
    await openFolder(page, workspace)
    const trust = page.locator('.trust-bar-state')
    await expect(trust).toBeEnabled({ timeout: 15_000 })
    if ((await trust.getAttribute('data-trust')) !== 'trusted') await trust.click()
    await expect(trust).toHaveAttribute('data-trust', 'trusted', { timeout: 10_000 })
    await page.getByRole('tab', { name: 'Tasks', exact: true }).click()
    await expect(page.locator('.code-tasks-panel')).toBeVisible({ timeout: 20_000 })

    const taskRow = (label: string) => page.locator('.code-task-row', { hasText: `[tasks.json] ${label}` }).first()
    const runRow = (label: string) => page.locator('.code-task-run-row', { hasText: `[tasks.json] ${label}` }).first()

    // Sequential dependency order is established by the real processes.
    await expect(taskRow('All').locator('.code-task-deps')).toContainText('2')
    await taskRow('All').locator('.code-task-run').click()
    await expect(runRow('All')).toHaveAttribute('data-state', 'passed', { timeout: 90_000 })
    expect(await readFile(join(workspace, 'order.txt'), 'utf8')).toBe('First\nSecond\nAll\n')

    // A qualified cross-source dependency runs the npm task first.
    await taskRow('Cross source').locator('.code-task-run').click()
    await expect(runRow('Cross source')).toHaveAttribute('data-state', 'passed', { timeout: 90_000 })
    expect(await readFile(join(workspace, 'cross-order.txt'), 'utf8')).toBe('npm-dep\nvscode-root\n')

    // A background prerequisite must print its marker before the dependent starts.
    await taskRow('After watch').locator('.code-task-run').click()
    await expect(runRow('After watch')).toHaveAttribute('data-state', 'passed', { timeout: 90_000 })
    expect(await readFile(join(workspace, 'after-watch.txt'), 'utf8')).toBe('ran\n')
    await expect(runRow('Watch')).toHaveAttribute('data-state', 'stopped', { timeout: 30_000 })

    // Problem matcher diagnostics reach the shared Problems panel.
    await taskRow('Typecheck').locator('.code-task-run').click()
    await expect(runRow('Typecheck')).toHaveAttribute('data-state', 'failed', { timeout: 60_000 })
    await page.getByRole('tab', { name: 'Problems', exact: true }).click()
    const problem = page.locator('.code-problems-row', { hasText: 'src/app.ts' }).first()
    await expect(problem).toBeVisible({ timeout: 20_000 })
    await expect(problem).toContainText('Type string is not assignable to type number.')
    await page.getByRole('tab', { name: 'Tasks', exact: true }).click()

    // A shell task does not run until the exact command is reviewed and approved.
    await taskRow('Shell reviewed').locator('.code-task-run').click()
    const dialog = page.locator('.code-task-shell-dialog')
    await expect(dialog).toBeVisible({ timeout: 15_000 })
    await expect(dialog).toHaveAttribute('aria-modal', 'true')
    await expect(dialog.getByRole('button', { name: 'Cancel', exact: true })).toBeFocused()
    await expect(dialog.locator('.code-task-shell-command code')).toHaveText('node shell.js')
    await expect.poll(async () => await readFile(join(workspace, 'shell.txt'), 'utf8').catch(() => '')).toBe('')
    // Escape is a real cancel path; reopening keeps the exact command review.
    await page.keyboard.press('Escape')
    await expect(dialog).toBeHidden()
    await expect(taskRow('Shell reviewed').locator('.code-task-run')).toBeFocused()
    await taskRow('Shell reviewed').locator('.code-task-run').click()
    await expect(dialog).toBeVisible()
    await dialog.getByRole('button', { name: 'Run approved command', exact: true }).click()
    await expect(runRow('Shell reviewed')).toHaveAttribute('data-state', 'passed', { timeout: 60_000 })
    expect(await readFile(join(workspace, 'shell.txt'), 'utf8')).toBe('approved\n')
  } finally {
    await closeApp(running)
    await rm(workspace, { recursive: true, force: true })
  }
})
