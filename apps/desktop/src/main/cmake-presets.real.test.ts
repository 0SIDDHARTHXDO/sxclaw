/**
 * REAL CMake preset execution against the installed MSVC/Ninja toolchain.
 * No installer, package restore or shell is involved. This proves preset
 * discovery, actual configure/build/CTest, File API metadata and a real failed
 * build; it is not a debugger or clangd acceptance test.
 */
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, expect, test } from 'vitest'
import { CodeTaskService } from './code-task-service'
import { readCmakeFileModel, cmakeTargetArtifact, prepareCmakeQuery } from './cmake-file-api'
import { CmakePresetError, planCmakePresetExecution, presetBuildCommand, presetConfigureCommand, presetTestCommand, readCmakePresets, verifyConfiguredPreset } from './cmake-presets'
import { defaultDevelopmentPreferences } from './development-preferences'
import { ToolchainSelections } from './toolchain-selections'

const vs = 'C:/Program Files (x86)/Microsoft Visual Studio/2022/BuildTools'
const roots: string[] = []
afterEach(() => { for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }) })
const store = () => {
  const data = new Map<string, unknown>()
  return { get: <T>(key: string, schema: { parse(value: unknown): T }): T | undefined => data.has(key) ? schema.parse(data.get(key)) : undefined, set: (key: string, value: unknown): void => { data.set(key, structuredClone(value)) } }
}

