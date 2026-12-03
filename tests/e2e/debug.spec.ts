/**
 * REAL debugging UI journey (Milestone 24).
 *
 * The actual app, production IdeService, a real `debugpy` adapter and a real
 * Python runtime, driven entirely through the CODE UI: open a Python file, set a
 * breakpoint by clicking the editor gutter, launch from the Run and Debug view,
 * and verify the session stops at that line with the call stack naming the file
 * and the frame's variables holding the computed value. Then Continue to
 * completion and Disconnect.
 *
 * Provisioning (once):  py -m pip install --user debugpy
 * A machine without the module SKIPS with that command.
 */
import { spawn, spawnSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, test } from 'playwright/test'
import { closeApp, enterApp, enterCode, launchApp, openFolder } from './harness'

const debugpyReady = (): boolean => {
  const probe = spawnSync('python', ['-m', 'debugpy', '--version'], { encoding: 'utf8', timeout: 20_000 })
  return probe.status === 0
}

test('real debugpy: gutter breakpoint, launch, stop, frame, variables, continue, disconnect', async () => {
  test.skip(!debugpyReady(), 'debugpy is not installed; run: py -m pip install --user debugpy')
  test.setTimeout(240_000)

  const workspace = await mkdtemp(join(tmpdir(), 'sxclaw-debug-ws-'))
  // Line 3 is the breakpoint target: `    return total`.
  await writeFile(
    join(workspace, 'main.py'),
    'def add(a, b):\n    total = a + b\n    return total\n\nresult = add(2, 40)\nprint(f"result={result}")\n',
    'utf8'
  )

  const running = await launchApp({ env: { OPENASSIST_E2E_WORKSPACE: workspace } })
  const { page } = running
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
    await page.locator('.code-tree').getByText('main.py', { exact: true }).click()
    const editor = page.locator('.code-monaco-host .monaco-editor').first()
    await editor.waitFor({ state: 'visible', timeout: 25_000 })

    // Breakpoint on line 3 through the real editor surface: put the cursor on the
    // line by clicking it, then the product's own F9 binding toggles the glyph.
    await page.locator('.code-monaco-host .view-line').nth(2).click()
    await page.keyboard.press('F9')

    await page.getByRole('button', { name: 'Run and Debug', exact: true }).click()
    await expect(page.locator('.code-debug-bp-row')).toHaveCount(1, { timeout: 10_000 })
    await expect(page.locator('.code-debug-bp-row')).toHaveAttribute('title', 'main.py:3')

    // Launch the real adapter for this file.
    await page.locator('#code-debug-program').fill('main.py')
    await page.getByRole('button', { name: 'Launch debugger', exact: true }).click()

    // Stopped at the breakpoint: the call stack names the file and line.
    const frame = page.locator('.code-debug-frame').first()
    await expect(frame).toBeVisible({ timeout: 90_000 })
    await expect(frame).toHaveAttribute('title', 'main.py:3')
    await expect(page.locator('.code-debug-session .status-badge')).toContainText('Ready', { timeout: 30_000 })

    // Frame variables carry the real computed value.
    const total = page.locator('.code-debug-var', { hasText: 'total' }).first()
    await expect(total).toBeVisible({ timeout: 30_000 })
    await expect(total.locator('.code-debug-var-value')).toContainText('42')

    // Continue: the program finishes and the session reports it.
    await page.getByRole('button', { name: 'Continue', exact: true }).click()
    await expect(page.locator('.code-debug-session .status-badge')).toContainText('Stopped', { timeout: 60_000 })

    // Disconnect: no session is left live.
    await page.getByRole('button', { name: 'Disconnect', exact: true }).click()
    await expect(page.locator('.code-debug-session .status-badge')).toContainText('Disconnect', { timeout: 30_000 })
  } finally {
    await closeApp(running, false)
    await rm(workspace, { recursive: true, force: true }).catch(() => undefined)
  }
})

