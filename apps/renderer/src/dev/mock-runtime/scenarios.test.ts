import { describe, expect, it } from 'vitest'
import {
  buildAllScenarios, buildScenario, SCENARIO_IDS, SCENARIO_META, type CommandSnapshot,
} from './scenarios'
import {
  formatElapsed, outputCountPhrase, percentPhrase, relativeTime, stepPhrase,
  type ReadinessKind,
} from '../../command/sectionsModel'
import type { QuickStartSource } from '../../command/sectionsModel'
import type { CapabilityClass } from '../../command/estimateModel'

// A fixed clock keeps the seed data deterministic (the module never calls Date.now).
const NOW = 1_700_000_000_000
const ALL: CommandSnapshot[] = SCENARIO_IDS.map((id) => buildScenario(id, NOW))

describe('§16.5 mock scenarios', () => {
  it('exposes exactly the seven PRD scenarios, unique, each with metadata', () => {
    expect(SCENARIO_IDS).toHaveLength(7)
    expect(new Set(SCENARIO_IDS).size).toBe(7)
    for (const id of SCENARIO_IDS) {
      const meta = SCENARIO_META[id]
      expect(meta.title.length).toBeGreaterThan(0)
      expect(meta.exercises.length).toBeGreaterThan(0)
    }
  })

  it('buildAllScenarios returns a snapshot for every id', () => {
    const all = buildAllScenarios(NOW)
    expect(Object.keys(all).sort()).toEqual([...SCENARIO_IDS].sort())
  })

  it('is deterministic for a fixed nowMs', () => {
    for (const id of SCENARIO_IDS) {
      expect(JSON.stringify(buildScenario(id, NOW))).toBe(JSON.stringify(buildScenario(id, NOW)))
    }
  })

  it('anchors Recent finish times to nowMs', () => {
    const base = buildScenario('organise-downloads', NOW)
    const later = buildScenario('organise-downloads', NOW + 10_000)
    base.recent.forEach((r, i) => {
      expect(later.recent[i]!.finishedAtMs - r.finishedAtMs).toBe(10_000)
    })
  })
  it('keeps the readout running count in step with the running list', () => {
    for (const s of ALL) expect(s.readout.runningCount).toBe(s.running.length)
  })

  it('gives every item a globally unique id', () => {
    const ids: string[] = []
    for (const s of ALL) {
      ids.push(...s.needsYou.map((i) => i.id), ...s.running.map((i) => i.id))
      ids.push(...s.recent.map((i) => i.id), ...s.quickStarts.map((i) => i.id), ...s.readiness.map((i) => i.id))
    }
    expect(new Set(ids).size).toBe(ids.length)
  })

  it('keeps every numeric field within its valid range', () => {
    for (const s of ALL) {
      for (const r of s.running) {
        expect(r.progress).toBeGreaterThanOrEqual(0)
        expect(r.progress).toBeLessThanOrEqual(1)
        expect(r.step).toBeGreaterThanOrEqual(1)
        expect(r.step).toBeLessThanOrEqual(r.totalSteps)
        expect(r.elapsedSeconds).toBeGreaterThanOrEqual(0)
      }
      for (const c of s.recent) {
        expect(c.outputCount).toBeGreaterThanOrEqual(0)
        expect(c.finishedAtMs).toBeLessThanOrEqual(NOW)
      }
      for (const k of s.readiness) {
        if (k.progress !== undefined) {
          expect(k.progress).toBeGreaterThanOrEqual(0)
          expect(k.progress).toBeLessThanOrEqual(1)
        }
      }
      for (const n of s.needsYou) expect(n.question.trim().length).toBeGreaterThan(0)
    }
  })

  it('covers every readiness kind, quick-start source, and capability class', () => {
    const kinds = new Set<ReadinessKind>()
    const sources = new Set<QuickStartSource>()
    const caps = new Set<CapabilityClass>()
    for (const s of ALL) {
      s.readiness.forEach((k) => kinds.add(k.kind))
      s.quickStarts.forEach((q) => { sources.add(q.source); caps.add(q.capability) })
    }
    expect([...kinds].sort()).toEqual(['computer', 'index', 'model', 'reauth'])
    expect([...sources].sort()).toEqual(['automation', 'pinned-skill', 'repeat'])
    expect([...caps].sort()).toEqual(['browser', 'email', 'files', 'spreadsheet', 'terminal'])
  })
  it('renders through the section formatters without error', () => {
    const od = buildScenario('organise-downloads', NOW).running[0]!
    expect(stepPhrase(od)).toBe('Step 4 of 5: Sorting files into folders')
    expect(formatElapsed(1523)).toBe('25:23')
    expect(outputCountPhrase(1)).toBe('1 output')
    expect(outputCountPhrase(3)).toBe('3 outputs')
    expect(percentPhrase(0.72)).toBe('72%')
    expect(relativeTime(NOW - 6 * 60_000, NOW)).toBe('6m ago')
  })

  it('models the computer-control + email-approval shape (expense-form)', () => {
    const s = buildScenario('expense-form', NOW)
    expect(s.running.filter((r) => r.holdsComputer)).toHaveLength(1)
    expect(s.needsYou).toHaveLength(1)
    expect(s.needsYou[0]!.lowRisk).toBe(false)
  })

  it('models a final failure with no live run (flaky-browser)', () => {
    const s = buildScenario('flaky-browser', NOW)
    expect(s.running).toHaveLength(0)
    expect(s.recent.some((r) => r.state === 'error')).toBe(true)
  })

  it('models a paused hand-back (takeover)', () => {
    const s = buildScenario('takeover', NOW)
    expect(s.running[0]!.state).toBe('paused')
    expect(s.running[0]!.holdsComputer).toBe(false)
  })

  it('models the on-device fallback (offline-model)', () => {
    const s = buildScenario('offline-model', NOW)
    expect(s.running).toHaveLength(0)
    expect(s.readiness.some((k) => k.kind === 'model')).toBe(true)
    expect(s.readout.residency).toBe('local')
  })

  it('models a long virtualised run (long-run)', () => {
    const s = buildScenario('long-run', NOW)
    expect(s.running[0]!.totalSteps).toBe(30)
    expect(s.readiness.some((k) => k.kind === 'index' && k.progress !== undefined)).toBe(true)
  })

  it('models a dense screen that overflows Needs You (stress)', () => {
    const s = buildScenario('stress', NOW)
    expect(s.needsYou.length).toBeGreaterThan(3)
    expect(s.running).toHaveLength(4)
    expect(s.recent).toHaveLength(8)
    expect(s.recent.every((r) => r.workspaceTint !== undefined)).toBe(true)
  })
})
