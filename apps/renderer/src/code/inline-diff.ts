/**
 * Presentation-only line map for the inline AI preview.
 *
 * The authoritative before/after content comes from MAIN (codepatch.review).
 * This module never applies or persists anything: it only groups the changed
 * lines into hunks so the editor can draw red/green decorations and place the
 * proposed lines as view zones. A bounded LCS keeps a huge file from stalling
 * the renderer; when the changed middle is too large we emit one honest hunk
 * rather than pretending to know a finer line mapping.
 */

export interface InlineHunk {
  /**
   * 1-based first old line. For a pure insertion (`oldLines === 0`) this is
   * the line AFTER which the proposed lines appear; 0 means above line 1.
   */
  readonly oldStart: number
  readonly oldLines: number
  /** 1-based first new line. */
  readonly newStart: number
  readonly newLines: number
}

const MAX_DIFF_CELLS = 4_000_000

const splitLines = (value: string): string[] => value.split('\n')

interface Edit {
  readonly kind: 'equal' | 'delete' | 'insert'
  readonly oldIndex: number
  readonly newIndex: number
}

/**
 * Diff two line arrays after trimming the common prefix/suffix. The LCS table
 * is capped; beyond the cap the whole changed middle becomes one delete+insert
 * hunk, which is still an accurate (if coarse) representation of the edit.
 */
const diffMiddle = (oldLines: readonly string[], newLines: readonly string[]): Edit[] => {
  const edits: Edit[] = []
  let prefix = 0
  while (prefix < oldLines.length && prefix < newLines.length && oldLines[prefix] === newLines[prefix]) prefix += 1
  let suffix = 0
  while (
    suffix < oldLines.length - prefix &&
    suffix < newLines.length - prefix &&
    oldLines[oldLines.length - 1 - suffix] === newLines[newLines.length - 1 - suffix]
  ) suffix += 1

  for (let index = 0; index < prefix; index += 1) {
    edits.push({ kind: 'equal', oldIndex: index, newIndex: index })
  }

  const oldMiddle = oldLines.slice(prefix, oldLines.length - suffix)
  const newMiddle = newLines.slice(prefix, newLines.length - suffix)
  if (oldMiddle.length > 0 || newMiddle.length > 0) {
    if (oldMiddle.length === 0) {
      for (let index = 0; index < newMiddle.length; index += 1) {
        edits.push({ kind: 'insert', oldIndex: prefix, newIndex: prefix + index })
      }
    } else if (newMiddle.length === 0) {
      for (let index = 0; index < oldMiddle.length; index += 1) {
        edits.push({ kind: 'delete', oldIndex: prefix + index, newIndex: prefix })
      }
    } else if (oldMiddle.length * newMiddle.length > MAX_DIFF_CELLS) {
      for (let index = 0; index < oldMiddle.length; index += 1) {
        edits.push({ kind: 'delete', oldIndex: prefix + index, newIndex: prefix })
      }
      for (let index = 0; index < newMiddle.length; index += 1) {
        edits.push({ kind: 'insert', oldIndex: prefix + oldMiddle.length, newIndex: prefix + index })
      }
    } else {
      // Classic LCS table, then walk it forwards. Bounded above at 4M cells.
      const rows = oldMiddle.length + 1
      const cols = newMiddle.length + 1
      const table = new Uint32Array(rows * cols)
      for (let i = oldMiddle.length - 1; i >= 0; i -= 1) {
        for (let j = newMiddle.length - 1; j >= 0; j -= 1) {
          table[i * cols + j] = oldMiddle[i] === newMiddle[j]
            ? (table[(i + 1) * cols + j + 1] ?? 0) + 1
            : Math.max(table[(i + 1) * cols + j] ?? 0, table[i * cols + j + 1] ?? 0)
        }
      }
      let i = 0
      let j = 0
      while (i < oldMiddle.length && j < newMiddle.length) {
        if (oldMiddle[i] === newMiddle[j]) {
          edits.push({ kind: 'equal', oldIndex: prefix + i, newIndex: prefix + j })
          i += 1
          j += 1
        } else if ((table[(i + 1) * cols + j] ?? 0) >= (table[i * cols + j + 1] ?? 0)) {
          edits.push({ kind: 'delete', oldIndex: prefix + i, newIndex: prefix + j })
          i += 1
        } else {
          edits.push({ kind: 'insert', oldIndex: prefix + i, newIndex: prefix + j })
          j += 1
        }
      }
      while (i < oldMiddle.length) {
        edits.push({ kind: 'delete', oldIndex: prefix + i, newIndex: prefix + j })
        i += 1
      }
      while (j < newMiddle.length) {
        edits.push({ kind: 'insert', oldIndex: prefix + i, newIndex: prefix + j })
        j += 1
      }
    }
  }

  for (let index = suffix; index > 0; index -= 1) {
    edits.push({
      kind: 'equal',
      oldIndex: oldLines.length - index,
      newIndex: newLines.length - index
    })
  }
  return edits
}

/** Group changed runs into hunks expressed in 1-based Monaco line numbers. */
export const computeInlineHunks = (before: string, after: string): InlineHunk[] => {
  if (before === after) return []
  const oldLines = splitLines(before)
  const newLines = splitLines(after)
  const edits = diffMiddle(oldLines, newLines)
  const hunks: InlineHunk[] = []
  let current: {
    firstOld: number | null
    insertionAnchor: number | null
    firstNew: number | null
    oldLines: number
    newLines: number
  } | null = null

  const finish = (): void => {
    if (current === null) return
    const oldLinesInHunk = current.oldLines
    const oldStart = oldLinesInHunk > 0
      ? (current.firstOld ?? 0)
      : (current.insertionAnchor ?? 0)
    hunks.push({
      oldStart,
      oldLines: oldLinesInHunk,
      newStart: current.firstNew ?? 1,
      newLines: current.newLines
    })
    current = null
  }

  for (const edit of edits) {
    if (edit.kind === 'equal') {
      finish()
      continue
    }
    current ??= { firstOld: null, insertionAnchor: null, firstNew: null, oldLines: 0, newLines: 0 }
    if (edit.kind === 'delete') {
      current.oldLines += 1
      current.firstOld ??= edit.oldIndex + 1
      // For a pure deletion newLines stays 0; this position is still useful to
      // keep the hunk's new-side coordinates deterministic.
      current.firstNew ??= edit.newIndex + 1
      continue
    }
    current.newLines += 1
    current.firstNew ??= edit.newIndex + 1
    // Insertions attach after the preceding old line; 0 means above line 1.
    current.insertionAnchor ??= edit.oldIndex
  }
  finish()
  return hunks
}

/** The exact proposed lines for one hunk (0-based slice of the after content). */
export const hunkNewLines = (after: string, hunk: InlineHunk): string[] =>
  splitLines(after).slice(Math.max(0, hunk.newStart - 1), Math.max(0, hunk.newStart - 1) + hunk.newLines)
