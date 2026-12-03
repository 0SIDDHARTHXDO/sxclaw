// Tests for the Automations screen pure model (PRD §11.8). Node vitest env — pure logic only.
// A fixed `now` (2026-06-15T12:00 local, a Monday) makes the date math deterministic; assertions
// avoid wall-clock exactness and check ordering, counts, spacing, and labels instead.
import { describe, it, expect } from 'vitest'
import {
  TRIGGER_ORDER, TRIGGER_LABEL, TRIGGER_GLYPH, CADENCE_ORDER, RESULT_GLYPH, RESULT_WORD,
  TIMEOUT_ORDER, MAX_RUN_HISTORY, NEXT_RUNS_COUNT, DAY_MS,
  newAutomation, emptyTrigger, defaultSchedule, sampleAutomations,
  scheduleLabel, triggerSentence, automationSentence, modeChipLabel, isEventDriven,
  parseHHMM, isValidHHMM, nextRuns, relativeTimeLabel, absoluteTimeLabel, durationLabel,
  lastRun, lastResultLabel, nextRunLabel, nextRunAbsoluteLabel, failuresLast24h, runOutputsLabel,
  toggleEnabled, setAutopilot, duplicateName, duplicateAutomation, sortAutomations,
  automationFieldErrors, hasFieldErrors, canRunNow, automationRowAccessibleLabel, isCustomEmpty,
  runHistoryDocksBeside, matchAutomationShortcut, moveAutomationSelection,
  type Automation, type Trigger,
} from './automationsModel'

// A Monday at 12:00 local time.
const NOW = new Date(2026, 5, 15, 12, 0, 0, 0).getTime()

const sched = (over: Partial<ReturnType<typeof defaultSchedule>>): Trigger => ({
  ...emptyTrigger('schedule'),
  schedule: { ...defaultSchedule(), ...over },
})

describe('constants + factories', () => {
  it('exposes five triggers with labels and glyphs', () => {
    expect(TRIGGER_ORDER).toHaveLength(5)
    for (const k of TRIGGER_ORDER) {
      expect(TRIGGER_LABEL[k]).toBeTruthy()
      expect(TRIGGER_GLYPH[k]).toBeTruthy()
    }
  })
  it('has five cadences and four run results', () => {
    expect(CADENCE_ORDER).toHaveLength(5)
    expect(Object.keys(RESULT_WORD)).toHaveLength(4)
    expect(Object.keys(RESULT_GLYPH)).toHaveLength(4)
  })
  it('timeout order leads with "wait indefinitely" (null)', () => {
    expect(TIMEOUT_ORDER[0]).toBeNull()
    expect(TIMEOUT_ORDER).toContain(30)
    expect(TIMEOUT_ORDER).toContain(480)
  })
  it('newAutomation is a disabled, empty, schedule automation', () => {
    const a = newAutomation('x1')
    expect(a.enabled).toBe(false)
    expect(a.trigger.kind).toBe('schedule')
    expect(a.runs).toHaveLength(0)
    expect(a.autopilot).toBe(false)
    expect(hasFieldErrors(automationFieldErrors(a))).toBe(true) // no name/intent yet
  })
  it('sampleAutomations returns four with recent, offset runs', () => {
    const list = sampleAutomations(NOW)
    expect(list).toHaveLength(4)
    expect(list.every((a) => a.runs.every((r) => r.startedAt < NOW))).toBe(true)
    expect(list.map((a) => a.trigger.kind).sort()).toEqual(['app-event', 'at-login', 'folder', 'schedule'])
  })
})

