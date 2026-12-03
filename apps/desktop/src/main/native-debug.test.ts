/**
 * C/C++ native-debugging foundation tests (CPP-005).
 *
 * These run on ANY machine: toolchain/adapter probing with versions, CMake
 * project/target discovery, executable + symbol-indicator resolution with
 * missing/ambiguous/stale refusals, build-task matching and the exact
 * LLDB-DAP/GDB launch payloads. The REAL native session is a separate,
 * environment-gated test and is NOT proven here.
 */

import { chmodSync, mkdirSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { NativeAdapterProbe } from './native-adapter-probe'
import type { CodeTask } from '@openassist/shared-contracts'
import { findServerSpec } from '@openassist/computer-use'
import {
  discoverNativeProjects,
  findNativeBuildTask,
  gdbDapSupported,
  nativeLaunchConfig,
  nativeLogpointLines,
  normalizeProjectDirectory,
  parseCmakeLists,
  parseVersion,
  probeNativeEnvironment,
  readNativeProjects,
  resolveNativeArtifact
} from './native-debug'

const roots: string[] = []
const EXE = process.platform === 'win32' ? '.exe' : ''

const workspace = (): string => {
  const root = mkdtempSync(join(tmpdir(), 'sxclaw-native-'))
  roots.push(root)
  return root
}

const write = (root: string, relativePath: string, content = ''): string => {
  const absolute = join(root, ...relativePath.split('/'))
  mkdirSync(join(absolute, '..'), { recursive: true })
  writeFileSync(absolute, content)
  return absolute
}

const writeExecutable = (root: string, relativePath: string, content = 'MZ'): string => {
  const absolute = write(root, relativePath, content)
  if (process.platform !== 'win32') chmodSync(absolute, 0o755)
  return absolute
}

afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true })
})

const cmake = (body: string): string => `cmake_minimum_required(VERSION 3.20)\n${body}\n`

const task = (overrides: Partial<CodeTask> & Pick<CodeTask, 'id' | 'argv'>): CodeTask => ({
  label: overrides.id,
  commandPreview: overrides.argv.join(' '),
  source: 'cmake',
  ...overrides
})

describe('version parsing and GDB DAP prerequisites (not runtime support)', () => {
  it('parses a version banner', () => {
    expect(parseVersion('GNU gdb (GDB) 14.2\nCopyright ...')).toEqual({ major: 14, minor: 2, raw: '14.2' })
    expect(parseVersion('LLDB DAP 18.1.8')?.raw).toBe('18.1.8')
    expect(parseVersion('no digits here')).toBeNull()
  })

  it('only treats GDB 14+ as satisfying the version prerequisite', () => {
    expect(gdbDapSupported('GNU gdb (GDB) 13.2')).toBe(false)
    expect(gdbDapSupported('GNU gdb (GDB) 14.1')).toBe(true)
    expect(gdbDapSupported('GNU gdb (GDB) 15.0.50.20240403-git')).toBe(true)
    expect(gdbDapSupported('')).toBe(false)
  })
})

describe('CMake parsing', () => {
  it('reads the project name and executable targets, ignoring comments and variables', () => {
    const parsed = parseCmakeLists(cmake([
      'project( demo LANGUAGES CXX )',
      '# add_executable(commented ignored.cpp)',
      'add_executable(app main.cpp)',
      'add_executable("tool" tool.cpp)',
      'add_executable(${dynamic} nope.cpp)',
      'add_executable(app duplicate.cpp)'
    ].join('\n')))
    expect(parsed).toEqual({ name: 'demo', targets: ['app', 'tool'] })
  })

  it('handles a WIN32 add_executable and no targets', () => {
    expect(parseCmakeLists('project(x)\nadd_executable(gui WIN32 gui.cpp)').targets).toEqual(['gui'])
    expect(parseCmakeLists('project(lib)\nadd_library(only STATIC a.cpp)').targets).toEqual([])
  })
})

