/**
 * Language-aware toolchain readiness (Session O).
 *
 * Pure projection of facts the existing services already probed:
 *  - `environment` toolchains (probe-backed health; a runtime is not an SDK),
 *  - `ide` server availability (including real DAP adapters),
 *  - `dap.dotnetStatus` (launcher, SDKs, runtimes, NetCoreDbg),
 *  - `dap.nativeStatus` (compilers, build systems, LLDB-DAP/GDB),
 *  - `codeandroid.status` (JDK/SDK/adb/Gradle/emulator/system image),
 *  - `codeandroid.flutterStatus` (SDK/devices).
 *
 * It never upgrades a discovery-only candidate to ready. `ready` means the
 * component needed for that feature actually passed its probe.
 */

import type {
  AndroidToolchainStatus,
  CodeProjectDescriptor,
  DapDotnetStatus,
  DapNativeStatus,
  EnvToolchain,
  FlutterStatusData,
  IdeServer
} from '@openassist/shared-contracts'
import { KIND_LABEL } from './language-tool'

export type ReadinessState = 'ready' | 'partial' | 'missing' | 'blocked'

export interface ReadinessComponent {
  readonly id: string
  readonly label: string
  readonly state: ReadinessState
  readonly version: string | null
  /** Human capabilities this component gates. */
  readonly features: readonly ('build' | 'run' | 'test' | 'debug' | 'lsp')[]
  readonly helpUrl: string | null
  /** A missing essential component blocks the whole language workflow. */
  readonly essential?: boolean
}

export interface LanguageReadiness {
  readonly kind: CodeProjectDescriptor['kind']
  readonly label: string
  readonly level: ReadinessState
  readonly components: readonly ReadinessComponent[]
  readonly summary: 'ready' | 'partial' | 'blocked'
}

export interface ReadinessInputs {
  readonly toolchains: readonly EnvToolchain[]
  readonly servers: readonly IdeServer[]
  readonly android: { readonly environment: AndroidToolchainStatus } | null
  readonly flutter: FlutterStatusData | null
  readonly dotnet: DapDotnetStatus | null
  readonly native: DapNativeStatus | null
}

const HEALTHY = new Set(['healthy', 'outdated'])

const tool = (toolchains: readonly EnvToolchain[], id: string): EnvToolchain | null => {
  let best: EnvToolchain | null = null
  for (const candidate of toolchains) {
    if (candidate.tool !== id) continue
    if (best === null || HEALTHY.has(candidate.health) && !HEALTHY.has(best.health)) best = candidate
  }
  return best
}

const componentFromTool = (
  toolchains: readonly EnvToolchain[],
  id: string,
  label: string,
  features: ReadinessComponent['features'],
  helpUrl: string
): ReadinessComponent => {
  const found = tool(toolchains, id)
  const state: ReadinessState = found === null
    ? 'missing'
    : HEALTHY.has(found.health)
      ? 'ready'
      : found.health === 'unverified'
        ? 'partial'
        : 'blocked'
  return { id, label, state, version: found?.version ?? null, features, helpUrl, essential: true }
}

const server = (servers: readonly IdeServer[], id: string): IdeServer | undefined =>
  servers.find((candidate) => candidate.id === id)

const componentFromServer = (
  servers: readonly IdeServer[],
  id: string,
  label: string,
  features: ReadinessComponent['features'],
  helpUrl: string
): ReadinessComponent => {
  const found = server(servers, id)
  return {
    id,
    label,
    // Discovery proves the executable exists, not that initialize succeeds.
    state: found?.available === true ? 'partial' : 'missing',
    version: null,
    features,
    helpUrl
  }
}

const levelOf = (components: readonly ReadinessComponent[]): LanguageReadiness['level'] => {
  if (components.some((entry) => entry.state === 'blocked')) return 'blocked'
  // A missing essential component means the language cannot start its primary
  // workflow (for example .NET SDK missing while only a runtime exists).
  if (components.some((entry) => entry.essential === true && entry.state === 'missing')) return 'blocked'
  const required = components.filter((entry) => entry.features.length > 0)
  if (required.length === 0) return 'ready'
  if (required.every((entry) => entry.state === 'ready')) return 'ready'
  if (required.some((entry) => entry.state === 'ready' || entry.state === 'partial')) return 'partial'
  return 'blocked'
}

const readiness = (
  kind: CodeProjectDescriptor['kind'],
  components: readonly ReadinessComponent[]
): LanguageReadiness => ({
  kind,
  label: KIND_LABEL[kind],
  level: levelOf(components),
  components,
  summary: levelOf(components) === 'ready' ? 'ready' : levelOf(components) === 'partial' ? 'partial' : 'blocked'
})