describe('sentences + labels', () => {
  it('scheduleLabel reads in plain language', () => {
    expect(scheduleLabel({ cadence: 'weekdays', time: '09:00', weekday: 1, dayOfMonth: 1 })).toBe('Every weekday at 09:00')
    expect(scheduleLabel({ cadence: 'weekly', time: '09:00', weekday: 1, dayOfMonth: 1 })).toBe('Every Monday at 09:00')
    expect(scheduleLabel({ cadence: 'hourly', time: '09:00', weekday: 1, dayOfMonth: 1 })).toBe('Every hour')
    expect(scheduleLabel({ cadence: 'monthly', time: '08:30', weekday: 1, dayOfMonth: 3 })).toBe('On day 3 each month at 08:30')
  })
  it('triggerSentence covers every kind', () => {
    expect(triggerSentence(sched({ cadence: 'weekdays' }))).toBe('Every weekday at 09:00')
    expect(triggerSentence({ ...emptyTrigger('folder'), folder: { folder: 'Reports', pattern: '*.pdf' } }))
      .toBe('When a file matching *.pdf appears in Reports')
    expect(triggerSentence({ ...emptyTrigger('app-event'), appEvent: { description: 'an email from accounting@ arrives', skillId: null } }))
      .toBe('When an email from accounting@ arrives')
    expect(triggerSentence(emptyTrigger('at-login'))).toBe('At login')
    expect(triggerSentence(emptyTrigger('manual'))).toBe('Manually')
  })
  it('automationSentence joins trigger and intent, lowercasing the intent', () => {
    const a = { ...newAutomation('a'), trigger: sched({ cadence: 'weekdays' }), task: { intent: 'Summarise new PDFs in Reports', contextChips: [], mode: 'act' as const, agentId: null, modelId: null } }
    expect(automationSentence(a)).toBe('Every weekday at 09:00, summarise new PDFs in Reports')
  })
  it('automationSentence omits the comma when intent is empty', () => {
    const a = { ...newAutomation('a'), trigger: emptyTrigger('at-login') }
    expect(automationSentence(a)).toBe('At login')
  })
  it('modeChipLabel maps to the Mode label', () => {
    expect(modeChipLabel('act')).toBe('Act')
    expect(modeChipLabel('ask')).toBe('Ask')
  })
  it('isEventDriven is true for folder/app-event/manual only', () => {
    expect(isEventDriven('folder')).toBe(true)
    expect(isEventDriven('manual')).toBe(true)
    expect(isEventDriven('schedule')).toBe(false)
    expect(isEventDriven('at-login')).toBe(false)
  })
})

describe('time parsing + next runs', () => {
  it('parseHHMM and isValidHHMM validate 24h times', () => {
    expect(parseHHMM('09:30')).toEqual({ h: 9, m: 30 })
    expect(isValidHHMM('23:59')).toBe(true)
    expect(isValidHHMM('24:00')).toBe(false)
    expect(isValidHHMM('9am')).toBe(false)
    expect(isValidHHMM('09:60')).toBe(false)
  })
  it('nextRuns returns the requested count, strictly increasing and future', () => {
    const runs = nextRuns(sched({ cadence: 'daily', time: '09:00' }), NOW, NEXT_RUNS_COUNT)
    expect(runs).toHaveLength(NEXT_RUNS_COUNT)
    expect(runs.every((t) => t > NOW)).toBe(true)
    for (let i = 1; i < runs.length; i++) expect(runs[i]!).toBeGreaterThan(runs[i - 1]!)
  })
  it('daily runs are spaced one day apart', () => {
    const runs = nextRuns(sched({ cadence: 'daily', time: '09:00' }), NOW, 3)
    expect(runs[1]! - runs[0]!).toBe(DAY_MS)
    expect(runs[2]! - runs[1]!).toBe(DAY_MS)
  })
  it('weekdays never lands on a weekend', () => {
    const runs = nextRuns(sched({ cadence: 'weekdays', time: '09:00' }), NOW, 6)
    for (const t of runs) {
      const dow = new Date(t).getDay()
      expect(dow).toBeGreaterThanOrEqual(1)
      expect(dow).toBeLessThanOrEqual(5)
    }
  })
  it('weekly lands only on the chosen weekday, one week apart', () => {
    const runs = nextRuns(sched({ cadence: 'weekly', time: '09:00', weekday: 3 }), NOW, 3)
    for (const t of runs) expect(new Date(t).getDay()).toBe(3)
    expect(runs[1]! - runs[0]!).toBe(7 * DAY_MS)
  })
  it('hourly runs are one hour apart and future', () => {
    const runs = nextRuns(sched({ cadence: 'hourly', time: '09:00' }), NOW, 3)
    expect(runs.every((t) => t > NOW)).toBe(true)
    expect(runs[1]! - runs[0]!).toBe(3_600_000)
  })
  it('event-driven triggers have no scheduled next runs', () => {
    expect(nextRuns(emptyTrigger('folder'), NOW)).toEqual([])
    expect(nextRuns(emptyTrigger('at-login'), NOW)).toEqual([])
    expect(nextRuns(emptyTrigger('manual'), NOW)).toEqual([])
  })
})

