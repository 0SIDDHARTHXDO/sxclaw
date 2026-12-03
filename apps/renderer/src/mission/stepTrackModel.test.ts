import { describe, expect, it } from 'vitest'
import { stepTrackKeyDecision } from './stepTrackModel'

describe('stepTrackKeyDecision (§10.3 step spine keyboard)', () => {
  const ids = ['s1', 's2', 's3']

  it('moves focus one row on Up/Down, clamped at the ends (no wrap)', () => {
    expect(stepTrackKeyDecision('ArrowDown', ids, 's1', false)).toEqual({ kind: 'focus', id: 's2' })
    expect(stepTrackKeyDecision('ArrowUp', ids, 's2', false)).toEqual({ kind: 'focus', id: 's1' })
    expect(stepTrackKeyDecision('ArrowDown', ids, 's3', false)).toEqual({ kind: 'focus', id: 's3' }) // clamped
    expect(stepTrackKeyDecision('ArrowUp', ids, 's1', false)).toEqual({ kind: 'focus', id: 's1' })   // clamped
  })

  it('Home/End jump to the first/last step', () => {
    expect(stepTrackKeyDecision('Home', ids, 's2', false)).toEqual({ kind: 'focus', id: 's1' })
    expect(stepTrackKeyDecision('End', ids, 's2', false)).toEqual({ kind: 'focus', id: 's3' })
  })

  it('Enter/Space toggle the focused step regardless of state', () => {
    expect(stepTrackKeyDecision('Enter', ids, 's2', false)).toEqual({ kind: 'toggle', id: 's2' })
    expect(stepTrackKeyDecision(' ', ids, 's2', true)).toEqual({ kind: 'toggle', id: 's2' })
  })

  it('Right toggles only a collapsed step; Left toggles only an expanded one', () => {
    expect(stepTrackKeyDecision('ArrowRight', ids, 's2', false)).toEqual({ kind: 'toggle', id: 's2' })
    expect(stepTrackKeyDecision('ArrowRight', ids, 's2', true)).toEqual({ kind: 'none' })  // already expanded
    expect(stepTrackKeyDecision('ArrowLeft', ids, 's2', true)).toEqual({ kind: 'toggle', id: 's2' })
    expect(stepTrackKeyDecision('ArrowLeft', ids, 's2', false)).toEqual({ kind: 'none' }) // already collapsed
  })

  it('L jumps back to the live step', () => {
    expect(stepTrackKeyDecision('l', ids, 's2', false)).toEqual({ kind: 'live' })
    expect(stepTrackKeyDecision('L', ids, 's2', false)).toEqual({ kind: 'live' })
  })

  it('an unknown current id starts from the top for Up/Down', () => {
    expect(stepTrackKeyDecision('ArrowDown', ids, 'zzz', false)).toEqual({ kind: 'focus', id: 's2' }) // idx→0, +1
    expect(stepTrackKeyDecision('ArrowUp', ids, 'zzz', false)).toEqual({ kind: 'focus', id: 's1' })   // idx→0, clamped
  })

  it('returns null for any other key and for an empty track', () => {
    expect(stepTrackKeyDecision('Tab', ids, 's1', false)).toBeNull()
    expect(stepTrackKeyDecision('x', ids, 's1', false)).toBeNull()
    expect(stepTrackKeyDecision('ArrowDown', [], 's1', false)).toBeNull()
  })
})
