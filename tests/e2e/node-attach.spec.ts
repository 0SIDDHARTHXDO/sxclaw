/**
 * Session N — validated Node inspector attach (DEBUG-03).
 *
 * A REAL external Node process is started by the test. SXCLAW attaches through
 * the built-in inspector bridge, and disconnecting must detach without killing
 * the process (it keeps writing its heartbeat).
 */
import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { chooseCustomOption } from './custom-select'
import { expect, test } from 'playwright/test'
import { closeApp, enterApp, enterCode, launchApp, openFolder } from './harness'

const startInspector = async (workspace: string): Promise<{ child: ChildProcessWithoutNullStreams; port: number }> => {
  const child = spawn(process.execPath, ['--inspect=127.0.0.1:0', join(workspace, 'app.js')], {
    cwd: workspace,
    windowsHide: true,
    stdio: ['ignore', 'pipe', 'pipe']
  })
  const port = await new Promise<number>((resolve, reject) => {
    let stderr = ''
    const timer = setTimeout(() => reject(new Error(`Inspector did not start: ${stderr.slice(-500)}`)), 15_000)
    child.stderr.on('data', (chunk: Buffer) => {
      stderr += chunk.toString('utf8')
      const match = /ws:\/\/127\.0\.0\.1:(\d+)\//u.exec(stderr)
      if (match !== null) {
        clearTimeout(timer)
        resolve(Number(match[1]))
      }
    })
    child.once('exit', (code) => { clearTimeout(timer); reject(new Error(`Inspector exited early (${String(code)}): ${stderr.slice(-500)}`)) })
  })
  return { child, port }
}

const alive = (pid: number | undefined): boolean => {
  if (pid === undefined) return false
  try { process.kill(pid, 0); return true } catch { return false }
}

test('Node attach uses a validated loopback endpoint and never kills the external process', async () => {
  test.setTimeout(240_000)
  const workspace = await mkdtemp(join(tmpdir(), 'sxclaw-node-attach-'))
  await mkdir(join(workspace, '.vscode'), { recursive: true })
  await writeFile(join(workspace, 'app.js'), [
    "const fs = require('node:fs')",
    "fs.writeFileSync('started.txt', 'started')",
    "setInterval(() => fs.appendFileSync('heartbeat.txt', '.'), 150)",
    ''
  ].join('\n'), 'utf8')
  const inspector = await startInspector(workspace)
  await writeFile(join(workspace, '.vscode', 'launch.json'), JSON.stringify({
    version: '0.2.0',
    configurations: [
      { name: 'Attach fixture', type: 'node', request: 'attach', port: inspector.port }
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
    await chooseCustomOption(page, config, 'Attach fixture')
    await page.getByRole('button', { name: 'Run configuration', exact: true }).click()
    const session = page.locator('.code-debug-session[data-attached="true"]').first()
    await expect(session).toBeVisible({ timeout: 60_000 })

    const before = (await readFile(join(workspace, 'heartbeat.txt'), 'utf8')).length
    await page.getByRole('button', { name: 'Disconnect', exact: true }).click()
    await expect.poll(async () => alive(inspector.child.pid), { timeout: 10_000 }).toBe(true)
    await expect.poll(async () => (await readFile(join(workspace, 'heartbeat.txt'), 'utf8')).length, { timeout: 10_000 }).toBeGreaterThan(before)
    expect(alive(inspector.child.pid)).toBe(true)
  } finally {
    inspector.child.kill()
    await closeApp(running)
    await rm(workspace, { recursive: true, force: true })
  }
})
