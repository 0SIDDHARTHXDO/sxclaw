/**
 * The unified Installer popup — ONE beautiful surface for every download the app
 * makes through the provisioning engine (portable language toolchains, bundled
 * runtimes, catalog artifacts). It polls the REAL install jobs and shows what the
 * engine really knows: bytes done, bytes remaining, measured speed and ETA — and
 * says "unknown" where the total is unknown rather than inventing percentages.
 */
import { useEffect, useRef, useState } from 'react'
import { AlertTriangle, Check, Download, LoaderCircle, X } from 'lucide-react'
import type { en } from './locales/en'
import type { EnvInstallJob } from '@openassist/shared-contracts'

/** Explicit state → locale key map (no case-mangling lookups). */
const STATE_KEYS: Readonly<Record<EnvInstallJob['state'], keyof typeof en>> = {
  planned: 'installerStatePlanned',
  awaitingConsent: 'installerStateAwaitingConsent',
  downloading: 'installerStateDownloading',
  verifying: 'installerStateVerifying',
  extracting: 'installerStateExtracting',
  registering: 'installerStateRegistering',
  probing: 'installerStateProbing',
  ready: 'installerStateReady',
  cancelled: 'installerStateCancelled',
  denied: 'installerStateDenied',
  failed: 'installerStateFailed'
}
import { buildInstallerRows, formatBytes, formatDuration, isInstallActive, rememberSamples, type InstallerRow, type InstallerSample } from './installer-model'
import { useDialogFocus } from './useDialogFocus'

type LocalizedText = Record<keyof typeof en, string>

const POLL_MS = 600

export function InstallProgressPopup({ text, onClose }: { text: LocalizedText; onClose: () => void }): React.JSX.Element | null {
  const [rows, setRows] = useState<readonly InstallerRow[]>([])
  const [anyActive, setAnyActive] = useState(false)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const previousRef = useRef<ReadonlyMap<string, { bytes: number; at: number }>>(new Map())
  const dialogRef = useRef<HTMLDivElement | null>(null)
  useDialogFocus(true, onClose, dialogRef)

  useEffect(() => {
    let alive = true
    let pending = false
    const tick = (): void => {
      if (pending) return
      pending = true
      void window.desktopApi.env.installJobs().then((result) => {
        if (!alive) return
        if (!result.ok) { setError(result.error.message); return }
        setError(null)
        const now = result.data as readonly InstallerSample[]
        const at = Date.now()
        setRows(buildInstallerRows(now, previousRef.current, at))
        previousRef.current = rememberSamples(now, at)
        setAnyActive(now.some(isInstallActive))
      }).catch((cause: unknown) => { if (alive) setError(cause instanceof Error ? cause.message : String(cause)) })
        .finally(() => { pending = false; if (alive) setLoading(false) })
    }
    tick()
    const timer = window.setInterval(tick, POLL_MS)
    return () => { alive = false; window.clearInterval(timer) }
  }, [])

  const dismiss = (jobId: string): void => {
    void window.desktopApi.env.cancelInstall({ jobId }).then(result => {
      if (!result.ok) setError(result.error.message)
    }).catch((cause: unknown) => setError(cause instanceof Error ? cause.message : String(cause)))
  }

  if (rows.length === 0) {
    return (
      <div className="installer-backdrop" role="presentation">
        <section ref={dialogRef} tabIndex={-1} className="installer-dialog" role="dialog" aria-modal="true" aria-labelledby="installer-title">
          <header className="installer-head">
            <h2 id="installer-title"><Download size={16} aria-hidden /> {text.installerTitle}</h2>
            <button type="button" className="installer-close" onClick={onClose} aria-label={text.dismiss}><X size={15} /></button>
          </header>
          {error !== null ? <p className="installer-error" role="alert">{text.installerReadFailed}: {error}</p>
            : <p className="installer-empty" role="status">{loading ? text.installerLoading : text.installerNothingRunning}</p>}
        </section>
      </div>
    )
  }

  return (
    <div className="installer-backdrop" role="presentation">
      <section ref={dialogRef} tabIndex={-1} className="installer-dialog" role="dialog" aria-modal="true" aria-labelledby="installer-title">
        <header className="installer-head">
          <h2 id="installer-title"><Download size={16} aria-hidden /> {text.installerTitle}</h2>
          <button type="button" className="installer-close" onClick={onClose} aria-label={text.dismiss}><X size={15} /></button>
        </header>
        {error !== null && <p className="installer-error" role="alert">{text.installerReadFailed}: {error}</p>}
        <ul className="installer-list">
          {rows.map((row) => {
            const indeterminate = row.totalBytes === null
            const fraction = row.totalBytes !== null && row.totalBytes > 0 ? Math.min(1, row.bytes / row.totalBytes) : 0
            const failed = row.state === 'failed'
            const done = row.state === 'ready'
            return (
              <li key={row.id} className="installer-row" data-state={row.state}>
                <div className="installer-row-head">
                  <strong className="installer-target">{row.target}</strong>
                  <span className="installer-state">
                    {done ? <Check size={12} aria-hidden /> : failed ? <AlertTriangle size={12} aria-hidden /> : !indeterminate && isInstallActive(row) ? <LoaderCircle size={12} className="spin" aria-hidden /> : null}
                    {text[STATE_KEYS[row.state]]}
                  </span>
                </div>
                <div className="installer-bar" role="progressbar"
                  aria-label={row.target}
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-valuenow={indeterminate ? undefined : Math.round(fraction * 100)}>
                  <span className="installer-bar-fill" data-indeterminate={indeterminate || undefined} style={indeterminate ? undefined : { width: `${Math.round(fraction * 100)}%` }} />
                </div>
                <div className="installer-metrics">
                  <span>{formatBytes(row.bytes)}{row.totalBytes !== null ? ` / ${formatBytes(row.totalBytes)}` : ''}</span>
                  {row.remainingBytes !== null && row.totalBytes !== null && !done && !failed ? <span>· {text.installerRemaining}: {formatBytes(row.remainingBytes)}</span> : null}
                  {row.bytesPerSecond !== null && isInstallActive(row) ? <span>· {formatBytes(row.bytesPerSecond)}/{text.installerPerSecond}</span> : null}
                  {row.etaSeconds !== null && isInstallActive(row) ? <span>· {text.installerEta}: {formatDuration(row.etaSeconds)}</span> : null}
                </div>
                {failed && row.errorMessage !== null && (
                  <p className="installer-error" role="alert">{row.errorCode !== null ? `${row.errorCode}: ` : ''}{row.errorMessage}</p>
                )}
                {isInstallActive(row) && (
                  <div className="installer-row-actions">
                    <button type="button" onClick={() => dismiss(row.id)}>{text.installerCancel}</button>
                  </div>
                )}
              </li>
            )
          })}
        </ul>
        <footer className="installer-foot">
          <span>{anyActive ? text.installerActiveHint : text.installerIdleHint}</span>
          <button type="button" className="installer-close-foot" onClick={onClose}>{text.installerHide}</button>
        </footer>
      </section>
    </div>
  )
}
