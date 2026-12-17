import { cp, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { execFileSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, test } from 'playwright/test'
import { closeApp, enterApp, enterCode, launchApp, openFolder } from './harness'

const provisioned = process.env.SXCLAW_E2E_LSP_FIXTURE ?? join(tmpdir(), 'sxclaw-lsp-real')
const serverShim = join(
  provisioned,
  'node_modules',
  '.bin',
  process.platform === 'win32' ? 'typescript-language-server.cmd' : 'typescript-language-server'
)

async function openTrustedWorkspace(
  page: Awaited<ReturnType<typeof launchApp>>['page'],
  workspace: string
): Promise<void> {
  await enterApp(page)
  await page.evaluate(async () => {
    await (
      window as unknown as { desktopApi: { workspace: { choose: () => Promise<unknown> } } }
    ).desktopApi.workspace.choose()
  })
  const trust = page.locator('.trust-bar-state')
  await expect(trust).toBeEnabled({ timeout: 15_000 })
  if ((await trust.getAttribute('data-trust')) !== 'trusted') await trust.click()
  await expect(trust).toHaveAttribute('data-trust', 'trusted', { timeout: 10_000 })

  await enterCode(page)
  await openFolder(page, workspace)
}

test('phase one | browse and filter 1000 real callers and return to the callee', async () => {
  test.skip(!existsSync(serverShim), 'Provide SXCLAW_E2E_LSP_FIXTURE with typescript-language-server and TypeScript.')
  const workspace = await mkdtemp(join(tmpdir(), 'sxclaw-callers-'))
  await mkdir(join(workspace, 'orders'))
  await writeFile(join(workspace, 'package.json'), JSON.stringify({ name: 'orders', private: true }))
  await writeFile(
    join(workspace, 'tsconfig.json'),
    JSON.stringify({ compilerOptions: { strict: true, module: 'commonjs', target: 'es2020' } })
  )
  await writeFile(join(workspace, 'model.ts'), 'export function greet(value:number) { return value * 3 }\n')
  for (let i = 0; i < 1000; i++) {
    await writeFile(
      join(workspace, 'orders', 'order' + i + '.ts'),
      "import { greet } from '../model'\nexport function dispatch" + i + '(){ return greet(' + i + ') }\n'
    )
  }
  await cp(join(provisioned, 'node_modules'), join(workspace, 'node_modules'), { recursive: true })
  const running = await launchApp({ env: { OPENASSIST_E2E_WORKSPACE: workspace } })
  const { page } = running
  /** The product's own session state, read over real IPC: the readiness signal. */
  const sessionState = async (): Promise<string | null> =>
    await page.evaluate(async () => {
      const api = (
        window as unknown as {
          desktopApi: {
            ide: { listSessions: () => Promise<{ ok: boolean; data?: { sessions: { state: string }[] } }> }
          }
        }
      ).desktopApi
      const result = await api.ide.listSessions()
      return result.ok ? (result.data?.sessions[0]?.state ?? null) : null
    })

  try {
    await openTrustedWorkspace(page, workspace)
    await page.locator('.code-tree').getByText('model.ts', { exact: true }).click()
    const editor = page.locator('.code-monaco-host .monaco-editor').first()
    await editor.waitFor({ state: 'visible', timeout: 25000 })
    await expect.poll(sessionState, { timeout: 90000 }).toBe('ready')
    const panel = page.locator('.code-calls')
    const inspect = async (position: string, action: string) => {
      await editor.click()
      await page.keyboard.press('Control+G')
      await page.keyboard.type(position)
      await page.keyboard.press('Enter')
      await page.keyboard.press('F1')
      await page.keyboard.type(action)
      await expect(page.locator('.quick-input-widget:visible').first()).toContainText(action)
      await page.keyboard.press('Enter')
      await expect(panel).toBeVisible()
    }
    await inspect('1:18', 'Show callers')
    await expect(panel.locator('header [role="status"]')).toHaveText('1000', { timeout: 60000 })
    const buttons = panel.locator('.code-call-list button')
    await expect(buttons).toHaveCount(40)
    await panel.screenshot({ path: test.info().outputPath('calls.png') })
    await panel.getByRole('searchbox').fill('dispatch999')
    await expect(buttons).toHaveCount(1)
    await buttons.first().click()
    const active = page.locator('.code-crumb[data-file="true"]')
    await expect(active).toHaveAttribute('title', 'orders/order999.ts')
    await inspect('2:18', 'Show outgoing calls')
    await expect(buttons).toHaveCount(1)
    await expect(buttons.first()).toContainText('greet')
    await buttons.first().click()
    await expect(active).toHaveAttribute('title', 'model.ts')
  } catch (error) {
    await page.screenshot({ path: test.info().outputPath('error.png') }).catch(() => undefined)
    throw error
  } finally {
    await closeApp(running, false)
    await rm(workspace, { recursive: true, force: true, maxRetries: 8 })
  }
})

test('phase one | review the multi-language build and stop a real Hot Reload session', async () => {
  test.skip(process.platform !== 'win32' || !process.env.SXCLAW_QUOTE_LAB, 'Requires Windows native build tools')
  const base = await mkdtemp(join(tmpdir(), 'sxclaw-lab-'))
  const workspace = join(base, 'Lab')
  execFileSync('python', ['examples/phase1/quote_lab.py', workspace], { windowsHide: true })
  const running = await launchApp({ env: { OPENASSIST_E2E_WORKSPACE: workspace } })
  const { page } = running
  try {
    await openTrustedWorkspace(page, workspace)
    await page.locator('.code-bottom-tabs').getByText('Tasks', { exact: true }).click()
    const filter = page.locator('.code-task-filter input')
    const start = (id: string) =>
      page
        .locator('.code-task-row[data-task-id^="' + id + '"] .code-task-run')
        .first()
        .click()
    const run = (id: string) => page.locator('.code-task-run-row[data-task-id^="' + id + '"]').first()
    const dialog = page.getByRole('dialog', { name: 'Approve package resolution' })
    const approve = () => dialog.getByRole('button', { name: 'Approve and run' }).click()
    await filter.fill('Build workspace')
    await start('compiler:plan:')
    const commands = dialog.locator('.code-task-shell-command')
    await expect(commands).toHaveCount(6)
    await expect(commands.nth(0)).toContainText('cargo')
    await expect(commands.nth(3)).toContainText('dotnet restore')
    await expect(commands.nth(4)).toContainText('dotnet build')
    await expect(commands.nth(5)).toContainText('py_compile')
    await dialog.screenshot({ path: test.info().outputPath('build.png') })
    await dialog.getByRole('button', { name: 'Cancel' }).click()
    await expect(run('cargo:build')).toHaveCount(0)
    await start('compiler:plan:')
    await approve()
    await expect(run('compiler:plan:')).toHaveAttribute('data-state', 'passed', { timeout: 120000 })
    expect(
      execFileSync('python', [join(workspace, 'audit/main.py')], { windowsHide: true, encoding: 'utf8' })
    ).toContain('Verified 200 orders')
    await filter.fill('hot reload')
    await start('dotnet:watch:')
    await approve()
    await expect(run('dotnet:watch:')).toHaveAttribute('data-state', 'running')
    await filter.fill('Build workspace')
    await expect(page.locator('.code-task-row[data-task-id^="dotnet:watch:"]')).toBeVisible()
    const quote = () => readFile(join(workspace, 'orders/quote.txt'), 'utf8').catch(() => '')
    await expect.poll(quote, { timeout: 60000 }).toMatch(/^\d+ 2011613$/u)
    const pid = (await quote()).split(' ')[0]
    await writeFile(
      join(workspace, 'orders/Pricing.cs'),
      'static class Pricing { public static int Adjustment() => 50; }\n'
    )
    await expect.poll(quote, { timeout: 60000 }).toBe(pid + ' 2011663')
    await page.locator('.code-task-row[data-task-id^="dotnet:watch:"]').getByRole('button', { name: /stop/i }).click()
    await expect(run('dotnet:watch:')).toHaveAttribute('data-state', 'stopped')
  } catch (error) {
    await page.screenshot({ path: test.info().outputPath('error.png') }).catch(() => undefined)
    throw error
  } finally {
    await closeApp(running, false)
    await rm(base, { recursive: true, force: true, maxRetries: 8 })
  }
})

test('phase one | Go stock ledger across 128 packages builds, tests and runs', async () => {
  test.skip(!process.env.SXCLAW_TEST_GO, 'Set SXCLAW_TEST_GO with Go and Python on PATH')
  test.setTimeout(400_000)
  const root = await mkdtemp(join(tmpdir(), 'go stock ledger '))
  const modulePath = 'example.org/ledger'
  const n = 128
  await writeFile(join(root, 'go.mod'), 'module ' + modulePath + '\n\ngo 1.22\n')
  const imports: string[] = [],
    jobs: string[] = []
  for (let i = 0; i < n; i++) {
    const name = 'region' + i
    await mkdir(join(root, name))
    await writeFile(
      join(root, name, 'inventory.go'),
      'package ' +
        name +
        '\nfunc Stock() int64 {var total int64; for i:=0; i<8192; i++ {total += int64((i%101 + 1)*' +
        (i + 1) +
        ')}; return total}\n'
    )
    imports.push('"' + modulePath + '/' + name + '"')
    jobs.push('go func(){ results <- ' + name + '.Stock() }()')
  }
  const expected = (Array.from({ length: 8192 }, (_, i) => (i % 101) + 1).reduce((a, b) => a + b, 0) * n * (n + 1)) / 2
  await writeFile(
    join(root, 'main.go'),
    'package main\nimport ("fmt"; "os";' +
      imports.join(';') +
      ')\n' +
      'func count() int64 {results:=make(chan int64,128)\n' +
      jobs.join('\n') +
      '\nvar total int64; for i:=0;i<128;i++ {total+= <-results};return total}\n' +
      'func main(){s:=fmt.Sprint(count());fmt.Println(s);if err:=os.WriteFile("ledger.txt",[]byte(s),0600);err!=nil{panic(err)}}\n'
  )
  await writeFile(
    join(root, 'main_test.go'),
    'package main\nimport "testing"\nfunc TestParallel(t *testing.T){if count()!=' +
      expected +
      '{t.Fatal("ledger mismatch")}}\n'
  )
  await mkdir(join(root, 'audit'))
  await writeFile(join(root, 'audit', 'pyproject.toml'), '[project]\nname="audit"\nversion="1.0.0"\n')
  await writeFile(
    join(root, 'audit', 'main.py'),
    'from pathlib import Path\nassert int((Path(__file__).resolve().parents[1]/"ledger.txt").read_text())==' +
      expected +
      '\n'
  )
  await writeFile(
    join(root, 'sxclaw.build.json'),
    JSON.stringify({
      version: 1,
      steps: [
        { tool: 'go', folder: '.' },
        { tool: 'python', folder: 'audit' }
      ]
    })
  )
  const app = await launchApp({ env: { OPENASSIST_E2E_WORKSPACE: root } })
  const { page } = app
  try {
    await openTrustedWorkspace(page, root)
    const detected = await page.evaluate(() => window.desktopApi.codetasks.detect())
    if (!detected.ok) throw Error(detected.error.message)
    const plan = detected.data.tasks.find((t) => t.id.startsWith('compiler:plan:'))
    expect(plan, JSON.stringify(detected.data.tasks.map((t) => t.id))).toBeDefined()
    const task = async (id: string, expectedState = 'passed') => {
      const result = await page.evaluate(
        (id) =>
          id === 'main.go'
            ? window.desktopApi.codetasks.runFile({ path: id })
            : window.desktopApi.codetasks.run({ taskId: id, allowNetwork: true }),
        id
      )
      if (!result.ok) throw Error(result.error.message)
      await expect
        .poll(
          async () =>
            page.evaluate(async (rid) => {
              const state = await window.desktopApi.codetasks.getState()
              if (!state.ok) throw Error(state.error.message)
              return state.data.runs.find((r) => r.id === rid)?.state
            }, result.data.id),
          { timeout: 120000, intervals: [250, 500, 1000] }
        )
        .toBe(expectedState)
      console.log(id, expectedState)
    }
    await task(plan!.id)
    await task('go:test')
    await task('go:vet')
    if (process.env.SXCLAW_TEST_RACE === '1') {
      const race = join(root, 'race_test.go')
      await writeFile(
        race,
        `package main
import ("testing"; "sync")
func TestConcurrent(t *testing.T) {
  var n int
  var group sync.WaitGroup
  group.Add(2)
  for i:=0; i<2; i++ { go func(){ defer group.Done(); n++ }() }
  group.Wait()
}`
      )
      await page.locator('.code-bottom-tabs').getByText('Tasks', { exact: true }).click()
      await task('go:race', 'failed')
      const taskOutput = page.locator('.code-tasks-output')
      await expect(taskOutput).toContainText('WARNING: DATA RACE')
      await expect(taskOutput).toContainText('Concurrent access detected')
      await expect(taskOutput.getByText('Concurrent access detected', { exact: true })).toBeInViewport()
      await taskOutput.screenshot({ path: test.info().outputPath('race.png') })
      await taskOutput.getByText('First race report', { exact: true }).click()
      await expect(taskOutput.locator('details').filter({ hasText: 'First race report' })).toContainText('race_test.go')
      await writeFile(
        race,
        (await readFile(race, 'utf8'))
          .replace('var n int', 'var n int; var mu sync.Mutex')
          .replace('n++', 'mu.Lock(); n++; mu.Unlock()')
      )
      await task('go:race')
      await expect(taskOutput).not.toContainText('Concurrent access detected')
    }
    await task('main.go')
    expect(await readFile(join(root, 'ledger.txt'), 'utf8')).toBe(String(expected))
    execFileSync('python', [join(root, 'audit/main.py')], { windowsHide: true })
    console.log('Verified', n * 8192, 'entries. Ledger total', expected)
    const file = join(root, 'region89', 'inventory.go')
    const valid = await readFile(file, 'utf8')
    await writeFile(file, 'package region89\nfunc Stock() int64 {return brokenStock}\n')
    await task('go:build', 'failed')
    await writeFile(file, valid)
    await task('go:build')
  } finally {
    await closeApp(app)
    await rm(root, { recursive: true, force: true, maxRetries: 15 })
  }
})
