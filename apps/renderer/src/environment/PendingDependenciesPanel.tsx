import { useCallback, useEffect, useRef, useState } from 'react'
import { Download, RefreshCw } from 'lucide-react'
import type { ProjectPendingState } from '@openassist/shared-contracts'
import { useCodeStore } from '../code/code-store'
import { useShellStore } from '../store'
import { OPEN_PROJECT_SETUP_EVENT } from '../code/WorkspaceTrustFlow'
import { formatBytes } from '../components/format-bytes'
import './pending-dependencies.css'

export function PendingDependenciesPanel(): React.JSX.Element {
  const workspacePath = useCodeStore(state => state.workspace?.path ?? null)
  const [state, setState] = useState<ProjectPendingState | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const generation = useRef(0)
  const load = useCallback(async (): Promise<void> => {
    const request = ++generation.current
    if (workspacePath === null) { setState(null); return }
    setBusy(true); setError(null)
    try {
      const result = await window.desktopApi.projectSetup.pending({ workspacePath })
      if (request !== generation.current) return
      if (result.ok) setState(result.data)
      else setError(result.error.message)
    } catch { if (request === generation.current) setError('Pending dependencies could not be loaded.') }
    finally { if (request === generation.current) setBusy(false) }
  }, [workspacePath])
  useEffect(() => {
    setState(null)
    void load()
    const changed = (): void => { void load() }
    window.addEventListener('openassist:project-setup-changed', changed)
    return () => { generation.current++; window.removeEventListener('openassist:project-setup-changed', changed) }
  }, [load])
  const remove = async (entryId: string): Promise<void> => {
    if (workspacePath === null) return
    const request = ++generation.current
    setBusy(true); setError(null)
    try {
      const result = await window.desktopApi.projectSetup.removePending({ workspacePath, entryId })
      if (request !== generation.current) return
      if (result.ok) setState(result.data)
      else setError(result.error.message)
    } catch { if (request === generation.current) setError('The dependency could not be removed from the list.') }
    finally { if (request === generation.current) setBusy(false) }
  }
  const openReview = (): void => {
    useShellStore.getState().setPrimarySection('code')
    window.setTimeout(() => window.dispatchEvent(new Event(OPEN_PROJECT_SETUP_EVENT)), 0)
  }
  const pending = state?.dependencies.filter(row => row.status !== 'installed') ?? []
  return <section className="pending-dependencies" aria-labelledby="pending-dependencies-title">
    <header><div><h3 id="pending-dependencies-title">Pending Dependencies</h3><p>Deferred and unfinished project tools stay here across restarts. Install Now opens the source, licence and permission review.</p></div><button type="button" onClick={() => void load()} disabled={busy || workspacePath === null} aria-label="Refresh pending dependencies"><RefreshCw size={15} /></button></header>
    {workspacePath === null && <p>Open a project in Code to view its dependencies.</p>}
    {error && <p role="alert">{error}</p>}
    {busy && <p role="status">Loading dependency records…</p>}
    {!busy && workspacePath !== null && pending.length === 0 && <p>No pending dependencies have been recorded. This is not a project readiness check.</p>}
    {workspacePath !== null && <button type="button" onClick={openReview}><Download size={14} /> Set Up Project / Review dependencies</button>}
    <ul>{pending.map(row => <li key={row.entry.id} data-state={row.status}>
      <div className="pending-dependency-heading"><strong>{row.entry.label}{row.entry.version ? ` ${row.entry.version}` : ''}</strong><span>{row.status}</span></div>
      <p>{row.reason}</p>
      <small>{row.entry.tier ?? 'essential'} · {row.entry.sizeBytes === null ? 'Download size unknown' : formatBytes(row.entry.sizeBytes)}</small>
      {row.entry.affectedCapabilities?.length ? <small>Affects: {row.entry.affectedCapabilities.join(', ')}</small> : null}
      <div className="pending-dependency-actions"><button type="button" onClick={openReview}>Install Now — review</button><button type="button" disabled={busy || row.required} onClick={() => void remove(row.entry.id)} title={row.required ? 'Still required by this project; defer instead of removing.' : 'Remove the reminder only; installed files are not deleted.'}>Remove from pending</button></div>
    </li>)}</ul>
    {state && state.history.length > 0 && <details><summary>Recent setup history ({state.history.length})</summary><ul>{state.history.map(plan => <li key={plan.id}><time>{new Date(plan.createdAt).toLocaleString()}</time> · {plan.state}<small>{plan.entries.filter(entry => entry.state === 'ready').length} of {plan.entries.length} tool entries verified in that review</small></li>)}</ul></details>}
  </section>
}
