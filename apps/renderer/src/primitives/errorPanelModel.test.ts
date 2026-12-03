import { describe, expect, it } from 'vitest'
import {
  errorRole,
  backoffDelay,
  canAutoRetry,
  retryCountdownLabel,
  formatErrorDetails,
  initAutoRetry,
  tickAutoRetry,
  retryFailed,
  RETRY_BACKOFF_SECONDS,
  type AutoRetryState,
} from './errorPanelModel'

describe('errorRole', () => {
  it('asserts for user-caused errors, is polite otherwise', () => {
    expect(errorRole('user')).toBe('alert')
    expect(errorRole('system')).toBe('status')
  })
})

describe('backoffDelay / canAutoRetry', () => {
  it('follows the 1,2,5,10 schedule then stops', () => {
    expect(RETRY_BACKOFF_SECONDS).toEqual([1, 2, 5, 10])
    expect(backoffDelay(0)).toBe(1)
    expect(backoffDelay(1)).toBe(2)
    expect(backoffDelay(2)).toBe(5)
    expect(backoffDelay(3)).toBe(10)
    expect(backoffDelay(4)).toBeNull()
    expect(backoffDelay(-1)).toBeNull()
  })
  it('can retry only while the schedule has attempts', () => {
    expect(canAutoRetry(0)).toBe(true)
    expect(canAutoRetry(3)).toBe(true)
    expect(canAutoRetry(4)).toBe(false)
  })
})

describe('retryCountdownLabel', () => {
  it('formats whole seconds and clamps negatives to zero', () => {
    expect(retryCountdownLabel(5)).toBe('Retrying in 5 s')
    expect(retryCountdownLabel(0)).toBe('Retrying in 0 s')
    expect(retryCountdownLabel(-3)).toBe('Retrying in 0 s')
    expect(retryCountdownLabel(2.3)).toBe('Retrying in 3 s')
  })
  it('honours a custom template', () => {
    expect(retryCountdownLabel(2, 'in {s}s')).toBe('in 2s')
  })
})

describe('formatErrorDetails', () => {
  it('labels present fields in order and omits missing ones', () => {
    expect(formatErrorDetails({ code: 'E1', message: 'boom', time: '11:02', correlationId: 'x9' })).toBe(
      'Code: E1\nMessage: boom\nTime: 11:02\nCorrelation ID: x9',
    )
    expect(formatErrorDetails({ code: 'E1', correlationId: 'x9' })).toBe('Code: E1\nCorrelation ID: x9')
    expect(formatErrorDetails({})).toBe('')
  })
})

describe('auto-retry state machine', () => {
  it('counts down, fires, then advances through the schedule to stopped', () => {
    let s = initAutoRetry()
    expect(s).toEqual({ attempt: 0, secondsLeft: 1, phase: 'counting' })
    s = tickAutoRetry(s)
    expect(s).toEqual({ attempt: 0, secondsLeft: 0, phase: 'firing' })
    s = retryFailed(s)
    expect(s).toEqual({ attempt: 1, secondsLeft: 2, phase: 'counting' })
    // walk the remaining schedule: 2s, then 5s, then 10s, then stop
    s = retryFailed(s) // -> attempt 2, 5s
    expect(s).toMatchObject({ attempt: 2, secondsLeft: 5, phase: 'counting' })
    s = retryFailed(s) // -> attempt 3, 10s
    expect(s).toMatchObject({ attempt: 3, secondsLeft: 10, phase: 'counting' })
    s = retryFailed(s) // -> attempt 4, exhausted
    expect(s).toEqual({ attempt: 4, secondsLeft: 0, phase: 'stopped' })
  })
  it('ticks a multi-second countdown one second at a time', () => {
    let s: AutoRetryState = { attempt: 1, secondsLeft: 2, phase: 'counting' }
    s = tickAutoRetry(s)
    expect(s).toEqual({ attempt: 1, secondsLeft: 1, phase: 'counting' })
    s = tickAutoRetry(s)
    expect(s).toEqual({ attempt: 1, secondsLeft: 0, phase: 'firing' })
  })
  it('is a no-op once firing or stopped', () => {
    expect(tickAutoRetry({ attempt: 0, secondsLeft: 0, phase: 'firing' })).toEqual({ attempt: 0, secondsLeft: 0, phase: 'firing' })
    expect(tickAutoRetry({ attempt: 4, secondsLeft: 0, phase: 'stopped' })).toEqual({ attempt: 4, secondsLeft: 0, phase: 'stopped' })
  })
})
