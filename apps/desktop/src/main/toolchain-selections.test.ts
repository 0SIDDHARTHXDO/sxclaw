import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { TOOLCHAIN_PREFERENCES_KEY, toolchainExecutableKey } from '@openassist/shared-contracts'
import { resolveExecutable } from '@openassist/computer-use'
import { ToolchainSelections, validateInstallation } from './toolchain-selections'
import { CodeTaskService } from './code-task-service'

const roots: string[] = []
afterEach(async () => { for (const root of roots.splice(0)) await rm(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }) })
const settings = () => {
  const data = new Map<string, unknown>()
  return { data, get: <T>(key: string, schema: { parse(value: unknown): T }): T | undefined => data.has(key) ? schema.parse(data.get(key)) : undefined, set: (key: string, value: unknown) => { data.set(key, value) } }
}
const vs = 'C:/Program Files (x86)/Microsoft Visual Studio/2022/BuildTools'
const cmake = join(vs, 'Common7/IDE/CommonExtensions/Microsoft/CMake/CMake/bin/cmake.exe')

describe('existing installation selections', () => {
  it('rejects random directories and wrong executable names without changing settings', async () => {
    const root = await mkdtemp(join(tmpdir(), 'sxclaw-select-')); roots.push(root)
    const store = settings(); const service = new ToolchainSelections(store)
    await expect(service.select('dotnet', 'user', null, root)).rejects.toMatchObject({ code: 'E-TOOLCHAIN-PATH' })
    await expect(service.select('cmake', 'user', null, process.execPath)).rejects.toMatchObject({ code: 'E-TOOLCHAIN-PATH' })
    expect(store.data.size).toBe(0)
  })
  it('refuses corrupted persisted configuration instead of auto fallback', () => {
    const store = settings(); store.set(TOOLCHAIN_PREFERENCES_KEY, { user: 'invalid' })
    expect(() => new ToolchainSelections(store).compose(null, { PATH: 'inherited' })).toThrow(/could not be validated/)
  })
  it.skipIf(!existsSync(cmake))('validates a genuine CMake path, persists, scopes and resets without touching PATH', async () => {
    const store = settings(); const service = new ToolchainSelections(store)
    const before = process.env.PATH
    await service.select('cmake', 'user', null, cmake)
    await service.select('cmake', 'workspace', 'C:/sample/项目 A', cmake)
    const reloaded = new ToolchainSelections(store)
    expect(reloaded.state('C:/sample/项目 A').entries.find((e) => e.role === 'cmake')?.source).toBe('workspace')
    expect(reloaded.state('C:/sample/B').entries.find((e) => e.role === 'cmake')?.source).toBe('user')
    const env = reloaded.compose('C:/sample/项目 A', { PATH: '' })
    expect(resolveExecutable('cmake', { workspaceRoot: 'C:/shadow', env })).toBe(env[toolchainExecutableKey('cmake')])
    reloaded.reset('cmake', 'workspace', 'C:/sample/项目 A')
    expect(reloaded.state('C:/sample/项目 A').entries.find((e) => e.role === 'cmake')?.source).toBe('user')
    expect(process.env.PATH).toBe(before)
  })
  it.skipIf(!existsSync(cmake))('a changed explicit fingerprint refuses launch instead of another compiler', async () => {
    const store = settings(); const service = new ToolchainSelections(store)
    await service.select('cmake', 'user', null, cmake)
    const prefs = store.data.get(TOOLCHAIN_PREFERENCES_KEY) as { user: Array<{ fingerprint: string }> }
    prefs.user[0]!.fingerprint = 'stale'
    expect(() => service.compose(null, { PATH: 'fallback' })).toThrow(/changed or disappeared/)
  })
  it.skipIf(process.platform !== 'win32' || !existsSync(join(vs, 'VC/Tools/MSVC')))('compiles and runs real C++ through the managed task runner with selected MSVC', async () => {
    const root = await mkdtemp(join(tmpdir(), 'sxclaw-cpp-real-')); roots.push(root)
    const store = settings(); const selections = new ToolchainSelections(store)
    const selected = await validateInstallation('msvc', vs)
    expect(selected.version).toMatch(/^19\./)
    await selections.select('msvc', 'workspace', root, vs)
    await mkdir(join(root, '.vscode'))
    await writeFile(join(root, 'main.cpp'), '#include <iostream>\nint main() { int answer = 42; std::cout << "native-answer=" << answer << std::endl; return 0; }\n')
    await writeFile(join(root, '.vscode/tasks.json'), JSON.stringify({ version: '2.0.0', tasks: [
      { label: 'Compile', type: 'process', command: 'cl', args: ['/nologo', '/EHsc', '/Zi', 'main.cpp', '/Fe:sample.exe'] },
      { label: 'Run', type: 'process', command: '${workspaceFolder}/sample.exe', args: [] }
    ] }))
    const service = new CodeTaskService({ getWorkspaceRoot: () => root, getWorkspaceTrust: () => 'trusted', getChildEnv: () => selections.compose(root, Object.fromEntries(Object.entries(process.env).filter((e): e is [string, string] => e[1] !== undefined))), onEvent: () => undefined })
    try {
      const build = await service.runToCompletion('vscode:Compile')
      expect(build.run.state, build.output).toBe('passed')
      expect(existsSync(join(root, 'sample.exe'))).toBe(true)
      const run = await service.runToCompletion('vscode:Run')
      expect(run.output).toContain('native-answer=42')
      expect(run.run.exitCode).toBe(0)
      await writeFile(join(root, 'main.cpp'), '#error actual-compiler-failure\n')
      const failed = await service.runToCompletion('vscode:Compile')
      expect(failed.run.state).toBe('failed')
      expect(failed.output).toContain('actual-compiler-failure')
    } finally { await service.shutdown() }
  }, 60000)
})
