import { beforeEach, expect, it, vi } from 'vitest'
import { lintEditorModel } from './lint-editor-model'
import { useLintStore } from './lint-store'

beforeEach(() => useLintStore.getState().reset())
const deferred = <T>() => {
  let resolve!: (value: T) => void
  const promise = new Promise<T>(done => { resolve = done })
  return { promise, resolve }
}
const ok = { ok: true as const, data: { status: 'ok' as const, diagnostics: [] } }
const options = () => ({
  path: 'main.ts', model: { getValue: () => 'unsaved', getVersionId: () => 1, isDisposed: () => false },
  isCurrent: () => true, cancel: async () => undefined, lint: vi.fn(async () => ok)
})

it('lints the captured unsaved text and records current results', async () => {
  const input = options()
  expect(await lintEditorModel(input)).toEqual({ applied: true, error: null })
  expect(input.lint).toHaveBeenCalledWith('unsaved')
  expect(useLintStore.getState().byPath['main.ts']?.status).toBe('ok')
})

it('typing while cancellation is pending prevents launching stale lint', async () => {
  const cancelled = deferred<void>()
  let version = 1
  const input = options()
  input.model.getVersionId = () => version
  const pending = lintEditorModel({ ...input, cancel: () => cancelled.promise })
  version++
  cancelled.resolve()
  expect(await pending).toEqual({ applied: false, error: null })
  expect(input.lint).not.toHaveBeenCalled()
  expect(useLintStore.getState().byPath['main.ts']).toBeUndefined()
})

it('out-of-order cancellation cannot supersede the newer lint run', async () => {
  const cancelled = deferred<void>()
  const input = options()
  const old = lintEditorModel({ ...input, cancel: () => cancelled.promise })
  await lintEditorModel(options())
  cancelled.resolve()
  expect(await old).toEqual({ applied: false, error: null })
  expect(input.lint).not.toHaveBeenCalled()
  expect(useLintStore.getState().byPath['main.ts']?.status).toBe('ok')
})

it('an old workspace result cannot overwrite a new result for the same relative path', async () => {
  const response = deferred<typeof ok>()
  const input = options()
  const pending = lintEditorModel({ ...input, lint: () => response.promise })
  await Promise.resolve(); await Promise.resolve()
  useLintStore.getState().reset()
  await lintEditorModel({ ...options(), lint: async () => ({ ok: false, error: { code: 'NEW', message: 'new project failure' } }) })
  response.resolve(ok)
  expect(await pending).toEqual({ applied: false, error: null })
  expect(useLintStore.getState().byPath['main.ts']?.error?.message).toBe('new project failure')
})

it('a changed model or workspace discards completed diagnostics without a stuck running entry', async () => {
  const response = deferred<typeof ok>()
  let current = true
  const pending = lintEditorModel({ ...options(), isCurrent: () => current, lint: () => response.promise })
  await Promise.resolve(); await Promise.resolve()
  current = false
  response.resolve(ok)
  expect(await pending).toEqual({ applied: false, error: null })
  expect(useLintStore.getState().byPath['main.ts']).toBeUndefined()
})

it('clearing edited diagnostics invalidates pending results, and current failures are visible', async () => {
  const response = deferred<typeof ok>()
  const pending = lintEditorModel({ ...options(), lint: () => response.promise })
  await Promise.resolve(); await Promise.resolve()
  useLintStore.getState().clear('main.ts')
  response.resolve(ok)
  expect((await pending).applied).toBe(false)
  const failure = await lintEditorModel({ ...options(), lint: async () => { throw new Error('disconnected') } })
  expect(failure).toEqual({ applied: true, error: 'disconnected' })
  expect(useLintStore.getState().byPath['main.ts']?.status).toBe('error')
})
