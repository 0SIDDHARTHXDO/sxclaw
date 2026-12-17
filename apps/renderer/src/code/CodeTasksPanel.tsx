import { DesktopLibraries } from './DesktopLibraries'
import { ProjectEvaluation } from './ProjectEvaluation'
import { ProjectRepair } from './ProjectRepair'
/**
 * CodeTasksPanel — detected tasks + run control (PRDIDE FR-CODE-040…043).
 *
 * The left column lists manifest-detected tasks with Run; the right column
 * shows runs with their true state (running/passed/failed/stopped + exit
 * code + duration) and the selected run's streamed output. Stop kills the
 * process tree. Nothing here is a spinner without a real process behind it.
 */

import { BookmarkPlus, CircleCheck, CircleX, Clock, LoaderCircle, Play, ShieldAlert, Square, Trash2, X } from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { CodeTask, CodeTaskRun, CodeTasksState, EnvRunConfig } from '@openassist/shared-contracts'
import type { en } from '../locales/en'
import { ErrorAnatomy } from '../errors/ErrorAnatomy'
import { buildErrorChrome } from '../errors/errorStrings'
import { opError, type OpError } from '../errors/opError'
import { codeTasksErrorToSx, type CodeTasksOp } from './codeErrorModel'
import { useCodeStore } from './code-store'
import { SavedRunConfigDialog } from './SavedRunConfigDialog'
import { taskSummaryIndex } from './task-graph'
import { stripAnsi, taskRunReason } from './taskRunPresentation'
import { OPEN_PROJECT_SETUP_EVENT } from './WorkspaceTrustFlow'
import { useDialogFocus } from '../useDialogFocus'

type LocalizedText = Record<keyof typeof en, string>

const runStateIcon = (run: CodeTaskRun): typeof Play => {
  if (run.state === 'passed') return CircleCheck
  if (run.state === 'failed') return CircleX
  if (run.state === 'stopped') return Square
  if (run.state === 'queued') return Clock
  return LoaderCircle
}

