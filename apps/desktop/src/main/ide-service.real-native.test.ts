/**
 * REAL C/C++ native debugging acceptance (CPP-005) — environment-gated.
 *
 * Runs only when a C/C++ compiler, CMake and a DAP-capable native debugger are
 * all present (LLDB-DAP preferred, GDB 14+ fallback). Otherwise every case is
 * SKIPPED with the exact missing tools; a skip is not evidence of debugging.
 * The integration/refusal tests live in native-debug.test.ts, stdio-dap.test.ts
 * and the Playwright suite.
 */

import { spawnSync } from 'node:child_process'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { resolveExecutable } from '@openassist/computer-use'
import { IdeService } from './ide-service'
import { gdbDapSupported, resolveNativeArtifact } from './native-debug'

const roots: string[] = []
const services: IdeService[] = []

const tool = (command: string): string | null => resolveExecutable(command, {})
const versionText = (path: string): string => {
  const result = spawnSync(path, ['--version'], { encoding: 'utf8', timeout: 20_000 })
  return result.status === 0 ? result.stdout ?? '' : ''
}

const compilers = ['cl', 'g++', 'gcc', 'clang++', 'clang'].flatMap((id) => {
  const path = tool(id)
  return path === null ? [] : [{ id, path }]
})
const cmake = tool('cmake')
const lldbDap = tool('lldb-dap')
const gdb = tool('gdb')
const gdbSupportsDap = gdb !== null && gdbDapSupported(versionText(gdb))
const adapterId = lldbDap !== null ? 'lldb-dap' : gdbSupportsDap ? 'gdb' : null

const blockers: string[] = []
if (compilers.length === 0) blockers.push('no C/C++ compiler on PATH (MSVC C++ workload, MinGW or Clang)')
if (cmake === null) blockers.push('cmake is not on PATH')
if (adapterId === null) blockers.push('no lldb-dap and no GDB 14+ on PATH')
const skipReason = blockers.length === 0 ? null : blockers.join('; ')

afterEach(async () => {
  for (const service of services.splice(0)) await service.shutdown().catch(() => undefined)
  for (const root of roots.splice(0)) await rm(root, { recursive: true, force: true }).catch(() => undefined)
})

const waitFor = async <T>(read: () => T | null, timeoutMs = 60_000, stepMs = 50): Promise<T | null> => {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    const value = read()
    if (value !== null) return value
    await new Promise((resolve) => setTimeout(resolve, stepMs))
  }
  return null
}

const serviceFor = (root: string): IdeService => {
  const service = new IdeService({
    getWorkspaceRoot: () => root,
    getWorkspaceTrust: () => 'trusted',
    onEvent: () => undefined
  })
  services.push(service)
  return service
}

const run = (args: readonly string[], cwd: string): void => {
  const result = spawnSync(args[0] as string, [...args.slice(1)], { cwd, encoding: 'utf8', timeout: 300_000 })
  if (result.status !== 0) {
    throw new Error(`${args.join(' ')} failed (${result.status}):\n${result.stdout ?? ''}\n${result.stderr ?? ''}`)
  }
}

const createFixture = async (): Promise<{ workspace: string; executable: string }> => {
  const workspace = await mkdtemp(join(tmpdir(), 'sxclaw-native-real-'))
  roots.push(workspace)
  await mkdir(join(workspace, 'build'), { recursive: true })
  await writeFile(join(workspace, 'CMakeLists.txt'), [
    'cmake_minimum_required(VERSION 3.20)',
    'project(native_app CXX)',
    'set(CMAKE_BUILD_TYPE Debug)',
    'add_executable(app main.cpp)',
    ''
  ].join('\n'), 'utf8')
  // Line 3 is the breakpoint target: `    int total = a + b;`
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
  run([cmake as string, '-S', '.', '-B', 'build', '-DCMAKE_BUILD_TYPE=Debug'], workspace)
  run([cmake as string, '--build', 'build', '--config', 'Debug'], workspace)
  const resolution = await resolveNativeArtifact({ workspaceRoot: workspace, project: '' })
  if (!resolution.ok) throw new Error(`artifact resolution failed: ${resolution.code}: ${resolution.message}`)
  return { workspace, executable: resolution.artifact.executable }
}

const debugInput = (executable: string) => ({
  adapterId: adapterId as string,
  program: executable,
  args: [] as string[],
  stopOnEntry: false,
  breakpoints: [{
    path: 'main.cpp',
    items: [{ line: 3, condition: null, logMessage: null }]
  }]
})

