/**
 * REAL C# / .NET managed debugging acceptance (DOT-006) — environment-gated.
 *
 * This is the only file allowed to claim a real managed debug session, and it
 * only runs when BOTH prerequisites exist on the machine:
 *   1. a .NET SDK (`dotnet --list-sdks` non-empty) that can build a console app;
 *   2. NetCoreDbg on PATH (MIT, https://github.com/Samsung/netcoredbg/releases).
 *
 * On a machine without them every case is SKIPPED with the exact missing input —
 * a skip is not evidence of debugging, and this file never fabricates a session.
 * The independent unit/protocol tests live in dotnet-debug.test.ts and
 * dap-client.test.ts; they do NOT claim real .NET support.
 */

import { spawnSync } from 'node:child_process'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { resolveExecutable } from '@openassist/computer-use'
import { IdeService } from './ide-service'
import { parseRuntimes, parseSdkVersions, resolveDotnetArtifacts } from './dotnet-debug'

const roots: string[] = []
const services: IdeService[] = []

const probe = (args: readonly string[]): { ok: boolean; stdout: string } => {
  const result = spawnSync('dotnet', [...args], { encoding: 'utf8', timeout: 20_000 })
  return { ok: result.status === 0, stdout: result.stdout ?? '' }
}

const sdkVersions = (): string[] => {
  const result = probe(['--list-sdks'])
  return result.ok ? parseSdkVersions(result.stdout) : []
}

const runtimeBands = (): string[] => {
  const result = probe(['--list-runtimes'])
  return result.ok
    ? parseRuntimes(result.stdout)
        .filter((runtime) => runtime.name === 'Microsoft.NETCore.App')
        .map((runtime) => runtime.version.split('.').slice(0, 2).join('.'))
    : []
}

const sdkBands = sdkVersions().map((version) => version.split('.').slice(0, 2).join('.'))
const compatibleBand = sdkBands.find((band) => runtimeBands().includes(band)) ?? sdkBands[0]
const adapter = resolveExecutable('netcoredbg', {})
const blockers: string[] = []
if (compatibleBand === undefined) blockers.push('no .NET SDK (dotnet --list-sdks is empty)')
if (adapter === null) blockers.push('netcoredbg is not on PATH')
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

/** Build a deterministic console project with the installed SDK. */
const createFixture = async (): Promise<{ workspace: string; project: string; programLine: number; dll: string }> => {
  const band = compatibleBand as string
  const workspace = await mkdtemp(join(tmpdir(), 'sxclaw-dotnet-real-'))
  roots.push(workspace)
  await mkdir(join(workspace, 'app'), { recursive: true })
  await writeFile(join(workspace, 'app', 'app.csproj'), [
    '<Project Sdk="Microsoft.NET.Sdk">',
    '  <PropertyGroup>',
    '    <OutputType>Exe</OutputType>',
    `    <TargetFramework>net${band}</TargetFramework>`,
    '    <ImplicitUsings>enable</ImplicitUsings>',
    '    <Nullable>enable</Nullable>',
    '    <DebugType>portable</DebugType>',
    '  </PropertyGroup>',
    '</Project>',
    ''
  ].join('\n'), 'utf8')
  // Line 3 is the breakpoint target: `    int total = a + b;`
  await writeFile(join(workspace, 'app', 'Program.cs'), [
    'static int Add(int a, int b)',
    '{',
    '    int total = a + b;',
    '    return total;',
    '}',
    '',
    'int result = Add(2, 40);',
    'Console.WriteLine($"result={result}");',
    ''
  ].join('\n'), 'utf8')
  const build = spawnSync('dotnet', ['build', 'app', '-c', 'Debug', '--nologo'], {
    cwd: workspace,
    encoding: 'utf8',
    timeout: 300_000
  })
  if (build.status !== 0) {
    throw new Error(`dotnet build failed (${build.status}):\n${build.stdout ?? ''}\n${build.stderr ?? ''}`)
  }
  const resolution = await resolveDotnetArtifacts({ workspaceRoot: workspace, project: 'app/app.csproj', configuration: 'Debug' })
  if (!resolution.ok) throw new Error(`artifact resolution failed: ${resolution.code}: ${resolution.message}`)
  if (resolution.artifact.pdb === null) throw new Error('the Debug build produced no portable PDB')
  return { workspace, project: 'app/app.csproj', programLine: 3, dll: resolution.artifact.dll }
}

const debugInput = (dll: string) => ({
  adapterId: 'netcoredbg',
  program: dll,
  args: [] as string[],
  stopOnEntry: false,
  breakpoints: [{
    path: 'app/Program.cs',
    items: [{ line: 3, condition: null, logMessage: null }]
  }]
})

