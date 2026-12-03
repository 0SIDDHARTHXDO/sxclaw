import { existsSync } from 'node:fs'
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { chooseCustomOption } from './custom-select'
import { expect, test } from 'playwright/test'
import { closeApp, enterApp, enterCode, launchApp, openFolder } from './harness'

const vs = 'C:/Program Files (x86)/Microsoft Visual Studio/2022/BuildTools'
const presetsFile = (name: string, extra: Record<string, unknown> = {}): string => JSON.stringify({
  version: 6,
  cmakeMinimumRequired: { major: 3, minor: 20, patch: 0 },
  configurePresets: [{
    name,
    displayName: name === 'dev' ? 'Development' : name,
    generator: 'Ninja',
    binaryDir: `\${sourceDir}/build/\${presetName}`,
    cacheVariables: { CMAKE_BUILD_TYPE: 'Debug', CMAKE_EXPORT_COMPILE_COMMANDS: 'ON', ...(extra.cacheVariables as Record<string, string> | undefined) }
  }],
  buildPresets: [{ name: `${name}-build`, configurePreset: name }],
  testPresets: [{ name: `${name}-test`, configurePreset: name, output: { outputOnFailure: true } }]
})
const projectFiles = async (root: string, marker: string): Promise<void> => {
  await writeFile(join(root, 'CMakeLists.txt'), 'cmake_minimum_required(VERSION 3.20)\nproject(UPreset LANGUAGES CXX)\nadd_executable(answer main.cpp)\nenable_testing()\nadd_test(NAME answer_test COMMAND answer)\n')
  await writeFile(join(root, 'main.cpp'), `#include <iostream>\nint answer_value(int n) { int answer = n + 2; return answer; }\nint main() { std::cout << "${marker}=" << answer_value(40) << std::endl; return 0; }\n`)
}

test('U-PRESET: real configured presets build, run, test and persist across reload', async () => {
  test.setTimeout(300_000)
  test.skip(!existsSync(join(vs, 'VC/Tools/MSVC')), 'Real installed MSVC is required; no install is performed.')
  const root = await mkdtemp(join(tmpdir(), 'sxclaw-u-preset-ui-'))
  await projectFiles(root, 'preset-ui')
  await writeFile(join(root, 'CMakePresets.json'), presetsFile('dev'))
  const running = await launchApp({ env: { OPENASSIST_E2E_WORKSPACE: root, OPENASSIST_E2E_TOOLCHAIN_PATH: vs } })
  const { page, app } = running
  try {
    await enterApp(page); await enterCode(page); await openFolder(page, root)
    const trust = page.locator('.trust-bar-state'); await expect(trust).toBeEnabled()
    if (await trust.getAttribute('data-trust') !== 'trusted') await trust.click()
    expect((await page.evaluate(() => window.desktopApi.env.selectToolchain({ role: 'msvc', scope: 'workspace' }))).ok).toBe(true)
    await page.getByRole('button', { name: 'Languages', exact: true }).click()
    await page.locator('.development-projects-disclosure > summary').click()
    const project = page.locator('.development-project[data-kind="cmake"]').first()
    await expect(project.getByLabel('Configure preset for UPreset')).toBeVisible({ timeout: 20_000 })
    await project.getByRole('button', { name: 'Refresh presets' }).click()
    await chooseCustomOption(page, project.getByLabel('Configure preset for UPreset'), 'dev')
    await chooseCustomOption(page, project.getByLabel('Build preset for UPreset'), 'dev-build')
    await chooseCustomOption(page, project.getByLabel('Test preset for UPreset'), 'dev-test')

    const run = async (action: string, label: string, state = 'passed'): Promise<void> => {
      const rows = page.locator('.code-task-run-row').filter({ hasText: label })
      const before = await rows.count()
      const button = project.getByRole('button', { name: action, exact: true })
      await expect(button).toBeEnabled({ timeout: 20_000 })
      await button.click()
      await expect(rows).toHaveCount(before + 1, { timeout: 60_000 })
      await expect(rows.last()).toHaveAttribute('data-state', state, { timeout: 60_000 })
    }
    await run('Configure', 'Configure UPreset')
    await expect(project).toContainText('build/dev', { timeout: 20_000 })
    await expect(project.getByLabel('Target for UPreset')).toBeVisible({ timeout: 20_000 })
    await chooseCustomOption(page, project.getByLabel('Target for UPreset'), 'answer')
    await run('Build', 'Build UPreset')
    await run('Run', 'Run UPreset')
    await page.locator('.code-task-run-row').filter({ hasText: 'Run UPreset' }).first().click()
    await expect(page.locator('.code-tasks-output')).toContainText('preset-ui=42')
    await run('Test', 'Test UPreset')
    await expect(page.locator('.code-tasks-output')).toContainText('100% tests passed')
    expect(existsSync(join(root, 'build/dev/answer.exe'))).toBe(true)
    expect(existsSync(join(root, 'build/dev/compile_commands.json'))).toBe(true)
    await expect(project.locator('.code-project-presets')).not.toContainText('Unsupported field', { timeout: 20_000 })

    await page.reload(); await enterApp(page); await enterCode(page)
    await page.getByRole('button', { name: 'Languages', exact: true }).click()
    if (!await page.locator('.code-languages').isVisible()) await page.getByRole('button', { name: 'Languages', exact: true }).click()
    await page.locator('.development-projects-disclosure > summary').click()
    await expect(project.getByLabel('Configure preset for UPreset')).toHaveAttribute('data-value', 'dev')
    await expect(project.getByLabel('Build preset for UPreset')).toHaveAttribute('data-value', 'dev-build')
    await expect(project.getByLabel('Test preset for UPreset')).toHaveAttribute('data-value', 'dev-test')
    await expect(project).toContainText('build/dev', { timeout: 20_000 })
    await project.locator('.code-project-presets').scrollIntoViewIfNeeded()
    await mkdir(join(process.cwd(), 'docs/implementation/session-u-evidence'), { recursive: true })
    await project.locator('.code-project-presets').screenshot({ path: join(process.cwd(), 'docs/implementation/session-u-evidence/preset-controls.png') })
    const image = await app.evaluate(async ({ BrowserWindow }) => (await BrowserWindow.getAllWindows()[0]!.webContents.capturePage()).toPNG().toString('base64'))
    await writeFile(join(process.cwd(), 'docs/implementation/session-u-evidence/cmake-presets.png'), Buffer.from(image, 'base64'))
  } finally { await closeApp(running); await rm(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }) }
})

