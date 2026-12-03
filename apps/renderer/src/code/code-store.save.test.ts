import { afterEach, beforeEach, expect, test, vi } from 'vitest'

beforeEach(() => vi.resetModules())
afterEach(() => vi.unstubAllGlobals())
async function setup(writeFile: ReturnType<typeof vi.fn>) {
  vi.stubGlobal('window', { localStorage: { getItem: () => null, setItem() {} },
    setTimeout: globalThis.setTimeout, clearTimeout: globalThis.clearTimeout,
    addEventListener() {}, removeEventListener() {}, desktopApi: { codefs: { writeFile } } })
  const { useCodeStore: store } = await import('./code-store')
  store.setState({ workspace: { path: 'C:/work', name: 'work' },
    fileCache: { 'main.ts': { content: 'saved', hash: 'old-hash', sizeBytes: 5, modifiedAt: 1, secretGuarded: false } }, dirty: { 'main.ts': true } })
  return store
}
const success = { ok: true, data: { hash: 'new-hash', sizeBytes: 7, modifiedAt: 2 } }
test('watcher refresh while saving keeps the writer attached to the same project', async () => {
  let complete!: (value: unknown) => void
  const store = await setup(vi.fn(() => new Promise(resolve => { complete = resolve })))
  const pending = store.getState().saveFile('main.ts', 'updated')
  store.setState({ workspace: { path: 'C:/work', name: 'work' } })
  complete(success)
  expect(await pending).toBe('saved')
  expect(store.getState().dirty['main.ts']).toBeUndefined()
  expect(store.getState().fileCache['main.ts']?.hash).toBe('new-hash')
})
test('reopening the same path invalidates the previous project save', async () => {
  let complete!: (value: unknown) => void
  const store = await setup(vi.fn(() => new Promise(resolve => { complete = resolve })))
  const pending = store.getState().saveFile('main.ts', 'old session')
  store.setState({ workspaceRevision: store.getState().workspaceRevision + 2 })
  complete(success)
  expect(await pending).toBe('error')
  expect(store.getState().fileCache['main.ts']?.hash).toBe('old-hash')
})
test('typing during save retains dirty state while updating the saved baseline', async () => {
  let complete!: (value: unknown) => void
  const write = vi.fn(() => new Promise(resolve => { complete = resolve }))
  const store = await setup(write)
  const pending = store.getState().saveFile('main.ts', 'saving')
  store.getState().markDirty('main.ts')
  complete(success)
  expect(await pending).toBe('saved')
  expect(store.getState().dirty['main.ts']).toBe(true)
  expect(store.getState().fileCache['main.ts']).toMatchObject({ content: 'saving', hash: 'new-hash' })
  expect(write).toHaveBeenCalledWith({ path: 'main.ts', content: 'saving', expectedHash: 'old-hash' })
})
test('old workspace response cannot clear or replace a new workspace buffer', async () => {
  let complete!: (value: unknown) => void
  const store = await setup(vi.fn(() => new Promise(resolve => { complete = resolve })))
  const pending = store.getState().saveFile('main.ts', 'saving')
  store.setState({ workspace: { path: 'C:/other', name: 'other' } })
  complete(success)
  expect(await pending).toBe('error')
  expect(store.getState().fileCache['main.ts']?.content).toBe('saved')
  expect(store.getState().dirty['main.ts']).toBe(true)
})
test('overlapping saves are refused; transport failure releases the save lock', async () => {
  let fail!: (error: Error) => void
  const write = vi.fn().mockImplementationOnce(() => new Promise((_resolve, reject) => { fail = reject })).mockResolvedValue(success)
  const store = await setup(write)
  const pending = store.getState().saveFile('main.ts', 'saving')
  expect(await store.getState().saveFile('main.ts', 'racing')).toBe('error')
  expect(write).toHaveBeenCalledTimes(1)
  fail(new Error('disconnected'))
  expect(await pending).toBe('error')
  expect(store.getState().dirty['main.ts']).toBe(true)
  expect(await store.getState().saveFile('main.ts', 'retry')).toBe('saved')
  expect(store.getState().dirty['main.ts']).toBeUndefined()
})
test('disk conflicts retain unsaved text and open the conflict state', async () => {
  const store = await setup(vi.fn().mockResolvedValue({ ok: false, error: { code: 'E-CODE-CONFLICT', message: 'changed' } }))
  expect(await store.getState().saveFile('main.ts', 'unsaved')).toBe('conflict')
  expect(store.getState().conflictPath).toBe('main.ts')
  expect(store.getState().dirty['main.ts']).toBe(true)
  expect(store.getState().fileCache['main.ts']?.hash).toBe('old-hash')
})

test('conflict overwrite retains typing made while writing and does not use the stale disk hash', async () => {
  let complete!: (value: unknown) => void
  const write = vi.fn(() => new Promise(resolve => { complete = resolve }))
  const store = await setup(write)
  store.setState({ conflictPath: 'main.ts' })
  const pending = store.getState().resolveConflict('overwrite', 'snapshot')
  store.getState().markDirty('main.ts')
  complete(success)
  await pending
  expect(write).toHaveBeenCalledWith({ path: 'main.ts', content: 'snapshot' })
  expect(store.getState().dirty['main.ts']).toBe(true)
  expect(store.getState().fileCache['main.ts']?.content).toBe('snapshot')
})

test.each(['overwrite', 'reload'] as const)('conflict %s cannot write state into another workspace', async mode => {
  let complete!: (value: unknown) => void
  const request = vi.fn(() => new Promise(resolve => { complete = resolve }))
  const store = await setup(request)
  Object.assign(window.desktopApi.codefs, { readFile: request })
  store.setState({ conflictPath: 'main.ts' })
  const pending = store.getState().resolveConflict(mode, 'old project')
  store.setState({ workspace: { path: 'C:/new', name: 'new' } })
  complete({ ...success, data: { ...success.data, content: 'old disk', secretGuarded: false } })
  await pending
  expect(store.getState().fileCache['main.ts']?.content).toBe('saved')
  expect(store.getState().dirty['main.ts']).toBe(true)
})

test('conflict reload preserves edits entered while the read is pending', async () => {
  let complete!: (value: unknown) => void
  const store = await setup(vi.fn())
  Object.assign(window.desktopApi.codefs, { readFile: vi.fn(() => new Promise(resolve => { complete = resolve })) })
  store.setState({ conflictPath: 'main.ts' })
  const pending = store.getState().resolveConflict('reload', '')
  store.getState().markDirty('main.ts')
  complete({ ok: true, data: { content: 'disk', hash: 'disk-hash', sizeBytes: 4, modifiedAt: 3, secretGuarded: false } })
  await pending
  expect(store.getState().dirty['main.ts']).toBe(true)
  expect(store.getState().fileCache['main.ts']?.content).toBe('saved')
  expect(store.getState().conflictPath).toBe('main.ts')
})

test('failed conflict reload releases its lock for a later save', async () => {
  const store = await setup(vi.fn().mockResolvedValue(success))
  Object.assign(window.desktopApi.codefs, { readFile: vi.fn().mockRejectedValue(new Error('disk disconnected')) })
  store.setState({ conflictPath: 'main.ts' })
  await store.getState().resolveConflict('reload', '')
  expect(store.getState().dirty['main.ts']).toBe(true)
  expect(store.getState().lastError).not.toBeNull()
  expect(await store.getState().saveFile('main.ts', 'retry')).toBe('saved')
})
