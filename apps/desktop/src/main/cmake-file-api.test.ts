import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, expect, test } from 'vitest'
import { cmakeBuildDirectory, readCmakeFileModel, prepareCmakeQuery, cmakeTargetArtifact } from './cmake-file-api'
import { developmentCommand } from './development-workspace'
import { defaultDevelopmentPreferences, readDevelopmentPreferences, saveDevelopmentPreferences } from './development-preferences'
import { ToolchainSelections } from './toolchain-selections'
import { CodeTaskService } from './code-task-service'

const roots: string[] = []
const root = (): string => { const value = mkdtempSync(join(tmpdir(), 'sxclaw-s-cmake-')); roots.push(value); return value }
afterEach(() => { for (const p of roots.splice(0)) rmSync(p, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }) })
const store = () => {
  const data = new Map<string, unknown>()
  return { get: <T>(key: string, schema: { parse(value: unknown): T }): T | undefined => data.has(key) ? schema.parse(data.get(key)) : undefined, set: (key: string, value: unknown): void => { data.set(key, structuredClone(value)) } }
}
test('persists generator configuration and target separately per project workspace', () => {
  const settings = store(); const a = root(); const b = root()
  const preferences = { ...defaultDevelopmentPreferences(), generator: 'Ninja' as const, configuration: 'Release' as const, target: 'app', kit: 'msvc' as const }
  saveDevelopmentPreferences(settings, a, { kind: 'cmake', project: '', preferences })
  expect(readDevelopmentPreferences(settings, a, 'cmake', '')).toEqual(preferences)
  expect(readDevelopmentPreferences(settings, b, 'cmake', '').generator).toBe('auto')
  expect(cmakeBuildDirectory('', preferences)).not.toBe(cmakeBuildDirectory('', { ...preferences, configuration: 'Debug' }))
  expect(cmakeBuildDirectory('', preferences)).not.toBe(cmakeBuildDirectory('', { ...preferences, generator: 'Ninja Multi-Config' }))
})
test('passive CMake reads never create query/build directories', () => {
  const workspace = root(); writeFileSync(join(workspace, 'CMakeLists.txt'), 'project(Safe)\n')
  expect(readCmakeFileModel(workspace, '', defaultDevelopmentPreferences()).configured).toBe(false)
  expect(existsSync(join(workspace, 'build'))).toBe(false)
})
test('rejects forged File API paths before reading them', () => {
  const workspace = root(); const reply = join(workspace, 'build/.cmake/api/v1/reply')
  mkdirSync(reply, { recursive: true }); writeFileSync(join(workspace, 'CMakeLists.txt'), 'project(Safe)')
  writeFileSync(join(reply, 'index-1.json'), JSON.stringify({ objects: [{ kind: 'codemodel', version: { major: 2 }, jsonFile: '../outside.json' }] }))
  expect(() => readCmakeFileModel(workspace, '', defaultDevelopmentPreferences())).toThrow(/unsafe JSON/)
})
const vs = 'C:/Program Files (x86)/Microsoft Visual Studio/2022/BuildTools'
test.skipIf(!existsSync(join(vs, 'VC/Tools/MSVC')))('real MSVC Ninja Debug Release target artifacts compile commands and CTest', async () => {
  const workspace = root(); const settings = store(); const selections = new ToolchainSelections(settings)
  await selections.select('msvc', 'workspace', workspace, vs)
  writeFileSync(join(workspace, 'CMakeLists.txt'), 'cmake_minimum_required(VERSION 3.20)\nproject(SFileApi LANGUAGES CXX)\nadd_executable(answer main.cpp)\nadd_executable(second other.cpp)\nenable_testing()\nadd_test(NAME answer_test COMMAND answer)\n')
  writeFileSync(join(workspace, 'main.cpp'), '#include <iostream>\nint answer_value(int n) { int answer=n+2; return answer; }\nint main(){std::cout << "file-api=" << answer_value(40) << std::endl; return 0;}\n')
  writeFileSync(join(workspace, 'other.cpp'), 'int main(){return 0;}\n')
  const environment = selections.compose(workspace, Object.fromEntries(Object.entries(process.env).filter((e): e is [string, string] => e[1] !== undefined)))
  const runs = new Map<string, {state:string}>(); const output: string[] = []
  const runner = new CodeTaskService({ getWorkspaceRoot: () => workspace, getWorkspaceTrust: () => 'trusted', getChildEnv: () => environment, onEvent: (e) => { if (e.type === 'run') runs.set(e.run.id,e.run); else if (e.type === 'output') output.push(e.chunk) } })
  try {
    for (const configuration of ['Debug', 'Release'] as const) {
      const preferences = { ...defaultDevelopmentPreferences(), generator: 'Ninja' as const, configuration }
      prepareCmakeQuery(workspace, '', preferences)
      for (const action of ['configure', 'build', 'run', 'test'] as const) {
        const command = await developmentCommand(workspace, { kind: 'cmake', project: '', action, configuration, generator: 'Ninja', ...(action === 'run' ? { target: 'answer' } : {}) }, environment)
        const run = await runner.runDevelopmentCommand(command)
        await expect.poll(() => runs.get(run.id)?.state, { timeout: 60000 }).toBe('passed')
        if (action === 'build') {
          expect(runner.latestDevelopmentBuild(workspace, cmakeBuildDirectory('', preferences), configuration)?.state).toBe('passed')
          expect(runner.latestDevelopmentBuild(join(workspace, 'another-project'), cmakeBuildDirectory('', preferences), configuration)).toBeNull()
        }
      }
      const model = readCmakeFileModel(workspace, '', preferences)
      expect(model.targets.map((t) => t.name).sort()).toEqual(['answer', 'second'])
      const target = model.targets.find((t) => t.name === 'answer')!
      expect(target.sources).toContain('main.cpp')
      expect(target.configuration).toBe(configuration)
      expect(target.built).toBe(true)
      expect(model.compileCommands).not.toBeNull()
      expect(readFileSync(join(workspace, model.compileCommands!), 'utf8')).toContain('main.cpp')
      expect(cmakeTargetArtifact(workspace, model, 'answer').executable).toContain(`sxclaw-ninja-${configuration.toLowerCase()}`)
      if (configuration === 'Debug') expect(existsSync(join(workspace, model.buildDirectory, 'answer.pdb'))).toBe(true)
    }
    expect(output.join('')).toContain('file-api=42')
    expect(output.join('')).toContain('100% tests passed')
    writeFileSync(join(workspace, 'main.cpp'), '#error t-build-history-failure\n')
    const failedCommand = await developmentCommand(workspace, { kind: 'cmake', project: '', action: 'build', configuration: 'Debug', generator: 'Ninja', target: 'answer' }, environment)
    const failed = await runner.runDevelopmentToCompletion(failedCommand)
    expect(failed.run.state).toBe('failed')
    expect(runner.latestDevelopmentBuild(workspace, 'build/sxclaw-ninja-debug', 'Debug')?.state).toBe('failed')
    expect(runner.latestDevelopmentBuild(workspace, 'build/sxclaw-ninja-release', 'Release')?.state).toBe('passed')
    console.log(`Session T real MSVC/Ninja acceptance:\n${output.join('')}`)
  } finally { await runner.shutdown() }
}, 120000)
