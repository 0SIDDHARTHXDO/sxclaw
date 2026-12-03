// Computer safety model tests (PRD §11.2, points 3 & 5). Pure/node-env. Covers the access-scope
// order/labels/default, the locked "Always ask before" entries, the safety toggles + defaults, the
// minimum-gap slider bounds, and the read-only stop shortcuts.
import { describe, expect, it } from 'vitest'
import {
  ACCESS_SCOPE_LABEL,
  ACCESS_SCOPE_ORDER,
  ALWAYS_ASK_ITEMS,
  DEFAULT_ACCESS_SCOPE,
  MIN_ACTION_GAP_DEFAULT,
  MIN_ACTION_GAP_MAX,
  MIN_ACTION_GAP_MIN,
  MIN_ACTION_GAP_STEP,
  SAFETY_TOGGLES,
  STOP_SHORTCUTS,
  defaultAlwaysAsk,
  defaultSafetyToggles,
  formatActionGap,
  isAlwaysAskLocked,
} from './safetyModel'

describe('access scope', () => {
  it('is Off / Ask first / Allowed during runs, defaulting to Ask first', () => {
    expect(ACCESS_SCOPE_ORDER).toEqual(['off', 'ask-first', 'allowed-during-runs'])
    expect(ACCESS_SCOPE_LABEL['ask-first']).toBe('Ask first')
    expect(ACCESS_SCOPE_LABEL['allowed-during-runs']).toBe('Allowed during runs')
    expect(DEFAULT_ACCESS_SCOPE).toBe('ask-first')
  })
})

/* @APPEND-SAFETY-TEST */

describe('always-ask allowlist', () => {
  it('locks password fields and purchases on, leaves the rest editable', () => {
    expect(isAlwaysAskLocked('password-fields')).toBe(true)
    expect(isAlwaysAskLocked('purchases')).toBe(true)
    expect(isAlwaysAskLocked('sending-messages')).toBe(false)
    expect(isAlwaysAskLocked('deleting-files')).toBe(false)
    expect(isAlwaysAskLocked('system-settings')).toBe(false)
    expect(isAlwaysAskLocked('installing-software')).toBe(false)
  })
  it('has the six point-3 entries, all defaulting on', () => {
    expect(ALWAYS_ASK_ITEMS).toHaveLength(6)
    const d = defaultAlwaysAsk()
    expect(Object.values(d).every(Boolean)).toBe(true)
    expect(Object.keys(d)).toHaveLength(6)
  })
})

describe('safety toggles', () => {
  it('has the three point-5 toggles, all defaulting on', () => {
    expect(SAFETY_TOGGLES.map((t) => t.key)).toEqual(['pause-on-touch', 'show-each-action', 'hide-sensitive-fields'])
    const d = defaultSafetyToggles()
    expect(d['pause-on-touch']).toBe(true)
    expect(d['show-each-action']).toBe(true)
    expect(d['hide-sensitive-fields']).toBe(true)
  })
  it('carries help text for every toggle', () => {
    for (const t of SAFETY_TOGGLES) expect(t.help.length).toBeGreaterThan(0)
  })
})

describe('minimum action gap', () => {
  it('is 0–1000 ms, default 150, step 50', () => {
    expect([MIN_ACTION_GAP_MIN, MIN_ACTION_GAP_MAX, MIN_ACTION_GAP_STEP, MIN_ACTION_GAP_DEFAULT]).toEqual([0, 1000, 50, 150])
  })
  it('formats as milliseconds', () => {
    expect(formatActionGap(150)).toBe('150 ms')
  })
})

describe('stop shortcuts', () => {
  it('are the three read-only shortcuts', () => {
    expect(STOP_SHORTCUTS).toEqual([
      { keys: ['Ctrl', '.'], action: 'Stop' },
      { keys: ['Esc', 'Esc'], action: 'Take over' },
      { keys: ['Ctrl', 'Shift', '.'], action: 'Pause' },
    ])
  })
})

