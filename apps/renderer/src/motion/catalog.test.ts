import { describe, expect, it } from 'vitest'
import { MOTION_CATALOG, MOTION_FAMILIES, canAnimateActivity, motionPreset } from './catalog'

describe('motion catalog', () => {
  it('defines 96 unique bounded presets across meaningful families', () => {
    expect(MOTION_CATALOG).toHaveLength(96)
    expect(new Set(MOTION_CATALOG.map((entry) => entry.id)).size).toBe(96)
    for (const family of MOTION_FAMILIES) expect(MOTION_CATALOG.filter((entry) => entry.family === family)).toHaveLength(8)
    expect(MOTION_CATALOG.every((entry) => entry.durationMs > 0 && entry.durationMs <= 1000 && entry.shift <= 8)).toBe(true)
  })
  it('selects deterministically without creating timers', () => {
    expect(motionPreset('code', 10).id).toBe('code.slide')
    expect(motionPreset('code', 10)).toEqual(motionPreset('code', 10))
  })
  it('never animates inactive, hidden, reduced-motion or low-effects surfaces', () => {
    const normal = { active: true, visible: true, reduced: false, lowEffects: false }
    expect(canAnimateActivity(normal)).toBe(true)
    expect(canAnimateActivity({ ...normal, active: false })).toBe(false)
    expect(canAnimateActivity({ ...normal, visible: false })).toBe(false)
    expect(canAnimateActivity({ ...normal, reduced: true })).toBe(false)
    expect(canAnimateActivity({ ...normal, lowEffects: true })).toBe(false)
  })
})
