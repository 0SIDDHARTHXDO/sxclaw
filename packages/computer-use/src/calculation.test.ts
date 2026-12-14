import { describe, expect, it } from 'vitest'
import { calculate } from './calculation'
import { unresolvedActionFailures } from './safety'

describe('desktop operator numeric checks', () => {
  it('checks totals, averages, products and signed percentage changes', () => {
    expect(calculate('sum', [12, 8, -3])).toBe(17)
    expect(calculate('mean', [4, 6, 8])).toBe(6)
    expect(calculate('product', [4, 1.5])).toBe(6)
    expect(calculate('percent_change', [80, 60])).toBe(-25)
  })
  it('rejects invalid input, divide-by-zero and overflow', () => {
    for (const values of [[], [0, 5], ['1', 2], [Infinity, 1], [5]]) {
      expect(() => calculate('percent_change', values)).toThrow()
    }
    expect(() => calculate('product', [1e308, 10])).toThrow()
  })
  it('keeps recovery attempts per target and clears a failure after that action succeeds', () => {
    const action = { name: 'click', signature: 'a', ok: false }
    expect(unresolvedActionFailures([action, { ...action, signature: 'b', ok: true }, action], 'click', 'a')).toBe(2)
    expect(unresolvedActionFailures([action, { ...action, ok: true }, action], 'click', 'a')).toBe(1)
  })
})
