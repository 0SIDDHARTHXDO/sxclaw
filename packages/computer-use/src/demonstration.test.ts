import { describe, it, expect } from 'vitest'
import { segmentDemonstration, abstractToSkillSteps, type DemoEvent, type DemoSegment } from './demonstration'

// TEST-ONLY: fences demonstration.ts — the Phase-10 demonstration SEGMENTATION +
// skill-step ABSTRACTION module (a NEW dimension vs the verification/router picks).
// Covers segmentDemonstration (consecutive type/scroll merge within a 350ms window
// measured from the segment's ORIGINAL `at`, click/key/scroll shaping, the
// typeTextLimit cap, scroll clamp/round/non-finite) and abstractToSkillSteps
// (parameterise claimed string args to {{ref}} while leaving literals + non-strings
// untouched, dropping `at`). demonstration.ts imports only `type SkillStep` (erased)
// + the LOOP_CAPS frozen constant from ./types — fully pure, node-safe. No source change.

function evt(overrides: Partial<DemoEvent> = {}): DemoEvent {
  return { at: 0, kind: 'click', args: {}, ...overrides }
}

function seg(overrides: Partial<DemoSegment> = {}): DemoSegment {
  return { action: 'type', args: {}, expected: 'e', at: 0, ...overrides }
}
describe('segmentDemonstration — clicks and typing', () => {
  it('returns no segments for an empty stream', () => {
    expect(segmentDemonstration([])).toEqual([])
  })

  it('maps a click with no target hint to a distinct left_click', () => {
    expect(segmentDemonstration([evt({ kind: 'click', args: { x: 10, y: 20 }, at: 0 })])).toEqual([
      { action: 'left_click', args: { x: 10, y: 20 }, expected: 'The control responds to the click.', at: 0 }
    ])
  })

  it('carries a target hint into the args and the expected note', () => {
    expect(segmentDemonstration([evt({ kind: 'click', args: {}, targetHint: 'Save', at: 0 })])).toEqual([
      { action: 'left_click', args: { target_hint: 'Save' }, expected: 'The control "Save" responds to the click.', at: 0 }
    ])
  })

  it('keeps consecutive clicks as separate segments', () => {
    const r = segmentDemonstration([evt({ kind: 'click', at: 0 }), evt({ kind: 'click', at: 10 })])
    expect(r.map((s) => s.action)).toEqual(['left_click', 'left_click'])
  })

  it('merges consecutive type events within the 350ms window', () => {
    expect(segmentDemonstration([
      evt({ kind: 'type', args: { text: 'ab' }, at: 0 }),
      evt({ kind: 'type', args: { text: 'cd' }, at: 300 })
    ])).toEqual([
      { action: 'type', args: { text: 'abcd' }, expected: 'The focused field contains the typed text.', at: 0 }
    ])
  })

  it('merges at exactly the 350ms boundary but splits past it', () => {
    const atBoundary = segmentDemonstration([evt({ kind: 'type', args: { text: 'a' }, at: 0 }), evt({ kind: 'type', args: { text: 'b' }, at: 350 })])
    expect(atBoundary.map((s) => s.args.text)).toEqual(['ab'])
    const past = segmentDemonstration([evt({ kind: 'type', args: { text: 'a' }, at: 0 }), evt({ kind: 'type', args: { text: 'b' }, at: 351 })])
    expect(past.map((s) => s.args.text)).toEqual(['a', 'b'])
  })
})
describe('segmentDemonstration — caps and scroll', () => {
  it('caps a single typed value at the typeTextLimit', () => {
    const r = segmentDemonstration([evt({ kind: 'type', args: { text: 'a'.repeat(6000) }, at: 0 })])
    expect(r.map((s) => String(s.args.text).length)).toEqual([5000])
  })

  it('caps the merged text at the typeTextLimit', () => {
    const r = segmentDemonstration([
      evt({ kind: 'type', args: { text: 'a'.repeat(3000) }, at: 0 }),
      evt({ kind: 'type', args: { text: 'b'.repeat(3000) }, at: 100 })
    ])
    expect(r.map((s) => String(s.args.text).length)).toEqual([5000])
  })

  it('measures the merge window from the segment origin, not the last event', () => {
    const r = segmentDemonstration([
      evt({ kind: 'type', args: { text: 'a' }, at: 0 }),
      evt({ kind: 'type', args: { text: 'b' }, at: 300 }),
      evt({ kind: 'type', args: { text: 'c' }, at: 700 })
    ])
    expect(r.map((s) => s.args.text)).toEqual(['ab', 'c'])
  })

  it('merges consecutive scrolls and clamps the summed amount', () => {
    const summed = segmentDemonstration([evt({ kind: 'scroll', args: { amount: 3 }, at: 0 }), evt({ kind: 'scroll', args: { amount: 4 }, at: 100 })])
    expect(summed.map((s) => s.args.amount)).toEqual([7])
    const clamped = segmentDemonstration([evt({ kind: 'scroll', args: { amount: 8 }, at: 0 }), evt({ kind: 'scroll', args: { amount: 8 }, at: 100 })])
    expect(clamped.map((s) => s.args.amount)).toEqual([10])
  })

  it('clamps, rounds, and zeroes a single scroll amount', () => {
    expect(segmentDemonstration([evt({ kind: 'scroll', args: { amount: 50 }, at: 0 })]).map((s) => s.args.amount)).toEqual([10])
    expect(segmentDemonstration([evt({ kind: 'scroll', args: { amount: -50 }, at: 0 })]).map((s) => s.args.amount)).toEqual([-10])
    expect(segmentDemonstration([evt({ kind: 'scroll', args: { amount: 2.7 }, at: 0 })]).map((s) => s.args.amount)).toEqual([3])
    expect(segmentDemonstration([evt({ kind: 'scroll', args: { amount: Number.NaN }, at: 0 })]).map((s) => s.args.amount)).toEqual([0])
  })
})
describe('segmentDemonstration — key and ordering', () => {
  it('normalises a key combo to trimmed lower-case', () => {
    expect(segmentDemonstration([evt({ kind: 'key', args: { combo: '  Ctrl+S  ' }, at: 0 })])).toEqual([
      { action: 'key', args: { combo: 'ctrl+s' }, expected: 'The ctrl+s shortcut takes effect.', at: 0 }
    ])
  })

  it('defaults a missing combo to an empty string', () => {
    expect(segmentDemonstration([evt({ kind: 'key', args: {}, at: 0 })]).map((s) => s.args.combo)).toEqual([''])
  })

  it('lets a click break an otherwise-mergeable type run', () => {
    const r = segmentDemonstration([
      evt({ kind: 'type', args: { text: 'a' }, at: 0 }),
      evt({ kind: 'click', args: {}, at: 100 }),
      evt({ kind: 'type', args: { text: 'b' }, at: 200 })
    ])
    expect(r.map((s) => s.action)).toEqual(['type', 'left_click', 'type'])
  })

  it('does not merge a scroll into a preceding type', () => {
    const r = segmentDemonstration([evt({ kind: 'type', args: { text: 'a' }, at: 0 }), evt({ kind: 'scroll', args: { amount: 1 }, at: 100 })])
    expect(r.map((s) => s.action)).toEqual(['type', 'scroll'])
  })
})
describe('abstractToSkillSteps — parameterise sensitive args', () => {
  it('drops `at` and copies steps verbatim without a parameterizer', () => {
    expect(abstractToSkillSteps([seg({ action: 'left_click', args: { x: 1 }, expected: 'clicked', at: 5 })])).toEqual([
      { action: 'left_click', args: { x: 1 }, expected: 'clicked' }
    ])
  })

  it('replaces a claimed string arg with a {{ref}} placeholder', () => {
    const p = (v: string) => (v === 'hunter2' ? 'password' : null)
    expect(abstractToSkillSteps([seg({ args: { text: 'hunter2' } })], p)).toEqual([
      { action: 'type', args: { text: '{{password}}' }, expected: 'e' }
    ])
  })

  it('leaves an unclaimed string literal untouched', () => {
    const p = (v: string) => (v === 'hunter2' ? 'password' : null)
    expect(abstractToSkillSteps([seg({ args: { text: 'plain' } })], p).map((s) => s.args.text)).toEqual(['plain'])
  })

  it('never parameterises a non-string arg', () => {
    const p = (v: string) => (v === 'hunter2' ? 'password' : null)
    expect(abstractToSkillSteps([seg({ args: { amount: 5 } })], p).map((s) => s.args.amount)).toEqual([5])
  })

  it('parameterises only the claimed args within a mixed segment', () => {
    const p = (v: string) => (v === 'secret' ? 'cred' : null)
    expect(abstractToSkillSteps([seg({ args: { user: 'alice', pass: 'secret', count: 3 } })], p)).toEqual([
      { action: 'type', args: { user: 'alice', pass: '{{cred}}', count: 3 }, expected: 'e' }
    ])
  })
})