test('real Node.js: built-in inspector adapter stops on a breakpoint with real variables', async () => {
  test.setTimeout(240_000)

  const workspace = await mkdtemp(join(tmpdir(), 'sxclaw-node-debug-ws-'))
  // Line 3 is the breakpoint target: `  return total`.
  await writeFile(
    join(workspace, 'main.js'),
    [
      'function add(a, b) {',
      '  const total = a + b',
      '  return total',
      '}',
      'const result = add(2, 40)',
      'console.log(`result=${result}`)',
      ''
    ].join('\n'),
    'utf8'
  )

  const running = await launchApp({ env: { OPENASSIST_E2E_WORKSPACE: workspace } })
  const { page } = running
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
    await page.locator('.code-tree').getByText('main.js', { exact: true }).click()
    const editor = page.locator('.code-monaco-host .monaco-editor').first()
    await editor.waitFor({ state: 'visible', timeout: 25_000 })

    await page.locator('.code-monaco-host .view-line').nth(2).click()
    await page.keyboard.press('F9')

    await page.getByRole('button', { name: 'Run and Debug', exact: true }).click()
    await expect(page.locator('.code-debug-bp-row')).toHaveCount(1, { timeout: 10_000 })
    await expect(page.locator('.code-debug-bp-row')).toHaveAttribute('title', 'main.js:3')

    await page.locator('#code-debug-program').fill('main.js')
    await page.getByRole('button', { name: 'Launch debugger', exact: true }).click()

    const frame = page.locator('.code-debug-frame').first()
    await expect(frame).toBeVisible({ timeout: 90_000 })
    await expect(frame).toHaveAttribute('title', 'main.js:3')
    await expect(page.locator('.code-debug-session .status-badge')).toContainText('Ready', { timeout: 30_000 })

    const total = page.locator('.code-debug-var', { hasText: 'total' }).first()
    await expect(total).toBeVisible({ timeout: 30_000 })
    await expect(total.locator('.code-debug-var-value')).toContainText('42')

    await page.getByRole('button', { name: 'Continue', exact: true }).click()
    await expect(page.locator('.code-debug-session .status-badge')).toContainText('Stopped', { timeout: 60_000 })
    await page.getByRole('button', { name: 'Disconnect', exact: true }).click()
    await expect(page.locator('.code-debug-session .status-badge')).toContainText('Disconnect', { timeout: 30_000 })
  } finally {
    await closeApp(running, false)
    await rm(workspace, { recursive: true, force: true }).catch(() => undefined)
  }
})

