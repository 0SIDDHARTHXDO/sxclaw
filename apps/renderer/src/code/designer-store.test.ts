import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { DesignerDocument } from '@openassist/shared-contracts'
import { useDesignerStore as store } from './designer-store'
import { useCodeStore } from './code-store'

const deferred = () => {
  let resolve!: (value: any) => void
  let reject!: (value: unknown) => void
  const promise = new Promise<any>((yes, no) => { resolve = yes; reject = no })
  return { promise, resolve, reject }
}
const document = (id = 'first'): DesignerDocument => ({
  id, path: 'index.html', revision: 'a'.repeat(64), baseHash: 'a'.repeat(64),
  source: '<h1>Hello</h1>', framework: 'web-html', previewUrl: null, dirty: false,
  canUndo: true, canRedo: true, sourceMode: 'editable', components: [], rootIds: [], diagnostics: []
})
let api: Record<string, ReturnType<typeof vi.fn>>
let reload = vi.fn<(path: string) => Promise<void>>()
beforeEach(() => {
  api = Object.fromEntries(['detect', 'open', 'close', 'edit', 'undo', 'redo', 'save'].map(key => [key, vi.fn()]))
  api.close!.mockResolvedValue({ ok: true, data: { closed: true } })
  vi.stubGlobal('window', { desktopApi: { designer: api } })
  store.getState().resetForWorkspace()
  reload = vi.fn<(path: string) => Promise<void>>().mockResolvedValue(undefined)
  useCodeStore.setState({ workspace: { path: 'D:/A', name: 'A' }, dirty: {}, reloadFile: reload })
  vi.clearAllMocks()
})
afterEach(() => { store.setState({ document: null }); vi.unstubAllGlobals() })
const ready = () => store.setState({ document: document(), open: true })

describe('designer operation ownership', () => {
  it('rejects stale capabilities even after an unmounted A-B-A workspace round trip', async () => {
    const old = deferred(); api.detect!.mockReturnValueOnce(old.promise)
    const pending = store.getState().loadCapabilities()
    useCodeStore.setState({ workspace: { path: 'D:/B', name: 'B' } })
    useCodeStore.setState({ workspace: { path: 'D:/A', name: 'A' } })
    old.resolve({ ok: true, data: { documents: [{ path: 'old.html' }] } }); await pending
    expect(store.getState().capabilities).toBeNull()
    expect(store.getState().capabilitiesLoading).toBe(false)
  })
  it('keeps the latest capability response', async () => {
    const old = deferred(); api.detect!.mockReturnValueOnce(old.promise).mockResolvedValueOnce({ ok: true, data: { documents: [] } })
    const pending = store.getState().loadCapabilities(); await store.getState().loadCapabilities()
    old.resolve({ ok: false, error: { code: 'OLD', message: 'old error' } }); await pending
    expect(store.getState().error).toBeNull()
    expect(store.getState().capabilities).toEqual({ documents: [] })
  })
  it('releases an obsolete opened document without reopening the new workspace', async () => {
    const old = deferred(); api.open!.mockReturnValueOnce(old.promise)
    const pending = store.getState().openPath('index.html')
    useCodeStore.setState({ workspace: { path: 'D:/B', name: 'B' } })
    old.resolve({ ok: true, data: document('obsolete') }); await pending
    expect(store.getState().document).toBeNull()
    expect(store.getState().open).toBe(false)
    expect(api.close).toHaveBeenCalledWith({ documentId: 'obsolete' })
  })
  it('does not reopen a dismissed overlay after an open completes', async () => {
    const old = deferred(); api.open!.mockReturnValueOnce(old.promise)
    const pending = store.getState().openPath('index.html'); store.getState().closeOverlay()
    old.resolve({ ok: true, data: document() }); await pending
    expect(store.getState().document?.id).toBe('first')
    expect(store.getState().open).toBe(false)
  })
  it.each(['edit', 'undo', 'redo', 'save'] as const)('discards late %s responses without changing another project', async method => {
    ready(); const old = deferred(); api[method]!.mockReturnValueOnce(old.promise)
    const pending = method === 'edit' ? store.getState().edit({ kind: 'text', componentId: 'a', value: 'new' }) : store.getState()[method]()
    useCodeStore.setState({ workspace: { path: 'D:/B', name: 'B' } })
    const next = document('new-project'); store.setState({ document: next })
    old.resolve({ ok: true, data: method === 'save' ? { document: document(), savedHash: 'a', modifiedAt: 1 } : document() }); await pending
    expect(store.getState().document).toEqual(next)
    expect(reload).not.toHaveBeenCalled()
  })
  it('serializes save, edit, discard and duplicate save', async () => {
    ready(); const old = deferred(); api.save!.mockReturnValueOnce(old.promise)
    const pending = store.getState().save()
    await store.getState().save(); await store.getState().discardDocument()
    await store.getState().edit({ kind: 'text', componentId: 'a', value: 'new' })
    expect(api.save).toHaveBeenCalledTimes(1); expect(api.edit).not.toHaveBeenCalled(); expect(api.close).not.toHaveBeenCalled()
    old.resolve({ ok: true, data: { document: document(), savedHash: 'a', modifiedAt: 1 } }); await pending
    expect(reload).toHaveBeenCalledWith('index.html'); expect(store.getState().busy).toBe(false)
  })
  it('preserves the document and reports a rejected close request', async () => {
    ready(); api.close!.mockRejectedValueOnce(new Error('transport unavailable'))
    await store.getState().closeDocument()
    expect(store.getState().document?.id).toBe('first')
    expect(store.getState().error).toBe('transport unavailable'); expect(store.getState().busy).toBe(false)
  })
  it('does not open a replacement when closing the previous document fails', async () => {
    ready(); api.close!.mockResolvedValueOnce({ ok: false, error: { code: 'BUSY', message: 'saving' } })
    await store.getState().openPath('second.html')
    expect(api.open).not.toHaveBeenCalled(); expect(store.getState().document?.id).toBe('first')
  })
  it('keeps same-path metadata refreshes valid and releases failed requests', async () => {
    ready(); const old = deferred(); api.save!.mockReturnValueOnce(old.promise)
    const pending = store.getState().save()
    useCodeStore.setState({ workspace: { path: 'D:/A', name: 'Renamed' } })
    old.reject(new Error('write failed')); await pending
    expect(store.getState().error).toBe('write failed'); expect(store.getState().busy).toBe(false)
  })
})
