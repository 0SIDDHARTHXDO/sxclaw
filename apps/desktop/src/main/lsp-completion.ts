/**
 * LSP completion normalization (Master PRD LANG-002) — pure, unit-tested.
 *
 * A language server may answer with a bare array or a CompletionList, item labels as a
 * string or `{label, description}`, documentation as a string or a MarkupContent, and
 * insertion via `insertText`, `textEdit.newText` or only the label. This module turns all
 * of that into one bounded, serialisable shape and DROPS every field that would let a
 * server change the document in ways the user never saw:
 *
 *  - `additionalTextEdits` are ignored (they are not applied);
 *  - command-bearing items keep their text only (no server command is executed);
 *  - unknown or malformed items are skipped rather than guessed.
 *
 * Snippet items are marked so Monaco can insert them as snippets; the text itself is
 * passed through unchanged.
 */

export interface LspCompletionItem {
  readonly label: string
  /** LSP CompletionItemKind (1–25); 0 when the server sent none. */
  readonly kind: number
  readonly detail: string | null
  readonly documentation: string | null
  readonly insertText: string
  readonly isSnippet: boolean
  readonly filterText: string | null
  readonly sortText: string | null
}

export interface LspCompletion {
  readonly items: readonly LspCompletionItem[]
  readonly isIncomplete: boolean
}

export const MAX_COMPLETION_ITEMS = 100
const MAX_TEXT = 2_000

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

const stringOf = (value: unknown, max = MAX_TEXT): string | null =>
  typeof value === 'string' && value.length > 0 ? value.slice(0, max) : null

const labelOf = (value: unknown): string | null => {
  if (typeof value === 'string') return stringOf(value, 200)
  if (!isRecord(value)) return null
  return stringOf(value['label'], 200)
}

const documentationOf = (value: unknown): string | null => {
  if (typeof value === 'string') return stringOf(value, 4_000)
  if (isRecord(value)) return stringOf(value['value'], 4_000)
  return null
}

/** `textEdit` may be a TextEdit or an InsertReplaceEdit; only its new text matters here. */
const editTextOf = (value: unknown): string | null => {
  if (!isRecord(value)) return null
  return stringOf(value['newText'])
}

const kindOf = (value: unknown): number => {
  if (typeof value !== 'number' || !Number.isInteger(value)) return 0
  return value >= 1 && value <= 25 ? value : 0
}

const itemOf = (value: unknown): LspCompletionItem | null => {
  if (!isRecord(value)) return null
  const label = labelOf(value['label'])
  if (label === null) return null
  const insertText = editTextOf(value['textEdit']) ?? stringOf(value['insertText']) ?? label
  return {
    label,
    kind: kindOf(value['kind']),
    detail: stringOf(value['detail'], 500),
    documentation: documentationOf(value['documentation']),
    insertText: insertText.slice(0, MAX_TEXT),
    isSnippet: value['insertTextFormat'] === 2,
    filterText: stringOf(value['filterText'], 200),
    sortText: stringOf(value['sortText'], 200)
  }
}

export function normalizeCompletion(raw: unknown): LspCompletion {
  if (raw === null || raw === undefined) return { items: [], isIncomplete: false }
  const list = Array.isArray(raw) ? raw : isRecord(raw) && Array.isArray(raw['items']) ? raw['items'] : null
  if (list === null) return { items: [], isIncomplete: false }
  const isIncomplete = isRecord(raw) && raw['isIncomplete'] === true
  const items: LspCompletionItem[] = []
  const seen = new Set<string>()
  for (const entry of list) {
    if (items.length >= MAX_COMPLETION_ITEMS) break
    const item = itemOf(entry)
    if (item === null) continue
    // The same text offered twice is noise; the label+snippet identity keeps them distinct.
    const key = `${item.label}\u0000${item.insertText}\u0000${item.isSnippet ? 's' : 'n'}`
    if (seen.has(key)) continue
    seen.add(key)
    items.push(item)
  }
  return { items, isIncomplete }
}
