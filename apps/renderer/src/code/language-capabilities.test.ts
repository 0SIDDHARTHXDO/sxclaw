import { describe, expect, it } from 'vitest'
import type { EnvToolchain } from '@openassist/shared-contracts'
import { languageCapabilities } from './language-capabilities'
import { languageReadiness } from './toolchain-readiness'

const toolchain = (tool: EnvToolchain['tool'], health: EnvToolchain['health'] = 'healthy'): EnvToolchain => ({
  id: `tc-${tool}`,
  tool,
  version: '1.0.0',
  source: 'path',
  path: '/usr/bin/tool',
  arch: null,
  fingerprint: null,
  health,
  lastProbeId: 'p',
  installedByJobId: null,
  note: null
})

const caps = { build: true, run: true, test: true, debug: true }

describe('language capability registry (phase 4)', () => {
  it('uses feature-specific readiness so a compiler alone never proves debugging', () => {
    const readiness = languageReadiness('cpp', { toolchains: [], servers: [], android: null, flutter: null, dotnet: null,
      native: { compilers: [{ id: 'gcc', path: '/gcc', version: '14' }], buildSystems: [{ id: 'cmake', path: '/cmake', version: '3' }], adapters: [], recommendedAdapterId: null, projects: [] }
    })
    const result = languageCapabilities('cpp', caps, [toolchain('c-compiler')], readiness)
    expect(result.build).toBe('ready')
    expect(result.debug).toBe('needs-toolchain')
    expect(result.lsp.state).toBe('needs-server')
  })
  it('marks build/run/test ready only when the required tool passed a probe', () => {
    const ready = languageCapabilities('cpp', caps, [toolchain('c-compiler')])
    expect(ready.build).toBe('ready')
    expect(ready.run).toBe('ready')
    const missing = languageCapabilities('cpp', caps, [])
    expect(missing.build).toBe('needs-toolchain')
    // Discovery-only is never ready (ER1).
    const unverified = languageCapabilities('cpp', caps, [toolchain('c-compiler', 'unverified')])
    expect(unverified.build).toBe('needs-toolchain')
  })

  it('does not claim build/run where the kind has no such capability', () => {
    expect(languageCapabilities('web', { build: false, run: false, test: false, debug: false }, []).build).toBe('not-supported')
    expect(languageCapabilities('python', { build: false, run: true, test: true, debug: true }, [toolchain('python')]).build).toBe('not-supported')
  })

  it('reports LSP availability as needs-server only where an adapter exists', () => {
    expect(languageCapabilities('node', caps, []).lsp.state).toBe('needs-server')
    expect(languageCapabilities('node', caps, []).lsp.servers.join(' ')).toContain('typescript')
    // Compiled languages now have real adapter entries (resolve → LSP when installed).
    expect(languageCapabilities('cpp', caps, []).lsp).toEqual({ state: 'needs-server', servers: ['clangd'] })
    expect(languageCapabilities('java', caps, []).lsp.servers.join(' ')).toContain('jdtls')
    expect(languageCapabilities('rust', caps, []).lsp.state).toBe('needs-server')
  })

  it('exposes debug only for kinds with a real adapter, toolchain-gated', () => {
    expect(languageCapabilities('python', caps, [toolchain('python')]).debug).toBe('ready')
    expect(languageCapabilities('java', caps, [toolchain('jdk')]).debug).toBe('ready')
    expect(languageCapabilities('node', caps, []).debug).toBe('needs-toolchain')
  })

  it('never claims Android/Flutter are ready from a JDK alone (their SDK cannot be probed)', () => {
    const jdk = [toolchain('jdk')]
    for (const kind of ['android', 'flutter'] as const) {
      expect(languageCapabilities(kind, caps, jdk).build).toBe('needs-toolchain')
      expect(languageCapabilities(kind, caps, jdk).run).toBe('needs-toolchain')
      expect(languageCapabilities(kind, caps, jdk).test).toBe('needs-toolchain')
      // Capabilities the project cannot have stay unsupported, not "install something".
      expect(languageCapabilities(kind, { ...caps, build: false }, jdk).build).toBe('not-supported')
    }
  })

  it('reports formatting honestly and lists only templates that exist', () => {
    expect(languageCapabilities('node', caps, []).format).toBe('needs-toolchain')
    expect(languageCapabilities('cpp', caps, []).template).toBe('cpp-cmake')
    expect(languageCapabilities('flutter', caps, []).template).toBeNull()
  })
})
