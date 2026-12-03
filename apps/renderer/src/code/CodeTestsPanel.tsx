import { NativeSelect } from "../primitives/Select"
/**
 * Test Explorer (Master PRD TST-001/002) — suites paired with the REAL managed tasks that
 * run them. Discovery is files + detected projects + the task service's own list; no test
 * case is invented. A suite with no runner task says so, and a runner with no discovered
 * files says THAT instead of implying a pass.
 */

import { FlaskConical, Play } from 'lucide-react'
import { useCallback, useEffect, useMemo, useState } from 'react'
import type { CodeTaskRun, CodeTestSuite, TestRunContract } from '@openassist/shared-contracts'
import { parseTestOutput, summarizeParsed } from '@openassist/shared-contracts'
import { firstBuildLocation } from './build-location'
import type { en } from '../locales/en'
import { useCodeStore } from './code-store'
import { CtestExplorer } from './CtestExplorer'
import { taskRunReason } from './taskRunPresentation'

type LocalizedText = Record<keyof typeof en, string>

const summarizeRun = (run: CodeTaskRun, text: LocalizedText): string => {
  const reason = taskRunReason(run, text)
  if (run.state === 'running') return text.codeTestsRunning
  if (run.state === 'queued') return text.codeTestsQueued
  if (run.state === 'passed') return text.codeTestsPassed
  if (run.state === 'stopped') return text.codeTestsStopped
  return reason ?? `${text.codeTestsFailed}${run.exitCode === null ? '' : ` · exit ${String(run.exitCode)}`}`
}