test('U-PRESET: a preset pinned to another compiler is refused without starting a task', async () => {
  test.setTimeout(180_000)
  test.skip(!existsSync(join(vs, 'VC/Tools/MSVC')), 'Real installed MSVC is required; no install is performed.')
  const root = await mkdtemp(join(tmpdir(), 'sxclaw-u-preset-conflict-'))
  await projectFiles(root, 'conflict')
  await writeFile(join(root, 'CMakePresets.json'), presetsFile('pinned', { cacheVariables: { CMAKE_CXX_COMPILER: 'C:/definitely-not-the-selected-kit/cl.exe' } }))
  const running = await launchApp({ env: { OPENASSIST_E2E_WORKSPACE: root, OPENASSIST_E2E_TOOLCHAIN_PATH: vs } })
  const { page } = running
  try {
    await enterApp(page); await enterCode(page); await openFolder(page, root)
    const trust = page.locator('.trust-bar-state'); await expect(trust).toBeEnabled()
    if (await trust.getAttribute('data-trust') !== 'trusted') await trust.click()
    expect((await page.evaluate(() => window.desktopApi.env.selectToolchain({ role: 'msvc', scope: 'workspace' }))).ok).toBe(true)
    await page.getByRole('button', { name: 'Languages', exact: true }).click()
    await page.locator('.development-projects-disclosure > summary').click()
    const project = page.locator('.development-project[data-kind="cmake"]').first()
    await chooseCustomOption(page, project.getByLabel('Compiler kit for UPreset'), 'msvc')
    await expect(project.getByLabel('Configure preset for UPreset')).toBeVisible({ timeout: 20_000 })
    // Refusal: the pinned preset targets a compiler that is not the selected kit.
    // The panel lists it, but choosing it is refused — the selection resets to ""
    // and no task starts (the preset is never applied to the workspace).
    const presetSelect = project.getByLabel('Configure preset for UPreset')
    await presetSelect.click()
    const presetPopup = page.locator('[data-ap-dropdown-popup="true"]:not([aria-hidden="true"])')
    await expect(presetPopup).toBeVisible()
    await presetPopup.locator('[role="option"][data-value="pinned"]').click()
    await expect(presetSelect).toHaveAttribute('data-value', '', { timeout: 20_000 })
    const taskState = await page.evaluate(() => window.desktopApi.codetasks.getState())
    expect(taskState.ok && taskState.data.runs.length).toBe(0)
  } finally { await closeApp(running); await rm(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }) }
})