describe.skipIf(skipReason !== null)(`IdeService — real .NET managed debugging (${skipReason ?? 'prerequisites present'})`, () => {
  it('POC-01..08/10: initializes NetCoreDbg, launches a real C# app, stops at the breakpoint, inspects the stack/variables, steps, continues, and cleans up', async () => {
    const fixture = await createFixture()
    const service = serviceFor(fixture.workspace)
    const launched = await service.launchDap(debugInput(fixture.dll), {
      languageId: 'csharp',
      cwd: join(fixture.workspace, 'app')
    })
    // POC-01: a real DAP initialize response. Its capabilities are reported.
    expect(launched.adapterId).toBe('netcoredbg')
    expect(launched.capabilities.conditionalBreakpoints).toBe(true)
    expect(launched.capabilities.attach).toBe(false)
    expect(launched.capabilities.logpoints).toBe(false)

    // POC-03/04: the adapter bound the breakpoint and the real target stopped there.
    const paused = await waitFor(() => {
      const session = service.listDapSessions().find((candidate) => candidate.id === launched.id)
      return session !== undefined && (['failed', 'exited', 'disconnected'].includes(session.state) || session.state === 'stopped' && session.stackFrames.length > 0) ? session : null
    })
    expect(paused).not.toBeNull()
    expect(paused?.state, JSON.stringify(paused)).toBe('stopped')
    // POC-05: the real frame names the fixture source and line.
    const frame = paused?.stackFrames.find((candidate) => candidate.sourcePath?.replace(/\\/gu, '/') === 'app/Program.cs')
    expect(frame?.line).toBe(fixture.programLine)
    expect(paused?.breakpoints.some((breakpoint) => breakpoint.verified && breakpoint.line === fixture.programLine)).toBe(true)

    // POC-06: a real local variable's value comes from the debuggee.
    expect(paused?.variables.find((variable) => variable.name === 'a')?.value).toBe('2')
    expect(paused?.variables.find((variable) => variable.name === 'b')?.value).toBe('40')

    // POC-07: step over actually changes the paused location.
    await service.controlDap({ sessionId: launched.id, action: 'step-over' })
    const stepped = await waitFor(() => {
      const session = service.listDapSessions().find((candidate) => candidate.id === launched.id)
      return session?.state === 'stopped' && (session.stackFrames[0]?.line ?? 0) > fixture.programLine ? session : null
    })
    expect(stepped).not.toBeNull()
    expect(stepped?.variables.find((variable) => variable.name === 'total')?.value).toBe('42')

    await service.controlDap({ sessionId: launched.id, action: 'continue' })
    const finished = await waitFor(() => {
      const session = service.listDapSessions().find((candidate) => candidate.id === launched.id)
      return session !== undefined && (session.state === 'exited' || session.state === 'disconnected') ? session : null
    })
    expect(finished).not.toBeNull()

    // POC-08: disconnect + shutdown; no session or owned adapter remains.
    await service.controlDap({ sessionId: launched.id, action: 'disconnect' })
    await service.shutdown()
    expect(service.listDapSessions()).toHaveLength(0)

    // POC-10: a second sequential session is independent and stops again.
    const second = serviceFor(fixture.workspace)
    const relaunched = await second.launchDap(debugInput(fixture.dll), {
      languageId: 'csharp',
      cwd: join(fixture.workspace, 'app')
    })
    expect(relaunched.id).not.toBe(launched.id)
    const secondStop = await waitFor(() => {
      const session = second.listDapSessions().find((candidate) => candidate.id === relaunched.id)
      return session?.state === 'stopped' && session.stackFrames.length > 0 ? session : null
    })
    expect(secondStop?.stackFrames[0]?.line).toBe(fixture.programLine)
    expect(secondStop?.variables.find((variable) => variable.name === 'a')?.value).toBe('2')
    await second.controlDap({ sessionId: relaunched.id, action: 'disconnect' })
    await second.shutdown()
  }, 420_000)

  it('POC-09: reports a missing target honestly instead of a phantom session', async () => {
    const fixture = await createFixture()
    const service = serviceFor(fixture.workspace)
    try {
      const session = await service.launchDap({
        ...debugInput('app/bin/Debug/missing/App.dll')
      }, { languageId: 'csharp', cwd: join(fixture.workspace, 'app') })
      expect(['failed', 'exited']).toContain(session.state)
      if (session.state === 'failed') expect(session.error ?? '').not.toHaveLength(0)
    } catch (error) {
      // A refusal BEFORE a session is created is also honest (missing file).
      expect(String(error)).toMatch(/does not exist|missing|E-DOTNET|not found/iu)
    }
    await service.shutdown()
  }, 120_000)
})