test('conditional breakpoint pauses only on a match, then a logpoint prints without pausing', async () => {
  test.setTimeout(300_000)
  const workspace = await mkdtemp(join(tmpdir(), 'sxclaw-node-cond-'))
  await writeFile(
    join(workspace, 'main.js'),
    [
      'function work(n) {',
      '  const doubled = n * 2',
      '  return doubled',
      '}',
      'work(1)',
      'work(2)',
      "console.log('done')",
      ''
    ].join('\n'),
    'utf8'
  )

  const running = await launchApp({ env: { OPENASSIST_E2E_WORKSPACE: workspace } })
  const { page } = running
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
    await page.locator('.code-tree').getByText('main.js', { exact: true }).click()
    const editor = page.locator('.code-monaco-host .monaco-editor').first()
    await editor.waitFor({ state: 'visible', timeout: 25_000 })

    await page.locator('.code-monaco-host .view-line').nth(1).click()
    await page.keyboard.press('F9')
    await page.getByRole('button', { name: 'Run and Debug', exact: true }).click()

    // A condition is stored on the breakpoint and pushed to the real debugger.
    const row = page.locator('.code-debug-bp-row').first()
    await expect(row).toHaveAttribute('title', 'main.js:2', { timeout: 10_000 })
    await row.click()
    await page.locator('#code-debug-condition').fill('n === 2')
    await page.getByRole('button', { name: 'Apply breakpoint', exact: true }).click()
    await expect(row).toContainText('if')

    await page.locator('#code-debug-program').fill('main.js')
    await page.getByRole('button', { name: 'Launch debugger', exact: true }).click()

    // The condition is TRUE only for work(2): the first pause is at line 2, n=2.
    const firstSession = page.locator('.code-debug-session').first()
    const frame = firstSession.locator('.code-debug-frame').first()
    await expect(frame).toHaveAttribute('title', 'main.js:2', { timeout: 90_000 })
    await expect(firstSession.locator('.status-badge')).toContainText('Ready', { timeout: 30_000 })
    const n = firstSession.locator('.code-debug-var', { hasText: 'n' }).first()
    await expect(n.locator('.code-debug-var-value')).toContainText('2')
    await page.getByRole('button', { name: 'Continue', exact: true }).click()
    await expect(firstSession.locator('.status-badge')).toContainText('Stopped', { timeout: 60_000 })

    // Replace the condition with a logpoint; it must print for BOTH calls and never pause.
    await row.click()
    await page.locator('#code-debug-condition').fill('')
    await page.locator('#code-debug-logpoint').fill('value={n} doubled={n * 2}')
    await page.getByRole('button', { name: 'Apply breakpoint', exact: true }).click()
    await expect(row).toContainText('log')

    await page.getByRole('button', { name: 'Launch debugger', exact: true }).click()
    const newest = page.locator('.code-debug-session').last()
    const output = newest.locator('.code-debug-output')
    await expect(output).toContainText('value=1 doubled=2', { timeout: 90_000 })
    await expect(output).toContainText('value=2 doubled=4')
    await expect(newest.locator('.status-badge')).toContainText('Stopped', { timeout: 60_000 })
    // No pause means no stack frames for the logpoint run.
    await expect(newest.locator('.code-debug-frame')).toHaveCount(0)
  } finally {
    await closeApp(running, false)
    await rm(workspace, { recursive: true, force: true }).catch(() => undefined)
  }
})

test('attaches to an externally started Node process and detaches without stopping it', async () => {
  test.setTimeout(300_000)
  const workspace = await mkdtemp(join(tmpdir(), 'sxclaw-node-attach-'))
  await writeFile(
    join(workspace, 'main.js'),
    [
      'const fs = require("node:fs")',
      'setInterval(() => {}, 1000)',
      'let counter = 0',
      'setInterval(() => { counter += 1; tick(counter) }, 200)',
      'function tick(n) {',
      '  const seen = n',
      '  return seen',
      '}',
      'setInterval(() => fs.appendFileSync("alive.txt", "."), 150)',
      ''
    ].join('\n'),
    'utf8'
  )
  const port = await new Promise<number>((resolve) => {
    const server = createServer()
    server.listen(0, '127.0.0.1', () => {
      const address = server.address()
      const value = typeof address === 'object' && address !== null ? address.port : 0
      server.close(() => resolve(value))
    })
  })
  const target = spawn(process.execPath, [`--inspect=127.0.0.1:${port}`, join(workspace, 'main.js')], {
    cwd: workspace,
    stdio: 'ignore'
  })
  const alivePath = join(workspace, 'alive.txt')
  const deadline = Date.now() + 20_000
  while (!existsSync(alivePath) && Date.now() < deadline) await new Promise((resolve) => setTimeout(resolve, 100))

  const running = await launchApp({ env: { OPENASSIST_E2E_WORKSPACE: workspace } })
  const { page } = running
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
    await page.locator('.code-tree').getByText('main.js', { exact: true }).click()
    const editor = page.locator('.code-monaco-host .monaco-editor').first()
    await editor.waitFor({ state: 'visible', timeout: 25_000 })
    await page.locator('.code-monaco-host .view-line').nth(5).click()
    await page.keyboard.press('F9')

    await page.getByRole('button', { name: 'Run and Debug', exact: true }).click()
    await page.getByRole('button', { name: 'Attach', exact: true }).click()
    await page.locator('#code-debug-attach').fill(String(port))
    await page.getByRole('button', { name: 'Attach debugger', exact: true }).click()

    const session = page.locator('.code-debug-session[data-attached="true"]').first()
    await expect(session.locator('.status-badge')).toContainText('Ready', { timeout: 60_000 })
    await expect(session.locator('.code-debug-frame').first()).toHaveAttribute('title', 'main.js:6')

    // Detach must leave the process running.
    const before = (await readFile(alivePath, 'utf8')).length
    await page.getByRole('button', { name: 'Disconnect', exact: true }).click()
    await expect(session.locator('.status-badge')).toContainText('Disconnect', { timeout: 30_000 })
    await page.waitForTimeout(900)
    const after = (await readFile(alivePath, 'utf8')).length
    expect(after).toBeGreaterThan(before)
    expect(target.exitCode).toBeNull()
  } finally {
    await closeApp(running, false)
    target.kill()
    await rm(workspace, { recursive: true, force: true }).catch(() => undefined)
  }
})

