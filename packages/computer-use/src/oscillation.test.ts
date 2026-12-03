import { describe, it, expect } from 'vitest'
import {
  detectOscillation,
  detectPingPongFocus,
  type OscillationSample,
} from './oscillation'

function sample(signature: string, ok = true): OscillationSample {
  return { signature, ok }
}

function history(...signatures: readonly string[]): readonly OscillationSample[] {
  return signatures.map((signature) => sample(signature))
}

describe('detectOscillation', () => {
  it('returns false for fewer than four samples', () => {
    expect(detectOscillation(history('a', 'b', 'a'))).toBe(false)
    expect(detectOscillation([])).toBe(false)
  })

  it('flags a tight A-B-A-B alternation of exactly four samples', () => {
    expect(
      detectOscillation(history('click:save', 'click:cancel', 'click:save', 'click:cancel')),
    ).toBe(true)
  })

  it('flags a longer A-B-A-B-A-B alternation', () => {
    expect(detectOscillation(history('a', 'b', 'a', 'b', 'a', 'b'))).toBe(true)
  })

  it('does not flag a monotonic history of distinct actions', () => {
    expect(detectOscillation(history('a', 'b', 'c', 'd'))).toBe(false)
  })

  it('does not flag pure repetition of a single signature', () => {
    // a === b short-circuit: this detector is alternation-specific, not repeat-detection
    expect(detectOscillation(history('a', 'a', 'a', 'a'))).toBe(false)
  })
  it('only inspects the trailing window, catching a recently-started oscillation', () => {
    const long = history('x', 'y', 'z', 'w', 'a', 'b', 'a', 'b', 'a', 'b')
    expect(detectOscillation(long)).toBe(true)
  })

  it('only inspects the trailing window, ignoring an oscillation that has since stopped', () => {
    const long = history('a', 'b', 'a', 'b', 'a', 'b', 'c', 'd', 'e', 'f')
    expect(detectOscillation(long)).toBe(false)
  })

  it('respects a custom window that still contains a full oscillation', () => {
    expect(detectOscillation(history('a', 'b', 'a', 'b', 'a', 'b'), 4)).toBe(true)
  })

  it('returns false when the custom window is too small to hold four samples', () => {
    // slice(-3) leaves only three samples, below the four-sample floor
    expect(detectOscillation(history('a', 'b', 'a', 'b', 'a', 'b'), 3)).toBe(false)
  })

  it('ignores the ok flag and keys purely on the signature', () => {
    const mixed: readonly OscillationSample[] = [
      sample('a', true),
      sample('b', false),
      sample('a', false),
      sample('b', true),
    ]
    expect(detectOscillation(mixed)).toBe(true)
  })

  it('detects the pair even when a stray trailing sample makes the length odd', () => {
    // the loop advances in complete pairs and stops before the unpaired tail element
    expect(detectOscillation(history('a', 'b', 'a', 'b', 'stray'))).toBe(true)
  })

  it('does not flag when the second half breaks the pattern', () => {
    expect(detectOscillation(history('a', 'b', 'a', 'c'))).toBe(false)
  })
})
describe('detectPingPongFocus', () => {
  it('returns false for fewer than four titles', () => {
    expect(detectPingPongFocus(['a', 'b', 'a'])).toBe(false)
    expect(detectPingPongFocus([])).toBe(false)
  })

  it('flags a W-X-W-X focus ping-pong', () => {
    expect(detectPingPongFocus(['Editor', 'Terminal', 'Editor', 'Terminal'])).toBe(true)
  })

  it('does not flag when all four titles are identical', () => {
    // recent[0] !== recent[1] fails, so a static focus is not ping-pong
    expect(detectPingPongFocus(['a', 'a', 'a', 'a'])).toBe(false)
  })

  it('does not flag four distinct titles', () => {
    expect(detectPingPongFocus(['a', 'b', 'c', 'd'])).toBe(false)
  })

  it('inspects only the trailing four titles', () => {
    expect(
      detectPingPongFocus(['intro', 'setup', 'Editor', 'Terminal', 'Editor', 'Terminal']),
    ).toBe(true)
  })

  it('resolves the trailing window on an odd-length history', () => {
    // slice(-4) of five titles → ['b','a','b','a'], a valid ping-pong
    expect(detectPingPongFocus(['a', 'b', 'a', 'b', 'a'])).toBe(true)
  })
})
