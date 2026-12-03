/**
 * Patch engine — pure content transforms (PRDIDE §7.3, PHASE 10).
 *
 * This module applies a single content-level patch operation to an in-memory
 * string and returns the new string, OR a typed failure reason. It touches NO
 * filesystem: the main service (`code-patch-service.ts`) reads/writes files,
 * confines paths, and checks base hashes, then calls these functions to
 * compute the resulting content. Keeping the transforms pure means the
 * mutation matrix (§13: clean apply, missing anchor, stale context, ambiguous
 * symbol, malformed diff) is unit-tested against fixtures with no disk.
 *
 * Newlines: the engine preserves the file's existing line terminator. It
 * detects CRLF vs LF from the source and re-emits the same style so a patch
 * never silently rewrites every line ending.
 */

export type ContentOpFailureCode =
  | 'anchor-not-found' | 'ambiguous-symbol' | 'diff-parse' | 'diff-context' | 'range'

export interface ContentOpFailure {
  readonly ok: false
  readonly code: ContentOpFailureCode
  readonly message: string
}

export interface ContentOpSuccess {
  readonly ok: true
  readonly content: string
}

export type ContentOpResult = ContentOpSuccess | ContentOpFailure

interface Position {
  readonly line: number
  readonly column: number
}

const fail = (code: ContentOpFailureCode, message: string): ContentOpFailure => ({ ok: false, code, message })

/** Detects the dominant line terminator so edits keep the file's own style. */
function detectEol(text: string): '\r\n' | '\n' {
  const crlf = (text.match(/\r\n/g) ?? []).length
  const lf = (text.match(/\n/g) ?? []).length - crlf
  return crlf > lf ? '\r\n' : '\n'
}

/** Splits into lines WITHOUT the terminator, remembering whether a trailing newline existed. */
function splitLines(text: string): { lines: string[]; trailingNewline: boolean } {
  const normalized = text.replace(/\r\n/g, '\n')
  const trailingNewline = normalized.endsWith('\n')
  const body = trailingNewline ? normalized.slice(0, -1) : normalized
  return { lines: body.length === 0 && !trailingNewline ? [] : body.split('\n'), trailingNewline }
}

/** Converts a 1-based line/column to a string offset, clamping into range. */
function offsetOf(text: string, position: Position): number | null {
  const lines = text.replace(/\r\n/g, '\n').split('\n')
  if (position.line < 1 || position.line > lines.length + 1) return null
  let offset = 0
  for (let index = 0; index < position.line - 1; index += 1) {
    offset += (lines[index]?.length ?? 0) + 1
  }
  const lineText = lines[position.line - 1] ?? ''
  const column = Math.min(position.column, lineText.length + 1)
  if (column < 1) return null
  return offset + (column - 1)
}

/**
 * Replace an inclusive-start/exclusive-end 1-based range with `text`.
 * Offsets are computed against the LF-normalized form, then the result is
 * re-emitted in the file's own EOL style.
 */
export function applyReplaceRange(
  content: string,
  start: Position,
  end: Position,
  text: string
): ContentOpResult {
  const eol = detectEol(content)
  const normalized = content.replace(/\r\n/g, '\n')
  const startOffset = offsetOf(normalized, start)
  const endOffset = offsetOf(normalized, end)
  if (startOffset === null || endOffset === null) {
    return fail('range', 'The range is outside the file.')
  }
  if (endOffset < startOffset) {
    return fail('range', 'The range end is before its start.')
  }
  const next = normalized.slice(0, startOffset) + text.replace(/\r\n/g, '\n') + normalized.slice(endOffset)
  return { ok: true, content: eol === '\r\n' ? next.replace(/\n/g, '\r\n') : next }
}

/** Insert `text` at a 1-based position. */
export function applyInsertText(content: string, at: Position, text: string): ContentOpResult {
  return applyReplaceRange(content, at, at, text)
}

/**
 * Replace the declaration block of a named symbol.
 *
 * The engine finds the FIRST line whose declaration introduces `symbol` (class/
 * interface/type/enum/function/const-arrow/def/func/fn — the §5.4 set), then
 * extends the block to the end of its brace/indent scope. A second declaration
 * of the same name is refused as ambiguous rather than guessed at.
 */
