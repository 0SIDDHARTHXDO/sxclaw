import { describe, expect, it } from 'vitest'
import type {
  AndroidToolchainStatus,
  DapDotnetStatus,
  DapNativeStatus,
  EnvToolchain,
  FlutterStatusData,
  IdeServer
} from '@openassist/shared-contracts'
import { languageReadiness, type ReadinessInputs } from './toolchain-readiness'

const toolchain = (tool: EnvToolchain['tool'], health: EnvToolchain['health'], version: string | null): EnvToolchain => ({
  id: `${tool}-1`,
  tool,
  version,
  source: 'path',
  path: `C:/tools/${tool}`,
  arch: 'x64',
  fingerprint: 'f',
  health,
  lastProbeId: null,
  installedByJobId: null,
  note: null
})

const server = (id: string, available: boolean): IdeServer => ({
  id,
  kind: id === 'node-inspector' || id === 'debugpy' ? 'dap' : 'lsp',
  label: id,
  languages: [],
  available,
  resolvedPath: available ? `C:/tools/${id}` : null,
  installHint: `install ${id}`,
  notes: []
})

const inputs = (overrides: Partial<ReadinessInputs> = {}): ReadinessInputs => ({
  toolchains: [],
  servers: [],
  android: null,
  flutter: null,
  dotnet: null,
  native: null,
  ...overrides
})

describe('language readiness', () => {
  it.each(['pyright', 'pylsp'])('accepts %s as the Python LSP alternative without requiring both', (id) => {
    const result = languageReadiness('python', inputs({ servers: [server(id, true)] }))
    const lsp = result.components.filter((entry) => entry.features.includes('lsp'))
    expect(lsp).toHaveLength(1)
    expect(lsp[0]).toMatchObject({ id, state: 'partial' })
  })

  it('does not report a web workspace ready without its language servers', () => {
    const result = languageReadiness('web', inputs())
    expect(result.level).toBe('blocked')
    expect(result.components.map((entry) => entry.id)).toEqual(['vscode-html-language-server', 'vscode-css-language-server'])
  })
  it('keeps discovered Node servers partial until a real session proves them', () => {
    const ready = languageReadiness('node', inputs({
      toolchains: [toolchain('node', 'healthy', '24.20.0')],
      servers: [server('node-inspector', true), server('typescript-language-server', true)]
    }))
    expect(ready.level).toBe('partial')
    expect(ready.components.map((entry) => entry.state)).toEqual(['ready', 'partial', 'partial'])

    const partial = languageReadiness('node', inputs({
      toolchains: [toolchain('node', 'healthy', '24.20.0')],
      servers: []
    }))
    expect(partial.level).toBe('partial')
    expect(partial.components.filter((entry) => entry.state === 'missing').map((entry) => entry.id))
      .toEqual(['node-inspector', 'typescript-language-server'])
  })

  it('never treats a .NET runtime as an SDK', () => {
    const runtimeOnly = languageReadiness('csharp', inputs({
      dotnet: {
        dotnetPath: 'C:/Program Files/dotnet/dotnet.exe',
        launcherVersion: '9.0.7',
        sdkVersions: [],
        sdkInstallations: [],
        sdkState: 'runtime-only',
        selectedSdkVersion: null,
        requestedSdkVersion: null,
        globalJsonPath: null,
        sdkReason: 'Runtime only; no SDK was found.',
        buildReady: false,
        runReady: true,
        sdkNotes: [],
        runtimes: [{ name: 'Microsoft.NETCore.App', version: '9.0.7' }],
        adapterAvailable: false,
        adapterPath: null,
        adapterInstallHint: 'install netcoredbg',
        projects: []
      } as DapDotnetStatus
    }))
    expect(runtimeOnly.level).toBe('partial')
    expect(runtimeOnly.components.find((entry) => entry.id === 'dotnet-sdk')?.state).toBe('partial')
    expect(runtimeOnly.components.find((entry) => entry.id === 'netcoredbg')?.state).toBe('missing')

    const sdk = languageReadiness('csharp', inputs({
      dotnet: {
        dotnetPath: 'C:/Program Files/dotnet/dotnet.exe',
        launcherVersion: '9.0.7',
        sdkVersions: ['9.0.404'],
        sdkInstallations: [{ version: '9.0.404', path: 'C:/Program Files/dotnet/sdk/9.0.404' }],
        sdkState: 'sdk-ready',
        selectedSdkVersion: '9.0.404',
        requestedSdkVersion: null,
        globalJsonPath: null,
        sdkReason: 'SDK 9.0.404 is selected as the latest installed SDK.',
        buildReady: true,
        runReady: true,
        sdkNotes: [],
        runtimes: [{ name: 'Microsoft.NETCore.App', version: '9.0.7' }],
        adapterAvailable: true,
        adapterPath: 'C:/tools/netcoredbg.exe',
        adapterInstallHint: '',
        projects: []
      } as DapDotnetStatus
    }))
    // Build/debug tools alone do not prove editor semantic support.
    expect(sdk.level).toBe('partial')
  })

  it('reports native compiler, build system and debugger separately', () => {
    const readiness = languageReadiness('cpp', inputs({
      native: {
        compilers: [{ id: 'gcc', path: 'C:/gcc/bin/gcc.exe', version: '14.2.0' }],
        buildSystems: [{ id: 'cmake', path: 'C:/cmake/bin/cmake.exe', version: '3.30.0' }],
        adapters: [],
        recommendedAdapterId: null,
        projects: []
      } as DapNativeStatus
    }))
    expect(readiness.level).toBe('partial')
    expect(readiness.components.map((entry) => `${entry.id}:${entry.state}`)).toEqual([
      'native-compiler:ready',
      'native-build:ready',
      'native-debugger:missing',
      'clangd:missing'
    ])
  })

  it('reports Android readiness from the real JDK/SDK/ADB/Gradle/emulator facts', () => {
    const readiness = languageReadiness('android', inputs({
      android: {
        environment: {
          jdk: { home: null, javaPath: 'C:/jdk/bin/java.exe', javacPath: null, version: '21', major: 21, ready: false },
          sdk: null,
          gradle: { path: null, version: null },
          kotlin: { path: null, version: null },
          adb: { path: null, version: null },
          emulator: { path: null, avds: [] },
          ready: { jdk: false, sdk: false, adb: false, gradle: false, virtualDevice: false },
          missing: ['JDK source files', 'Android SDK', 'ADB', 'Gradle', 'emulator/system image/AVD']
        }
      } as { environment: AndroidToolchainStatus }
    }))
    expect(readiness.level).toBe('blocked')
    expect(readiness.components.map((entry) => entry.state)).toEqual(['partial', 'missing', 'missing', 'missing', 'missing'])
  })

  it('keeps Flutter partial when the SDK exists without a target device', () => {
    const readiness = languageReadiness('flutter', inputs({
      flutter: { available: true, version: '3.24.0', devices: [], message: null } as FlutterStatusData
    }))
    expect(readiness.level).toBe('partial')
    expect(readiness.components.find((entry) => entry.id === 'flutter-sdk')?.state).toBe('ready')
    expect(readiness.components.find((entry) => entry.id === 'flutter-device')?.state).toBe('missing')
  })
})
