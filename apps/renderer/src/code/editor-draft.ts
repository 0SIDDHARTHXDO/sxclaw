import { create } from 'zustand'
import type { CodeEvent } from '@openassist/shared-contracts'

type DraftEvent = Extract<CodeEvent, { type: 'ai-draft' }>
export type FileDraft = NonNullable<DraftEvent['file']>
export const useEditorDraft = create<{ current: DraftEvent | null; newPath: string | null }>(() => ({ current: null, newPath: null }))

/** The unrevealed suffix of a full-file response is still the user's original code. */
export function draftLines(file: FileDraft, original: string[]): { line: number; removed: number; lines: string[] } {
  const incoming = file.text.split(/\r?\n/)
  if (file.kind === 'replace') {
    let equal = 0
    while (equal < incoming.length && original[equal] === incoming[equal]) equal++
    const lines = incoming.slice(equal)
    return { line: equal + 1, removed: Math.min(lines.length, original.length - equal), lines }
  }
  if (file.kind === 'diff') {
    let line = 1, removed = 0
    let lines: string[] = []
    for (const item of incoming) {
      const header = /^@@ -(\d+)/.exec(item)
      if (header) { line = Number(header[1]); removed = 0; lines = [] }
      else if (item.startsWith('+') && !item.startsWith('+++')) lines.push(item.slice(1))
      else if (item.startsWith('-') && !item.startsWith('---')) removed++
      else if (item.startsWith(' ') && !removed && !lines.length) line++
    }
    return { line: Math.max(1,line), removed, lines }
  }
  return { line: file.line, removed: file.kind === 'range' ? file.endLine - file.line + 1 : 0, lines: incoming }
}
