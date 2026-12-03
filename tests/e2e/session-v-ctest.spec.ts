/**
 * Session V — real CTest Explorer acceptance.
 *
 * These tests configure and build a real CMake/MSVC fixture, then exercise the
 * actual application surface: CTest JSON discovery, labels, disabled metadata,
 * exact selected-test execution, per-test JUnit output, rerun-failed and managed
 * cancellation. No CTest output is mocked.
 */
import { existsSync } from 'node:fs'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, test, type Page } from 'playwright/test'
import { closeApp, enterApp, enterCode, launchApp, openFolder } from './harness'

const vs = 'C:/Program Files (x86)/Microsoft Visual Studio/2022/BuildTools'
const presets = JSON.stringify({
  version: 6,
  cmakeMinimumRequired: { major: 3, minor: 20, patch: 0 },
  configurePresets: [{
    name: 'dev',
    displayName: 'Development',
    generator: 'Ninja',
    binaryDir: '${sourceDir}/build/dev',
    cacheVariables: { CMAKE_BUILD_TYPE: 'Debug', CMAKE_EXPORT_COMPILE_COMMANDS: 'ON' }
  }],
  buildPresets: [{ name: 'dev-build', configurePreset: 'dev' }],
  testPresets: [{ name: 'dev-test', configurePreset: 'dev', output: { outputOnFailure: true } }]
})

const mainSource = [
  '#include <cstdio>',
  '#include <cstring>',
  '',
  'int main(int argc, char** argv) {',
  '  if (argc > 1 && std::strcmp(argv[1], "--fail") == 0) {',
  '    std::fprintf(stderr, "beta failure from the real test binary\\n");',
  '    return 3;',
  '  }',
  '  if (argc > 1 && std::strcmp(argv[1], "--slow") == 0) {',
  '    std::printf("slow test started\\n");',
  '    return 0;',
  '  }',
  '  std::printf("alpha pass from the real test binary\\n");',
  '  return 0;',
  '}',
  ''
].join('\n')

const writeProject = async (root: string, slow: boolean): Promise<void> => {
  await writeFile(join(root, 'CMakePresets.json'), presets)
  await writeFile(join(root, 'main.cpp'), mainSource)
  const tests = [
    'add_test(NAME alpha.pass COMMAND answer)',
    'set_tests_properties(alpha.pass PROPERTIES LABELS "fast;smoke")',
    'add_test(NAME beta.fail COMMAND answer --fail)',
    'set_tests_properties(beta.fail PROPERTIES LABELS "slow;smoke")',
    'add_test(NAME gamma.disabled COMMAND answer)',
    'set_tests_properties(gamma.disabled PROPERTIES DISABLED TRUE LABELS "slow")',
    ...(slow ? [
      'add_test(NAME slow.cancel COMMAND ${CMAKE_COMMAND} -E sleep 30)',
      'set_tests_properties(slow.cancel PROPERTIES LABELS "slow" TIMEOUT 120)'
    ] : [])
  ]
  await writeFile(join(root, 'CMakeLists.txt'), [
    'cmake_minimum_required(VERSION 3.20)',
    'project(VTest LANGUAGES CXX)',
    'add_executable(answer main.cpp)',
    'enable_testing()',
    ...tests,
    ''
  ].join('\n'))
}

const prepare = async (page: Page): Promise<void> => {
  const trust = page.locator('.trust-bar-state')
  await expect(trust).toBeEnabled()
  if (await trust.getAttribute('data-trust') !== 'trusted') await trust.click()
  await expect(trust).toHaveAttribute('data-trust', 'trusted', { timeout: 10_000 })
  expect((await page.evaluate(() => window.desktopApi.env.selectToolchain({ role: 'msvc', scope: 'workspace' }))).ok).toBe(true)
  const saved = await page.evaluate(() => window.desktopApi.env.saveDevelopmentPreferences({
    kind: 'cmake',
    project: '',
    preferences: {
      configuration: 'Debug',
      generator: 'auto',
      target: '',
      kit: 'msvc',
      configurePreset: 'dev',
      buildPreset: 'dev-build',
      testPreset: 'dev-test',
      expanded: []
    }
  }))
  expect(saved.ok).toBe(true)
  if (!saved.ok) throw new Error(saved.error.message)
  for (const action of ['configure', 'build'] as const) {
    const started = await page.evaluate(async (next) => await window.desktopApi.env.developmentAction({
      kind: 'cmake',
      project: '',
      action: next,
      configuration: 'Debug',
      configurePreset: 'dev',
      buildPreset: 'dev-build',
      testPreset: 'dev-test'
    }), action)
    expect(started.ok).toBe(true)
    if (!started.ok) throw new Error(started.error.message)
    await expect.poll(async () => {
      const state = await page.evaluate(() => window.desktopApi.codetasks.getState())
      if (!state.ok) return undefined
      return state.data.runs.find((run) => run.id === started.data.id)?.state
    }, { timeout: 180_000 }).toBe('passed')
  }
}

