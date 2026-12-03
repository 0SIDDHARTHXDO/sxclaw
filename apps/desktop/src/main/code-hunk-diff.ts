/**
 * Deterministic line hunks for hunk-level AI approval.
 *
 * MAIN is the only authority: it diffs the real before/after, assigns stable hunk
 * ids from the patch/base/ranges, and later applies a decision set to the ORIGINAL
 * source. Renderer ranges are display only and never used for writing.
 */

import { createHash } from 'node:crypto'

export interface ComputedHunk {
  readonly id: string
  readonly oldStart: number
  readonly oldLines: number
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

const diffLines = (oldLines: readonly string[], newLines: readonly string[]): Edit[] => {
  const edits: Edit[] = []
  let prefix = 0
  while (prefix < oldLines.length && prefix < newLines.length && oldLines[prefix] === newLines[prefix]) prefix += 1
  let suffix = 0
  while (
    suffix < oldLines.length - prefix &&
    suffix < newLines.length - prefix &&
    oldLines[oldLines.length - 1 - suffix] === newLines[newLines.length - 1 - suffix]
  ) suffix += 1
  for (let index = 0; index < prefix; index += 1) edits.push({ kind: 'equal', oldIndex: index, newIndex: index })
  const oldMiddle = oldLines.slice(prefix, oldLines.length - suffix)
  const newMiddle = newLines.slice(prefix, newLines.length - suffix)
  if (oldMiddle.length === 0) {
    for (let index = 0; index < newMiddle.length; index += 1) edits.push({ kind: 'insert', oldIndex: prefix, newIndex: prefix + index })
  } else if (newMiddle.length === 0) {
    for (let index = 0; index < oldMiddle.length; index += 1) edits.push({ kind: 'delete', oldIndex: prefix + index, newIndex: prefix })
  } else if (oldMiddle.length * newMiddle.length > MAX_DIFF_CELLS) {
    for (let index = 0; index < oldMiddle.length; index += 1) edits.push({ kind: 'delete', oldIndex: prefix + index, newIndex: prefix })
    for (let index = 0; index < newMiddle.length; index += 1) edits.push({ kind: 'insert', oldIndex: prefix + oldMiddle.length, newIndex: prefix + index })
  } else {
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
    while (i < oldMiddle.length) { edits.push({ kind: 'delete', oldIndex: prefix + i, newIndex: prefix + j }); i += 1 }
    while (j < newMiddle.length) { edits.push({ kind: 'insert', oldIndex: prefix + i, newIndex: prefix + j }); j += 1 }
  }
  for (let index = suffix; index > 0; index -= 1) {
    edits.push({ kind: 'equal', oldIndex: oldLines.length - index, newIndex: newLines.length - index })
  }
  return edits
}

export const computeHunks = (patchId: string, path: string, before: string, after: string): ComputedHunk[] => {
  const oldLines = splitLines(before)
  const newLines = splitLines(after)
  const edits = diffLines(oldLines, newLines)
  const groups: Array<{
    firstOld: number | null
    insertionAnchor: number | null
    firstNew: number | null
    oldLines: number
    newLines: number
  }> = []
  let current: (typeof groups)[number] | null = null
  const finish = (): void => {
    if (current !== null) groups.push(current)
    current = null
  }
  for (const edit of edits) {
    if (edit.kind === 'equal') { finish(); continue }
    current ??= { firstOld: null, insertionAnchor: null, firstNew: null, oldLines: 0, newLines: 0 }
    if (edit.kind === 'delete') {
      current.oldLines += 1
      current.firstOld ??= edit.oldIndex + 1
      current.firstNew ??= edit.newIndex + 1
      continue
    }
    current.newLines += 1
    current.firstNew ??= edit.newIndex + 1
    current.insertionAnchor ??= edit.oldIndex
  }
  finish()
  return groups.map((group) => {
    const oldStart = group.oldLines > 0 ? (group.firstOld ?? 0) : (group.insertionAnchor ?? 0)
    const range = `${oldStart}:${group.oldLines}:${group.firstNew ?? 1}:${group.newLines}`
    const id = createHash('sha256').update(`${patchId}\u0000${path}\u0000${range}`, 'utf8').digest('hex')
    return {
      id,
      oldStart,
      oldLines: group.oldLines,
      newStart: group.firstNew ?? 1,
      newLines: group.newLines
    }
  })
}

/** Apply only accepted hunks to the original before content. Pure, line-based. */
export const applyAcceptedHunks = (
  before: string,
  after: string,
  hunks: readonly ComputedHunk[],
  accepted: ReadonlySet<string>
): string => {
  const beforeLines = splitLines(before)
  const afterLines = splitLines(after)
  const chosen = hunks
    .filter((hunk) => accepted.has(hunk.id))
    .sort((a, b) => (b.oldLines > 0 ? b.oldStart : b.oldStart + 1) - (a.oldLines > 0 ? a.oldStart : a.oldStart + 1))
  for (const hunk of chosen) {
    const replacement = afterLines.slice(hunk.newStart - 1, hunk.newStart - 1 + hunk.newLines)
    if (hunk.oldLines === 0) {
      const at = Math.min(beforeLines.length, Math.max(0, hunk.oldStart))
      beforeLines.splice(at, 0, ...replacement)
      continue
    }
    const start = hunk.oldStart - 1
    if (start < 0 || start + hunk.oldLines > beforeLines.length) {
      throw new Error('A hunk no longer matches the captured source; regenerate the proposal.')
    }
    beforeLines.splice(start, hunk.oldLines, ...replacement)
  }
  return beforeLines.join('\n')
}
