import { NativeSelect } from "../primitives/Select"
/**
 * C++ Test Explorer (Session V) — real CTest discovery, labels, source locations,
 * exact selected-test execution, per-test output and cancellation.
 *
 * The renderer never builds a CTest command. It sends a project and test ids from
 * the discovery it was shown; main revalidates the snapshot before launching.
 */

import { ChevronDown, ChevronRight, CircleStop, FlaskConical, Play, RefreshCw } from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { CtestCase, CtestCaseRun, CtestDiscovery, CtestRun } from '@openassist/shared-contracts'
import type { en } from '../locales/en'
import { useCodeStore } from './code-store'

type LocalizedText = Record<keyof typeof en, string>

const CASE_LABEL: Readonly<Record<CtestCaseRun['state'], string>> = {
  pending: 'pending',
  running: 'running',
  passed: 'passed',
  failed: 'failed',
  skipped: 'skipped',
  'not-run': 'not run',
  cancelled: 'cancelled',
  'timed-out': 'timed out'
}

const caseState = (test: CtestCase, result: CtestCaseRun | undefined): CtestCaseRun['state'] =>
  result?.state ?? (test.disabled ? 'skipped' : 'pending')

const isFailure = (state: CtestCaseRun['state']): boolean =>
  state === 'failed' || state === 'timed-out' || state === 'not-run'

const durationOf = (run: CtestRun): number | null =>
  run.finishedAt === null ? null : Math.max(0, run.finishedAt - run.startedAt)