test('V-TEST: real CTest discovery, labels, run-all, rerun-failed and exact selection', async () => {
  test.setTimeout(360_000)
  test.skip(!existsSync(join(vs, 'VC/Tools/MSVC')), 'Real installed MSVC is required; no install is performed.')
  const root = await mkdtemp(join(tmpdir(), 'sxclaw-v-ctest-ui-'))
  await writeProject(root, false)
  const running = await launchApp({ env: { OPENASSIST_E2E_WORKSPACE: root, OPENASSIST_E2E_TOOLCHAIN_PATH: vs } })
  const { page, app } = running
  try {
    await enterApp(page); await enterCode(page); await openFolder(page, root)
    await prepare(page)
    await page.locator('.code-tree').getByText('main.cpp', { exact: true }).click()
    await expect(page.locator('.code-tab[data-active="true"]')).toHaveAttribute('title', 'main.cpp', { timeout: 20_000 })
    await page.getByRole('tab', { name: 'Tests', exact: true }).click()
    const explorer = page.locator('.code-ctest')
    await expect(explorer).toBeVisible({ timeout: 30_000 })
    await expect(explorer).toContainText('build/dev', { timeout: 30_000 })
    await expect(explorer).toContainText('dev-test')
    const cases = explorer.locator('.code-ctest-case')
    await expect(cases).toHaveCount(3, { timeout: 30_000 })
    const alpha = explorer.locator('.code-ctest-case', { hasText: 'alpha.pass' })
    const beta = explorer.locator('.code-ctest-case', { hasText: 'beta.fail' })
    const disabled = explorer.locator('.code-ctest-case', { hasText: 'gamma.disabled' })
    await expect(alpha).toContainText('fast')
    await expect(alpha).toContainText('smoke')
    await expect(beta).toContainText('slow')
    await expect(disabled).toHaveAttribute('data-state', 'skipped')
    await expect(disabled).toContainText('Disabled in CTest metadata')

    await explorer.getByRole('button', { name: 'Run all C++ tests', exact: true }).click()
    const progress = explorer.locator('.code-ctest-progress')
    await expect(progress).toHaveAttribute('data-state', 'failed', { timeout: 180_000 })
    await expect(progress).toContainText('2/2 finished')
    await expect(alpha).toHaveAttribute('data-state', 'passed')
    await expect(beta).toHaveAttribute('data-state', 'failed')
    await expect(disabled).toHaveAttribute('data-state', 'skipped')
    // A CTest run must not recreate Monaco models or steal the active editor tab.
    await expect(page.locator('.code-tab[data-active="true"]')).toHaveAttribute('title', 'main.cpp')
    await beta.getByRole('button', { name: /Show test output/u }).click()
    await expect(beta.locator('.code-ctest-output')).toContainText('beta failure from the real test binary', { timeout: 10_000 })

    await explorer.getByRole('button', { name: 'Rerun failed', exact: true }).click()
    await expect(explorer.locator('.code-ctest-progress')).toHaveAttribute('data-state', 'failed', { timeout: 120_000 })
    await expect(explorer.locator('.code-ctest-progress')).toContainText('1/1 finished')
    await expect(beta).toHaveAttribute('data-state', 'failed')

    await alpha.getByLabel('Selected: alpha.pass').check()
    await explorer.getByRole('button', { name: 'Run selected', exact: true }).click()
    await expect(explorer.locator('.code-ctest-progress')).toHaveAttribute('data-state', 'passed', { timeout: 120_000 })
    await expect(explorer.locator('.code-ctest-progress')).toContainText('1/1 finished')
    await expect(alpha).toHaveAttribute('data-state', 'passed')
    // Only the selected test was executed; beta keeps the honest "not run" state.
    await expect(beta).toHaveAttribute('data-state', 'not-run')

    await alpha.getByRole('button', { name: /Open source/u }).click()
    await expect(page.locator('.code-tab[data-active="true"]')).toHaveAttribute('title', 'CMakeLists.txt', { timeout: 20_000 })

    await mkdir(join(process.cwd(), 'docs/implementation/session-v-evidence'), { recursive: true })
    const image = await app.evaluate(async ({ BrowserWindow }) => (await BrowserWindow.getAllWindows()[0]!.webContents.capturePage()).toPNG().toString('base64'))
    await writeFile(join(process.cwd(), 'docs/implementation/session-v-evidence/ctest-explorer.png'), Buffer.from(image, 'base64'))
  } finally { await closeApp(running); await rm(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }) }
})

