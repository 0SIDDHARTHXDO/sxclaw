import { NativeSelect } from "../primitives/Select"
import type { CheckpointRecord, ModePermissionCeiling, PermissionDecision, PermissionDecisionOutcome, PermissionGrantScope, PermissionMode, RunActionInput, RunRecord } from '@openassist/shared-contracts'
import { Archive, ArchiveRestore, Download, Pencil, RefreshCw, Search, ShieldCheck, Trash2, Undo2, X } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { CheckpointReviewDialog } from './CheckpointReviewDialog'
import type { en } from '../locales/en'
import { fill } from '../fill-template'
import { createAnnouncementThrottle, createCoalescer, nextRunId, eventLabel, eventMatches, formatRunTimestamp, indexDecisions, permissionOutcomeTone, runModeCapability, runStatusTone, taskTitle, type RunEventFilter } from './runLedgerModel'
import { ErrorAnatomy } from '../errors/ErrorAnatomy'
import { useDialogFocus } from '../useDialogFocus'
import { useShellStore } from '../store'
import { buildErrorChrome } from '../errors/errorStrings'
import { opError, type OpError } from '../errors/opError'
import { runActionErrorToSx, runLedgerErrorToSx, type RunActionOp } from './runsErrorModel'
import { useRunLedgerStore } from './runLedgerStore'

type LocalizedText = Record<keyof typeof en, string>
type Status = RunRecord['status']
const STATUS_ORDER: readonly Status[] = ['starting', 'planning', 'running', 'paused', 'waiting', 'completed', 'failed', 'stopped', 'interrupted']
const statusLabel = (status: Status, text: LocalizedText): string => ({
  starting: text.runsStatusStarting,
  planning: text.runsStatusPlanning,
  running: text.runsStatusRunning,
  paused: text.runsStatusPaused,
  waiting: text.runsStatusWaiting,
  completed: text.runsStatusCompleted,
  failed: text.runsStatusFailed,
  stopped: text.runsStatusStopped,
  interrupted: text.runsStatusInterrupted
})[status]

// Human-readable face of a persisted authorization outcome. Every arm is driven
// by the durable decision record — the label and tone are a projection of what
// the gateway actually did, never an optimistic guess (a missing decision simply
// renders nothing). Scope word is localized (human classification); the tool key
// and category·tier stay machine-truth <code>, matching the approval card.
const outcomeLabel = (outcome: PermissionDecisionOutcome, text: LocalizedText): string => ({
  allowed: text.runsPermissionAllowed,
  granted: text.runsPermissionGranted,
  confirmed: text.runsPermissionApproved,
  denied: text.runsPermissionDenied,
  blocked: text.runsPermissionBlocked,
  timeout: text.runsPermissionTimedOut
})[outcome]
const decidedByLabel = (decidedBy: PermissionDecision['decidedBy'], text: LocalizedText): string => ({
  policy: text.runsPermissionByPolicy,
  grant: text.runsPermissionByGrant,
  user: text.runsPermissionByYou,
  system: text.runsPermissionBySystem
})[decidedBy]
const grantScopeWord = (scope: PermissionGrantScope, text: LocalizedText): string =>
  scope === 'global' ? text.permissionsScopeGlobal : scope === 'workspace' ? text.permissionsScopeWorkspace : text.permissionsScopeTask
// The run's §30.1 permission mode, localized (arreui §1180 persists it per run). A row written
// before the additive column reads back as Ask, the historical default.
const permissionModeWord = (mode: PermissionMode, text: LocalizedText): string => ({
  'read-only': text.runsPermissionReadOnly,
  ask: text.runsPermissionAsk,
  'trust-task': text.runsPermissionTrustTask,
  'trust-workspace': text.runsPermissionTrustWorkspace,
  full: text.runsPermissionFull
})[mode]
// The mode's permission ceiling, localized. Read-only is the hard cap no grant can escalate
// (arreui §17.1); user-selected defers to the permission engine; recipe is manifest-bounded.
const ceilingLabel = (ceiling: ModePermissionCeiling, text: LocalizedText): string => ({
  'read-only': text.runsModeCeilingReadOnly,
  'user-selected': text.runsModeCeilingUserSelected,
  recipe: text.runsModeCeilingRecipe
})[ceiling]

