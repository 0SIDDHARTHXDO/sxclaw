import type { ExtensionDocumentEdit } from '@openassist/shared-contracts'
import type { editor } from 'monaco-editor'

/** Validate the entire batch before touching a model; one undo group, no disk writes. */
function prepareExtensionDocumentEdit(model: editor.ITextModel, edit: ExtensionDocumentEdit): editor.IIdentifiedSingleEditOperation[] {
  if (model.isDisposed() || model.getVersionId() !== edit.expectedVersion || model.getValue() !== edit.expectedText) throw new Error('The document changed; read it again before applying edits.')
  const operations = edit.edits.map(entry => {
    const range = { startLineNumber: entry.start.line + 1, startColumn: entry.start.character + 1,
      endLineNumber: entry.end.line + 1, endColumn: entry.end.character + 1 }
    for (const point of [entry.start, entry.end]) {
      if (point.line >= model.getLineCount() || point.character > model.getLineLength(point.line + 1)) throw new Error('Edit range is outside the document.')
    }
    const start = model.getOffsetAt({ lineNumber: range.startLineNumber, column: range.startColumn })
    const end = model.getOffsetAt({ lineNumber: range.endLineNumber, column: range.endColumn })
    if (end < start) throw new Error('Edit range is reversed.')
    return { range, text: entry.text, start, end }
  })
  const ordered = [...operations].sort((a, b) => a.start - b.start || a.end - b.end)
  for (let index = 1; index < ordered.length; index++) {
    const previous = ordered[index - 1]!
    const current = ordered[index]!
    if (current.start < previous.end || current.start === previous.start) throw new Error('Overlapping edit ranges are not supported.')
  }
  const newLength = model.getValueLength() + operations.reduce((sum, op) => sum + op.text.length - (op.end - op.start), 0)
  if (newLength > 1_048_576) throw new Error('The edited document exceeds 1 MB.')
  return operations.map(({ range, text }) => ({ range, text }))
}

export function applyExtensionDocumentEdit(model: editor.ITextModel, edit: ExtensionDocumentEdit): void {
  applyExtensionDocumentBatch([{ model, edit }])
}

/** No await between validation and commit; user input cannot interleave model writes. */
export function applyExtensionDocumentBatch(entries: readonly { model: editor.ITextModel; edit: ExtensionDocumentEdit }[]): void {
  if (entries.length === 0 || entries.length > 16 || new Set(entries.map(entry => entry.model)).size !== entries.length) throw new Error('Invalid or duplicate document batch.')
  const prepared = entries.map(entry => ({ ...entry, operations: prepareExtensionDocumentEdit(entry.model, entry.edit) }))
  const changed: Array<{ model: editor.ITextModel; inverse: editor.IIdentifiedSingleEditOperation[] }> = []
  try {
    for (const entry of prepared) {
      entry.model.pushStackElement()
      entry.model.pushEditOperations(null, entry.operations, inverse => {
        changed.push({ model: entry.model, inverse })
        return null
      })
    }
  } catch (error) {
    // Keep rollback in the same undo group; undo must not resurrect a failed batch.
    for (const entry of [...changed].reverse()) entry.model.pushEditOperations(null, entry.inverse, () => null)
    throw error
  } finally {
    for (const entry of prepared) entry.model.pushStackElement()
  }
}
