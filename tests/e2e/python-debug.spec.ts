/**
 * Session N — `.vscode/launch.json` → real Python debugpy session.
 *
 * The adapter, interpreter and debuggee are real. debugpy is environment-gated:
 * when it is not installed the skip reason names the exact missing prerequisite
 * instead of pretending Python debugging works.
 */
import { spawnSync } from 'node:child_process'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { chooseCustomOption } from './custom-select'
import { expect, test } from 'playwright/test'
import { closeApp, enterApp, enterCode, launchApp, openFolder } from './harness'
import { captureView, stabilize } from './visual-capture'

const debugpyAvailable = (): boolean => {
  const probe = spawnSync('python', ['-c', 'import debugpy; print(debugpy.__version__)'], {
    encoding: 'utf8',
    timeout: 20_000,
    windowsHide: true
  })
  return probe.status === 0 && /^\d+\.\d+/u.test((probe.stdout ?? '').trim())
}

test('launch.json starts a real Python process and stops at a genuine breakpoint', async () => {
  test.setTimeout(300_000)
  test.skip(!debugpyAvailable(), 'Python/debugpy is not installed on this machine (python -m pip install debugpy).')
  const workspace = await mkdtemp(join(tmpdir(), 'sxclaw-python-debug-'))
  await mkdir(join(workspace, '.vscode'), { recursive: true })
  await writeFile(join(workspace, '.vscode', 'launch.json'), JSON.stringify({
    version: '0.2.0',
    configurations: [
      {
        name: 'Debug Python app',
        type: 'python',
        request: 'launch',
        program: '${workspaceFolder}/app.py',
        args: ['--mode', 'fixture'],
        cwd: '${workspaceFolder}',
        stopOnEntry: false
      }
    ]
  }, null, 2), 'utf8')
  await writeFile(join(workspace, 'app.py'), [
    'import sys',
    '',
    'def add(a, b):',
    '    answer = a + b',
    '    return answer',
    '',
    'print(add(2, 40))',
    'print(sys.argv[1] if len(sys.argv) > 1 else "none")',
    ''
  ].join('\n'), 'utf8')

  const running = await launchApp({ env: { OPENASSIST_E2E_WORKSPACE: workspace } })
  const { app, page } = running
  try {
    await enterApp(page)
    await enterCode(page)
    await openFolder(page, workspace)
    const trust = page.locator('.trust-bar-state')
    await expect(trust).toBeEnabled({ timeout: 15_000 })
    if ((await trust.getAttribute('data-trust')) !== 'trusted') await trust.click()
    await expect(trust).toHaveAttribute('data-trust', 'trusted', { timeout: 10_000 })

    await page.locator('.code-tree').getByText('app.py', { exact: true }).click()
    await expect(page.locator('.code-monaco-host .monaco-editor')).toBeVisible({ timeout: 25_000 })
    await page.locator('.code-monaco-host .view-line').nth(4).click()
    await page.keyboard.press('F9')
    await page.getByRole('button', { name: 'Run and Debug', exact: true }).click()
    await expect(page.locator('.code-debug-bp-row')).toHaveAttribute('title', 'app.py:5', { timeout: 15_000 })

    const config = page.locator('#code-debug-launch-config')
    await expect(config).toBeVisible({ timeout: 20_000 })
    await chooseCustomOption(page, config, 'Debug Python app')
    await page.getByRole('button', { name: 'Run configuration', exact: true }).click()

    const frame = page.locator('.code-debug-frame').first()
    await expect(frame).toHaveAttribute('title', /app\.py:5$/u, { timeout: 120_000 })
    const answer = page.locator('.code-debug-var', { hasText: 'answer' }).first()
    await expect(answer.locator('.code-debug-var-value')).toContainText('42', { timeout: 30_000 })
    await expect(page.locator('.code-debug-session[data-state="stopped"]').first()).toBeVisible()
    await stabilize(page)
    await captureView(app, page, '19-python-debugger-stopped.png', { view: 'Python debugger stopped', theme: 'dark', fixture: 'python-debugpy-launch', expected: ['real breakpoint', 'variables', 'call stack'] })
    await page.getByRole('button', { name: 'Disconnect', exact: true }).click()
  } finally {
    await closeApp(running)
    await rm(workspace, { recursive: true, force: true, maxRetries: 12, retryDelay: 200 })
  }
})