export function RunLedgerPanel({ text }: { text: LocalizedText }): React.JSX.Element {
  const tasks = useRunLedgerStore((state) => state.tasks)
  const runs = useRunLedgerStore((state) => state.runs)
  const detail = useRunLedgerStore((state) => state.detail)
  const selectedRunId = useRunLedgerStore((state) => state.selectedRunId)
  const loadState = useRunLedgerStore((state) => state.loadState)
  const error = useRunLedgerStore((state) => state.error)
  const load = useRunLedgerStore((state) => state.load)
  const renameTask = useRunLedgerStore((state) => state.renameTask)
  const archiveTask = useRunLedgerStore((state) => state.archiveTask)
  const deleteTask = useRunLedgerStore((state) => state.deleteTask)
  const selectRun = useRunLedgerStore((state) => state.selectRun)
  const decisions = useRunLedgerStore((state) => state.decisions)
  // The status filter is a SHELL PREFERENCE, so reopening the tab restores the same view.
  const status = useShellStore((state) => state.runsStatusFilter)
  const setRunsStatusFilter = useShellStore((state) => state.setRunsStatusFilter)
  // The event-category filter is a shell preference too (it persists with the status filter).
  const eventFilter = useShellStore((state) => state.runsEventFilter)
  const setEventFilter = useShellStore((state) => state.setRunsEventFilter)
  const [reviewCheckpoint, setReviewCheckpoint] = useState<CheckpointRecord | null>(null)
  const [actionMessage, setActionMessage] = useState<string | null>(null)
  const [actionError, setActionError] = useState<OpError<RunActionOp> | null>(null)
  const [pendingAction, setPendingAction] = useState<RunActionInput['action'] | null>(null)
  const [continueMessage, setContinueMessage] = useState('')
  const [actionBusy, setActionBusy] = useState(false)
  const [renamingTask, setRenamingTask] = useState(false)
  const [taskDraft, setTaskDraft] = useState('')
  // Deleting a task wipes its run history, so it needs a TYPED confirmation (type the title).
  const [deleteTarget, setDeleteTarget] = useState<{ id: string; title: string } | null>(null)
  const [deleteTaskInput, setDeleteTaskInput] = useState('')
  const deleteTaskDialogRef = useRef<HTMLDivElement>(null)
  useDialogFocus(deleteTarget !== null, () => { setDeleteTarget(null); setDeleteTaskInput('') }, deleteTaskDialogRef)
  // The task list drives the same inline-rename affordance as the detail header.
  const [listRenameId, setListRenameId] = useState<string | null>(null)
  const [listRenameValue, setListRenameValue] = useState('')
  // Clicking a task in the list filters the runs to it (click again to clear). Persisted as a
  // shell preference, and dropped below if the task it names no longer exists.
  const taskFilter = useShellStore((state) => state.runsTaskFilter)
  const setTaskFilter = useShellStore((state) => state.setRunsTaskFilter)
  const actionLock = useRef(false)
  const errorChrome = buildErrorChrome(text)
  const actionErrorRecord = useMemo(
    () => (actionError === null ? null : runActionErrorToSx(actionError, text)),
    [actionError, text]
  )
  const ledgerErrorRecord = useMemo(
    () => (error === null ? null : runLedgerErrorToSx(error, text)),
    [error, text]
  )

  useEffect(() => { void load() }, [load])
  // §33: a burst of ledger events must not reload the list once per event. The list refresh is
  // coalesced into one run per 50 ms window; the OPEN run's detail still updates immediately.
  const refreshList = useMemo(
    () => createCoalescer(() => { void load(status === 'all' ? {} : { statuses: [status] }) }, 50),
    [load, status]
  )
  useEffect(() => {
    const off = window.desktopApi.runs.onEvent((event) => {
      refreshList.schedule()
      if (event.runId === selectedRunId) void selectRun(event.runId)
    })
    return () => { off(); refreshList.dispose() }
  }, [refreshList, selectRun, selectedRunId])

  const selected = detail?.run ?? runs.find((run) => run.id === selectedRunId) ?? null
  const selectedTask = selected === null ? null : tasks.find((task) => task.id === selected.taskId) ?? null
  // Closing the rename editor when the selection changes keeps a half-typed title from
  // being applied to a different task.
  useEffect(() => { setRenamingTask(false) }, [selected?.taskId])
  const submitRename = async (): Promise<void> => {
    if (selected === null) return
    const title = taskDraft.trim()
    if (title.length === 0) return
    if (await renameTask(selected.taskId, title)) setRenamingTask(false)
  }
  const commitListRename = async (id: string): Promise<void> => {
    const title = listRenameValue.trim()
    if (title.length === 0) return
    if (await renameTask(id, title)) setListRenameId(null)
  }
  const eventCount = detail?.events.length ?? (selected?.lastSeq ?? 0)
  const visibleEvents = detail?.events.filter((event) => eventMatches(event, eventFilter)) ?? []
  // §32: a burst of Ledger events must not spam a screen reader. The visible log is not a live
  // region; a single, throttled announcement carries the count, and the newest one wins a window.
  const [announcement, setAnnouncement] = useState('')
  const announcer = useMemo(() => createAnnouncementThrottle((message) => setAnnouncement(message)), [])
  useEffect(() => {
    if (eventCount > 0) announcer.push(text.runsEventsAnnouncement.replace('{count}', String(eventCount)))
  }, [eventCount, announcer, text])
  useEffect(() => () => announcer.dispose(), [announcer])
  const decisionsById = useMemo(() => indexDecisions(decisions), [decisions])
  // The mode's enforced allowlist (arreui §17.1 / §30.3 rule 1), projected from the run's
  // recorded ledger mode through the shared alias — a tiny pure lookup, so no memo needed.
  const modeCapability = selected === null ? null : runModeCapability(selected.mode, selected.executionMode ?? null)
  const filterOptions = useMemo(() => STATUS_ORDER.map((item) => ({ value: item, label: statusLabel(item, text) })), [text])
  const visibleRuns = taskFilter === null ? runs : runs.filter((run) => run.taskId === taskFilter)
  const runIds = visibleRuns.map((run) => run.id)

  useEffect(() => { setPendingAction(null); setContinueMessage(''); setActionError(null); setActionMessage(null) }, [selectedRunId])
  // A persisted task filter can name a task that was since deleted; drop it so the list is never
  // stuck showing nothing.
  useEffect(() => {
    if (taskFilter !== null && !tasks.some((task) => task.id === taskFilter)) setTaskFilter(null)
  }, [taskFilter, tasks, setTaskFilter])
  const refresh = (): void => {
    void load(status === 'all' ? {} : { statuses: [status] })
    if (selectedRunId !== null) void selectRun(selectedRunId)
  }
  const exportRun = async (format: 'json' | 'markdown'): Promise<void> => {
    if (selected === null || actionLock.current) return
    actionLock.current = true
    setActionBusy(true)
    setActionError(null)
    try {
      const result = await window.desktopApi.runs.export({ runId: selected.id, format })
      if (result.ok) setActionMessage(result.data.path)
      else if (result.error.code === 'E-RUN-EXPORT-CANCELLED') setActionMessage(text.runsExportCancelled)
      else setActionError(opError('export', result.error))
    } catch { setActionError(opError('export', text.runsExportError)) }
    finally { actionLock.current = false; setActionBusy(false) }
  }
  const runAction = async (): Promise<void> => {
    if (selected === null || pendingAction === null || actionLock.current) return
    actionLock.current = true
    setActionBusy(true)
    setActionError(null)
    try {
      const input: RunActionInput = pendingAction === 'continue'
        ? { runId: selected.id, action: 'continue', message: continueMessage }
        : { runId: selected.id, action: pendingAction }
      const result = await window.desktopApi.runs.action(input)
      if (!result.ok) { setActionError(opError('action', result.error)); return }
      setPendingAction(null)
      setRunsStatusFilter('all')
      await load()
      await selectRun(result.data.runId)
    } catch { setActionError(opError('action', text.runsActionError)) }
    finally { actionLock.current = false; setActionBusy(false) }
  }
  const selectByKeyboard = (event: React.KeyboardEvent<HTMLButtonElement>, id: string): void => {
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return
    event.preventDefault()
    const next = nextRunId(runIds, id, event.key === 'ArrowDown' ? 1 : -1)
    if (next === null) return
    document.querySelector<HTMLButtonElement>(`[data-run-id="${CSS.escape(next)}"]`)?.focus()
    void selectRun(next)
  }

  return <section className="run-ledger-panel" aria-labelledby="run-ledger-title" inert={reviewCheckpoint !== null}>
    <header className="run-ledger-header">
      <div><small>{text.runs}</small><h2 id="run-ledger-title">{text.runsTitle}</h2><p>{text.runsIntro}</p></div>
      <div className="run-ledger-actions">
        <button type="button" className="icon-button" onClick={() => void exportRun('json')} aria-label={text.runsExportJson} title={text.runsExportJson} disabled={selected === null}><Download size={14} /></button>
        <button type="button" className="icon-button" onClick={refresh} aria-label={text.runsRefresh} title={text.runsRefresh} disabled={loadState === 'loading'}><RefreshCw size={14} className={loadState === 'loading' ? 'spin' : undefined} /></button>
      </div>
    </header>
    {/* §16/§25: the task list — one place to rename / archive / delete a task, instead of only
        reaching those actions from a run's detail. */}
    <details className="run-ledger-tasks">
      <summary>{text.runsTasksList} <small>({tasks.length})</small></summary>
      <div className="run-ledger-tasks-list">
        {tasks.length === 0 && <p className="run-ledger-empty">{text.runsNoTasks}</p>}
        {tasks.map((task) => (
          <div className="run-ledger-task-row" key={task.id} data-archived={task.archived}>
            {listRenameId === task.id ? (
              <form className="run-ledger-rename" onSubmit={(event) => { event.preventDefault(); void commitListRename(task.id) }}>
                <input
                  autoFocus
                  value={listRenameValue}
                  aria-label={text.runsRename}
                  maxLength={240}
                  onChange={(event) => setListRenameValue(event.target.value)}
                  onKeyDown={(event) => { if (event.key === 'Escape') { event.preventDefault(); setListRenameId(null) } }}
                />
                <button type="submit" className="small-primary" disabled={listRenameValue.trim().length === 0}>{text.runsRenameSave}</button>
              </form>
            ) : (
              <>
                <button type="button" className="run-ledger-task-name" aria-pressed={taskFilter === task.id} title={text.runsFilterByTask} onClick={() => setTaskFilter(taskFilter === task.id ? null : task.id)}><strong>{task.title}</strong>{task.archived === true && <span className="run-ledger-archived-tag">{text.runsArchivedTag}</span>}</button>
                <small className="run-ledger-task-count">{text.runsTaskRunCount.replace('{count}', String(runs.filter((run) => run.taskId === task.id).length))}</small>
                <span className="run-ledger-task-actions">
                  <button type="button" className="icon-button" aria-label={text.runsRename} title={text.runsRename} onClick={() => { setListRenameValue(task.title); setListRenameId(task.id) }}><Pencil size={12} /></button>
                  <button type="button" className="icon-button" aria-label={task.archived === true ? text.runsUnarchive : text.runsArchive} title={task.archived === true ? text.runsUnarchive : text.runsArchive} onClick={() => { void archiveTask(task.id, task.archived !== true) }}>{task.archived === true ? <ArchiveRestore size={12} /> : <Archive size={12} />}</button>
                  <button type="button" className="icon-button" aria-label={text.runsDeleteTask} title={text.runsDeleteTask} onClick={() => { setDeleteTaskInput(''); setDeleteTarget({ id: task.id, title: task.title }) }}><Trash2 size={12} /></button>
                </span>
              </>
            )}
          </div>
        ))}
      </div>
    </details>
    <div className="run-ledger-toolbar">
      <label htmlFor="run-ledger-status"><Search size={13} /><span className="sr-only">{text.runsStatus}</span></label>
      <NativeSelect id="run-ledger-status" value={status} onChange={(event) => { const value = event.target.value as Status | 'all'; setRunsStatusFilter(value); useRunLedgerStore.getState().clearSelection(); void load(value === 'all' ? {} : { statuses: [value] }) }}>
        <option value="all">{text.runsStatus}</option>{filterOptions.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
      </NativeSelect>
      {selected !== null && <><label htmlFor="run-ledger-event-filter" className="sr-only">{text.runsEventFilter}</label><NativeSelect id="run-ledger-event-filter" value={eventFilter} onChange={(event) => setEventFilter(event.target.value as RunEventFilter)}>
        <option value="all">{text.runsEventAll}</option><option value="messages">{text.runsEventMessages}</option><option value="reads">{text.runsEventReads}</option><option value="edits">{text.runsEventEdits}</option><option value="commands">{text.runsEventCommands}</option><option value="approvals">{text.runsEventApprovals}</option><option value="errors">{text.runsEventErrors}</option>
      </NativeSelect></>}
    </div>
    {loadState === 'loading' && runs.length === 0 && <p className="run-ledger-status" role="status">{text.runsLoading}</p>}
    {loadState === 'error' && ledgerErrorRecord !== null && (
      <ErrorAnatomy key={`${ledgerErrorRecord.what}\u0000${ledgerErrorRecord.why}`} error={ledgerErrorRecord} chrome={errorChrome} />
    )}
    {taskFilter !== null && <div className="run-ledger-filter-chip"><span>{text.runsTaskFilterLabel.replace('{name}', taskTitle(tasks, taskFilter))}</span><button type="button" aria-label={text.runsClearTaskFilter} title={text.runsClearTaskFilter} onClick={() => setTaskFilter(null)}><X size={12} /></button></div>}
    {loadState !== 'error' && runs.length === 0 && loadState !== 'loading' && <p className="run-ledger-empty" role="status">{text.runsEmpty}</p>}
    {runs.length > 0 && visibleRuns.length === 0 && <p className="run-ledger-empty" role="status">{text.runsNoRunsForTask}</p>}
    {visibleRuns.length > 0 && <div className="run-ledger-list" role="listbox" aria-label={text.runsTitle} aria-activedescendant={selectedRunId ?? undefined}>{visibleRuns.map((run) => <button type="button" role="option" id={run.id} data-run-id={run.id} aria-selected={run.id === selectedRunId} className="run-ledger-row" data-active={run.id === selectedRunId} data-tone={runStatusTone(run.status)} onClick={() => void selectRun(run.id)} onKeyDown={(event) => selectByKeyboard(event, run.id)} key={run.id}>
      <span className="run-ledger-row-main"><strong>{taskTitle(tasks, run.taskId)}</strong><small title={`${run.mode} · ${statusLabel(run.status, text)}`}>{run.mode} · {statusLabel(run.status, text)}</small></span><span className="run-ledger-row-meta"><time dateTime={new Date(run.startedAt).toISOString()}>{formatRunTimestamp(run.startedAt, document.documentElement.lang)}</time><small>{run.lastSeq} {text.runsEvents.toLowerCase()}</small></span>
    </button>)}</div>}
    {selected === null && visibleRuns.length > 0 && <p className="run-ledger-select" role="status">{text.runsSelect}</p>}
    {selected !== null && <article className="run-ledger-detail" aria-labelledby="run-ledger-detail-title">
      <header><div><small>{text.runsTask}</small>{renamingTask ? (
        <form className="run-ledger-rename" onSubmit={(event) => { event.preventDefault(); void submitRename() }}>
          <input
            autoFocus
            value={taskDraft}
            aria-label={text.runsRename}
            maxLength={240}
            onChange={(event) => setTaskDraft(event.target.value)}
            onKeyDown={(event) => { if (event.key === 'Escape') { event.preventDefault(); setRenamingTask(false) } }}
          />
          <button type="submit" className="small-primary" disabled={taskDraft.trim().length === 0}>{text.runsRenameSave}</button>
        </form>
      ) : (
        <div className="run-ledger-title-row"><h3 id="run-ledger-detail-title">{taskTitle(tasks, selected.taskId)}</h3>{selectedTask?.archived === true && <span className="run-ledger-archived-tag">{text.runsArchivedTag}</span>}<button type="button" className="icon-button" aria-label={text.runsRename} title={text.runsRename} onClick={() => { setTaskDraft(taskTitle(tasks, selected.taskId)); setRenamingTask(true) }}><Pencil size={13} /></button><button type="button" className="icon-button" aria-label={selectedTask?.archived === true ? text.runsUnarchive : text.runsArchive} title={selectedTask?.archived === true ? text.runsUnarchive : text.runsArchive} onClick={() => { void archiveTask(selected.taskId, selectedTask?.archived !== true) }}>{selectedTask?.archived === true ? <ArchiveRestore size={13} /> : <Archive size={13} />}</button><button type="button" className="icon-button" aria-label={text.runsDeleteTask} title={text.runsDeleteTask} onClick={() => { setDeleteTaskInput(''); setDeleteTarget({ id: selected.taskId, title: taskTitle(tasks, selected.taskId) }) }}><Trash2 size={13} /></button></div>
      )}</div><span className="run-ledger-status" data-tone={runStatusTone(selected.status)}>{statusLabel(selected.status, text)}</span></header>
      <dl className="run-ledger-facts"><div><dt>{text.runsMode}</dt><dd>{selected.mode}</dd></div><div><dt>{text.runsPermissionMode}</dt><dd>{permissionModeWord(selected.permissionMode ?? 'ask', text)}</dd></div><div><dt>{text.runsStarted}</dt><dd>{formatRunTimestamp(selected.startedAt, document.documentElement.lang)}</dd></div><div><dt>{text.runsEvents}</dt><dd>{eventCount}</dd></div></dl>
      {modeCapability !== null && <section className="run-ledger-allowlist" aria-labelledby="run-ledger-allowlist-title">
        <h4 id="run-ledger-allowlist-title">{text.runsModeAllowlist}</h4>
        <p className="run-ledger-allowlist-mode"><code>{modeCapability.executionMode}</code><span className="run-ledger-allowlist-ceiling" data-ceiling={modeCapability.ceiling}>{ceilingLabel(modeCapability.ceiling, text)}</span></p>
        <ul className="run-ledger-allowlist-categories" aria-label={text.runsModeAllowlistHint}>{modeCapability.categories.map((category) => <li key={category}><code>{category}</code></li>)}</ul>
      </section>}
      <div className="run-ledger-detail-actions"><button type="button" onClick={() => void exportRun('json')}><Download size={13} /> {text.runsExportJson}</button><button type="button" onClick={() => void exportRun('markdown')}><Download size={13} /> {text.runsExportMarkdown}</button></div>
      {(detail?.availableActions?.length ?? 0) > 0 && <div className="run-ledger-detail-actions" role="group" aria-label={text.runsActions}>
        {detail?.availableActions?.map((action) => <button key={action} type="button" disabled={actionBusy} onClick={() => { setPendingAction(action); setActionError(null) }}>{action === 'retry' ? text.runsRetry : action === 'continue' ? text.runsContinue : text.runsDuplicate}</button>)}
      </div>}
      {selected.profileId === 'chat' && ['starting', 'planning', 'running', 'waiting', 'paused'].includes(selected.status) && <button type="button" disabled={actionBusy} onClick={() => {
        setActionBusy(true)
        void window.desktopApi.chat.abort({ turnId: selected.id }).then((result) => { if (!result.ok) setActionError(opError('abort', result.error)) }).catch(() => setActionError(opError('abort', text.runsActionError))).finally(() => { setActionBusy(false); refresh() })
      }}>{text.stop}</button>}
      {pendingAction !== null && <div className="run-ledger-action-form">
        <p>{pendingAction === 'retry' ? text.runsRetryWarning : pendingAction === 'duplicate' ? text.runsDuplicateWarning : text.runsContinueWarning}</p>
        {pendingAction === 'continue' && <label>{text.runsContinueMessage}<textarea value={continueMessage} maxLength={100000} disabled={actionBusy} onChange={(event) => setContinueMessage(event.target.value)} /></label>}
        <div className="run-ledger-detail-actions"><button type="button" disabled={actionBusy} onClick={() => setPendingAction(null)}>{text.runsActionCancel}</button><button type="button" disabled={actionBusy || (pendingAction === 'continue' && continueMessage.trim().length === 0)} onClick={() => void runAction()}>{text.runsActionStart}</button></div>
      </div>}
      {actionErrorRecord !== null && (
        <ErrorAnatomy key={`${actionErrorRecord.what}\u0000${actionErrorRecord.why}`} error={actionErrorRecord} chrome={errorChrome} />
      )}
      {actionMessage !== null && <p className="run-ledger-action-message" role="status">{actionMessage}</p>}
      {selected.status === 'interrupted' && <p className="run-ledger-notice"><ShieldCheck size={13} /> {text.runsInterrupted}</p>}
      {/* aria-live only (no role=status): the panel already has a role=status action message, and
          a second one would make `getByRole('status')` ambiguous for tests and some AT. */}
      <p className="sr-only" aria-live="polite" aria-atomic="true">{announcement}</p>
      {detail !== null && <div className="run-ledger-events" role="log" aria-live="off" aria-label={text.runsEvents}>{visibleEvents.length === 0 && <p>{text.runsNoEvents}</p>}{visibleEvents.map((event) => {
        const decision = event.permissionDecisionId !== null ? decisionsById.get(event.permissionDecisionId) ?? null : null
        return <div className="run-ledger-event" key={event.id}><time dateTime={new Date(event.at).toISOString()}>{formatRunTimestamp(event.at, document.documentElement.lang)}</time><span className="run-ledger-event-dot" aria-hidden="true" /><span><strong>{eventLabel(event.type)}</strong>{event.checkpointId !== null && <small> · {event.checkpointId}</small>}{decision !== null && <small className="run-ledger-event-decision" data-tone={permissionOutcomeTone(decision.outcome)}> · {outcomeLabel(decision.outcome, text)} {decidedByLabel(decision.decidedBy, text)}</small>}</span></div>
      })}</div>}
      {detail !== null && detail.checkpoints.length > 0 && <section className="run-ledger-checkpoints" aria-labelledby="run-ledger-checkpoints-title"><h4 id="run-ledger-checkpoints-title">{text.runsCheckpoints}</h4>{detail.checkpoints.map((checkpoint) => <div className="run-ledger-checkpoint" key={checkpoint.id}><div><strong>{checkpoint.id}</strong><small>{checkpoint.files.length} {text.runsCheckpointFiles.toLowerCase()}</small></div><button type="button" disabled={!['completed', 'failed', 'stopped', 'interrupted'].includes(selected.status)} onClick={() => { setActionMessage(null); setReviewCheckpoint(checkpoint) }}><Undo2 size={13} /> {text.runsCheckpointReview}</button></div>)}</section>}
      {detail !== null && decisions.length > 0 && <section className="run-ledger-decisions" aria-labelledby="run-ledger-decisions-title"><h4 id="run-ledger-decisions-title">{text.runsPermissionDecisions}</h4>{decisions.map((decision) => <div className="run-ledger-decision" key={decision.id} data-tone={permissionOutcomeTone(decision.outcome)}>
        <div className="run-ledger-decision-head"><span className="run-ledger-decision-outcome" data-tone={permissionOutcomeTone(decision.outcome)}>{outcomeLabel(decision.outcome, text)}</span><small>{decidedByLabel(decision.decidedBy, text)}</small><time dateTime={new Date(decision.decidedAt).toISOString()}>{formatRunTimestamp(decision.decidedAt, document.documentElement.lang)}</time></div>
        <code className="run-ledger-decision-tool">{decision.target}</code>
        <code className="run-ledger-decision-reach" title={text.runsPermissionActionLabel}>{decision.category} · {decision.tier}</code>
        {decision.grantScope !== null && <small className="run-ledger-decision-remembered">{fill(text.runsPermissionRemembered, { scope: grantScopeWord(decision.grantScope, text) })}{' · '}{decision.expiresAt === null ? text.permissionsExpiresNever : fill(text.permissionsExpiresAt, { when: formatRunTimestamp(decision.expiresAt, document.documentElement.lang) })}</small>}
      </div>)}</section>}
      {reviewCheckpoint !== null && <CheckpointReviewDialog key={reviewCheckpoint.id} checkpoint={reviewCheckpoint} text={text} onClose={() => setReviewCheckpoint(null)} onRestored={() => {
        const runId = reviewCheckpoint.runId
        setReviewCheckpoint(null)
        setActionMessage(text.runsCheckpointSuccess)
        void load(status === 'all' ? {} : { statuses: [status] })
        void selectRun(runId)
      }} />}
      {deleteTarget !== null && (
        <div className="code-dialog-overlay" role="presentation">
          <div className="code-dialog" role="dialog" aria-modal="true" aria-label={text.runsDeleteTaskTitle} ref={deleteTaskDialogRef} tabIndex={-1}>
            <h2 className="code-dialog-title">{text.runsDeleteTaskTitle}</h2>
            <p className="code-dialog-body">{text.runsDeleteTaskBody.replace('{name}', deleteTarget.title)}</p>
            <input
              className="run-ledger-rename"
              aria-label={text.runsDeleteTaskHint}
              placeholder={text.runsDeleteTaskHint}
              value={deleteTaskInput}
              onChange={(event) => setDeleteTaskInput(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Enter' && deleteTaskInput === deleteTarget.title) {
                  event.preventDefault()
                  void deleteTask(deleteTarget.id, deleteTaskInput).then((ok) => {
                    if (ok) { setDeleteTarget(null); setDeleteTaskInput(''); void load(status === 'all' ? {} : { statuses: [status] }) }
                  })
                }
                if (event.key === 'Escape') { event.preventDefault(); setDeleteTarget(null); setDeleteTaskInput('') }
              }}
            />
            <div className="code-dialog-actions">
              <button type="button" className="code-secondary-button" onClick={() => { setDeleteTarget(null); setDeleteTaskInput('') }}>{text.codeCancel}</button>
              <button
                type="button"
                className="code-danger-button"
                disabled={deleteTaskInput !== deleteTarget.title}
                onClick={() => {
                  void deleteTask(deleteTarget.id, deleteTaskInput).then((ok) => {
                    if (ok) { setDeleteTarget(null); setDeleteTaskInput(''); void load(status === 'all' ? {} : { statuses: [status] }) }
                  })
                }}
              >
                {text.runsDeleteTaskConfirm}
              </button>
            </div>
          </div>
        </div>
      )}
      {detail === null && loadState === 'loading' && <p className="run-ledger-status" role="status">{text.runsLoading}</p>}{detail === null && loadState === 'error' && <p className="inline-error" role="alert">{text.runsLoadError}</p>}
    </article>}
  </section>
}