describe('relative / absolute / duration labels', () => {
  it('relativeTimeLabel handles past and future', () => {
    expect(relativeTimeLabel(NOW, NOW + 2 * DAY_MS)).toBe('in 2 days')
    expect(relativeTimeLabel(NOW, NOW - 5 * 60_000)).toBe('5 minutes ago')
    expect(relativeTimeLabel(NOW, NOW + 30_000)).toBe('in under a minute')
    expect(relativeTimeLabel(NOW, NOW - 30_000)).toBe('just now')
    expect(relativeTimeLabel(NOW, NOW + 3 * 3_600_000)).toBe('in 3 hours')
    expect(relativeTimeLabel(NOW, NOW - 1 * 60_000)).toBe('1 minute ago')
  })
  it('absoluteTimeLabel formats YYYY-MM-DD HH:MM', () => {
    expect(absoluteTimeLabel(new Date(2026, 8, 28, 9, 5, 0, 0).getTime())).toBe('2026-09-28 09:05')
  })
  it('durationLabel scales with magnitude', () => {
    expect(durationLabel(0)).toBe('—')
    expect(durationLabel(850)).toBe('850ms')
    expect(durationLabel(42_000)).toBe('42.0s')
    expect(durationLabel(84_000)).toBe('1m 24s')
  })
})

describe('run + result helpers', () => {
  const list = sampleAutomations(NOW)
  const weekly = list.find((a) => a.id === 'auto-weekly-report')!
  it('lastRun picks the most recent by start time', () => {
    const r = lastRun(weekly)
    expect(r).not.toBeNull()
    expect(r!.startedAt).toBe(Math.max(...weekly.runs.map((x) => x.startedAt)))
  })
  it('lastResultLabel reads "Succeeded · N ago", or "Never run"', () => {
    expect(lastResultLabel(weekly, NOW).startsWith('Succeeded · ')).toBe(true)
    expect(lastResultLabel(newAutomation('n'), NOW)).toBe('Never run')
  })
  it('nextRunLabel reflects trigger kind and enabled state', () => {
    expect(nextRunLabel({ ...newAutomation('a'), enabled: true, trigger: sched({ cadence: 'daily' }) }, NOW).startsWith('in ')).toBe(true)
    expect(nextRunLabel({ ...newAutomation('a'), enabled: true, trigger: emptyTrigger('manual') }, NOW)).toBe('Manual only')
    expect(nextRunLabel({ ...newAutomation('a'), enabled: true, trigger: emptyTrigger('at-login') }, NOW)).toBe('At next login')
    expect(nextRunLabel({ ...newAutomation('a'), enabled: false }, NOW)).toBe('Disabled')
    expect(nextRunLabel({ ...newAutomation('a'), enabled: true, triggerAvailable: false, trigger: emptyTrigger('folder') }, NOW)).toBe('Trigger unavailable')
  })
  it('nextRunAbsoluteLabel is empty unless a schedule is enabled', () => {
    expect(nextRunAbsoluteLabel({ ...newAutomation('a'), enabled: true, trigger: sched({ cadence: 'daily' }) }, NOW)).not.toBe('')
    expect(nextRunAbsoluteLabel({ ...newAutomation('a'), enabled: true, trigger: emptyTrigger('folder') }, NOW)).toBe('')
  })
  it('failuresLast24h counts only recent failures across all', () => {
    const recentFail: Automation = { ...newAutomation('f'), runs: [{ id: 'r', startedAt: NOW - 3600_000, result: 'failed', durationMs: 10, outputs: [] }] }
    const oldFail: Automation = { ...newAutomation('g'), runs: [{ id: 'r', startedAt: NOW - 2 * DAY_MS, result: 'failed', durationMs: 10, outputs: [] }] }
    expect(failuresLast24h([recentFail, oldFail], NOW)).toBe(1)
  })
  it('runOutputsLabel summarises output counts', () => {
    expect(runOutputsLabel({ id: 'r', startedAt: 0, result: 'ok', durationMs: 1, outputs: [] })).toBe('No outputs')
    expect(runOutputsLabel({ id: 'r', startedAt: 0, result: 'ok', durationMs: 1, outputs: ['a.md'] })).toBe('a.md')
    expect(runOutputsLabel({ id: 'r', startedAt: 0, result: 'ok', durationMs: 1, outputs: ['a', 'b'] })).toBe('2 outputs')
  })
})

