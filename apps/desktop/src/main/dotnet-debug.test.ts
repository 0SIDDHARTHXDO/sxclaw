/**
 * .NET managed-debugging foundation tests (DOT-006).
 *
 * These run on ANY machine: they cover the parts that do not need an SDK or a
 * managed adapter — project parsing, project discovery, artifact/PDB resolution,
 * staleness, build-task matching, the NetCoreDbg launch contract and the
 * environment probe. The REAL C# debug session is a separate, environment-gated
 * test and is NOT proven here.
 */

import { mkdirSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import type { CodeTask } from '@openassist/shared-contracts'
import { findServerSpec, resolveExecutable } from '@openassist/computer-use'
import {
  buildOutputLines,
  discoverDotnetProjects,
  frameworkPreview,
  findDotnetBuildTask,
  logpointBreakpoints,
  netcoredbgLaunchConfig,
  normalizeWorkspaceRelative,
  parseDotnetProject,
  parseRuntimes,
  parseSdkVersions,
  probeDotnetEnvironment,
  readDotnetProjects,
  resolveDotnetArtifacts
} from './dotnet-debug'

const roots: string[] = []

const temporaryWorkspace = (): string => {
  const root = mkdtempSync(join(tmpdir(), 'sxclaw-dotnet-'))
  roots.push(root)
  return root
}

const write = (root: string, relativePath: string, content = ''): void => {
  const absolute = join(root, ...relativePath.split('/'))
  mkdirSync(join(absolute, '..'), { recursive: true })
  writeFileSync(absolute, content)
}

afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true })
})

const csproj = (properties: string): string => `<Project Sdk="Microsoft.NET.Sdk">\n  <PropertyGroup>\n${properties}\n  </PropertyGroup>\n</Project>\n`

const task = (overrides: Partial<CodeTask> & Pick<CodeTask, 'id' | 'argv'>): CodeTask => ({
  label: overrides.id,
  commandPreview: overrides.argv.join(' '),
  source: 'dotnet',
  ...overrides
})

describe('parseDotnetProject', () => {
  it('reads the framework, assembly name and output type (comments excluded)', () => {
    const info = parseDotnetProject(csproj(`
      <!-- <TargetFramework>net4.8</TargetFramework> -->
      <TargetFramework>net9.0</TargetFramework>
      <AssemblyName>Contoso.App</AssemblyName>
      <OutputType>Exe</OutputType>
    `))
    expect(info).toEqual({ targetFrameworks: ['net9.0'], assemblyName: 'Contoso.App', outputType: 'Exe' })
  })

  it('splits and dedupes multiple target frameworks, ignoring invalid entries', () => {
    const info = parseDotnetProject(csproj(`
      <TargetFrameworks>net8.0; net9.0 ;net8.0;bad space</TargetFrameworks>
    `))
    expect(info.targetFrameworks).toEqual(['net8.0', 'net9.0'])
    expect(info.assemblyName).toBeNull()
  })

  it('is case-insensitive and decodes entities', () => {
    const info = parseDotnetProject('<Project><propertygroup><targetframework>net9.0</targetframework><assemblyname>Tom &amp; Jerry</assemblyname></propertygroup></Project>')
    expect(info.targetFrameworks).toEqual(['net9.0'])
    expect(info.assemblyName).toBe('Tom & Jerry')
  })
})

describe('dotnet output parsing', () => {
  it('parses SDK lists in the shape dotnet actually prints', () => {
    expect(parseSdkVersions([
      '9.0.100 [C:\\Program Files\\dotnet\\sdk]',
      '8.0.404 [C:\\Program Files\\dotnet\\sdk]',
      '',
      'not a version'
    ].join('\n'))).toEqual(['9.0.100', '8.0.404'])
    expect(parseSdkVersions('No SDKs were found.')).toEqual([])
  })

  it('parses runtimes and keeps name+version pairs unique', () => {
    expect(parseRuntimes([
      'Microsoft.NETCore.App 9.0.7 [C:\\Program Files\\dotnet\\shared\\Microsoft.NETCore.App]',
      'Microsoft.WindowsDesktop.App 9.0.7 [C:\\Program Files\\dotnet\\shared\\Microsoft.WindowsDesktop.App]',
      'Microsoft.NETCore.App 9.0.7 [duplicate]',
      ''
    ].join('\n'))).toEqual([
      { name: 'Microsoft.NETCore.App', version: '9.0.7' },
      { name: 'Microsoft.WindowsDesktop.App', version: '9.0.7' }
    ])
  })
})