export function CtestExplorer({ text, onAvailabilityChange }: {
  text: LocalizedText
  onAvailabilityChange?: (availability: 'none' | 'unavailable' | 'ready') => void
}): React.JSX.Element | null {
  const [projects, setProjects] = useState<readonly CtestDiscovery[]>([])
  const [selectedProject, setSelectedProject] = useState<string | null>(null)
  const [runs, setRuns] = useState<Readonly<Record<string, CtestRun>>>({})
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set())
  const [expanded, setExpanded] = useState<string | null>(null)
  const [filter, setFilter] = useState('')
  const [labelFilter, setLabelFilter] = useState('')
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [actionError, setActionError] = useState<string | null>(null)
  const workspacePath = useCodeStore((state) => state.workspace?.path ?? null)
  const loadGeneration = useRef(0)

  const load = useCallback(async (): Promise<void> => {
    const generation = ++loadGeneration.current
    setLoading(true)
    try {
      const result = await window.desktopApi.ctest.discover()
      if (generation !== loadGeneration.current) return
      if (result.ok) {
        setProjects(result.data.projects)
        setError(null)
      } else {
        setProjects([])
        setError(`${result.error.code}: ${result.error.message}`)
      }
    } catch (caught) {
      if (generation !== loadGeneration.current) return
      setError(caught instanceof Error ? caught.message : String(caught))
    } finally {
      if (generation === loadGeneration.current) setLoading(false)
    }
  }, [])

  useEffect(() => {
    // A workspace switch is a new CTest owner. Never carry the previous workspace's
    // tree or result rows into it, even for one render.
    setProjects([])
    setRuns({})
    setSelectedProject(null)
    void load()
  }, [load, workspacePath])
  useEffect(() => {
    onAvailabilityChange?.(
      projects.length === 0 ? 'none' : projects.some((project) => project.state === 'ready') ? 'ready' : 'unavailable'
    )
  }, [onAvailabilityChange, projects])

  useEffect(() => {
    void window.desktopApi.ctest.state().then((result) => {
      if (!result.ok) return
      setRuns(Object.fromEntries(result.data.runs.map((run) => [run.project, run])))
    })
    return window.desktopApi.ctest.onEvent((run) => {
      setRuns((previous) => ({ ...previous, [run.project]: run }))
    })
  }, [workspacePath])

  useEffect(() => {
    setSelectedProject((previous) => {
      if (previous !== null && projects.some((project) => project.project === previous)) return previous
      return projects.find((project) => project.state === 'ready')?.project ?? projects[0]?.project ?? null
    })
  }, [projects])

  const discovery = projects.find((project) => project.project === selectedProject) ?? null
  useEffect(() => {
    setSelected(new Set())
    setExpanded(null)
    setFilter('')
    setLabelFilter('')
    setActionError(null)
  }, [discovery?.project, discovery?.discoveredAt])

  const run = discovery === null ? undefined : runs[discovery.project]
  const running = Object.values(runs).some((entry) => entry.state === 'running')
  const resultById = useMemo(() => new Map((run?.cases ?? []).map((entry) => [entry.id, entry])), [run])
  const runnable = useMemo(() => (discovery?.tests ?? []).filter((test) => !test.disabled), [discovery])
  const failedIds = useMemo(() => (run?.cases ?? []).filter((entry) => isFailure(entry.state)).map((entry) => entry.id), [run])
  const visible = useMemo(() => {
    const needle = filter.trim().toLowerCase()
    return (discovery?.tests ?? []).filter((test) =>
      (labelFilter === '' || test.labels.includes(labelFilter)) &&
      (needle === '' || test.name.toLowerCase().includes(needle) || test.labels.some((label) => label.toLowerCase().includes(needle)))
    )
  }, [discovery, filter, labelFilter])

  const start = async (testIds: string[] | null): Promise<void> => {
    if (discovery === null || busy) return
    setBusy(true)
    setActionError(null)
    try {
      const result = await window.desktopApi.ctest.start({ project: discovery.project, testIds })
      if (result.ok) {
        setRuns((previous) => ({ ...previous, [result.data.project]: result.data }))
      } else {
        setActionError(`${result.error.code}: ${result.error.message}`)
        if (result.error.code === 'E-CTEST-STALE' || result.error.code === 'E-CTEST-UNKNOWN-TEST') await load()
      }
    } catch (caught) {
      setActionError(caught instanceof Error ? caught.message : String(caught))
    } finally {
      setBusy(false)
    }
  }

  const openSource = async (test: CtestCase): Promise<void> => {
    if (test.source === null) return
    const failure = await useCodeStore.getState().openFile(test.source.file)
    if (failure !== null) {
      setActionError(failure)
      return
    }
    await useCodeStore.getState().requestReveal(test.source.file, test.source.line, 1)
  }

  const toggle = (id: string): void => {
    setSelected((previous) => {
      const next = new Set(previous)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  if (loading && projects.length === 0) {
    return (
      <section className="code-ctest" aria-label={text.ctestTitle}>
        <div className="code-ctest-heading"><FlaskConical size={13} aria-hidden="true" /><strong>{text.ctestTitle}</strong></div>
        <p className="code-ctest-note">{text.ctestDiscovering}</p>
      </section>
    )
  }
  if (error !== null) {
    return (
      <section className="code-ctest" aria-label={text.ctestTitle}>
        <div className="code-ctest-heading">
          <FlaskConical size={13} aria-hidden="true" /><strong>{text.ctestTitle}</strong>
          <button type="button" className="code-ctest-action" onClick={() => void load()} disabled={loading}>
            <RefreshCw size={11} aria-hidden="true" />{text.ctestRefresh}
          </button>
        </div>
        <p className="code-ctest-error" role="alert">{error}</p>
      </section>
    )
  }
  if (projects.length === 0) return null
  if (discovery === null) return null

  const selectedIds = [...selected].filter((id) => runnable.some((test) => test.id === id))
  return (
    <section className="code-ctest" aria-label={text.ctestTitle}>
      <div className="code-ctest-heading">
        <FlaskConical size={13} aria-hidden="true" />
        <strong>{text.ctestTitle}</strong>
        {projects.length > 1 && (
          <label className="code-ctest-project">
            <span>{text.ctestProject}</span>
            <NativeSelect aria-label={text.ctestProject} value={discovery.project} onChange={(event) => setSelectedProject(event.target.value)}>
              {projects.map((project) => (
                <option key={project.project} value={project.project}>{project.projectName}{project.project === '' ? ' (root)' : ` · ${project.project}`}</option>
              ))}
            </NativeSelect>
          </label>
        )}
        <button type="button" className="code-ctest-action" onClick={() => void load()} disabled={loading || running}>
          <RefreshCw size={11} aria-hidden="true" />{text.ctestRefresh}
        </button>
      </div>
      <p className="code-ctest-intro">{text.ctestIntro}</p>
      <dl className="code-ctest-facts">
        <div><dt>{text.ctestConfigurePreset}</dt><dd>{discovery.configurePreset ?? '—'}</dd></div>
        <div><dt>{text.ctestTestPreset}</dt><dd>{discovery.testPreset ?? '—'}</dd></div>
        <div><dt>{text.ctestGenerator}</dt><dd>{discovery.generator ?? '—'}</dd></div>
        <div><dt>{text.ctestConfiguration}</dt><dd>{discovery.configuration ?? '—'}</dd></div>
        <div><dt>{text.ctestBuildDirectory}</dt><dd>{discovery.buildDirectory || '—'}</dd></div>
      </dl>
      {discovery.error !== null && <p className="code-ctest-error" role="alert">{discovery.state === 'not-configured' ? text.ctestNotConfigured : text.ctestUnavailable}{' '}{discovery.error}</p>}
      {discovery.notes.length > 0 && (
        <details className="code-ctest-notes">
          <summary>{text.ctestNotes}</summary>
          <ul>{discovery.notes.map((note) => <li key={note}>{note}</li>)}</ul>
        </details>
      )}
      {discovery.state !== 'ready' ? null : discovery.tests.length === 0 ? (
        <p className="code-ctest-note">{text.ctestNoTests}</p>
      ) : (
        <>
          <div className="code-ctest-toolbar">
            <button type="button" className="code-primary-button" disabled={busy || running || runnable.length === 0} onClick={() => void start(null)}>
              {text.ctestRunAll}
            </button>
            <button type="button" className="code-secondary-button" disabled={busy || running || selectedIds.length === 0} onClick={() => void start(selectedIds)}>
              {text.ctestRunSelected}
            </button>
            <button type="button" className="code-secondary-button" disabled={busy || running || failedIds.length === 0} onClick={() => void start(failedIds)}>
              {text.ctestRerunFailed}
            </button>
            <button type="button" className="code-secondary-button" disabled={!running} onClick={() => void window.desktopApi.ctest.cancel()}>
              <CircleStop size={11} aria-hidden="true" />{text.ctestStop}
            </button>
            <span className="code-ctest-selected">{text.ctestSelectedCount.replace('{selected}', String(selectedIds.length))}</span>
          </div>
          <div className="code-ctest-toolbar">
            <input
              type="search"
              className="code-ctest-filter"
              aria-label={text.ctestFilterPlaceholder}
              placeholder={text.ctestFilterPlaceholder}
              value={filter}
              onChange={(event) => setFilter(event.target.value)}
            />
            <label className="code-ctest-label-filter">
              <span>{text.ctestLabels}</span>
              <NativeSelect aria-label={text.ctestFilterLabel} value={labelFilter} onChange={(event) => setLabelFilter(event.target.value)}>
                <option value="">{text.ctestAllLabels}</option>
                {discovery.labels.map((label) => <option key={label.name} value={label.name}>{label.name} ({label.count})</option>)}
              </NativeSelect>
            </label>
            {run !== undefined && (
              <span className="code-ctest-progress" data-state={run.state}>
                {text.ctestOverall.replace('{state}', run.state).replace('{done}', String(run.completed)).replace('{total}', String(run.total))}
                {run.currentTest !== null ? ` · ${text.ctestCurrent.replace('{name}', run.currentTest)}` : ''}
                {run.finishedAt !== null ? ` · ${text.ctestLastRun.replace('{time}', new Date(run.finishedAt).toLocaleTimeString()).replace('{duration}', String(durationOf(run) ?? 0))}` : ''}
              </span>
            )}
          </div>
          {actionError !== null && <p className="code-ctest-error" role="alert">{actionError}</p>}
          {run?.error !== null && run?.error !== undefined && (
            <p className={run.state === 'cancelled' ? 'code-ctest-note' : 'code-ctest-error'} role={run.state === 'cancelled' ? undefined : 'alert'}>{run.error}</p>
          )}
          {run?.outputTruncated === true && <p className="code-ctest-note">{text.ctestTruncated}</p>}
          <ul className="code-ctest-tree" aria-label={text.ctestTitle}>
            {visible.map((test) => {
              const result = resultById.get(test.id)
              const state = caseState(test, result)
              const open = expanded === test.id
              return (
                <li key={test.id} className="code-ctest-case" data-state={state} data-test-id={test.id}>
                  <div className="code-ctest-case-row">
                    <input
                      type="checkbox"
                      aria-label={`${text.ctestSelected}: ${test.name}`}
                      checked={selected.has(test.id)}
                      disabled={test.disabled || running}
                      onChange={() => toggle(test.id)}
                    />
                    <span className="code-ctest-state" title={CASE_LABEL[state]}>{CASE_LABEL[state]}</span>
                    <strong className="code-ctest-name" title={test.name}>{test.name}</strong>
                    {test.labels.map((label) => <span key={label} className="code-ctest-label">{label}</span>)}
                    {test.source !== null && (
                      <button
                        type="button"
                        className="code-ctest-link"
                        aria-label={`${text.ctestOpenSource}: ${test.source.file}:${test.source.line}`}
                        onClick={() => void openSource(test)}
                      >
                        {test.source.file}:{test.source.line}
                      </button>
                    )}
                    {test.timeoutSeconds !== null && <span className="code-ctest-meta">{text.ctestTimeout.replace('{seconds}', String(test.timeoutSeconds))}</span>}
                    {result?.durationMs !== null && result?.durationMs !== undefined && <span className="code-ctest-meta">{result.durationMs} ms</span>}
                    {test.disabled && <span className="code-ctest-meta">{text.ctestDisabled}</span>}
                    <button
                      type="button"
                      className="code-ctest-run"
                      aria-label={`${text.ctestRun}: ${test.name}`}
                      disabled={test.disabled || running || busy}
                      onClick={() => void start([test.id])}
                    >
                      <Play size={10} aria-hidden="true" />{text.ctestRun}
                    </button>
                    {(result !== undefined || state === 'running') && (
                      <button type="button" className="code-ctest-expand" aria-label={open ? text.ctestHideOutput : text.ctestShowOutput} aria-expanded={open} onClick={() => setExpanded(open ? null : test.id)}>
                        {open ? <ChevronDown size={11} aria-hidden="true" /> : <ChevronRight size={11} aria-hidden="true" />}
                        {open ? text.ctestHideOutput : text.ctestShowOutput}
                      </button>
                    )}
                  </div>
                  {result?.failure !== null && result?.failure !== undefined && <p className="code-ctest-failure">{result.failure}</p>}
                  {open && (
                    <pre className="code-ctest-output">{result?.output !== undefined && result.output.length > 0 ? result.output : text.ctestNoOutput}</pre>
                  )}
                </li>
              )
            })}
          </ul>
          {visible.length === 0 && <p className="code-ctest-note">{text.ctestNoMatches}</p>}
        </>
      )}
    </section>
  )
}
