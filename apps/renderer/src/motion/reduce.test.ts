import { describe, expect, it } from 'vitest'
import { forMode, reduce, reducedMotionMs } from './reduce'
import { ease } from './motion'

describe('reduce', () => {
  it('turns a translate entrance into a 120 ms opacity cross-fade', () => {
    const v = { initial: { opacity: 0, y: 8 }, animate: { opacity: 1, y: 0, transition: { duration: 0.22 } } }
    const r = reduce(v)
    expect(r.initial).toEqual({ opacity: 0 })
    expect(r.animate?.opacity).toBe(1)
    expect(r.animate?.transition).toEqual({ duration: reducedMotionMs / 1000, ease: ease.standard })
    expect('y' in (r.animate ?? {})).toBe(false)
  })

  it('drops scale, x and filter, keeping only opacity', () => {
    const v = { initial: { opacity: 0, scale: 0.96, filter: 'blur(6px)' }, animate: { opacity: 1, scale: 1, x: 24, filter: 'blur(0px)' } }
    const r = reduce(v)
    expect(r.initial).toEqual({ opacity: 0 })
    expect(Object.keys(r.animate ?? {}).sort()).toEqual(['opacity', 'transition'])
  })

  it('leaves an absent phase absent (exit-only variant stays exit-only)', () => {
    const routeOut = { exit: { opacity: 0, y: -4, transition: { duration: 0.14 } } }
    const r = reduce(routeOut)
    expect(r.initial).toBeUndefined()
    expect(r.animate).toBeUndefined()
    expect(r.exit).toEqual({ opacity: 0, transition: { duration: reducedMotionMs / 1000, ease: ease.standard } })
  })

  it('defaults opacity to 0 for initial/exit and 1 for animate when unspecified', () => {
    const r = reduce({ initial: { y: 8 }, animate: { y: 0 }, exit: { y: -4 } })
    expect(r.initial).toEqual({ opacity: 0 })
    expect(r.animate?.opacity).toBe(1)
    expect(r.exit?.opacity).toBe(0)
  })

  it('honours an explicit opacity already present in a phase', () => {
    const r = reduce({ animate: { opacity: 0.5 } })
    expect(r.animate?.opacity).toBe(0.5)
  })
})

describe('forMode', () => {
  it('returns the variant unchanged in full mode (same reference)', () => {
    const v = { initial: { opacity: 0, y: 8 }, animate: { opacity: 1, y: 0 } }
    expect(forMode(v, 'full')).toBe(v)
  })
  it('returns the reduced variant in reduced mode', () => {
    const v = { initial: { opacity: 0, y: 8 }, animate: { opacity: 1, y: 0 } }
    const r = forMode(v, 'reduced')
    expect(r).not.toBe(v)
    expect(r.initial).toEqual({ opacity: 0 })
  })
})

describe('reducedMotionMs', () => {
  it('is 120 ms', () => {
    expect(reducedMotionMs).toBe(120)
  })
})
