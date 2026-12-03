import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ageFromDateOfBirth } from './ProfilePanel'

// ageFromDateOfBirth parses a `YYYY-MM-DD` date of birth into whole years, or
// null when it can't. The result depends on "now", so every age assertion runs
// under vi.setSystemTime with a pinned clock — otherwise the birthday-boundary
// and leap-year cases would flake as the real date advances. A fixed mid-year
// noon (15 Jun 2026, local) is the default; leap-year tests re-pin as needed.
const FIXED_NOW = new Date(2026, 5, 15, 12, 0, 0) // month index 5 == June

beforeEach(() => {
  vi.useFakeTimers()
  vi.setSystemTime(FIXED_NOW)
})

afterEach(() => {
  vi.useRealTimers()
})

describe('ageFromDateOfBirth — null / unparseable inputs', () => {
  it('returns null for null and for structurally incomplete strings', () => {
    expect(ageFromDateOfBirth(null)).toBe(null)
    expect(ageFromDateOfBirth('')).toBe(null) // splits to [''] -> NaN -> missing month/day
    expect(ageFromDateOfBirth('1990')).toBe(null) // no month/day
    expect(ageFromDateOfBirth('1990-06')).toBe(null) // no day
  })

  it('returns null when the parts are not numbers or form an invalid date', () => {
    expect(ageFromDateOfBirth('not-a-date')).toBe(null)
    expect(ageFromDateOfBirth('abc-def-ghi')).toBe(null) // NaN parts -> Invalid Date
    expect(ageFromDateOfBirth('-1990-06-15')).toBe(null) // leading '-' -> empty first part
  })
})

describe('ageFromDateOfBirth — birthday already reached this year', () => {
  it('counts the full age on the birthday and after it', () => {
    expect(ageFromDateOfBirth('1990-06-15')).toBe(36) // birthday is exactly today
    expect(ageFromDateOfBirth('1990-06-14')).toBe(36) // birthday was yesterday
    expect(ageFromDateOfBirth('1990-05-20')).toBe(36) // birthday was an earlier month
  })
})

describe('ageFromDateOfBirth — birthday not yet reached this year', () => {
  it('subtracts a year until the birthday arrives', () => {
    expect(ageFromDateOfBirth('1990-06-16')).toBe(35) // birthday is tomorrow
    expect(ageFromDateOfBirth('1990-12-25')).toBe(35) // birthday is a later month
  })

  it('treats a birth later this same year as not-yet-born (null), and today as age 0', () => {
    expect(ageFromDateOfBirth('2026-06-15')).toBe(0) // born exactly today
    expect(ageFromDateOfBirth('2026-12-01')).toBe(null) // "born" later in 2026 -> age -1 -> null
  })
})

describe('ageFromDateOfBirth — future dates and the sanity clamp', () => {
  it('returns null for a future year', () => {
    expect(ageFromDateOfBirth('2027-01-01')).toBe(null)
  })

  it('accepts ages up to 129 but rejects 130 and older as data errors', () => {
    expect(ageFromDateOfBirth('1897-06-15')).toBe(129) // exactly 129 today
    expect(ageFromDateOfBirth('1896-06-15')).toBe(null) // 130 -> clamped out
    expect(ageFromDateOfBirth('1800-01-01')).toBe(null) // absurdly old
  })
})

describe('ageFromDateOfBirth — leap-year (Feb 29) birthdays', () => {
  it('counts a Feb-29 birthday as reached once 1 March arrives', () => {
    vi.setSystemTime(new Date(2026, 2, 1, 12, 0, 0)) // 1 Mar 2026 (not a leap year)
    expect(ageFromDateOfBirth('2000-02-29')).toBe(26)
  })

  it('treats a Feb-29 birthday as not-yet-reached on 28 Feb of a non-leap year', () => {
    vi.setSystemTime(new Date(2026, 1, 28, 12, 0, 0)) // 28 Feb 2026
    expect(ageFromDateOfBirth('2000-02-29')).toBe(25)
  })
})
