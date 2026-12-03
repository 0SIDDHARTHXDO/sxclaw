/**
 * AH diagnostic — intermittent LNK1168 (cannot open <output> for writing) on the
 * first Ninja/MSVC link of a fresh fixture build. Gated behind
 * OPENASSIST_LNK_DIAGNOSTIC=1 so normal suites never run it. Records process
 * snapshots while the product performs the real build and, on failure, probes
 * the output lock and retries once. Evidence only; no product behavior change.
 */
import { execFile } from 'node:child_process'
import { mkdirSync, writeFileSync } from 'node:fs'
import { mkdtemp, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { promisify } from 'node:util'
import { expect, test } from 'playwright/test'
import { closeApp, enterApp, enterCode, launchApp, openFolder } from '../../../tests/e2e/harness'

const execFileAsync = promisify(execFile)
const vs = 'C:/Program Files (x86)/Microsoft Visual Studio/2022/BuildTools'
const evidence = join(process.cwd(), 'docs/implementation/session-ah-titan-evidence/lnk1168-diagnostic')

const snapshotProcesses = async (directory: string): Promise<unknown> => {
  const filter = directory.replace(/'/g, "''")
  try {
    const { stdout } = await execFileAsync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command',
      `Get-CimInstance Win32_Process | Where-Object { $null -ne $_.CommandLine -and $_.Name -ne 'powershell.exe' -and $_.CommandLine -like '*${filter}*' } | Select-Object ProcessId,Name | ConvertTo-Json -Compress`],
      { timeout: 20_000, windowsHide: true })
    const parsed = JSON.parse(stdout || '[]') as unknown
    return Array.isArray(parsed) ? parsed : [parsed]
  } catch (error) {
    return [{ snapshotError: String(error).slice(0, 200) }]
  }
}

const probeExclusive = async (file: string): Promise<string> => {
  const safe = file.replace(/'/g, "''")
  try {
    const { stdout } = await execFileAsync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command',
      `try { $s=[System.IO.File]::Open('${safe}','Open','ReadWrite','None'); $s.Close(); 'open-exclusive-ok' } catch { 'locked: ' + $_.Exception.GetType().Name }`],
      { timeout: 20_000, windowsHide: true })
    return stdout.trim()
  } catch (error) {
    return `probe-error: ${String(error).slice(0, 120)}`
  }
}

