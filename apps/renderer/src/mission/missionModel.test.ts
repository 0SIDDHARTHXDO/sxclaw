// Mission Control model tests (PRD §10.2 / §10.12 / §10.13 / §10.14). Pure logic only (renderer node
// vitest env). Fixtures feed real AgentEvents through the projection so RunState stays contract-accurate.
import { describe, expect, it } from 'vitest'
import { applyEvents, emptyRunStore, getRun, type AgentEvent, type RunState, type RunStore } from '../runtime'
import {
  DETAIL_COLUMN_PX, INSPECTOR_PX, MISSION_TABS, RUN_HEADER_H, RUN_HEADER_H_SHORT, SCRUBBER_H,
  SCRUBBER_H_SHORT, STEP_TRACK_MAX, STEP_TRACK_MIN, approvalNeededAnnouncement, bottomSurface,
  missionHotkey, missionLayout, missionTabByKey, scrubberVisible, stageKind, stepChangeAnnouncement,
  stepTrackWidthPx, type HotkeyInput,
} from './missionModel'

const T0 = Date.parse('2026-01-01T00:00:00.000Z')
const iso = (ms: number): string => new Date(ms).toISOString()
type RawEvent = { type: AgentEvent['type']; [k: string]: unknown }
function feed(partials: RawEvent[]): RunStore {
  const base = { runId: 'r1', taskId: 't1', workspaceId: 'w1' }
  const events = partials.map((p, i) => ({ ...base, seq: i, at: iso(T0 + i * 1000), ...p }) as unknown as AgentEvent)
  return applyEvents(emptyRunStore(), events)
}
const run = (store: RunStore): RunState => getRun(store, 'r1')!
const started = (mode: string): RawEvent => ({ type: 'run.started', mode, modelId: 'm1', profileId: 'p1', origin: 'composer' })

// Live: plan of 3, working on step 2.
const live = (mode = 'act'): RunStore => feed([
  started(mode),
  { type: 'plan.proposed', steps: [{ stepId: 's1', title: 'Gather' }, { stepId: 's2', title: 'Fill the expense form' }, { stepId: 's3', title: 'Send' }] },
  { type: 'step.started', stepId: 's1', index: 0, total: 3 },
  { type: 'step.completed', stepId: 's1', status: 'done' },
  { type: 'step.started', stepId: 's2', index: 1, total: 3 },
])
const done = (): RunStore => feed([
  started('act'),
  { type: 'plan.proposed', steps: [{ stepId: 's1', title: 'A' }] },
  { type: 'step.started', stepId: 's1', index: 0, total: 1 },
  { type: 'step.completed', stepId: 's1', status: 'done' },
  { type: 'run.completed', outputs: [], summary: 'ok' },
])

const key = (over: Partial<HotkeyInput>): HotkeyInput =>
  ({ key: '', mod: false, shift: false, inInput: false, stageFocused: false, hasCustody: false, ...over })

describe('MISSION_TABS', () => {
  it('is the five §10.2 Inspector tabs in order, Now first', () => {
    expect(MISSION_TABS.map((t) => t.id)).toEqual(['now', 'approvals', 'context', 'messages', 'log'])
  })
})

describe('missionTabByKey (§10.13 Inspector tablist keyboard)', () => {
  it('Right advances and Left retreats through the tabs', () => {
    expect(missionTabByKey('ArrowRight', 'now')).toBe('approvals')
    expect(missionTabByKey('ArrowLeft', 'approvals')).toBe('now')
  })
  it('wraps at both ends', () => {
    expect(missionTabByKey('ArrowRight', 'log')).toBe('now')
    expect(missionTabByKey('ArrowLeft', 'now')).toBe('log')
  })
  it('Home/End jump to the first/last tab', () => {
    expect(missionTabByKey('Home', 'context')).toBe('now')
    expect(missionTabByKey('End', 'context')).toBe('log')
  })
  it('returns null for any other key so the browser keeps it', () => {
    expect(missionTabByKey('Enter', 'now')).toBeNull()
    expect(missionTabByKey(' ', 'now')).toBeNull()
    expect(missionTabByKey('Tab', 'now')).toBeNull()
    expect(missionTabByKey('a', 'now')).toBeNull()
  })
})

describe('bottomSurface / scrubberVisible / stageKind', () => {
  it('steer while live, completion once terminal', () => {
    expect(bottomSurface(run(live()))).toBe('steer')
    expect(bottomSurface(run(done()))).toBe('completion')
  })
  it('scrubber hides + stage reads in Ask mode only', () => {
    expect(scrubberVisible(run(live('act')))).toBe(true)
    expect(scrubberVisible(run(live('ask')))).toBe(false)
    expect(stageKind(run(live('ask')))).toBe('ask')
    expect(stageKind(run(live('act')))).toBe('run')
  })
})