describe('workspace path rules', () => {
  it('accepts the root and nested directories, refusing absolute/escaping paths', () => {
    expect(normalizeProjectDirectory('')).toBe('')
    expect(normalizeProjectDirectory('.')).toBe('')
    expect(normalizeProjectDirectory('./src')).toBe('src')
    expect(normalizeProjectDirectory('src\\app')).toBe('src/app')
    expect(normalizeProjectDirectory('C:\\work\\app')).toBeNull()
    expect(normalizeProjectDirectory('/work/app')).toBeNull()
    expect(normalizeProjectDirectory('../app')).toBeNull()
    expect(normalizeProjectDirectory('src/../app')).toBeNull()
    expect(normalizeProjectDirectory('src//app')).toBeNull()
  })
})

describe('native project discovery', () => {
  it('finds root and nested CMake projects with targets and configured state', async () => {
    const root = workspace()
    write(root, 'CMakeLists.txt', cmake('project(root)\nadd_executable(rootapp main.cpp)'))
    write(root, 'build/CMakeCache.txt', '# cache')
    write(root, 'src/lib/CMakeLists.txt', cmake('project(lib)\nadd_executable(libapp lib.cpp)'))
    write(root, 'node_modules/evil/CMakeLists.txt', 'project(evil)')
    write(root, 'build/deep/CMakeLists.txt', 'project(hidden)')
    expect(discoverNativeProjects(root)).toEqual(['', 'src/lib'])
    const projects = await readNativeProjects(root)
    expect(projects).toEqual([
      { path: '', name: 'root', targets: ['rootapp'], configured: true },
      { path: 'src/lib', name: 'lib', targets: ['libapp'], configured: false }
    ])
  })
})

