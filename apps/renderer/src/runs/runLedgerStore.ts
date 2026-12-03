import type { PermissionDecision, RunDetail, RunListInput, RunRecord, TaskRecord, RunTasksListInput } from '@openassist/shared-contracts'
import { toSxError } from '@openassist/shared-contracts'
import { create } from 'zustand'
import type { RunLedgerError } from './runsErrorModel'

export type RunLedgerLoadState = 'idle' | 'loading' | 'ready' | 'error'
interface RunLedgerState {
  readonly tasks: readonly TaskRecord[]
  readonly runs: readonly RunRecord[]
  readonly detail: RunDetail | null
  /** The selected run's durable permission-decision trace; [] until a run is read. */
  readonly decisions: readonly PermissionDecision[]
  readonly selectedRunId: string | null
  readonly loadState: RunLedgerLoadState
  readonly error: RunLedgerError | null
  readonly load: (input?: RunListInput) => Promise<void>
  /** Renames a durable task (A16 §16). Returns true when the ledger accepted it. */
  readonly renameTask: (id: string, title: string) => Promise<boolean>
  /** Archives/unarchives a durable task (A16 §16). Never touches runs or files. */
  readonly archiveTask: (id: string, archived: boolean) => Promise<boolean>
  /** Deletes a task + its run history (never workspace files). Requires the typed title. */
  readonly deleteTask: (id: string, expectedTitle: string) => Promise<boolean>
  readonly selectRun: (id: string) => Promise<void>
  readonly clearSelection: () => void
}

export const useRunLedgerStore = create<RunLedgerState>((set, get) => {
  // Separate request generations: refreshing the list must not invalidate a
  // concurrent detail read (or leave that selection permanently loading).
  let listSerial = 0
  let detailSerial = 0
  let listPending = false
  let detailPending = false
  let listError: RunLedgerState['error'] = null
  let detailError: RunLedgerError | null = null
  const settle = (): void => {
    const error = detailError ?? listError
    set({ error, loadState: error !== null ? 'error' : listPending || detailPending ? 'loading' : 'ready' })
  }
  return {
    tasks: [], runs: [], detail: null, decisions: [], selectedRunId: null, loadState: 'idle', error: null,
    load: async (input: RunListInput = {}) => {
      const request = ++listSerial
      listPending = true
      listError = null
      settle()
      // Include archived tasks so a run's task title keeps resolving after its task is archived.
      const taskInput: RunTasksListInput = { includeArchived: true, ...(input.workspaceId === undefined ? {} : { workspaceId: input.workspaceId }) }
      try {
        const [tasks, runs] = await Promise.all([window.desktopApi.runs.listTasks(taskInput), window.desktopApi.runs.list(input)])
        if (request !== listSerial) return
        if (!tasks.ok) listError = { op: 'list', cause: toSxError(tasks.error) }
        else if (!runs.ok) listError = { op: 'list', cause: toSxError(runs.error) }
        else set({ tasks: tasks.data, runs: runs.data })
      } catch {
        // A transport throw may carry a raw secret; keep the cause null so the raw
        // message never reaches the UI (the card supplies a localized, cause-free Why).
        if (request === listSerial) listError = { op: 'list', cause: null }
      } finally {
        if (request === listSerial) { listPending = false; settle() }
      }
    },
    renameTask: async (id: string, title: string) => {
      const result = await window.desktopApi.runs.renameTask({ id, title })
      if (!result.ok) {
        listError = { op: 'list', cause: toSxError(result.error) }
        settle()
        return false
      }
      // Reflect the ledger's accepted title, not the typed one.
      set({ tasks: get().tasks.map((task) => (task.id === id ? result.data : task)) })
      return true
    },
    archiveTask: async (id: string, archived: boolean) => {
      const result = await window.desktopApi.runs.archiveTask({ id, archived })
      if (!result.ok) {
        listError = { op: 'list', cause: toSxError(result.error) }
        settle()
        return false
      }
      set({ tasks: get().tasks.map((task) => (task.id === id ? result.data : task)) })
      return true
    },
    deleteTask: async (id: string, expectedTitle: string) => {
      const result = await window.desktopApi.runs.deleteTask({ id, expectedTitle })
      if (!result.ok) {
        listError = { op: 'list', cause: toSxError(result.error) }
        settle()
        return false
      }
      // The task and its runs are gone. Drop them from the cache and, if the deleted task owned
      // the selected run, clear the selection so the panel does not show a vanished run.
      const selectedTaskId = get().runs.find((run) => run.id === get().selectedRunId)?.taskId ?? null
      set({
        tasks: get().tasks.filter((task) => task.id !== id),
        runs: get().runs.filter((run) => run.taskId !== id),
        ...(selectedTaskId === id ? { detail: null, selectedRunId: null, decisions: [] } : {})
      })
      return true
    },
    selectRun: async (id: string) => {
      const request = ++detailSerial
      detailPending = true
      detailError = null
      set({ selectedRunId: id, ...(get().selectedRunId === id ? {} : { detail: null, decisions: [] }) })
      settle()
      try {
        const result = await window.desktopApi.runs.get({ id })
        if (request !== detailSerial) return
        if (!result.ok) { detailError = { op: 'detail', cause: toSxError(result.error) }; set({ detail: null, decisions: [] }) }
        else if (result.data.run.id !== id) { detailError = { op: 'detail', cause: toSxError({ code: 'E-RUN-MISMATCH', message: 'The ledger returned a different run than requested.' }) }; set({ detail: null, decisions: [] }) }
        else {
          set({ detail: result.data })
          // The permission-decision trace is supplementary audit context: a
          // failure to read it must not blank an already-loaded run, and it is
          // only ever set from an acknowledged result — never fabricated.
          try {
            const decisions = await window.desktopApi.permissions.listDecisions({ runId: id })
            if (request !== detailSerial) return
            set({ decisions: decisions.ok ? decisions.data.decisions : [] })
          } catch {
            if (request === detailSerial) set({ decisions: [] })
          }
        }
      } catch {
        if (request === detailSerial) { detailError = { op: 'detail', cause: null }; set({ detail: null, decisions: [] }) }
      } finally {
        if (request === detailSerial) { detailPending = false; settle() }
      }
    },
    clearSelection: () => {
      detailSerial += 1
      detailPending = false
      detailError = null
      set({ selectedRunId: null, detail: null, decisions: [] })
      settle()
    }
  }
})
