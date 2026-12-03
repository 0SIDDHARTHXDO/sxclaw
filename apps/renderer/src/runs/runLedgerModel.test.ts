import { describe, expect, it } from 'vitest'
import type { PermissionDecision } from '@openassist/shared-contracts'
import { createAnnouncementThrottle, createCoalescer, eventLabel, eventMatches, indexDecisions, nextRunId, permissionOutcomeTone, runModeCapability, runStatusTone, taskTitle } from './runLedgerModel'

const decision = (over: Partial<PermissionDecision> = {}): PermissionDecision => ({
  id: 'd1', runId: 'run', category: 'write', target: 'write_file', tier: 'high', ruleId: null,
  outcome: 'confirmed', decidedBy: 'user', grantScope: null, expiresAt: null, decidedAt: 1, ...over
})

describe('run ledger presentation model', () => {
  it('uses shape-independent semantic tones for every persisted status', () => {
    expect(runStatusTone('running')).toBe('live')
    expect(runStatusTone('completed')).toBe('success')
    expect(runStatusTone('failed')).toBe('danger')
    expect(runStatusTone('interrupted')).toBe('warning')
    expect(runStatusTone('stopped')).toBe('muted')
  })

  it('wraps keyboard selection and has a deterministic empty state', () => {
    expect(nextRunId([], null, 1)).toBeNull()
    expect(nextRunId(['a', 'b', 'c'], 'a', -1)).toBe('c')
    expect(nextRunId(['a', 'b', 'c'], 'c', 1)).toBe('a')
    expect(nextRunId(['a', 'b'], 'missing', -1)).toBe('b')
  })

  it('resolves task titles without inventing a missing record', () => {
    expect(taskTitle([{ id: 't1', title: 'Ship it' }], 't1')).toBe('Ship it')
    expect(taskTitle([], 'missing-task')).toBe('missing-task')
    expect(eventLabel('run.completed')).toBe('run · completed')
  })

  it('classifies persisted event identifiers into the PRD detail filters', () => {
    const event = (type: string) => ({ id: type, runId: 'run', seq: 1, at: 1, type, payload: {}, checkpointId: null, permissionDecisionId: null })
    expect(eventMatches(event('tool.read'), 'reads')).toBe(true)
    expect(eventMatches(event('checkpoint.created'), 'edits')).toBe(true)
    expect(eventMatches(event('command.completed'), 'commands')).toBe(true)
    expect(eventMatches(event('approval.requested'), 'approvals')).toBe(true)
    expect(eventMatches(event('run.failed'), 'errors')).toBe(true)
    expect(eventMatches(event('run.completed'), 'messages')).toBe(true)
    expect(eventMatches(event('tool.read'), 'commands')).toBe(false)
  })

  it('maps every authorization outcome to a semantic tone (not colour alone)', () => {
    expect(permissionOutcomeTone('allowed')).toBe('success')
    expect(permissionOutcomeTone('granted')).toBe('success')
    expect(permissionOutcomeTone('confirmed')).toBe('success')
    expect(permissionOutcomeTone('denied')).toBe('danger')
    expect(permissionOutcomeTone('blocked')).toBe('danger')
    expect(permissionOutcomeTone('timeout')).toBe('warning')
  })

  it('indexes the decision trace by id and never fabricates a missing one', () => {
    const byId = indexDecisions([decision({ id: 'a' }), decision({ id: 'b', outcome: 'denied' })])
    expect(byId.size).toBe(2)
    expect(byId.get('b')?.outcome).toBe('denied')
    expect(byId.get('missing')).toBeUndefined()
    expect(indexDecisions([]).size).toBe(0)
  })

  it('projects the ledger mode onto the enforced execution-mode allowlist (§17.1 / §30.3 rule 1)', () => {
    // Read-only ledger modes resolve to the read-only ceiling admitting only reads.
    expect(runModeCapability('ask')).toEqual({ executionMode: 'ask', ceiling: 'read-only', categories: ['read'] })
    expect(runModeCapability('plan')).toEqual({ executionMode: 'plan', ceiling: 'read-only', categories: ['read'] })
    // The legacy act/autopilot enum resolves through the shared alias to the full agent profile —
    // the SAME projection the ToolRunner enforces as rule 1, never a per-run guess. The E25
    // environment categories ride in the agent allowlist (the permission engine still consents them).
    const agent = { executionMode: 'agent', ceiling: 'user-selected', categories: ['read', 'write', 'delete', 'external_send', 'payment', 'credential', 'system_change', 'computer_input', 'runtime.install', 'package.install', 'env.system_change', 'script.approve'] }
    expect(runModeCapability('act')).toEqual(agent)
    expect(runModeCapability('autopilot')).toEqual(agent)
  })

  it('prefers the run\u2019s recorded execution mode over the legacy alias when present', () => {
    // A run that recorded an explicit §17.1 mode projects THAT mode's allowlist, even when its
    // legacy `mode` alias is 'act' (code/debug are stored as the 'act' alias but are NOT agent).
    expect(runModeCapability('act', 'code')).toEqual({ executionMode: 'code', ceiling: 'user-selected', categories: ['read', 'write', 'delete', 'system_change', 'runtime.install', 'package.install', 'script.approve'] })
    expect(runModeCapability('act', 'review')).toEqual({ executionMode: 'review', ceiling: 'read-only', categories: ['read'] })
    // A null/absent explicit mode falls back to resolving the legacy alias exactly as before.
    expect(runModeCapability('act', null)).toEqual(runModeCapability('act'))
    expect(runModeCapability('ask', null)).toEqual(runModeCapability('ask'))
  })
})

  it('routes E25 install/probe/env events into the Commands filter (not All-only)', () => {
    const event = (type: string) => ({ id: type, runId: 'run', seq: 1, at: 1, type, payload: {}, checkpointId: null, permissionDecisionId: null })
    const installEvent = event('install.job.state')
    expect(eventMatches(installEvent, 'commands')).toBe(true)
    const verifyEvent = event('verify.result')
    expect(eventMatches(verifyEvent, 'commands')).toBe(true)
    expect(eventMatches(event('probe.result'), 'commands')).toBe(true)
    // The generic fallback (message/model/plan/run.) must not swallow them twice —
    // they match Commands specifically.
    expect(eventMatches(installEvent, 'all')).toBe(true)
    expect(eventMatches(event('run.started'), 'commands')).toBe(false)
  })

