import { describe, it, expect } from 'vitest'
import { formatTaskDuration, formatRelativeTime, formatRelativeTimeLong } from './taskFormat'

const NOW = new Date(2026, 5, 15, 12, 0, 0).getTime()
const MIN = 60_000
const HOUR = 3_600_000
const DAY = 86_400_000

describe('formatTaskDuration', () => {
  it('is empty for unknown or non-positive', () => {
    expect(formatTaskDuration(undefined)).toBe('')
    expect(formatTaskDuration(0)).toBe('')
    expect(formatTaskDuration(-5)).toBe('')
  })
  it('formats seconds, minutes, hours', () => {
    expect(formatTaskDuration(45_000)).toBe('45s')
    expect(formatTaskDuration(80_000)).toBe('1m 20s')
    expect(formatTaskDuration(120_000)).toBe('2m')
    expect(formatTaskDuration(2 * HOUR + 5 * MIN)).toBe('2h 5m')
    expect(formatTaskDuration(2 * HOUR)).toBe('2h')
  })
})

describe('formatRelativeTime', () => {
  it('buckets just now / m / h / d and scheduled', () => {
    expect(formatRelativeTime(NOW + HOUR, NOW)).toBe('scheduled')
    expect(formatRelativeTime(NOW - 5_000, NOW)).toBe('just now')
    expect(formatRelativeTime(NOW - 5 * MIN, NOW)).toBe('5m ago')
    expect(formatRelativeTime(NOW - 2 * HOUR, NOW)).toBe('2h ago')
    expect(formatRelativeTime(NOW - 3 * DAY, NOW)).toBe('3d ago')
  })
  it('falls back to an absolute short date past a week', () => {
    const out = formatRelativeTime(NOW - 30 * DAY, NOW)
    expect(out).not.toMatch(/ago|just now|scheduled/)
  })
})

describe('formatRelativeTimeLong', () => {
  it('spells the unit and pluralizes', () => {
    expect(formatRelativeTimeLong(NOW - 1 * MIN, NOW)).toBe('1 minute ago')
    expect(formatRelativeTimeLong(NOW - 5 * MIN, NOW)).toBe('5 minutes ago')
    expect(formatRelativeTimeLong(NOW - 1 * HOUR, NOW)).toBe('1 hour ago')
    expect(formatRelativeTimeLong(NOW - 2 * HOUR, NOW)).toBe('2 hours ago')
    expect(formatRelativeTimeLong(NOW - 1 * DAY, NOW)).toBe('1 day ago')
  })
})
