// Custody Header model tests (PRD §11.2). Pure/node-env. Verifies the state→title map, the
// per-state control sets (ids, variants, keyboard hints), the workspace-named explanation, the
// task-link states, and the colour tie-back to the §3.6 custody model.
import { describe, expect, it } from 'vitest'
import { custodyColor, CUSTODY_STATES, type CustodyState } from '../aperture/custodyModel'
import {
  COMPUTER_CONTROL_LABEL,
  custodyHeaderContent,
  custodyHeaderControls,
  custodyHeaderExplanation,
  type ComputerControl,
} from './custodyHeaderModel'

describe('custodyHeaderContent titles', () => {
  it('uses the §11.2 verbatim titles', () => {
    expect(custodyHeaderContent('off', 'Research').title).toBe('Computer access is off')
    expect(custodyHeaderContent('permission', 'Research').title).toBe('Needs permission')
    expect(custodyHeaderContent('ready', 'Research').title).toBe('Ready')
    expect(custodyHeaderContent('agent', 'Research').title).toBe('SXCLAW has control')
    expect(custodyHeaderContent('user', 'Research').title).toBe('You have control')
    expect(custodyHeaderContent('paused', 'Research').title).toBe('Paused')
    expect(custodyHeaderContent('denied', 'Research').title).toBe('Access denied')
  })
})

/* @APPEND-CUSTODY-HEADER-TEST */

describe('custodyHeaderControls', () => {
  it('gives Turn on for off and Turn off for ready', () => {
    expect(custodyHeaderControls('off')).toEqual([{ control: 'turn-on', variant: 'primary' }])
    expect(custodyHeaderControls('ready')).toEqual([{ control: 'turn-off', variant: 'secondary' }])
  })
  it('gives Pause (secondary) + Take over (primary, Esc Esc) while the agent controls', () => {
    const c = custodyHeaderControls('agent')
    expect(c).toEqual([
      { control: 'pause', variant: 'secondary' },
      { control: 'takeover', variant: 'primary', keys: ['Esc', 'Esc'] },
    ])
  })
  it('gives Hand back (primary, Ctrl+Enter) while the user controls', () => {
    expect(custodyHeaderControls('user')).toEqual([
      { control: 'handback', variant: 'primary', keys: ['Ctrl', 'Enter'] },
    ])
  })
  it('gives Resume + Stop (danger-ghost) when paused', () => {
    expect(custodyHeaderControls('paused')).toEqual([
      { control: 'resume', variant: 'primary' },
      { control: 'stop', variant: 'danger-ghost' },
    ])
  })
  it('gives Deny + Approve for approval, and Open settings for denied', () => {
    expect(custodyHeaderControls('approval')).toEqual([
      { control: 'deny', variant: 'secondary' },
      { control: 'approve', variant: 'primary' },
    ])
    expect(custodyHeaderControls('denied')).toEqual([{ control: 'open-settings', variant: 'primary' }])
  })
  it('never omits controls for any custody state', () => {
    for (const s of CUSTODY_STATES) expect(custodyHeaderControls(s).length).toBeGreaterThan(0)
  })
})

describe('custodyHeaderExplanation', () => {
  it('names the workspace in the ready copy (§11.2 example)', () => {
    expect(custodyHeaderExplanation('ready', 'Research')).toBe(
      'SXCLAW can use your mouse and keyboard when a task needs it. In Research it asks first.',
    )
  })
  it('returns a non-empty line for every state', () => {
    for (const s of CUSTODY_STATES) expect(custodyHeaderExplanation(s, 'Research').length).toBeGreaterThan(0)
  })
})

describe('custodyHeaderContent misc', () => {
  it('shows the task link only during a control session', () => {
    const linked: CustodyState[] = ['agent', 'user', 'paused', 'approval']
    for (const s of CUSTODY_STATES) {
      expect(custodyHeaderContent(s, 'Research').showsTaskLink).toBe(linked.includes(s))
    }
  })
  it('carries the §3.6 custody colour', () => {
    for (const s of CUSTODY_STATES) {
      expect(custodyHeaderContent(s, 'Research').color).toBe(custodyColor(s))
    }
  })
  it('labels every control', () => {
    const all: ComputerControl[] = [
      'turn-on', 'turn-off', 'pause', 'takeover', 'handback', 'resume', 'stop', 'grant', 'approve', 'deny', 'open-settings',
    ]
    for (const c of all) expect(COMPUTER_CONTROL_LABEL[c].length).toBeGreaterThan(0)
  })
})

