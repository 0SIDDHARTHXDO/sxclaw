import type { CodePatch } from '@openassist/shared-contracts'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { usePatchStore as store } from './patch-store'
import { useCodeStore } from './code-store'

// §31 retrofit: every Changes-review failure is a locale-free op id + normalized
// SxError (never a raw string), and an apply that wrote nothing is SURFACED rather
// than silently refreshed as if it had succeeded.

const PATCH_ID = '11111111-1111-4111-8111-111111111111'
const patch = (): CodePatch => ({
  id: PATCH_ID,
  turnId: null,
  sessionId: null,
  ops: [{ kind: 'write', path: 'a.ts', content: 'x' }],
  baseHashes: {},
  status: 'proposed'
} as unknown as CodePatch)

let list = vi.fn()
let review = vi.fn()
let apply = vi.fn()
let reject = vi.fn()

beforeEach(() => {
  store.getState().resetForWorkspace()
  useCodeStore.setState({ dirty: {}, workspace: null })
  store.setState({ open: true, patches: [patch()], activePatchId: PATCH_ID, files: [], issues: [], loading: false, applying: false, error: null, pendingCount: 1 })
  list = vi.fn().mockResolvedValue({ ok: true, data: { patches: [] } })
  review = vi.fn().mockResolvedValue({ ok: true, data: { patchId: PATCH_ID, files: [], issues: [], clean: true } })
  apply = vi.fn()
  reject = vi.fn()
  vi.stubGlobal('window', { desktopApi: { codepatch: { list, review, apply, reject, rejectFile: vi.fn(), undo: vi.fn(), reviewHunks: vi.fn(), setHunk: vi.fn(), applyHunks: vi.fn() } } })
})

const deferred = <T,>(): { promise: Promise<T>; resolve: (value: T) => void } => {
  let resolve!: (value: T) => void
  const promise = new Promise<T>((done) => { resolve = done })
  return { promise, resolve }
}