describe('normalizeWorkspaceRelative', () => {
  it('accepts nested relative paths and normalises separators', () => {
    expect(normalizeWorkspaceRelative('src/App/App.csproj')).toBe('src/App/App.csproj')
    expect(normalizeWorkspaceRelative('src\\App\\App.csproj')).toBe('src/App/App.csproj')
    expect(normalizeWorkspaceRelative('./App.csproj')).toBe('App.csproj')
  })

  it('refuses absolute, escaping and malformed paths', () => {
    expect(normalizeWorkspaceRelative('C:\\work\\App.csproj')).toBeNull()
    expect(normalizeWorkspaceRelative('/work/App.csproj')).toBeNull()
    expect(normalizeWorkspaceRelative('../App.csproj')).toBeNull()
    expect(normalizeWorkspaceRelative('src//App.csproj')).toBeNull()
    expect(normalizeWorkspaceRelative('src/../App.csproj')).toBeNull()
    expect(normalizeWorkspaceRelative('')).toBeNull()
  })
})

describe('discoverDotnetProjects / readDotnetProjects', () => {
  it('finds nested projects, skips build and dependency directories, and sorts', async () => {
    const root = temporaryWorkspace()
    write(root, 'App/App.csproj', csproj('<TargetFramework>net9.0</TargetFramework>'))
    write(root, 'src/Lib/Lib.csproj', csproj('<TargetFramework>net8.0</TargetFramework><AssemblyName>Lib.Core</AssemblyName>'))
    write(root, 'node_modules/evil/evil.csproj')
    write(root, 'App/bin/Debug/net9.0/hidden.csproj')
    write(root, 'README.md', '# app')
    expect(discoverDotnetProjects(root)).toEqual(['App/App.csproj', 'src/Lib/Lib.csproj'])
    const entries = await readDotnetProjects(root)
    expect(entries).toEqual([
      { path: 'App/App.csproj', targetFrameworks: ['net9.0'], assemblyName: 'App' },
      { path: 'src/Lib/Lib.csproj', targetFrameworks: ['net8.0'], assemblyName: 'Lib.Core' }
    ])
  })
})