export function CodeTestsPanel({ text }: { text: LocalizedText }): React.JSX.Element {
  const treeVersion = useCodeStore((state) => state.treeVersion)
  const [suites, setSuites] = useState<readonly CodeTestSuite[]>([])
  const [suitesLoaded, setSuitesLoaded] = useState(false)
  const [ctestAvailability, setCtestAvailability] = useState<'none' | 'unavailable' | 'ready'>('none')
  const [runs, setRuns] = useState<readonly CodeTaskRun[]>([])
  const [outputByRun, setOutputByRun] = useState<Readonly<Record<string, string>>>({})
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [expanded, setExpanded] = useState<string | null>(null)
  const [run, setRun] = useState<TestRunContract | null>(null)
  const [runHistory, setRunHistory] = useState<readonly TestRunContract[]>([])
  const [runBusy, setRunBusy] = useState(false)
  const [runError, setRunError] = useState<string | null>(null)
  const [policy, setPolicy] = useState(2)

  const onCtestAvailabilityChange = useCallback((availability: 'none' | 'unavailable' | 'ready'): void => { setCtestAvailability(availability) }, [])

  const load = useCallback(async (): Promise<void> => {
    setSuitesLoaded(false)
    try {
      const result = await window.desktopApi.codetests.suites()
      if (result.ok) {
        setSuites(result.data.suites)
        setError(null)
      } else {
        setError(result.error.message)
      }
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught))
    } finally {
      // Run All must not be offered against a list that has not been read yet:
      // that would start an empty plan and render no rows.
      setSuitesLoaded(true)
    }
  }, [])

  useEffect(() => {
    void load()
  }, [load, treeVersion])

  useEffect(() => {
    void window.desktopApi.tests.concurrency().then((result) => { if (result.ok) setPolicy(result.data.concurrency) })
  }, [])
  useEffect(() => {
    void window.desktopApi.tests.state().then((result) => {
      if (result.ok) { setRun(result.data.run); setRunHistory(result.data.history) }
    })
    return window.desktopApi.tests.onEvent((next) => {
      setRun(next)
      if (next.state !== 'running') void window.desktopApi.tests.state().then((result) => { if (result.ok) setRunHistory(result.data.history) })
    })
  }, [])

  const runningCount = run?.suites.filter((suite) => suite.state === 'running').length ?? 0
  const queuedCount = run?.suites.filter((suite) => suite.state === 'queued' || suite.state === 'pending').length ?? 0

  const startRun = async (suiteIds: string[] | null): Promise<void> => {
    setRunBusy(true)
    setRunError(null)
    try {
      const result = await window.desktopApi.tests.start({ suiteIds })
      if (result.ok) setRun(result.data)
      else setRunError(`${result.error.code}: ${result.error.message}`)
    } catch (caught) {
      setRunError(caught instanceof Error ? caught.message : String(caught))
    } finally {
      setRunBusy(false)
    }
  }

  useEffect(() => {
    void window.desktopApi.codetasks.getState().then((result) => {
      if (result.ok) setRuns(result.data.runs)
    })
  }, [])

  useEffect(() => {
    return window.desktopApi.codetasks.onEvent((event) => {
      if (event.type === 'output') {
        setOutputByRun((previous) => {
          const next = (previous[event.runId] ?? '') + event.chunk
          return { ...previous, [event.runId]: next.length > 20_000 ? next.slice(-20_000) : next }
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
    })
  }, [])

  const latestByTask = useMemo(() => {
    const map = new Map<string, CodeTaskRun>()
    for (const run of runs) if (!map.has(run.taskId)) map.set(run.taskId, run)
    return map
  }, [runs])

  // When the real CTest Explorer is ready, its case rows supersede the old suite-level
  // row. If CTest metadata/tooling is unavailable, the existing suite runner remains
  // visible rather than disappearing.
  const visibleSuites = useMemo(
    () => ctestAvailability === 'ready'
      ? suites.filter((suite) => !(suite.commandPreview?.trim().toLowerCase().startsWith('ctest ') ?? false))
      : suites,
    [ctestAvailability, suites]
  )

  const runSuite = async (suite: CodeTestSuite): Promise<void> => {
    if (suite.taskId === null || busy !== null) return
    setBusy(suite.id)
    setError(null)
    try {
      const result = await window.desktopApi.codetasks.run({ taskId: suite.taskId })
      if (!result.ok) setError(`${result.error.code}: ${result.error.message}`)
      else setExpanded(suite.id)
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught))
    } finally {
      setBusy(null)
    }
  }

  return (
    <div className="code-tests">
      <CtestExplorer text={text} onAvailabilityChange={onCtestAvailabilityChange} />
      <p className="code-tests-intro">{text.codeTestsIntro}</p>
      <div className="code-tests-toolbar">
        <button
          type="button"
          className="code-primary-button"
          disabled={runBusy || run?.state === 'running' || !suitesLoaded || visibleSuites.length === 0}
          onClick={() => void startRun(visibleSuites.map((suite) => suite.id))}
        >
          {text.codeTestsRunAll}
        </button>
        <button type="button" className="code-secondary-button" disabled={run?.state !== 'running'} onClick={() => void window.desktopApi.tests.cancel()}>
          {text.codeTestsCancelAll}
        </button>
        <label className="code-tests-concurrency">
          {text.codeTestsConcurrency}
          <NativeSelect
            value={policy}
            onChange={(event) => {
              const next = Number(event.target.value)
              setPolicy(next)
              void window.desktopApi.tests.setConcurrency({ concurrency: next })
            }}
          >
            <option value={1}>1</option>
            <option value={2}>2</option>
            <option value={3}>3</option>
            <option value={4}>4</option>
          </NativeSelect>
        </label>
        <span className="code-tests-counts">
          {text.codeTestsRunningQueued.replace('{running}', String(runningCount)).replace('{queued}', String(queuedCount))}
          {run !== null ? ` · limit ${run.concurrency}` : ''}
        </span>
        {run !== null && (
          <span className="code-tests-overall" data-state={run.state}>
            {text.codeTestsOverall
              .replace('{state}', run.state)
              .replace('{done}', String(run.suites.filter((suite) => ['passed', 'failed', 'blocked', 'cancelled', 'skipped', 'unsupported'].includes(suite.state)).length))
              .replace('{total}', String(run.suites.length))}
          </span>
        )}
      </div>
      {runError !== null && <p className="code-tests-error" role="alert">{runError}</p>}
      {run !== null && (
        <ul className="code-test-run-suites">
          {run.suites.map((suiteRun) => {
            const location = firstBuildLocation(suiteRun.output)
            return (
              <li key={suiteRun.id} data-state={suiteRun.state} data-suite-id={suiteRun.id} data-root={suiteRun.root}>
                <div className="code-test-suite-head">
                  <strong>{suiteRun.label}</strong>
                  <span className="code-test-suite-meta">
                    {suiteRun.projectKind} · {suiteRun.root.length === 0 ? text.codeLanguagesRoot : suiteRun.root}
                  </span>
                  <span className="code-test-suite-state">{suiteRun.state}</span>
                  {suiteRun.exitCode !== null && <span className="code-test-suite-meta">exit {suiteRun.exitCode}</span>}
                  {suiteRun.durationMs !== null && <span className="code-test-suite-meta">{suiteRun.durationMs} ms</span>}
                  {suiteRun.passed !== null && suiteRun.failed !== null && suiteRun.skipped !== null && (
                    <span className="code-test-suite-meta">{suiteRun.passed}/{suiteRun.failed}/{suiteRun.skipped}</span>
                  )}
                  {location !== null && (
                    <button type="button" className="code-test-files-toggle" onClick={() => void useCodeStore.getState().openFile(location.file)}>
                      {text.codeTestsOpenFile}:{location.line}
                    </button>
                  )}
                  {suiteRun.state === 'running' ? (
                    <button
                      type="button"
                      className="code-test-run"
                      onClick={() => {
                        void window.desktopApi.tests.cancelSuite({ suiteId: suiteRun.id })
                      }}
                    >
                      {text.codeTestsCancelSuite}
                    </button>
                  ) : (
                    <button type="button" className="code-test-run" disabled={runBusy || run.state === 'running'} onClick={() => void startRun([suiteRun.id])}>
                      {text.codeTestsRun}
                    </button>
                  )}
                  {suiteRun.runningTest !== null && <span className="code-test-suite-meta">{text.codeTestsRunningTest}: {suiteRun.runningTest}</span>}
                </div>
                {suiteRun.error !== null && <p className="code-test-note">{suiteRun.error}</p>}
                {suiteRun.output.length > 0 && <pre className="code-test-output">{suiteRun.output.slice(-8_000)}</pre>}
              </li>
            )
          })}
        </ul>
      )}
      {runHistory.length > 0 && (
        <p className="code-test-suite-meta">
          {text.codeTestsHistory}: {runHistory.slice(0, 5).map((entry) => `${new Date(entry.startedAt).toLocaleTimeString()} ${entry.state}`).join(' · ')}
        </p>
      )}
      {error !== null && <p className="code-tests-error" role="alert">{error}</p>}
      {visibleSuites.length === 0 && ctestAvailability === 'none' ? (
        <div className="code-tests-empty">
          <strong>{text.codeTestsEmpty}</strong>
          <p>{text.codeTestsEmptyHint}</p>
        </div>
      ) : (
        <ul className="code-tests-list" aria-label={text.codeTests}>
          {visibleSuites.map((suite) => {
            const run = suite.taskId === null ? undefined : latestByTask.get(suite.taskId)
            const running = run?.state === 'running' || run?.state === 'queued'
            const output = run === undefined ? '' : outputByRun[run.id] ?? ''
            const parsed = run === undefined ? null : parseTestOutput(output)
            const summary = parsed === null ? null : summarizeParsed(parsed)
            // A zero exit code does NOT outrank the runner's own cases: if any parsed case
            // failed, the suite is shown as failed even when the process said 0.
            const contradiction = run?.state === 'passed' && summary !== null && summary.failed > 0
            const shownState = contradiction ? 'failed' : run?.state ?? 'idle'
            return (
              <li key={suite.id} className="code-test-suite" data-state={shownState}>
                <div className="code-test-suite-head">
                  <FlaskConical size={12} aria-hidden="true" />
                  <strong>{suite.label}</strong>
                  <span className="code-test-suite-meta">
                    {suite.projectKind} · {suite.root.length === 0 ? text.codeLanguagesRoot : suite.root} · {suite.files.length}{' '}
                    {text.codeTestsFiles}
                  </span>
                  {run !== undefined && <span className="code-test-suite-state">{summarizeRun(run, text)}</span>}
                  <button
                    type="button"
                    className="code-test-run"
                    disabled={suite.taskId === null || busy !== null || running}
                    title={suite.taskId === null ? text.codeTestsNoTask : suite.commandPreview ?? undefined}
                    onClick={() => void runSuite(suite)}
                  >
                    <Play size={11} aria-hidden="true" />
                    {text.codeTestsRun}
                  </button>
                </div>
                {summary !== null && parsed !== null && parsed.format !== 'unknown' && (
                  <p className="code-test-cases-summary">
                    {text.codeTestsCases
                      .replace('{passed}', String(summary.passed))
                      .replace('{failed}', String(summary.failed))
                      .replace('{skipped}', String(summary.skipped))}
                  </p>
                )}
                {contradiction && (
                  <p className="code-test-note" role="alert">{text.codeTestsContradiction}</p>
                )}
                {run !== undefined && output.length > 0 && parsed?.format === 'unknown' && !running && (
                  <p className="code-test-note">{text.codeTestsUnknownFormat}</p>
                )}
                {suite.note === 'no-test-task' && <p className="code-test-note">{text.codeTestsNoTask}</p>}
                {suite.note === 'no-test-files' && <p className="code-test-note">{text.codeTestsNoFiles}</p>}
                {suite.files.length > 0 && (
                  <button
                    type="button"
                    className="code-test-files-toggle"
                    aria-expanded={expanded === suite.id}
                    onClick={() => setExpanded(expanded === suite.id ? null : suite.id)}
                  >
                    {expanded === suite.id ? text.codeTestsHideFiles : text.codeTestsShowFiles}
                  </button>
                )}
                {expanded === suite.id && (
                  <div className="code-test-files">
                    <ul>
                      {suite.files.map((file) => <li key={file}><code>{file}</code></li>)}
                    </ul>
                    {parsed !== null && parsed.format !== 'unknown' && parsed.results.length > 0 && (
                      <ul className="code-test-case-list" aria-label={text.codeTestsFailures}>
                        {parsed.results.map((result, index) => (
                          <li key={`${index}-${result.name}`} data-status={result.status}>
                            <span className="code-test-case-status">{result.status}</span>
                            <span className="code-test-case-name">{result.name}</span>
                            {result.detail !== null && <small>{result.detail}</small>}
                          </li>
                        ))}
                      </ul>
                    )}
                    {run !== undefined && (
                      <pre className="code-test-output">{outputByRun[run.id] ?? text.codeTestsNoOutputYet}</pre>
                    )}
                  </div>
                )}
              </li>
            )
          })}
        </ul>
      )}
    </div>
  )
}