describe('mutators + sorting', () => {
  it('toggleEnabled flips and bumps version', () => {
    const a = newAutomation('a')
    const b = toggleEnabled(a)
    expect(b.enabled).toBe(!a.enabled)
    expect(b.version).toBe(a.version + 1)
  })
  it('setAutopilot sets the flag', () => {
    expect(setAutopilot(newAutomation('a'), true).autopilot).toBe(true)
  })
  it('duplicateName avoids collisions', () => {
    expect(duplicateName('Weekly', [])).toBe('Weekly copy')
    expect(duplicateName('Weekly', ['Weekly copy'])).toBe('Weekly copy 2')
    expect(duplicateName('', [])).toBe('Automation copy')
  })
  it('duplicateAutomation resets runs and disables', () => {
    const src = sampleAutomations(NOW)[0]!
    const copy = duplicateAutomation(src, 'auto-x', [src.name])
    expect(copy.id).toBe('auto-x')
    expect(copy.enabled).toBe(false)
    expect(copy.runs).toHaveLength(0)
    expect(copy.name).toBe(`${src.name} copy`)
  })
  it('sortAutomations puts enabled first, then alpha, unnamed last', () => {
    const mk = (id: string, name: string, enabled: boolean): Automation => ({ ...newAutomation(id), name, enabled })
    const out = sortAutomations([mk('a', 'Zeta', false), mk('b', 'Alpha', true), mk('c', '', true), mk('d', 'Beta', true)])
    expect(out.map((a) => a.id)).toEqual(['b', 'd', 'c', 'a'])
  })
})

describe('validation + accessibility + keyboard', () => {
  it('automationFieldErrors flags empties per trigger kind', () => {
    const folder: Automation = { ...newAutomation('a'), name: 'x', task: { intent: 'do', contextChips: [], mode: 'act', agentId: null, modelId: null }, trigger: { ...emptyTrigger('folder'), folder: { folder: '', pattern: '' } } }
    const e = automationFieldErrors(folder)
    expect(e.folder).toBeTruthy()
    expect(e.pattern).toBeTruthy()
    expect(e.name).toBeUndefined()
    expect(e.intent).toBeUndefined()
  })
  it('a fully-filled schedule automation is valid and runnable', () => {
    const ok: Automation = { ...newAutomation('a'), name: 'Weekly', task: { intent: 'Summarise', contextChips: [], mode: 'act', agentId: null, modelId: null } }
    expect(hasFieldErrors(automationFieldErrors(ok))).toBe(false)
    expect(canRunNow(ok)).toBe(true)
  })
  it('accessible label includes name, sentence, and next run', () => {
    const a: Automation = { ...newAutomation('a'), name: 'Weekly report summary', enabled: true, trigger: sched({ cadence: 'weekly', weekday: 1 }), task: { intent: '', contextChips: [], mode: 'act', agentId: null, modelId: null } }
    const label = automationRowAccessibleLabel(a, NOW)
    expect(label).toContain('Weekly report summary')
    expect(label).toContain('Every Monday at 09:00')
    expect(label).toContain('next run')
  })
  it('accessible label notes disabled + autopilot', () => {
    const a: Automation = { ...newAutomation('a'), name: 'X', enabled: false, autopilot: true }
    const label = automationRowAccessibleLabel(a, NOW)
    expect(label).toContain('disabled')
    expect(label).toContain('runs without asking')
  })
  it('isCustomEmpty + runHistoryDocksBeside', () => {
    expect(isCustomEmpty([])).toBe(true)
    expect(isCustomEmpty([newAutomation('a')])).toBe(false)
    expect(runHistoryDocksBeside(1280)).toBe(true)
    expect(runHistoryDocksBeside(1279)).toBe(false)
  })
  it('matchAutomationShortcut maps keys, Ctrl+Enter before Enter', () => {
    expect(matchAutomationShortcut('6', true)).toBe('open')
    expect(matchAutomationShortcut('Enter', true)).toBe('run-now')
    expect(matchAutomationShortcut('Enter', false)).toBe('enter')
    expect(matchAutomationShortcut(' ', false)).toBe('toggle')
    expect(matchAutomationShortcut('j', false)).toBe('down')
    expect(matchAutomationShortcut('k', false)).toBe('up')
    expect(matchAutomationShortcut('x', false)).toBeNull()
  })
  it('moveAutomationSelection clamps without wrapping', () => {
    const order = ['a', 'b', 'c']
    expect(moveAutomationSelection(order, 'a', 1)).toBe('b')
    expect(moveAutomationSelection(order, 'a', -1)).toBeNull()
    expect(moveAutomationSelection(order, 'c', 1)).toBeNull()
    expect(moveAutomationSelection(order, 'z', 1)).toBe('a')
  })
  it('MAX_RUN_HISTORY is 50', () => {
    expect(MAX_RUN_HISTORY).toBe(50)
  })
})