describe('resolveDotnetArtifacts', () => {
  it('refuses a non-project path or one outside the workspace shape', async () => {
    const root = temporaryWorkspace()
    await expect(resolveDotnetArtifacts({ workspaceRoot: root, project: 'README.md', configuration: 'Debug' }))
      .resolves.toMatchObject({ ok: false, code: 'E-DOTNET-PROJECT' })
    await expect(resolveDotnetArtifacts({ workspaceRoot: root, project: '../App.csproj', configuration: 'Debug' }))
      .resolves.toMatchObject({ ok: false, code: 'E-DOTNET-PROJECT' })
  })

  it('reports a project without a TargetFramework instead of guessing a path', async () => {
    const root = temporaryWorkspace()
    write(root, 'App.csproj', '<Project Sdk="Microsoft.NET.Sdk"></Project>')
    await expect(resolveDotnetArtifacts({ workspaceRoot: root, project: 'App.csproj', configuration: 'Debug' }))
      .resolves.toMatchObject({ ok: false, code: 'E-DOTNET-PROJECT' })
  })

  it('reports a missing build with the expected folder', async () => {
    const root = temporaryWorkspace()
    write(root, 'App/App.csproj', csproj('<TargetFramework>net9.0</TargetFramework>'))
    const resolution = await resolveDotnetArtifacts({ workspaceRoot: root, project: 'App/App.csproj', configuration: 'Debug' })
    expect(resolution.ok).toBe(false)
    if (resolution.ok) return
    expect(resolution.code).toBe('E-DOTNET-NO-BUILD')
    expect(resolution.message).toContain('bin/Debug')
    expect(resolution.message).toContain('App.dll')
  })

  it('finds the standard Debug output, its PDB, and computes freshness', async () => {
    const root = temporaryWorkspace()
    write(root, 'App/App.csproj', csproj('<TargetFramework>net9.0</TargetFramework><AssemblyName>Contoso.App</AssemblyName>'))
    write(root, 'App/Program.cs', 'Console.WriteLine("hi");')
    write(root, 'App/bin/Debug/net9.0/Contoso.App.dll', 'MZ')
    write(root, 'App/bin/Debug/net9.0/Contoso.App.pdb', 'PDB')
    const resolution = await resolveDotnetArtifacts({ workspaceRoot: root, project: 'App/App.csproj', configuration: 'Debug' })
    expect(resolution).toMatchObject({
      ok: true,
      artifact: {
        dll: 'App/bin/Debug/net9.0/Contoso.App.dll',
        pdb: 'App/bin/Debug/net9.0/Contoso.App.pdb',
        projectDirectory: 'App',
        assemblyName: 'Contoso.App',
        framework: 'net9.0',
        stale: false
      }
    })
    // A source newer than the assembly makes it stale.
    const future = new Date(Date.now() + 5_000)
    utimesSync(join(root, 'App', 'Program.cs'), future, future)
    const stale = await resolveDotnetArtifacts({ workspaceRoot: root, project: 'App/App.csproj', configuration: 'Debug' })
    expect(stale).toMatchObject({ ok: true, artifact: { stale: true } })
  })

  it('finds a RID-specific output one level below the framework folder', async () => {
    const root = temporaryWorkspace()
    write(root, 'App/App.csproj', csproj('<TargetFramework>net9.0</TargetFramework>'))
    write(root, 'App/bin/Debug/net9.0/win-x64/App.dll', 'MZ')
    write(root, 'App/bin/Debug/net9.0/win-x64/App.pdb', 'PDB')
    const resolution = await resolveDotnetArtifacts({ workspaceRoot: root, project: 'App/App.csproj', configuration: 'Debug' })
    expect(resolution).toMatchObject({ ok: true, artifact: { dll: 'App/bin/Debug/net9.0/win-x64/App.dll', framework: 'net9.0' } })
  })

  it('reports two real assemblies as ambiguous instead of picking one', async () => {
    const root = temporaryWorkspace()
    write(root, 'App/App.csproj', csproj('<TargetFrameworks>net8.0;net9.0</TargetFrameworks>'))
    write(root, 'App/bin/Debug/net8.0/App.dll', 'MZ')
    write(root, 'App/bin/Debug/net9.0/App.dll', 'MZ')
    const resolution = await resolveDotnetArtifacts({ workspaceRoot: root, project: 'App/App.csproj', configuration: 'Debug' })
    expect(resolution.ok).toBe(false)
    if (resolution.ok) return
    expect(resolution.code).toBe('E-DOTNET-AMBIGUOUS')
    expect(resolution.candidates).toEqual(['App/bin/Debug/net8.0/App.dll', 'App/bin/Debug/net9.0/App.dll'])
    const selected = await resolveDotnetArtifacts({ workspaceRoot: root, project: 'App/App.csproj', configuration: 'Debug', framework: 'net9.0' })
    expect(selected).toMatchObject({ ok: true, artifact: { dll: 'App/bin/Debug/net9.0/App.dll', framework: 'net9.0' } })
    await expect(resolveDotnetArtifacts({ workspaceRoot: root, project: 'App/App.csproj', configuration: 'Debug', framework: 'net7.0' }))
      .resolves.toMatchObject({ ok: false, code: 'E-DOTNET-PROJECT' })
  })

  it('returns a null PDB so the caller can refuse without symbols', async () => {
    const root = temporaryWorkspace()
    write(root, 'App/App.csproj', csproj('<TargetFramework>net9.0</TargetFramework>'))
    write(root, 'App/bin/Debug/net9.0/App.dll', 'MZ')
    const resolution = await resolveDotnetArtifacts({ workspaceRoot: root, project: 'App/App.csproj', configuration: 'Debug' })
    expect(resolution).toMatchObject({ ok: true, artifact: { dll: 'App/bin/Debug/net9.0/App.dll', pdb: null } })
  })
})

