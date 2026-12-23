import { describe, expect, it } from 'vitest'
import { calculate, numericReport } from './calculation'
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

it('checks summaries without changing the source order and rejects non-finite values', () => {
  const values = [16,2,6,4]
  const result = numericReport('summary',values)
  expect(result).toMatchObject({count:4,sum:28,mean:7,median:5,min:2,max:16,range:14})
  expect(result.population_stddev).toBeCloseTo(Math.sqrt(29))
  expect(values).toEqual([16,2,6,4])
  expect(calculate('median',[7,1,2])).toBe(2)
  expect(calculate('sum',[1e16,1,-1e16])).toBe(1)
  expect(calculate('median',[1e308,1e308])).toBe(1e308)
  expect(calculate('population_stddev',[0,0])).toBe(0)
  expect(() => numericReport('summary',new Array(3))).toThrow()
  expect(() => numericReport('summary',[NaN])).toThrow()
})