describe('patch review ownership and recovery', () => {
  it('reloads an active preview when a list refresh supersedes its pending request', async () => {
    const old = deferred<unknown>()
    review.mockReturnValueOnce(old.promise).mockResolvedValueOnce({ ok: true, data: { files: [{ path: 'fresh.ts' }], issues: [] } })
    list.mockResolvedValueOnce({ ok: true, data: { patches: [patch()] } })
    const pending = store.getState().review(PATCH_ID)
    await store.getState().refresh()
    old.resolve({ ok: true, data: { files: [{ path: 'old.ts' }], issues: [] } })
    await pending
    expect(store.getState().files).toEqual([{ path: 'fresh.ts' }])
    expect(store.getState().loading).toBe(false)
  })

  it('invalidates a response across A to B to A even without mounting the IDE', async () => {
    useCodeStore.setState({ workspace: { name: 'A', path: 'D:/A' } })
    const old = deferred<unknown>()
    list.mockReturnValueOnce(old.promise)
    const pending = store.getState().refresh()
    useCodeStore.setState({ workspace: { name: 'B', path: 'D:/B' } })
    useCodeStore.setState({ workspace: { name: 'A', path: 'D:/A' } })
    old.resolve({ ok: true, data: { patches: [patch()] } })
    await pending
    expect(store.getState().patches).toEqual([])
    expect(store.getState().loading).toBe(false)
    expect(review).not.toHaveBeenCalled()
  })

  it('does not strand an operation when the same workspace metadata is refreshed', async () => {
    useCodeStore.setState({ workspace: { name: 'A', path: 'D:/A' } })
    const old = deferred<unknown>()
    list.mockReturnValueOnce(old.promise)
    const pending = store.getState().refreshCount()
    useCodeStore.setState({ workspace: { name: 'Renamed label', path: 'D:/A' } })
    old.resolve({ ok: true, data: { patches: [patch()] } })
    await pending
    expect(store.getState().pendingCount).toBe(1)
  })

  it('keeps hunk reviews attached to the most recently selected file', async () => {
    store.setState({ inlinePatchId: PATCH_ID })
    const old = deferred<never>()
    vi.mocked(window.desktopApi.codepatch.reviewHunks).mockReturnValueOnce(old.promise).mockResolvedValueOnce({ ok: true, data: { patchId: PATCH_ID, path: 'b.ts', hunks: [] } } as never)
    const first = store.getState().reviewInlineHunks(PATCH_ID, 'a.ts')
    await store.getState().reviewInlineHunks(PATCH_ID, 'b.ts')
    old.resolve({ ok: true, data: { patchId: PATCH_ID, path: 'a.ts', hunks: [] } } as never)
    await first
    expect(store.getState().inlineHunkReview?.path).toBe('b.ts')
    await store.getState().applyInlineHunks(PATCH_ID, 'a.ts')
    expect(window.desktopApi.codepatch.applyHunks).not.toHaveBeenCalled()
  })

  it('clears loading and surfaces transport errors from list and inline review', async () => {
    list.mockRejectedValueOnce(new Error('connection closed'))
    await store.getState().refresh()
    expect(store.getState().loading).toBe(false)
    expect(store.getState().error?.op).toBe('list')
    review.mockRejectedValueOnce(new Error('connection closed'))
    await store.getState().previewInline(PATCH_ID)
    expect(store.getState().inlineLoading).toBe(false)
    expect(store.getState().error?.op).toBe('preview')
  })

  it('ignores a review that finishes after a newer patch selection', async () => {
    const otherId = '22222222-2222-4222-8222-222222222222'
    store.setState({ patches: [patch(), { ...patch(), id: otherId }] })
    const old = deferred<unknown>()
    review.mockReturnValueOnce(old.promise).mockResolvedValueOnce({ ok: true, data: { files: [{ path: 'new.ts' }], issues: [] } })
    const pending = store.getState().review(PATCH_ID)
    await store.getState().review(otherId)
    old.resolve({ ok: true, data: { files: [{ path: 'old.ts' }], issues: [] } })
    await pending
    expect(store.getState().activePatchId).toBe(otherId)
    expect(store.getState().files).toEqual([{ path: 'new.ts' }])
    expect(store.getState().loading).toBe(false)
  })

  it('does not resurrect dismissed inline proposals', async () => {
    const old = deferred<unknown>()
    review.mockReturnValueOnce(old.promise)
    const pending = store.getState().previewInline(PATCH_ID)
    store.getState().dismissInline()
    old.resolve({ ok: true, data: { files: [{ path: 'a.ts' }], issues: [] } })
    await pending
    expect(store.getState().inlinePatchId).toBeNull()
    expect(store.getState().inlineFiles).toEqual([])
    expect(store.getState().inlineLoading).toBe(false)
  })

  it('invalidates list and apply continuations on workspace reset', async () => {
    const oldList = deferred<unknown>()
    const oldApply = deferred<unknown>()
    list.mockReturnValueOnce(oldList.promise)
    apply.mockReturnValueOnce(oldApply.promise)
    const listing = store.getState().refresh()
    const applying = store.getState().acceptAll(PATCH_ID)
    store.getState().resetForWorkspace()
    useCodeStore.setState({ workspace: { name: 'other', path: 'D:/other' } })
    oldList.resolve({ ok: true, data: { patches: [patch()] } })
    oldApply.resolve({ ok: true, data: { appliedPaths: ['a.ts'], issues: [], status: 'applied' } })
    await Promise.all([listing, applying])
    expect(store.getState()).toMatchObject({ patches: [], pendingCount: 0, files: [], activePatchId: null, applying: false, loading: false })
    expect(list).toHaveBeenCalledTimes(1)
    expect(review).not.toHaveBeenCalled()
  })

  it('catches transport rejection and releases the mutation lock for retry', async () => {
    apply.mockRejectedValueOnce(new Error('IPC disconnected'))
    await store.getState().acceptAll(PATCH_ID)
    expect(store.getState().applying).toBe(false)
    expect(store.getState().error?.op).toBe('apply')
    apply.mockResolvedValueOnce({ ok: true, data: { appliedPaths: [], issues: [], status: 'applied' } })
    await store.getState().acceptAll(PATCH_ID)
    expect(apply).toHaveBeenCalledTimes(2)
  })

  it('serializes conflicting apply/reject/undo mutations', async () => {
    const old = deferred<unknown>()
    apply.mockReturnValueOnce(old.promise)
    const pending = store.getState().acceptAll(PATCH_ID)
    await store.getState().acceptFile(PATCH_ID, 'a.ts')
    await store.getState().reject(PATCH_ID)
    await store.getState().undo(PATCH_ID)
    expect(apply).toHaveBeenCalledTimes(1)
    expect(reject).not.toHaveBeenCalled()
    expect(window.desktopApi.codepatch.undo).not.toHaveBeenCalled()
    old.resolve({ ok: true, data: { appliedPaths: [], issues: [], status: 'applied' } })
    await pending
    expect(store.getState().applying).toBe(false)
  })

  it('passes dirty buffers to undo and surfaces their refusal', async () => {
    const issues = [{ path: 'a.ts', code: 'dirty', message: 'unsaved', opIndex: -1 }]
    useCodeStore.setState({ dirty: { 'a.ts': true } })
    vi.mocked(window.desktopApi.codepatch.undo).mockResolvedValueOnce({ ok: true, data: { patchId: PATCH_ID, status: 'applied', restoredPaths: [], issues } } as never)
    await store.getState().undo(PATCH_ID)
    expect(window.desktopApi.codepatch.undo).toHaveBeenCalledWith({ patchId: PATCH_ID, dirtyPaths: ['a.ts'] })
    expect(store.getState().error).toEqual({ op: 'not-applied', issues })
    expect(list).not.toHaveBeenCalled()
  })
})
afterEach(() => vi.unstubAllGlobals())

