import { afterEach, expect, test, vi } from 'vitest'
import { extensionSearchInputSchema } from '../../../../packages/shared-contracts/src/extensions'

vi.mock('./extensions-store', () => ({ useExtensionsStore: { getState: () => ({ load: vi.fn() }) } }))
afterEach(() => vi.unstubAllGlobals())

async function setup(search = vi.fn(), catalogDetail = vi.fn()) {
  vi.stubGlobal('window', { desktopApi: { extensions: { search, catalogDetail } } })
  vi.resetModules()
  return (await import('./marketplace-store')).useMarketplaceStore
}

test('all 18,000 fixture entries remain reachable through pagination', async () => {
  const count = 18_000
  const search = vi.fn(async (input) => {
    const parsed = extensionSearchInputSchema.parse(input)
    // A registry may return a smaller page size than requested.
    const limit = 20
    return { ok: true, data: { results: Array.from({ length: Math.min(limit, count - parsed.offset) }, (_, i) => ({ namespace: 'fixture', name: `ext-${parsed.offset + i}` })), offset: parsed.offset, limit, total: count, hasMore: parsed.offset + limit < count } }
  })
  const store = await setup(search)
  await store.getState().search()
  while (store.getState().hasMore) await store.getState().loadMore()
  expect(store.getState().results).toHaveLength(count)
  expect(store.getState().results.at(-1)?.name).toBe('ext-17999')
  expect(search).toHaveBeenCalledTimes(900)
  expect(store.getState().error).toBeNull()
})

test('rejected search clears busy flags and permits retry', async () => {
  const search = vi.fn().mockRejectedValueOnce(new Error('offline')).mockResolvedValue({ ok: true, data: { results: [], offset: 0, limit: 24, total: 0, hasMore: false } })
  const store = await setup(search)
  await store.getState().search()
  expect(store.getState()).toMatchObject({ loading: false, loadingMore: false, error: 'offline' })
  await store.getState().search()
  expect(store.getState().error).toBeNull()
})

test('late detail responses cannot overwrite the selected extension or reopen a closed panel', async () => {
  let finish!: (value: unknown) => void
  const detail = vi.fn().mockImplementationOnce(() => new Promise(resolve => { finish = resolve })).mockResolvedValue({ ok: true, data: { name: 'new' } })
  const store = await setup(vi.fn(), detail)
  const older = store.getState().openDetail({ namespace: 'fixture', name: 'old' })
  await store.getState().openDetail({ namespace: 'fixture', name: 'new' })
  finish({ ok: true, data: { name: 'old' } })
  await older
  expect(store.getState().detail?.name).toBe('new')
  detail.mockImplementationOnce(() => new Promise(resolve => { finish = resolve }))
  const pending = store.getState().openDetail({ namespace: 'fixture', name: 'closed' })
  store.getState().closeDetail()
  finish({ ok: true, data: { name: 'closed' } })
  await pending
  expect(store.getState()).toMatchObject({ detail: null, detailLoading: false })
})

test('empty registry pages stop pagination even when hasMore is inconsistent', async () => {
  const store = await setup(vi.fn().mockResolvedValue({ ok: true, data: { results: [], offset: 0, limit: 24, total: 100, hasMore: true } }))
  await store.getState().search()
  expect(store.getState().hasMore).toBe(false)
})
