import { describe, expect, it } from 'vitest'
import type { ScrubberTick, ScrubberTickKind, ScrubberTone } from '../runtime'
import {
  ACTION_PITCH,
  BIN_MAX_H,
  BIN_MIN_H,
  actionTicks,
  clampIndex,
  dominantTone,
  indexFromX,
  layoutScrubber,
  nextStepIndex,
  playheadX,
  prevStepIndex,
  scrubberKeyDecision,
  scrubberValueText,
  stepStartActionIndices,
  toneColor,
  toneOpacity,
} from './scrubberModel'

let seq = 0
const tick = (kind: ScrubberTickKind, stepIndex: number, tone: ScrubberTone = 'default', label = ''): ScrubberTick => ({
  id: `${kind}-${stepIndex}-${seq}-${seq++}`,
  kind,
  tone,
  seq,
  stepIndex,
  label: label || `${kind} ${stepIndex}`,
})

/** A run of `perStep` action ticks across `steps` steps, each led by a step-boundary tick. */
const buildTicks = (steps: number, perStep: number): ScrubberTick[] => {
  const out: ScrubberTick[] = []
  for (let s = 0; s < steps; s++) {
    out.push(tick('step', s))
    for (let a = 0; a < perStep; a++) out.push(tick('action', s))
  }
  return out
}

describe('toneColor / toneOpacity', () => {
  it('maps every tone to its §13.29 colour', () => {
    expect(toneColor('default')).toBe('var(--text-tertiary)')
    expect(toneColor('committed')).toBe('var(--volt-500)')
    expect(toneColor('destructive')).toBe('var(--amber-400)')
    expect(toneColor('failed')).toBe('var(--red-500)')
    expect(toneColor('seal')).toBe('var(--seal-400)')
  })
  it('dims only committed ticks to 70%', () => {
    expect(toneOpacity('committed')).toBe(0.7)
    expect(toneOpacity('default')).toBe(1)
    expect(toneOpacity('failed')).toBe(1)
  })
})

describe('action indexing', () => {
  it('actionTicks keeps only action ticks in order', () => {
    const ticks = buildTicks(2, 3)
    expect(actionTicks(ticks)).toHaveLength(6)
    expect(actionTicks(ticks).every((t) => t.kind === 'action')).toBe(true)
  })
  it('stepStartActionIndices marks each step boundary in action space', () => {
    expect(stepStartActionIndices(buildTicks(3, 4))).toEqual([0, 4, 8])
  })
})

describe('clampIndex / step jumps', () => {
  it('clamps into range and treats empty as 0', () => {
    expect(clampIndex(-3, 5)).toBe(0)
    expect(clampIndex(9, 5)).toBe(4)
    expect(clampIndex(2, 0)).toBe(0)
  })
  it('prev/next step land on step-start indices', () => {
    const starts = [0, 4, 8]
    expect(prevStepIndex(starts, 6)).toBe(4)
    expect(prevStepIndex(starts, 0)).toBe(0)
    expect(nextStepIndex(starts, 4, 12)).toBe(8)
    expect(nextStepIndex(starts, 8, 12)).toBe(11)
  })
})

describe('scrubberValueText', () => {
  it('announces 1-based action position and label', () => {
    const t = tick('action', 0, 'committed', 'clicked Submit')
    expect(scrubberValueText(41, 118, t)).toBe('Action 42 of 118, clicked Submit')
  })
  it('handles the empty run', () => {
    expect(scrubberValueText(0, 0, undefined)).toBe('No actions yet')
  })
})

describe('dominantTone', () => {
  it('surfaces the most noteworthy tone', () => {
    expect(dominantTone(['default', 'committed', 'failed', 'default'])).toBe('failed')
    expect(dominantTone(['default', 'committed', 'seal'])).toBe('committed')
    expect(dominantTone([])).toBe('default')
  })
})

describe('layoutScrubber — unbinned', () => {
  const ticks = buildTicks(2, 3)
  const layout = layoutScrubber(ticks, 1000)
  it('does not bin when the natural width fits', () => {
    expect(layout.binned).toBe(false)
    expect(layout.actionCount).toBe(6)
  })
  it('places action ticks at a half-pitch offset by global index', () => {
    const acts = layout.placed.filter((p) => p.kind === 'action')
    expect(acts.map((p) => p.actionIndex)).toEqual([0, 1, 2, 3, 4, 5])
    expect(acts[0]?.x).toBe(0.5 * ACTION_PITCH)
    expect(acts[5]?.x).toBe(5.5 * ACTION_PITCH)
  })
  it('places step boundaries at their first action', () => {
    const steps = layout.placed.filter((p) => p.kind === 'step')
    expect(steps.map((p) => p.x)).toEqual([0, 3 * ACTION_PITCH])
  })
})

