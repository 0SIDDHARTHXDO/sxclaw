import type {
  AdobeReport,
  BackendOption,
  EvidenceConfidence,
  ResolveStatus,
  ScriptingBackend,
  SpikeReport,
  SpikeStatus
} from '@openassist/shared-contracts'
import {
  AlertTriangle,
  Boxes,
  CheckCircle2,
  CircleSlash,
  Film,
  HelpCircle,
  LoaderCircle,
  RefreshCw,
  ShieldQuestion,
  XCircle
} from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'
import type { en } from '../locales/en'
import { ErrorAnatomy } from '../errors/ErrorAnatomy'
import { buildErrorChrome } from '../errors/errorStrings'
import { opError, type OpError } from '../errors/opError'
import { adaptersErrorToSx, type AdaptersOp } from './apertureErrorModel'

type LocalizedText = Record<keyof typeof en, string>

const HOST_LABELS: Record<string, string> = {
  photoshop: 'Adobe Photoshop',
  'premiere-pro': 'Adobe Premiere Pro',
  'after-effects': 'Adobe After Effects',
  illustrator: 'Adobe Illustrator',
  indesign: 'Adobe InDesign'
}

function backendLabel(backend: ScriptingBackend, text: LocalizedText): string {
  switch (backend) {
    case 'uxp': return text.adaptersBackendUxp
    case 'cep': return text.adaptersBackendCep
    case 'extendscript': return text.adaptersBackendExtendScript
    case 'none': return text.adaptersBackendNone
  }
}

function confidenceLabel(confidence: EvidenceConfidence, text: LocalizedText): string {
  switch (confidence) {
    case 'documented': return text.adaptersConfidenceDocumented
    case 'reported': return text.adaptersConfidenceReported
    case 'unknown': return text.adaptersConfidenceUnknown
  }
}

/**
 * The verdict is rendered as a three-state choice, not a boolean.
 *
 * "Usable" and "not usable" are both claims about the machine, and the gate only
 * makes one when it has evidence. When evidence is missing the honest render is
 * a third state — "unproven" — which is why `unattended === false` alone never
 * paints a red cross here. A red cross on an unprobed host would tell the user
 * their machine failed, when what actually happened is that we have not looked.
 */
function verdictState(report: AdobeReport): 'usable' | 'unproven' | 'unavailable' {
  // No usable backend is always `unavailable`, whether the host is missing or
  // present but without a backend — the gate's own reason string says which.
  if (report.verdict.backend === 'none') return 'unavailable'
  // A CLI backend whose entry point has been probed false is genuinely
  // unavailable; unprobed is unproven.
  if (report.verdict.backend === 'extendscript' && report.probeAttempts.some((attempt) => attempt.sentinelWritten)) {
    return 'usable'
  }
  if (report.verdict.backend === 'extendscript') {
    return report.probeAttempts.length === 0 ? 'unproven' : 'unavailable'
  }
  return 'usable'
}

