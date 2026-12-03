import { describe, expect, it } from 'vitest'
import { flattenSearchRows, visibleSearchRows } from './searchModel'
import type { CodeSearchHit } from '@openassist/shared-contracts'

const hit = (file: string, line: number): CodeSearchHit => ({ file, line, column: 1, preview: `match ${line}` })

describe('search result virtualization', () => {
  it('preserves file headers and hit order', () => {
    expect(flattenSearchRows([hit('a.ts', 1), hit('a.ts', 4), hit('b.ts', 2)])).toEqual([
      { kind: 'file', file: 'a.ts' },
      { kind: 'hit', file: 'a.ts', hit: hit('a.ts', 1), index: 0 },
      { kind: 'hit', file: 'a.ts', hit: hit('a.ts', 4), index: 1 },
      { kind: 'file', file: 'b.ts' },
      { kind: 'hit', file: 'b.ts', hit: hit('b.ts', 2), index: 0 },
    ])
  })

  it('keeps a bounded overscanned window for 50k matches', () => {
    const range = visibleSearchRows(50_001, 25_000 * 26)
    expect(range.start).toBe(24_992)
    expect(range.end).toBe(25_025)
    expect(range.end - range.start).toBeLessThan(64)
  })
})
