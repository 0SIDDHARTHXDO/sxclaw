/**
 * LSP WorkspaceEdit normalization and application (Master PRD LANG-006) — pure.
 *
 * A rename answer is data, not permission. This module converts it into per-file text
 * edits against workspace-relative paths, rejects anything it does not fully understand
 * (file create/rename/delete operations, out-of-workspace URIs, inverted or overlapping
 * ranges), and applies the edits to a string. The caller is responsible for the base
 * revision check and the write; nothing here touches disk.
 */

import { MAX_IDE_RENAME_FILES as MAX_FILES } from '@openassist/shared-contracts'

export type WorkspaceEditErrorCode = 'unsupported-operation' | 'outside-workspace' | 'invalid-edit'

export class WorkspaceEditError extends Error {
  readonly code: WorkspaceEditErrorCode

  constructor(code: WorkspaceEditErrorCode, message: string) {
    super(message)
    this.name = 'WorkspaceEditError'
    this.code = code
  }
}

export interface NormalizedTextEdit {
  readonly startLine: number
  readonly startCharacter: number
  readonly endLine: number
  readonly endCharacter: number
  readonly newText: string
}

export interface NormalizedFileEdit {
  readonly path: string
  readonly edits: readonly NormalizedTextEdit[]
}


const MAX_EDITS_PER_FILE = 500
const MAX_NEW_TEXT = 10_000

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

const positionOf = (value: unknown): { line: number; character: number } => {
  if (!isRecord(value)) throw new WorkspaceEditError('invalid-edit', 'A rename edit has no position.')
  const line = value['line']
  const character = value['character']
  if (!Number.isInteger(line) || !Number.isInteger(character) || (line as number) < 0 || (character as number) < 0) {
    throw new WorkspaceEditError('invalid-edit', 'A rename edit has an invalid position.')
  }
  return { line: line as number, character: character as number }
}

const editOf = (value: unknown): NormalizedTextEdit => {
  if (!isRecord(value) || !isRecord(value['range'])) {
    throw new WorkspaceEditError('invalid-edit', 'A rename edit has no range.')
  }
  const start = positionOf(value['range']['start'])
  const end = positionOf(value['range']['end'])
  const newText = value['newText']
  if (typeof newText !== 'string' || newText.length > MAX_NEW_TEXT) {
    throw new WorkspaceEditError('invalid-edit', 'A rename edit has invalid replacement text.')
  }
  if (start.line > end.line || (start.line === end.line && start.character > end.character)) {
    throw new WorkspaceEditError('invalid-edit', 'A rename edit has an inverted range.')
  }
  return {
    startLine: start.line,
    startCharacter: start.character,
    endLine: end.line,
    endCharacter: end.character,
    newText
  }
}

const collect = (value: unknown, toWorkspacePath: (uri: string) => string | null, into: Map<string, NormalizedTextEdit[]>): void => {
  // `documentChanges` (versioned) takes precedence when present.
  if (Array.isArray(value)) {
    for (const change of value) {
      if (!isRecord(change)) throw new WorkspaceEditError('invalid-edit', 'A rename change is malformed.')
      if (change['kind'] !== undefined) {
        throw new WorkspaceEditError('unsupported-operation', `This rename needs a file ${String(change['kind'])} operation, which SXCLAW does not apply.`)
      }
      if (!isRecord(change['textDocument']) || typeof change['textDocument']['uri'] !== 'string') {
        throw new WorkspaceEditError('invalid-edit', 'A rename change has no document URI.')
      }
      const path = toWorkspacePath(change['textDocument']['uri'])
      if (path === null) throw new WorkspaceEditError('outside-workspace', 'This rename would modify a file outside the workspace.')
      const edits = change['edits']
      if (!Array.isArray(edits) || edits.length === 0) continue
      const target = into.get(path) ?? []
      for (const raw of edits) target.push(editOf(raw))
      into.set(path, target)
    }
    return
  }
  if (!isRecord(value)) throw new WorkspaceEditError('invalid-edit', 'The rename answer is not a workspace edit.')
  for (const [uri, edits] of Object.entries(value)) {
    const path = toWorkspacePath(uri)
    if (path === null) throw new WorkspaceEditError('outside-workspace', 'This rename would modify a file outside the workspace.')
    if (!Array.isArray(edits) || edits.length === 0) continue
    const target = into.get(path) ?? []
    for (const raw of edits) target.push(editOf(raw))
    into.set(path, target)
  }
}

const overlaps = (left: NormalizedTextEdit, right: NormalizedTextEdit): boolean => {
  const before = (a: NormalizedTextEdit, b: NormalizedTextEdit): boolean =>
    a.endLine < b.startLine || (a.endLine === b.startLine && a.endCharacter <= b.startCharacter)
  return !before(left, right) && !before(right, left)
}

