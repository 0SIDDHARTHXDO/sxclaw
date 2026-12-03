import { describe, it, expect } from 'vitest'
import { parseExpectedState, parsePredicate } from './predicates'

function asState(raw: unknown) {
  const result = parseExpectedState(raw)
  if ('error' in result) throw new Error(`expected a state, got error: ${result.error}`)
  return result
}

function errorOf(raw: unknown): string {
  const result = parseExpectedState(raw)
  if (!('error' in result)) throw new Error('expected an error result, got a state')
  return result.error
}

const KINDS = [
  'window_title',
  'window_exists',
  'process_running',
  'file_exists',
  'file_contains',
  'element_exists',
  'element_enabled',
  'focus_is',
  'clipboard_contains',
  'http_ok',
  'screen_changed',
  'no_uac',
  'custom',
] as const

describe('parseExpectedState — rejection', () => {
  it('rejects a non-object', () => {
    expect(errorOf('nope')).toBe('expected_state must be an object with a summary.')
    expect(errorOf(42)).toContain('must be an object')
    expect(errorOf(null)).toContain('must be an object')
  })

  it('rejects a missing or non-string summary', () => {
    expect(errorOf({})).toBe('No action executes without a declared expected_state.summary.')
    expect(errorOf({ summary: 123 })).toContain('declared expected_state.summary')
  })

  it('rejects a whitespace-only summary', () => {
    expect(errorOf({ summary: '   ' })).toContain('declared expected_state.summary')
  })
})
describe('parseExpectedState — acceptance', () => {
  it('accepts a minimal valid state with an empty predicate list', () => {
    const state = asState({ summary: 'Save dialog closes' })
    expect(state.summary).toBe('Save dialog closes')
    expect(state.predicates).toEqual([])
    expect('settleMs' in state).toBe(false)
  })

  it('truncates an overlong summary to 400 characters', () => {
    const state = asState({ summary: 'a'.repeat(500) })
    expect(state.summary).toHaveLength(400)
  })

  it('ignores a non-array predicates field', () => {
    const state = asState({ summary: 'x', predicates: 'not-an-array' })
    expect(state.predicates).toEqual([])
  })

  it('parses and keeps only valid predicates', () => {
    const state = asState({
      summary: 'x',
      predicates: [{ kind: 'http_ok', target: 'https://a' }, { kind: 'bogus' }, 42],
    })
    expect(state.predicates).toHaveLength(1)
    expect(state.predicates[0]?.kind).toBe('http_ok')
  })

  it('rounds and clamps settleMs into [0, 5000]', () => {
    expect(asState({ summary: 'x', settleMs: 100.6 }).settleMs).toBe(101)
    expect(asState({ summary: 'x', settleMs: 99_999 }).settleMs).toBe(5000)
    expect(asState({ summary: 'x', settleMs: -50 }).settleMs).toBe(0)
  })

  it('drops a non-finite or non-numeric settleMs', () => {
    expect('settleMs' in asState({ summary: 'x', settleMs: Number.NaN })).toBe(false)
    expect('settleMs' in asState({ summary: 'x', settleMs: 'soon' })).toBe(false)
  })
})
describe('parsePredicate', () => {
  it('returns an empty array for non-objects', () => {
    expect(parsePredicate('x')).toEqual([])
    expect(parsePredicate(null)).toEqual([])
    expect(parsePredicate(42)).toEqual([])
  })

  it('rejects a missing or unknown kind', () => {
    expect(parsePredicate({})).toEqual([])
    expect(parsePredicate({ kind: 'teleport' })).toEqual([])
  })

  it('accepts every known predicate kind', () => {
    for (const kind of KINDS) {
      const parsed = parsePredicate({ kind })
      expect(parsed).toHaveLength(1)
      expect(parsed[0]?.kind).toBe(kind)
    }
  })

  it('carries through target, value and minChangePercent', () => {
    const [predicate] = parsePredicate({
      kind: 'file_contains',
      target: 'notes.txt',
      value: 'hello',
      minChangePercent: 12,
    })
    expect(predicate).toEqual({
      kind: 'file_contains',
      target: 'notes.txt',
      value: 'hello',
      minChangePercent: 12,
    })
  })

  it('omits optional fields that are the wrong type', () => {
    const [predicate] = parsePredicate({ kind: 'window_title', target: 42, minChangePercent: 'x' })
    expect(predicate?.kind).toBe('window_title')
    expect(predicate && 'target' in predicate).toBe(false)
    expect(predicate && 'minChangePercent' in predicate).toBe(false)
  })

  it('truncates an overlong target and value', () => {
    const [predicate] = parsePredicate({
      kind: 'file_contains',
      target: 'a'.repeat(600),
      value: 'b'.repeat(3000),
    })
    expect(predicate?.target).toHaveLength(500)
    expect(predicate?.value).toHaveLength(2000)
  })
})
