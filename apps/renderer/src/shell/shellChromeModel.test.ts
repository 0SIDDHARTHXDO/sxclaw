// Shell chrome projection tests (§4.2 Rail badges + Recent, §4.11 Spine run counts). Deterministic: the
// shared FIXTURE_TASKS/FIXTURE_CUSTODY plus synthetic tasks for the edge cases (empty pool, zero counts).
import { describe, expect, it } from 'vitest'
import { taskRunCounts, isCustodyEngaged, railBadges, railTasks, agentStatusFromTasks, spineModelSegment, activeWorkspaceChrome, nextNeedsYouTaskId } from './shellChromeModel'
import type { Task, TaskState } from '../tasks/taskModel'
import type { CustodyState } from '../aperture/custodyModel'
import type { ModelEntry, ProviderEntry, RoleDefault } from '../models/modelsModel'
import { workspaceTintVar } from '../workspaces/workspacesModel'
import { FIXTURE_TASKS, FIXTURE_CUSTODY, FIXTURE_MODELS, FIXTURE_PROVIDERS, FIXTURE_ROLES, FIXTURE_WORKSPACES, FIXTURE_WORKSPACE_ID } from './screenFixtures'

const task = (state: TaskState, extra: Partial<Task> = {}): Task => ({
  id: extra.id ?? state,
  title: extra.title ?? state,
  state,
  workspaceId: 'w',
  residency: 'on-device',
  outputCount: 0,
  hadError: false,
  createdAt: 0,
  updatedAt: 100,
  ...extra,
})

describe('taskRunCounts', () => {
  it('tallies running and needs-you, ignoring terminal/scheduled states', () => {
    // FIXTURE_TASKS = t-audit(running) t-docs(needs-you) t-reindex(scheduled) t-migrate(done) t-probe(failed)
    expect(taskRunCounts(FIXTURE_TASKS)).toEqual({ running: 1, needsYou: 1 })
  })
  it('is zero for an empty pool and for only-terminal pools', () => {
    expect(taskRunCounts([])).toEqual({ running: 0, needsYou: 0 })
    expect(taskRunCounts([task('done'), task('failed'), task('scheduled'), task('archived')]))
      .toEqual({ running: 0, needsYou: 0 })
  })
  it('counts multiples of each live state', () => {
    const pool = [task('running', { id: 'a' }), task('running', { id: 'b' }), task('needs-you', { id: 'c' })]
    expect(taskRunCounts(pool)).toEqual({ running: 2, needsYou: 1 })
  })
})

describe('nextNeedsYouTaskId (§12.7 Ctrl+J)', () => {
  it('returns the lone needs-you task from the fixture ledger, whatever is open', () => {
    // FIXTURE_TASKS has exactly one needs-you task, t-docs.
    expect(nextNeedsYouTaskId(FIXTURE_TASKS)).toBe('t-docs')
    expect(nextNeedsYouTaskId(FIXTURE_TASKS, 't-docs')).toBe('t-docs') // wraps back to itself
    expect(nextNeedsYouTaskId(FIXTURE_TASKS, 't-audit')).toBe('t-docs') // open task isn't needs-you → first
  })
  it('is null when nothing needs the user, so Ctrl+J does nothing', () => {
    expect(nextNeedsYouTaskId([])).toBeNull()
    expect(nextNeedsYouTaskId([task('running'), task('done'), task('scheduled')])).toBeNull()
  })
  it('cycles through the needs-you tasks in ledger order, wrapping at the end', () => {
    const pool = [
      task('needs-you', { id: 'a' }), task('running', { id: 'x' }),
      task('needs-you', { id: 'b' }), task('needs-you', { id: 'c' }),
    ]
    expect(nextNeedsYouTaskId(pool, null)).toBe('a')      // no current → first
    expect(nextNeedsYouTaskId(pool, 'a')).toBe('b')
    expect(nextNeedsYouTaskId(pool, 'b')).toBe('c')
    expect(nextNeedsYouTaskId(pool, 'c')).toBe('a')       // wraps
    expect(nextNeedsYouTaskId(pool, 'x')).toBe('a')       // current not needs-you → first
    expect(nextNeedsYouTaskId(pool, 'unknown')).toBe('a') // unknown id → first
  })
})