describe('resolveNativeArtifact', () => {
  it('requires exactly one target', async () => {
    const root = workspace()
    await expect(resolveNativeArtifact({ workspaceRoot: root, project: '', executable: 'a.exe' }))
      .resolves.toMatchObject({ ok: false, code: 'E-NATIVE-INVALID' })
    await expect(resolveNativeArtifact({ workspaceRoot: root }))
      .resolves.toMatchObject({ ok: false, code: 'E-NATIVE-INVALID' })
  })

  it('validates an explicit executable and detects a sibling PDB', async () => {
    const root = workspace()
    writeExecutable(root, `bin/app${EXE}`, 'MZ')
    write(root, 'bin/app.pdb', 'PDB')
    const resolution = await resolveNativeArtifact({ workspaceRoot: root, executable: `bin/app${EXE}` })
    expect(resolution).toMatchObject({
      ok: true,
      artifact: {
        executable: `bin/app${EXE}`,
        projectDirectory: 'bin',
        symbols: process.platform === 'win32' ? 'pdb' : 'unknown',
        stale: false
      }
    })
    if (resolution.ok && process.platform === 'win32') expect(resolution.artifact.pdb).toBe('bin/app.pdb')
  })

  it('detects a DWARF indication inside the image and reports unknown otherwise', async () => {
    const root = workspace()
    writeExecutable(root, `bin/dwarf${EXE}`, 'MZ....debug_info....debug_line....')
    writeExecutable(root, `bin/plain${EXE}`, 'MZ no symbols here')
    await expect(resolveNativeArtifact({ workspaceRoot: root, executable: `bin/dwarf${EXE}` }))
      .resolves.toMatchObject({ ok: true, artifact: { symbols: 'dwarf' } })
    await expect(resolveNativeArtifact({ workspaceRoot: root, executable: `bin/plain${EXE}` }))
      .resolves.toMatchObject({ ok: true, artifact: { symbols: 'unknown' } })
  })

  it('refuses a missing, non-executable or wrong-extension executable', async () => {
    const root = workspace()
    write(root, 'bin/empty.exe', '')
    await expect(resolveNativeArtifact({ workspaceRoot: root, executable: 'bin/missing.exe' }))
      .resolves.toMatchObject({ ok: false, code: 'E-NATIVE-NO-BUILD' })
    await expect(resolveNativeArtifact({ workspaceRoot: root, executable: 'bin/empty.exe' }))
      .resolves.toMatchObject({ ok: false, code: 'E-NATIVE-INVALID' })
    if (process.platform === 'win32') {
      write(root, 'bin/notexe.dll', 'MZ')
      await expect(resolveNativeArtifact({ workspaceRoot: root, executable: 'bin/notexe.dll' }))
        .resolves.toMatchObject({ ok: false, code: 'E-NATIVE-INVALID' })
    }
  })

  it('refuses a project without CMakeLists.txt, without targets, or with an unknown explicit target', async () => {
    const root = workspace()
    await expect(resolveNativeArtifact({ workspaceRoot: root, project: 'missing' }))
      .resolves.toMatchObject({ ok: false, code: 'E-NATIVE-PROJECT' })
    write(root, 'lib/CMakeLists.txt', 'project(lib)\nadd_library(x STATIC x.cpp)')
    await expect(resolveNativeArtifact({ workspaceRoot: root, project: 'lib' }))
      .resolves.toMatchObject({ ok: false, code: 'E-NATIVE-PROJECT' })
    write(root, 'app/CMakeLists.txt', cmake('project(app)\nadd_executable(app main.cpp)'))
    await expect(resolveNativeArtifact({ workspaceRoot: root, project: 'app', target: 'nope' }))
      .resolves.toMatchObject({ ok: false, code: 'E-NATIVE-TARGET' })
  })

  it('finds the built target under build/, reports staleness, and refuses ambiguity', async () => {
    const root = workspace()
    write(root, 'app/CMakeLists.txt', cmake('project(app)\nadd_executable(app main.cpp)\nadd_executable(tool tool.cpp)'))
    write(root, 'app/main.cpp', 'int main(){}')
    writeExecutable(root, `app/build/app${EXE}`, 'MZ .debug_info')
    writeExecutable(root, `app/build/tool${EXE}`, 'MZ .debug_info')
    // With two targets and two binaries, no explicit target is ambiguous.
    await expect(resolveNativeArtifact({ workspaceRoot: root, project: 'app' }))
      .resolves.toMatchObject({ ok: false, code: 'E-NATIVE-AMBIGUOUS' })
    // Selecting one target resolves it.
    const selected = await resolveNativeArtifact({ workspaceRoot: root, project: 'app', target: 'app' })
    expect(selected).toMatchObject({ ok: true, artifact: { executable: `app/build/app${EXE}`, symbols: 'dwarf', stale: false } })
    // A newer source marks the binary stale.
    const future = new Date(Date.now() + 5_000)
    utimesSync(join(root, 'app', 'main.cpp'), future, future)
    await expect(resolveNativeArtifact({ workspaceRoot: root, project: 'app', target: 'app' }))
      .resolves.toMatchObject({ ok: true, artifact: { stale: true } })
  })

  it('reports a missing build with the folders it searched', async () => {
    const root = workspace()
    write(root, 'app/CMakeLists.txt', cmake('project(app)\nadd_executable(app main.cpp)'))
    const resolution = await resolveNativeArtifact({ workspaceRoot: root, project: 'app' })
    expect(resolution.ok).toBe(false)
    if (resolution.ok) return
    expect(resolution.code).toBe('E-NATIVE-NO-BUILD')
    expect(resolution.message).toContain('app/build')
    expect(resolution.message).toContain('app')
  })
})

