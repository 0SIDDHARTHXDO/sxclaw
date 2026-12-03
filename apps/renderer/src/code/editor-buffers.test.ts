import { expect, it } from 'vitest'
import { fileContextText, registerEditorBufferReader } from './editor-buffers'

const file = { root: 'A', path: 'main.ts', saved: 'old disk', dirty: true, secretGuarded: false }
it('AI attachments read unsaved code and never use a dirty saved fallback', () => {
  const release = registerEditorBufferReader((root, path) => root === 'A' && path === 'main.ts' ? 'latest buffer' : undefined)
  try {
    expect(fileContextText(file)).toBe('latest buffer')
    expect(() => fileContextText({ ...file, root: 'B' })).toThrow('unavailable')
    expect(() => fileContextText({ ...file, secretGuarded: true })).toThrow('Sensitive')
  } finally { release() }
  expect(() => fileContextText(file)).toThrow('unavailable')
  expect(fileContextText({ ...file, dirty: false })).toBe('old disk')
})

it('old editor cleanup does not unregister a new editor reader', () => {
  const old = registerEditorBufferReader(() => 'old')
  const next = registerEditorBufferReader(() => 'new')
  old()
  try { expect(fileContextText(file)).toBe('new') } finally { next() }
})