test('LNK1168 diagnostic: instrumented product builds with lock forensics', async () => {
  test.skip(process.env.OPENASSIST_LNK_DIAGNOSTIC !== '1', 'Run explicitly with OPENASSIST_LNK_DIAGNOSTIC=1; never part of normal gates.')
  test.setTimeout(900_000)
  mkdirSync(evidence, { recursive: true })
  const attempts: Record<string, unknown>[] = []
  for (let attempt = 1; attempt <= 3; attempt += 1) {
    const root = await mkdtemp(join(tmpdir(), 'sxclaw-lnk-diag-'))
    await writeFile(join(root, 'CMakeLists.txt'), 'cmake_minimum_required(VERSION 3.20)\nproject(SNative LANGUAGES CXX)\nadd_executable(answer main.cpp)\nadd_executable(second other.cpp)\nenable_testing()\nadd_test(NAME answer_test COMMAND answer)\n')
    await writeFile(join(root, 'main.cpp'), '#include <iostream>\nint get_answer(int n){int answer=n+2;return answer;}\nint main(){std::cout << "s-native=42" << std::endl;return get_answer(40)==42?0:1;}\n')
    await writeFile(join(root, 'other.cpp'), 'int main(){return 0;}\n')
    const running = await launchApp({ env: { OPENASSIST_E2E_WORKSPACE: root, OPENASSIST_E2E_TOOLCHAIN_PATH: vs } })
    const { page } = running
    const record: Record<string, unknown> = { attempt, configure: 'not-run', build: 'not-run', buildSeconds: 0, retry: 'not-run', lockWindows: [], failure: null }
    try {
      await enterApp(page)
      await enterCode(page)
      await openFolder(page, root)
      const trust = page.locator('.trust-bar-state')
      await expect(trust).toBeEnabled()
      if (await trust.getAttribute('data-trust') !== 'trusted') await trust.click()
      expect((await page.evaluate(() => window.desktopApi.env.selectToolchain({ role: 'msvc', scope: 'workspace' }))).ok).toBe(true)
      await page.getByRole('button', { name: 'Languages', exact: true }).click()
      await page.locator('.development-projects-disclosure > summary').click()
      const project = page.locator('.development-project[data-kind="cmake"]').first()
      await project.getByLabel('Generator for SNative').selectOption('Ninja')
      await project.getByLabel('Compiler kit for SNative').selectOption('msvc')
      await project.getByLabel('Target for SNative').selectOption('answer')

      const oldIds = () => page.locator('.code-task-run-row').evaluateAll(nodes => nodes.map(n => n.getAttribute('data-run-id')))
      {
        const before = await oldIds()
        await project.getByRole('button', { name: 'Configure', exact: true }).click()
        const row = page.locator('.code-task-run-row').filter({ hasText: 'Configure SNative' }).first()
        await expect.poll(async () => before.includes(await row.getAttribute('data-run-id'))).toBe(false)
        await expect(row).toHaveAttribute('data-state', 'passed', { timeout: 90_000 })
        record.configure = 'passed'
      }

      const runBuild = async (): Promise<'passed' | 'failed'> => {
        const before = await oldIds()
        await project.getByRole('button', { name: 'Build', exact: true }).click()
        const row = page.locator('.code-task-run-row').filter({ hasText: 'build SNative' }).first()
        await expect.poll(async () => before.includes(await row.getAttribute('data-run-id'))).toBe(false)
        const startedAt = Date.now()
        try {
          await expect(row).toHaveAttribute('data-state', 'passed', { timeout: 90_000 })
          return 'passed'
        } catch {
          return 'failed'
        } finally {
          record.buildSeconds = Math.round((Date.now() - startedAt) / 100) / 10
        }
      }

      const snapshots: Array<{ at: number; procs: unknown }> = []
      const polling = { active: true }
      const pollLoop = (async () => {
        while (polling.active) {
          snapshots.push({ at: Date.now(), procs: await snapshotProcesses(root) })
          await new Promise(resolve => setTimeout(resolve, 350))
        }
      })()
      let outcome: 'passed' | 'failed'
      try {
        outcome = await runBuild()
      } finally {
        polling.active = false
        await pollLoop.catch(() => undefined)
        record.lockWindows = snapshots.filter(entry => Array.isArray(entry.procs) && entry.procs.length > 0).slice(-40)
      }
      record.build = outcome
      if (outcome === 'failed') {
        const output = await page.locator('.code-tasks-output').innerText().catch(() => '')
        const exe = join(root, 'build/sxclaw-ninja-debug/answer.exe')
        record.failure = {
          outputTail: output.slice(-1500),
          exeExists: existsSync(exe),
          exeBytes: existsSync(exe) ? (await stat(exe)).size : null,
          lockProbe: existsSync(exe) ? await probeExclusive(exe) : 'output-missing'
        }
        await new Promise(resolve => setTimeout(resolve, 1_500))
        record.retry = await runBuild()
      }
    } finally {
      attempts.push(record)
      writeFileSync(join(evidence, 'attempts.json'), JSON.stringify(attempts, null, 2))
      await closeApp(running)
      await rm(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 })
    }
    if (record.build === 'failed') break
  }
  const recovered = attempts.every(entry => entry.build === 'passed' || entry.retry === 'passed')
  console.log(`LNK1168-DIAGNOSTIC ${JSON.stringify({ attempts: attempts.length, recovered })}`)
  expect(recovered, 'Every failed build must be recoverable by one retry for the transient-lock theory to hold').toBe(true)
})
