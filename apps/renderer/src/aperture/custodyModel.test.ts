import { describe, expect, it } from 'vitest'
import {
  CUSTODY_APPROVAL_BREATHE_MS,
  CUSTODY_BRACKET_MS,
  CUSTODY_DENIED_MS,
  CUSTODY_EDGE_MS,
  CUSTODY_REMOVE_FACTOR,
  CUSTODY_SEAL_FADE_MS,
  CUSTODY_STATES,
  custodyColor,
  custodyCompletedVisual,
  custodyFrameVisual,
  custodyHasFrame,
  custodyPillVisual,
  custodyRemoveMs,
  custodySpineVisual,
  type CustodyState,
} from './custodyModel'

describe('custodyHasFrame', () => {
  it('shows a frame only while someone controls the computer', () => {
    expect(custodyHasFrame('off')).toBe(false)
    expect(custodyHasFrame('permission')).toBe(false)
    expect(custodyHasFrame('ready')).toBe(false)
    for (const s of ['agent', 'user', 'paused', 'approval', 'denied'] as CustodyState[]) {
      expect(custodyHasFrame(s)).toBe(true)
    }
  })
})

describe('custodyFrameVisual', () => {
  it('agent: 2 px volt-500 window line + volt-400 brackets, 70% screen border (3.6)', () => {
    const v = custodyFrameVisual('agent')
    expect(v).toMatchObject({ visible: true, edgeColor: 'var(--volt-500)', bracketColor: 'var(--volt-400)', windowStroke: 2, screenStroke: 3, screenOpacity: 0.7, windowOpacity: 1, dashed: false, breathe: false, bracketsOnly: false, transient: false })
  })

  it('user: text-primary at 60% window + white brackets, 35% screen border', () => {
    const v = custodyFrameVisual('user')
    expect(v.edgeColor).toBe('var(--text-primary)')
    expect(v.bracketColor).toBe('#FFFFFF')
    expect(v.windowOpacity).toBe(0.6)
    expect(v.screenOpacity).toBe(0.35)
  })

  it('paused is dashed neutral; approval breathes amber; denied is transient brackets-only red', () => {
    expect(custodyFrameVisual('paused')).toMatchObject({ dashed: true, edgeColor: 'var(--neutral-300)' })
    expect(custodyFrameVisual('approval')).toMatchObject({ breathe: true, edgeColor: 'var(--amber-400)' })
    expect(custodyFrameVisual('denied')).toMatchObject({ bracketsOnly: true, transient: true, edgeColor: 'var(--red-400)' })
  })

  it('off/permission/ready return a hidden frame', () => {
    for (const s of ['off', 'permission', 'ready'] as CustodyState[]) {
      expect(custodyFrameVisual(s).visible).toBe(false)
    }
  })

  it('the completed transient is a self-clearing seal-400 frame', () => {
    const v = custodyCompletedVisual()
    expect(v).toMatchObject({ visible: true, edgeColor: 'var(--seal-400)', transient: true })
  })
})

describe('custodyPillVisual', () => {
  it('is hidden until a control session is on screen', () => {
    for (const s of ['off', 'permission', 'ready'] as CustodyState[]) {
      expect(custodyPillVisual(s).visible).toBe(false)
    }
    for (const s of ['agent', 'user', 'paused', 'approval', 'denied'] as CustodyState[]) {
      expect(custodyPillVisual(s).visible).toBe(true)
    }
  })

  it('carries the right label and buttons per state (3.6 / 13.30)', () => {
    expect(custodyPillVisual('agent')).toMatchObject({ label: 'SXCLAW has control', actions: ['pause', 'takeover'], expands: false })
    expect(custodyPillVisual('user')).toMatchObject({ label: 'You have control', actions: ['handback'] })
    expect(custodyPillVisual('paused')).toMatchObject({ label: 'Paused', actions: ['resume', 'stop'] })
    expect(custodyPillVisual('approval')).toMatchObject({ label: 'Needs you', actions: ['deny', 'approve'], expands: true })
    expect(custodyPillVisual('denied').actions).toEqual(['opensettings'])
  })
})

describe('custodySpineVisual', () => {
  it('maps every state to its spine text and accent colour', () => {
    expect(custodySpineVisual('off')).toEqual({ glyph: 'off', text: 'Computer off', color: 'var(--text-tertiary)' })
    expect(custodySpineVisual('ready')).toMatchObject({ text: 'Ready', color: 'var(--volt-300)' })
    expect(custodySpineVisual('agent')).toMatchObject({ text: 'Agent control', color: 'var(--volt-500)' })
    expect(custodySpineVisual('user')).toMatchObject({ text: 'You', color: '#FFFFFF' })
    expect(custodySpineVisual('approval')).toMatchObject({ text: 'Needs you', color: 'var(--amber-400)' })
    expect(custodySpineVisual('denied')).toMatchObject({ text: 'Denied', color: 'var(--red-400)' })
  })
})

describe('custodyColor', () => {
  it('assigns a distinct accent to every state', () => {
    const colors = CUSTODY_STATES.map(custodyColor)
    expect(colors).toHaveLength(8)
    // permission and approval intentionally share amber; every other pair is distinct.
    expect(new Set(colors).size).toBe(7)
    expect(custodyColor('agent')).toBe('var(--volt-500)')
  })
})

describe('timing', () => {
  it('matches the 3.6 durations', () => {
    expect(CUSTODY_BRACKET_MS).toBe(220)
    expect(CUSTODY_EDGE_MS).toBe(280)
    expect(CUSTODY_SEAL_FADE_MS).toBe(600)
    expect(CUSTODY_DENIED_MS).toBe(1200)
    expect(CUSTODY_APPROVAL_BREATHE_MS).toBe(1400)
    expect(CUSTODY_REMOVE_FACTOR).toBe(0.66)
  })

  it('removal is 0.66x the appear duration', () => {
    expect(custodyRemoveMs(500)).toBe(330)
    expect(custodyRemoveMs(CUSTODY_BRACKET_MS + CUSTODY_EDGE_MS)).toBe(330)
  })
})
