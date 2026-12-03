// Task Summary header model tests (§10.10). Deterministic: fixed NOW, the shared FIXTURE_RUN_STORE
// completed demo run. Covers the live-vs-terminal decision and the header projection + empty case.
import { describe, expect, it } from 'vitest'
import { isLiveRun, taskSummaryHeader } from './taskSummaryModel'
import type { RunState, RunStatus } from '../runtime'
import { FIXTURE_RUN_STORE, FIXTURE_RUN_ID } from '../shell/screenFixtures'

const NOW = 1_700_000_000_000
const withStatus = (status: RunStatus): RunState => ({ status } as unknown as RunState)

describe('isLiveRun (§10.10 layout switch)', () => {
  it('is true for live statuses and false for terminal ones', () => {
    for (const s of ['starting', 'planning', 'running', 'paused', 'waiting'] as const) {
      expect(isLiveRun(withStatus(s))).toBe(true)
    }
    for (const s of ['completed', 'failed', 'stopped'] as const) {
      expect(isLiveRun(withStatus(s))).toBe(false)
    }
  })
})

describe('taskSummaryHeader', () => {
  it('projects the completed demo run into the Summary header strip', () => {
    const h = taskSummaryHeader(FIXTURE_RUN_STORE, FIXTURE_RUN_ID, 'Audit auth flow', NOW)
    expect(h).not.toBeNull()
    expect(h?.objective).toBe('Audit auth flow')
    expect(h?.stateLabel).toBe('Completed')
    expect(h?.lastRunLabel.startsWith('Last run ')).toBe(true)
    expect(h?.stepProgress).toMatch(/^\d+ of \d+ steps?$/)
    const m = h?.stepProgress.match(/^(\d+) of (\d+)/)
    expect(m?.[1]).toBe(m?.[2]) // a completed run has every planned step done
  })
  it('returns null when the task has no such run', () => {
    expect(taskSummaryHeader(FIXTURE_RUN_STORE, 'no-such-run', 'x', NOW)).toBeNull()
  })
})
