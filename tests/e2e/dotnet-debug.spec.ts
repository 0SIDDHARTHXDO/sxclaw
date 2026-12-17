/**
 * .NET managed debugging UI (DOT-006).
 *
 * Test 1 exercises the refusal path that this machine genuinely has: a .NET
 * runtime/launcher but NO SDK and NO NetCoreDbg. It asserts the panel names both
 * missing pieces, shows the official install hint, discovers the .csproj and
 * keeps Build & Debug disabled. No session is invented.
 *
 * Test 2 is the real C# UI acceptance journey and only runs on a machine with a
 * .NET SDK AND NetCoreDbg on PATH. Otherwise it SKIPS with the exact blockers;
 * a skip is not evidence of managed debugging.
 */
import { spawnSync } from 'node:child_process'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, test } from 'playwright/test'
import { closeApp, enterApp, enterCode, launchApp, openFolder } from './harness'

const commandOk = (command: string, args: readonly string[]): { ok: boolean; stdout: string } => {
  const result = spawnSync(command, [...args], { encoding: 'utf8', timeout: 20_000 })
  return { ok: result.status === 0 && result.error === undefined, stdout: result.stdout ?? '' }
}

const sdkVersions = (() => {
  const result = commandOk('dotnet', ['--list-sdks'])
  return result.ok
    ? result.stdout.split(/\r?\n/u).flatMap((line) => {
        const match = /^\s*(\d+\.\d+\.\d+[^\s\[]*)\s*\[/u.exec(line)
        return match?.[1] === undefined ? [] : [match[1]]
      })
    : []
})()

const adapterReady = (() => {
  const probe = process.platform === 'win32'
    ? commandOk('where', ['netcoredbg'])
    : commandOk('which', ['netcoredbg'])
  return probe.ok && probe.stdout.trim().length > 0
})()

const blockers: string[] = []
if (sdkVersions.length === 0) blockers.push('no .NET SDK (dotnet --list-sdks is empty)')
if (!adapterReady) blockers.push('netcoredbg is not on PATH')
const skipReason = blockers.length === 0 ? null : blockers.join('; ')
const sdkBand = sdkVersions[0]?.split('.').slice(0, 2).join('.')

const writeProject = async (workspace: string): Promise<void> => {
  await mkdir(join(workspace, 'app'), { recursive: true })
  await writeFile(join(workspace, 'app', 'app.csproj'), [
    '<Project Sdk="Microsoft.NET.Sdk">',
    '  <PropertyGroup>',
    '    <OutputType>Exe</OutputType>',
    `    <TargetFramework>net${sdkBand ?? '9.0'}</TargetFramework>`,
    '    <ImplicitUsings>enable</ImplicitUsings>',
    '    <DebugType>portable</DebugType>',
    '  </PropertyGroup>',
    '</Project>',
    ''
  ].join('\n'), 'utf8')
  const sources = Array.from({length: 100}, (_, index) => index)
  await mkdir(join(workspace, 'app', 'Ledger'))
  for (const index of sources) {
    await writeFile(join(workspace, 'app', 'Ledger', 'Account' + index + '.cs'),
      `internal static class Account${index} { public static int Balance() => ${index}; }\n`)
  }
  await writeFile(join(workspace, 'app', 'Program.cs'), [
    'static int Add(int a, int b)',
    '{',
    '    int total = a + b;',
    '    return total;',
    '}',
    '',
    'int result = Add(2, 40);',
    'Console.WriteLine($"result={result}");',
    `if ((${sources.map(n => 'Account' + n + '.Balance()').join('+')}) != 4950) throw new Exception("Ledger mismatch");`,
    ''
  ].join('\n'), 'utf8')
}

const openDebug = async (page: import('playwright/test').Page): Promise<void> => {
  await page.getByRole('button', { name: 'Run and Debug', exact: true }).click()
  await expect(page.locator('.code-debug-panel')).toBeVisible({ timeout: 15_000 })
}

test('the .NET panel names the missing SDK and adapter instead of faking a session', async () => {
  test.skip(sdkVersions.length > 0 && adapterReady, 'both .NET prerequisites are installed; the refusal path cannot be exercised')
  test.setTimeout(180_000)
  const workspace = await mkdtemp(join(tmpdir(), 'sxclaw-dotnet-refusal-'))
  await writeProject(workspace)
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
    await openDebug(page)
    await page.getByRole('button', { name: '.NET', exact: true }).click()

    const status = page.locator('.code-debug-dotnet-status')
    // Wait for the REAL probe to finish before asserting its verdict.
    await expect(status).toContainText('NetCoreDbg not installed', { timeout: 30_000 })
    await expect(status).toHaveAttribute('data-adapter', 'false')
    await expect(status).toHaveAttribute('data-sdk', 'false')
    const text = await status.innerText()
    // The launcher exists here; the panel must NOT claim it is an SDK or a debugger.
    expect(text).toContain('No .NET SDK')
    await expect(page.locator('.code-debug-panel')).toContainText('github.com/Samsung/netcoredbg')

    // The real .csproj is discovered and offered; nothing is hardcoded.
    const projectSelect = page.locator('#code-debug-dotnet-project')
    await expect(projectSelect.locator('option', { hasText: 'app/app.csproj' })).toHaveCount(1, { timeout: 15_000 })
    // With missing prerequisites the action is disabled: no fake launch is possible.
    await expect(page.getByRole('button', { name: 'Build & Debug', exact: true })).toBeDisabled()
    await expect(page.locator('.code-debug-session')).toHaveCount(0)
  } finally {
    await closeApp(running, false)
    await rm(workspace, { recursive: true, force: true }).catch(() => undefined)
  }
})

test('real .NET debugging through the UI: build, breakpoint stop, variables, continue, stop', async () => {
  test.skip(skipReason !== null, skipReason ?? '')
  test.setTimeout(420_000)
  const workspace = await mkdtemp(join(tmpdir(), 'sxclaw-dotnet-real-ui-'))
  await writeProject(workspace)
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
    await page.getByRole('button', { name: 'Languages', exact: true }).click()
    await page.locator('.development-projects-disclosure > summary').click()
    const project = page.locator('.development-project[data-kind="dotnet"]').first()
    if (await project.getAttribute('open') === null) await project.locator(':scope > summary').click()
    // Pin only the native confirmation boundary; restore/task/build stay production code.
    await running.app.evaluate(({ dialog }) => {
      const original = dialog.showMessageBox.bind(dialog)
      dialog.showMessageBox = (async (...args: unknown[]) => {
        const options = args.at(-1) as { title?: string }
        if (options.title === 'Restore NuGet packages?') return { response: 1, checkboxChecked: false }
        return await (original as (...values: unknown[]) => Promise<unknown>)(...args)
      }) as typeof dialog.showMessageBox
    })
    page.once('dialog', dialog => { void dialog.accept() })
    await project.getByRole('button', { name: 'Restore packages…', exact: true }).click()
    await expect(page.locator('.code-task-run-row').filter({ hasText: /restore/i }).first()).toHaveAttribute('data-state', 'passed', { timeout: 120_000 })
    await page.getByRole('button', { name: 'Explorer', exact: true }).click()
    await page.locator('.code-tree').getByText('app', { exact: true }).click()
    await page.locator('.code-tree').getByText('Program.cs', { exact: true }).click()
    const editor = page.locator('.code-monaco-host .monaco-editor').first()
    await editor.waitFor({ state: 'visible', timeout: 25_000 })

    await page.getByRole('button', {name: 'Run project', exact: true}).click()
    await expect(page.locator('.code-task-run-row').filter({hasText: /run app/i}).first()).toHaveAttribute('data-state', 'passed', {timeout: 150_000})

    // Breakpoint on line 3 (`    int total = a + b;`) through the real gutter key.
    await page.locator('.code-monaco-host .view-line').nth(2).click()
    await page.keyboard.press('F9')

    await openDebug(page)
    await page.getByRole('button', { name: '.NET', exact: true }).click()
    const status = page.locator('.code-debug-dotnet-status')
    await expect(status).toContainText('NetCoreDbg found', { timeout: 30_000 })
    await expect(status).toHaveAttribute('data-adapter', 'true')
    await expect(status).toHaveAttribute('data-sdk', 'true', { timeout: 30_000 })
    // The project picker is the shared custom control, so its value lives on the trigger.
    await expect(page.locator('#code-debug-dotnet-project')).toHaveAttribute('data-value', 'app/app.csproj', { timeout: 15_000 })

    await page.getByRole('button', { name: 'Debug project', exact: true }).click()

    const session = page.locator('.code-debug-session').first()
    await expect(session.locator('.code-debug-frame').first()).toHaveAttribute('title', 'app/Program.cs:3', { timeout: 180_000 })
    await expect(session).toHaveAttribute('data-state', 'stopped')
    await expect(session.locator('.code-debug-var', { hasText: /^a/ }).first()).toContainText('2')
    const inspector = session.getByRole('region', { name: 'Thread inspector' })
    await inspector.getByRole('button', { name: 'Pin locals' }).click()
    await inspector.getByRole('button', { name: 'Inspect threads' }).click()
    await expect(inspector.locator('.sx-thread-summary')).toContainText('Inspecting #')
    await page.getByRole('button', { name: 'Step over', exact: true }).click()
    await expect(inspector.locator('.sx-thread-summary')).toHaveCount(0)
    await expect(session.locator('.code-debug-frame').first()).toHaveAttribute('title', 'app/Program.cs:4')
    const total = session.locator('.code-debug-var', { hasText: 'total' }).first()
    await expect(total.locator('.code-debug-var-value')).toContainText('42')
    // The build log is part of the session's real output.
    await expect(session.locator('.code-debug-output')).toContainText(/Build succeeded|app\.dll|Determining projects/iu, { timeout: 30_000 })

    await page.getByRole('button', { name: 'Continue', exact: true }).click()
    await expect(session).toHaveAttribute('data-state', 'exited', { timeout: 90_000 })
    await page.getByRole('button', { name: 'Disconnect', exact: true }).click()
    await expect(session).toHaveAttribute('data-state', 'disconnected', { timeout: 30_000 })
  } finally {
    await closeApp(running, false)
    await rm(workspace, { recursive: true, force: true }).catch(() => undefined)
  }
})
