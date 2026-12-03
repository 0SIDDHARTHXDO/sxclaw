import { describe, expect, it } from 'vitest'
import type { EnvToolchain } from '@openassist/shared-contracts'
import { checklistNeedsAttention, checklistRequiresSetup, setupChecklistRows } from './setupChecklist'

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

describe('E6 setup checklist (probe-backed, no invented checks)', () => {
  it('passes a tool only through a probe-backed healthy/outdated candidate', () => {
    const rows = setupChecklistRows([
      toolchain({ tool: 'git', health: 'healthy', version: '2.51.0' }),
      toolchain({ tool: 'node', health: 'outdated', version: '20.9.0' }),
      toolchain({ tool: 'python', health: 'broken', version: '3.12.1' })
    ])
    expect(rows.map((row) => row.tool)).toEqual(['git', 'node', 'python'])
    expect(rows[0]).toMatchObject({ present: true, version: '2.51.0' })
    expect(rows[1]).toMatchObject({ present: true, version: '20.9.0' })
    // A BROKEN candidate exists — that is not a checkmark, and it is not "missing".
    expect(rows[2]).toMatchObject({ present: false, health: 'broken', version: '3.12.1' })
  })

  it('reports a clean machine as missing — never an invented check or version', () => {
    const rows = setupChecklistRows([])
    expect(rows).toHaveLength(3)
    for (const row of rows) {
      expect(row).toMatchObject({ present: false, health: 'missing', version: null, path: null })
    }
    expect(checklistNeedsAttention(rows)).toBe(true)
  })

  it('picks the best real candidate when several exist, and discovery alone is not a pass', () => {
    const rows = setupChecklistRows([
      toolchain({ tool: 'node', health: 'unverified', version: null }),
      toolchain({ tool: 'node', health: 'healthy', version: '24.22.1', id: 'tc-store' })
    ])
    expect(rows[1]).toMatchObject({ present: true, health: 'healthy', version: '24.22.1' })
  })

  it('does not auto-open while probes are merely unverified, but opens on a real failure', () => {
    const probing = setupChecklistRows([
      toolchain({ tool: 'git', health: 'healthy' }),
      toolchain({ tool: 'node', health: 'unverified' }),
      toolchain({ tool: 'python', health: 'unverified' })
    ])
    expect(checklistNeedsAttention(probing)).toBe(true)
    expect(checklistRequiresSetup(probing)).toBe(false)

    const failing = setupChecklistRows([
      toolchain({ tool: 'git', health: 'healthy' }),
      toolchain({ tool: 'node', health: 'misconfigured' }),
      toolchain({ tool: 'python', health: 'missing' })
    ])
    expect(checklistRequiresSetup(failing)).toBe(true)
  })

  it('says when there is nothing to fix', () => {
    expect(checklistNeedsAttention(setupChecklistRows([
      toolchain({ tool: 'git' }),
      toolchain({ tool: 'node' }),
      toolchain({ tool: 'python' })
    ]))).toBe(false)
  })
})
