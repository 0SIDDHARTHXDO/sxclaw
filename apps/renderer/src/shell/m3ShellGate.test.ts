// §16.4 M3 done-criteria gate: the Shell must lay out coherently at the two reference
// window sizes — 1180 x 720 (minimum) and 2560 x 1440. The Shell composes ShellFrame,
// which derives every column width from these pure functions, so asserting them here
// pins the responsive contract the assembled Shell relies on (no DOM render needed).
import { describe, expect, it } from 'vitest'
import {
  MIN_WINDOW_WIDTH,
  MIN_WINDOW_HEIGHT,
  MIN_STAGE_WIDTH,
  stageMetrics,
  availableStageWidth,
  inspectorMustOverlay,
} from './layoutModel'
import { RAIL_WIDTH_EXPANDED, RAIL_WIDTH_COLLAPSED } from './ShellFrame'

describe('M3 Shell gate — 1180 x 720 (minimum window)', () => {
  const W = 1180
  it('is exactly the declared minimum window size', () => {
    expect(W).toBe(MIN_WINDOW_WIDTH)
    expect(720).toBe(MIN_WINDOW_HEIGHT)
  })
  it('auto-collapses the Rail and overlays the Inspector below 1280', () => {
    const m = stageMetrics(W)
    expect(m.railAutoCollapsed).toBe(true)
    expect(m.inspectorOverlay).toBe(true)
    expect(inspectorMustOverlay(W, RAIL_WIDTH_COLLAPSED, m.inspectorDefaultWidth)).toBe(true)
  })
  it('never starves the Stage: the overlaying Inspector costs no column width', () => {
    const m = stageMetrics(W)
    const stage = availableStageWidth(W, RAIL_WIDTH_COLLAPSED, m.inspectorDefaultWidth, true)
    expect(stage).toBeGreaterThanOrEqual(MIN_STAGE_WIDTH)
    expect(stage).toBe(W - RAIL_WIDTH_COLLAPSED) // overlay ⇒ inspector subtracts nothing
  })
})

describe('M3 Shell gate — 2560 x 1440', () => {
  const W = 2560
  it('keeps the Rail expanded and pushes (does not overlay) the Inspector', () => {
    const m = stageMetrics(W)
    expect(m.railAutoCollapsed).toBe(false)
    expect(m.inspectorOverlay).toBe(false)
    expect(m.inspectorDefaultWidth).toBe(400)
    expect(m.missionThirdColumn).toBe(true)
    expect(inspectorMustOverlay(W, RAIL_WIDTH_EXPANDED, m.inspectorDefaultWidth)).toBe(false)
  })
  it('leaves a roomy Stage with the Rail + Inspector both inline', () => {
    const m = stageMetrics(W)
    const stage = availableStageWidth(W, RAIL_WIDTH_EXPANDED, m.inspectorDefaultWidth, true)
    expect(stage).toBe(W - RAIL_WIDTH_EXPANDED - m.inspectorDefaultWidth)
    expect(stage).toBeGreaterThanOrEqual(MIN_STAGE_WIDTH)
  })
})
