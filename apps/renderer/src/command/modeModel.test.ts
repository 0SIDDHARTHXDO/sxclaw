import { describe, expect, it } from 'vitest'
import {
  MODE_ORDER,
  MODE_DEFS,
  DEFAULT_MODE,
  availableModes,
  modeFromAltKey,
  moveMode,
  modeShortcutNumber,
  modeCanStrike,
  needsAutopilotGuard,
  isCompactModeSwitch,
} from './modeModel'

function alt(key: string, over: Partial<{ altKey: boolean; ctrlKey: boolean; metaKey: boolean }> = {}) {
  return { altKey: true, ctrlKey: false, metaKey: false, key, ...over }
}

describe('mode defs', () => {
  it('act is the default and only ask cannot strike (§9.4)', () => {
    expect(DEFAULT_MODE).toBe('act')
    expect(MODE_ORDER).toEqual(['ask', 'plan', 'act', 'autopilot'])
    expect(modeCanStrike('ask')).toBe(false)
    expect(modeCanStrike('plan')).toBe(true)
    expect(modeCanStrike('act')).toBe(true)
    expect(modeCanStrike('autopilot')).toBe(true)
  })

  it('every mode has a label, glyph, description, and approvals', () => {
    for (const mode of MODE_ORDER) {
      const def = MODE_DEFS[mode]
      expect(def.label.length).toBeGreaterThan(0)
      expect(def.glyph.length).toBeGreaterThan(0)
      expect(def.description.length).toBeGreaterThan(0)
      expect(def.approvals.length).toBeGreaterThan(0)
    }
  })
})
describe('availableModes', () => {
  it('read-only workspaces offer only Ask (§9.5)', () => {
    expect(availableModes(true)).toEqual(['ask'])
    expect(availableModes(false)).toEqual(MODE_ORDER)
  })
})

describe('modeFromAltKey', () => {
  it('maps Alt+1..4 to the mode order (§9.12)', () => {
    expect(modeFromAltKey(alt('1'))).toBe('ask')
    expect(modeFromAltKey(alt('2'))).toBe('plan')
    expect(modeFromAltKey(alt('3'))).toBe('act')
    expect(modeFromAltKey(alt('4'))).toBe('autopilot')
  })

  it('rejects out-of-range, non-numeric, and modified chords', () => {
    expect(modeFromAltKey(alt('5'))).toBeNull()
    expect(modeFromAltKey(alt('0'))).toBeNull()
    expect(modeFromAltKey(alt('a'))).toBeNull()
    expect(modeFromAltKey(alt('2', { ctrlKey: true }))).toBeNull()
    expect(modeFromAltKey(alt('2', { metaKey: true }))).toBeNull()
    expect(modeFromAltKey({ altKey: false, ctrlKey: false, metaKey: false, key: '2' })).toBeNull()
  })
})

describe('moveMode', () => {
  it('moves and wraps across the full order', () => {
    expect(moveMode('ask', 1)).toBe('plan')
    expect(moveMode('autopilot', 1)).toBe('ask')
    expect(moveMode('ask', -1)).toBe('autopilot')
    expect(moveMode('act', -1)).toBe('plan')
  })

  it('collapses to ask when the workspace is read-only', () => {
    expect(moveMode('ask', 1, true)).toBe('ask')
    expect(moveMode('act', -1, true)).toBe('ask')
  })
})

describe('modeShortcutNumber', () => {
  it('is 1-based over the mode order', () => {
    expect(modeShortcutNumber('ask')).toBe(1)
    expect(modeShortcutNumber('autopilot')).toBe(4)
  })
})

describe('needsAutopilotGuard', () => {
  it('guards the first Autopilot use per workspace (§9.4 item 7)', () => {
    expect(needsAutopilotGuard('autopilot', [], 'w1')).toBe(true)
    expect(needsAutopilotGuard('autopilot', ['w1'], 'w1')).toBe(false)
    expect(needsAutopilotGuard('autopilot', ['w2'], 'w1')).toBe(true)
    expect(needsAutopilotGuard('act', [], 'w1')).toBe(false)
  })
})

describe('isCompactModeSwitch', () => {
  it('collapses to a chip+menu below 1280 px (§13.7)', () => {
    expect(isCompactModeSwitch(1279)).toBe(true)
    expect(isCompactModeSwitch(1280)).toBe(false)
    expect(isCompactModeSwitch(1920)).toBe(false)
  })
})
