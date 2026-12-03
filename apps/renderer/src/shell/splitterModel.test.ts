import { describe, expect, it } from 'vitest'
import {
  clampSplit,
  snapSplit,
  splitterKey,
  applySplitterKey,
  SPLIT_STEP,
  SPLIT_STEP_COARSE,
  type SplitBounds,
} from './splitterModel'

const INSPECTOR: SplitBounds = { min: 300, max: 560, snap: [320, 360, 440] }

describe('clampSplit', () => {
  it('holds the value within [min, max]', () => {
    expect(clampSplit(280, INSPECTOR)).toBe(300)
    expect(clampSplit(600, INSPECTOR)).toBe(560)
    expect(clampSplit(400, INSPECTOR)).toBe(400)
  })
})

describe('snapSplit', () => {
  it('pulls to the nearest snap point within 8 px, else leaves it', () => {
    expect(snapSplit(356, INSPECTOR)).toBe(360) // within 8 of 360
    expect(snapSplit(400, INSPECTOR)).toBe(400) // 40 from every point -> free
    expect(snapSplit(322, INSPECTOR)).toBe(320)
  })
  it('clamps before snapping', () => {
    expect(snapSplit(700, INSPECTOR)).toBe(560)
  })
})

describe('splitterKey', () => {
  it('maps arrows to signed deltas and Shift to the coarse step', () => {
    expect(splitterKey('ArrowRight', false)).toEqual({ kind: 'delta', px: SPLIT_STEP })
    expect(splitterKey('ArrowLeft', false)).toEqual({ kind: 'delta', px: -SPLIT_STEP })
    expect(splitterKey('ArrowRight', true)).toEqual({ kind: 'delta', px: SPLIT_STEP_COARSE })
  })
  it('maps Home/End to jumps and ignores other keys', () => {
    expect(splitterKey('Home', false)).toEqual({ kind: 'jump', to: 'min' })
    expect(splitterKey('End', false)).toEqual({ kind: 'jump', to: 'max' })
    expect(splitterKey('Enter', false)).toBeNull()
  })
})

describe('applySplitterKey', () => {
  it('nudges within bounds for a right-docked (default) handle', () => {
    expect(applySplitterKey(400, 'ArrowRight', false, INSPECTOR)).toBe(408)
    expect(applySplitterKey(400, 'ArrowLeft', true, INSPECTOR)).toBe(368)
    expect(applySplitterKey(555, 'ArrowRight', false, INSPECTOR)).toBe(560) // clamps
  })
  it('inverts arrow direction for a left-edge handle (Inspector grows on ArrowLeft)', () => {
    expect(applySplitterKey(400, 'ArrowLeft', false, INSPECTOR, true)).toBe(408)
    expect(applySplitterKey(400, 'ArrowRight', false, INSPECTOR, true)).toBe(392)
  })
  it('jumps to min/max on Home/End and leaves the width on ignored keys', () => {
    expect(applySplitterKey(400, 'Home', false, INSPECTOR)).toBe(300)
    expect(applySplitterKey(400, 'End', false, INSPECTOR)).toBe(560)
    expect(applySplitterKey(400, 'Enter', false, INSPECTOR)).toBe(400)
  })
})
