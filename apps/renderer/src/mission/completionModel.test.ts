// Completion Summary model tests (PRD §10.9). Pure logic only (renderer node vitest env). Fixtures
// feed AgentEvents through the real projection so the RunState is always contract-accurate.
import { describe, expect, it } from 'vitest'
import { applyEvents, emptyRunStore, getRun, type AgentEvent, type RunState, type RunStore } from '../runtime'
import {
  HANDBACK_ANNOUNCEMENT, SUMMARY_LINE_CAP, clampLines, outcomeHead, outputActions,
  stepBreakdown, summaryActions, summaryKind, summaryRegionLabel, whatChanged,
} from './completionModel'

const T0 = Date.parse('2026-01-01T00:00:00.000Z')
const iso = (ms: number): string => new Date(ms).toISOString()
type RawEvent = { type: AgentEvent['type']; [k: string]: unknown }
// The store must travel with the run — whatChanged / stepBreakdown / outcomeHead all read steps and
// actions back out of it — so fixtures return the store and `run()` projects the single run from it.
function feed(partials: RawEvent[]): RunStore {
  const base = { runId: 'r1', taskId: 't1', workspaceId: 'w1' }
  const events = partials.map((p, i) => ({ ...base, seq: i, at: iso(T0 + i * 1000), ...p }) as unknown as AgentEvent)
  return applyEvents(emptyRunStore(), events)
}
const run = (store: RunStore): RunState => getRun(store, 'r1')!
const tgt = (label: string): { label: string } => ({ label })
const runStarted: RawEvent = { type: 'run.started', mode: 'act', modelId: 'm1', profileId: 'p1', origin: 'composer' }
const ERR = { code: 'E_TOOL', title: 'The editor would not open', body: 'The file was locked.', retryable: true }
const SUMMARY_8 = 'Line 1\nLine 2\nLine 3\nLine 4\nLine 5\nLine 6\nLine 7\nLine 8'

// A completed run: two steps; step 1 commits two writes + one command (+ a read that must NOT count),
// step 2 sends one request; three outputs (file / text / link) and an 8-line final answer.
const completed = (): RunStore => feed([
  runStarted,
  { type: 'plan.proposed', steps: [{ stepId: 's1', title: 'Gather' }, { stepId: 's2', title: 'Write up' }] },
  { type: 'step.started', stepId: 's1', index: 0, total: 2 },
  { type: 'action.started', actionId: 'a1', stepId: 's1', kind: 'write', target: tgt('report.md'), residency: 'local', destructive: true },
  { type: 'action.committed', actionId: 'a1' },
  { type: 'action.started', actionId: 'a2', stepId: 's1', kind: 'write', target: tgt('notes.md'), residency: 'local', destructive: true },
  { type: 'action.committed', actionId: 'a2' },
  { type: 'action.started', actionId: 'a3', stepId: 's1', kind: 'command', target: tgt('npm test'), residency: 'local', destructive: false },
  { type: 'action.committed', actionId: 'a3' },
  { type: 'action.started', actionId: 'a4', stepId: 's1', kind: 'read', target: tgt('src'), residency: 'local', destructive: false },
  { type: 'step.completed', stepId: 's1', status: 'done' },
  { type: 'step.started', stepId: 's2', index: 1, total: 2 },
  { type: 'action.started', actionId: 'a5', stepId: 's2', kind: 'request', target: tgt('api'), residency: 'cloud', destructive: false },
  { type: 'action.committed', actionId: 'a5' },
  { type: 'step.completed', stepId: 's2', status: 'done' },
  { type: 'run.completed', outputs: [
    { outputId: 'o1', kind: 'file', label: 'report.md', path: '/x/report.md' },
    { outputId: 'o2', kind: 'text', label: 'Notes' },
    { outputId: 'o3', kind: 'link', label: 'Ticket', url: 'https://x/y' },
  ], summary: SUMMARY_8 },
])
// A failed run: three steps; s1 done, s2 commits one write then errors, s3 never reached.
const failed = (): RunStore => feed([
  runStarted,
  { type: 'plan.proposed', steps: [{ stepId: 's1', title: 'A' }, { stepId: 's2', title: 'B' }, { stepId: 's3', title: 'C' }] },
  { type: 'step.started', stepId: 's1', index: 0, total: 3 },
  { type: 'step.completed', stepId: 's1', status: 'done' },
  { type: 'step.started', stepId: 's2', index: 1, total: 3 },
  { type: 'action.started', actionId: 'b1', stepId: 's2', kind: 'write', target: tgt('out.txt'), residency: 'local', destructive: true },
  { type: 'action.committed', actionId: 'b1' },
  { type: 'step.completed', stepId: 's2', status: 'failed' },
  { type: 'run.failed', error: ERR, stepId: 's2' },
])

// A stopped run: three steps; s1 done, working on s2 when custody returns. `by` picks the wording.
const stopped = (by: 'user' | 'policy'): RunStore => feed([
  runStarted,
  { type: 'plan.proposed', steps: [{ stepId: 's1', title: 'A' }, { stepId: 's2', title: 'B' }, { stepId: 's3', title: 'C' }] },
  { type: 'step.started', stepId: 's1', index: 0, total: 3 },
  { type: 'step.completed', stepId: 's1', status: 'done' },
  { type: 'step.started', stepId: 's2', index: 1, total: 3 },
  { type: 'run.stopped', by },
])

