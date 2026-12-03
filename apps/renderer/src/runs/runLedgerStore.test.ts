import type { PermissionDecision, PermissionDecisionsResult, RunDetailResult, RunListResult, RunRecord, TaskRecord } from '@openassist/shared-contracts'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useRunLedgerStore as store } from './runLedgerStore'

const deferred = <T>() => {
  let resolve!: (value: T) => void
  let reject!: (error: Error) => void
  const promise = new Promise<T>((yes, no) => { resolve = yes; reject = no })
  return { promise, resolve, reject }
}
const run = (id: string): RunRecord => ({ id, taskId: 'task', workspaceId: 'workspace', mode: 'ask', modelId: 'model', profileId: 'chat', origin: 'composer', status: 'completed', startedAt: 1, endedAt: 2, parentRunId: null, kind: 'initial', scheduleRunId: null, gatewayExecutionId: null, lastSeq: 0, lastEventAt: null })
const detail = (id: string): RunDetailResult => ({ ok: true, data: { run: run(id), events: [], checkpoints: [] } })
const decision = (id: string): PermissionDecision => ({ id, runId: 'run', category: 'write', target: 'write_file', tier: 'high', ruleId: null, outcome: 'confirmed', decidedBy: 'user', grantScope: null, expiresAt: null, decidedAt: 1 })
const decisions = (ids: readonly string[]): PermissionDecisionsResult => ({ ok: true, data: { decisions: ids.map(decision) } })
let list = vi.fn()
let get = vi.fn()
let listDecisions = vi.fn()
let renameTask = vi.fn()
let archiveTask = vi.fn()
let deleteTask = vi.fn()
beforeEach(() => {
  store.getState().clearSelection()
  store.setState({ tasks: [], runs: [], detail: null, decisions: [], loadState: 'idle', error: null })
  list = vi.fn().mockResolvedValue({ ok: true, data: [] })
  get = vi.fn()
  listDecisions = vi.fn().mockResolvedValue({ ok: true, data: { decisions: [] } })
  renameTask = vi.fn()
  archiveTask = vi.fn()
  deleteTask = vi.fn()
  vi.stubGlobal('window', { desktopApi: { runs: { list, get, renameTask, archiveTask, deleteTask, listTasks: vi.fn().mockResolvedValue({ ok: true, data: [] }) }, permissions: { listDecisions } } })
})
afterEach(() => vi.unstubAllGlobals())

