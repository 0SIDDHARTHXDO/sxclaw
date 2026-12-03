import { describe, expect, it } from 'vitest'
import { applyAcceptedHunks, computeHunks } from './code-hunk-diff'

const PATCH = '11111111-1111-4111-8111-111111111111'

describe('computeHunks', () => {
  it('computes stable identities for three independent changes', () => {
    const before = 'a\nb\nc\nd\ne\nf\ng\n'
    const after = 'A\nb\nc\nd\ne\nF\ng\n'
    const hunks = computeHunks(PATCH, 'src/x.ts', before, after)
    expect(hunks).toHaveLength(2)
    expect(new Set(hunks.map((hunk) => hunk.id)).size).toBe(2)
    expect(computeHunks(PATCH, 'src/x.ts', before, after).map((hunk) => hunk.id)).toEqual(hunks.map((hunk) => hunk.id))
    expect(computeHunks('22222222-2222-4222-8222-222222222222', 'src/x.ts', before, after)[0]?.id).not.toBe(hunks[0]?.id)
  })

  it('handles insertion, deletion and replacement ranges', () => {
    expect(computeHunks(PATCH, 'a.ts', 'a\nb\n', 'a\nnew\nb\n')).toEqual([
      expect.objectContaining({ oldStart: 1, oldLines: 0, newStart: 2, newLines: 1 })
    ])
    expect(computeHunks(PATCH, 'a.ts', 'a\nb\nc\n', 'a\nc\n')).toEqual([
      expect.objectContaining({ oldStart: 2, oldLines: 1, newStart: 2, newLines: 0 })
    ])
    const hunks = computeHunks(PATCH, 'a.ts', 'const a = 1\n', 'const a = 2\n')
    expect(hunks).toEqual([expect.objectContaining({ oldStart: 1, oldLines: 1, newStart: 1, newLines: 1 })])
  })
})

describe('applyAcceptedHunks', () => {
  it('applies only the accepted hunk and leaves rejected source untouched', () => {
    const before = 'a\nb\nc\nd\ne\nf\ng\n'
    const after = 'A\nb\nc\nd\ne\nF\ng\n'
    const hunks = computeHunks(PATCH, 'src/x.ts', before, after)
    const first = hunks[0]!
    const result = applyAcceptedHunks(before, after, hunks, new Set([first.id]))
    expect(result).toBe('A\nb\nc\nd\ne\nf\ng\n')
  })

  it('applies all accepted hunks, including an insertion', () => {
    const before = 'a\nb\nc\n'
    const after = 'a\nnew\nb\nC\n'
    const hunks = computeHunks(PATCH, 'src/x.ts', before, after)
    const result = applyAcceptedHunks(before, after, hunks, new Set(hunks.map((hunk) => hunk.id)))
    expect(result).toBe(after)
  })

  it('refuses a hunk that no longer matches the captured source', () => {
    const before = 'a\nb\n'
    const after = 'a\nc\n'
    const hunks = computeHunks(PATCH, 'src/x.ts', before, after)
    expect(() => applyAcceptedHunks('short', after, hunks, new Set(hunks.map((hunk) => hunk.id)))).toThrow(/no longer matches/u)
  })
})