describe('build task and launch contract', () => {
  it('matches the cmake build task for the project directory only', () => {
    const tasks: CodeTask[] = [
      task({ id: 'cmake:build', argv: ['cmake', '--build', 'build'] }),
      task({ id: 'cmake:build@src/app', argv: ['cmake', '--build', 'build'], cwd: 'src/app' }),
      task({ id: 'cmake:configure', argv: ['cmake', '-S', '.', '-B', 'build'] })
    ]
    expect(findNativeBuildTask(tasks, '')?.id).toBe('cmake:build')
    expect(findNativeBuildTask(tasks, 'src/app')?.id).toBe('cmake:build@src/app')
    expect(findNativeBuildTask(tasks, 'other')).toBeNull()
    expect(findNativeBuildTask(tasks, '../app')).toBeNull()
  })

  it('forwards explicit native debuggee environment without changing argv', () => {
    const input = { program: 'build/app.exe', args: ['a b'], cwd: 'C:/work', stopOnEntry: false, env: { PATH: 'C:/runtime', MODE: 'debug=1', EMPTY: '', UNICODE: '项目' } }
    expect(nativeLaunchConfig('lldb-dap', input)).toMatchObject({ args: ['a b'], env: ['PATH=C:/runtime', 'MODE=debug=1', 'EMPTY=', 'UNICODE=项目'] })
    const gdb = nativeLaunchConfig('gdb', input)
    expect(gdb).toMatchObject({ args: ['a b'], env: input.env, stopAtBeginningOfMainSubprogram: false })
    expect(gdb).not.toHaveProperty('stopOnEntry')
    expect(gdb?.env).not.toBe(input.env)
    expect(input.env.MODE).toBe('debug=1')
  })

  it('names native logpoints instead of silently ignoring them', () => {
    expect(nativeLogpointLines([
      { path: 'a.cpp', items: [{ line: 4, logMessage: null }, { line: 9, logMessage: 'x={x}' }] }
    ])).toEqual(['a.cpp:9'])
  })

  it('builds the exact launch config for LLDB-DAP and GDB', () => {
    const input = { program: 'build/app.exe', args: ['--one'], cwd: 'C:/work/app', stopOnEntry: true }
    expect(nativeLaunchConfig('lldb-dap', input)).toEqual({
      program: 'build/app.exe',
      args: ['--one'],
      cwd: 'C:/work/app',
      stopOnEntry: true
    })
    expect(nativeLaunchConfig('gdb', input)).toEqual({
      program: 'build/app.exe',
      args: ['--one'],
      cwd: 'C:/work/app',
      stopAtBeginningOfMainSubprogram: true
    })
    expect(nativeLaunchConfig('netcoredbg', input)).toBeNull()
  })
})

describe('native adapter registry entries (static contract only)', () => {
  it('registers both adapters over stdio with versioned baseline arguments', () => {
    const lldb = findServerSpec('lldb-dap')
    expect(lldb).toMatchObject({ kind: 'dap', languages: ['c', 'cpp'], transport: 'stdio', dapAdapterId: 'lldb-dap', args: [] })
    expect(lldb).not.toHaveProperty('tcpArgs')
    const gdb = findServerSpec('gdb')
    expect(gdb).toMatchObject({ kind: 'dap', languages: ['c', 'cpp'], transport: 'stdio', command: 'gdb', dapAdapterId: 'gdb' })
    expect(gdb?.args).toEqual(['--interpreter=dap', '-nx', '-nh', '--quiet'])
  })
})

