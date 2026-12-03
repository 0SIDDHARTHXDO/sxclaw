import { expect, it, vi } from 'vitest'
import { formatEditorModel } from './format-editor-model'

it('does not overwrite typing or undo/redo while a formatter is pending', async () => {
  let version = 1
  const apply = vi.fn()
  const error = await formatEditorModel({
    model: { getValue: () => 'original', getVersionId: () => version, isDisposed: () => false },
    isCurrent: () => true,
    format: async () => { version += 1; return { ok: true, data: { changed: true, text: 'formatted original' } } }, apply
  })
  expect(error).toContain('document changed')
  expect(apply).not.toHaveBeenCalled()
})

it('ignores old workspace results and applies an unchanged current revision once', async () => {
  let current = true
  const apply = vi.fn()
  const model = { getValue: () => 'original', getVersionId: () => 1, isDisposed: () => false }
  expect(await formatEditorModel({ model, isCurrent: () => current, apply,
    format: async () => { current = false; return { ok: false, error: { message: 'old error' } } }
  })).toBeNull()
  expect(apply).not.toHaveBeenCalled()
  current = true
  await formatEditorModel({ model, isCurrent: () => current, apply,
    format: async text => ({ ok: true, data: { changed: true, text: text + ' formatted' } }) })
  expect(apply).toHaveBeenCalledExactlyOnceWith('original formatted')
})
