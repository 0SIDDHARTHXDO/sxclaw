import { describe, expect, it } from 'vitest'
import { computeInlineHunks, hunkNewLines } from './inline-diff'

describe('computeInlineHunks', () => {
  it('returns no hunks for identical content', () => {
    expect(computeInlineHunks('a\nb\n', 'a\nb\n')).toEqual([])
  })

  it('maps a pure insertion to the line it follows', () => {
    expect(computeInlineHunks('a\nb\n', 'a\nnew\nb\n')).toEqual([
      { oldStart: 1, oldLines: 0, newStart: 2, newLines: 1 }
    ])
  })

  it('maps an insertion above line 1 to anchor 0', () => {
    expect(computeInlineHunks('b\n', 'new\nb\n')).toEqual([
      { oldStart: 0, oldLines: 0, newStart: 1, newLines: 1 }
    ])
  })

  it('maps a pure deletion to the removed old lines', () => {
    expect(computeInlineHunks('a\nb\nc\n', 'a\nc\n')).toEqual([
      { oldStart: 2, oldLines: 1, newStart: 2, newLines: 0 }
    ])
  })

  it('maps a replacement with both old and new ranges', () => {
    expect(computeInlineHunks('const answer = 41\nexport const main = () => answer\n', 'const answer = 42\nexport const main = () => answer\n')).toEqual([
      { oldStart: 1, oldLines: 1, newStart: 1, newLines: 1 }
    ])
  })

  it('keeps separate changed runs as separate hunks', () => {
    const before = 'a\nb\nc\nd\ne\n'
    const after = 'A\nb\nc\nd\nE\n'
    expect(computeInlineHunks(before, after)).toEqual([
      { oldStart: 1, oldLines: 1, newStart: 1, newLines: 1 },
      { oldStart: 5, oldLines: 1, newStart: 5, newLines: 1 }
    ])
  })

  it('handles repeated lines without inventing a change', () => {
    expect(computeInlineHunks('x\nx\nx\n', 'x\nx\nx\n')).toEqual([])
    expect(computeInlineHunks('x\nx\nx\n', 'x\ny\nx\n')).toEqual([
      { oldStart: 2, oldLines: 1, newStart: 2, newLines: 1 }
    ])
  })

  it('returns the exact proposed lines for a hunk', () => {
    const after = 'a\nnew one\nnew two\nb\n'
    const [hunk] = computeInlineHunks('a\nb\n', after)
    expect(hunk).toBeDefined()
    expect(hunkNewLines(after, hunk!)).toEqual(['new one', 'new two'])
  })
})