describe('probeNativeEnvironment (injected discovery/protocol results, no native runtime)', () => {
  const accepted = (adapterId: 'lldb-dap' | 'gdb', path: string, overrides: Partial<NativeAdapterProbe> = {}): NativeAdapterProbe => ({
    adapterId, path, identityValid: true, version: '18.1.8', architecture: 'x64', transport: 'stdio', transportVerified: true,
    supportsConfigurationDone: true, code: null, note: 'Protocol fake; real-target acceptance is unverified.', ...overrides
  })
  const env = (available: Record<string, string>, versions: Record<string, string>) => {
    const resolve = (command: string): string | null => available[command] ?? null
    const run = async (_file: string, args: readonly string[]) => {
      const text = versions[`${_file} ${args[0] ?? ''}`.trim()]
      return text === undefined
        ? { stdout: '', stderr: '', exitCode: 1 }
        : { stdout: text, stderr: '', exitCode: 0 }
    }
    return { resolve, run }
  }

  it('reports nothing usable for an empty fake discovery result', async () => {
    const probe = env({}, {})
    await expect(probeNativeEnvironment(probe)).resolves.toMatchObject({
      compilers: [],
      buildSystems: [],
      adapters: [],
      recommendedAdapterId: null
    })
  })

  it('requires injected validation and accepts LLDB help identity with a null version', async () => {
    const probe = env(
      { gdb: 'C:\\gdb.exe', 'lldb-dap': 'C:\\lldb-dap.exe', 'g++': 'C:\\g++.exe', cmake: 'C:\\cmake.exe' },
      {
        'C:\\gdb.exe --version': 'GNU gdb (GDB) 13.2',
        'C:\\lldb-dap.exe --version': 'lldb-dap version 18.1.8',
        'C:\\g++.exe --version': 'g++ (MinGW) 13.2.0',
        'C:\\cmake.exe --version': 'cmake version 3.29.0'
      }
    )
    const validateAdapter = vi.fn(async (id: 'lldb-dap' | 'gdb', path: string) => accepted(id, path, id === 'gdb'
      ? { version: '13.2', transportVerified: false, code: 'E-NATIVE-ADAPTER-VERSION' }
      : { version: null }))
    const environment = await probeNativeEnvironment({ ...probe, validateAdapter })
    expect(environment.recommendedAdapterId).toBe('lldb-dap')
    expect(validateAdapter).toHaveBeenCalledTimes(2)
    expect(environment.adapters.find((adapter) => adapter.id === 'gdb')?.dapSupported).toBe(false)
    expect(environment.adapters.find((adapter) => adapter.id === 'lldb-dap')).toMatchObject({ version: null, readiness: 'candidate', acceptance: 'unverified', capabilities: { launch: true, breakpoints: 'unverified' } })
    expect(environment.compilers[0]).toMatchObject({ id: 'g++', version: '13.2.0' })
    expect(environment.buildSystems[0]).toMatchObject({ id: 'cmake', version: '3.29.0' })
  })

  it('does not recommend GDB 14+ from a version banner without the validator', async () => {
    const probe = env({ gdb: 'C:\\gdb.exe' }, { 'C:\\gdb.exe --version': 'GNU gdb (GDB) 14.2' })
    const environment = await probeNativeEnvironment(probe)
    expect(environment.recommendedAdapterId).toBeNull()
    expect(environment.adapters[0]).toMatchObject({ dapSupported: false, readiness: 'candidate', acceptance: 'unverified', capabilities: { launch: false } })
    expect(environment.adapters[0]?.compatibilityNote).toContain('Discovery only')
  })

  it('recommends a transport-validated GDB candidate without claiming target acceptance', async () => {
    const probe = env({ gdb: 'C:\\gdb.exe' }, {})
    const run = vi.fn(probe.run)
    const environment = await probeNativeEnvironment({ ...probe, run, validateAdapter: async (id, path) => accepted(id, path, { version: '14.2' }) })
    expect(run).not.toHaveBeenCalled()
    expect(environment.recommendedAdapterId).toBe('gdb')
    expect(environment.adapters[0]).toMatchObject({ dapSupported: true, acceptance: 'unverified', readiness: 'candidate', capabilities: { launch: true, attach: false, variables: 'unverified' } })
  })

  it.each([
    { identityValid: false, transportVerified: true },
    { transportVerified: false },
    { code: 'E-NATIVE-PROBE-CLEANUP' },
    { adapterId: 'lldb-dap' as const }
  ])('refuses an unsuccessful or mismatched validator result %j', async (overrides) => {
    const probe = env({ gdb: 'C:\\gdb.exe' }, {})
    const environment = await probeNativeEnvironment({ ...probe, validateAdapter: async (id, path) => accepted(id, path, overrides) })
    expect(environment.recommendedAdapterId).toBeNull()
    expect(environment.adapters[0]).toMatchObject({ dapSupported: false, readiness: 'incompatible', capabilities: { launch: false } })
  })

  it('contains validator exceptions without exposing diagnostics or using a version fallback', async () => {
    const probe = env({ gdb: 'C:\\gdb.exe' }, { 'C:\\gdb.exe --version': 'GNU gdb (GDB) 14.2' })
    const run = vi.fn(probe.run)
    const environment = await probeNativeEnvironment({ ...probe, run, validateAdapter: async () => { throw new Error('PRIVATE_CREDENTIAL') } })
    expect(run).not.toHaveBeenCalled()
    expect(environment.recommendedAdapterId).toBeNull()
    expect(JSON.stringify(environment)).not.toContain('PRIVATE_CREDENTIAL')
  })
})
