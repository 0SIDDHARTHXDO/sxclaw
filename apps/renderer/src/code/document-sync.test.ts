import { afterEach, expect, it, vi } from 'vitest'
import { createDocumentSync } from './document-sync'
afterEach(() => vi.useRealTimers())

it('coalesces each file separately, including edits in a secondary/background model', async () => {
  vi.useFakeTimers()
  let a = 'a1'
  const models = new Map([['a', { getValue: () => a, isDisposed: () => false }], ['b', { getValue: () => 'b1', isDisposed: () => false }]])
  const send = vi.fn(async () => undefined)
  const sync = createDocumentSync({ model: path => models.get(path), session: path => 'session-' + path, send })
  sync.schedule('a'); sync.schedule('b'); a = 'a2'; sync.schedule('a')
  await vi.advanceTimersByTimeAsync(251)
  expect(send).toHaveBeenCalledTimes(2)
  expect(send).toHaveBeenCalledWith('session-a', 'a2')
  expect(send).toHaveBeenCalledWith('session-b', 'b1')
  sync.clear()
})

it('drops updates after a model closes, its session changes or workspace cleanup', async () => {
  vi.useFakeTimers()
  const model = { getValue: () => 'text', isDisposed: () => false }
  let current: typeof model | undefined = model
  let session = 'old'
  const send = vi.fn(async () => undefined)
  const sync = createDocumentSync({ model: () => current, session: () => session, send })
  sync.schedule('a'); current = undefined
  await vi.advanceTimersByTimeAsync(251)
  current = model; sync.schedule('a'); session = 'new'
  await vi.advanceTimersByTimeAsync(251)
  sync.schedule('a'); sync.clear()
  await vi.advanceTimersByTimeAsync(251)
  expect(send).not.toHaveBeenCalled()
})