describe('isCustodyEngaged', () => {
  it('is true for an engaged session and false for off/denied', () => {
    for (const c of ['permission', 'ready', 'agent', 'user', 'paused', 'approval'] as const) {
      expect(isCustodyEngaged(c)).toBe(true)
    }
    for (const c of ['off', 'denied'] as const) {
      expect(isCustodyEngaged(c)).toBe(false)
    }
  })
})

describe('railBadges', () => {
  it('projects the fixture ledger + ready custody into the destination badges', () => {
    expect(railBadges(FIXTURE_TASKS, FIXTURE_CUSTODY)).toEqual({
      tasksRunning: 1,
      tasksNeedsYou: 1,
      computerCustody: true,
    })
  })
  it('OMITS a zero count (absent = no badge) and omits custody when off', () => {
    const badges = railBadges([task('done')], 'off')
    expect(badges).toEqual({})
    expect('tasksRunning' in badges).toBe(false)
    expect('tasksNeedsYou' in badges).toBe(false)
    expect('computerCustody' in badges).toBe(false)
  })
  it('paints only the custody badge when a session is engaged but no task is live', () => {
    expect(railBadges([task('scheduled')], 'agent')).toEqual({ computerCustody: true })
  })
})

describe('railTasks', () => {
  it('maps every task, flagging running and needs-you', () => {
    const items = railTasks(FIXTURE_TASKS)
    expect(items).toHaveLength(FIXTURE_TASKS.length)
    const audit = items.find((i) => i.id === 't-audit')
    const docs = items.find((i) => i.id === 't-docs')
    expect(audit?.running).toBe(true)
    expect(audit && 'needsYou' in audit).toBe(false)
    expect(docs?.needsYou).toBe(true)
    expect(docs?.running).toBe(false)
  })
  it('uses updatedAt as openedAt and omits needsYou entirely for non-needs-you tasks', () => {
    const [only] = railTasks([task('running', { id: 'x', updatedAt: 4242 })])
    expect(only?.openedAt).toBe(4242)
    expect(only && 'needsYou' in only).toBe(false)
  })
})

describe('agentStatusFromTasks', () => {
  it('surfaces a needs-you task as the waiting headline, naming the lone task', () => {
    // FIXTURE_TASKS: t-audit(running) + t-docs(needs-you 'Draft release notes'). Needs-you wins over running.
    expect(agentStatusFromTasks(FIXTURE_TASKS, FIXTURE_CUSTODY)).toEqual({ state: 'waiting', detail: 'Draft release notes' })
  })
  it('collapses multiple needs-you tasks to a count', () => {
    const pool = [task('needs-you', { id: 'a' }), task('needs-you', { id: 'b' }), task('running', { id: 'c' })]
    expect(agentStatusFromTasks(pool, 'off')).toEqual({ state: 'waiting', detail: '2 tasks' })
  })
  it('reads executing (naming the lone running task) when work runs and nothing needs you', () => {
    expect(agentStatusFromTasks([task('running', { id: 'x', title: 'Build the index' })], 'off'))
      .toEqual({ state: 'executing', detail: 'Build the index' })
  })
  it('collapses multiple running tasks to a count', () => {
    expect(agentStatusFromTasks([task('running', { id: 'a' }), task('running', { id: 'b' })], 'off'))
      .toEqual({ state: 'executing', detail: '2 tasks' })
  })
  it('falls back to ready for a live custody session with no live task, and idle when custody is off/denied', () => {
    expect(agentStatusFromTasks([task('done')], 'ready')).toEqual({ state: 'ready' })
    expect(agentStatusFromTasks([task('scheduled')], 'agent')).toEqual({ state: 'ready' })
    expect(agentStatusFromTasks([], 'off')).toEqual({ state: 'idle' })
    expect(agentStatusFromTasks([task('done')], 'denied')).toEqual({ state: 'idle' })
  })
})

