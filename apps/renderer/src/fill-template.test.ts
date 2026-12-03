import { describe, expect, it } from 'vitest'
import { fill } from './fill-template'

/**
 * Independent oracle for the drift guard: a hand-written left-to-right scanner
 * that reproduces the `{name}` contract without reusing the regex under test.
 * A token is `{` + `\w+` + `}`; the first `}` after a `{` closes the candidate,
 * an invalid or empty key is skipped, and an absent key leaves the literal token.
 */
function reference(template: string, values: Record<string, string>): string {
  let out = ''
  let i = 0
  while (i < template.length) {
    if (template[i] === '{') {
      const close = template.indexOf('}', i + 1)
      if (close > i) {
        const key = template.slice(i + 1, close)
        if (key.length > 0 && /^\w+$/u.test(key)) {
          out += values[key] ?? template.slice(i, close + 1)
          i = close + 1
          continue
        }
      }
    }
    out += template[i] ?? ''
    i += 1
  }
  return out
}

describe('fill', () => {
  it('replaces a single token with its value', () => {
    expect(fill('Hello {name}', { name: 'World' })).toBe('Hello World')
  })

  it('replaces several distinct tokens', () => {
    expect(fill('{a} and {b}', { a: 'one', b: 'two' })).toBe('one and two')
  })

  it('replaces every occurrence of a repeated token', () => {
    expect(fill('{x}-{x}-{x}', { x: '9' })).toBe('9-9-9')
  })

  it('leaves an unknown token in place literally', () => {
    expect(fill('keep {missing} here', { other: 'v' })).toBe('keep {missing} here')
  })

  it('uses an empty-string value (nullish, not truthy)', () => {
    expect(fill('[{x}]', { x: '' })).toBe('[]')
  })

  it('uses a falsy "0" value', () => {
    expect(fill('n={n}', { n: '0' })).toBe('n=0')
  })

  it('returns a token-free template unchanged', () => {
    expect(fill('nothing to do', {})).toBe('nothing to do')
  })

  it('returns an empty template unchanged', () => {
    expect(fill('', { a: 'x' })).toBe('')
  })

  it('handles adjacent tokens', () => {
    expect(fill('{a}{b}', { a: '1', b: '2' })).toBe('12')
  })

  it('accepts digits and underscores in a key name', () => {
    expect(fill('{item_2}', { item_2: 'ok' })).toBe('ok')
  })

  it('does not treat empty braces as a token', () => {
    expect(fill('a {} b', {})).toBe('a {} b')
  })

  it('does not treat a hyphenated name as a token', () => {
    expect(fill('{a-b}', { 'a-b': 'v' })).toBe('{a-b}')
  })

  it('inserts $-sequences from a value literally, not as replacement patterns', () => {
    expect(fill('{v}', { v: '$& $1 $$' })).toBe('$& $1 $$')
  })

  it('does not re-scan substituted text for further tokens', () => {
    expect(fill('{a}', { a: '{b}', b: 'X' })).toBe('{b}')
  })

  it('replaces tokens at the very start and end', () => {
    expect(fill('{s}mid{e}', { s: '<', e: '>' })).toBe('<mid>')
  })

  it('ignores extra keys not referenced by the template', () => {
    expect(fill('{a}', { a: '1', unused: '2' })).toBe('1')
  })

  it('matches an independent reference across many inputs', () => {
    const values = { a: 'A', b: '', n: '0', x: '{b}', d: '$&' }
    const inputs = [
      '',
      'plain',
      '{a}',
      '{a}{b}{n}',
      'x {a} y {missing} z',
      '{}',
      '{a-b}',
      '{{a}}',
      '{a{b}',
      '{a}}',
      'trailing {',
      'lone }',
      '{x} then {b}',
      '{d}-{d}',
      'C:\\path {a}:42'
    ]
    for (const input of inputs) {
      expect(fill(input, values)).toBe(reference(input, values))
    }
  })
})
