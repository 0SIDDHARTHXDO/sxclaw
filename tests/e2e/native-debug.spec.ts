/**
 * C/C++ native debugging UI (CPP-005).
 *
 * Test 1 checks refusal when a native debugger is unavailable. The compiler
 * and build system are independent of the adapter and can already be installed.
 *
 * Test 2 is the real native UI acceptance journey and only runs with a compiler,
 * CMake and a DAP-capable native debugger. Otherwise it SKIPS with the blockers.
 */
import { spawnSync } from 'node:child_process'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, test } from 'playwright/test'
import { closeApp, enterApp, enterCode, launchApp, openFolder } from './harness'
import { chooseCustomOption } from './custom-select'

const present = (command: string, args: readonly string[] = ['--version']): { ok: boolean; stdout: string } => {
  const result = spawnSync(command, [...args], { encoding: 'utf8', timeout: 20_000 })
  return { ok: result.error === undefined, stdout: result.stdout ?? '' }
}

const compilerReady = ['cl', 'g++', 'gcc', 'clang++', 'clang'].some((id) => present(id).ok)
const cmakeReady = present('cmake').ok
const lldbReady = present('lldb-dap').ok
const gdbProbe = present('gdb')
const gdbVersion = /(\d+)\.(\d+)/u.exec(gdbProbe.stdout)
const gdbReady = gdbProbe.ok && gdbVersion !== null && Number.parseInt(gdbVersion[1] ?? '0', 10) >= 14
const blockers: string[] = []
if (!compilerReady) blockers.push('no C/C++ compiler on PATH')
if (!cmakeReady) blockers.push('cmake is not on PATH')
if (!lldbReady && !gdbReady) blockers.push('no lldb-dap and no GDB 14+')
const skipReason = blockers.length === 0 ? null : blockers.join('; ')

const writeProject = async (workspace: string): Promise<void> => {
  await mkdir(join(workspace, 'build'), { recursive: true })
  await writeFile(join(workspace, 'CMakeLists.txt'), [
    'cmake_minimum_required(VERSION 3.20)',
    'project(native_demo CXX)',
    'set(CMAKE_BUILD_TYPE Debug)',
    'add_executable(app main.cpp)',
    ''
  ].join('\n'), 'utf8')
  await writeFile(join(workspace, 'main.cpp'), [
    '#include <cstdio>',
    'static int add(int a, int b) {',
    '    int total = a + b;',
    '    return total;',
    '}',
    'int main() {',
    '    int result = add(2, 40);',
    '    std::printf("result=%d\\n", result);',
    '    return 0;',
    '}',
    ''
  ].join('\n'), 'utf8')
}

const openDebug = async (page: import('playwright/test').Page): Promise<void> => {
  await page.getByRole('button', { name: 'Run and Debug', exact: true }).click()
  await expect(page.locator('.code-debug-panel')).toBeVisible({ timeout: 15_000 })
}

test('the Native panel names the missing compiler, build system and adapter instead of faking a session', async () => {
  test.skip(lldbReady || gdbReady, 'a native adapter is installed; the no-adapter path cannot be exercised')
  test.setTimeout(180_000)
  const workspace = await mkdtemp(join(tmpdir(), 'sxclaw-native-refusal-'))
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
    await page.getByRole('button', { name: 'Native', exact: true }).click()

    const status = page.locator('.code-debug-native-status')
    await expect(status).toContainText('No native DAP adapter', { timeout: 30_000 })
    const detected = await page.evaluate(() => window.desktopApi.dap.nativeStatus())
    if (!detected.ok) throw new Error(detected.error.message)
    const { compilers, buildSystems } = detected.data
    await expect(status).toHaveAttribute('data-compiler', String(compilers.length > 0))
    await expect(status).toHaveAttribute('data-build', String(buildSystems.length > 0))
    await expect(status).toHaveAttribute('data-adapter', 'false')
    const text = await status.innerText()
    expect(text).toContain(compilers[0]?.id ?? 'No compiler')
    expect(text).toContain(buildSystems[0]?.id ?? 'No build system')
    // The requirements are named, and the official options are visible.
    await expect(page.locator('.code-debug-panel')).toContainText('lldb-dap')
    await expect(page.locator('.code-debug-panel')).toContainText('GDB 14')

    // The real CMake project is discovered (root project shown as '.').
    const projectSelect = page.locator('#code-debug-native-project')
    await expect(projectSelect).toHaveAttribute('data-value', '.', { timeout: 15_000 })
    await expect(projectSelect).toContainText('workspace root')
    // With missing tools the action is disabled: no fake launch is possible.
    await expect(page.locator('#code-debug-native-launch')).toBeDisabled()
    await expect(page.locator('.code-debug-session')).toHaveCount(0)
  } finally {
    await closeApp(running, false)
    await rm(workspace, { recursive: true, force: true }).catch(() => undefined)
  }
})