test('V-TEST: an untrusted CMake workspace never evaluates its CTest definitions', async () => {
  test.setTimeout(120_000)
  const root = await mkdtemp(join(tmpdir(), 'sxclaw-v-ctest-untrusted-'))
  await writeProject(root, false)
  const running = await launchApp({ env: { OPENASSIST_E2E_WORKSPACE: root } })
  const { page } = running
  try {
    await enterApp(page); await enterCode(page); await openFolder(page, root)
    await expect(page.locator('.trust-bar-state')).toHaveAttribute('data-trust', 'untrusted')
    await page.getByRole('tab', { name: 'Tests', exact: true }).click()
    await expect(page.locator('.code-ctest-error')).toContainText('E-CTEST-TRUST', { timeout: 20_000 })
    const tasks = await page.evaluate(() => window.desktopApi.codetasks.getState())
    expect(tasks.ok && tasks.data.runs.length).toBe(0)
  } finally { await closeApp(running); await rm(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }) }
})

test('V-TEST: CTest cancellation is managed and two windows keep independent CTest state', async () => {
  test.setTimeout(360_000)
  test.skip(!existsSync(join(vs, 'VC/Tools/MSVC')), 'Real installed MSVC is required; no install is performed.')
  const rootA = await mkdtemp(join(tmpdir(), 'sxclaw-v-ctest-cancel-'))
  const rootB = await mkdtemp(join(tmpdir(), 'sxclaw-v-ctest-window-b-'))
  await writeProject(rootA, true)
  await writeFile(join(rootB, 'package.json'), JSON.stringify({ name: 'ctest-window-b', private: true }))
  const running = await launchApp({ env: { OPENASSIST_E2E_WORKSPACE: rootA, OPENASSIST_E2E_TOOLCHAIN_PATH: vs } })
  const { page } = running
  try {
    await enterApp(page); await enterCode(page); await openFolder(page, rootA)
    await prepare(page)

    // B is a real second window with its own workspace and its own CTest service.
    const next = running.app.waitForEvent('window')
    await page.evaluate((path) => window.desktopApi.window.openNew({ path }), rootB)
    const pageB = await next
    await pageB.waitForLoadState('domcontentloaded')
    if (!await pageB.locator('.app-shell').isVisible()) await enterApp(pageB)

    await page.getByRole('tab', { name: 'Tests', exact: true }).click()
    const explorer = page.locator('.code-ctest')
    await expect(explorer).toBeVisible({ timeout: 30_000 })
    const slow = explorer.locator('.code-ctest-case', { hasText: 'slow.cancel' })
    await expect(slow).toBeVisible({ timeout: 30_000 })
    await slow.getByRole('button', { name: /Run test: slow\.cancel/u }).click()
    // CTest's piped stdout is block-buffered, so the per-test "running" line is not
    // guaranteed before the process ends. The managed run row is the authoritative
    // signal that CTest is alive; the case remains pending until CTest reports it.
    await expect(explorer.locator('.code-ctest-progress')).toHaveAttribute('data-state', 'running', { timeout: 30_000 })
    await expect.poll(async () => {
      const state = await page.evaluate(() => window.desktopApi.codetasks.getState())
      return state.ok && state.data.runs.some((run) => run.state === 'running' && run.label.startsWith('CTest '))
    }, { timeout: 30_000 }).toBe(true)
    const stateB = await pageB.evaluate(() => window.desktopApi.ctest.state())
    expect(stateB.ok && stateB.data.runs.length).toBe(0)

    await explorer.getByRole('button', { name: 'Stop CTest', exact: true }).click()
    await expect(explorer.locator('.code-ctest-progress')).toHaveAttribute('data-state', 'cancelled', { timeout: 60_000 })
    await expect(slow).toHaveAttribute('data-state', 'cancelled')
    await expect.poll(async () => {
      const state = await page.evaluate(() => window.desktopApi.codetasks.getState())
      return state.ok ? state.data.runs.filter((run) => run.state === 'running').length : -1
    }, { timeout: 30_000 }).toBe(0)
    const stateBAfter = await pageB.evaluate(() => window.desktopApi.ctest.state())
    expect(stateBAfter.ok && stateBAfter.data.runs.length).toBe(0)
  } finally {
    await closeApp(running)
    await rm(rootA, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 })
    await rm(rootB, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 })
  }
})
