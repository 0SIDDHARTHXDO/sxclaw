// Now tab (Inspector) model tests (PRD §10.7). Pure logic only (renderer node vitest env); the
// NowTab component itself is not render-tested, per the mission increment convention. Fixtures feed
// AgentEvents through the real projection so the store shape is always contract-accurate.
import { describe, expect, it } from 'vitest'
import {
  accessLedger, applyEvents, emptyRunStore, getRun, type AgentEvent, type RunStore,
} from '../runtime'
import {
  currentStep, ledgerGroups, modeWord, nextStep, residencyWord, runFacts, thenMoreCount, thenMoreText,
} from './nowModel'

const T0 = Date.parse('2026-01-01T00:00:00.000Z')
const iso = (ms: number): string => new Date(ms).toISOString()
type RawEvent = { type: AgentEvent['type']; [k: string]: unknown }
function feed(partials: RawEvent[]): RunStore {
  const base = { runId: 'r1', taskId: 't1', workspaceId: 'w1' }
  const events = partials.map((p, i) => ({ ...base, seq: i, at: iso(T0 + i * 1000), ...p }) as unknown as AgentEvent)
  return applyEvents(emptyRunStore(), events)
}

// A live run: 4 planned steps, s1 done (read local + write local), s2 active (navigate cloud + egress).
const LIVE: RawEvent[] = [
  { type: 'run.started', mode: 'act', modelId: 'm1', profileId: 'p1', origin: 'composer' },
  { type: 'plan.proposed', steps: [
    { stepId: 's1', title: 'Scan folder', rationale: 'find the invoices' },
    { stepId: 's2', title: 'Open the portal', rationale: 'reach the expense form' },
    { stepId: 's3', title: 'Fill the form', rationale: 'enter the totals' },
    { stepId: 's4', title: 'Submit', rationale: 'file the report' },
  ] },
  { type: 'step.started', stepId: 's1', index: 0, total: 4 },
  { type: 'action.started', actionId: 'a1', stepId: 's1', kind: 'read', target: { label: 'Reports', path: '/Reports' }, residency: 'local', destructive: false },
  { type: 'action.completed', actionId: 'a1', durationMs: 1000 },
  { type: 'action.started', actionId: 'a2', stepId: 's1', kind: 'write', target: { label: 'out.pdf', path: '/Invoices/out.pdf' }, residency: 'local', destructive: true },
  { type: 'action.committed', actionId: 'a2' },
  { type: 'action.completed', actionId: 'a2', durationMs: 500 },
  { type: 'step.completed', stepId: 's1', status: 'done' },
  { type: 'step.started', stepId: 's2', index: 1, total: 4 },
  { type: 'action.started', actionId: 'a3', stepId: 's2', kind: 'navigate', target: { label: 'acme', url: 'https://acme.com' }, residency: 'cloud', destructive: false },
  { type: 'egress', bytes: 2048, destination: 'acme' },
]
const liveRun = (): RunStore => feed(LIVE)
// A local-only run (no cloud action, no egress) — the off-device group must still appear, empty.
const localRun = (): RunStore => feed([
  { type: 'run.started', mode: 'plan', modelId: 'local-llama', profileId: 'p1', origin: 'composer' },
  { type: 'plan.proposed', steps: [{ stepId: 's1', title: 'Read notes', rationale: 'gather context' }] },
  { type: 'step.started', stepId: 's1', index: 0, total: 1 },
  { type: 'action.started', actionId: 'a1', stepId: 's1', kind: 'read', target: { label: 'notes', path: '/notes.md' }, residency: 'local', destructive: false },
  { type: 'action.completed', actionId: 'a1', durationMs: 300 },
])
// The live run driven to completion — no "current" or "next" step once terminal.
const terminalRun = (): RunStore => feed([
  ...LIVE,
  { type: 'action.completed', actionId: 'a3', durationMs: 900 },
  { type: 'run.completed', outputs: [], summary: 'Filed the report' },
])

