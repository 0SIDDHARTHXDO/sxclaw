// Steer Bar model tests (PRD §10.6). Pure logic only — the SteerBar component itself is not
// render-tested in the node vitest env (see the mission increment convention).
import { describe, expect, it } from 'vitest'
import type { CustodyState } from '../runtime'
import {
  ESC_DOUBLE_MS,
  answerAnnounce,
  answerChips,
  escTakeOver,
  isSteerPaused,
  pauseToggleLabel,
  steerControlsEnabled,
  steerMode,
  steerSendEnabled,
  sxclawHoldsCustody,
} from './steerBarModel'

describe('sxclawHoldsCustody', () => {
  it('is true only for the agent-driving state', () => {
    expect(sxclawHoldsCustody('agent')).toBe(true)
    const others: CustodyState[] = ['off', 'permission', 'ready', 'user', 'paused', 'approval', 'denied']
    for (const s of others) expect(sxclawHoldsCustody(s)).toBe(false)
  })
})

describe('escTakeOver', () => {
  it('fires within the window while SXCLAW holds custody', () => {
    expect(escTakeOver(0, 'agent')).toBe(true)
    expect(escTakeOver(ESC_DOUBLE_MS, 'agent')).toBe(true)
    expect(escTakeOver(ESC_DOUBLE_MS - 1, 'agent')).toBe(true)
  })
  it('does nothing past the window', () => {
    expect(escTakeOver(ESC_DOUBLE_MS + 1, 'agent')).toBe(false)
    expect(escTakeOver(5000, 'agent')).toBe(false)
  })
  it('does nothing when SXCLAW does not hold custody, however fast', () => {
    expect(escTakeOver(0, 'user')).toBe(false)
    expect(escTakeOver(10, 'off')).toBe(false)
    expect(escTakeOver(10, 'paused')).toBe(false)
  })
  it('rejects a negative gap (clock skew guard)', () => {
    expect(escTakeOver(-1, 'agent')).toBe(false)
  })
})

describe('steerMode', () => {
  it('is answer only when a question is open and the run is live', () => {
    expect(steerMode(true, false)).toBe('answer')
    expect(steerMode(false, false)).toBe('steer')
    expect(steerMode(true, true)).toBe('steer') // terminal run: never Answer mode
    expect(steerMode(false, true)).toBe('steer')
  })
})

describe('answerChips', () => {
  it('returns the provided options, dropping blanks', () => {
    expect(answerChips(['Yes', 'No'])).toEqual(['Yes', 'No'])
    expect(answerChips(['Yes', '  ', 'No'])).toEqual(['Yes', 'No'])
  })
  it('returns an empty list when the agent gave no options', () => {
    expect(answerChips(undefined)).toEqual([])
    expect(answerChips([])).toEqual([])
  })
})

describe('steerSendEnabled', () => {
  it('requires non-blank text', () => {
    expect(steerSendEnabled('go left')).toBe(true)
    expect(steerSendEnabled('')).toBe(false)
    expect(steerSendEnabled('   \n\t')).toBe(false)
  })
})

describe('steerControlsEnabled', () => {
  it('is enabled until the run is terminal', () => {
    expect(steerControlsEnabled(false)).toBe(true)
    expect(steerControlsEnabled(true)).toBe(false)
  })
})

describe('isSteerPaused / pauseToggleLabel', () => {
  it('detects the paused status', () => {
    expect(isSteerPaused('paused')).toBe(true)
    expect(isSteerPaused('running')).toBe(false)
    expect(isSteerPaused('waiting')).toBe(false)
  })
  it('labels the toggle by pause state', () => {
    expect(pauseToggleLabel(true)).toBe('Resume run')
    expect(pauseToggleLabel(false)).toBe('Pause run')
  })
})

describe('answerAnnounce', () => {
  it('prefixes the question for screen readers', () => {
    expect(answerAnnounce('Which file?')).toBe('SXCLAW asks: Which file?')
  })
})