test('real C/C++ debugging through the UI: compiled executable, breakpoint, scopes, step, continue, stop', async () => {
  test.skip(skipReason !== null, skipReason ?? '')
  test.setTimeout(420_000)
  const workspace = await mkdtemp(join(tmpdir(), 'sxclaw-native-real-ui-'))
  await writeProject(workspace)
  // Configure once (the app's cmake task builds it). A Debug build carries symbols.
  const configure = spawnSync('cmake', ['-S', '.', '-B', 'build', '-DCMAKE_BUILD_TYPE=Debug'], {
    cwd: workspace,
    encoding: 'utf8',
    timeout: 300_000
  })
  expect(configure.status, configure.stderr ?? '').toBe(0)
  const build = spawnSync('cmake', ['--build', 'build', '--config', 'Debug'], { cwd: workspace, encoding: 'utf8', timeout: 300_000 })
  expect(build.status, build.stderr ?? '').toBe(0)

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
    await page.locator('.code-tree').getByText('main.cpp', { exact: true }).click()
    const editor = page.locator('.code-monaco-host .monaco-editor').first()
    await editor.waitFor({ state: 'visible', timeout: 25_000 })

    // Breakpoint on line 3 (`    int total = a + b;`).
    await page.locator('.code-monaco-host .view-line').nth(2).click()
    await page.keyboard.press('F9')

    await openDebug(page)
    await page.getByRole('button', { name: 'Native', exact: true }).click()
    const status = page.locator('.code-debug-native-status')
    await expect(status).toHaveAttribute('data-adapter', 'true', { timeout: 30_000 })
    await expect(status).toHaveAttribute('data-compiler', 'true', { timeout: 30_000 })
    await expect(page.locator('#code-debug-native-project')).toHaveAttribute('data-value', '.', { timeout: 15_000 })
    await chooseCustomOption(page, page.locator('#code-debug-native-kind'), 'executable')
    await page.locator('#code-debug-native-executable').fill('build/app.exe')
    await expect(page.locator('#code-debug-native-launch')).toBeEnabled({ timeout: 30_000 })

    await page.getByRole('button', {name:'Debug project', exact:true}).click()

    const session = page.locator('.code-debug-session').first()
    await expect(session.locator('.code-debug-frame').first()).toHaveAttribute('title', 'main.cpp:3', { timeout: 180_000 })
    await expect(session).toHaveAttribute('data-state', 'stopped')
    await expect(session.locator('.code-debug-var', { hasText: /^a/ }).first()).toContainText('2')
    const inspector = session.getByRole('region', { name: 'Thread inspector' })
    await inspector.getByRole('button', { name: 'Pin locals' }).click()
    await inspector.getByRole('button', { name: 'Inspect threads' }).click()
    await expect(inspector.locator('.sx-thread-summary')).toContainText('Inspecting #')
    await page.getByRole('button', { name: 'Step over', exact: true }).click()
    await expect(inspector.locator('.sx-thread-summary')).toHaveCount(0)
    await expect(session.locator('.code-debug-frame').first()).toHaveAttribute('title', 'main.cpp:4')
    await session.getByRole('button', { name: 'Locals', exact: true }).click()
    const total = session.locator('.code-debug-var', { hasText: 'total' }).first()
    await expect(total.locator('.code-debug-var-value')).toContainText('42')

    await page.getByRole('button', { name: 'Continue', exact: true }).click()
    await expect(session).toHaveAttribute('data-state', 'exited', { timeout: 90_000 })
    await page.getByRole('button', { name: 'Disconnect', exact: true }).click()
    await expect(session).toHaveAttribute('data-state', 'disconnected', { timeout: 30_000 })
  } finally {
    await closeApp(running, false)
    await rm(workspace, { recursive: true, force: true }).catch(() => undefined)
  }
})