describe('findDotnetBuildTask', () => {
  const tasks: CodeTask[] = [
    task({ id: 'dotnet:build', argv: ['dotnet', 'build'] }),
    task({ id: 'dotnet:build-release', argv: ['dotnet', 'build', '--configuration', 'Release'] }),
    task({ id: 'dotnet:build@src/App', argv: ['dotnet', 'build'], cwd: 'src/App' }),
    task({ id: 'dotnet:build-release@src/App', argv: ['dotnet', 'build', '--configuration', 'Release'], cwd: 'src/App' })
  ]

  it('matches the task whose cwd is the project directory and the requested configuration', () => {
    expect(findDotnetBuildTask(tasks, 'App.csproj', 'Debug')?.id).toBe('dotnet:build')
    expect(findDotnetBuildTask(tasks, 'App.csproj', 'Release')?.id).toBe('dotnet:build-release')
    expect(findDotnetBuildTask(tasks, 'src/App/App.csproj', 'Debug')?.id).toBe('dotnet:build@src/App')
    expect(findDotnetBuildTask(tasks, 'src/App/App.csproj', 'Release')?.id).toBe('dotnet:build-release@src/App')
  })

  it('does not borrow a task from a different project or a non-dotnet source', () => {
    expect(findDotnetBuildTask(tasks, 'src/Other/Other.csproj', 'Debug')).toBeNull()
    expect(findDotnetBuildTask([task({ id: 'cargo:build', argv: ['cargo', 'build'], source: 'cargo' })], 'App.csproj', 'Debug')).toBeNull()
    expect(findDotnetBuildTask(tasks, '../App.csproj', 'Debug')).toBeNull()
  })
})

describe('logpoints and launch contract', () => {
  it('names every C# logpoint that the .NET adapter cannot honour', () => {
    expect(logpointBreakpoints([
      { path: 'A.cs', items: [{ line: 3, logMessage: null }, { line: 7, logMessage: 'x={x}' }] },
      { path: 'B.cs', items: [{ line: 1, logMessage: 'hello' }] }
    ])).toEqual(['A.cs:7', 'B.cs:1'])
    expect(logpointBreakpoints([{ path: 'A.cs', items: [{ line: 3, logMessage: null }] }])).toEqual([])
  })

  it('builds the exact Launch config NetCoreDbg reads', () => {
    expect(netcoredbgLaunchConfig({
      program: 'App/bin/Debug/net9.0/App.dll',
      args: ['--flag', 'value'],
      cwd: '/work/App',
      stopOnEntry: true
    })).toEqual({
      program: 'App/bin/Debug/net9.0/App.dll',
      args: ['--flag', 'value'],
      cwd: '/work/App',
      stopOnEntry: true,
      justMyCode: true,
      enableStepFiltering: true
    })
  })

  it('caps the build log lines carried into the Debug Console', () => {
    const lines = buildOutputLines(Array.from({ length: 80 }, (_, index) => `line ${index}`).join('\n'), 10)
    expect(lines).toHaveLength(10)
    expect(lines[0]?.text).toBe('line 70')
    expect(lines[9]?.text).toBe('line 79')
  })
})

describe('NetCoreDbg registry entry', () => {
  it('is a C# DAP adapter started over owned stdio with the VSCode interpreter', () => {
    const spec = findServerSpec('netcoredbg')
    expect(spec).not.toBeNull()
    expect(spec).toMatchObject({
      kind: 'dap',
      languages: ['csharp'],
      command: 'netcoredbg',
      transport: 'stdio',
      args: ['--interpreter=vscode'],
      dapAdapterId: 'netcoredbg'
    })
    expect(spec?.tcpArgs).toBeUndefined()
    expect(spec?.installHint).toMatch(/NetCoreDbg/u)
    expect(spec?.installHint).toMatch(/never downloads|MIT/iu)
  })

  it.runIf(process.platform === 'win32')('finds NetCoreDbg on a quoted, mixed-case Windows Path', () => {
    const temp = mkdtempSync(join(tmpdir(), 'sx adapter '))
    try {
      const file = join(temp, 'netcoredbg.exe')
      writeFileSync(file, '')
      expect(resolveExecutable('netcoredbg', {env:{Path:'"'+temp+'"'}})).toBe(file)
      expect(resolveExecutable('netcoredbg', {env:{Path:'.'}})).toBeNull()
    } finally { rmSync(temp, {recursive:true,force:true}) }
  })
})

