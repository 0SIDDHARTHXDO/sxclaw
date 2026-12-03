import { describe, expect, it } from 'vitest'
import { EgressCounter, diffDigits } from './egress'

describe('EgressCounter', () => {
  it('starts at zero and reads "0 B egress" for an on-device-only session', () => {
    const c = new EgressCounter()
    expect(c.bytes).toBe(0)
    expect(c.events).toBe(0)
    expect(c.label).toBe('0 B egress')
  })

  it('accumulates bytes and counts events, formatting the running total', () => {
    const c = new EgressCounter()
    c.add(500)
    c.add(600)
    expect(c.bytes).toBe(1100)
    expect(c.events).toBe(2)
    expect(c.label).toBe('1.1 KB egress')
  })

  it('ignores negative, zero, and non-finite deltas', () => {
    const c = new EgressCounter(100)
    c.add(-5)
    c.add(0)
    c.add(Number.NaN)
    c.add(Number.POSITIVE_INFINITY)
    expect(c.bytes).toBe(100)
    expect(c.events).toBe(0)
  })
})

describe('diffDigits', () => {
  it('flags only the digits that changed, aligned from the right', () => {
    const d = diffDigits('1099', '1100')
    expect(d.map((x) => x.char).join('')).toBe('1100')
    // Units and tens rolled (9→0, 9→0), hundreds rolled (0→1), thousands held.
    expect(d.map((x) => x.changed)).toEqual([false, true, true, true])
  })

  it('treats new leading characters as changed when the number grows a digit', () => {
    const d = diffDigits('9', '10')
    expect(d.map((x) => x.changed)).toEqual([true, true])
  })

  it('marks nothing changed when the string is identical', () => {
    expect(diffDigits('1.2 KB', '1.2 KB').every((x) => !x.changed)).toBe(true)
  })
})
