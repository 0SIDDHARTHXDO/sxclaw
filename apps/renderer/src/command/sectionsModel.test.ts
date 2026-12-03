// Tests for the Command Center sections model (§9.1, §9.2, §9.6-9.8, §9.11). Pure logic,
// node vitest env — no DOM.
import { describe, it, expect } from 'vitest'
import {
  sectionVisible,
  visibleSections,
  visibleSectionColumns,
  limitRows,
  progressTickCount,
  stepPhrase,
  formatElapsed,
  outputCountPhrase,
  relativeTime,
  percentPhrase,
  systemReadoutSegments,
  sectionStaggerDelay,
  commandLayout,
  recentRowLimit,
  sectionDimmed,
  recentEmptyLine,
  needsYouAnnouncement,
  coreLiveText,
  backgroundLaunchToast,
  commandKeyIntent,
  RUN_PROGRESS_TICKS,
  type SectionCounts,
} from './sectionsModel'

const counts = (over: Partial<SectionCounts> = {}): SectionCounts => ({
  needsYou: 0,
  running: 0,
  recent: 0,
  quickStarts: 0,
  readiness: 0,
  ...over,
})

describe('section visibility (§9.1)', () => {
  it('shows Recent even when empty, hides the rest when empty', () => {
    expect(visibleSections(counts())).toEqual(['recent'])
  })
  it('surfaces content-bearing sections in §9.1 order', () => {
    const c = counts({ needsYou: 2, running: 1, recent: 6, quickStarts: 3, readiness: 1 })
    expect(visibleSections(c)).toEqual(['needs-you', 'running', 'recent', 'quick-starts', 'readiness'])
  })
  it('splits into two columns keeping order per side (§9.11)', () => {
    const c = counts({ needsYou: 1, running: 1, recent: 6, quickStarts: 2, readiness: 1 })
    expect(visibleSectionColumns(c)).toEqual({
      left: ['needs-you', 'running', 'recent'],
      right: ['quick-starts', 'readiness'],
    })
  })
  it('needs-you hidden with zero pending, visible with one', () => {
    expect(sectionVisible('needs-you', counts())).toBe(false)
    expect(sectionVisible('needs-you', counts({ needsYou: 1 }))).toBe(true)
  })
})

describe('limitRows (§9.6 Show all N)', () => {
  it('returns everything with no overflow when within the cap', () => {
    const r = limitRows([1, 2, 3], 3)
    expect(r.visible).toEqual([1, 2, 3])
    expect(r.overflowTotal).toBeNull()
    expect(r.overflowLabel).toBeNull()
  })
  it('caps and labels the total (Show all 5)', () => {
    const r = limitRows([1, 2, 3, 4, 5], 3)
    expect(r.visible).toEqual([1, 2, 3])
    expect(r.overflowTotal).toBe(5)
    expect(r.overflowLabel).toBe('Show all 5')
  })
  it('max <= 0 shows all', () => {
    expect(limitRows([1, 2], 0).visible).toEqual([1, 2])
  })
})

describe('running row formatting (§9.6/§13.20)', () => {
  it('lights the right number of 48 ticks', () => {
    expect(progressTickCount(0)).toBe(0)
    expect(progressTickCount(1)).toBe(RUN_PROGRESS_TICKS)
    expect(progressTickCount(0.5)).toBe(24)
    expect(progressTickCount(2)).toBe(48) // clamps
    expect(progressTickCount(-1)).toBe(0)
  })
  it('builds the step phrase', () => {
    expect(stepPhrase({ step: 3, totalSteps: 6, stepLabel: 'Filling the expense form' })).toBe(
      'Step 3 of 6: Filling the expense form',
    )
  })
  it('formats elapsed as m:ss', () => {
    expect(formatElapsed(0)).toBe('0:00')
    expect(formatElapsed(7)).toBe('0:07')
    expect(formatElapsed(187)).toBe('3:07')
    expect(formatElapsed(3903)).toBe('65:03')
  })
})

describe('recent row formatting (§9.6)', () => {
  it('pluralises the output count', () => {
    expect(outputCountPhrase(0)).toBe('0 outputs')
    expect(outputCountPhrase(1)).toBe('1 output')
    expect(outputCountPhrase(3)).toBe('3 outputs')
  })
  it('formats relative time in compact mono form', () => {
    const now = 1_000_000_000
    expect(relativeTime(now, now)).toBe('just now')
    expect(relativeTime(now - 30_000, now)).toBe('just now')
    expect(relativeTime(now - 120_000, now)).toBe('2m ago')
    expect(relativeTime(now - 3 * 3_600_000, now)).toBe('3h ago')
    expect(relativeTime(now - 5 * 86_400_000, now)).toBe('5d ago')
    expect(relativeTime(now - 21 * 86_400_000, now)).toBe('3w ago')
  })
})

describe('system readout (§9.2)', () => {
  it('builds workspace · residency · computer, dropping runs when none', () => {
    const segs = systemReadoutSegments({
      workspaceName: 'Research',
      workspaceTint: 'iris',
      residency: 'local',
      computerAccess: 'ready',
      runningCount: 0,
    })
    expect(segs.map((s) => s.label)).toEqual(['RESEARCH', 'ON-DEVICE', 'COMPUTER READY'])
    expect(segs[0]?.tint).toBe('iris')
  })
  it('appends the runs segment when a run is live', () => {
    const segs = systemReadoutSegments({
      workspaceName: 'Ops',
      workspaceTint: 'volt',
      residency: 'cloud',
      computerAccess: 'ask',
      runningCount: 2,
    })
    expect(segs.map((s) => s.label)).toEqual(['OPS', 'CLOUD', 'ASK FIRST', '2 RUNNING'])
  })
})