describe('currentStep', () => {
  it('is the active step of a live run', () => {
    expect(currentStep(liveRun(), getRun(liveRun(), 'r1')!)?.stepId).toBe('s2')
  })
  it('falls back to the first unsettled step when nothing is active', () => {
    const store = feed([
      { type: 'run.started', mode: 'act', modelId: 'm1', profileId: 'p1', origin: 'composer' },
      { type: 'plan.proposed', steps: [{ stepId: 's1', title: 'A' }, { stepId: 's2', title: 'B' }] },
      { type: 'step.started', stepId: 's1', index: 0, total: 2 },
      { type: 'step.completed', stepId: 's1', status: 'done' },
    ])
    expect(currentStep(store, getRun(store, 'r1')!)?.stepId).toBe('s2')
  })
  it('is undefined once the run is terminal', () => {
    expect(currentStep(terminalRun(), getRun(terminalRun(), 'r1')!)).toBeUndefined()
  })
})

describe('nextStep / thenMoreCount / thenMoreText', () => {
  it('is the step after the current one, with the rest counted', () => {
    const store = liveRun(); const run = getRun(store, 'r1')!
    expect(nextStep(store, run)?.stepId).toBe('s3')
    expect(thenMoreCount(store, run)).toBe(1) // s4 remains after s3
  })
  it('phrases the remaining-steps line, singular and plural', () => {
    expect(thenMoreText(2)).toBe('Then 2 more steps')
    expect(thenMoreText(1)).toBe('Then 1 more step')
    expect(thenMoreText(0)).toBeNull()
  })
  it('has no next step on a terminal run', () => {
    expect(nextStep(terminalRun(), getRun(terminalRun(), 'r1')!)).toBeUndefined()
  })
})
describe('ledgerGroups', () => {
  it('orders the groups and carries volt/iris stripes', () => {
    const groups = ledgerGroups(accessLedger(liveRun(), 'r1'))
    expect(groups.map((g) => g.key)).toEqual(['filesRead', 'filesWritten', 'sitesVisited', 'dataSentOffDevice'])
    expect(groups.find((g) => g.key === 'filesWritten')?.stripe).toBe('volt')
    expect(groups.find((g) => g.key === 'dataSentOffDevice')?.stripe).toBe('iris')
  })
  it('surfaces the off-device group non-empty when a cloud action ran', () => {
    const off = ledgerGroups(accessLedger(liveRun(), 'r1')).find((g) => g.key === 'dataSentOffDevice')!
    expect(off.empty).toBe(false)
    expect(off.items.map((i) => i.label)).toEqual(['https://acme.com'])
  })
  it('always includes the off-device group, empty, on a local-only run', () => {
    const groups = ledgerGroups(accessLedger(localRun(), 'r1'))
    const off = groups.find((g) => g.key === 'dataSentOffDevice')!
    expect(off.empty).toBe(true)
    expect(off.emptyText).toBe('Nothing has left this device')
    // appsControlled/sitesVisited/filesWritten had no items → omitted; read + off-device remain.
    expect(groups.map((g) => g.key)).toEqual(['filesRead', 'dataSentOffDevice'])
  })
})

describe('residencyWord / modeWord', () => {
  it('names each residency', () => {
    expect(residencyWord('local')).toBe('On-device')
    expect(residencyWord('lan')).toBe('Local network')
    expect(residencyWord('cloud')).toBe('Cloud')
  })
  it('names each mode', () => {
    expect(modeWord('act')).toBe('Act')
    expect(modeWord('autopilot')).toBe('Autopilot')
  })
})

describe('runFacts', () => {
  it('marks a cloud run and reports what left the device', () => {
    const f = runFacts(getRun(liveRun(), 'r1')!)
    expect(f.local).toBe(false)
    expect(f.costText).toBe('2.0 KB sent off-device')
    expect(f.modeWord).toBe('Act')
    expect(f.modelLabel).toBe('m1') // falls back to the id when no label supplied
  })
  it('marks a local run as free and on-device', () => {
    const f = runFacts(getRun(localRun(), 'r1')!, 'Llama 3.1 8B', 'Careful')
    expect(f.local).toBe(true)
    expect(f.costText).toBe('On-device, no cost')
    expect(f.modelLabel).toBe('Llama 3.1 8B')
    expect(f.profileLabel).toBe('Careful')
  })
})
