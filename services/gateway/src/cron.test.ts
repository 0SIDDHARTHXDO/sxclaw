import { describe, expect, it } from 'vitest'
import {
  computeCronNextRun,
  cronValidationIssue,
  previewCronSchedule,
  validateCronExpression
} from './cron'

describe('cron validation', () => {
  it.each([
    ['', /exactly 6 fields/i],
    ['*/5 * * * *', /exactly 6 fields/i],
    ['1 * * * * *', /seconds field must be 0/i],
    ['0 0 25 * * *', /invalid cron expression/i],
    ['0 0 12 1 * 1', /dayOfMonth and dayOfWeek/i]
  ])('rejects invalid expression %j', (expression, message) => {
    expect(() => validateCronExpression(expression, 'UTC')).toThrow(message)
  })

  it('normalizes and accepts strict six-field minute-precision expressions', () => {
    expect(validateCronExpression('  0   */5  *  *  *  *  ', 'UTC')).toBe('0 */5 * * * *')
  })

  it('rejects unsupported timezones with a structured issue', () => {
    try {
      validateCronExpression('0 0 12 * * *', 'Not/A_Real_Zone')
      throw new Error('Expected timezone validation to fail')
    } catch (error) {
      expect(cronValidationIssue(error)).toMatchObject({
        code: 'INVALID_TIMEZONE',
        path: 'timezone'
      })
    }
  })
})

describe('cron next-occurrence calculation', () => {
  it('is strictly after the supplied boundary', () => {
    const boundary = Date.parse('2026-01-01T12:00:00.000Z')
    expect(computeCronNextRun('0 0 12 * * *', 'UTC', boundary)).toBe(
      Date.parse('2026-01-02T12:00:00.000Z')
    )
  })

  it('calculates deterministic occurrences in an IANA timezone', () => {
    const boundary = Date.parse('2026-01-01T00:00:00.000Z')
    expect(computeCronNextRun('0 0 9 * * *', 'Asia/Kolkata', boundary)).toBe(
      Date.parse('2026-01-01T03:30:00.000Z')
    )
  })

  it('advances a spring-forward gap to the next valid local time', () => {
    const boundary = Date.parse('2026-03-08T06:59:59.000Z')
    expect(computeCronNextRun('0 30 2 * * *', 'America/New_York', boundary)).toBe(
      Date.parse('2026-03-08T07:30:00.000Z')
    )
  })

  it('runs a fall-back repeated local time once at its first occurrence', () => {
    const beforeFirst = Date.parse('2026-11-01T04:59:59.000Z')
    const afterFirst = Date.parse('2026-11-01T05:31:00.000Z')

    expect(computeCronNextRun('0 30 1 * * *', 'America/New_York', beforeFirst)).toBe(
      Date.parse('2026-11-01T05:30:00.000Z')
    )
    expect(computeCronNextRun('0 30 1 * * *', 'America/New_York', afterFirst)).toBe(
      Date.parse('2026-11-02T06:30:00.000Z')
    )
  })

  it('returns a bounded preview with explicit daylight-saving behavior', () => {
    const preview = previewCronSchedule(
      '0 0 9 * * 1-5',
      'America/New_York',
      Date.parse('2026-01-01T00:00:00.000Z'),
      3
    )

    expect(preview.nextOccurrences).toHaveLength(3)
    expect(preview.nextOccurrences[0]).toBeLessThan(preview.nextOccurrences[1] ?? 0)
    expect(preview.daylightSavingBehavior).toEqual({
      springForward: 'advance_to_next_valid_local_time',
      fallBack: 'run_once_at_first_occurrence'
    })
  })
})
