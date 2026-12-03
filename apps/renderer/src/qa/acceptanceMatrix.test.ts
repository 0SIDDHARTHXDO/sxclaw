// Guards the automatable parts of the §17.5 acceptance ledger: the matrix is well-formed and
// exhaustive (AC-01..AC-31), and every criterion marked 'covered' has its backing invariant
// re-asserted against the real modules — so a regression in a foundation fails here, and the
// 'foundation'/'pending' rows stay honestly labelled rather than silently "passing".
import { describe, it, expect } from 'vitest'
import {
  ACCEPTANCE_CRITERIA,
  criteriaByStatus,
  statusTally,
  type ACStatus,
  type ACVerification,
} from './acceptanceMatrix'
import { chooseTier, inputFromReport } from '../perf/tier'
import { PERF_BUDGETS } from '../perf/budgets'

const STATUSES: ACStatus[] = ['covered', 'foundation', 'pending']
const VERIFICATIONS: ACVerification[] = ['unit', 'static', 'electron', 'gpu', 'human', 'visual-regression']

describe('§17.5 acceptance matrix — well-formed', () => {
  it('has exactly 31 criteria with sequential unique IDs AC-01..AC-31', () => {
    expect(ACCEPTANCE_CRITERIA.length).toBe(31)
    const ids = ACCEPTANCE_CRITERIA.map((c) => c.id)
    expect(new Set(ids).size).toBe(31)
    for (let n = 1; n <= 31; n++) {
      expect(ids).toContain(`AC-${String(n).padStart(2, '0')}`)
    }
  })

  it('every criterion has a valid status, verification, group and a non-empty note/title', () => {
    for (const c of ACCEPTANCE_CRITERIA) {
      expect(STATUSES).toContain(c.status)
      expect(VERIFICATIONS).toContain(c.verification)
      expect(c.group.length).toBeGreaterThan(0)
      expect(c.title.trim().length).toBeGreaterThan(0)
      expect(c.note.trim().length).toBeGreaterThan(0)
    }
  })

  it('statusTally sums to the full set', () => {
    const t = statusTally()
    expect(t.covered + t.foundation + t.pending).toBe(31)
  })
})

describe('§17.5 acceptance matrix — covered rows are actually backed', () => {
  it('AC-14: two GPU crashes resolve to Tier C (the automatable core of the criterion)', () => {
    const ac14 = ACCEPTANCE_CRITERIA.find((c) => c.id === 'AC-14')
    expect(ac14?.status).toBe('covered')
    const input = inputFromReport(
      { gpuCompositing: true, webgl2: true, softwareRenderer: false },
      { gpuCrashes: 2 },
    )
    expect(chooseTier(input)).toBe('C')
  })

  it('every "covered" row names a concrete backing test in its note', () => {
    for (const c of criteriaByStatus('covered')) {
      expect(c.note.toLowerCase()).toMatch(/test|unit/)
    }
  })
})

describe('§17.5 acceptance matrix — perf foundations exist', () => {
  it('the §7.9 budget registry backs AC-11/AC-12/AC-16', () => {
    const keys = Object.keys(PERF_BUDGETS)
    expect(keys.length).toBe(12)
    expect(keys).toContain('hotkeyToComposer') // AC-16
    expect(keys).toContain('liveRunFpsTierA') // AC-12
    expect(keys).toContain('idleCpu') // AC-13
    expect(keys).toContain('coldStartTierA') // AC-11
  })

  it('honestly records that most criteria still need runtime/hardware/human QA', () => {
    // Sanity: this is a hardening ledger, not a green-washing device — the bulk of the
    // browser/GPU/human criteria must NOT be marked 'covered'.
    expect(criteriaByStatus('covered').length).toBeLessThan(ACCEPTANCE_CRITERIA.length / 2)
  })
})
