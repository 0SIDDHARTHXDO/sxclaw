import { describe, expect, it } from 'vitest'
import { positionTooltip, TOOLTIP_GAP, TOOLTIP_MAX_WIDTH, TOOLTIP_HIDE_MS } from './tooltipModel'

const VIEWPORT = { width: 1000, height: 800 }

describe('tooltip constants', () => {
  it('matches the 13.27 spec', () => {
    expect(TOOLTIP_GAP).toBe(6)
    expect(TOOLTIP_MAX_WIDTH).toBe(280)
    expect(TOOLTIP_HIDE_MS).toBe(80)
  })
})

describe('positionTooltip', () => {
  it('places the tip above and centred on the target by default', () => {
    const target = { x: 400, y: 400, width: 100, height: 40 }
    const tip = { width: 120, height: 30 }
    const pos = positionTooltip(target, tip, VIEWPORT)
    expect(pos.side).toBe('top')
    // centred: 400 + 50 - 60 = 390
    expect(pos.x).toBe(390)
    // above with 6px gap: 400 - 6 - 30 = 364
    expect(pos.y).toBe(364)
  })

  it('flips to the bottom when there is no room above', () => {
    const target = { x: 400, y: 10, width: 100, height: 40 }
    const tip = { width: 120, height: 30 }
    const pos = positionTooltip(target, tip, VIEWPORT)
    expect(pos.side).toBe('bottom')
    // below with gap: 10 + 40 + 6 = 56
    expect(pos.y).toBe(56)
  })

  it('stays on the preferred side when it fits even if the opposite also fits', () => {
    const target = { x: 400, y: 400, width: 100, height: 40 }
    const tip = { width: 120, height: 30 }
    expect(positionTooltip(target, tip, VIEWPORT, TOOLTIP_GAP, 'bottom').side).toBe('bottom')
  })

  it('honours a left/right preference and flips right when left overflows', () => {
    const target = { x: 5, y: 400, width: 40, height: 40 }
    const tip = { width: 120, height: 30 }
    const pos = positionTooltip(target, tip, VIEWPORT, TOOLTIP_GAP, 'left')
    expect(pos.side).toBe('right')
    // to the right: 5 + 40 + 6 = 51
    expect(pos.x).toBe(51)
  })

  it('clamps the cross-axis so a corner target never clips off-screen', () => {
    const target = { x: 0, y: 400, width: 20, height: 20 }
    const tip = { width: 200, height: 30 }
    const pos = positionTooltip(target, tip, VIEWPORT)
    // centred x would be 10 + 10 - 100 = -90; clamped up to the 4px margin
    expect(pos.x).toBe(4)
  })

  it('keeps the preferred side when neither side fits', () => {
    const target = { x: 400, y: 0, width: 100, height: 800 }
    const tip = { width: 120, height: 30 }
    // target fills the height: neither top nor bottom fits, so it stays on top (preferred)
    expect(positionTooltip(target, tip, VIEWPORT).side).toBe('top')
  })
})
