/**
 * Session O — genuine Python debugpy attach.
 *
 * An EXTERNAL Python process starts debugpy and waits for a client. SXCLAW
 * attaches through the real DAP service, stops at a real breakpoint, reads the
 * real variable, continues, then detaches WITHOUT killing the external process.
 */
import { spawn, spawnSync, type ChildProcessWithoutNullStreams } from 'node:child_process'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { chooseCustomOption } from './custom-select'
import { expect, test } from 'playwright/test'
import { closeApp, enterApp, enterCode, launchApp, openFolder } from './harness'

const debugpyAvailable = (): boolean => {
  const probe = spawnSync('python', ['-c', 'import debugpy; print(debugpy.__version__)'], {
    encoding: 'utf8', timeout: 20_000, windowsHide: true
  })
  return probe.status === 0 && /^\d+\.\d+/u.test((probe.stdout ?? '').trim())
}

const freePort = (): Promise<number> => new Promise((resolve, reject) => {
  const server = createServer()
  server.once('error', reject)
  server.listen(0, '127.0.0.1', () => {
    const address = server.address()
    if (address === null || typeof address === 'string') { server.close(); reject(new Error('no port')); return }
    const port = address.port
    server.close(() => resolve(port))
  })
})

const alive = (pid: number | undefined): boolean => {
  if (pid === undefined) return false
  try { process.kill(pid, 0); return true } catch { return false }
}

interface ExternalTarget {
  readonly child: ChildProcessWithoutNullStreams
  readonly port: number
}

const startTarget = async (workspace: string): Promise<ExternalTarget> => {
  const port = await freePort()
  const child = spawn(process.platform === 'win32' ? 'python' : 'python3', [
    '-Xfrozen_modules=off',
    '-m', 'debugpy',
    '--listen', `127.0.0.1:${port}`,
    '--wait-for-client',
    join(workspace, 'app.py')
  ], {
    cwd: workspace,
    windowsHide: true,
    stdio: ['ignore', 'pipe', 'pipe'],
    env: { ...process.env, PYDEVD_DISABLE_FILE_VALIDATION: '1' }
  })
  await new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => resolve(), 1_500)
    child.once('exit', (code) => {
      clearTimeout(timer)
      reject(new Error(`External debugpy target exited before attach (${String(code)}).`))
    })
  })
  if (!alive(child.pid)) throw new Error('External debugpy target is not alive after startup.')
  return { child, port }
}

test('attaches to an external debugpy target, hits a real breakpoint and detaches without killing it', async () => {
  test.setTimeout(300_000)
  test.skip(!debugpyAvailable(), 'Python/debugpy is not installed on this machine (python -m pip install debugpy).')
  const workspace = await mkdtemp(join(tmpdir(), 'sxclaw-python-attach-'))
  await mkdir(join(workspace, '.vscode'), { recursive: true })
  await writeFile(join(workspace, 'app.py'), [
    'import time',
    '',
    'def add(a, b):',
    '    answer = a + b',
    '    return answer',
    '',
    'print(add(2, 40))',
    'while True:',
    "    open('heartbeat.txt', 'a', encoding='utf8').write('.')",
    '    time.sleep(0.2)',
    ''
  ].join('\n'), 'utf8')
  const target = await startTarget(workspace)
  await writeFile(join(workspace, '.vscode', 'launch.json'), JSON.stringify({
    version: '0.2.0',
    configurations: [
      { name: 'Attach Python fixture', type: 'python', request: 'attach', port: target.port }
    ]
  }, null, 2), 'utf8')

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

    await page.locator('.code-tree').getByText('app.py', { exact: true }).click()
    await expect(page.locator('.code-monaco-host .monaco-editor')).toBeVisible({ timeout: 25_000 })
    await page.locator('.code-monaco-host .view-line').nth(4).click()
    await page.keyboard.press('F9')
    await page.getByRole('button', { name: 'Run and Debug', exact: true }).click()
    await expect(page.locator('.code-debug-bp-row')).toHaveAttribute('title', 'app.py:5', { timeout: 15_000 })

    const config = page.locator('#code-debug-launch-config')
    await expect(config).toBeVisible({ timeout: 20_000 })
    await chooseCustomOption(page, config, 'Attach Python fixture')
    await expect(config).toContainText('attach')
    await page.getByRole('button', { name: 'Run configuration', exact: true }).click()

    const session = page.locator('.code-debug-session[data-attached="true"]').first()
    await expect(session).toBeVisible({ timeout: 90_000 })
    // A second attach to the same listener is refused with a named error.
    await page.getByRole('button', { name: 'Run configuration', exact: true }).click()
    await expect(page.locator('.code-error-card')).toContainText('already attached', { timeout: 20_000 })
    const frame = page.locator('.code-debug-frame').first()
    await expect(frame).toHaveAttribute('title', /app\.py:5$/u, { timeout: 60_000 })
    const answer = page.locator('.code-debug-var', { hasText: 'answer' }).first()
    await expect(answer.locator('.code-debug-var-value')).toContainText('42', { timeout: 30_000 })

    await page.getByRole('button', { name: 'Continue', exact: true }).click()
    await expect.poll(async () => await readFile(join(workspace, 'heartbeat.txt'), 'utf8').catch(() => ''), { timeout: 15_000 }).not.toBe('')
    const before = (await readFile(join(workspace, 'heartbeat.txt'), 'utf8')).length
    await page.getByRole('button', { name: 'Disconnect', exact: true }).click()
    await expect.poll(async () => alive(target.child.pid), { timeout: 10_000 }).toBe(true)
    await expect.poll(async () => (await readFile(join(workspace, 'heartbeat.txt'), 'utf8')).length, { timeout: 10_000 }).toBeGreaterThan(before)
    expect(alive(target.child.pid)).toBe(true)
  } finally {
    target.child.kill()
    await closeApp(running)
    await rm(workspace, { recursive: true, force: true })
  }
})

test('a Python attach with no listener fails honestly and creates no live session', async () => {
  test.setTimeout(180_000)
  const workspace = await mkdtemp(join(tmpdir(), 'sxclaw-python-attach-missing-'))
  await mkdir(join(workspace, '.vscode'), { recursive: true })
  const port = await freePort()
  await writeFile(join(workspace, '.vscode', 'launch.json'), JSON.stringify({
    version: '0.2.0',
    configurations: [
      { name: 'Missing Python target', type: 'python', request: 'attach', port }
    ]
  }, null, 2), 'utf8')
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
    await page.getByRole('button', { name: 'Run and Debug', exact: true }).click()
    const config = page.locator('#code-debug-launch-config')
    await expect(config).toBeVisible({ timeout: 20_000 })
    await chooseCustomOption(page, config, 'Missing Python target')
    await page.getByRole('button', { name: 'Run configuration', exact: true }).click()
    await expect(page.locator('.code-error-card')).toContainText(`No debugpy listener answered at 127.0.0.1:${port}`, { timeout: 30_000 })
    await expect(page.locator('.code-debug-session[data-attached="true"]')).toHaveCount(0)
  } finally {
    await closeApp(running)
    await rm(workspace, { recursive: true, force: true })
  }
})