export function CodeTasksPanel({ text }: { text: LocalizedText }): React.JSX.Element {
  const treeVersion = useCodeStore((state) => state.treeVersion)

  const [tasks, setTasks] = useState<readonly CodeTask[]>([])
  const [filter, setFilter] = useState('')
  const summaries = useMemo(()=>taskSummaryIndex(tasks),[tasks])
  const [taskNotes, setTaskNotes] = useState<readonly string[]>([])
  const [runs, setRuns] = useState<readonly CodeTaskRun[]>([])
  const [configs, setConfigs] = useState<readonly EnvRunConfig[]>([])
  const [saveTask, setSaveTask] = useState<CodeTask | null>(null)
  const [pendingShellTask, setPendingShellTask] = useState<CodeTask | null>(null)
  const [pendingNetworkTask, setPendingNetworkTask] = useState<CodeTask | null>(null)
  const [dependencyRetry, setDependencyRetry] = useState<{ task: CodeTask; workspace: string; reason: string; ready: boolean } | null>(null)
  const dependencyDialog = useRef<HTMLDivElement | null>(null)
  const [dependencyReview, setDependencyReview] = useState(false)
  useDialogFocus(dependencyReview, () => setDependencyReview(false), dependencyDialog)
  const workspacePath = useCodeStore(state => state.workspace?.path ?? null)
  useEffect(() => {
    setDependencyRetry(null)
    setDependencyReview(false)
    setPendingNetworkTask(null)
    setPendingShellTask(null)
    setFilter('')
  }, [workspacePath])
  useEffect(() => {
    const changed = (event: Event): void => {
      if (!(event instanceof CustomEvent) || event.detail?.ready !== true || event.detail.workspace !== workspacePath) return
      setDependencyRetry(current => current && current.workspace === useCodeStore.getState().workspace?.path ? { ...current, ready: true } : current)
    }
    window.addEventListener('openassist:project-setup-changed', changed)
    return () => window.removeEventListener('openassist:project-setup-changed', changed)
  }, [workspacePath])
  const networkReturnFocus = useRef<HTMLElement | null>(null)
  const shellReturnFocus = useRef<HTMLElement | null>(null)
  const [pendingDeleteId, setPendingDeleteId] = useState<string | null>(null)
  const [error, setError] = useState<OpError<CodeTasksOp> | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [selectedRunId, setSelectedRunId] = useState<string | null>(null)
  const [outputByRun, setOutputByRun] = useState<Readonly<Record<string, string>>>({})
  const outputRef = useRef<HTMLDivElement | null>(null)
  const errorChrome = useMemo(() => buildErrorChrome(text), [text])
  const errorRecord = useMemo(
    () => (error === null ? null : codeTasksErrorToSx(error, text)),
    [error, text]
  )

  const loadState = useCallback(async (): Promise<void> => {
    const result = await window.desktopApi.codetasks.getState()
    if (result.ok) {
      setTasks(result.data.tasks)
      setTaskNotes(result.data.notes)
      setRuns(result.data.runs)
      setError(null)
    } else {
      setError(opError('load', result.error))
    }
  }, [])

  const loadConfigs = useCallback(async (): Promise<void> => {
    const result = await window.desktopApi.env.listRunConfigs()
    if (result.ok) setConfigs(result.data.configs)
    else setError(opError('load', result.error))
  }, [])

  const detect = useCallback(async (): Promise<void> => {
    const result = await window.desktopApi.codetasks.detect()
    if (result.ok) {
      setTasks(result.data.tasks)
      setTaskNotes(result.data.notes)
      setRuns(result.data.runs)
      setError(null)
    } else {
      setError(opError('detect', result.error))
    }
  }, [])

  useEffect(() => {
    void detect()
  }, [detect])

  useEffect(() => {
    void loadConfigs()
  }, [loadConfigs])

  // An ad-hoc "Run current file" bumps this after starting; re-read the run list so
  // a run that began before this panel's event subscription is still visible.
  const tasksRefreshNonce = useCodeStore((state) => state.tasksRefreshNonce)
  useEffect(() => {
    if (tasksRefreshNonce > 0) void detect()
  }, [tasksRefreshNonce, detect])

  // Manifest changes appear via the watcher — re-detect.
  useEffect(() => {
    if (treeVersion === 0) return
    const timer = window.setTimeout(() => void detect(), 350)
    return () => window.clearTimeout(timer)
  }, [treeVersion, detect])

  useEffect(() => {
    return window.desktopApi.codetasks.onEvent((event) => {
      if (event.type === 'output') {
        setOutputByRun((previous) => {
          const current = previous[event.runId] ?? ''
          const next = current + event.chunk
          // Bound the buffer: the newest 100k characters are what matters.
          return { ...previous, [event.runId]: next.length > 100_000 ? next.slice(-100_000) : next }
        })
        return
      }
      if (event.type === 'diagnostics') return
      setRuns((previous) => {
        const index = previous.findIndex((run) => run.id === event.run.id)
        if (index === -1) return [event.run, ...previous]
        const next = [...previous]
        next[index] = event.run
        return next
      })
      if (event.run.state === 'running') setSelectedRunId(event.run.id)
      if (event.run.state === 'passed' && event.run.taskId.startsWith('nuget:controls:')) void detect()
    })
  }, [detect])


  const [packageQuery,searchPackages]=useState('')
  const controls=tasks.filter(task=>task.id.startsWith('nuget:controls:')&&!task.id.startsWith('nuget:controls:review:'))
  const matches=controls.filter(task=>[task.label,task.cwd,task.argv[2]].join(' ').toLowerCase().includes(packageQuery.trim().toLowerCase()))
  const dirty=useCodeStore(state=>state.dirty)
  const hasUnsavedProject=Object.keys(dirty).some(path=>/\.(?:csproj|props)$/iu.test(path))
  const addingPackage=runs.some(r=>r.taskId.startsWith('nuget:controls:') && ['queued','running'].includes(r.state))
  const runningTasks = useMemo(() => {
    const running = new Set(runs.filter((run) => run.state === 'running').map((run) => run.taskId))
    return running
  }, [runs])

  // Keep Stop reachable when a filtered build is running a prerequisite in
  // another folder. Recompute only on run transitions, not on console output.
  const matchesTask = useMemo(() => {
    const words = filter.trim().toLowerCase().split(/\s+/u)
    return tasks.filter(task => {
      if (task.id.startsWith('nuget:controls:')) return false
      if (runningTasks.has(task.id)) return true
      const terms = [task.label, task.cwd, task.commandPreview, task.source].join(' ').toLowerCase()
      return words.every(word => terms.includes(word))
    })
  }, [tasks, filter, runningTasks])

  const runTask = useCallback(async (task: CodeTask, allowShell = false, allowNetwork = false): Promise<void> => {
    setBusy(task.id)
    setError(null)
    try {
      const result = await window.desktopApi.codetasks.run({
        taskId: task.id,
        ...(allowShell ? { allowShell: true } : {}),
        ...(allowNetwork ? { allowNetwork: true } : {})
      })
      if (!result.ok) {
        setError(opError('run', result.error))
        const workspace = useCodeStore.getState().workspace?.path
        if (workspace && /(?:MISSING|JDK|SDK|DISTRIBUTION|TOOLCHAIN|COMPATIBILITY|ENOENT|NOT-FOUND)/iu.test(result.error.code)) {
          setDependencyRetry({ task, workspace, reason: result.error.message, ready: false })
          setDependencyReview(true)
        }
        return
      }
      setSelectedRunId(result.data.id)
    } finally {
      setBusy(null)
    }
  }, [])

  /** A shell task (or a shell prerequisite) requires an explicit reviewed run. */
  const requestRun = useCallback((task: CodeTask): void => {
    if ((summaries.get(task.id)?.commands.length ?? 0) > 0) {
      shellReturnFocus.current = document.activeElement instanceof HTMLElement ? document.activeElement : null
      setPendingShellTask(task)
      return
    }
    if (task.network === true) {
      networkReturnFocus.current = document.activeElement instanceof HTMLElement ? document.activeElement : null
      setPendingNetworkTask(task)
      return
    }
    void runTask(task)
  }, [runTask, summaries])

  const closeNetworkReview = useCallback((): void => {
    setPendingNetworkTask(null)
    const target = networkReturnFocus.current
    networkReturnFocus.current = null
    requestAnimationFrame(() => target?.focus())
  }, [])

  const closeShellReview = useCallback((): void => {
    setPendingShellTask(null)
    const target = shellReturnFocus.current
    shellReturnFocus.current = null
    requestAnimationFrame(() => target?.focus())
  }, [])

  const stopRun = useCallback(async (runId: string): Promise<void> => {
    setBusy(current => current ?? runId)
    try {
      const result = await window.desktopApi.codetasks.stop({ runId })
      if (!result.ok) setError(opError('stop', result.error))
    } finally {
      setBusy(current => current === runId ? null : current)
    }
  }, [])

  const runSavedConfig = useCallback(async (config: EnvRunConfig): Promise<void> => {
    setBusy(`config:${config.id}`)
    setError(null)
    try {
      const result = await window.desktopApi.env.runRunConfig({ id: config.id })
      if (!result.ok) {
        setError(opError('run', result.error))
        return
      }
      setSelectedRunId(result.data.id)
    } finally {
      setBusy(null)
    }
  }, [])

  const deleteSavedConfig = useCallback(async (id: string): Promise<void> => {
    setBusy(`config:${id}`)
    setError(null)
    try {
      const result = await window.desktopApi.env.deleteRunConfig({ id })
      if (!result.ok) {
        setError(opError('config-delete', result.error))
        return
      }
      setConfigs((previous) => previous.filter((config) => config.id !== id))
      setPendingDeleteId(null)
    } finally {
      setBusy(null)
    }
  }, [])

  const selectedOutputRaw = selectedRunId === null ? null : outputByRun[selectedRunId] ?? null
  // The pane is a <pre>, not a terminal: show the program's text without VT noise.
  const selectedOutput = selectedOutputRaw === null ? null : stripAnsi(selectedOutputRaw)
  const selectedRun = selectedRunId === null ? undefined : runs.find((run) => run.id === selectedRunId)
  const raceIndex = selectedRun?.taskId.startsWith('go:race') ? selectedOutput?.indexOf('WARNING: DATA RACE') ?? -1 : -1
  const raceFailed = raceIndex >= 0 && selectedRun?.state === 'failed'
  // On failure, lead with the finding. Output from unrelated tasks should
  // never drag a developer away from a stack they are reading.
  useEffect(() => {
    const element = outputRef.current
    if (element) element.scrollTop = raceFailed ? 0 : element.scrollHeight
  }, [raceFailed, selectedOutput, selectedRunId])
  const pendingShellCommands = pendingShellTask === null ? [] : summaries.get(pendingShellTask.id)?.commands ?? []
  const shellName = navigator.userAgent.includes('Windows') ? 'cmd.exe' : '/bin/sh'

  return (
    <div className="code-tasks-panel">
      <div className="code-tasks-list">
        {tasks.some(task=>task.source==='dotnet'||task.source==='cmake'||task.id.startsWith('msbuild:')) &&
          <DesktopLibraries review={task=>{
            setTasks(previous=>previous.some(t=>t.id===task.id)?previous:[...previous,task])
            requestRun(task)
          }} disabled={busy!==null||hasUnsavedProject||addingPackage}/>}
        {controls.length>0 && <details className="sx-package-gallery">
          <summary>Control libraries <span>NuGet</span></summary>
          <input type="search" placeholder="Find a library or project" aria-label="Find a control library" value={packageQuery}
            onChange={e=>searchPackages(e.target.value)}/>
          {hasUnsavedProject && <p role="status">Save your project files before adding a package.</p>}
          {matches.map(task=><div key={task.id}>
            <strong>{task.argv[4]}</strong><span>{task.argv[6]}</span>
            <small>{[task.cwd,task.argv[2]?.slice(2)].filter(Boolean).join('/')}</small>
            <button type="button" disabled={busy!==null||hasUnsavedProject||addingPackage}
              aria-label={'Review '+task.argv[4]+' for '+task.argv[2]?.slice(2)}
              onClick={()=>requestRun(task)}>Review…</button>
          </div>)}
          {!matches.length&&<p>No matching libraries.</p>}
          <p>Shows packages missing from this project. Check the publisher’s terms before use. Guna UI2 may require a commercial licence.</p>
        </details>}
        <div className="code-tasks-saved" aria-label={text.codeRunConfigs}>
          <div className="code-tasks-section-head">
            <span>{text.codeRunConfigs}</span>
            <span className="code-task-source">{configs.length}/100</span>
          </div>
          {configs.length === 0 && <p className="code-tasks-saved-empty">{text.codeRunConfigsEmpty}</p>}
          {configs.map((config) => {
            const taskId = `runconfig:${config.id}`
            const activeRun = runs.find((run) => run.taskId === taskId && run.state === 'running')
            const deleting = pendingDeleteId === config.id
            const commandPreview = [config.command, ...config.args].join(' ')
            return (
              <div key={config.id} className="code-task-row code-run-config-row" title={commandPreview}>
                <span className="code-task-label">{config.name}</span>
                <span className="code-task-source">{config.kind}</span>
                {deleting ? (
                  <>
                    <button
                      className="code-text-button code-run-config-confirm"
                      disabled={busy !== null}
                      onClick={() => void deleteSavedConfig(config.id)}
                    >
                      {text.codeRunConfigDeleteYes}
                    </button>
                    <button
                      className="code-icon-button"
                      title={text.codeRunConfigCancel}
                      aria-label={text.codeRunConfigCancel}
                      onClick={() => setPendingDeleteId(null)}
                    >
                      <X size={12} />
                    </button>
                  </>
                ) : (
                  <>
                    {activeRun !== undefined ? (
                      <button
                        className="code-icon-button"
                        disabled={busy !== null}
                        title={text.codeTaskStop}
                        aria-label={`${text.codeTaskStop}: ${config.name}`}
                        onClick={() => void stopRun(activeRun.id)}
                      >
                        <Square size={12} />
                      </button>
                    ) : (
                      <button
                        className="code-icon-button code-task-run"
                        disabled={busy !== null}
                        title={`${text.codeRunConfigRun}: ${commandPreview}`}
                        aria-label={`${text.codeRunConfigRun}: ${config.name}`}
                        onClick={() => void runSavedConfig(config)}
                      >
                        <Play size={12} />
                      </button>
                    )}
                    <button
                      className="code-icon-button code-run-config-delete"
                      disabled={busy !== null}
                      title={`${text.codeRunConfigDelete}: ${config.name}`}
                      aria-label={`${text.codeRunConfigDelete}: ${config.name}`}
                      onClick={() => setPendingDeleteId(config.id)}
                    >
                      <Trash2 size={12} />
                    </button>
                  </>
                )}
              </div>
            )
          })}
        </div>
        <div className="code-tasks-section-head code-tasks-detected-head">
          <span>{text.codeDetectedTasks}</span>
        </div>
        {taskNotes.length > 0 && (
          <div className="code-task-notes" role="status" aria-label={text.codeDetectedTasks}>
            {taskNotes.map((note, index) => <p key={`${index}-${note}`}>{note}</p>)}
          </div>
        )}
        {tasks.length === 0 && (
          <div className="code-tasks-empty">
            <p className="code-term-empty-body">{text.codeTasksEmpty}</p>
            <button className="code-text-button" onClick={() => void detect()}>{text.codeRefresh}</button>
          </div>
        )}
        {tasks.length>0 && <div className="code-task-filter">
          <input type="search" value={filter} placeholder={text.codeTaskFilter} aria-label={text.codeTaskFilter}
            onChange={event=>setFilter(event.target.value)} />
          <span>{matchesTask.length}</span>
        </div>}
        {filter && !matchesTask.length && <p role="status">{text.codeSearchEmpty}</p>}
        {matchesTask.map((task) => (
          <div key={task.id} className="code-task-row" data-task-id={task.id} data-source={task.source} title={task.commandPreview}>
            <span className="code-task-label">{task.label}</span>
            {!task.id.startsWith('compiler:plan:') && task.cwd !== undefined && task.cwd.length > 0 && (
              <small className="code-task-cwd">{task.cwd}/</small>
            )}
            {((summaries.get(task.id)?.ordered.length ?? 1)-1) > 0 && (
              <small className="code-task-deps" title={text.codeTaskDependsOn.replace('{count}', String(((summaries.get(task.id)?.ordered.length ?? 1)-1)))}>
                {text.codeTaskDependsOn.replace('{count}', String(((summaries.get(task.id)?.ordered.length ?? 1)-1)))}
              </small>
            )}
            {(summaries.get(task.id)?.commands.length ?? 0) > 0 && (
              <ShieldAlert size={11} className="code-task-shell" aria-label={text.codeTaskShellReviewTitle} />
            )}
            <span className="code-task-source">{task.source}</span>
            <button
              className="code-icon-button"
              disabled={busy !== null}
              title={`${text.codeRunConfigSave}: ${task.label}`}
              aria-label={`${text.codeRunConfigSave}: ${task.label}`}
              onClick={() => setSaveTask(task)}
            >
              <BookmarkPlus size={12} />
            </button>
            {runningTasks.has(task.id) ? (
              <button
                className="code-icon-button"
                disabled={busy !== null && !busy.startsWith('compiler:plan:')}
                title={text.codeTaskStop}
                aria-label={text.codeTaskStop}
                onClick={() => {
                  const activeRun = runs.find((run) => run.taskId === task.id && run.state === 'running')
                  if (activeRun !== undefined) void stopRun(activeRun.id)
                }}
              >
                <Square size={12} />
              </button>
            ) : (
              <button
                className="code-icon-button code-task-run"
                disabled={busy !== null}
                title={`${text.codeTaskRun}: ${task.commandPreview}`}
                aria-label={`${text.codeTaskRun}: ${task.commandPreview}`}
                onClick={() => requestRun(task)}
              >
                <Play size={12} />
              </button>
            )}
          </div>
        ))}
      </div>
      <div className="code-tasks-runs">
        <div className="code-tasks-run-list" role="group" aria-label={text.codeTasksRuns}>
          {runs.length === 0 && <p className="code-search-empty">{text.codeTasksNoRuns}</p>}
          {runs.map((run) => {
            const Icon = runStateIcon(run)
            return (
              <button
                key={run.id}
                className="code-task-run-row"
                aria-pressed={run.id === selectedRunId}
                data-state={run.state}
                data-task-id={run.taskId}
                data-run-id={run.id}
                data-selected={run.id === selectedRunId}
                onClick={() => setSelectedRunId(run.id)}
                title={taskRunReason(run, text) ?? run.label}
              >
                <Icon size={12} className={run.state === 'running' ? 'spin' : ''} />
                <span className="code-task-run-label">{run.label}</span>
                <span className="code-task-run-meta">
                  {run.state === 'queued'
                    ? text.codeTaskQueued
                    : run.state === 'running'
                    ? text.codeTaskRunning
                    : `${taskRunReason(run, text) ?? (run.state === 'passed' ? text.codeTaskPassed : run.state === 'failed' ? text.codeTaskFailed : text.codeTaskStopped)}${run.durationMs !== null ? ` · ${(run.durationMs / 1000).toFixed(1)}s` : ''}`}
                  {run.exitCode !== null && run.exitCode !== 0 ? ` · exit ${run.exitCode}` : ''}
                </span>
              </button>
            )
          })}
        </div>
        <div className="code-tasks-output" ref={outputRef} aria-label={text.codeTasksOutput}>
          {selectedRun?.state === 'failed' && (() => {
            const task = tasks.find(item => item.id === selectedRun.taskId)
            return task && <ProjectRepair key={selectedRun.id} taskId={task.id} root={task.cwd} output={selectedRun.missingTool ? 'Missing compiler or runtime: ' + selectedRun.missingTool : selectedOutput ?? ''} retry={async () => {
              const latest = await window.desktopApi.codetasks.detect()
              if (latest.ok && latest.data.tasks.some(item=>JSON.stringify(item) === JSON.stringify(task))) requestRun(task)
              else setError(opError('run', {code:'E-TASK-CHANGED',message:'Task changed. Select the current task again.'}))
            }} />
          })()}
          {dependencyRetry && <div role="status"><p>{dependencyRetry.reason}</p><button type="button" className="code-text-button" onClick={() => setDependencyReview(true)}>Review dependencies / retry</button></div>}
          {selectedRun !== undefined && taskRunReason(selectedRun, text) !== null && <p role="status">{taskRunReason(selectedRun, text)}{selectedRun.reason === 'spawn-error' ? ` ${text.codeTaskLaunchNext}` : ''}</p>}
          {raceFailed && selectedOutput !== null && (
            <div role="alert" className="inline-error">
              <strong>Concurrent access detected</strong>
              <p>Check the conflicting accesses. Protect shared state with a mutex or pass ownership through a channel, then repeat the race test.</p>
              <details><summary>First race report</summary>
                <pre className="code-tasks-output-pre">{selectedOutput.slice(raceIndex,raceIndex+5000).split('==================')[0]}</pre>
              </details>
            </div>
          )}
          {selectedRun !== undefined && selectedOutput !== null && (
            selectedRun.state === 'passed' && selectedRun.taskId.startsWith('evaluate:')
              ? <ProjectEvaluation output={selectedOutput}/>
              : <pre className="code-tasks-output-pre">{selectedOutput}</pre>
          )}
          {selectedRun !== undefined && selectedOutput === null && (
            <p className="code-search-empty">{text.codeTasksNoOutput}</p>
          )}
          {selectedRun === undefined && <p className="code-search-empty">{text.codeTasksPickRun}</p>}
        </div>
      </div>
      {dependencyReview && dependencyRetry && <div className="code-dialog-overlay"><div ref={dependencyDialog} tabIndex={-1} role="dialog" aria-modal="true" aria-label="Project dependencies required" className="code-dialog">
        <h2>Project dependencies required</h2><p>{dependencyRetry.reason}</p>
        <ProjectRepair key={dependencyRetry.task.id} output={'Toolchain setup: ' + dependencyRetry.reason} root={dependencyRetry.task.cwd} taskId={dependencyRetry.task.id} retry={async ()=>{
          const result = await window.desktopApi.codetasks.detect()
          if (!result.ok || useCodeStore.getState().workspace?.path !== dependencyRetry.workspace || !result.data.tasks.some(task => JSON.stringify(task) === JSON.stringify(dependencyRetry.task))) throw Error('Project or task changed. Review the current task.')
          setDependencyReview(false); setDependencyRetry(null); requestRun(dependencyRetry.task)
        }}/><code>{dependencyRetry.task.commandPreview}</code>
        <p>Set Up Project reviews sources, versions and licences. It does not approve this project task. Retrying requires a separate click and an unchanged task definition.</p>
        <div className="code-dialog-actions"><button type="button" className="code-text-button" onClick={() => setDependencyReview(false)}>Not now</button>
          <button type="button" className="code-primary-button" onClick={() => { setDependencyReview(false); window.dispatchEvent(new Event(OPEN_PROJECT_SETUP_EVENT)) }}>Set Up Project</button>
          {dependencyRetry.ready && <button type="button" className="code-text-button" onClick={() => {
            const retry = dependencyRetry
            void window.desktopApi.codetasks.detect().then(result => {
              if (useCodeStore.getState().workspace?.path !== retry.workspace) return
              const current = result.ok ? result.data.tasks.find(task => task.id === retry.task.id) : undefined
              if (!current || JSON.stringify(current) !== JSON.stringify(retry.task)) { setError(opError('run', { code: 'E-TASK-CHANGED', message: 'Task changed after setup. Select the current task again.' })); return }
              setDependencyReview(false); setDependencyRetry(null); requestRun(current)
            }).catch(cause => setError(opError('run', cause)))
          }}>Review and retry original task</button>}
        </div>
      </div></div>}
      {pendingShellTask !== null && (
        <div
          className="code-dialog-overlay"
          role="presentation"
          onKeyDown={(event) => {
            if (event.key === 'Escape') closeShellReview()
          }}
        >
          <div className="code-dialog code-task-shell-dialog" role="dialog" aria-modal="true" aria-label={text.codeTaskShellReviewTitle}>
            <h2 className="code-dialog-title"><ShieldAlert size={14} /> {text.codeTaskShellReviewTitle}</h2>
            <p className="code-dialog-body">
              {text.codeTaskShellReviewBody.replace('{shell}', shellName)}
            </p>
            <div className="code-task-shell-commands">
              {pendingShellCommands.map((entry) => (
                <div key={entry.taskId} className="code-task-shell-command">
                  <span className="code-task-shell-label">{entry.label}</span>
                  <code>{entry.command}</code>
                </div>
              ))}
            </div>
            <div className="code-dialog-actions">
              <button className="code-text-button" autoFocus onClick={closeShellReview}>
                {text.codeTaskShellReviewCancel}
              </button>
              <button
                className="code-primary-button"
                disabled={busy !== null}
                onClick={() => {
                  const task = pendingShellTask
                  closeShellReview()
                  void runTask(task, true)
                }}
              >
                <Play size={12} /> {text.codeTaskShellReviewRun}
              </button>
            </div>
          </div>
        </div>
      )}
      {pendingNetworkTask !== null && (
        <div
          className="code-dialog-overlay"
          role="presentation"
          onKeyDown={(event) => {
            if (event.key === 'Escape') closeNetworkReview()
          }}
        >
          <div className="code-dialog code-task-shell-dialog code-build-review" role="dialog" aria-modal="true" aria-label="Approve package resolution">
            <h2 className="code-dialog-title"><ShieldAlert size={14} /> Approve package resolution</h2>
            {pendingNetworkTask.id.startsWith('nuget:controls:')&&<p>This edits {[pendingNetworkTask.cwd,pendingNetworkTask.argv[2]?.slice(2)].filter(Boolean).join('/')} and restores packages from NuGet.org. Project targets may execute. Only continue in a project you trust.</p>}
            <p className="code-dialog-body">
              <code>{pendingNetworkTask.commandPreview}</code> may contact package registries and download dependencies. SXCLAW does not start this automatically. No download has occurred yet.
            </p>
            {pendingNetworkTask.id.startsWith('dotnet:watch:') && <p className="code-dialog-body">{text.codeWatchHint}</p>}
            {pendingNetworkTask.id.startsWith('compiler:plan:') && <strong>{text.codePlanOrder} · {summaries.get(pendingNetworkTask.id)?.ordered.length}</strong>}
            <div className="code-task-shell-commands" tabIndex={0} role="region" aria-label={text.codePlanOrder}>
              {(summaries.get(pendingNetworkTask.id)?.ordered ?? [pendingNetworkTask]).map((item,i)=>(
                <div key={item.id} className="code-task-shell-command">
                  <span className="code-task-shell-label">{i+1}. {item.cwd || '.'}</span>
                  <code>{item.argv.map(arg=>/\s/u.test(arg)?JSON.stringify(arg):arg).join(' ')}</code>
                </div>
              ))}
            </div>
            <div className="code-dialog-actions">
              <button className="code-text-button" autoFocus onClick={closeNetworkReview}>Cancel</button>
              <button
                className="code-primary-button"
                disabled={busy !== null || (pendingNetworkTask.id.startsWith('nuget:controls:') && (hasUnsavedProject||addingPackage||!tasks.some(t=>t.id===pendingNetworkTask.id)))}
                onClick={() => {
                  const task = pendingNetworkTask
                  closeNetworkReview()
                  void runTask(task, false, true)
                }}
              >
                <Play size={12} /> Approve and run
              </button>
            </div>
          </div>
        </div>
      )}
      {errorRecord !== null && (
        <ErrorAnatomy
          key={`${errorRecord.what}\u0000${errorRecord.why}`}
          className="code-tree-error"
          error={errorRecord}
          chrome={errorChrome}
        />
      )}
      <SavedRunConfigDialog
        open={saveTask !== null}
        task={saveTask}
        text={text}
        onClose={() => setSaveTask(null)}
        onSaved={(config) => {
          setConfigs((previous) => [...previous, config].sort((a, b) => a.name.localeCompare(b.name)))
          setError(null)
        }}
      />
    </div>
  )
}
