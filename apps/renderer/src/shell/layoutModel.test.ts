import { describe, expect, it } from 'vitest'
import {
  stageMetrics,
  availableStageWidth,
  inspectorMustOverlay,
  MIN_STAGE_WIDTH,
} from './layoutModel'

describe('stageMetrics', () => {
  it('returns the reference layout at 1440-1919', () => {
    expect(stageMetrics(1440)).toMatchObject({ sidePadding: 32, topPadding: 24, gutter: 24, railAutoCollapsed: false })
    expect(stageMetrics(1600)).toMatchObject({ sidePadding: 32, inspectorDefaultWidth: 360 })
  })
  it('auto-collapses the Rail and overlays the Inspector below 1280', () => {
    expect(stageMetrics(1180)).toMatchObject({ railAutoCollapsed: true, inspectorOverlay: true, sidePadding: 16, gutter: 16 })
    expect(stageMetrics(1279)).toMatchObject({ railAutoCollapsed: true, inspectorOverlay: true })
    expect(stageMetrics(1280)).toMatchObject({ railAutoCollapsed: false, inspectorOverlay: false, sidePadding: 24, topPadding: 20 })
  })
  it('widens the Inspector default at 1920 and adds the third column at 2560', () => {
    expect(stageMetrics(1920)).toMatchObject({ sidePadding: 40, inspectorDefaultWidth: 400, missionThirdColumn: false })
    expect(stageMetrics(2560)).toMatchObject({ sidePadding: 48, topPadding: 32, gutter: 32, missionThirdColumn: true })
  })
})

describe('availableStageWidth', () => {
  it('subtracts the Rail and a pushing Inspector', () => {
    // 1600 wide, rail 232, inspector 360 open, not overlaying
    expect(availableStageWidth(1600, 232, 360, true)).toBe(1600 - 232 - 360)
    // inspector closed: only the rail is subtracted
    expect(availableStageWidth(1600, 232, 360, false)).toBe(1600 - 232)
  })
  it('does not subtract an overlaying Inspector and never goes below the Stage minimum', () => {
    // below 1280 the inspector overlays, so it costs nothing
    expect(availableStageWidth(1200, 56, 360, true)).toBe(1200 - 56)
    expect(availableStageWidth(700, 232, 360, true)).toBe(MIN_STAGE_WIDTH)
  })
})

describe('inspectorMustOverlay', () => {
  it('forces overlay below 1280 regardless of arithmetic', () => {
    expect(inspectorMustOverlay(1200, 56, 360)).toBe(true)
  })
  it('forces overlay when pushing would starve the Stage', () => {
    // 1000 - 232 - 360 = 408 < 560 -> must overlay (this width also overlays by breakpoint)
    expect(inspectorMustOverlay(1440, 232, 700)).toBe(true) // 1440-232-700=508 < 560
    expect(inspectorMustOverlay(1600, 232, 360)).toBe(false) // 1600-232-360=1008 ok
  })
})