// A still-live run — the Completion Summary must not exist yet.
const live = (): RunStore => feed([
  runStarted,
  { type: 'plan.proposed', steps: [{ stepId: 's1', title: 'A' }] },
  { type: 'step.started', stepId: 's1', index: 0, total: 1 },
])

describe('summaryKind', () => {
  it('maps each terminal status and stays null while live', () => {
    expect(summaryKind(run(completed()))).toBe('completed')
    expect(summaryKind(run(failed()))).toBe('failed')
    expect(summaryKind(run(stopped('user')))).toBe('stopped')
    expect(summaryKind(run(live()))).toBeNull()
  })
})

describe('outcomeHead', () => {
  it('completed → "Done in …" with the sealed Core', () => {
    const s = completed()
    const head = outcomeHead(s, run(s))
    expect(head.kind).toBe('completed')
    expect(head.core).toBe('completed')
    expect(head.headline).toMatch(/^Done in .+$/)
  })
  it('failed → "Stopped at step N of M" on the errored step, with the error Core', () => {
    const s = failed()
    const head = outcomeHead(s, run(s))
    expect(head.kind).toBe('failed')
    expect(head.core).toBe('error')
    expect(head.headline).toBe('Stopped at step 2 of 3')
  })
  it('stopped → attributes to you / to policy at the working step', () => {
    const su = stopped('user')
    expect(outcomeHead(su, run(su)).headline).toBe('Stopped by you at step 2 of 3')
    const sp = stopped('policy')
    const p = outcomeHead(sp, run(sp))
    expect(p.core).toBe('stopped')
    expect(p.headline).toBe('Stopped by policy at step 2 of 3')
  })
})

describe('clampLines', () => {
  it('passes short text through untouched', () => {
    expect(clampLines('a\nb\nc')).toEqual({ lines: ['a', 'b', 'c'], hiddenCount: 0, truncated: false })
  })
  it('caps at 6 lines and reports the hidden remainder', () => {
    const c = clampLines(SUMMARY_8)
    expect(c.truncated).toBe(true)
    expect(c.lines).toHaveLength(SUMMARY_LINE_CAP)
    expect(c.hiddenCount).toBe(2)
    expect(c.lines[5]).toBe('Line 6')
  })
  it('drops blank trailing lines so the count is honest', () => {
    expect(clampLines('a\nb\n\n  \n')).toEqual({ lines: ['a', 'b'], hiddenCount: 0, truncated: false })
  })
  it('honours a custom cap', () => {
    expect(clampLines(SUMMARY_8, 2)).toEqual({ lines: ['Line 1', 'Line 2'], hiddenCount: 6, truncated: true })
  })
})

describe('whatChanged', () => {
  it('counts committed effects by kind, in display order, excluding read-only', () => {
    const s = completed()
    const rows = whatChanged(s, run(s))
    expect(rows.map((r) => r.label)).toEqual(['2 files changed', '1 command run', '1 request sent'])
    expect(rows.map((r) => r.kind)).toEqual(['write', 'command', 'request'])
  })
  it('is empty when nothing committed', () => {
    const s = stopped('user')
    expect(whatChanged(s, run(s))).toEqual([])
  })
  it('uses the singular noun for a lone effect', () => {
    const s = failed()
    expect(whatChanged(s, run(s)).map((r) => r.label)).toEqual(['1 file changed'])
  })
})

describe('stepBreakdown', () => {
  it('splits done/skipped from the rest in plan order', () => {
    const s = failed()
    const b = stepBreakdown(s, run(s))
    expect(b.completed.map((x) => x.stepId)).toEqual(['s1'])
    expect(b.notCompleted.map((x) => x.stepId)).toEqual(['s2', 's3'])
  })
})

describe('summaryActions', () => {
  it('offers the right buttons per outcome, primary first', () => {
    expect(summaryActions('completed').map((a) => a.id)).toEqual(['rerun', 'save-automation', 'share'])
    expect(summaryActions('failed').map((a) => a.id)).toEqual(['retry-step', 'retry-checkpoint', 'edit-plan', 'open-log'])
    expect(summaryActions('stopped').map((a) => a.id)).toEqual(['resume', 'rerun'])
    expect(summaryActions('completed').find((a) => a.primary)?.id).toBe('rerun')
    expect(summaryActions('failed')[0]!.primary).toBe(true)
  })
})

describe('outputActions', () => {
  it('files open / reveal / copy-path; text copies; links open / copy-link', () => {
    expect(outputActions({ outputId: 'o1', kind: 'file', label: 'x', path: '/x' }).map((a) => a.id))
      .toEqual(['open', 'reveal', 'copy-path'])
    expect(outputActions({ outputId: 'o2', kind: 'text', label: 'x' }).map((a) => a.id)).toEqual(['copy'])
    expect(outputActions({ outputId: 'o3', kind: 'link', label: 'x', url: 'https://x' }).map((a) => a.id))
      .toEqual(['open', 'copy-link'])
  })
})

describe('announcement + region label', () => {
  it('hand-back line is the polite fixed phrase', () => {
    expect(HANDBACK_ANNOUNCEMENT).toBe('SXCLAW finished and returned control')
  })
  it('region label names the outcome', () => {
    const s = failed()
    const head = outcomeHead(s, run(s))
    expect(summaryRegionLabel(head)).toBe('Run summary: Stopped at step 2 of 3')
  })
})