export function languageReadiness(
  kind: CodeProjectDescriptor['kind'],
  inputs: ReadinessInputs
): LanguageReadiness {
  switch (kind) {
    case 'node':
      return readiness('node', [
        componentFromTool(inputs.toolchains, 'node', 'Node.js', ['build', 'run', 'test', 'debug'], 'https://nodejs.org/en/download'),
        componentFromServer(inputs.servers, 'node-inspector', 'Built-in Node debugger', ['debug'], 'https://nodejs.org/en/learn/getting-started/debugging'),
        componentFromServer(inputs.servers, 'typescript-language-server', 'TypeScript language server', ['lsp'], 'https://github.com/typescript-language-server/typescript-language-server')
      ])
    case 'python':
      return readiness('python', [
        componentFromTool(inputs.toolchains, 'python', 'Python', ['build', 'run', 'test', 'debug'], 'https://www.python.org/downloads'),
        componentFromServer(inputs.servers, 'debugpy', 'debugpy adapter', ['debug'], 'https://github.com/microsoft/debugpy#installing'),
        componentFromServer(inputs.servers, inputs.servers.some((entry) => entry.id === 'pyright' && entry.available) ? 'pyright' : 'pylsp', 'Python language server (Pyright or pylsp)', ['lsp'], 'https://github.com/python-lsp/python-lsp-server')
      ])
    case 'csharp': {
      const sdk = inputs.dotnet?.sdkVersions ?? []
      const runtime = inputs.dotnet?.runtimes ?? []
      return readiness('csharp', [
        {
          id: 'dotnet-sdk',
          label: '.NET SDK',
          state: inputs.dotnet?.buildReady === true ? 'ready' : sdk.length > 0 || runtime.length > 0 ? 'partial' : 'missing',
          version: sdk[0] ?? inputs.dotnet?.launcherVersion ?? null,
          features: ['build', 'run', 'test'],
          helpUrl: 'https://dotnet.microsoft.com/download',
          essential: true
        },
        {
          id: 'netcoredbg',
          label: 'NetCoreDbg debugger',
          state: inputs.dotnet?.adapterAvailable === true ? 'ready' : 'missing',
          version: null,
          features: ['debug'],
          helpUrl: 'https://github.com/Samsung/netcoredbg/releases'
        },
        componentFromServer(inputs.servers, 'omnisharp', 'C# language server', ['lsp'], 'https://github.com/OmniSharp/omnisharp-roslyn')
      ])
    }
    case 'cpp':
    case 'c': {
      const compiler = inputs.native?.compilers[0] ?? null
      const builder = inputs.native?.buildSystems[0] ?? null
      const adapter = inputs.native?.adapters.find((entry) => entry.dapSupported) ?? null
      return readiness(kind, [
        {
          id: 'native-compiler',
          label: 'C/C++ compiler',
          state: compiler === null ? 'missing' : 'ready',
          version: compiler?.version ?? null,
          features: ['build', 'run', 'test'],
          helpUrl: 'https://cmake.org/download/',
          essential: true
        },
        {
          id: 'native-build',
          label: 'Build system',
          state: builder === null ? 'missing' : 'ready',
          version: builder?.version ?? null,
          features: ['build', 'run', 'test'],
          helpUrl: 'https://cmake.org/download/'
        },
        {
          id: 'native-debugger',
          label: 'LLDB-DAP / GDB debugger',
          state: adapter === null ? 'missing' : 'ready',
          version: adapter?.version ?? null,
          features: ['debug'],
          helpUrl: 'https://github.com/llvm/llvm-project/releases'
        },
        componentFromServer(inputs.servers, 'clangd', 'C/C++ language server', ['lsp'], 'https://clangd.llvm.org/')
      ])
    }
    case 'android': {
      const env = inputs.android?.environment
      return readiness('android', [
        {
          id: 'android-jdk',
          label: 'JDK',
          state: env?.ready.jdk === true ? 'ready' : env?.jdk.javaPath !== null && env?.jdk.javaPath !== undefined ? 'partial' : 'missing',
          version: env?.jdk.version ?? null,
          features: ['build', 'run', 'test', 'debug'],
          helpUrl: 'https://developer.android.com/studio',
          essential: true
        },
        {
          id: 'android-sdk',
          label: 'Android SDK',
          state: env?.ready.sdk === true ? 'ready' : 'missing',
          version: null,
          features: ['build', 'run', 'debug'],
          helpUrl: 'https://developer.android.com/studio',
          essential: true
        },
        {
          id: 'android-adb',
          label: 'ADB',
          state: env?.ready.adb === true ? 'ready' : 'missing',
          version: env?.adb.version ?? null,
          features: ['run', 'debug'],
          helpUrl: 'https://developer.android.com/tools/adb'
        },
        {
          id: 'android-gradle',
          label: 'Gradle',
          state: env?.ready.gradle === true ? 'ready' : 'missing',
          version: env?.gradle.version ?? null,
          features: ['build', 'test'],
          helpUrl: 'https://developer.android.com/build'
        },
        {
          id: 'android-emulator',
          label: 'Official emulator + system image + AVD',
          state: env?.ready.virtualDevice === true ? 'ready' : 'missing',
          version: null,
          features: ['run', 'debug'],
          helpUrl: 'https://developer.android.com/studio/run/emulator'
        }
      ])
    }
    case 'flutter': {
      const flutter = inputs.flutter
      return readiness('flutter', [
        {
          id: 'flutter-sdk',
          label: 'Flutter SDK',
          state: flutter?.available === true ? 'ready' : 'missing',
          version: flutter?.version ?? null,
          features: ['build', 'run', 'test', 'debug'],
          helpUrl: 'https://docs.flutter.dev/get-started/install',
          essential: true
        },
        {
          id: 'flutter-device',
          label: 'Target device',
          state: (flutter?.devices.length ?? 0) > 0 ? 'ready' : 'missing',
          version: null,
          features: ['run', 'debug'],
          helpUrl: 'https://docs.flutter.dev/get-started/install/windows'
        },
        {
          id: 'flutter-android',
          label: 'Android device/emulator integration',
          state: inputs.android?.environment.ready.virtualDevice === true ? 'ready' : 'missing',
          version: null,
          features: ['run', 'debug'],
          helpUrl: 'https://docs.flutter.dev/platform-integration/android/setup'
        }
      ])
    }
    case 'dart':
      return readiness('dart', [
        {
          id: 'dart-sdk',
          label: 'Dart SDK',
          state: 'missing',
          version: null,
          features: ['run', 'test'],
          helpUrl: 'https://dart.dev/get-dart',
          essential: true
        },
        componentFromServer(inputs.servers, 'dart-language-server', 'Dart analysis server', ['lsp'], 'https://github.com/dart-lang/sdk/blob/main/pkg/analysis_server/tool/lsp_spec/README.md')
      ])
    case 'java':
      return readiness('java', [
        componentFromTool(inputs.toolchains, 'jdk', 'JDK', ['build', 'run', 'test', 'debug'], 'https://adoptium.net/'),
        componentFromServer(inputs.servers, 'jdtls', 'Java language server', ['lsp'], 'https://github.com/eclipse-jdtls/eclipse.jdt.ls'),
        componentFromServer(inputs.servers, 'jvm-jdi', 'JVM debugger', ['debug'], 'https://docs.oracle.com/en/java/javase/17/docs/api/jdk.jdi/module-summary.html')
      ])
    case 'go':
      return readiness('go', [
        componentFromTool(inputs.toolchains, 'go', 'Go toolchain', ['build', 'run', 'test'], 'https://go.dev/dl/'),
        componentFromServer(inputs.servers, 'gopls', 'Go language server', ['lsp'], 'https://go.dev/gopls/')
      ])
    case 'rust':
      return readiness('rust', [
        componentFromTool(inputs.toolchains, 'rust', 'Rust toolchain', ['build', 'run', 'test'], 'https://rustup.rs/'),
        componentFromServer(inputs.servers, 'rust-analyzer', 'Rust language server', ['lsp'], 'https://rust-analyzer.github.io/')
      ])
    case 'php':
      return readiness('php', [
        componentFromTool(inputs.toolchains, 'php', 'PHP', ['run', 'test'], 'https://www.php.net/downloads')
      ])
    case 'ruby':
      return readiness('ruby', [
        componentFromTool(inputs.toolchains, 'ruby', 'Ruby', ['run', 'test'], 'https://www.ruby-lang.org/en/downloads/')
      ])
    case 'web':
      return readiness('web', [
        componentFromServer(inputs.servers, 'vscode-html-language-server', 'HTML language server', ['lsp'], 'https://github.com/hrsh7th/vscode-langservers-extracted'),
        componentFromServer(inputs.servers, 'vscode-css-language-server', 'CSS language server', ['lsp'], 'https://github.com/hrsh7th/vscode-langservers-extracted')
      ])
  }
}
