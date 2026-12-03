import { describe, expect, it } from 'vitest'
import { foldAscii, normalizeNewlines, toSingleLine, tokenize } from './text'

describe('foldAscii', () => {
  it('lowercases only ASCII A–Z and leaves digits, symbols, and lowercase untouched', () => {
    expect(foldAscii('Hello, WORLD 42!')).toBe('hello, world 42!')
  })

  it('preserves length by never folding non-ASCII uppercase code points', () => {
    // String.prototype.toLowerCase() expands 'İ' (U+0130) into two code units; foldAscii must not.
    const source = 'İÉÀ_ABZ'
    const folded = foldAscii(source)
    expect(folded).toBe('İÉÀ_abz')
    expect(folded.length).toBe(source.length)
  })

  it('is idempotent and maps the empty string to the empty string', () => {
    expect(foldAscii('')).toBe('')
    expect(foldAscii(foldAscii('MixedCASE'))).toBe(foldAscii('MixedCASE'))
  })
})

describe('tokenize', () => {
  it('folds case and splits on any non-alphanumeric character', () => {
    expect(tokenize('Hello, World!')).toEqual(['hello', 'world'])
  })

  it('keeps digits inside alphanumeric runs and splits on the hyphen', () => {
    expect(tokenize('Item42 build-v2')).toEqual(['item42', 'build', 'v2'])
  })

  it('treats non-ASCII letters as delimiters because the pattern is [a-z0-9]', () => {
    expect(tokenize('café déjà')).toEqual(['caf', 'd', 'j'])
  })

  it('returns an empty array for empty or punctuation-only input', () => {
    expect(tokenize('')).toEqual([])
    expect(tokenize('  ...--!!  ')).toEqual([])
  })

  it('caps each token at 64 characters, splitting a longer run', () => {
    expect(tokenize('a'.repeat(64))).toEqual(['a'.repeat(64)])
    expect(tokenize('b'.repeat(65))).toEqual(['b'.repeat(64), 'b'])
    expect(tokenize('c'.repeat(130))).toEqual(['c'.repeat(64), 'c'.repeat(64), 'cc'])
  })
})
describe('normalizeNewlines', () => {
  it('rewrites CRLF sequences to a single LF', () => {
    expect(normalizeNewlines('a\r\nb\r\nc')).toBe('a\nb\nc')
  })

  it('rewrites a lone CR to LF', () => {
    expect(normalizeNewlines('a\rb')).toBe('a\nb')
  })

  it('leaves existing LFs and newline-free strings unchanged', () => {
    expect(normalizeNewlines('a\nb')).toBe('a\nb')
    expect(normalizeNewlines('single line')).toBe('single line')
    expect(normalizeNewlines('')).toBe('')
  })
})

describe('toSingleLine', () => {
  it('trims each line and joins non-empty lines with a single space', () => {
    expect(toSingleLine('  a  \n  b  ')).toBe('a b')
  })

  it('drops blank and whitespace-only lines', () => {
    expect(toSingleLine('a\n\n   \nb')).toBe('a b')
  })

  it('normalizes CRLF before collapsing', () => {
    expect(toSingleLine('first\r\nsecond')).toBe('first second')
  })

  it('collapses empty or all-whitespace input to an empty string', () => {
    expect(toSingleLine('')).toBe('')
    expect(toSingleLine('   \n\t\n  ')).toBe('')
  })
})
