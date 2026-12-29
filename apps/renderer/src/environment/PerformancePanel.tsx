/**
 * Performance & Storage panel (Environment → Performance).
 *
 * Every number is a real measurement: Electron process metrics from main, bounded
 * sizes of the app's own storage areas, the active task count, and the disposable
 * residue the app creates. Cleanup deletes ONLY downloaded archives and stale
 * installer work directories; the hint states what is kept.
 */

import { useCallback, useEffect, useState } from 'react'
import { Database, HardDrive, RefreshCw, Trash2, Zap } from 'lucide-react'
import type { SystemDiagnostics } from '@openassist/shared-contracts'
import type { en } from '../locales/en'
import { formatBytes } from '../components/format-bytes'
import { fill } from '../fill-template'

type LocalizedText = Record<keyof typeof en, string>

const AREA_LABEL: Record<SystemDiagnostics['storage'][number]['id'], keyof typeof en> = {
  logs: 'envAreaLogs',
  database: 'envAreaDatabase',
  toolchains: 'envAreaToolchains',
  artifacts: 'envAreaArtifacts',
  extensions: 'envAreaExtensions',
  blobs: 'envAreaBlobs',
  cache: 'envAreaCache',
  workspace: 'envAreaWorkspace'
}

export function PerformancePanel({ text }: { text: LocalizedText }): React.JSX.Element {
  const [snapshot, setSnapshot] = useState<SystemDiagnostics | null>(null)
  const [loading, setLoading] = useState(false)
  const [cleaning, setCleaning] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [cleaned, setCleaned] = useState<string | null>(null)

  const load = useCallback(async (): Promise<void> => {
    setLoading(true)
    try {
      const result = await window.desktopApi.system.diagnostics()
      if (result.ok) {
        setSnapshot(result.data)
        setError(null)
      } else {
        setError(result.error.message)
      }
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught))
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void load()
  }, [load])

  const cleanup = async (): Promise<void> => {
    setCleaning(true)
    setCleaned(null)
    try {
      const result = await window.desktopApi.system.cleanupDisposable()
      if (!result.ok) {
        setError(result.error.message)
        return
      }
      setCleaned(fill(text.sysCleaned, { bytes: formatBytes(result.data.removedBytes) }))
      await load()
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught))
    } finally {
      setCleaning(false)
    }
  }

  return (
    <div className="env-section env-perf" role="tabpanel" id="env-tabpanel-performance" aria-labelledby="env-tab-performance">
      <section className="env-block" aria-labelledby="env-perf-title">
        <header className="env-block-header">
          <div>
            <h3 id="env-perf-title">
              <Zap size={13} aria-hidden="true" /> {text.sysTitle}
            </h3>
            <p>{text.sysIntro}</p>
          </div>
          <button type="button" className="code-text-button" onClick={() => void load()} disabled={loading}>
            <RefreshCw size={12} className={loading ? 'setup-spin' : undefined} aria-hidden="true" />
            {loading ? text.sysRefreshing : text.sysRefresh}
          </button>
        </header>

        {error !== null && (
          <p className="code-languages-error" role="alert">{error}</p>
        )}

        {snapshot === null ? (
          <p className="code-languages-note" aria-busy="true">{text.sysRefreshing}</p>
        ) : (
          <>
            <div className="env-perf-cards">
              <div className="env-perf-card">
                <span>{text.sysMemory}</span>
                <strong>{formatBytes(snapshot.memory.workingSetBytes)}</strong>
              </div>
              <div className="env-perf-card">
                <span>{text.sysCpu}</span>
                <strong>{snapshot.memory.cpuPercent.toFixed(1)}%</strong>
              </div>
              <div className="env-perf-card">
                <span>{text.sysProcesses}</span>
                <strong>{snapshot.memory.processes.length}</strong>
              </div>
              <div className="env-perf-card">
                <span>{text.sysActiveTasks}</span>
                <strong>{snapshot.activeTasks}</strong>
              </div>
            </div>

            {snapshot.tools && <>
              <h4 className="env-perf-subtitle">Developer tools on PATH</h4>
              <div className="env-table-wrap">
                <table className="env-table env-perf-table">
                  <tbody>
                    <tr><th scope="row">Remote</th><td>{snapshot.tools.remote.join(' · ') || 'None detected'}</td></tr>
                    <tr><th scope="row">GPU profiling</th><td>{snapshot.tools.gpu.join(' · ') || 'None detected'}</td></tr>
                  </tbody>
                </table>
              </div>
              <p className="code-languages-note">Lists local tools only. Check the target connection or capture separately.</p>
            </>}
            {!!snapshot.builds?.length && <>
              <h4 className="env-perf-subtitle">Successful build tasks in this window</h4>
              <div className="env-table-wrap">
                <table className="env-table env-perf-table">
                  <thead><tr><th scope="col">Project type</th><th scope="col">Tasks</th><th scope="col">Median</th></tr></thead>
                  <tbody>{snapshot.builds.map(row => (
                    <tr key={row.key}><th scope="row">{row.key}</th><td>{row.count}</td>
                      <td>{row.medianMs == null ? '—' : row.medianMs.toLocaleString() + ' ms'}</td></tr>
                  ))}</tbody>
                </table>
              </div>
            </>}
            <h4 className="env-perf-subtitle">
              <HardDrive size={12} aria-hidden="true" /> {text.sysStorage}
            </h4>
            <div className="env-table-wrap">
              <table className="env-table env-perf-table">
                <thead>
                  <tr>
                    <th scope="col">{text.sysArea}</th>
                    <th scope="col">{text.sysSize}</th>
                    <th scope="col">{text.sysFiles}</th>
                  </tr>
                </thead>
                <tbody>
                  {snapshot.storage.map((area) => (
                    <tr key={area.id} title={area.path}>
                      <td>
                        <strong>{text[AREA_LABEL[area.id]]}</strong>
                        <small className="env-perf-path">{area.path}</small>
                      </td>
                      <td>
                        {formatBytes(area.bytes)}
                        {area.truncated && <small className="env-perf-truncated"> ≥</small>}
                      </td>
                      <td>{area.files}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {snapshot.storage.some((area) => area.truncated) && (
              <p className="code-languages-note">{text.sysTruncated}</p>
            )}

            <div className="env-perf-cleanup">
              <div>
                <h4 className="env-perf-subtitle">
                  <Database size={12} aria-hidden="true" /> {text.sysDisposable}
                </h4>
                <p className="code-languages-note">
                  {formatBytes(snapshot.disposable.bytes)} · {snapshot.disposable.files} {text.sysFiles}
                </p>
                <p className="code-languages-note">{text.sysCleanupHint}</p>
                {cleaned !== null && <p className="code-languages-note">{cleaned}</p>}
              </div>
              <button
                type="button"
                className="code-text-button"
                onClick={() => void cleanup()}
                disabled={cleaning || snapshot.disposable.files === 0}
              >
                <Trash2 size={12} aria-hidden="true" />
                {cleaning ? text.sysCleaning : text.sysCleanup}
              </button>
            </div>
          </>
        )}
      </section>
    </div>
  )
}