describe('layoutScrubber — binned', () => {
  const ticks = buildTicks(10, 40) // 400 action ticks
  const available = 200 // → 50 bins at pitch 4
  const layout = layoutScrubber(ticks, available)
  it('bins when the natural width overflows', () => {
    expect(layout.binned).toBe(true)
    expect(layout.contentWidth).toBeLessThanOrEqual(available)
  })
  it('keeps bin heights within the 6–12px band', () => {
    const bins = layout.placed.filter((p) => p.kind === 'action')
    expect(bins.length).toBeGreaterThan(0)
    for (const b of bins) {
      expect(b.height).toBeGreaterThanOrEqual(BIN_MIN_H)
      expect(b.height).toBeLessThanOrEqual(BIN_MAX_H)
      expect(b.count).toBeGreaterThan(1)
    }
  })
})

describe('playheadX / indexFromX round-trip', () => {
  it('round-trips through the unbinned layout', () => {
    const layout = layoutScrubber(buildTicks(3, 5), 1000)
    for (const i of [0, 4, 9, 14]) {
      expect(indexFromX(playheadX(layout, i, 1000), layout, 1000)).toBe(i)
    }
  })
  it('clamps the playhead to the live edge on an empty run', () => {
    const layout = layoutScrubber([], 1000)
    expect(playheadX(layout, 5, 1000)).toBe(0)
    expect(indexFromX(40, layout, 1000)).toBe(0)
  })
})

describe('scrubberKeyDecision (§10.5 transport keys)', () => {
  // 3 steps × 5 actions → starts [0,5,10], n = 15.
  const starts = stepStartActionIndices(buildTicks(3, 5))
  const N = 15
  it('steps one action with Right/Left, clamped at the ends, never following', () => {
    expect(starts).toEqual([0, 5, 10])
    expect(scrubberKeyDecision({ key: 'ArrowRight' }, 3, starts, N, true)).toEqual({ index: 4, follow: false })
    expect(scrubberKeyDecision({ key: 'ArrowLeft' }, 3, starts, N, true)).toEqual({ index: 2, follow: false })
    expect(scrubberKeyDecision({ key: 'ArrowRight' }, N - 1, starts, N, true)).toEqual({ index: N - 1, follow: false }) // clamped at the top
    expect(scrubberKeyDecision({ key: 'ArrowLeft' }, 0, starts, N, true)).toEqual({ index: 0, follow: false })        // clamped at the bottom
  })
  it('jumps to the next/previous step boundary with Shift', () => {
    expect(scrubberKeyDecision({ key: 'ArrowRight', shiftKey: true }, 3, starts, N, true)).toEqual({ index: 5, follow: false })
    expect(scrubberKeyDecision({ key: 'ArrowLeft', shiftKey: true }, 7, starts, N, true)).toEqual({ index: 5, follow: false })
    expect(scrubberKeyDecision({ key: 'ArrowRight', shiftKey: true }, 12, starts, N, true)).toEqual({ index: N - 1, follow: false }) // no start follows → last action
  })
  it('Home goes to the first action; End re-glues to live only on a live run', () => {
    expect(scrubberKeyDecision({ key: 'Home' }, 9, starts, N, true)).toEqual({ index: 0, follow: false })
    expect(scrubberKeyDecision({ key: 'End' }, 3, starts, N, true)).toEqual({ index: N - 1, follow: true })
    expect(scrubberKeyDecision({ key: 'End' }, 3, starts, N, false)).toEqual({ index: N - 1, follow: false }) // terminal run stays put
  })
  it('L always jumps back to the live edge and follows, regardless of run state', () => {
    expect(scrubberKeyDecision({ key: 'l' }, 2, starts, N, false)).toEqual({ index: N - 1, follow: true })
    expect(scrubberKeyDecision({ key: 'L' }, 2, starts, N, true)).toEqual({ index: N - 1, follow: true })
  })
  it('returns null for a non-transport key and for an empty track', () => {
    expect(scrubberKeyDecision({ key: 'x' }, 0, starts, N, true)).toBeNull()
    expect(scrubberKeyDecision({ key: 'Enter' }, 0, starts, N, true)).toBeNull()
    expect(scrubberKeyDecision({ key: 'ArrowRight' }, 0, [], 0, true)).toBeNull()
  })
})