export function AdaptersPanel({ text }: { text: LocalizedText }): React.JSX.Element {
  const [reports, setReports] = useState<readonly AdobeReport[]>([])
  const [scanFailed, setScanFailed] = useState<string | null>(null)
  const [scanning, setScanning] = useState(false)
  const [scanned, setScanned] = useState(false)
  const [probing, setProbing] = useState<string | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState<OpError<AdaptersOp> | null>(null)
  const errorChrome = buildErrorChrome(text)
  const errorRecord = error === null ? null : adaptersErrorToSx(error, text)

  const [resolve, setResolve] = useState<ResolveStatus | null>(null)
  const [spikes, setSpikes] = useState<SpikeReport | null>(null)
  const [spikeRunning, setSpikeRunning] = useState(false)

  const loadHosts = useCallback(async (): Promise<void> => {
    setScanning(true)
    setError(null)
    const result = await window.desktopApi.phase11.listHosts()
    if (result.ok) {
      setReports(result.data.reports)
      // A failed scan is surfaced as its own condition. Rendering it as an empty
      // list would say "nothing is installed", which is a different claim.
      setScanFailed(result.data.scanFailed ? (result.data.scanError ?? text.adaptersScanFailed) : null)
    } else {
      setError(opError('scan', result.error))
    }
    setScanning(false)
    setScanned(true)
  }, [text.adaptersScanFailed])

  const loadResolve = useCallback(async (probeConnection: boolean): Promise<void> => {
    const result = await window.desktopApi.phase11.resolveStatus({ probeConnection })
    if (result.ok) setResolve(result.data)
    else setError(opError('resolve', result.error))
  }, [])

  useEffect(() => {
    void loadHosts()
    void loadResolve(false)
  }, [loadHosts, loadResolve])

  const probeHost = async (report: AdobeReport): Promise<void> => {
    setProbing(report.app)
    setError(null)
    const result = await window.desktopApi.phase11.probeAdobe({ app: report.app, runCliProbe: true })
    if (result.ok) {
      setReports(result.data.reports)
      if (result.data.scanFailed) setScanFailed(result.data.scanError ?? text.adaptersScanFailed)
    } else {
      setError(opError('probe', result.error))
    }
    setProbing(null)
  }

  const runSpikes = async (): Promise<void> => {
    setSpikeRunning(true)
    setError(null)
    const result = await window.desktopApi.phase11.runSpikes()
    if (result.ok) setSpikes(result.data)
    else setError(opError('spike', result.error))
    setSpikeRunning(false)
  }

  const spikeIcon: Record<SpikeStatus, typeof CheckCircle2> = {
    proven: CheckCircle2,
    disproven: XCircle,
    unknown: ShieldQuestion
  }

  const spikeLabel: Record<SpikeStatus, string> = {
    proven: text.adaptersSpikeProven,
    disproven: text.adaptersSpikeDisproven,
    unknown: text.adaptersSpikeUnknown
  }

  return <>
    <div className="panel-section-title">
      <div><small>{text.adaptersEyebrow}</small><h2>{text.adaptersTitle}</h2></div>
      <button className="icon-action" onClick={() => void loadHosts()} disabled={scanning} aria-label={text.adaptersRefresh} title={text.adaptersRefresh}>
        {scanning ? <LoaderCircle size={14} className="spin" /> : <RefreshCw size={14} />}
      </button>
    </div>
    <p className="panel-description">{text.adaptersIntro}</p>

    {errorRecord !== null && (
      <ErrorAnatomy key={`${errorRecord.what}\u0000${errorRecord.why}`} error={errorRecord} chrome={errorChrome} />
    )}
    {scanFailed !== null && <div className="inline-error" role="alert">{text.adaptersScanFailed}: {scanFailed}</div>}

    <section className="settings-groups">
      <span className="section-label">{text.adaptersEyebrow}</span>
      {reports.length === 0 && scanned && scanFailed === null && <div className="skills-empty">{text.adaptersNoHosts}</div>}
      {reports.map((report) => {
        const state = verdictState(report)
        const host = report.host
        const verified = report.probeAttempts.some((attempt) => attempt.sentinelWritten)
        const unprobed = report.verdict.backend === 'extendscript' && report.probeAttempts.length === 0

        return <div key={report.app} className="skill-manager-card" data-disabled={host === null}>
          <header>
            <span className="skill-icon"><Boxes size={17} /></span>
            <span>
              <strong>{HOST_LABELS[report.app] ?? report.app}</strong>
              <small>
                {host === null
                  ? text.adaptersNotInstalled
                  : host.versionUnread
                    ? text.adaptersVersionUnknown
                    : host.version}
              </small>
            </span>
            <span className="status-badge" data-online={state === 'usable'}>
              <i />
              {state === 'usable'
                ? backendLabel(report.verdict.backend, text)
                : state === 'unproven'
                  ? text.adaptersSpikeUnknown
                  : text.adaptersUnavailable}
            </span>
          </header>

          <p className="panel-description">
            <strong>{text.adaptersBackend}:</strong> {backendLabel(report.verdict.backend, text)}
            {' · '}
            {report.verdict.unattended ? text.adaptersUnattended : text.adaptersNeedsHost}
          </p>
          <p className="panel-description">{report.verdict.reason}</p>

          {report.verdict.deprecationWarning !== null && <p className="panel-description">
            <AlertTriangle size={12} /> <strong>{text.adaptersDeprecation}:</strong> {report.verdict.deprecationWarning}
          </p>}

          {/* Deployment state is shown as separate facts rather than folded into
              the verdict, so the reason a backend was not chosen is inspectable. */}
          <div className="skill-output">
            <div className="allowlist-row">
              {report.deployment.uxpDeployed ? <CheckCircle2 size={12} /> : <CircleSlash size={12} />}
              <span>{report.deployment.uxpDeployed ? text.adaptersUxpDeployed : text.adaptersUxpAbsent}</span>
            </div>
            <div className="allowlist-row">
              {report.deployment.cepInstalled ? <CheckCircle2 size={12} /> : <CircleSlash size={12} />}
              <span>{report.deployment.cepInstalled ? text.adaptersCepInstalled : text.adaptersCepAbsent}</span>
            </div>
            <div className="allowlist-row">
              <span>{text.adaptersCepDebug}: {report.deployment.cepDebugOn ? 'on' : 'off'}</span>
            </div>
          </div>

          <div className="skill-output">
            <strong>{text.adaptersConsidered}</strong>
            {report.verdict.considered.map((option: BackendOption) => <div key={option.backend} className="allowlist-row">
              {option.usable ? <CheckCircle2 size={12} /> : <CircleSlash size={12} />}
              <span>
                {backendLabel(option.backend, text)} — {confidenceLabel(option.confidence, text)}. {option.reason}
              </span>
            </div>)}
          </div>

          {host !== null && report.verdict.backend === 'extendscript' && <>
            {verified && <p className="panel-description"><CheckCircle2 size={12} /> {text.adaptersProbeVerified}</p>}
            {unprobed && <p className="panel-description"><HelpCircle size={12} /> {text.adaptersProbeUnprobed}</p>}
            {!verified && !unprobed && <p className="panel-description">
              <XCircle size={12} /> {text.adaptersProbeFailed}
            </p>}
            <p className="panel-description">{text.adaptersProbeHint}</p>
            {report.probeAttempts.length > 0 && <div className="skill-output">
              <strong>{text.adaptersAttempts}</strong>
              {report.probeAttempts.map((attempt, index) => <div key={`${attempt.label}:${index}`} className="allowlist-row">
                {attempt.sentinelWritten ? <CheckCircle2 size={12} /> : <XCircle size={12} />}
                <span>{attempt.label} — {attempt.detail}</span>
              </div>)}
            </div>}
            <div className="skill-actions">
              <button
                className="secondary-button"
                onClick={() => void probeHost(report)}
                disabled={probing !== null || busy !== null}
              >
                {probing === report.app
                  ? <><LoaderCircle size={12} className="spin" />{text.adaptersProbing}</>
                  : text.adaptersProbe}
              </button>
            </div>
          </>}
        </div>
      })}
    </section>

    <section className="settings-groups">
      <span className="section-label">{text.adaptersResolveTitle}</span>
      <p className="panel-description">{text.adaptersResolveIntro}</p>

      {resolve === null && <div className="skills-empty">{text.adaptersResolveNotProbed}</div>}

      {resolve !== null && resolve.install === null && <div className="skills-empty">{text.adaptersResolveNotInstalled}</div>}

      {resolve !== null && resolve.install !== null && <div className="skill-manager-card">
        <header>
          <span className="skill-icon"><Film size={17} /></span>
          <span>
            <strong>{resolve.install.productName || text.adaptersResolveTitle}</strong>
            <small>{resolve.install.version || text.adaptersVersionUnknown}</small>
          </span>
          <span className="status-badge" data-online={resolve.connection?.connected === true}>
            <i />
            {resolve.connection === null
              ? text.adaptersResolveNotProbed
              : resolve.connection.connected
                ? text.adaptersResolveConnected
                : text.adaptersResolveRefused}
          </span>
        </header>

        <p className="panel-description">
          <strong>{text.adaptersResolveEdition}:</strong>{' '}
          {/* `unknown` is stated as unknown. Rendering it as "free" would
              under-report Studio features; rendering it as "Studio" would
              over-promise operations that will then fail at render time. */}
          {resolve.install.edition === 'studio'
            ? text.adaptersResolveEditionStudio
            : resolve.install.edition === 'free'
              ? text.adaptersResolveEditionFree
              : text.adaptersResolveEditionUnknown}
          {' · '}
          <strong>{text.adaptersResolveScriptingPayload}:</strong>{' '}
          {resolve.install.scriptingDir === null ? text.adaptersResolvePayloadMissing : text.adaptersResolvePayloadFound}
        </p>

        <p className="panel-description">{resolve.summary}</p>
        <p className="panel-description">{resolve.interpreterReason}</p>

        {resolve.interpreters.length > 0 && <div className="skill-output">
          <strong>{text.adaptersResolveInterpreters}</strong>
          {resolve.interpreters.map((interpreter) => <div key={`${interpreter.command}:${interpreter.version}`} className="allowlist-row">
            {interpreter.moduleImported ? <CheckCircle2 size={12} /> : <CircleSlash size={12} />}
            <span>
              {interpreter.command} {interpreter.args.join(' ')} — Python {interpreter.version || '?'}
              {interpreter.moduleImported ? ` (${text.adaptersResolveChosen})` : `: ${interpreter.detail}`}
            </span>
          </div>)}
        </div>}

        {resolve.chosenInterpreter === null && resolve.interpreters.length > 0 && <p className="panel-description">
          <XCircle size={12} /> {text.adaptersResolveNoInterpreter}
        </p>}

        {resolve.connection !== null && !resolve.connection.connected && <>
          <p className="panel-description"><strong>{text.adaptersResolveHint}:</strong> {resolve.connection.hint ?? resolve.connection.raw}</p>
        </>}

        <div className="skill-output">
          <strong>{text.adaptersResolveOperations}</strong>
          {resolve.capabilities.map((capability) => <div key={capability.operation.id} className="allowlist-row">
            {capability.available ? <CheckCircle2 size={12} /> : <CircleSlash size={12} />}
            <span>
              {capability.operation.label}
              {capability.operation.studioOnly ? ` — ${text.adaptersResolveStudioOnly}` : ''}
              {capability.available ? '' : `: ${capability.reason}`}
            </span>
          </div>)}
        </div>

        <div className="skill-actions">
          <button
            className="secondary-button"
            onClick={() => { setBusy('resolve-connect'); void loadResolve(true).finally(() => setBusy(null)) }}
            disabled={busy !== null || resolve.chosenInterpreter === null}
          >
            {busy === 'resolve-connect'
              ? <><LoaderCircle size={12} className="spin" />{text.adaptersResolveConnecting}</>
              : text.adaptersResolveConnect}
          </button>
        </div>
      </div>}
    </section>

    <section className="settings-groups">
      <span className="section-label">{text.adaptersSpikeTitle}</span>
      <p className="panel-description">{text.adaptersSpikeIntro}</p>

      <div className="skill-actions">
        <button className="small-primary" onClick={() => void runSpikes()} disabled={spikeRunning}>
          {spikeRunning
            ? <><LoaderCircle size={13} className="spin" />{text.adaptersSpikeRunning}</>
            : text.adaptersSpikeRun}
        </button>
      </div>

      {spikes !== null && <>
        <p className="panel-description">
          {spikes.allProven ? text.adaptersSpikeAllProven : text.adaptersSpikeNotProven}
        </p>
        <p className="panel-description">{spikes.summary}</p>
        {spikes.results.map((result) => {
          const Icon = spikeIcon[result.status]
          return <div key={result.id} className="skill-output">
            <strong><Icon size={12} /> {result.id} — {result.title} ({spikeLabel[result.status]})</strong>
            <div className="allowlist-row"><span>{text.adaptersSpikeEvidence}: {result.evidence.join(' ')}</span></div>
            <div className="allowlist-row"><span>{text.adaptersSpikeImplication}: {result.implication}</span></div>
          </div>
        })}
      </>}
    </section>
  </>
}