export function applyReplaceSymbol(content: string, symbol: string, newText: string): ContentOpResult {
  const eol = detectEol(content)
  const { lines, trailingNewline } = splitLines(content)
  const escaped = symbol.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const declPattern = new RegExp(
    `^(\\s*)(?:export\\s+)?(?:default\\s+)?(?:public\\s+|private\\s+|protected\\s+)?(?:abstract\\s+)?(?:async\\s+)?(?:pub\\s+)?` +
    `(?:class|interface|type|enum|function|const|let|var|def|func|fn)\\s+${escaped}\\b`
  )
  const matches: number[] = []
  for (let index = 0; index < lines.length; index += 1) {
    if (declPattern.test(lines[index] ?? '')) matches.push(index)
  }
  if (matches.length === 0) return fail('anchor-not-found', `No declaration of "${symbol}" was found.`)
  if (matches.length > 1) {
    return fail('ambiguous-symbol', `"${symbol}" is declared ${matches.length} times; replace it by range instead.`)
  }
  const startLine = matches[0] ?? 0
  const endLine = symbolBlockEnd(lines, startLine)
  const replacementLines = newText.replace(/\r\n/g, '\n').split('\n')
  const nextLines = [...lines.slice(0, startLine), ...replacementLines, ...lines.slice(endLine + 1)]
  const joined = nextLines.join('\n') + (trailingNewline ? '\n' : '')
  return { ok: true, content: eol === '\r\n' ? joined.replace(/\n/g, '\r\n') : joined }
}

/**
 * Find the last line of a declaration block starting at `startLine`.
 *
 * Brace-balanced languages: track `{`/`}` (ignoring braces in strings/line
 * comments) from the first line that opens one and end where depth returns to
 * zero. Indentation languages (no brace on the declaration's own lines): end
 * at the last line more-indented than the declaration, or a one-liner.
 */
function symbolBlockEnd(lines: readonly string[], startLine: number): number {
  const declIndent = (lines[startLine] ?? '').match(/^\s*/)?.[0].length ?? 0
  let sawBrace = false
  let depth = 0
  for (let index = startLine; index < lines.length; index += 1) {
    const line = lines[index] ?? ''
    for (const char of stripStringsAndComments(line)) {
      if (char === '{') { depth += 1; sawBrace = true }
      else if (char === '}') depth -= 1
    }
    if (sawBrace && depth <= 0) return index
    // A brace-free one-liner (e.g. `type X = A | B`, `const f = () => x`) ends
    // as soon as the statement clearly terminates and no block opened.
    if (!sawBrace && index > startLine) {
      const indent = line.match(/^\s*/)?.[0].length ?? 0
      if (line.trim().length > 0 && indent <= declIndent) return index - 1
    }
  }
  // If no block ever opened, the declaration is the single starting line.
  return sawBrace ? lines.length - 1 : startLine
}

/** Crude string/line-comment stripper so braces inside them don't skew depth. */
function stripStringsAndComments(line: string): string {
  let out = ''
  let quote: string | null = null
  for (let index = 0; index < line.length; index += 1) {
    const char = line[index] ?? ''
    if (quote !== null) {
      if (char === '\\') { index += 1; continue }
      if (char === quote) quote = null
      continue
    }
    if (char === '"' || char === "'" || char === '`') { quote = char; continue }
    if (char === '/' && line[index + 1] === '/') break
    if (char === '#') break
    out += char
  }
  return out
}

// ── Unified-diff parsing and application ─────────────────────────────────────

interface DiffHunk {
  readonly oldStart: number
  readonly oldLines: number
  readonly lines: readonly string[]
}

/**
 * Parse a unified diff into hunks. Tolerates (and ignores) `---`/`+++` file
 * headers and `\ No newline at end of file` markers. Returns null on a
 * structurally invalid diff so the caller can report 'diff-parse' rather than
 * applying half of it.
 */