test('U-PRESET: untrusted preset files are never evaluated by CMake', async () => {
  test.setTimeout(120_000)
  test.skip(!existsSync(join(vs, 'VC/Tools/MSVC')), 'Real installed MSVC is required; no install is performed.')
  const root = await mkdtemp(join(tmpdir(), 'sxclaw-u-preset-untrusted-'))
  await projectFiles(root, 'untrusted')
  await writeFile(join(root, 'CMakePresets.json'), presetsFile('dev'))
  const running = await launchApp({ env: { OPENASSIST_E2E_WORKSPACE: root } })
  try {
    await enterApp(running.page); await enterCode(running.page); await openFolder(running.page, root)
    await expect(running.page.locator('.trust-bar-state')).toHaveAttribute('data-trust', 'untrusted')
    const result = await running.page.evaluate(() => window.desktopApi.env.developmentPresets({ project: '', refresh: true }))
    expect(result.ok).toBe(false)
    if (!result.ok) expect(result.error.code).toBe('E-CMAKE-PRESET-TRUST')
    const tasks = await running.page.evaluate(() => window.desktopApi.codetasks.getState())
    expect(tasks.ok && tasks.data.runs.length).toBe(0)
    expect(existsSync(join(root, 'build'))).toBe(false)
  } finally { await closeApp(running); await rm(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }) }
})

test('U-WIN: two windows retain independent configure-preset selections', async () => {
  test.setTimeout(120_000)
  const rootA = await mkdtemp(join(tmpdir(), 'sxclaw-u-window-a-'))
  const rootB = await mkdtemp(join(tmpdir(), 'sxclaw-u-window-b-'))
  await projectFiles(rootA, 'window-a')
  await projectFiles(rootB, 'window-b')
  await writeFile(join(rootA, 'CMakePresets.json'), presetsFile('dev-a'))
  await writeFile(join(rootB, 'CMakePresets.json'), presetsFile('dev-b'))
  const running = await launchApp({ env: { OPENASSIST_E2E_WORKSPACE: rootA } })
  const { page } = running
  const preferences = (preset: string) => ({ configuration: 'Debug' as const, generator: 'auto' as const, target: '', kit: 'auto' as const, configurePreset: preset, buildPreset: `${preset}-build`, testPreset: `${preset}-test`, expanded: [] as string[] })
  try {
    await enterApp(page); await enterCode(page); await openFolder(page, rootA)
    const next = running.app.waitForEvent('window')
    await page.evaluate((path) => window.desktopApi.window.openNew({ path }), rootB)
    const pageB = await next; await pageB.waitForLoadState('domcontentloaded')
    if (!await pageB.locator('.app-shell').isVisible()) await enterApp(pageB)
    await enterCode(pageB)
    expect((await page.evaluate((state) => window.desktopApi.env.saveDevelopmentPreferences({ kind: 'cmake', project: '', preferences: state }), preferences('dev-a'))).ok).toBe(true)
    expect((await pageB.evaluate((state) => window.desktopApi.env.saveDevelopmentPreferences({ kind: 'cmake', project: '', preferences: state }), preferences('dev-b'))).ok).toBe(true)
    const fact = async (target: typeof page): Promise<string | undefined> => {
      const result = await target.evaluate(() => window.desktopApi.env.developmentModels())
      if (!result.ok) return undefined
      const model = result.data.find((entry) => entry.kind === 'cmake')
      return model?.facts.find((entry) => entry.label === 'Configure preset')?.value
    }
    await expect.poll(() => fact(page)).toContain('dev-a')
    await expect.poll(() => fact(pageB)).toContain('dev-b')
    await page.reload(); await enterApp(page); await enterCode(page)
    await expect.poll(() => fact(page)).toContain('dev-a')
    await expect.poll(() => fact(pageB)).toContain('dev-b')
    await page.close()
    await expect.poll(() => fact(pageB)).toContain('dev-b')
  } finally { await closeApp(running); await rm(rootA, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }); await rm(rootB, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }) }
})