describe('spineModelSegment', () => {
  const model = (id: string, providerId: string, name: string): ModelEntry => ({
    id, providerId, name, residency: 'cloud', capabilities: [], contextTokens: 1000,
  })
  const provider = (id: string, name: string, connection: ProviderEntry['connection']): ProviderEntry => ({
    id, name, kind: 'cloud', connection, residency: 'cloud',
  })
  const reasoningRole = (primaryModelId: string | null): RoleDefault => ({
    role: 'reasoning', primaryModelId, fallbackModelIds: [],
  })

  it('resolves the Reasoning-role primary model + provider from the fixture catalogue', () => {
    // FIXTURE_ROLES reasoning → m-opus (Anthropic, connected).
    expect(spineModelSegment(FIXTURE_MODELS, FIXTURE_PROVIDERS, FIXTURE_ROLES)).toEqual({
      providerLabel: 'Anthropic',
      modelName: 'Opus 4.8',
      status: 'connected',
    })
  })
  it('maps each provider connection onto the model status', () => {
    const models = [model('m1', 'p1', 'M1')]
    const roles = [reasoningRole('m1')]
    expect(spineModelSegment(models, [provider('p1', 'P', 'connecting')], roles).status).toBe('connecting')
    expect(spineModelSegment(models, [provider('p1', 'P', 'unreachable')], roles).status).toBe('unreachable')
  })
  it('is an idle empty segment when no reasoning default is set', () => {
    expect(spineModelSegment(FIXTURE_MODELS, FIXTURE_PROVIDERS, [])).toEqual({
      providerLabel: '', modelName: '', status: 'idle',
    })
    expect(spineModelSegment(FIXTURE_MODELS, FIXTURE_PROVIDERS, [reasoningRole(null)]).status).toBe('idle')
  })
  it('is idle when the primary model id is not in the catalogue', () => {
    expect(spineModelSegment([], FIXTURE_PROVIDERS, [reasoningRole('missing')])).toEqual({
      providerLabel: '', modelName: '', status: 'idle',
    })
  })
  it('keeps the model name but reads idle when the provider is missing', () => {
    const seg = spineModelSegment([model('m1', 'p-gone', 'Solo')], [], [reasoningRole('m1')])
    expect(seg).toEqual({ providerLabel: '', modelName: 'Solo', status: 'idle' })
  })
})

describe('activeWorkspaceChrome', () => {
  it('resolves the active workspace name + tint var + residency from the fixture ledger', () => {
    // FIXTURE_WORKSPACE_ID = 'ws-core' → Core Platform, tint 'volt', on-device → 'local'.
    expect(activeWorkspaceChrome(FIXTURE_WORKSPACES, FIXTURE_WORKSPACE_ID)).toEqual({
      name: 'Core Platform',
      tintVar: workspaceTintVar('volt'),
      residency: 'local',
    })
  })
  it('resolves a non-first workspace when its id is the active one', () => {
    // 'ws-research' → Research, tint 'iris', hybrid → 'hybrid' — proves it keys off the id, not position.
    expect(activeWorkspaceChrome(FIXTURE_WORKSPACES, 'ws-research')).toEqual({
      name: 'Research',
      tintVar: workspaceTintVar('iris'),
      residency: 'hybrid',
    })
  })
  it('falls back to the first workspace when the active id is unknown', () => {
    expect(activeWorkspaceChrome(FIXTURE_WORKSPACES, 'no-such-ws')).toEqual({
      name: 'Core Platform',
      tintVar: workspaceTintVar('volt'),
      residency: 'local',
    })
  })
  it('falls back to a neutral Workspace/volt/local chrome for an empty pool', () => {
    expect(activeWorkspaceChrome([], 'ws-core')).toEqual({
      name: 'Workspace',
      tintVar: workspaceTintVar('volt'),
      residency: 'local',
    })
  })
})
