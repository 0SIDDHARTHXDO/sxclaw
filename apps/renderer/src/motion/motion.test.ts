import { describe, expect, it } from 'vitest'
import { cssEase, duration, ease, exitFactor, exitMs, ms, spring, stagger } from './motion'

describe('ms', () => {
  it('converts duration tokens to integer milliseconds', () => {
    expect(ms('instant')).toBe(0)
    expect(ms('micro')).toBe(80)
    expect(ms('fast')).toBe(140)
    expect(ms('normal')).toBe(220)
    expect(ms('cinematic')).toBe(780)
    expect(ms('ambient')).toBe(900)
  })
})

describe('cssEase', () => {
  it('emits cubic-bezier for curved easings', () => {
    expect(cssEase('standard')).toBe('cubic-bezier(0.2, 0, 0, 1)')
    expect(cssEase('enter')).toBe('cubic-bezier(0.05, 0.7, 0.1, 1)')
  })
  it('collapses the identity curve to the linear keyword', () => {
    expect(cssEase('linear')).toBe('linear')
  })
})

describe('exitMs', () => {
  it('is 0.66x the entrance, rounded', () => {
    expect(exitMs(220)).toBe(145)
    expect(exitMs(140)).toBe(92)
    expect(exitFactor).toBe(0.66)
  })
})

describe('token invariants (PRD 6.12)', () => {
  it('durations increase monotonically', () => {
    const order = [duration.instant, duration.micro, duration.fast, duration.normal, duration.moderate, duration.slow, duration.cinematic, duration.ambient]
    for (let i = 1; i < order.length; i++) expect(order[i]! >= order[i - 1]!).toBe(true)
  })
  it('strike is the stiffest, lightest spring', () => {
    expect(spring.strike.stiffness).toBe(1100)
    expect(spring.strike.mass).toBe(0.7)
  })
  it('the standard easing matches the PRD curve', () => {
    expect(ease.standard).toEqual([0.2, 0, 0, 1])
  })
  it('stagger caps at 8 items', () => {
    expect(stagger.maxItems).toBe(8)
  })
})