test('Restart starts a new execution that hits the same breakpoint again', async () => {
  test.setTimeout(300_000)
  const workspace = await mkdtemp(join(tmpdir(), 'sxclaw-node-restart-'))
  await writeFile(
    join(workspace, 'main.js'),
    [
      'function add(a, b) {',
      '  const total = a + b',
      '  return total',
      '}',
      'console.log(add(2, 40))',
      'setTimeout(() => {}, 10000)',
      ''
    ].join('\n'),
    'utf8'
  )
  const running = await launchApp({ env: { OPENASSIST_E2E_WORKSPACE: workspace } })
  const { page } = running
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
    await page.locator('.code-tree').getByText('main.js', { exact: true }).click()
    const editor = page.locator('.code-monaco-host .monaco-editor').first()
    await editor.waitFor({ state: 'visible', timeout: 25_000 })
    await page.locator('.code-monaco-host .view-line').nth(2).click()
    await page.keyboard.press('F9')

    await page.getByRole('button', { name: 'Run and Debug', exact: true }).click()
    await page.locator('#code-debug-program').fill('main.js')
    await page.getByRole('button', { name: 'Launch debugger', exact: true }).click()
    const first = page.locator('.code-debug-session').first()
    await expect(first.locator('.code-debug-frame').first()).toHaveAttribute('title', 'main.js:3', { timeout: 90_000 })

    await page.getByRole('button', { name: 'Restart', exact: true }).click()
    // The old row is removed by main; ONE session remains and it stops again.
    await expect(page.locator('.code-debug-session')).toHaveCount(1, { timeout: 60_000 })
    const restarted = page.locator('.code-debug-session').first()
    await expect(restarted.locator('.code-debug-frame').first()).toHaveAttribute('title', 'main.js:3', { timeout: 90_000 })
    const total = restarted.locator('.code-debug-var', { hasText: 'total' }).first()
    await expect(total.locator('.code-debug-var-value')).toContainText('42')
    // Wait for the RESTARTED row to be the settled stopped session before using
    // its own controls; clicking a global control during the row swap can hit a
    // detached element and do nothing.
    await expect(restarted).toHaveAttribute('data-state', 'stopped', { timeout: 30_000 })
    const disconnect = restarted.getByRole('button', { name: 'Disconnect', exact: true })
    // The panel disables session controls while a Restart call is still in
    // flight. Waiting for enabled ensures the click is issued, not swallowed.
    await expect(disconnect).toBeEnabled({ timeout: 30_000 })
    await disconnect.click()
    await expect(restarted.locator('.status-badge')).toContainText('Disconnect', { timeout: 30_000 })
  } finally {
    await closeApp(running, false)
    await rm(workspace, { recursive: true, force: true }).catch(() => undefined)
  }
})
