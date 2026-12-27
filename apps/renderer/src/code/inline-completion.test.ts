import { afterEach, expect, it, vi } from 'vitest'
import { registerInlineCompletionProvider } from './inline-completion'

afterEach(() => {
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

function fixture() {
  vi.useFakeTimers()
  let version = 1
  let eligible = true
  let enabled = true
  let modelRef = 'sample/first'
  const complete = vi.fn(async () => ({ ok: true, data: { text: 'a + b\n}' } }))
  vi.stubGlobal('window', { desktopApi: { inlineCompletion: { complete } } })
  const model = {
    getVersionId: () => version, isDisposed: () => false, getOffsetAt: () => 5,
    getPositionAt: (n: number) => n, getValueLength: () => 5, getLanguageId: () => 'typescript',
    getValueInRange: () => 'a + b'
  }
  type Provider = {provideInlineCompletions(...args: unknown[]): Promise<{items: unknown[]}>}
  let provider!: Provider
  const monaco = {
    Range: class { static fromPositions() { return {} } },
    languages: {registerInlineCompletionsProvider(_: unknown, instance: Provider) {
      provider = instance
      return { dispose() {} }
    }}
  } as unknown as Parameters<typeof registerInlineCompletionProvider>[0]
  const handle = registerInlineCompletionProvider(monaco, {
    eligible: () => eligible, enabled: () => enabled, modelRef: () => modelRef, symbols: () => ['Cart']
  })
  return {
    complete, request: () => provider.provideInlineCompletions(model, {lineNumber: 1, column: 6}, {}, {isCancellationRequested: false}),
    change: () => version++, guard: () => { eligible = false }, disable: () => { enabled = false },
    switchModel: () => { modelRef = 'sample/second' }, dispose: () => handle.dispose()
  }
}

it.each(['change','disable','guard','switchModel','dispose'] as const)('skips an invalidated request before provider billing on %s', async action => {
  const f = fixture()
  const pending = f.request()
  f[action]()
  await vi.advanceTimersByTimeAsync(350)
  expect(await pending).toEqual({items: []})
  expect(f.complete).not.toHaveBeenCalled()
})

it('drops a stale response after dispatch and keeps a fresh multiline answer', async () => {
  const f = fixture()
  f.complete.mockImplementationOnce(async () => {
    f.change()
    return {ok: true, data: {text: 'old'}}
  })
  const stale = f.request()
  await vi.advanceTimersByTimeAsync(350)
  expect(await stale).toEqual({items: []})
  const pending = f.request()
  await vi.advanceTimersByTimeAsync(350)
  expect(await pending).toMatchObject({items: [{insertText: 'a + b\n}'}]})
  expect(f.complete).toHaveBeenCalledWith(expect.objectContaining({ relatedSymbols: ['Cart'] }))
})

it('deduplicates concurrent suggestions for the same revision, without caching completed output',async()=>{
  const f=fixture()
  let finish!:()=>void
  f.complete.mockImplementationOnce(async()=>{
    await new Promise<void>(resolve=>{finish=resolve})
    return {ok:true,data:{text:'one'}}
  })
  const first=f.request()
  await vi.advanceTimersByTimeAsync(350)
  const next=f.request()
  await vi.advanceTimersByTimeAsync(350)
  expect(f.complete).toHaveBeenCalledTimes(1)
  finish()
  expect(await first).toEqual({items:[]})
  expect(await next).toMatchObject({items:[{insertText:'one'}]})
  const again=f.request()
  await vi.advanceTimersByTimeAsync(350)
  await again
  expect(f.complete).toHaveBeenCalledTimes(2)
})
