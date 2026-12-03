import { describe, expect, it } from 'vitest'
import {
  applyInsertText,
  applyReplaceRange,
  applyReplaceSymbol,
  applyUnifiedDiff,
  countLineDelta,
  parseUnifiedDiff
} from './patch-engine'

describe('applyReplaceRange', () => {
  it('replaces an inclusive-start/exclusive-end range', () => {
    const result = applyReplaceRange('const x = 1\nconst y = 2\n', { line: 1, column: 7 }, { line: 1, column: 8 }, 'z')
    expect(result.ok && result.content).toBe('const z = 1\nconst y = 2\n')
  })

  it('preserves CRLF line endings', () => {
    const result = applyReplaceRange('a\r\nb\r\n', { line: 1, column: 1 }, { line: 1, column: 2 }, 'X')
    expect(result.ok && result.content).toBe('X\r\nb\r\n')
  })

  it('refuses a range outside the file', () => {
    const result = applyReplaceRange('a\n', { line: 9, column: 1 }, { line: 9, column: 2 }, 'x')
    expect(result.ok).toBe(false)
    expect(!result.ok && result.code).toBe('range')
  })

  it('refuses an inverted range', () => {
    const result = applyReplaceRange('abc\n', { line: 1, column: 3 }, { line: 1, column: 1 }, 'x')
    expect(result.ok).toBe(false)
    expect(!result.ok && result.code).toBe('range')
  })
})

describe('applyInsertText', () => {
  it('inserts at a position without deleting', () => {
    const result = applyInsertText('ab\n', { line: 1, column: 2 }, 'X')
    expect(result.ok && result.content).toBe('aXb\n')
  })
})

describe('applyReplaceSymbol', () => {
  it('replaces a brace-delimited function block', () => {
    const source = 'export function greet(name: string) {\n  return `hi ${name}`\n}\nconst other = 1\n'
    const result = applyReplaceSymbol(source, 'greet', 'export function greet(name: string) {\n  return name\n}')
    expect(result.ok && result.content).toBe('export function greet(name: string) {\n  return name\n}\nconst other = 1\n')
  })

  it('replaces a brace-free one-liner type alias', () => {
    const source = 'type Id = string\ntype Other = number\n'
    const result = applyReplaceSymbol(source, 'Id', 'type Id = string | number')
    expect(result.ok && result.content).toBe('type Id = string | number\ntype Other = number\n')
  })

  it('refuses an ambiguous symbol declared twice', () => {
    const source = 'function f() {}\nfunction f() {}\n'
    const result = applyReplaceSymbol(source, 'f', 'function f() { return 1 }')
    expect(result.ok).toBe(false)
    expect(!result.ok && result.code).toBe('ambiguous-symbol')
  })

  it('reports anchor-not-found for a missing symbol', () => {
    const result = applyReplaceSymbol('const a = 1\n', 'missing', 'const missing = 2')
    expect(result.ok).toBe(false)
    expect(!result.ok && result.code).toBe('anchor-not-found')
  })
})

describe('parseUnifiedDiff', () => {
  it('parses hunk headers and ignores file headers', () => {
    const hunks = parseUnifiedDiff('--- a/f\n+++ b/f\n@@ -1,2 +1,2 @@\n a\n-b\n+B\n')
    expect(hunks?.length).toBe(1)
    expect(hunks?.[0]?.oldStart).toBe(1)
  })

  it('returns null on malformed content', () => {
    expect(parseUnifiedDiff('not a diff at all')).toBeNull()
  })
})

describe('applyUnifiedDiff', () => {
  it('applies a clean hunk', () => {
    const result = applyUnifiedDiff('a\nb\nc\n', '@@ -1,3 +1,3 @@\n a\n-b\n+B\n c\n')
    expect(result.ok && result.content).toBe('a\nB\nc\n')
  })

  it('absorbs small line drift by searching around the hint', () => {
    const result = applyUnifiedDiff('x\nx\na\nb\nc\n', '@@ -1,3 +1,3 @@\n a\n-b\n+B\n c\n')
    expect(result.ok && result.content).toBe('x\nx\na\nB\nc\n')
  })

  it('reports diff-context when the anchor does not match', () => {
    const result = applyUnifiedDiff('totally\ndifferent\n', '@@ -1,3 +1,3 @@\n a\n-b\n+B\n c\n')
    expect(result.ok).toBe(false)
    expect(!result.ok && result.code).toBe('diff-context')
  })

  it('reports diff-parse on a malformed diff', () => {
    const result = applyUnifiedDiff('a\n', 'garbage')
    expect(result.ok).toBe(false)
    expect(!result.ok && result.code).toBe('diff-parse')
  })
})

describe('countLineDelta', () => {
  it('counts added and removed lines', () => {
    const delta = countLineDelta('a\nb\nc', 'a\nB\nc\nd')
    expect(delta.added).toBe(2) // B, d
    expect(delta.removed).toBe(1) // b
  })

  it('treats a create as all additions', () => {
    const delta = countLineDelta('', 'a\nb')
    expect(delta.added).toBe(2)
    expect(delta.removed).toBe(0)
  })
})