test.skipIf(!existsSync(join(vs, 'VC/Tools/MSVC')))('real CMake presets: configure, build, run, CTest and a genuine failed build', async () => {
  const root = mkdtempSync(join(tmpdir(), 'sxclaw-u-real-preset-')); roots.push(root)
  writeFileSync(join(root, 'CMakeLists.txt'), [
    'cmake_minimum_required(VERSION 3.20)',
    'project(UPreset LANGUAGES CXX)',
    'add_executable(answer main.cpp)',
    'enable_testing()',
    'add_test(NAME answer_test COMMAND answer)',
    ''
  ].join('\n'))
  writeFileSync(join(root, 'main.cpp'), '#include <iostream>\nint answer_value(int n) { int answer = n + 2; return answer; }\nint main() { std::cout << "preset-answer=" << answer_value(40) << std::endl; return 0; }\n')
  writeFileSync(join(root, 'CMakePresets.json'), JSON.stringify({
    version: 6,
    cmakeMinimumRequired: { major: 3, minor: 20, patch: 0 },
    configurePresets: [
      { name: 'dev', displayName: 'Development', generator: 'Ninja', binaryDir: '${sourceDir}/build/${presetName}', cacheVariables: { CMAKE_BUILD_TYPE: 'Debug', CMAKE_EXPORT_COMPILE_COMMANDS: 'ON' } },
      { name: 'rel', displayName: 'Release', generator: 'Ninja', binaryDir: '${sourceDir}/build/${presetName}', cacheVariables: { CMAKE_BUILD_TYPE: 'Release', CMAKE_EXPORT_COMPILE_COMMANDS: 'ON' } }
    ],
    buildPresets: [{ name: 'dev-build', configurePreset: 'dev' }, { name: 'rel-build', configurePreset: 'rel' }],
    testPresets: [{ name: 'dev-test', configurePreset: 'dev', output: { outputOnFailure: true } }]
  }))

  const selections = new ToolchainSelections(store())
  await selections.select('msvc', 'workspace', root, vs)
  const environment = selections.compose(root, Object.fromEntries(Object.entries(process.env).filter((entry): entry is [string, string] => entry[1] !== undefined)))
  const runs = new Map<string, { state: string }>()
  const output: string[] = []
  const runner = new CodeTaskService({
    getWorkspaceRoot: () => root,
    getWorkspaceTrust: () => 'trusted',
    getChildEnv: () => environment,
    onEvent: (event) => {
      if (event.type === 'run') runs.set(event.run.id, event.run)
      else if (event.type === 'output') output.push(event.chunk)
    }
  })
  try {
    const preferences = { ...defaultDevelopmentPreferences(), generator: 'Ninja' as const, configuration: 'Debug' as const, configurePreset: 'dev', buildPreset: 'dev-build', testPreset: 'dev-test' }
    const model = readCmakePresets(root, '')
    const configurePlan = planCmakePresetExecution(root, model, preferences, environment, 'configure')
    expect(configurePlan).not.toBeNull()
    if (configurePlan === null) return
    expect(configurePlan.configure.buildDirectoryRel).toBe('build/dev')
    prepareCmakeQuery(root, '', preferences, configurePlan.configure.buildDirectoryRel)
    const configure = presetConfigureCommand(configurePlan.configure, 'UPreset')
    const configured = await runner.runDevelopmentCommand({ ...configure, cwd: root, env: environment, configuration: 'Debug' })
    await expect.poll(() => runs.get(configured.id)?.state, { timeout: 60_000 }).toBe('passed')
    verifyConfiguredPreset(root, configurePlan.configure, preferences, environment, model.sourcePath)

    const fileModel = readCmakeFileModel(root, '', preferences, configurePlan.configure.buildDirectoryRel)
    expect(fileModel.configured).toBe(true)
    expect(fileModel.generator).toBe('Ninja')
    expect(fileModel.targets.map((target) => target.name)).toContain('answer')
    expect(fileModel.compileCommands).not.toBeNull()

    const buildPlan = planCmakePresetExecution(root, model, preferences, environment, 'build')
    expect(buildPlan?.build?.name).toBe('dev-build')
    if (buildPlan === null) return
    const build = presetBuildCommand(buildPlan.build!, 'UPreset', false)
    const built = await runner.runDevelopmentCommand({ ...build, cwd: root, env: environment, configuration: 'Debug' })
    await expect.poll(() => runs.get(built.id)?.state, { timeout: 60_000 }).toBe('passed')
    expect(runner.latestDevelopmentBuild(root, configurePlan.configure.buildDirectoryRel, 'Debug')?.state).toBe('passed')
    const executable = cmakeTargetArtifact(root, readCmakeFileModel(root, '', preferences, configurePlan.configure.buildDirectoryRel), 'answer').executable
    const run = await runner.runDevelopmentToCompletion({ label: 'Run preset answer', argv: [executable], cwd: root, env: environment, configuration: 'Debug' })
    expect(run.run.state).toBe('passed')
    expect(run.output).toContain('preset-answer=42')

    const testPlan = planCmakePresetExecution(root, model, preferences, environment, 'test')
    expect(testPlan?.test?.name).toBe('dev-test')
    if (testPlan === null) return
    const testCommand = presetTestCommand(testPlan.test!, 'UPreset')
    const tested = await runner.runDevelopmentCommand({ ...testCommand, cwd: root, env: environment, configuration: 'Debug' })
    await expect.poll(() => runs.get(tested.id)?.state, { timeout: 60_000 }).toBe('passed')
    expect(output.join('')).toContain('100% tests passed')

    writeFileSync(join(root, 'main.cpp'), '#error real-preset-compiler-failure\n')
    const failed = await runner.runDevelopmentToCompletion({ ...build, cwd: root, env: environment, configuration: 'Debug' })
    expect(failed.run.state).toBe('failed')
    expect(failed.output).toContain('real-preset-compiler-failure')
    expect(runner.latestDevelopmentBuild(root, configurePlan.configure.buildDirectoryRel, 'Debug')?.state).toBe('failed')

    writeFileSync(join(root, 'main.cpp'), '#include <iostream>\nint answer_value(int n) { int answer = n + 2; return answer; }\nint main() { std::cout << "preset-answer=" << answer_value(40) << std::endl; return 0; }\n')
    const releasePreferences = { ...defaultDevelopmentPreferences(), generator: 'Ninja' as const, configuration: 'Release' as const, configurePreset: 'rel', buildPreset: 'rel-build' }
    const releaseModel = readCmakePresets(root, '')
    const releaseConfigure = planCmakePresetExecution(root, releaseModel, releasePreferences, environment, 'configure')
    expect(releaseConfigure?.configure.buildDirectoryRel).toBe('build/rel')
    if (releaseConfigure === null) return
    prepareCmakeQuery(root, '', releasePreferences, releaseConfigure.configure.buildDirectoryRel)
    const releaseConfigured = await runner.runDevelopmentCommand({ ...presetConfigureCommand(releaseConfigure.configure, 'UPreset'), cwd: root, env: environment, configuration: 'Release' })
    await expect.poll(() => runs.get(releaseConfigured.id)?.state, { timeout: 60_000 }).toBe('passed')
    verifyConfiguredPreset(root, releaseConfigure.configure, releasePreferences, environment, releaseModel.sourcePath)
    const releaseBuildPlan = planCmakePresetExecution(root, releaseModel, releasePreferences, environment, 'build')
    expect(releaseBuildPlan?.build?.name).toBe('rel-build')
    if (releaseBuildPlan === null) return
    const releaseBuilt = await runner.runDevelopmentCommand({ ...presetBuildCommand(releaseBuildPlan.build!, 'UPreset', false), cwd: root, env: environment, configuration: 'Release' })
    await expect.poll(() => runs.get(releaseBuilt.id)?.state, { timeout: 60_000 }).toBe('passed')
    const releaseArtifact = cmakeTargetArtifact(root, readCmakeFileModel(root, '', releasePreferences, releaseConfigure.configure.buildDirectoryRel), 'answer').executable
    expect(releaseArtifact.replaceAll('\\', '/')).toContain('build/rel')
    const releaseRun = await runner.runDevelopmentToCompletion({ label: 'Run release preset', argv: [releaseArtifact], cwd: root, env: environment, configuration: 'Release' })
    expect(releaseRun.run.state).toBe('passed')
    expect(releaseRun.output).toContain('preset-answer=42')
  } finally { await runner.shutdown() }
}, 180_000)

test('preset selection never silently substitutes a conflicting compiler kit', () => {
  const root = mkdtempSync(join(tmpdir(), 'sxclaw-u-preset-kit-')); roots.push(root)
  writeFileSync(join(root, 'CMakePresets.json'), JSON.stringify({ version: 6, configurePresets: [{ name: 'pinned', generator: 'Ninja', binaryDir: 'build/pinned', cacheVariables: { CMAKE_BUILD_TYPE: 'Debug', CMAKE_CXX_COMPILER: 'C:/other-kit/cl.exe' } }] }))
  const preferences = { ...defaultDevelopmentPreferences(), configurePreset: 'pinned', kit: 'msvc' as const }
  let caught: unknown
  try { planCmakePresetExecution(root, readCmakePresets(root, ''), preferences, { CC: 'C:/selected/cl.exe', CXX: 'C:/selected/cl.exe' }, 'configure') } catch (error) { caught = error }
  expect(caught).toBeInstanceOf(CmakePresetError)
  expect((caught as CmakePresetError).code).toBe('E-CMAKE-PRESET-KIT')
})