export function parseUnifiedDiff(diff: string): DiffHunk[] | null {
  const normalized = diff.replace(/\r\n/g, '\n')
  const rawLines = normalized.split('\n')
  // A diff that ends with a newline leaves one trailing '' from the split; it
  // is an artifact of the terminator, not a blank context line, so drop it.
  // (Real blank context lines appear as ' ', a space followed by nothing.)
  if (normalized.endsWith('\n')) rawLines.pop()
  const hunks: DiffHunk[] = []
  let current: { oldStart: number; oldLines: number; lines: string[] } | null = null
  for (const line of rawLines) {
    if (line.startsWith('--- ') || line.startsWith('+++ ')) continue
    const header = /^@@ -(\d+)(?:,(\d+))? \+\d+(?:,\d+)? @@/.exec(line)
    if (header !== null) {
      if (current !== null) hunks.push(current)
      current = {
        oldStart: Number(header[1]),
        oldLines: header[2] === undefined ? 1 : Number(header[2]),
        lines: []
      }
      continue
    }
    if (current === null) {
      // Content before the first @@ that isn't a header is malformed.
      if (line.trim().length === 0) continue
      return null
    }
    if (line.startsWith('\\')) continue // "\ No newline at end of file"
    if (line === '' || line.startsWith(' ') || line.startsWith('+') || line.startsWith('-')) {
      current.lines.push(line)
    } else {
      return null
    }
  }
  if (current !== null) hunks.push(current)
  return hunks.length === 0 ? null : hunks
}

/**
 * Apply a unified diff to file content. Context and removed lines must match
 * the current file at the hunk's location (a small ±offset search absorbs
 * benign line drift); a mismatch is reported as 'diff-context' rather than
 * forced. Preserves the file's EOL style.
 */
export function applyUnifiedDiff(content: string, diff: string): ContentOpResult {
  const hunks = parseUnifiedDiff(diff)
  if (hunks === null) return fail('diff-parse', 'The unified diff could not be parsed.')
  const eol = detectEol(content)
  const { lines, trailingNewline } = splitLines(content)
  let result = [...lines]
  // Cumulative shift as earlier hunks add/remove lines.
  let shift = 0
  for (const hunk of hunks) {
    const oldBlock: string[] = []
    const newBlock: string[] = []
    for (const raw of hunk.lines) {
      const tag = raw[0] ?? ' '
      const text = raw.slice(1)
      if (tag === ' ') { oldBlock.push(text); newBlock.push(text) }
      else if (tag === '-') oldBlock.push(text)
      else if (tag === '+') newBlock.push(text)
    }
    const located = locateHunk(result, oldBlock, hunk.oldStart - 1 + shift)
    if (located === null) {
      return fail('diff-context', `A hunk near line ${hunk.oldStart} did not match the current file.`)
    }
    result = [...result.slice(0, located), ...newBlock, ...result.slice(located + oldBlock.length)]
    shift += newBlock.length - oldBlock.length
  }
  const joined = result.join('\n') + (trailingNewline ? '\n' : '')
  return { ok: true, content: eol === '\r\n' ? joined.replace(/\n/g, '\r\n') : joined }
}

/**
 * Find where `oldBlock` sits in `lines`, preferring `hint` and searching a
 * bounded window around it. Returns the 0-based index, or null if no exact
 * block match exists within the window.
 */
function locateHunk(lines: readonly string[], oldBlock: readonly string[], hint: number): number | null {
  if (oldBlock.length === 0) return Math.max(0, Math.min(hint, lines.length))
  const matchesAt = (start: number): boolean => {
    if (start < 0 || start + oldBlock.length > lines.length) return false
    for (let index = 0; index < oldBlock.length; index += 1) {
      if (lines[start + index] !== oldBlock[index]) return false
    }
    return true
  }
  if (matchesAt(hint)) return hint
  const WINDOW = 200
  for (let delta = 1; delta <= WINDOW; delta += 1) {
    if (matchesAt(hint - delta)) return hint - delta
    if (matchesAt(hint + delta)) return hint + delta
  }
  return null
}

/** Count added/removed lines between two texts, for the change summary. */
export function countLineDelta(before: string, after: string): { added: number; removed: number } {
  const beforeLines = before.length === 0 ? [] : before.replace(/\r\n/g, '\n').split('\n')
  const afterLines = after.length === 0 ? [] : after.replace(/\r\n/g, '\n').split('\n')
  const beforeCounts = new Map<string, number>()
  for (const line of beforeLines) beforeCounts.set(line, (beforeCounts.get(line) ?? 0) + 1)
  const afterCounts = new Map<string, number>()
  for (const line of afterLines) afterCounts.set(line, (afterCounts.get(line) ?? 0) + 1)
  let added = 0
  let removed = 0
  const keys = new Set([...beforeCounts.keys(), ...afterCounts.keys()])
  for (const key of keys) {
    const delta = (afterCounts.get(key) ?? 0) - (beforeCounts.get(key) ?? 0)
    if (delta > 0) added += delta
    else if (delta < 0) removed += -delta
  }
  return { added, removed }
}