describe.skipIf(skipReason !== null)(`IdeService — real C/C++ native debugging (${skipReason ?? 'prerequisites present'})`, () => {
  it('launches the native target, stops on a real breakpoint, inspects stack/variables, steps, continues and cleans up', async () => {
    const fixture = await createFixture()
    const service = serviceFor(fixture.workspace)
    const launched = await service.launchDap(debugInput(fixture.executable), {
      languageId: 'cpp',
      cwd: fixture.workspace
    })
    expect(launched.adapterId).toBe(adapterId)

    const paused = await waitFor(() => {
      const session = service.listDapSessions().find((candidate) => candidate.id === launched.id)
      return session?.state === 'stopped' && session.stackFrames.length > 0 ? session : null
    })
    expect(paused).not.toBeNull()
    const frame = paused?.stackFrames.find((candidate) => candidate.sourcePath?.replace(/\\/gu, '/').split('/').at(-1) === 'main.cpp')
    expect(frame?.line).toBe(3)
    expect(paused?.breakpoints.some((breakpoint) => breakpoint.verified && breakpoint.line === 3)).toBe(true)

    const a = paused?.variables.find((variable) => variable.name === 'a')
    const b = paused?.variables.find((variable) => variable.name === 'b')
    expect(a?.value).toMatch(/^2$/u)
    expect(b?.value).toMatch(/^40$/u)

    await service.controlDap({ sessionId: launched.id, action: 'step-over' })
    const stepped = await waitFor(() => {
      const session = service.listDapSessions().find((candidate) => candidate.id === launched.id)
      return session?.state === 'stopped' && (session.stackFrames[0]?.line ?? 0) > 3 ? session : null
    })
    expect(stepped).not.toBeNull()
    const locals = await service.selectFrame({ sessionId: launched.id, frameId: stepped!.stackFrames[0]!.id,
      variablesReference: stepped!.scopes.find(scope => /local/iu.test(scope.name))!.variablesReference })
    expect(locals.variables.find((variable) => variable.name === 'total')?.value).toMatch(/^42$/u)

    await service.controlDap({ sessionId: launched.id, action: 'continue' })
    const finished = await waitFor(() => {
      const session = service.listDapSessions().find((candidate) => candidate.id === launched.id)
      return session !== undefined && (session.state === 'exited' || session.state === 'disconnected') ? session : null
    })
    expect(finished).not.toBeNull()

    await service.controlDap({ sessionId: launched.id, action: 'disconnect' })
    await service.shutdown()
    expect(service.listDapSessions()).toHaveLength(0)
  }, 420_000)

  it('runs a second independent session and refuses a missing executable honestly', async () => {
    const fixture = await createFixture()
    const first = serviceFor(fixture.workspace)
    const relaunched = await first.launchDap(debugInput(fixture.executable), {
      languageId: 'cpp',
      cwd: fixture.workspace
    })
    const stopped = await waitFor(() => {
      const session = first.listDapSessions().find((candidate) => candidate.id === relaunched.id)
      return session?.state === 'stopped' && session.stackFrames.length > 0 ? session : null
    })
    expect(stopped?.variables.find((variable) => variable.name === 'a')?.value).toMatch(/^2$/u)
    await first.controlDap({ sessionId: relaunched.id, action: 'step-over' })
    const calculated = await waitFor(() => first.listDapSessions().find((session) => session.id === relaunched.id && session.state === 'stopped' && (session.stackFrames[0]?.line ?? 0) > 3) ?? null)
    const locals = await first.selectFrame({ sessionId: relaunched.id, frameId: calculated!.stackFrames[0]!.id,
      variablesReference: calculated!.scopes.find(scope => /local/iu.test(scope.name))!.variablesReference })
    expect(locals.variables.find((variable) => variable.name === 'total')?.value).toMatch(/^42$/u)
    await first.controlDap({ sessionId: relaunched.id, action: 'disconnect' })
    await first.shutdown()

    const second = serviceFor(fixture.workspace)
    try {
      const missing = await second.launchDap({
        ...debugInput('build/does-not-exist/app'),
        adapterId: adapterId as string
      }, { languageId: 'cpp', cwd: fixture.workspace })
      expect(['failed', 'exited']).toContain(missing.state)
      if (missing.state === 'failed') expect(missing.error ?? '').not.toHaveLength(0)
    } catch (error) {
      expect(String(error)).toMatch(/does not exist|missing|not found|E-NATIVE|ENOENT/iu)
    }
    await second.shutdown()
  }, 180_000)
})
