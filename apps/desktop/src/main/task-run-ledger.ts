import type { OpenAssistDatabase } from '@openassist/database'
import type { CodeTaskEvent } from '@openassist/shared-contracts'
import { appendLedgerEvent, beginLedgerRun, ledgerWorkspaceId } from './run-ledger'

/** Projects actual CODE task runner events into the existing ledger. Commands,
 * task labels and stdout/stderr may contain secrets: only counts/outcomes cross
 * this boundary. The existing Tasks console still owns its real output stream. */
export class TaskRunLedger {
  readonly #active = new Map<string, { stdoutBytes: number; stderrBytes: number }>()
  constructor(private readonly database: OpenAssistDatabase, private readonly workspace: () => string | null) {}

  observe(event: CodeTaskEvent): void {
    if (event.type === 'output') {
      const state = this.#active.get(event.runId)
      if (state !== undefined) {
        const bytes = Buffer.byteLength(event.chunk, 'utf8')
        if (event.stream === 'stdout') state.stdoutBytes += bytes
        else state.stderrBytes += bytes
      }
      return
    }
    if (event.type === 'diagnostics') return
    const run = event.run
    if (run.state === 'running') {
      if (this.#active.has(run.id) || this.database.runs.getRun(run.id) !== undefined) return
      const created = beginLedgerRun(this.database, {
        runId: run.id, workspaceId: ledgerWorkspaceId(this.workspace()), taskTitle: 'CODE task execution',
        mode: 'act', modelId: '', profileId: 'code-task', origin: 'code', startedAt: run.startedAt
      })
      if (!created) return
      this.#active.set(run.id, { stdoutBytes: 0, stderrBytes: 0 })
      appendLedgerEvent(this.database, run.id, 'action.started', { executor: 'code-task' }, run.startedAt)
      return
    }
    const state = this.#active.get(run.id)
    if (state === undefined) return
    this.#active.delete(run.id)
    appendLedgerEvent(this.database, run.id, 'command.completed', {
      exitCode: run.exitCode, durationMs: run.durationMs, outcome: run.state,
      ...(run.reason === undefined ? {} : { reason: run.reason }), ...state
    })
    appendLedgerEvent(this.database, run.id, run.state === 'passed' ? 'run.completed' : run.state === 'stopped' ? 'run.stopped' : 'run.failed')
  }
}