describe('stepTrackWidthPx', () => {
  it('is 38% of the Stage, clamped 320–440', () => {
    expect(stepTrackWidthPx(1000)).toBe(380)
    expect(stepTrackWidthPx(400)).toBe(STEP_TRACK_MIN) // 152 → floored to 320
    expect(stepTrackWidthPx(4000)).toBe(STEP_TRACK_MAX) // 1520 → capped at 440
  })
})

describe('missionLayout', () => {
  it('reference band (1440×900): inspector open, track clamped, no detail column', () => {
    const l = missionLayout(1440, 900, true, 1000)
    expect(l.inspectorOpenByDefault).toBe(true)
    expect(l.detailColumn).toBe(false)
    expect(l.stepTrackPx).toBe(380)
    expect(l.railCollapsed).toBe(true) // live && < 1680
    expect(l.scrubberH).toBe(SCRUBBER_H)
    expect(l.headerH).toBe(RUN_HEADER_H)
  })
  it('narrow band (≤1439): inspector auto-closes, track at the 320 minimum, rail stays put when idle', () => {
    const l = missionLayout(1300, 900, false, 1300)
    expect(l.inspectorOpenByDefault).toBe(false)
    expect(l.stepTrackPx).toBe(STEP_TRACK_MIN)
    expect(l.railCollapsed).toBe(false)
  })
  it('rail does not collapse at 1680+ even while live', () => {
    expect(missionLayout(1920, 900, true, 1400).railCollapsed).toBe(false)
  })
  it('ultra-wide (2560+): detail column appears', () => {
    expect(missionLayout(2560, 1200, true, 1600).detailColumn).toBe(true)
  })
  it('short viewport (<800): scrubber + header shrink', () => {
    const l = missionLayout(1440, 760, false, 1000)
    expect(l.scrubberH).toBe(SCRUBBER_H_SHORT)
    expect(l.headerH).toBe(RUN_HEADER_H_SHORT)
  })
  it('exposes the fixed column widths', () => {
    expect(DETAIL_COLUMN_PX).toBe(420)
    expect(INSPECTOR_PX).toBe(360)
  })
})

describe('missionHotkey (§10.13)', () => {
  it('modifier chords fire even while typing', () => {
    expect(missionHotkey(key({ mod: true, key: '.', inInput: true }))).toBe('stop')
    expect(missionHotkey(key({ mod: true, shift: true, key: '.', inInput: true }))).toBe('pause-resume')
    expect(missionHotkey(key({ mod: true, key: '/', inInput: true }))).toBe('focus-steer')
  })
  it('Ctrl+Enter hands back only with custody', () => {
    expect(missionHotkey(key({ mod: true, key: 'Enter', hasCustody: true }))).toBe('hand-back')
    expect(missionHotkey(key({ mod: true, key: 'Enter', hasCustody: false }))).toBeNull()
  })
  it('Space pauses only from the Stage, never in an input', () => {
    expect(missionHotkey(key({ key: ' ', stageFocused: true }))).toBe('pause-resume')
    expect(missionHotkey(key({ key: ' ', stageFocused: true, inInput: true }))).toBeNull()
    expect(missionHotkey(key({ key: ' ', stageFocused: false }))).toBeNull()
  })
  it('bare J/K/L/F navigate; Shift adds the action variants; inputs suppress them', () => {
    expect(missionHotkey(key({ key: 'j' }))).toBe('next-step')
    expect(missionHotkey(key({ key: 'k' }))).toBe('prev-step')
    expect(missionHotkey(key({ key: 'J', shift: true }))).toBe('next-action')
    expect(missionHotkey(key({ key: 'K', shift: true }))).toBe('prev-action')
    expect(missionHotkey(key({ key: 'l' }))).toBe('jump-live')
    expect(missionHotkey(key({ key: 'f' }))).toBe('toggle-follow')
    expect(missionHotkey(key({ key: 'j', inInput: true }))).toBeNull()
  })
  it('returns null for keys it does not own', () => {
    expect(missionHotkey(key({ key: 'x' }))).toBeNull()
    expect(missionHotkey(key({ mod: true, key: 'a' }))).toBeNull()
  })
})

describe('announcements (§10.14)', () => {
  it('step change names the number and the active step title', () => {
    expect(stepChangeAnnouncement(live(), run(live()))).toBe('Step 2 of 3 started: Fill the expense form')
  })
  it('is empty when no step is active', () => {
    expect(stepChangeAnnouncement(done(), run(done()))).toBe('')
  })
  it('approval-needed line is assertive-ready and gated on the flag', () => {
    expect(approvalNeededAnnouncement(true)).toBe('SXCLAW needs your approval')
    expect(approvalNeededAnnouncement(false)).toBe('')
  })
})
