import { execFile, spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { promisify } from 'node:util'
import { test, expect } from 'playwright/test'
import { launchApp, enterApp, enterCode, openFolder, closeApp } from './harness'

// Sample outside the editor process, once both debuggees have exited. Keep
// only aggregate working sets. Shared pages can appear in multiple processes.
async function workingSet(pid: number) {
  const { stdout } = await promisify(execFile)('powershell.exe', [
    '-NoProfile', '-NonInteractive', '-Command',
    'Get-CimInstance Win32_Process | Select-Object ProcessId,ParentProcessId,WorkingSetSize | ConvertTo-Json -Compress'
  ], { windowsHide: true, timeout: 18000, maxBuffer: 4_000_000 })
  const rows: {ProcessId:number, ParentProcessId:number, WorkingSetSize:number}[] = JSON.parse(stdout)
  expect(rows.some(row => row.ProcessId === pid)).toBe(true)
  const tree = new Set([pid])
  for (let before = 0; before !== tree.size; ) {
    before = tree.size
    for (const row of rows) if (tree.has(row.ParentProcessId)) tree.add(row.ProcessId)
  }
  const bytes = rows.reduce((sum, row) => sum + (tree.has(row.ProcessId) ? Number(row.WorkingSetSize) : 0), 0)
  return { processes: tree.size, workingSetMiB: Math.round(bytes / 1048576) }
}

async function official(root: string, folder: string) {
  const report = join(root, 'report.json')
  const profile = join(root, 'profile')
  await mkdir(join(profile, 'User'), { recursive: true })
  await writeFile(join(profile, 'User/settings.json'), JSON.stringify({
    'update.mode': 'none', 'telemetry.telemetryLevel': 'off', 'workbench.startupEditor': 'none',
    'debug.openDebug': 'neverOpen', 'extensions.autoCheckUpdates': false
  }))
  const env: NodeJS.ProcessEnv = { ...process.env, ASTRA_DEBUG: '1', ASTRA_NODE: process.execPath,
    ASTRA_MEASURE_ROOT: folder, ASTRA_MEASURE_JSON: report, ASTRA_START_MS: String(Date.now()) }
  delete env.ELECTRON_RUN_AS_NODE
  const child = spawn(process.env.ASTRA_CODE_PATH!, [
    '--new-window', '--disable-workspace-trust', '--skip-welcome', '--skip-release-notes',
    '--user-data-dir=' + profile, '--extensions-dir=' + join(root, 'extensions'),
    '--extensionDevelopmentPath=' + resolve('scripts/astra-bench/vscode'), folder
  ], { env, windowsHide: true, stdio: 'ignore' })
  let memory
  try {
    for (let i = 0; i < 750; i++) {
      if (!memory && existsSync(join(folder, 'sample-ready'))) {
        memory = await workingSet(child.pid!)
        await writeFile(join(folder, 'sample-done'), 'done')
      }
      const result = await readFile(report, 'utf8').then(JSON.parse).catch(() => null)
      if (result?.error) throw Error(result.error)
      if (result?.rows && memory) return { ...result, ...memory }
      if (child.exitCode !== null) break
      await sleep(200)
    }
    throw Error('VS Code did not complete both stops')
  } finally {
    for (let i = 0; i < 100 && child.exitCode === null; i++) await sleep(100)
    if (child.exitCode === null) child.kill()
  }
}

async function sxclaw(folder: string) {
  const start = Date.now()
  const running = await launchApp({ env: { OPENASSIST_E2E_WORKSPACE: folder } })
  const { page } = running
  try {
    await enterApp(page)
    await page.evaluate(() => window.desktopApi.workspace.choose())
    const trust = page.locator('.trust-bar-state')
    await expect(trust).toBeEnabled()
    if (await trust.getAttribute('data-trust') !== 'trusted') await trust.click()
    await expect(trust).toHaveAttribute('data-trust','trusted')
    await enterCode(page)
    await openFolder(page, folder)
    await page.locator('.code-tree').getByText('main.js', { exact: true }).click()
    await page.locator('.code-monaco-host .view-line').nth(2).waitFor({ state: 'visible', timeout: 45000 })
    const startupMs = Date.now() - start
    await page.locator('.code-monaco-host .view-line').nth(2).click()
    await page.keyboard.press('F9')
    await page.getByRole('button', { name:'Run and Debug', exact:true }).click()
    await expect(page.locator('.code-debug-bp-row')).toHaveAttribute('title', 'main.js:3')
    const rows = []
    for (const mode of ['cold','warm']) {
      await page.locator('#code-debug-program').fill('main.js')
      const begin = performance.now()
      await page.getByRole('button',{ name:'Launch debugger', exact:true }).click()
      // A disconnected session stays in history during the second launch.
      const current = page.locator('.code-debug-session:not([data-state="disconnected"])')
      await expect(current.locator('.code-debug-frame').first()).toHaveAttribute('title','main.js:3',{ timeout:60000 })
      const total = current.locator('.code-debug-var', { hasText:'total' }).first()
      await expect(total.locator('.code-debug-var-value')).toHaveText('42',{ timeout:30000 })
      rows.push({ mode, debugMs: Math.round(performance.now() - begin), total: 42 })
      await current.getByRole('button', { name:'Continue', exact:true }).click()
      await expect(current.locator('.status-badge')).toContainText('Stopped', { timeout: 30000 })
      await current.getByRole('button', { name:'Disconnect', exact:true }).click()
      await expect(page.locator('.code-debug-session[data-state="disconnected"]')).toHaveCount(rows.length)
    }
    return { startupMs, rows, ...await workingSet(running.app.process().pid!) }
  } finally { await closeApp(running) }
}

test('measure fresh editor startup, cold and warm debug stops, and process tree memory', async () => {
  test.skip(!process.env.ASTRA_DEBUG_ROUNDS || !process.env.ASTRA_CODE_PATH || process.platform !== 'win32')
  test.setTimeout(900_000)
  const destination = resolve(process.env.ASTRA_MEASUREMENTS || '.local/astra-phase1')
  const count = Number(process.env.ASTRA_DEBUG_ROUNDS)
  expect(Number.isInteger(count) && count > 0 && count <= 10).toBe(true)
  await mkdir(destination, { recursive:true })
  const results = []
  for (let round=1; round<=count; round++) {
    const order = ['SXCLAW','VS Code']
    if (round % 2 === 0) order.reverse()
    for (const product of order) {
      const root = await mkdtemp(join(tmpdir(), 'sx-debug-pair-'))
      const folder = join(root, 'workspace')
      try {
        await mkdir(folder)
        await writeFile(join(folder,'main.js'), [
          'function add(a,b) {', '  const total = a + b', '  return total', '}',
          "require('node:fs').appendFileSync(require('node:path').join(__dirname,'result'),String(add(2,40)))", ''
        ].join('\n'))
        const data = product === 'SXCLAW' ? await sxclaw(folder) : await official(root,folder)
        expect(await readFile(join(folder,'result'),'utf8')).toBe('4242')
        results.push({ product, round, ...data })
        console.log(JSON.stringify(results.at(-1)))
        await writeFile(join(destination,'debug-'+count+'.json'),JSON.stringify(results,null,2))
      } finally {
        await rm(root,{ recursive:true, force:true, maxRetries:12, retryDelay:200 })
      }
    }
  }
})