/**
 * Turn an LSP WorkspaceEdit into at most 50 files of validated edits, sorted for
 * application (descending, so earlier offsets stay valid). `documentChanges` may be an
 * array; `changes` may be a `{uri: TextEdit[]}` record.
 */
export function normalizeWorkspaceEdit(
  raw: unknown,
  toWorkspacePath: (uri: string) => string | null
): NormalizedFileEdit[] {
  if (!isRecord(raw)) throw new WorkspaceEditError('invalid-edit', 'The rename answer is not a workspace edit.')
  const byPath = new Map<string, NormalizedTextEdit[]>()
  const documentChanges = raw['documentChanges']
  if (documentChanges !== undefined) collect(documentChanges, toWorkspacePath, byPath)
  else collect(raw['changes'], toWorkspacePath, byPath)
  if (byPath.size === 0) throw new WorkspaceEditError('invalid-edit', 'The server returned no edits for this rename.')
  if (byPath.size > MAX_FILES) throw new WorkspaceEditError('invalid-edit', `This rename touches ${String(byPath.size)} files; the limit is ${String(MAX_FILES)}.`)

  const files: NormalizedFileEdit[] = []
  for (const [path, edits] of byPath) {
    if (edits.length > MAX_EDITS_PER_FILE) {
      throw new WorkspaceEditError('invalid-edit', `${path} would receive ${String(edits.length)} edits; the limit is ${String(MAX_EDITS_PER_FILE)}.`)
    }
    const sorted = [...edits].sort((left, right) =>
      right.startLine - left.startLine || right.startCharacter - left.startCharacter)
    for (let index = 1; index < sorted.length; index += 1) {
      // Descending order: the previous item is LATER in the file, so it must not overlap
      // this one. Equal ranges are duplicates from the server and are also refused.
      if (overlaps(sorted[index - 1]!, sorted[index]!)) {
        throw new WorkspaceEditError('invalid-edit', `${path} contains overlapping rename edits.`)
      }
    }
    files.push({ path, edits: sorted })
  }
  return files.sort((left, right) => left.path.localeCompare(right.path))
}

/** Offsets of each line's first character; a CRLF line's text excludes its `\r`. */
const lineStarts = (content: string): number[] => {
  const starts = [0]
  for (let index = 0; index < content.length; index += 1) {
    if (content[index] === '\n') starts.push(index + 1)
  }
  return starts
}

const offsetOf = (starts: readonly number[], content: string, line: number, character: number): number => {
  if (line >= starts.length) throw new WorkspaceEditError('invalid-edit', 'A rename edit points past the end of the file.')
  const start = starts[line]!
  const nextStart = line + 1 < starts.length ? starts[line + 1]! : content.length
  let lineEnd = nextStart
  if (lineEnd > start && content[lineEnd - 1] === '\n') lineEnd -= 1
  if (lineEnd > start && content[lineEnd - 1] === '\r') lineEnd -= 1
  const offset = start + character
  if (offset > lineEnd) throw new WorkspaceEditError('invalid-edit', 'A rename edit points past the end of a line.')
  return offset
}

/**
 * Apply normalized edits to one file's CURRENT content. Throws (and returns nothing) if
 * any range no longer exists — the caller therefore never writes a partially edited file.
 */
export function applyTextEdits(content: string, edits: readonly NormalizedTextEdit[]): string {
  const starts = lineStarts(content)
  // LSP ranges always refer to the original UTF-16 source. Collect slices from
  // right to left so a large rename copies the file only once, at the final join.
  let cursor = content.length
  const parts: string[] = []
  for (const edit of edits) {
    const start = offsetOf(starts, content, edit.startLine, edit.startCharacter)
    const end = offsetOf(starts, content, edit.endLine, edit.endCharacter)
    if (end < start || end > cursor) {
      throw new WorkspaceEditError('invalid-edit', 'Rename ranges overlap or are out of order.')
    }
    parts.push(content.slice(end, cursor), edit.newText)
    cursor = start
  }
  parts.push(content.slice(0, cursor))
  return parts.reverse().join('')
}

/** The first changed line after applying, trimmed for the preview list. */
export function firstChangedLinePreview(before: string, after: string): string {
  const beforeLines = before.split('\n')
  const afterLines = after.split('\n')
  const limit = Math.max(beforeLines.length, afterLines.length)
  for (let index = 0; index < limit; index += 1) {
    if (beforeLines[index] !== afterLines[index]) {
      return (afterLines[index] ?? '').trim().replace(/\r$/u, '').slice(0, 300)
    }
  }
  return ''
}