describe('createCoalescer (§33 Ledger batching)', () => {
  it('coalesces a burst into one run per window and reopens after it fires', () => {
    const runs: number[] = []
    let pending: (() => void) | null = null
    let clears = 0
    const timers = { set: (fn: () => void) => { pending = fn; return 1 }, clear: () => { clears += 1; pending = null } }
    const coalescer = createCoalescer(() => runs.push(1), 50, timers)

    coalescer.schedule()
    coalescer.schedule()
    coalescer.schedule()
    expect(runs).toHaveLength(0)

    if (pending === null) throw new Error('expected a scheduled run')
    const fire: () => void = pending
    fire()
    expect(runs).toHaveLength(1)

    // A later event opens a fresh window.
    coalescer.schedule()
    if (pending === null) throw new Error('expected a second scheduled run')
    const fireAgain: () => void = pending
    fireAgain()
    expect(runs).toHaveLength(2)
    expect(clears).toBe(0)
  })

  it('dispose clears a pending run and is a no-op when nothing is pending', () => {
    let clears = 0
    const timers = { set: () => 1, clear: () => { clears += 1 } }
    const coalescer = createCoalescer(() => undefined, 50, timers)
    coalescer.dispose()
    expect(clears).toBe(0)
    coalescer.schedule()
    coalescer.dispose()
    expect(clears).toBe(1)
  })
})

describe('createAnnouncementThrottle (§32 a11y)', () => {
  it('delivers only the NEWEST message once per window', () => {
    const delivered: string[] = []
    let pendingFn: (() => void) | null = null
    const throttle = createAnnouncementThrottle(
      (message) => delivered.push(message),
      1_000,
      (fn) => { pendingFn = fn; return 1 as unknown as ReturnType<typeof setTimeout> },
      () => { pendingFn = null }
    )
    throttle.push('1 event')
    throttle.push('2 events')
    throttle.push('3 events')
    expect(delivered).toHaveLength(0)
    if (pendingFn === null) throw new Error('expected a scheduled announcement')
    const fire: () => void = pendingFn
    fire()
    expect(delivered).toEqual(['3 events'])

    // A later burst opens a fresh window.
    throttle.push('4 events')
    if (pendingFn === null) throw new Error('expected a second scheduled announcement')
    const fireAgain: () => void = pendingFn
    fireAgain()
    expect(delivered).toEqual(['3 events', '4 events'])
  })

  it('dispose clears a pending announcement and is a no-op when idle', () => {
    let clears = 0
    const throttle = createAnnouncementThrottle(() => undefined, 1_000, () => 1 as unknown as ReturnType<typeof setTimeout>, () => { clears += 1 })
    throttle.dispose()
    expect(clears).toBe(0)
    throttle.push('x')
    throttle.dispose()
    expect(clears).toBe(1)
  })
})
