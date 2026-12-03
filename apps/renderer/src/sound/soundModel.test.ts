// Sound cues model tests (PRD §14.6). Pure, deterministic — fixed NOW, no Date.now.
import { describe, it, expect } from 'vitest'
import {
  SOUND_CUES,
  cueForEvent,
  cueMinGapMs,
  cueEnabled,
  defaultSoundSettings,
  shouldPlayCue,
  clampVolume,
  SOUND_MIN_GAP_MS,
  STRIKE_MIN_GAP_MS,
  type SoundSettings,
  type SoundContext,
} from './soundModel'

const NOW = 1_700_000_000_000
const OK: SoundContext = { muted: false, doNotDisturb: false }

function masterOn(): SoundSettings {
  const s = defaultSoundSettings()
  s.master = true
  return s
}

describe('defaultSoundSettings (§14.6)', () => {
  it('is off by default, Strike off, other cues on', () => {
    const s = defaultSoundSettings()
    expect(s.master).toBe(false)
    expect(s.cues.strike).toBe(false)
    expect(s.cues.wake).toBe(true)
    expect(s.cues.complete).toBe(true)
  })
})

describe('cueForEvent (§6.8 reaction table)', () => {
  it('maps each event to its cue', () => {
    expect(cueForEvent('summon')).toBe('wake')
    expect(cueForEvent('task-launched')).toBe('launch')
    expect(cueForEvent('action-committed')).toBe('strike')
    expect(cueForEvent('approval-requested')).toBe('needs-you')
    expect(cueForEvent('run-completed')).toBe('complete')
    expect(cueForEvent('run-failed')).toBe('error')
  })
})

describe('cueEnabled (master + Strike-off)', () => {
  it('needs the master switch on', () => {
    expect(cueEnabled(defaultSoundSettings(), 'wake')).toBe(false)
    expect(cueEnabled(masterOn(), 'wake')).toBe(true)
  })
  it('keeps Strike off until explicitly chosen even when master is on', () => {
    expect(cueEnabled(masterOn(), 'strike')).toBe(false)
    const s = masterOn()
    s.cues.strike = true
    expect(cueEnabled(s, 'strike')).toBe(true)
  })
})

describe('cueMinGapMs (§14.6 rate limits)', () => {
  it('is 800 ms for cues and 2 s for Strike', () => {
    expect(cueMinGapMs('wake')).toBe(SOUND_MIN_GAP_MS)
    expect(cueMinGapMs('wake')).toBe(800)
    expect(cueMinGapMs('strike')).toBe(STRIKE_MIN_GAP_MS)
    expect(cueMinGapMs('strike')).toBe(2000)
  })
})

describe('shouldPlayCue (§14.6)', () => {
  it('plays an enabled cue with no recent play', () => {
    expect(shouldPlayCue('wake', masterOn(), OK, null, NOW)).toBe(true)
  })
  it('respects OS mute and do-not-disturb', () => {
    expect(shouldPlayCue('wake', masterOn(), { muted: true, doNotDisturb: false }, null, NOW)).toBe(false)
    expect(shouldPlayCue('wake', masterOn(), { muted: false, doNotDisturb: true }, null, NOW)).toBe(false)
  })
  it('rate-limits the same cue to once per 800 ms', () => {
    expect(shouldPlayCue('wake', masterOn(), OK, NOW - 500, NOW)).toBe(false)
    expect(shouldPlayCue('wake', masterOn(), OK, NOW - 800, NOW)).toBe(true)
  })
  it('rate-limits Strike to once per 2 s', () => {
    const s = masterOn()
    s.cues.strike = true
    expect(shouldPlayCue('strike', s, OK, NOW - 1500, NOW)).toBe(false)
    expect(shouldPlayCue('strike', s, OK, NOW - 2000, NOW)).toBe(true)
  })
  it('stays silent when the cue toggle or master is off', () => {
    expect(shouldPlayCue('wake', defaultSoundSettings(), OK, null, NOW)).toBe(false)
    expect(shouldPlayCue('strike', masterOn(), OK, null, NOW)).toBe(false)
  })
})

describe('clampVolume', () => {
  it('clamps to 0..1 and treats NaN as 0', () => {
    expect(clampVolume(-0.5)).toBe(0)
    expect(clampVolume(1.7)).toBe(1)
    expect(clampVolume(0.4)).toBe(0.4)
    expect(clampVolume(Number.NaN)).toBe(0)
  })
})

describe('SOUND_CUES table (§14.6)', () => {
  it('has the six cues in order with their lengths', () => {
    expect(SOUND_CUES.map((c) => c.id)).toEqual(['wake', 'launch', 'strike', 'needs-you', 'complete', 'error'])
    expect(SOUND_CUES.find((c) => c.id === 'strike')?.lengthMs).toBe(40)
    expect(SOUND_CUES.find((c) => c.id === 'complete')?.lengthMs).toBe(420)
  })
})
