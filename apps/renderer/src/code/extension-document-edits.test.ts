import { expect, test, vi } from 'vitest'
import type { editor } from 'monaco-editor'
import { applyExtensionDocumentEdit, applyExtensionDocumentBatch } from './extension-document-edits'

const fixture = () => {
  const pushEditOperations = vi.fn()
  const pushStackElement = vi.fn()
  const model = { isDisposed: () => false, getVersionId: () => 3, getLineCount: () => 1,
    getLineLength: () => 6, getOffsetAt: (p: { column: number }) => p.column - 1,
    getValueLength: () => 6, getValue: () => 'abcdef', pushEditOperations, pushStackElement } as unknown as editor.ITextModel
  return { model, pushEditOperations, pushStackElement }
}
const entry = (start: number, end: number, text = 'x') => ({ start: { line: 0, character: start }, end: { line: 0, character: end }, text })

test('valid edits share a single undo group', () => {
  const f = fixture()
  applyExtensionDocumentEdit(f.model, { expectedVersion: 3, expectedText: 'abcdef', edits: [entry(0, 1), entry(4, 6)] })
  expect(f.pushEditOperations).toHaveBeenCalledTimes(1)
  expect(f.pushStackElement).toHaveBeenCalledTimes(2)
  expect(f.pushEditOperations.mock.calls[0]?.[1]).toHaveLength(2)
})
test('stale version, invalid ranges, overlapping edits and excessive output refuse before mutation', () => {
  for (const edit of [
    { expectedVersion: 2, edits: [entry(0, 1)] },
    { expectedVersion: 3, edits: [entry(5, 7)] },
    { expectedVersion: 3, edits: [entry(5, 2)] },
    { expectedVersion: 3, edits: [entry(0, 4), entry(3, 5)] },
    { expectedVersion: 3, edits: [entry(0, 0), entry(0, 0)] },
    { expectedVersion: 3, edits: [entry(0, 0, 'x'.repeat(1_048_576))] }
  ]) {
    const f = fixture()
    expect(() => applyExtensionDocumentEdit(f.model, { ...edit, expectedText: 'abcdef' })).toThrow()
    expect(f.pushEditOperations).not.toHaveBeenCalled()
    expect(f.pushStackElement).not.toHaveBeenCalled()
  }
})
test('a reopened model with a reused version cannot accept edits based on different content', () => {
  const f = fixture()
  expect(() => applyExtensionDocumentEdit(f.model, { expectedVersion: 3, expectedText: 'older!', edits: [entry(0, 1)] })).toThrow()
  expect(f.pushEditOperations).not.toHaveBeenCalled()
})
test('a stale later document rejects the whole batch before the first model is touched', () => {
  const first = fixture()
  const second = fixture()
  expect(() => applyExtensionDocumentBatch([
    { model: first.model, edit: { expectedVersion: 3, expectedText: 'abcdef', edits: [entry(0, 1)] } },
    { model: second.model, edit: { expectedVersion: 2, expectedText: 'abcdef', edits: [entry(0, 1)] } }
  ])).toThrow()
  expect(first.pushEditOperations).not.toHaveBeenCalled()
  expect(first.pushStackElement).not.toHaveBeenCalled()
})
test('a later commit failure rolls back earlier mutations in their existing undo group', () => {
  const first = fixture()
  const second = fixture()
  const inverse = [{ range: { startLineNumber: 1, startColumn: 1, endLineNumber: 1, endColumn: 2 }, text: 'a' }]
  first.pushEditOperations.mockImplementationOnce((_selection, _edits, callback) => callback(inverse))
  second.pushEditOperations.mockImplementationOnce(() => { throw new Error('injected commit failure') })
  expect(() => applyExtensionDocumentBatch([first, second].map(f => ({ model: f.model, edit: { expectedVersion: 3, expectedText: 'abcdef', edits: [entry(0, 1)] } })))).toThrow('injected commit failure')
  expect(first.pushEditOperations).toHaveBeenCalledTimes(2)
  expect(first.pushEditOperations.mock.calls[1]?.[1]).toBe(inverse)
  expect(first.pushStackElement).toHaveBeenCalledTimes(2)
})
test('duplicate models cannot be edited twice through alternate paths', () => {
  const f = fixture()
  const value = { model: f.model, edit: { expectedVersion: 3, expectedText: 'abcdef', edits: [entry(0, 1)] } }
  expect(() => applyExtensionDocumentBatch([value, value])).toThrow('duplicate')
  expect(f.pushEditOperations).not.toHaveBeenCalled()
})
