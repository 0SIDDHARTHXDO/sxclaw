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

test('walks only declared dependencies, avoids cycles and restores the exact parent version', async()=>{
  const detail=vi.fn(async input=>({ok:true,data:{...input,version:input.version??'2.0.0'}}))
  const store=await setup(vi.fn(),detail)
  Object.assign(window.desktopApi.extensions,{reviewRegistryInstall:vi.fn(async input=>({
    ok:true,data:{...input,requirements:{dependencies:['dev.child','dev.root'],bundled:['dev.pack']}}
  }))})
  await store.getState().openDetail({namespace:'dev',name:'root',version:'1.4.1'})
  await store.getState().reviewDetail()
  await store.getState().openDependency('dev.unknown')
  await store.getState().openDependency('dev.root')
  expect(detail).toHaveBeenCalledTimes(1)
  await store.getState().openDependency('dev.child')
  expect(store.getState().review).toBeNull()
  await store.getState().reviewDetail()
  await store.getState().openDependency('DEV.root')
  await store.getState().openDependency('dev.root')
  expect(detail).toHaveBeenCalledTimes(2)
  await store.getState().openDependency('dev.pack')
  expect(store.getState().parents).toHaveLength(2)
  await store.getState().backToParent()
  await store.getState().backToParent()
  expect(store.getState().detail).toMatchObject({name:'root',version:'1.4.1'})
  expect(store.getState().parents).toEqual([])
})

test('an old extension review cannot be applied to a different package',async()=>{
  const store=await setup(vi.fn(),vi.fn(async input=>({ok:true,data:input})))
  let done!:(v:unknown)=>void
  const installReviewed=vi.fn()
  const reviewRegistryInstall=vi.fn(()=>new Promise(resolve=>{done=resolve}))
  Object.assign(window.desktopApi.extensions,{reviewRegistryInstall,installReviewed})
  await store.getState().openDetail({namespace:'dev',name:'old'})
  const pending=store.getState().reviewDetail()
  await store.getState().openDetail({namespace:'dev',name:'new'})
  done({ok:true,data:{namespace:'dev',name:'old',token:'test'}})
  await pending
  await store.getState().confirmInstall()
  expect(store.getState()).toMatchObject({review:null,reviewing:false})
  expect(installReviewed).not.toHaveBeenCalled()
  reviewRegistryInstall.mockRejectedValueOnce(Error('offline'))
  await store.getState().reviewDetail()
  expect(store.getState().reviewing).toBe(false)
  expect(store.getState().reviewError).toContain('Retry')
})

test('text search uses relevance and preserves an explicit sort across query edits', async () => {
  const search = vi.fn().mockResolvedValue({ ok: true, data: {
    results: [{namespace:'example', name:'old'}], offset:0, limit:24, total:30, hasMore:true
  } })
  const store = await setup(search)
  await store.getState().openMarketplace()
  expect(search).toHaveBeenLastCalledWith(expect.objectContaining({sortBy:'downloads'}))
  store.getState().setQuery('vscode-mq')
  await store.getState().loadMore()
  expect(search).toHaveBeenCalledTimes(1)
  await store.getState().search()
  expect(search).toHaveBeenLastCalledWith(expect.objectContaining({query:'vscode-mq',sortBy:'relevance',offset:0}))
  store.getState().setQuery('')
  expect(store.getState().sortBy).toBe('downloads')
  store.getState().setSort('native')
  store.getState().setQuery('python')
  await store.getState().search()
  expect(search).toHaveBeenLastCalledWith(expect.objectContaining({query:'python',sortBy:'native',offset:0}))
  store.getState().setSort('downloads')
  store.getState().setQuery('formatter')
  expect(store.getState().sortBy).toBe('downloads')
})
