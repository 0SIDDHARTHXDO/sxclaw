import { ProjectRepair } from './ProjectRepair'
import { NativeSelect } from "../primitives/Select"
/**
 * Build panel (Master PRD §17.1 UX-07). Consumes ONLY the scheduler's real state stream:
 * per-node queued/running/passed/failed/blocked/cancelled, exit codes, captured output and
 * the cycle refusal. Nothing here simulates progress.
 */

import { Hammer, Play, RefreshCw, Square } from 'lucide-react'
import { buildSelection, type CodeProjectGraph } from '@openassist/shared-contracts'
import { useCallback, useEffect, useMemo, useState } from 'react'
import type { BuildArtifactProject, BuildProfileContract, BuildRun, BuildRunNode } from '@openassist/shared-contracts'
import type { en } from '../locales/en'
import { useCodeStore } from './code-store'
import { useAIActionStore } from './ai-action-store'
import { firstBuildLocation } from './build-location'

type LocalizedText = Record<keyof typeof en, string>

const nodeTone = (state: BuildRunNode['state']): string =>
  state === 'passed' ? 'verified' : state === 'failed' ? 'danger' : state === 'blocked' || state === 'cancelled' ? 'warning' : state === 'running' ? 'user' : 'idle'

export function CodeBuildPanel({ text }: { text: LocalizedText }): React.JSX.Element {
  const [run, setRun] = useState<BuildRun | null>(null)
  const [history, setHistory] = useState<readonly BuildRun[]>([])
  // Scope is deliberately not persisted across workspaces.
  const workspace = useCodeStore(state => state.workspace?.path)
  const [scope, setScope] = useState('')
  const [includeDependents, setIncludeDependents] = useState(false)
  const [graph, setGraph] = useState<CodeProjectGraph | null>(null)
  const [revision, refresh] = useState(0)
  useEffect(() => {
    let disposed = false
    setGraph(null)
    setScope('')
    setIncludeDependents(false)
    if (workspace) void window.desktopApi.codefs.detectProjects().then(result => {
      if (disposed) return
      if (result.ok) setGraph(result.data.graph)
      else setError(result.error.message)
    }).catch(() => { if (!disposed) setError('Could not load the project list. Refresh to retry.') })
    return () => { disposed = true }
  }, [workspace, revision])
  const selection = graph && scope ? {project:scope, includeDependents,
    expected:buildSelection(graph.nodes, scope, includeDependents)} : undefined
  const [configuration, setConfiguration] = useState<'debug' | 'release'>(() => {
    try {
      return window.localStorage.getItem('sxclaw.build.configuration') === 'release' ? 'release' : 'debug'
    } catch {
      return 'debug'
    }
  })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [expanded, setExpanded] = useState<string | null>(null)
  const [profile, setProfile] = useState<BuildProfileContract | null>(null)
  const [target, setTarget] = useState('')
  const [profileError, setProfileError] = useState<string | null>(null)
  const [artifacts, setArtifacts] = useState<readonly BuildArtifactProject[]>([])
  const [artifactError, setArtifactError] = useState<string | null>(null)
  const [signing, setSigning] = useState<Readonly<Record<string, { state: string; reason: string | null }>>>({})
  const [envName, setEnvName] = useState('')
  const [envRef, setEnvRef] = useState('')
  const [envStatuses, setEnvStatuses] = useState<Readonly<Record<string, 'available' | 'missing' | 'invalid'>>>({})
  const [envError, setEnvError] = useState<string | null>(null)
  const [viewing, setViewing] = useState<BuildRun | null>(null)
  const openFile = useCodeStore((state) => state.openFile)

  useEffect(() => {
    const refs = [...new Set(Object.values(profile?.envRefs ?? {}))]
    if (refs.length === 0) { setEnvStatuses({}); return }
    void window.desktopApi.signing.envStatus({ refs }).then((result) => { if (result.ok) setEnvStatuses(result.data.statuses) })
  }, [profile?.envRefs])

  const load = useCallback(async (): Promise<void> => {
    try {
      const result = await window.desktopApi.build.state()
      if (result.ok) {
        setRun(result.data.run)
        setHistory(result.data.history)
      } else setError(result.error.message)
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught))
    }
  }, [])

  useEffect(() => { void load() }, [load])
  useEffect(() => {
    void window.desktopApi.build.profile().then((result) => {
      if (!result.ok) return
      setProfile(result.data)
      setConfiguration(result.data.configuration)
      setTarget(result.data.target ?? '')
    })
  }, [])
  const refreshEnvStatuses = useCallback(async (envRefs: Readonly<Record<string, string>>): Promise<void> => {
    const refs = [...new Set(Object.values(envRefs))]
    if (refs.length === 0) { setEnvStatuses({}); return }
    const result = await window.desktopApi.signing.envStatus({ refs })
    if (result.ok) setEnvStatuses(result.data.statuses)
  }, [])

  const saveProfile = async (patch: Partial<BuildProfileContract>): Promise<void> => {
    const current = profile
    if (current === null) return
    const next: BuildProfileContract = { ...current, ...patch }
    const result = await window.desktopApi.build.saveProfile(next)
    if (result.ok) {
      setProfile(result.data)
      setConfiguration(result.data.configuration)
      setTarget(result.data.target ?? '')
      setProfileError(null)
      void refreshEnvStatuses(result.data.envRefs)
    } else setProfileError(`${result.error.code}: ${result.error.message}`)
  }
  useEffect(() => {
    try {
      window.localStorage.setItem('sxclaw.build.configuration', configuration)
    } catch {
      // A preference that cannot persist must not break the panel.
    }
  }, [configuration])
  useEffect(() => window.desktopApi.build.onEvent((next) => {
    setRun(next)
    if (next.state !== 'running') void load()
  }), [load])

  const start = async (requested = configuration): Promise<void> => {
    setBusy(true)
    setError(null)
    try {
      const result = await window.desktopApi.build.start({ configuration: requested, ...(selection ? {selection} : {}) })
      if (result.ok) { setViewing(null); setRun(result.data) }
      else setError(`${result.error.code}: ${result.error.message}`)
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught))
    } finally {
      setBusy(false)
      void load()
    }
  }

  const running = run?.state === 'running'
  const [cancelling, setCancelling] = useState(false)
  const cancel = async (): Promise<void> => {
    if (!running || cancelling) return
    setCancelling(true)
    try {
      const result = await window.desktopApi.build.cancel()
      if (!result.ok) setError(result.error.message)
      await load()
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught))
    } finally {
      setCancelling(false)
    }
  }
  const shown = viewing ?? run
  const nodes = useMemo(() => {
    if (shown === null) return []
    // Actual execution order: started nodes by start time; queued/blocked after them.
    return [...shown.nodes].sort((left, right) => {
      const leftAt = left.startedAt ?? Number.MAX_SAFE_INTEGER
      const rightAt = right.startedAt ?? Number.MAX_SAFE_INTEGER
      return leftAt - rightAt || left.label.localeCompare(right.label)
    })
  }, [shown])

  return (
    <div className="code-build">
      <div className="code-build-toolbar">
        <span className="code-build-title"><Hammer size={12} aria-hidden="true" /> {text.codeBuild}</span>
        {graph && graph.nodes.length > 1 && <label className="code-build-config">
          Scope
          <NativeSelect aria-label="Build scope" disabled={running || busy} value={scope}
            onChange={e => { setScope(e.target.value); setIncludeDependents(false) }}>
            <option value="">All projects</option>
            {graph.nodes.map(node => <option key={node.id} value={node.id}>{node.id === '.' ? node.name + ' (root)' : node.id}</option>)}
          </NativeSelect>
        </label>}
        <label className="code-build-config">
          {text.codeBuildConfiguration}
          <NativeSelect value={configuration} disabled={running || busy} onChange={(event) => { const next = event.target.value === 'release' ? 'release' : 'debug'; setConfiguration(next); void saveProfile({ configuration: next }) }}>
            <option value="debug">{text.codeBuildDebug}</option>
            <option value="release">{text.codeBuildRelease}</option>
          </NativeSelect>
        </label>
        <label className="code-build-config">
          {text.codeBuildTarget}
          <input
            className="code-build-target"
            value={target}
            disabled={running || busy}
            placeholder={text.codeBuildTargetHint}
            onChange={(event) => setTarget(event.target.value)}
            onBlur={() => { const trimmed = target.trim(); void saveProfile({ target: trimmed.length === 0 ? null : trimmed }) }}
          />
        </label>
        <button type="button" className="code-primary-button" disabled={running || busy} onClick={() => void start()}>
          <Play size={11} aria-hidden="true" /> {selection ? 'Build selection' : text.codeBuildAll}
        </button>
        <button type="button" className="code-secondary-button" disabled={!running || cancelling} aria-busy={cancelling} onClick={() => void cancel()}>
          <Square size={12} aria-hidden="true" /><span>{text.codeBuildCancel}</span>
        </button>
        <button type="button" className="code-secondary-button" aria-label="Refresh build scope" title="Refresh project list and reset scope"
          disabled={busy || running} onClick={() => { setError(null); refresh(n => n + 1) }}><RefreshCw size={13} /></button>
      </div>
      {selection && <div className="code-scope-summary">
        <label><input type="checkbox" checked={includeDependents} disabled={running || busy}
          onChange={event => setIncludeDependents(event.target.checked)} /> Include dependents</label>
        <details><summary>{selection.expected.length} of {graph?.nodes.length} projects · dependencies included</summary>
          <ul>{selection.expected.map(id => <li key={id}>{id === '.' ? 'Workspace root' : id}</li>)}</ul>
        </details>
      </div>}

      {run !== null && (run.state === 'failed' || run.state === 'cancelled') && (
        <div className="code-build-ai" role="group" aria-label={text.codeAIActions}>
          <button type="button" className="code-secondary-button" onClick={() => void useAIActionStore.getState().prepare('explain-error', null)}>
            {text.codeAIExplainError}
          </button>
          <button type="button" className="code-secondary-button" onClick={() => void useAIActionStore.getState().prepare('fix-build', null)}>
            {text.codeAIFixBuildFailure}
          </button>
        </div>
      )}
      {error !== null && <p className="code-build-error" role="alert">{error}</p>}
      {profileError !== null && <p className="code-build-error" role="alert">{profileError}</p>}
      {profile !== null && (
        <div className="code-build-env">
          <span className="code-section-label">{text.codeBuildEnvRefs}</span>
          <p className="code-build-env-hint">{text.codeBuildEnvHint}</p>
          {Object.keys(profile.envRefs).length > 0 && (
            <ul className="code-build-env-list">
              {Object.entries(profile.envRefs).map(([name, reference]) => (
                <li key={name}>
                  <code>{name}</code>
                  <span className="code-build-env-ref">{reference}</span>
                  <span className="code-build-env-state" data-state={envStatuses[reference] ?? 'missing'}>
                    {envStatuses[reference] === 'available'
                      ? text.codeBuildEnvAvailable
                      : envStatuses[reference] === 'invalid'
                        ? text.codeBuildEnvInvalid
                        : text.codeBuildEnvMissing}
                  </span>
                  <button
                    type="button"
                    disabled={running || busy}
                    onClick={() => {
                      const envRefs = { ...profile.envRefs }
                      delete envRefs[name]
                      void saveProfile({ envRefs })
                    }}
                  >
                    {text.codeBuildEnvRemove}
                  </button>
                </li>
              ))}
            </ul>
          )}
          <div className="code-build-env-add">
            <input aria-label={text.codeBuildEnvName} placeholder={text.codeBuildEnvName} value={envName} maxLength={64} onChange={(event) => setEnvName(event.target.value)} />
            <input aria-label={text.codeBuildEnvRef} placeholder={text.codeBuildEnvRef} value={envRef} maxLength={128} onChange={(event) => setEnvRef(event.target.value)} />
            <button
              type="button"
              disabled={running || busy}
              onClick={() => {
                setEnvError(null)
                if (!/^[A-Za-z_][A-Za-z0-9_]{0,63}$/u.test(envName)) { setEnvError(text.codeBuildEnvInvalidName); return }
                if (!/^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$/u.test(envRef)) { setEnvError(text.codeBuildEnvInvalidRef); return }
                void saveProfile({ envRefs: { ...profile.envRefs, [envName]: envRef } })
                setEnvName('')
                setEnvRef('')
              }}
            >
              {text.codeBuildEnvAdd}
            </button>
          </div>
          {envError !== null && <p className="code-build-error" role="alert">{envError}</p>}
        </div>
      )}
      {shown !== null && shown.cycle !== null && (
        <p className="code-build-error" role="alert">
          <strong>{text.codeBuildCycle}:</strong> {shown.cycle.join(' → ')} — {shown.error ?? ''}
        </p>
      )}

      {shown === null ? (
        <p className="code-build-empty">{text.codeBuildEmpty}</p>
      ) : (
        <>
          <p className="code-build-summary" data-state={shown.state}>
            {text.codeBuildSummary
              .replace('{state}', shown.state)
              .replace('{passed}', String(shown.nodes.filter((node) => node.state === 'passed').length))
              .replace('{total}', String(shown.nodes.length))}
          </p>
          <ul className="code-build-nodes">
            {nodes.map((node, index) => {
              const location = firstBuildLocation(node.output)
              return (
                <li key={node.id} className="code-build-node" data-state={node.state} data-tone={nodeTone(node.state)}>
                  {node.state === 'failed' && !viewing && !running && <ProjectRepair key={shown.id + node.id} root={node.root} taskId={node.taskId ?? undefined} output={[node.error,node.output].join('\n')} retry={() => start(shown.configuration)} />}
                  <div className="code-build-node-head">
                    <span className="code-build-order">{index + 1}</span>
                    <strong>{node.label}</strong>
                    <span className="code-build-root">{node.root.length === 0 ? text.codeLanguagesRoot : node.root}</span>
                    <span className="code-build-state">{node.state}</span>
                    {node.exitCode !== null && <span className="code-build-exit">{text.codeBuildExit} {node.exitCode}</span>}
                    {node.durationMs !== null && <span className="code-build-duration">{node.durationMs} ms</span>}
                    {(node.output.length > 0 || node.error !== null) && (
                      <button type="button" className="code-build-toggle" onClick={() => setExpanded(expanded === node.id ? null : node.id)} aria-expanded={expanded === node.id}>
                        {expanded === node.id ? text.codeBuildHideOutput : text.codeBuildShowOutput}
                      </button>
                    )}
                    {location !== null && (
                      <button type="button" className="code-build-open" title={location.file} onClick={() => void openFile(location.file)}>
                        {text.codeBuildOpenFile}:{location.line}
                      </button>
                    )}
                  </div>
                  {node.note === 'nothing-to-build' && <p className="code-build-note">{text.codeBuildNothing}</p>}
                  {node.error !== null && <p className="code-build-note" role="alert">{node.error}</p>}
                  {node.dependencies.length > 0 && <p className="code-build-deps">{text.codeBuildAfter}: {node.dependencies.join(', ')}</p>}
                  {expanded === node.id && (
                    <>
                      {profile !== null && (
                        <input
                          className="code-build-args"
                          defaultValue={(profile.args[node.id] ?? []).join(' ')}
                          placeholder={text.codeBuildArgs}
                          disabled={running || busy}
                          onBlur={(event) => {
                            const tokens = event.target.value.split(/\s+/u).filter((token) => token.length > 0)
                            const args = { ...profile.args }
                            if (tokens.length === 0) delete args[node.id]
                            else args[node.id] = tokens
                            void saveProfile({ args })
                          }}
                        />
                      )}
                      <pre className="code-build-output">{node.output.length > 0 ? node.output : text.codeBuildNoOutput}</pre>
                    </>
                  )}
                </li>
              )
            })}
          </ul>
        </>
      )}

      {run !== null && run.state !== 'running' && (
        <div className="code-build-artifacts">
          <button
            type="button"
            className="code-secondary-button"
            onClick={() => {
              void window.desktopApi.build.artifacts().then((result) => {
                if (result.ok) {
                  setArtifacts(result.data.projects)
                  setArtifactError(null)
                } else setArtifactError(`${result.error.code}: ${result.error.message}`)
              })
            }}
          >
            {text.codeBuildArtifacts}
          </button>
          {artifactError !== null && <p className="code-build-error" role="alert">{artifactError}</p>}
          {artifacts.length > 0 && (
            <ul className="code-build-artifact-list">
              {artifacts.map((project) => (
                <li key={project.projectId}>
                  <strong>{project.projectLabel}</strong>
                  {project.roots.length === 0 && <small>{text.codeBuildNoArtifacts}</small>}
                  {project.roots.map((root) => (
                    <div key={root.root} className="code-build-artifact-root" data-state={root.state}>
                      <code>{root.root}</code>
                      <span className="code-build-artifact-state">{root.state}</span>
                      {root.files.length === 0 && root.state !== 'discovered' && <small>{text.codeBuildNoArtifacts}</small>}
                      {root.files.length > 0 && (
                        <ul>
                          {root.files.map((file) => (
                            <li key={file.path}>
                              <span title={file.path}>{file.path}</span>
                              <small>{file.bytes} B</small>
                              <button type="button" onClick={() => void window.desktopApi.build.revealArtifact({ path: file.path })}>
                                {text.codeBuildReveal}
                              </button>
                            <button
                              type="button"
                              onClick={() => void window.desktopApi.signing.status({ path: file.path, credentialRef: null }).then((result) => {
                                setSigning((previous) => ({
                                  ...previous,
                                  [file.path]: result.ok
                                    ? { state: result.data.state, reason: result.data.reason ?? result.data.provider ?? null }
                                    : { state: 'error', reason: `${result.error.code}: ${result.error.message}` }
                                }))
                              })}
                            >
                              {text.codeBuildSigningState}
                            </button>
                            {signing[file.path] !== undefined && (
                              <small className="code-build-signing" data-state={signing[file.path]!.state}>
                                {signing[file.path]!.state}
                                {signing[file.path]!.reason !== null ? ` — ${signing[file.path]!.reason}` : ''}
                              </small>
                            )}
                            </li>
                          ))}
                        </ul>
                      )}
                      {root.error !== null && <small>{root.error}</small>}
                    </div>
                  ))}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      {history.length > 0 && (
        <div className="code-build-history">
          <span className="code-section-label">{text.codeBuildHistory}</span>
          <ul>
            {history.slice(0, 8).map((entry) => (
              <li key={entry.id}>
                <button type="button" data-active={shown?.id === entry.id} onClick={() => setViewing(entry)}>
                  <span>{new Date(entry.startedAt).toLocaleTimeString()}</span>
                  <span>{entry.configuration}</span>
                  <span data-state={entry.state}>{entry.state}</span>
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  )
}
