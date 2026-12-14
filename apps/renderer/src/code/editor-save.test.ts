import { expect, it, vi } from 'vitest'
import { createEditorSaver } from './editor-save'

function setup() {
  let version = 1
  let current = true
  let finish!: (value: 'saved' | 'conflict' | 'error') => void
  const model = { getVersionId: () => version, getValue: () => String(version), isDisposed: () => false }
  const persist = vi.fn().mockImplementationOnce(() => new Promise(resolve => { finish = resolve })).mockResolvedValue('saved')
  const save = createEditorSaver()
  return { save: () => save(model, () => current, persist), persist,
    update: () => ++version, close: () => { current = false }, finish: (status: 'saved'|'conflict'|'error') => finish(status) }
}
it('shares a slow write, then saves the latest requested revision only', async () => {
  const file = setup()
  const first = file.save()
  expect(file.save()).toBe(first)
  file.update()
  const second = file.save()
  file.update()
  const last = file.save()
  expect(file.persist).toHaveBeenCalledTimes(1)
  file.finish('saved')
  await Promise.all([first,second])
  expect(await last).toBe('saved')
  expect(file.persist.mock.calls).toEqual([['1'],['3']])
})
it.each(['error','conflict'] as const)('never retries a %s automatically', async status => {
  const file = setup()
  const first = file.save()
  file.update()
  const next = file.save()
  file.finish(status)
  expect(await first).toBe(status)
  expect(await next).toBe(status)
  expect(file.persist).toHaveBeenCalledTimes(1)
  expect(await file.save()).toBe('saved')
})
it.each(['close','update'] as const)('does not save after %s invalidates the pending edit', async action => {
  const file = setup()
  const first = file.save()
  file.update()
  const next = file.save()
  file[action]()
  file.finish('saved')
  await first
  expect(await next).toBe('error')
  expect(file.persist).toHaveBeenCalledTimes(1)
})
