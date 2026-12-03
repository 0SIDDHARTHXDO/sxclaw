import { describe, expect, it } from 'vitest'
import { visibleRegions, nextRegion, REGION_ORDER } from './regionModel'

describe('visibleRegions', () => {
  it('keeps Top Chrome, Stage, Spine always and toggles Rail/Inspector/toasts', () => {
    expect(visibleRegions({ rail: true, inspector: true, toasts: true })).toEqual(REGION_ORDER)
    expect(visibleRegions({ rail: false, inspector: false, toasts: false })).toEqual(['top-chrome', 'stage', 'spine'])
    expect(visibleRegions({ rail: true, inspector: false, toasts: false })).toEqual(['top-chrome', 'rail', 'stage', 'spine'])
  })
  it('appends toasts last, only while visible (§15.1)', () => {
    expect(visibleRegions({ rail: true, inspector: true, toasts: true })).toEqual([
      'top-chrome', 'rail', 'stage', 'inspector', 'spine', 'toasts',
    ])
    expect(visibleRegions({ rail: true, inspector: true, toasts: false })).not.toContain('toasts')
  })
})

describe('nextRegion', () => {
  it('cycles forward through all visible regions and wraps', () => {
    const v = { rail: true, inspector: true, toasts: false }
    expect(nextRegion('top-chrome', v, 1)).toBe('rail')
    expect(nextRegion('rail', v, 1)).toBe('stage')
    expect(nextRegion('inspector', v, 1)).toBe('spine')
    expect(nextRegion('spine', v, 1)).toBe('top-chrome')
  })
  it('cycles backward with Shift+F6', () => {
    const v = { rail: true, inspector: true, toasts: false }
    expect(nextRegion('top-chrome', v, -1)).toBe('spine')
    expect(nextRegion('stage', v, -1)).toBe('rail')
  })
  it('skips hidden regions (Focus mode hides the Rail; closed Inspector is skipped)', () => {
    const focus = { rail: false, inspector: false, toasts: false }
    expect(nextRegion('top-chrome', focus, 1)).toBe('stage')
    expect(nextRegion('stage', focus, 1)).toBe('spine')
    expect(nextRegion('spine', focus, 1)).toBe('top-chrome')
  })
  it('advances sensibly even when the current region is now hidden', () => {
    // Inspector had focus, then it closed: forward should land on Spine, backward on Stage.
    const v = { rail: true, inspector: false, toasts: false }
    expect(nextRegion('inspector', v, 1)).toBe('spine')
    expect(nextRegion('inspector', v, -1)).toBe('stage')
  })
  it('includes toasts in the cycle while visible, then wraps past it (§15.1)', () => {
    const v = { rail: true, inspector: true, toasts: true }
    expect(nextRegion('spine', v, 1)).toBe('toasts')
    expect(nextRegion('toasts', v, 1)).toBe('top-chrome') // wrap
    expect(nextRegion('top-chrome', v, -1)).toBe('toasts') // backward reaches it last
  })
  it('wraps Spine straight to Top Chrome when no toast is showing', () => {
    const v = { rail: true, inspector: true, toasts: false }
    expect(nextRegion('spine', v, 1)).toBe('top-chrome')
  })
})
