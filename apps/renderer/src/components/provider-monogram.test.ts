import { describe, expect, it } from 'vitest'
import { providerMonogram } from './provider-monogram'

/**
 * The pre-extraction inline expression, kept here independently so the parity
 * test fails if the shared helper ever drifts from it for ordinary input. This
 * is exactly what both call sites used to compute (ProviderSettings on
 * `provider.label`, SearchProviderSettings on `provider.kind ?? '?'`).
 */
const inline = (source: string): string => source.slice(0, 2).toUpperCase()

// Realistic provider labels / kinds: none carry surrounding whitespace, so the
// shared helper must be byte-for-byte the old inline result for every one.
const CLEAN_SOURCES: readonly string[] = [
  'OpenAI',
  'anthropic',
  'google',
  'Azure OpenAI',
  'openai-compatible',
  'x',
  'AB',
  'ollama',
  '?'
]

describe('providerMonogram', () => {
  it('equals the pre-extraction inline `slice(0,2).toUpperCase()` for every ordinary source (parity guard)', () => {
    for (const source of CLEAN_SOURCES) {
      expect(providerMonogram(source)).toBe(inline(source))
    }
  })

  it('falls back to "?" for null, undefined, empty, or all-whitespace sources', () => {
    expect(providerMonogram(null)).toBe('?')
    expect(providerMonogram(undefined)).toBe('?')
    expect(providerMonogram('')).toBe('?')
    expect(providerMonogram('   ')).toBe('?')
    expect(providerMonogram('\t\n')).toBe('?')
  })

  it('trims surrounding whitespace before taking the monogram (no blank leading glyph)', () => {
    expect(providerMonogram('  openai')).toBe('OP')
    expect(providerMonogram('openai  ')).toBe('OP')
    expect(providerMonogram(' x')).toBe('X')
  })

  it('uppercases and never returns more than two characters', () => {
    for (const source of [...CLEAN_SOURCES, '  spaced  ', 'z']) {
      const out = providerMonogram(source)
      expect(out.length).toBeLessThanOrEqual(2)
      expect(out).toBe(out.toUpperCase())
    }
  })

  it('returns a single character for a single-character source', () => {
    expect(providerMonogram('a')).toBe('A')
    expect(providerMonogram('5')).toBe('5')
  })
})
