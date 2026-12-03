/**
 * ESLint results for the Problems panel (Session 14, priority 1).
 *
 * One entry per file, sequence-guarded so a superseded run can never overwrite newer
 * results. The store holds only what the real service returned; it never invents a
 * clean state: a failed run stores the error, an ignored file stores `ignored`.
 */

import type { LintDiagnostic } from '@openassist/shared-contracts'
import { create } from 'zustand'

export interface LintEntry {
  readonly status: 'idle' | 'running' | 'ok' | 'ignored' | 'error'
  readonly diagnostics: readonly LintDiagnostic[]
  readonly error: { readonly code: string; readonly message: string } | null
}

interface LintStore {
  readonly byPath: Readonly<Record<string, LintEntry>>
  begin: (path: string) => number
  finish: (path: string, seq: number, entry: LintEntry) => void
  isCurrent: (path: string, seq: number) => boolean
  clear: (path: string) => void
  reset: () => void
}

const IDLE: LintEntry = { status: 'idle', diagnostics: [], error: null }

export const useLintStore = create<LintStore>((set, get) => {
  const sequences = new Map<string, number>()
  let nextSequence = 0
  return {
    byPath: {},

    begin: (path) => {
      const seq = ++nextSequence
      sequences.set(path, seq)
      set((state) => ({ byPath: { ...state.byPath, [path]: { status: 'running', diagnostics: [], error: null } } }))
      return seq
    },

    finish: (path, seq, entry) => {
      if (sequences.get(path) !== seq) return
      set((state) => ({ byPath: { ...state.byPath, [path]: entry } }))
    },

    isCurrent: (path, seq) => sequences.get(path) === seq,

    clear: (path) => {
      sequences.delete(path)
      const next = { ...get().byPath }
      delete next[path]
      set({ byPath: next })
    },

    reset: () => {
      sequences.clear()
      set({ byPath: {} })
    }
  }
})

export const LINT_IDLE = IDLE
