import { describe, expect, it } from 'vitest'
import { formatDateTime } from './format-datetime'

/**
 * The reference formatter: exactly what the two former inline call sites produced
 * (ChatPane via `new Intl.DateTimeFormat(...).format`, MemoryPanel via the
 * spec-equivalent `Date.prototype.toLocaleString(...)`). Kept independent of the
 * module so the parity test would fail if the shared module ever drifted from the
 * "medium date + short time" contract every surface depends on.
 */
const reference = (ts: number): string =>
  new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' }).format(ts)

// A spread of epoch-millisecond moments: the Unix epoch, a fixed known instant, a
// pre-epoch (negative) timestamp, a fractional-millisecond value, a leap-day, a
// year boundary, and a far-future date — enough to exercise the formatter's date
// and clock components across a wide range without pinning to any one locale.
const TIMESTAMPS: readonly number[] = [
  0,
  1_000,
  Date.UTC(2026, 8, 25, 19, 59, 30),
  Date.UTC(2020, 1, 29, 0, 0, 0),
  Date.UTC(1999, 11, 31, 23, 59, 59),
  Date.UTC(2000, 0, 1, 0, 0, 0),
  Date.UTC(2100, 5, 15, 12, 34, 56),
  -86_400_000,
  1_600_000_000_123.5
]

describe('formatDateTime', () => {
  it('matches the reference "medium date + short time" formatter for every timestamp (drift guard)', () => {
    for (const ts of TIMESTAMPS) {
      expect(formatDateTime(ts)).toBe(reference(ts))
    }
  })

  it('is pure — the same timestamp yields the same string on repeated calls', () => {
    for (const ts of TIMESTAMPS) {
      expect(formatDateTime(ts)).toBe(formatDateTime(ts))
    }
  })

  it('returns a non-empty string for every timestamp', () => {
    for (const ts of TIMESTAMPS) {
      const out = formatDateTime(ts)
      expect(typeof out).toBe('string')
      expect(out.length).toBeGreaterThan(0)
    }
  })

  it('produces distinct strings for moments that differ by more than a minute', () => {
    const earlier = Date.UTC(2026, 8, 25, 9, 15, 0)
    const later = Date.UTC(2026, 8, 25, 21, 45, 0)
    expect(formatDateTime(earlier)).not.toBe(formatDateTime(later))
  })
})