describe('layout & stagger (§9.8/§9.11)', () => {
  it('staggers 24ms each', () => {
    expect(sectionStaggerDelay(0)).toBe(0)
    expect(sectionStaggerDelay(3)).toBe(72)
  })
  it('picks the layout by width', () => {
    expect(commandLayout(1200)).toBe('narrow')
    expect(commandLayout(1440)).toBe('single')
    expect(commandLayout(1920)).toBe('two-column')
    expect(commandLayout(2560)).toBe('two-column')
  })
  it('limits Recent to 4 rows on a short Stage, else 6 (§9.11)', () => {
    expect(recentRowLimit(720)).toBe(4)
    expect(recentRowLimit(799)).toBe(4)
    expect(recentRowLimit(800)).toBe(6)
    expect(recentRowLimit(1080)).toBe(6)
  })
  it('dims every section but Needs You while the Composer is active (§9.7)', () => {
    expect(sectionDimmed('running', true)).toBe(true)
    expect(sectionDimmed('recent', true)).toBe(true)
    expect(sectionDimmed('needs-you', true)).toBe(false)
    expect(sectionDimmed('running', false)).toBe(false)
  })
})

describe('copy & a11y (§9.6/§9.10/§9.13)', () => {
  it('percent phrase clamps and rounds', () => {
    expect(percentPhrase(0.723)).toBe('72%')
    expect(percentPhrase(1.5)).toBe('100%')
    expect(percentPhrase(-0.2)).toBe('0%')
  })
  it('recent empty line names the workspace', () => {
    expect(recentEmptyLine('Research')).toBe('Tasks you run in Research appear here.')
  })
  it('needs-you announcement strips the trailing question mark', () => {
    expect(needsYouAnnouncement({ question: 'Send email to 14 recipients?' })).toBe(
      'Approval needed: Send email to 14 recipients',
    )
  })
  it('core live text maps state to speech', () => {
    expect(coreLiveText('ready')).toBe('SXCLAW is ready')
    expect(coreLiveText('thinking')).toBe('Thinking')
  })
  it('announces the error state specifically, never the lint-banned phrase (31)', () => {
    expect(coreLiveText('error')).toBe('SXCLAW hit an error')
    expect(coreLiveText('error')).not.toContain('Something went wrong')
  })
  it('background toast includes the intent', () => {
    expect(backgroundLaunchToast('Summarise PDFs')).toBe('Running in the background: Summarise PDFs')
    expect(backgroundLaunchToast('   ')).toBe('Running in the background')
  })
})

describe('command keyboard map (§9.12)', () => {
  const ev = (over: Partial<{ key: string; ctrlKey: boolean; metaKey: boolean; altKey: boolean; shiftKey: boolean }>) => ({
    key: '',
    ctrlKey: false,
    metaKey: false,
    altKey: false,
    shiftKey: false,
    ...over,
  })
  it('Ctrl+N and Ctrl+L focus the Composer', () => {
    expect(commandKeyIntent(ev({ key: 'n', ctrlKey: true }), false)).toEqual({ kind: 'focus-composer' })
    expect(commandKeyIntent(ev({ key: 'L', metaKey: true }), true)).toEqual({ kind: 'focus-composer' })
  })
  it('Alt+1..4 select the four modes', () => {
    expect(commandKeyIntent(ev({ key: '1', altKey: true }), false)).toEqual({ kind: 'set-mode', mode: 'ask' })
    expect(commandKeyIntent(ev({ key: '3', altKey: true }), true)).toEqual({ kind: 'set-mode', mode: 'act' })
    expect(commandKeyIntent(ev({ key: '4', altKey: true }), false)).toEqual({ kind: 'set-mode', mode: 'autopilot' })
    expect(commandKeyIntent(ev({ key: '5', altKey: true }), false)).toBeNull()
  })
  it('Ctrl+M opens the Model Selector, Ctrl+Shift+A adds context', () => {
    expect(commandKeyIntent(ev({ key: 'm', ctrlKey: true }), false)).toEqual({ kind: 'open-model' })
    expect(commandKeyIntent(ev({ key: 'a', ctrlKey: true, shiftKey: true }), false)).toEqual({ kind: 'add-context' })
    expect(commandKeyIntent(ev({ key: 'a', ctrlKey: true }), false)).toBeNull()
  })
  it('J/K walk rows only when the Composer is not focused', () => {
    expect(commandKeyIntent(ev({ key: 'j' }), false)).toEqual({ kind: 'rows-move', delta: 1 })
    expect(commandKeyIntent(ev({ key: 'k' }), false)).toEqual({ kind: 'rows-move', delta: -1 })
    expect(commandKeyIntent(ev({ key: 'j' }), true)).toBeNull()
  })
  it('Escape is always reported', () => {
    expect(commandKeyIntent(ev({ key: 'Escape' }), true)).toEqual({ kind: 'escape' })
    expect(commandKeyIntent(ev({ key: 'Escape' }), false)).toEqual({ kind: 'escape' })
  })
})
