import { describe, expect, it } from 'vitest'
import type { EnvToolchain } from '@openassist/shared-contracts'
import { capabilityChips, KIND_TOOLS, toolStatuses } from './language-tool'

const toolchain = (overrides: Partial<EnvToolchain> & { tool: EnvToolchain['tool'] }): EnvToolchain => ({
  id: `tc-${overrides.tool}-${overrides.health ?? 'healthy'}`,
  version: '1.0.0',
  source: 'path',
  path: '/usr/bin/tool',
  arch: null,
  fingerprint: null,
  health: 'healthy',
  lastProbeId: 'probe-1',
  installedByJobId: null,
  note: null,
  ...overrides
})

describe('Languages & Toolchains model', () => {
  it('maps each detected project kind to the tools the environment really tracks', () => {
    expect(KIND_TOOLS.csharp).toEqual(['dotnet'])
    expect(KIND_TOOLS.android).toEqual(['jdk'])
    expect(KIND_TOOLS.cpp).toEqual(['c-compiler'])
    expect(KIND_TOOLS.web).toEqual([])
  })

  it('reports probe-backed tool status, missing included, best candidate wins', () => {
    const statuses = toolStatuses(
      [
        toolchain({ tool: 'dotnet', health: 'unverified', version: null }),
        toolchain({ tool: 'node', health: 'healthy', version: '24.22.1' })
      ],
      [{ kind: 'csharp' }, { kind: 'node' }]
    )
    expect(statuses).toEqual([
      { tool: 'dotnet', health: 'unverified', version: null, healthy: false },
      { tool: 'node', health: 'healthy', version: '24.22.1', healthy: true }
    ])
    // No candidate at all is honestly missing, not "probably installed".
    expect(toolStatuses([], [{ kind: 'rust' }])).toEqual([
      { tool: 'rust', health: 'missing', version: null, healthy: false }
    ])
  })

  it('returns capability chips only for real capabilities, in a fixed order', () => {
    expect(capabilityChips({ build: true, run: true, test: true, debug: true })).toEqual(['build', 'run', 'test', 'debug'])
    expect(capabilityChips({ build: false, run: true, test: false, debug: false })).toEqual(['run'])
  })
})