describe('patch-store §31 errors', () => {
  it('records a list failure as op "list" with the backend code and cause', async () => {
    list.mockResolvedValueOnce({ ok: false, error: { code: 'E-DB', message: 'database is locked' } })
    await store.getState().refresh()
    const err = store.getState().error
    expect(err?.op).toBe('list')
    expect(err !== null && 'error' in err ? err.error : null).toMatchObject({ code: 'E-DB', why: 'database is locked' })
  })

  it('records apply / preview / reject IPC failures under their own op ids', async () => {
    apply.mockResolvedValueOnce({ ok: false, error: { code: 'E-PATCH-ALREADY-APPLIED', message: 'This patch was already applied.' } })
    await store.getState().acceptAll(PATCH_ID)
    expect(store.getState().error?.op).toBe('apply')
    expect(store.getState().applying).toBe(false)

    review.mockResolvedValueOnce({ ok: false, error: { code: 'E-CONFINE', message: 'Path escapes the workspace.' } })
    await store.getState().review(PATCH_ID)
    expect(store.getState().error?.op).toBe('preview')

    reject.mockResolvedValueOnce({ ok: false, error: { code: 'E-DB', message: 'write failed' } })
    await store.getState().reject(PATCH_ID)
    expect(store.getState().error?.op).toBe('reject')
  })

  it('reports a whole-patch conflict (no hardcoded English) and re-previews', async () => {
    apply.mockResolvedValueOnce({ ok: true, data: { patchId: PATCH_ID, status: 'conflicted', appliedPaths: [], issues: [{ opIndex: 0, path: 'a.ts', code: 'conflict', message: 'changed' }] } })
    await store.getState().acceptAll(PATCH_ID)
    expect(store.getState().error).toEqual({ op: 'conflict', path: null })
    expect(review).toHaveBeenCalledTimes(1)
    expect(list).not.toHaveBeenCalled()
  })

  it('names the file on a single-file conflict', async () => {
    apply.mockResolvedValueOnce({ ok: true, data: { patchId: PATCH_ID, status: 'conflicted', appliedPaths: [], issues: [] } })
    await store.getState().acceptFile(PATCH_ID, 'src/app.ts')
    expect(store.getState().error).toEqual({ op: 'conflict', path: 'src/app.ts' })
    expect(apply).toHaveBeenCalledWith({ patchId: PATCH_ID, onlyPaths: ['src/app.ts'], dirtyPaths: [] })
  })

  it('surfaces an apply that wrote nothing instead of silently refreshing', async () => {
    const issues = [{ opIndex: 0, path: 'a.ts', code: 'anchor-not-found', message: 'Anchor not found.' }]
    apply.mockResolvedValueOnce({ ok: true, data: { patchId: PATCH_ID, status: 'proposed', appliedPaths: [], issues } })
    await store.getState().acceptAll(PATCH_ID)
    expect(store.getState().error).toEqual({ op: 'not-applied', issues })
    expect(review).toHaveBeenCalledTimes(1)
    expect(list).not.toHaveBeenCalled()
  })

  it('a successful apply clears nothing it should not and refreshes the list', async () => {
    apply.mockResolvedValueOnce({ ok: true, data: { patchId: PATCH_ID, status: 'applied', appliedPaths: ['a.ts'], issues: [] } })
    await store.getState().acceptAll(PATCH_ID)
    expect(store.getState().error).toBeNull()
    expect(list).toHaveBeenCalledTimes(1)
  })

  it('dismissError clears the record', async () => {
    list.mockResolvedValueOnce({ ok: false, error: { code: 'E-DB', message: 'x' } })
    await store.getState().refresh()
    store.getState().dismissError()
    expect(store.getState().error).toBeNull()
  })
})

it('refreshes open clean targets after approval and undo, preserving an unsaved buffer', async () => {
  const initial = useCodeStore.getState()
  const reloadFile = vi.fn(async (_path: string) => {})
  const paths = ['a.ts', 'b.ts', 'c.ts', 'closed.ts']
  useCodeStore.setState({ openTabs: paths.slice(0, 3), dirty: { 'b.ts': true }, reloadFile, requestReveal: async () => {} })
  try {
    apply.mockResolvedValueOnce({ ok: true, data: { patchId: PATCH_ID, status: 'applied', appliedPaths: paths, issues: [] } })
    await store.getState().acceptAll(PATCH_ID)
    expect(reloadFile.mock.calls).toEqual([['a.ts'], ['c.ts']])
    reloadFile.mockClear()
    vi.mocked(window.desktopApi.codepatch.undo).mockResolvedValueOnce({ ok: true, data: {
      patchId: PATCH_ID, status: 'rejected', restoredPaths: paths, issues: []
    } })
    await store.getState().undo(PATCH_ID)
    expect(reloadFile.mock.calls).toEqual([['a.ts'], ['c.ts']])
  } finally { useCodeStore.setState(initial, true) }
})
