/**
 * `.vscode/launch.json` → real Node debugger (Session M).
 *
 * The pre-launch task runs through the same managed task runner and must pass
 * before the DAP adapter starts. The breakpoint and variables below come from a
 * genuine Node inspector session; nothing is mocked.
 */
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, test } from 'playwright/test'
import { chooseCustomOption } from './custom-select'
import { closeApp, enterApp, enterCode, launchApp, openFolder } from './harness'

test('launch.json runs its preLaunchTask and then starts a real Node session with breakpoints', async () => {
  test.setTimeout(300_000)
  const workspace = await mkdtemp(join(tmpdir(), 'sxclaw-vscode-launch-'))
  await mkdir(join(workspace, '.vscode'), { recursive: true })
  await writeFile(join(workspace, '.vscode', 'tasks.json'), JSON.stringify({
    version: '2.0.0',
    tasks: [
      {
        label: 'Build fixture',
        type: 'process',
        command: 'node',
        args: ['${workspaceFolder}/build.js']
      },
      {
        label: 'Fail fixture',
        type: 'process',
        command: 'node',
        args: ['${workspaceFolder}/fail.js']
      }
    ]
  }, null, 2), 'utf8')
  await writeFile(join(workspace, '.vscode', 'launch.json'), JSON.stringify({
    version: '0.2.0',
    configurations: [
      {
        name: 'Debug fixture',
        type: 'node',
        request: 'launch',
        program: '${workspaceFolder}/app.js',
        preLaunchTask: 'Build fixture'
      },
      {
        name: 'Debug after failed build',
        type: 'node',
        request: 'launch',
        program: '${workspaceFolder}/app.js',
        preLaunchTask: 'Fail fixture'
      }
    ]
  }, null, 2), 'utf8')
  await writeFile(join(workspace, 'build.js'), "require('node:fs').mkdirSync('dist', { recursive: true }); require('node:fs').writeFileSync('dist/launch-marker.txt', 'built-before-debug')\n", 'utf8')
  await writeFile(join(workspace, 'fail.js'), "require('node:fs').writeFileSync('dist/failed.txt', 'failed'); process.exit(3)\n", 'utf8')
  await writeFile(join(workspace, 'app.js'), [
    'function add(a, b) {',
    '  const answer = a + b',
    '  return answer',
    '}',
    'console.log(add(2, 40))',
    ''
  ].join('\n'), 'utf8')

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
    await page.locator('.code-tree').getByText('app.js', { exact: true }).click()
    await expect(page.locator('.code-monaco-host .monaco-editor')).toBeVisible({ timeout: 25_000 })
    await page.locator('.code-monaco-host .view-line').nth(2).click()
    await page.keyboard.press('F9')
    await page.getByRole('button', { name: 'Run and Debug', exact: true }).click()
    await expect(page.locator('.code-debug-bp-row')).toHaveAttribute('title', 'app.js:3', { timeout: 15_000 })

    const config = page.locator('#code-debug-launch-config')
    await expect(config).toBeVisible({ timeout: 20_000 })
    await chooseCustomOption(page, config, 'Debug fixture')
    await page.getByRole('button', { name: 'Run configuration', exact: true }).click()
    await expect(page.locator('.code-debug-frame').first()).toHaveAttribute('title', 'app.js:3', { timeout: 90_000 })
    const answer = page.locator('.code-debug-var', { hasText: 'answer' }).first()
    await expect(answer.locator('.code-debug-var-value')).toContainText('42', { timeout: 30_000 })
    expect(await readFile(join(workspace, 'dist', 'launch-marker.txt'), 'utf8')).toBe('built-before-debug')
    await page.getByRole('button', { name: 'Disconnect', exact: true }).click()

    // A failed pre-launch task blocks debugger startup with its real code.
    const sessionsBefore = await page.locator('.code-debug-session').count()
    await chooseCustomOption(page, config, 'Debug after failed build')
    await page.getByRole('button', { name: 'Run configuration', exact: true }).click()
    await expect(page.locator('.code-error-card')).toContainText(/preLaunchTask "Fail fixture" failed/u, { timeout: 60_000 })
    await expect(page.locator('.code-debug-session')).toHaveCount(sessionsBefore)
  } finally {
    await closeApp(running)
    await rm(workspace, { recursive: true, force: true })
  }
})
