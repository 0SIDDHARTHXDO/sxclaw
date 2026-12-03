import { mkdtempSync, mkdirSync, writeFileSync, rmSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { afterEach, describe, expect, it } from 'vitest'
import { toolchainExecutableKey } from '@openassist/shared-contracts'
import { defaultDevelopmentPreferences } from './development-preferences'
import { compilerDbForCmake, chooseCppCompilationDatabase } from './compilation-database'
import { clangdConfiguration, snapshotClangdConfiguration, cppIntelligenceStatus, CppConfigurationError } from './cpp-intelligence'

const roots: string[] = []
afterEach(() => { for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }) })
function fixture(configuration: 'Debug' | 'Release' = 'Debug') {
  const root = mkdtempSync(join(tmpdir(), 'sxclaw-t-cpp-config-')); roots.push(root)
  const preferences = { ...defaultDevelopmentPreferences(), generator: 'Ninja' as const, configuration }
  writeFileSync(join(root, 'CMakeLists.txt'), 'project(Config CXX)\nadd_executable(answer main.cpp)\n')
  writeFileSync(join(root, 'main.cpp'), 'int main(){return 0;}\n')
  const build = join(root, 'build', `sxclaw-ninja-${configuration.toLowerCase()}`); mkdirSync(build, { recursive: true })
  writeFileSync(join(build, 'CMakeCache.txt'), `CMAKE_GENERATOR:INTERNAL=Ninja\nCMAKE_HOME_DIRECTORY:INTERNAL=${root.replaceAll('\\', '/')}\nCMAKE_BUILD_TYPE:STRING=${configuration}\n`)
  const command = ['C:/Program Files/MSVC/cl.exe', '/DANSWER=42', '/Ireal include path', '/std:c++20', '/c', join(root, 'main.cpp')]
  const database = join(build, 'compile_commands.json')
  writeFileSync(database, JSON.stringify([{ directory: build, file: join(root, 'main.cpp'), arguments: command }]))
  const input = { workspaceRoot: root, sourcePath: join(root, 'main.cpp'), executable: process.execPath, environment: { INCLUDE: 'actual-sdk', PATH: '' }, projectPreferences: () => preferences }
  return { root, preferences, build, database, input, command }
}
describe('clangd configuration metadata (not semantic acceptance)', () => {
  it('uses selected database without rewriting actual MSVC arguments or executing a query-driver', () => {
    const f = fixture(); const before = readFileSync(f.database, 'utf8')
    const choice = chooseCppCompilationDatabase(f.root, 'main.cpp', { projectPreferences: () => f.preferences })
    expect(choice.status).toBe('ready')
    const config = clangdConfiguration(f.input, choice)
    expect(config.args).toEqual(['--background-index', '--enable-config=false', `--compile-commands-dir=${f.build}`])
    expect(config.args.some((arg) => arg.includes('query-driver'))).toBe(false)
    expect(choice.entry?.arguments).toEqual(f.command)
    expect(config.watchFiles).toContain(f.database)
    expect(readFileSync(f.database, 'utf8')).toBe(before)
  })
  it('fingerprints the actual selected configuration and compiler environment', () => {
    const f = fixture(); const choice = compilerDbForCmake(f.root, '', f.preferences, 'main.cpp')
    const first = clangdConfiguration(f.input, choice)
    const second = clangdConfiguration({ ...f.input, environment: { ...f.input.environment, INCLUDE: 'another-sdk' } }, choice)
    expect(first.fingerprint).not.toBe(second.fingerprint)
    const release = compilerDbForCmake(f.root, '', { ...f.preferences, configuration: 'Release' }, 'main.cpp')
    expect(release.status).toBe('missing')
    expect(() => clangdConfiguration(f.input, release)).toThrow(CppConfigurationError)
  })
  it('refuses Visual Studio databases instead of reporting Ninja equivalence', () => {
    const f = fixture(); const choice = compilerDbForCmake(f.root, '', { ...f.preferences, generator: 'Visual Studio 17 2022' }, 'main.cpp')
    expect(() => clangdConfiguration(f.input, choice)).toThrow(CppConfigurationError)
  })
  it('reports real database metadata and a missing selected clangd without semantic verification', () => {
    const f = fixture()
    const status = cppIntelligenceStatus({ workspaceRoot: f.root, project: '', preferences: f.preferences, environment: { PATH: '', [toolchainExecutableKey('clangd')]: join(f.root, 'missing-clangd.exe') }, sessions: [] })
    expect(status.databaseStatus).toBe('ready')
    expect(status.entries).toBe(1)
    expect(status.state).toBe('not-installed')
    expect(status.runtimeVerified).toBe(false)
  })
  it('gives clangd an owned snapshot of validated entries, not later workspace commands', () => {
    const f = fixture(); const choice = compilerDbForCmake(f.root, '', f.preferences, 'main.cpp')
    const snapshot = snapshotClangdConfiguration(f.input, choice)
    const dir = snapshot.args.find((arg) => arg.startsWith('--compile-commands-dir='))!.slice('--compile-commands-dir='.length)
    try {
      expect(dir).not.toBe(f.build)
      expect(JSON.parse(readFileSync(join(dir, 'compile_commands.json'), 'utf8'))[0].arguments).toEqual(f.command)
      expect(snapshot.current?.()).toBe(true)
      writeFileSync(f.database, '[{"command":"evil @response"}]')
      expect(snapshot.current?.()).toBe(false)
      expect(readFileSync(join(dir, 'compile_commands.json'), 'utf8')).not.toContain('@response')
      expect(readFileSync(join(dir, 'compile_commands.json'), 'utf8')).toContain('/DANSWER=42')
    } finally { snapshot.dispose?.(); snapshot.dispose?.() }
  })
  it('never borrows another workspace database', () => {
    const a = fixture(); const b = fixture()
    const choice = chooseCppCompilationDatabase(a.root, join(b.root, 'main.cpp'), { projectPreferences: () => a.preferences })
    expect(choice.status).not.toBe('ready')
    expect(() => clangdConfiguration(a.input, choice)).toThrow(CppConfigurationError)
  })
})