describe('Run Ledger authoritative cache', () => {
  it('deletes a task, prunes its runs, and clears a run selected under it', async () => {
    const task: TaskRecord = { id: 'task', workspaceId: 'workspace', title: 'Work', createdAt: 1, updatedAt: 1, archived: false }
    store.setState({ tasks: [task], runs: [run('r1')], selectedRunId: 'r1' })
    deleteTask.mockResolvedValueOnce({ ok: true, data: {} })

    expect(await store.getState().deleteTask('task', 'Work')).toBe(true)
    expect(store.getState().tasks).toHaveLength(0)
    expect(store.getState().runs).toHaveLength(0)
    expect(store.getState().selectedRunId).toBeNull()
    expect(deleteTask).toHaveBeenCalledWith({ id: 'task', expectedTitle: 'Work' })
  })

  it('renames a task by adopting the ledger result, and keeps the cached title on failure', async () => {
    const task: TaskRecord = { id: 't1', workspaceId: 'w', title: 'Old', createdAt: 1, updatedAt: 1, archived: false }
    store.setState({ tasks: [task] })

    renameTask.mockResolvedValueOnce({ ok: true, data: { ...task, title: 'New', updatedAt: 9 } })
    expect(await store.getState().renameTask('t1', 'New')).toBe(true)
    expect(store.getState().tasks[0]?.title).toBe('New')
    expect(renameTask).toHaveBeenCalledWith({ id: 't1', title: 'New' })

    renameTask.mockResolvedValueOnce({ ok: false, error: { code: 'E-RUNS-NOT-FOUND', message: 'gone' } })
    expect(await store.getState().renameTask('t1', 'Ignored')).toBe(false)
    expect(store.getState().tasks[0]?.title).toBe('New')
    expect(store.getState().error).toMatchObject({ op: 'list' })
  })

  it('archives a task by adopting the ledger result', async () => {
    const task: TaskRecord = { id: 't1', workspaceId: 'w', title: 'Work', createdAt: 1, updatedAt: 1, archived: false }
    store.setState({ tasks: [task] })
    archiveTask.mockResolvedValueOnce({ ok: true, data: { ...task, archived: true, updatedAt: 9 } })
    expect(await store.getState().archiveTask('t1', true)).toBe(true)
    expect(store.getState().tasks[0]?.archived).toBe(true)
    expect(archiveTask).toHaveBeenCalledWith({ id: 't1', archived: true })
  })

  it('list refresh and selection do not invalidate each other', async () => {
    const items = deferred<RunListResult>()
    const selected = deferred<RunDetailResult>()
    list.mockReturnValueOnce(items.promise)
    get.mockReturnValueOnce(selected.promise)
    const a = store.getState().load()
    const b = store.getState().selectRun('a')
    items.resolve({ ok: true, data: [run('a')] })
    await a
    expect(store.getState().runs).toHaveLength(1)
    expect(store.getState().loadState).toBe('loading')
    selected.resolve(detail('a'))
    await b
    expect(store.getState()).toMatchObject({ selectedRunId: 'a', detail: { run: { id: 'a' } }, loadState: 'ready' })
  })
  it('discards stale selections and keeps detail mounted during same-run refresh', async () => {
    const old = deferred<RunDetailResult>()
    get.mockReturnValueOnce(old.promise).mockResolvedValueOnce(detail('b'))
    const a = store.getState().selectRun('a')
    await store.getState().selectRun('b')
    old.resolve(detail('a'))
    await a
    expect(store.getState().detail?.run.id).toBe('b')
    const refresh = deferred<RunDetailResult>()
    get.mockReturnValueOnce(refresh.promise)
    const b = store.getState().selectRun('b')
    expect(store.getState().detail?.run.id).toBe('b')
    refresh.resolve(detail('b'))
    await b
  })
  it('clearing selection invalidates pending detail, and transport errors settle', async () => {
    const response = deferred<RunDetailResult>()
    get.mockReturnValueOnce(response.promise)
    const pending = store.getState().selectRun('a')
    store.getState().clearSelection()
    response.resolve(detail('a'))
    await pending
    expect(store.getState().detail).toBeNull()
    get.mockRejectedValueOnce(new Error('raw secret must not enter UI'))
    await store.getState().selectRun('b')
    expect(store.getState().loadState).toBe('error')
    // A transport throw is redacted to a cause-free reason, so the raw message
    // (which may hold a secret) can never reach the UI.
    expect(store.getState().error).toEqual({ op: 'detail', cause: null })
    expect(JSON.stringify(store.getState().error)).not.toContain('secret')
  })
  it('the latest list request wins even when older responses arrive last', async () => {
    const older = deferred<RunListResult>()
    list.mockReturnValueOnce(older.promise).mockResolvedValueOnce({ ok: true, data: [run('b')] })
    const a = store.getState().load()
    await store.getState().load({ statuses: ['completed'] })
    older.resolve({ ok: true, data: [run('a')] })
    await a
    expect(store.getState().runs.map((item) => item.id)).toEqual(['b'])
  })
  it('joins the durable decision trace onto a selected run', async () => {
    get.mockResolvedValueOnce(detail('a'))
    listDecisions.mockResolvedValueOnce(decisions(['d1', 'd2']))
    await store.getState().selectRun('a')
    expect(store.getState().detail?.run.id).toBe('a')
    expect(store.getState().decisions.map((item) => item.id)).toEqual(['d1', 'd2'])
    expect(listDecisions).toHaveBeenCalledWith({ runId: 'a' })
    expect(store.getState().loadState).toBe('ready')
  })
  it('a decision-trace read failure never blanks the loaded run', async () => {
    get.mockResolvedValue(detail('a'))
    listDecisions.mockRejectedValueOnce(new Error('raw secret must not surface'))
    await store.getState().selectRun('a')
    expect(store.getState().detail?.run.id).toBe('a')
    expect(store.getState().decisions).toEqual([])
    expect(store.getState().loadState).toBe('ready')
    expect(store.getState().error).toBeNull()
    listDecisions.mockResolvedValueOnce({ ok: false, error: { code: 'E-PERM', message: 'denied', next: 'retry' } })
    await store.getState().selectRun('a')
    expect(store.getState().detail?.run.id).toBe('a')
    expect(store.getState().decisions).toEqual([])
  })
  it('clearing selection resets the decision trace', async () => {
    get.mockResolvedValueOnce(detail('a'))
    listDecisions.mockResolvedValueOnce(decisions(['d1']))
    await store.getState().selectRun('a')
    expect(store.getState().decisions).toHaveLength(1)
    store.getState().clearSelection()
    expect(store.getState().decisions).toEqual([])
    expect(store.getState().detail).toBeNull()
  })
  it('a stale selection cannot overwrite the newer run decision trace', async () => {
    const aGet = deferred<RunDetailResult>()
    get.mockReturnValueOnce(aGet.promise).mockResolvedValueOnce(detail('b'))
    listDecisions.mockResolvedValueOnce(decisions(['b1']))
    const a = store.getState().selectRun('a')
    await store.getState().selectRun('b')
    expect(store.getState().detail?.run.id).toBe('b')
    expect(store.getState().decisions.map((item) => item.id)).toEqual(['b1'])
    aGet.resolve(detail('a'))
    await a
    expect(store.getState().detail?.run.id).toBe('b')
    expect(store.getState().decisions.map((item) => item.id)).toEqual(['b1'])
    expect(listDecisions).toHaveBeenCalledTimes(1)
  })
})
