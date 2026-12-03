/**
 * Language capability registry (master prompt phase 4).
 *
 * Computes what SXCLAW can ACTUALLY do for each detected project kind, separating the
 * axes the prompt requires: syntax/edit, language-server availability, build, run,
 * test, debug, format, template. States are evidence-based:
 *  - syntax: always available (Monaco + detection).
 *  - lsp: only the servers SXCLAW actually has client code for; "needs-server" until a
 *    server is installed and a session can start (we do not claim it is running).
 *  - build/run/test: only where the project kind really has the capability AND every
 *    toolchain it needs passed a probe (ER1). Discovery-only is never "ready".
 *  - debug: only kinds with a real DAP adapter wired.
 *  - format: Prettier/Black integration; installation checked when invoked.
 *  - template: which New Project template exists for the kind, else null.
 */

import type { CodeProjectDescriptor, EnvToolchain } from '@openassist/shared-contracts'
import type { LanguageReadiness } from './toolchain-readiness'

export type CapabilityState = 'ready' | 'needs-toolchain' | 'needs-server' | 'not-supported'

export interface LanguageCapabilities {
  readonly kind: CodeProjectDescriptor['kind']
  readonly syntax: 'available'
  readonly lsp: { readonly state: 'ready' | 'needs-server' | 'none'; readonly servers: readonly string[] }
  readonly build: CapabilityState
  readonly run: CapabilityState
  readonly test: CapabilityState
  readonly debug: CapabilityState
  readonly format: CapabilityState
  readonly template: string | null
}

/** Client code that exists in this build. Any other language has no LSP adapter. */
const LSP_ADAPTERS: Partial<Record<CodeProjectDescriptor['kind'], readonly string[]>> = {
  node: ['typescript-language-server'],
  python: ['pyright / python-lsp-server'],
  cpp: ['clangd'],
  c: ['clangd'],
  go: ['gopls'],
  rust: ['rust-analyzer'],
  java: ['Eclipse JDT (jdtls)'],
  csharp: ['OmniSharp'],
  dart: ['dart-language-server'],
  flutter: ['dart-language-server'],
  android: ['Eclipse JDT (jdtls)'],
  web: ['vscode-html-language-server', 'vscode-css-language-server']
}

/** Kinds with a real DAP adapter registered in this build (code, not E2E). */
const DEBUG_ADAPTERS: Partial<Record<CodeProjectDescriptor['kind'], true>> = {
  node: true,
  python: true,
  java: true,
  android: true,
  flutter: true,
  cpp: true,
  c: true,
  csharp: true
}

/** Runtime tools each kind needs for build/run/test to be possible at all. */
const REQUIRED_TOOLS: Partial<Record<CodeProjectDescriptor['kind'], string>> = {
  node: 'node',
  python: 'python',
  csharp: 'dotnet',
  java: 'jdk',
  android: 'jdk',
  flutter: 'jdk',
  cpp: 'c-compiler',
  c: 'c-compiler',
  go: 'go',
  rust: 'rust',
  php: 'php',
  ruby: 'ruby'
}

const TEMPLATES: Partial<Record<CodeProjectDescriptor['kind'], string>> = {
  node: 'node-ts',
  python: 'python',
  csharp: 'csharp-console',
  cpp: 'cpp-cmake',
  c: 'cpp-cmake',
  java: 'java-maven',
  go: 'go-mod',
  rust: 'rust-cargo',
  php: 'php-composer',
  ruby: 'ruby-bundler'
}

const HEALTHY = new Set(['healthy', 'outdated'])

/**
 * Kinds whose SDK this build cannot probe: there is no Flutter/Dart or Android SDK tool id
 * in the environment model, so a healthy JDK alone does not prove the SDK is present.
 * Reporting these as ready would be an unverified claim; they stay `needs-toolchain`.
 */
const UNVERIFIABLE_SDK_KINDS: ReadonlySet<CodeProjectDescriptor['kind']> = new Set(['android', 'flutter', 'dart'])

const toolHealthy = (toolchains: readonly EnvToolchain[], tool: string): boolean =>
  toolchains.some((row) => row.tool === tool && HEALTHY.has(row.health))

const gate = (
  possible: boolean,
  kind: CodeProjectDescriptor['kind'],
  toolchains: readonly EnvToolchain[]
): CapabilityState => {
  if (!possible) return 'not-supported'
  if (UNVERIFIABLE_SDK_KINDS.has(kind)) return 'needs-toolchain'
  const tool = REQUIRED_TOOLS[kind]
  if (tool === undefined) return 'not-supported'
  return toolHealthy(toolchains, tool) ? 'ready' : 'needs-toolchain'
}

export function languageCapabilities(
  kind: CodeProjectDescriptor['kind'],
  capabilities: CodeProjectDescriptor['capabilities'],
  toolchains: readonly EnvToolchain[],
  readiness?: LanguageReadiness
): LanguageCapabilities {
  const servers = LSP_ADAPTERS[kind]
  const feature = (name: 'build' | 'run' | 'test' | 'debug'): CapabilityState => {
    if (!capabilities[name]) return 'not-supported'
    const components = readiness?.components.filter((entry) => entry.features.includes(name)) ?? []
    if (components.length === 0) return gate(true, kind, toolchains)
    return components.every((entry) => entry.state === 'ready') ? 'ready' : 'needs-toolchain'
  }
  return {
    kind,
    syntax: 'available',
    lsp: servers === undefined
      ? { state: 'none', servers: [] }
      : { state: 'needs-server', servers },
    build: feature('build'),
    run: feature('run'),
    test: feature('test'),
    debug: DEBUG_ADAPTERS[kind] === true ? feature('debug') : 'not-supported',
    // Prettier and Black are integrated; availability is checked on invocation.
    format: ['node', 'web', 'python'].includes(kind) ? 'needs-toolchain' : 'not-supported',
    template: TEMPLATES[kind] ?? null
  }
}