describe('probeDotnetEnvironment', () => {
  const fakeRun = (responses: Record<string, { stdout: string; exitCode: number }>) =>
    async (_file: string, args: readonly string[]) => {
      const command = args[0] ?? ''
      const response = responses[command]
      return response === undefined
        ? { stdout: '', stderr: '', exitCode: 1 }
        : { stdout: response.stdout, stderr: '', exitCode: response.exitCode }
    }

  it('separates a launcher from an SDK and an adapter (this machine’s shape)', async () => {
    const env = await probeDotnetEnvironment({
      dotnetPath: 'C:\\Program Files\\dotnet\\dotnet.exe',
      adapterPath: null,
      adapterInstallHint: 'Install NetCoreDbg',
      run: fakeRun({
        '--version': { stdout: '9.0.7\n', exitCode: 0 },
        '--list-sdks': { stdout: 'No SDKs were found.\n', exitCode: 0 },
        '--list-runtimes': { stdout: 'Microsoft.NETCore.App 9.0.7 [C:\\Program Files\\dotnet\\shared\\Microsoft.NETCore.App]\n', exitCode: 0 }
      })
    })
    expect(env).toMatchObject({
      launcherVersion: '9.0.7',
      sdkVersions: [],
      runtimes: [{ name: 'Microsoft.NETCore.App', version: '9.0.7' }],
      adapterAvailable: false,
      adapterPath: null
    })
  })

  it('reports a working SDK and adapter when they really resolve', async () => {
    const env = await probeDotnetEnvironment({
      dotnetPath: 'dotnet',
      adapterPath: 'C:\\tools\\netcoredbg.exe',
      adapterInstallHint: 'hint',
      run: fakeRun({
        '--version': { stdout: '9.0.100\n', exitCode: 0 },
        '--list-sdks': { stdout: '9.0.100 [C:\\sdk]\n', exitCode: 0 },
        '--list-runtimes': { stdout: 'Microsoft.NETCore.App 9.0.7 [C:\\shared]\n', exitCode: 0 }
      })
    })
    expect(env.sdkVersions).toEqual(['9.0.100'])
    expect(env.adapterAvailable).toBe(true)
    expect(env.adapterPath).toBe('C:\\tools\\netcoredbg.exe')
  })

  it('never throws when the launcher itself fails', async () => {
    const env = await probeDotnetEnvironment({
      dotnetPath: 'dotnet',
      adapterPath: null,
      adapterInstallHint: 'hint',
      run: async () => { throw new Error('spawn failed') }
    })
    expect(env).toMatchObject({ launcherVersion: null, sdkVersions: [], runtimes: [], adapterAvailable: false })
  })

  it('has no launcher when dotnet is absent', async () => {
    const env = await probeDotnetEnvironment({ dotnetPath: null, adapterPath: null, adapterInstallHint: 'hint', run: async () => ({ stdout: 'x', stderr: '', exitCode: 0 }) })
    expect(env).toMatchObject({ dotnetPath: null, launcherVersion: null, sdkVersions: [], runtimes: [], adapterAvailable: false })
  })
})

describe('classic WinForms designer targets',()=>{
  it('rejects an ambiguous or stale classic output',async()=>{
    const root=temporaryWorkspace()
    const file='ui/Stock.csproj'
    write(root,file,csproj('<TargetFrameworkVersion>v4.8</TargetFrameworkVersion><OutputType>WinExe</OutputType><Reference Include="System.Windows.Forms" />'))
    write(root,'ui/bin/Debug/Stock.exe')
    expect(await frameworkPreview(root,file)).toBe('./bin/Debug/Stock.exe')
    write(root,'ui/Entry.cs')
    const modified=new Date(Date.now()+10000)
    utimesSync(join(root,'ui','Entry.cs'),modified,modified)
    expect(await frameworkPreview(root,file)).toBeNull()
    const rebuilt=new Date(modified.getTime()+10000)
    utimesSync(join(root,'ui/bin/Debug/Stock.exe'),rebuilt,rebuilt)
    write(root,'ui/bin/Debug/net48/Stock.exe')
    utimesSync(join(root,'ui/bin/Debug/net48/Stock.exe'),rebuilt,rebuilt)
    expect(await frameworkPreview(root,file)).toBeNull()
  })

  it('accepts SDK-style framework libraries and refuses other runtimes, traversal and commented metadata',async()=>{
    const root=temporaryWorkspace()
    const file='Controls.csproj'
    const valid='<TargetFramework>net472</TargetFramework><UseWindowsForms>true</UseWindowsForms>'
    write(root,file,csproj(valid))
    write(root,'bin/Debug/net472/Controls.dll')
    const path=join(root,'bin/Debug/net472/Controls.dll')
    const after=new Date(Date.now()+10000)
    utimesSync(path,after,after)
    expect(await frameworkPreview(root,file)).toBe('./bin/Debug/net472/Controls.dll')
    expect(await frameworkPreview(root,'../Controls.csproj')).toBeNull()
    for(const bad of ['<!--'+valid+'-->',valid+'<AssemblyName>../Controls</AssemblyName>',valid.replace('net472','net10.0-windows'),valid.replace('true','false')]){
      write(root,file,csproj(bad))
      expect(await frameworkPreview(root,file)).toBeNull()
    }
  })
})
