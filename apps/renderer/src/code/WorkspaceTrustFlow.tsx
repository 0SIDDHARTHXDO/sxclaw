import { AlertTriangle, Check, Download, LoaderCircle, PackageCheck, ShieldCheck } from 'lucide-react'
import { useCallback, useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import type { ProjectSetupPlan, ProjectSetupResult } from '../../../../packages/shared-contracts/src/project-setup'
import type { en } from '../locales/en'
import { useDialogFocus } from '../useDialogFocus'
import { formatBytes } from '../components/format-bytes'
import { setupFailureGuide } from './setupFailureGuide'

type LocalizedText = Record<keyof typeof en, string>
export const OPEN_PROJECT_SETUP_EVENT = 'openassist:project-setup'

/** Include transitive prerequisites for review. Unchecking a prerequisite also
 * removes its dependants. This never approves a download or a licence. */
export function setupSelection(entries: ProjectSetupPlan['entries'], selected: readonly string[], remove?: string): string[] {
  const ids = new Set<string>()
  const visit = (id: string) => {
    const row = entries.find(entry => entry.id === id)
    if (!row || row.action === 'manual' || row.state === 'ready' || ids.has(id)) return
    ids.add(id)
    row.dependencies.forEach(visit)
  }
  selected.forEach(visit)
  if (remove) {
    const removeTree = (id: string) => {
      if (!ids.delete(id)) return
      for (const row of entries) if (row.dependencies.includes(id)) removeTree(row.id)
    }
    removeTree(remove)
  }
  return entries.filter(entry => ids.has(entry.id)).map(entry => entry.id)
}
/** Fired when a tool run reports E-WORKSPACE-UNTRUSTED: open the trust step (never
 *  the dependencies review) so the user can accept the workspace right where the
 *  failure happened — chat, Computer section, IDE dock — without hunting for it. */
export const WORKSPACE_TRUST_REQUEST_EVENT = 'openassist:workspace-trust-request'
const trustDismissedKey = (path: string): string => `sxclaw.trustPrompt.dismissed.${path}`
const depsDismissedKey = (path: string): string => `sxclaw.depsPrompt.dismissed.${path}`

/** Internal keyed mount prevents late results, approvals and focus from crossing workspaces.
 *  `autoOpen` (default true) is the IDE's passive prompt-on-mount; hosts that only want the
 *  error-driven popup (`openassist:workspace-trust-request`) pass false and stay quiet. */
export function WorkspaceTrustFlow(props: { text: LocalizedText; workspacePath: string; autoOpen?: boolean; suspended?: boolean }): React.JSX.Element {
  return <WorkspaceTrustFlowForPath key={props.workspacePath} {...props} />
}
function WorkspaceTrustFlowForPath({ text, workspacePath, autoOpen = true, suspended = false }: { text: LocalizedText; workspacePath: string; autoOpen?: boolean; suspended?: boolean }): React.JSX.Element | null {
  const [step, setStep] = useState<'trust' | 'deps' | null>(null)
  const [plan, setPlan] = useState<ProjectSetupPlan | null>(null)
  const [selected, setSelected] = useState<readonly string[]>([])
  const [background, setBackground] = useState(true)
  const [licenses, setLicenses] = useState<readonly string[]>([])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const alive = useRef(true)
  const generation = useRef(0)
  const showingFailure = useRef(false)
  const runningPlan = useRef(false)
  runningPlan.current = plan?.state === 'running'
  const dialogRef = useRef<HTMLElement | null>(null)
  const close = useCallback((): void => {
    if (step === 'deps' && plan?.state === 'review') {
      const entryIds = plan.entries.filter(entry => entry.state !== 'ready').map(entry => entry.id)
      if (entryIds.length > 0) {
        // Mark the dismissal BEFORE deferring: re-staging the plan fires the review
        // event synchronously, and this session receipt is what stops it re-opening.
        localStorage.setItem(depsDismissedKey(workspacePath), '1')
        const request = ++generation.current
        setBusy(true)
        void window.desktopApi.projectSetup.defer({ planId: plan.id, entryIds, reason: 'Skipped for now; install later from Pending Dependencies.' }).then(result => {
          if (!alive.current || request !== generation.current) return
          if (!result.ok) { setError(result.error.message); return }
          window.dispatchEvent(new Event('openassist:project-setup-changed'))
          setStep(null)
        }).catch(() => { if (alive.current && request === generation.current) setError('Could not save deferred dependencies. Please retry.') }).finally(() => { if (alive.current && request === generation.current) setBusy(false) })
        return
      }
    }
    if (step === 'trust') sessionStorage.setItem(trustDismissedKey(workspacePath), '1')
    else localStorage.setItem(depsDismissedKey(workspacePath), '1')
    generation.current += 1
    setBusy(false)
    setStep(null)
  }, [step, workspacePath, plan])
  useDialogFocus(step !== null && !suspended, close, dialogRef)
  useEffect(() => { alive.current = true; return () => { alive.current = false; generation.current += 1 } }, [])

  const review = useCallback(async (): Promise<void> => {
    const request = ++generation.current
    setBusy(true); setError(null); setPlan(null); setSelected([]); setLicenses([])
    try {
      const result = await window.desktopApi.projectSetup.plan({ workspacePath })
      if (!alive.current || request !== generation.current) return
      if (!result.ok) { setError(result.error.message); return }
      setPlan(result.data)
    } catch (caught) {
      if (alive.current && request === generation.current) setError(caught instanceof Error ? caught.message : String(caught))
    } finally { if (alive.current && request === generation.current) setBusy(false) }
  }, [workspacePath])

  const readTrust = useCallback(async (force = false): Promise<void> => {
    const request = ++generation.current
    try {
      const result = await window.desktopApi.workspace.trustGet()
      if (!alive.current || request !== generation.current) return
      if (!result.ok) { setError(result.error.message); if (force) setStep('trust'); return }
      if (result.data.trust !== 'trusted') {
        if (force || sessionStorage.getItem(trustDismissedKey(workspacePath)) !== '1') setStep('trust')
      } else if (force && localStorage.getItem(depsDismissedKey(workspacePath)) !== '1') setStep('deps')
      else if (localStorage.getItem(depsDismissedKey(workspacePath)) !== '1') {
        const pending = await window.desktopApi.projectSetup.pending({ workspacePath })
        if (!alive.current || request !== generation.current) return
        if (pending.ok && pending.data.dependencies.some(row => row.status !== 'deferred' && row.entry.tier !== 'optional' && row.entry.action !== 'manual' && row.entry.state !== 'ready')) setStep('deps')
      }
    } catch (caught) { if (alive.current && request === generation.current) setError(caught instanceof Error ? caught.message : String(caught)) }
  }, [workspacePath])
  useEffect(() => {
    // The IDE's passive prompt-on-mount; a shell-level host (autoOpen=false) stays
    // quiet here and only opens through the trust-request event below.
    if (autoOpen) void readTrust()
    const reopen = (): void => {
      showingFailure.current = false
      if (runningPlan.current) { setStep('deps'); return }
      localStorage.removeItem(depsDismissedKey(workspacePath)); void readTrust(true) }
    const onTrustRequest = (): void => {
      // A tool just failed with E-WORKSPACE-UNTRUSTED: open the trust step only if
      // the workspace is still untrusted (never the dependencies review), even if the
      // user dismissed the passive prompt earlier this session — this is an explicit
      // failure the user must resolve.
      void window.desktopApi.workspace.trustGet().then((result) => {
        if (alive.current && result.ok && result.data.trust !== 'trusted') setStep('trust')
      }).catch(() => undefined)
    }
    window.addEventListener(OPEN_PROJECT_SETUP_EVENT, reopen)
    window.addEventListener(WORKSPACE_TRUST_REQUEST_EVENT, onTrustRequest)
    // Background "a review was staged" pushes must not re-open a disclosure the
    // user already dismissed this session; the explicit review request above still
    // always opens. This is what stops the setup nag-loop on workspaces whose plan
    // cannot be auto-resolved.
    const onStagedReview = (): void => {
      if (localStorage.getItem(depsDismissedKey(workspacePath)) === '1') return
      void readTrust(true)
    }
    const offReview = window.desktopApi.projectSetup.onOpenReview?.(onStagedReview)
    // Trust flipping to trusted auto-raises the dependency review ONCE — but a
    // dismissal the user already made this session is respected, otherwise every
    // project-setup state change would re-open the disclosure forever for a
    // workspace whose plan cannot be auto-resolved.
    const onTrustChanged = (): void => {
      if (localStorage.getItem(depsDismissedKey(workspacePath)) === '1') return
      void readTrust(true)
    }
    window.addEventListener('openassist:workspace-trust-changed', onTrustChanged)
    return () => {
      offReview?.()
      window.removeEventListener(OPEN_PROJECT_SETUP_EVENT, reopen)
      window.removeEventListener(WORKSPACE_TRUST_REQUEST_EVENT, onTrustRequest)
      window.removeEventListener('openassist:workspace-trust-changed', onTrustChanged)
    }
  }, [readTrust, autoOpen, workspacePath])
  useEffect(() => { if (step === 'deps' && !runningPlan.current && !showingFailure.current) void review() }, [step, review])

  useEffect(() => {
    if (plan?.state !== 'running') return
    let disposed = false
    let pending = false
    const timer = window.setInterval(() => {
      if (pending) return
      pending = true
      void window.desktopApi.projectSetup.status({ planId: plan.id }).then((result) => {
        if (disposed || !alive.current) return
        if (result.ok) { setPlan(result.data); if (result.data.state === 'failed') { showingFailure.current = true; setStep('deps') }; if (result.data.state !== 'running') window.dispatchEvent(new CustomEvent('openassist:project-setup-changed', {detail:{workspace:workspacePath,ready:result.data.state === 'completed' && result.data.entries.every(entry => entry.tier === 'optional' || entry.state === 'ready')}})) }
        else setError(result.error.message)
      }).catch((caught: unknown) => { if (!disposed && alive.current) setError(caught instanceof Error ? caught.message : String(caught)) }).finally(() => { pending = false })
    }, 500)
    return () => { disposed = true; window.clearInterval(timer) }
  }, [plan?.id, plan?.state, workspacePath])

  const action = async (operation: () => Promise<ProjectSetupResult>, background = false): Promise<void> => {
    const request = ++generation.current
    setBusy(true); setError(null)
    try {
      const result = await operation()
      if (!alive.current || request !== generation.current) return
      if (result.ok) {
        setPlan(result.data)
        if (background && result.data.state === 'running') setStep(null)
      }
      else setError(result.error.message)
    } catch (caught) { if (alive.current && request === generation.current) setError(caught instanceof Error ? caught.message : String(caught)) }
    finally { if (alive.current && request === generation.current) setBusy(false) }
  }
  const trustNow = async (): Promise<void> => {
    const request = ++generation.current
    setBusy(true); setError(null)
    try {
      const result = await window.desktopApi.workspace.trustSet({ trust: 'trusted' })
      if (!alive.current || request !== generation.current) return
      if (!result.ok) { setError(result.error.message); return }
      sessionStorage.removeItem(trustDismissedKey(workspacePath))
      setStep('deps')
      window.dispatchEvent(new Event('openassist:workspace-trust-changed'))
    } catch (caught) { if (alive.current && request === generation.current) setError(caught instanceof Error ? caught.message : String(caught)) }
    finally { if (alive.current && request === generation.current) setBusy(false) }
  }
  if (step === null || suspended) return null
  const reviewable = plan?.state === 'review'
  const requiredLicenses = (plan?.entries ?? []).filter((entry) => selected.includes(entry.id)).flatMap((entry) => entry.licenses).filter((license, index, all) => license.requiresAcceptance && all.findIndex((other) => other.id === license.id) === index)
  const approved = new Set(plan?.approvedEntryIds ?? [])
  const visibleEntries = plan?.entries ?? []
  const pendingLicenses = requiredLicenses.filter(license => !licenses.includes(license.id))
  return createPortal(<div className="trustflow-backdrop" role="presentation">
    <section ref={dialogRef} tabIndex={-1} className="trustflow-dialog" role="dialog" aria-modal="true" aria-labelledby="trustflow-title">
      <header className="trustflow-head"><ShieldCheck size={18} aria-hidden /><h2 id="trustflow-title">{step === 'trust' ? text.trustFlowTitle : text.setupReviewTitle}</h2></header>
      <div className="trustflow-content">
      <p className="trustflow-path"><code>{workspacePath}</code></p>
      {error !== null && <p role="alert" className="trustflow-note">{error}</p>}
      {step === 'trust' ? <>
        <p className="trustflow-body">{text.trustFlowBody}</p>
        <p className="trustflow-note">Trust permits project actions; it does not approve installing tools or accepting licences.</p>
      </> : <>
        <p className="trustflow-body">{text.setupReviewIntro}</p>
        {busy && <p role="status"><LoaderCircle size={14} className="spin" /> Checking setup…</p>}
        {!busy && plan === null && <button type="button" onClick={() => void review()}>Retry review</button>}
        {plan !== null && plan.entries.length === 0 && <p role="status">No supported project tool requirements were detected. No installation is offered.</p>}
        {plan?.state === 'completed' && <p className="trustflow-ready" role="status"><PackageCheck size={16} /> {plan.entries.some(entry => entry.tier !== 'optional' && entry.state !== 'ready') ? 'Selected tools are ready. Required tools listed below still need setup.' : 'Project tools are ready.'}</p>}
        {plan?.state === 'review' && plan.entries.some(e => e.tier !== 'optional' && e.action !== 'manual' && e.state !== 'ready') &&
          <button type="button" className="code-secondary-button" onClick={() => {
            setSelected(setupSelection(plan.entries, plan.entries.filter(e => e.tier !== 'optional').map(e => e.id)))
            setLicenses([])
          }}>Select project requirements</button>}
        <ul className="trustflow-rows">
          {visibleEntries.map((entry) => <li key={entry.id} className="trustflow-row" data-state={entry.state}>
            <div className="trustflow-row-name">
              <label><input type="checkbox" checked={entry.state === 'ready' || (reviewable ? selected.includes(entry.id) : approved.has(entry.id))} disabled={!reviewable || busy || entry.action === 'manual' || entry.state === 'ready'} onChange={(event) => {
                const checked = event.currentTarget.checked
                setSelected(ids => checked ? setupSelection(visibleEntries, [...ids, entry.id]) : setupSelection(visibleEntries, ids, entry.id))
                setLicenses([])
              }} /> <strong>{entry.label}{entry.version ? ` ${entry.version}` : ''}</strong></label>
              <small>{entry.action === 'workload' ? 'Windows workload · Microsoft Visual Studio Installer' : entry.action === 'probe' ? 'Run exact local version probe' : entry.action === 'repair' ? 'Apply reviewed project configuration repair' : entry.action === 'manual' ? 'Install from the publisher' : `Portable download · ${entry.sizeBytes === null ? 'size not supplied by publisher' : formatBytes(entry.sizeBytes)}`}</small>
              <details className="trustflow-entry-details"><summary>{text.setupSourceDetails}</summary>
              {entry.source && <small>{text.setupSource}: <a href={entry.source} target="_blank" rel="noreferrer">{entry.source}</a></small>}
              {entry.destination && <small>{text.setupDestination}: <code>{entry.destination}</code></small>}
              {entry.checksum && <small>{text.setupChecksum}: <code>{entry.checksum}</code></small>}
              </details>
              {entry.dependencies.length > 0 && <small>Also select: {entry.dependencies.join(', ')}</small>}
              {entry.licenses.map((license) => <small key={license.id}><a href={license.url} target="_blank" rel="noreferrer">{license.label}</a></small>)}
              {entry.reason && <small>{entry.tier ?? 'essential'} · {entry.reason}</small>}
              {entry.affectedCapabilities?.length ? <small>Affects: {entry.affectedCapabilities.join(', ')}</small> : null}
              {entry.message && <small>{entry.message}</small>}
              {entry.action === 'manual' && entry.source && <a href={entry.source} target="_blank" rel="noreferrer">Open official download ↗</a>}
              {entry.state === 'failed' && entry.message && (() => {
                const guide = setupFailureGuide(entry.message)
                return guide === null ? null : (
                  <div className="trustflow-repair-guide">
                    <strong>{guide.heading}</strong>
                    <ol>
                      {guide.steps.map((step) => <li key={step}>{step}</li>)}
                    </ol>
                  </div>
                )
              })()}
              {entry.bytes > 0 && <small>{formatBytes(entry.bytes)} received{entry.totalBytes ? ` / ${formatBytes(entry.totalBytes)} (${Math.min(100, Math.floor(entry.bytes / entry.totalBytes * 100))}%)` : ''}{entry.bytesPerSecond ? ` · ${formatBytes(entry.bytesPerSecond)}/s` : ''}{entry.etaSeconds != null ? ` · about ${Math.ceil(entry.etaSeconds)}s remaining` : ''}</small>}
            </div>
            <span className="trustflow-row-state" data-state={entry.state}>{entry.state === 'ready' ? <Check size={13} /> : entry.state === 'failed' ? <AlertTriangle size={13} /> : null}{entry.state}</span>
          </li>)}
        </ul>
        {reviewable && requiredLicenses.map(license => <label key={license.id} className="trustflow-note">
          <input type="checkbox" data-license={license.id} checked={licenses.includes(license.id)} onChange={event => {
            const checked = event.currentTarget.checked
            setLicenses(ids => checked ? [...ids, license.id] : ids.filter(id => id !== license.id))
          }} /> I reviewed and accept the <a href={license.url} target="_blank" rel="noreferrer">{license.label}</a> for this download.
          {license.id === 'android-sdk-terms' && ' Additional Android packages have a separate licence review.'}
        </label>)}
        {reviewable && <label className="trustflow-background"><input type="checkbox" checked={background} onChange={event => setBackground(event.target.checked)} /> Continue coding during setup</label>}
        {plan?.notes.map((note) => <p key={note} className="trustflow-note">{note}</p>)}
      </>}
      </div>
        <div className="trustflow-actions">
          {step === 'trust' ? <>
            <button type="button" className="trustflow-secondary" onClick={close} disabled={busy}>{text.trustFlowKeep}</button>
            <button type="button" className="trustflow-primary" onClick={() => void trustNow()} disabled={busy}>{text.trustFlowTrust}</button>
          </> : <>
          {reviewable && plan && <>
            {pendingLicenses.length > 0 && <button type="button" className="trustflow-secondary" onClick={() => {
              const input = dialogRef.current?.querySelector<HTMLInputElement>('input[data-license]:not(:checked)')
              input?.scrollIntoView({ block: 'center' })
              input?.focus()
            }}>Review licences ({pendingLicenses.length})</button>}
            <button type="button" className="trustflow-secondary" disabled={busy} onClick={() => { localStorage.setItem(depsDismissedKey(workspacePath), '1'); void action(() => window.desktopApi.projectSetup.approve({ planId: plan.id, approved: false, entryIds: [], acceptedLicenseIds: [] })) }}>Decline</button>
            <button type="button" className="trustflow-primary" disabled={busy || selected.length === 0 || requiredLicenses.some((license) => !licenses.includes(license.id))} onClick={() => void action(() => window.desktopApi.projectSetup.approve({ planId: plan.id, approved: true, entryIds: [...selected], acceptedLicenseIds: [...licenses] }), background)}><Download size={14} /> Approve selected tools</button>
          </>}
          {plan?.state === 'running' && <button type="button" className="trustflow-secondary" disabled={busy} onClick={() => void action(() => window.desktopApi.projectSetup.cancel({ planId: plan.id }))}>Cancel setup</button>}
          {plan !== null && !['running', 'review'].includes(plan.state) && <button type="button" className="trustflow-secondary" disabled={busy} onClick={() => void review()}>Review again / retry</button>}
          <button type="button" className="trustflow-secondary" onClick={close} disabled={busy}>{plan?.state === 'running' ? 'Continue in background' : text.depsFlowClose}</button>
          </>}
        </div>
    </section>
  </div>, document.body)
}
