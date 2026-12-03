/**
 * First-run setup surface (shipping UX).
 *
 * The installer carries a runtime; the app hydrates it on first launch through a real
 * `setup` install job. This dialog shows the four steps the installer promises, using
 * the job's persisted state and real bytes — never a fabricated percentage — and it
 * only appears for a job created during THIS launch (a previous launch's completed job
 * must not nag the user forever). Failure is explicit, offers a real retry through the
 * same idempotent hydration path, and states plainly that the system runtime was not
 * touched and will not be used as a silent substitute.
 */

import { useEffect, useRef, useState } from 'react'
import { AlertTriangle, Check, Circle, Loader2 } from 'lucide-react'
import type { EnvInstallJob } from '@openassist/shared-contracts'
import type { en } from '../locales/en'
import { fill } from '../fill-template'
import { formatBytes } from '../components/format-bytes'
import { useDialogFocus } from '../useDialogFocus'
import { useEnvironmentStore } from './environmentStore'
import { newestSetupJob, setupProgress, type SetupStepId } from './setupProgress'

type LocalizedText = Record<keyof typeof en, string>

const DISMISS_PREFIX = 'sxclaw.setup.dismissed.'
/** A setup job created near this window's mount belongs to this launch. */
const FRESH_WINDOW_MS = 60_000
/** Stop polling when this launch has no installer payload (a dev run has none). */
const EMPTY_POLL_LIMIT = 20

const readDismissed = (jobId: string): boolean => {
  try {
    return window.localStorage.getItem(`${DISMISS_PREFIX}${jobId}`) === '1'
  } catch {
    return false
  }
}

const writeDismissed = (jobId: string): void => {
  try {
    window.localStorage.setItem(`${DISMISS_PREFIX}${jobId}`, '1')
  } catch {
    // Dismissal is a convenience; a storage rejection must not break setup.
  }
}

export function FirstRunSetup({ text, onVisibilityChange }: { text: LocalizedText; onVisibilityChange?: (visible: boolean) => void }): React.JSX.Element | null {
  const [jobs, setJobs] = useState<readonly EnvInstallJob[] | null>(null)
  const [lockedId, setLockedId] = useState<string | null>(null)
  const [dismissed, setDismissed] = useState(false)
  const [retrying, setRetrying] = useState(false)
  const [retryError, setRetryError] = useState<string | null>(null)
  const [pollEpoch, setPollEpoch] = useState(0)
  const mountAt = useRef(performance.timeOrigin)
  const dialogRef = useRef<HTMLElement>(null)
  const openEnvironment = useEnvironmentStore((state) => state.openEnvironment)

  useEffect(() => {
    let cancelled = false
    let timer: ReturnType<typeof setTimeout> | null = null
    let emptyPolls = 0
    const tick = async (): Promise<void> => {
      try {
        const result = await window.desktopApi.env.installJobs()
        if (cancelled) return
        if (result.ok) {
          const list = result.data
          setJobs(list)
          const locked = lockedId === null ? null : (list.find((job) => job.id === lockedId) ?? null)
          const chosen =
            locked ??
            newestSetupJob(list.filter((job) => job.state === 'failed' || job.startedAt >= mountAt.current - FRESH_WINDOW_MS))
          if (chosen === null) {
            emptyPolls += 1
            if (emptyPolls >= EMPTY_POLL_LIMIT) return
          } else {
            if (lockedId === null) setLockedId(chosen.id)
            if (
              chosen.state === 'ready' ||
              chosen.state === 'failed' ||
              chosen.state === 'cancelled' ||
              chosen.state === 'denied'
            ) {
              return
            }
          }
        }
      } catch {
        // A failed poll keeps the last honest view; setup continues in main.
      }
      timer = setTimeout(() => void tick(), 700)
    }
    void tick()
    return () => {
      cancelled = true
      if (timer !== null) clearTimeout(timer)
    }
  }, [lockedId, pollEpoch])

  const job = jobs?.find((entry) => entry.id === lockedId) ?? null

  useEffect(() => {
    if (job === null) return
    setDismissed(readDismissed(job.id))
  }, [job?.id])

  const dismiss = (): void => {
    if (job !== null) writeDismissed(job.id)
    setDismissed(true)
  }

  useDialogFocus(job !== null && !dismissed, dismiss, dialogRef)
  const visible = job !== null && !dismissed
  useEffect(() => {
    onVisibilityChange?.(visible)
    return () => onVisibilityChange?.(false)
  }, [visible, onVisibilityChange])

  if (job === null || dismissed) return null

  const progress = setupProgress(job)
  const stepLabel = (id: SetupStepId): string =>
    ({
      preparing: text.setupStepPreparing,
      runtime: text.setupStepRuntime,
      verify: text.setupStepVerify,
      finalize: text.setupStepFinalize
    })[id]

  const retry = async (): Promise<void> => {
    if (retrying) return
    setRetrying(true)
    setRetryError(null)
    try {
      const result = await window.desktopApi.env.retryBundledSetup()
      if (!result.ok) {
        setRetryError(`${result.error.code}: ${result.error.message}`)
        return
      }
      setJobs(result.data)
      setLockedId(null)
      setRetryError(null)
      setPollEpoch((value) => value + 1)
    } catch (caught) {
      setRetryError(caught instanceof Error ? caught.message : String(caught))
    } finally {
      setRetrying(false)
    }
  }

  const bytes = progress.bytes
  const bytesLine =
    bytes === null
      ? null
      : bytes.total === null
        ? formatBytes(bytes.done)
        : fill(text.setupBytes, { done: formatBytes(bytes.done), total: formatBytes(bytes.total) })

  return (
    <div className="modal-backdrop setup-progress-backdrop" role="presentation">
      <section
        ref={dialogRef}
        className="provider-dialog setup-progress-card"
        role="dialog"
        aria-modal="true"
        aria-labelledby="setup-progress-title"
        tabIndex={-1}
        data-phase={progress.phase}
      >
        <header>
          <div>
            <small>{text.setupEyebrow}</small>
            <h2 id="setup-progress-title">
              {progress.phase === 'failed'
                ? text.setupFailedTitle
                : progress.phase === 'complete'
                  ? text.setupComplete
                  : text.setupTitle}
            </h2>
          </div>
        </header>

        <div className="setup-progress-body">
          <ol className="setup-progress-steps">
            {progress.steps.map((step) => (
              <li key={step.id} data-state={step.state}>
                <span className="setup-step-icon" aria-hidden="true">
                  {step.state === 'done' ? (
                    <Check size={14} />
                  ) : step.state === 'active' ? (
                    <Loader2 size={14} className="setup-spin" />
                  ) : step.state === 'failed' ? (
                    <AlertTriangle size={14} />
                  ) : (
                    <Circle size={14} />
                  )}
                </span>
                <span className="setup-step-label">
                  {stepLabel(step.id)}
                  {step.state === 'active' && step.id === 'runtime' && bytesLine !== null && (
                    <small>{bytesLine}</small>
                  )}
                </span>
              </li>
            ))}
          </ol>

          <p className="setup-progress-note">
            {progress.phase === 'failed'
              ? text.setupFailedBody
              : progress.phase === 'complete'
                ? text.setupCompleteBody
                : text.setupBody}
          </p>

          <p className="setup-progress-target">
            <small>{text.setupRuntimeLabel}</small>
            <code>{job.target}</code>
          </p>

          {progress.phase === 'failed' && job.error !== null && (
            <div className="env-pin-error" role="alert">
              <strong>{fill(text.setupFailedCode, { code: job.error.code })}</strong>
              <code>{job.error.message}</code>
            </div>
          )}
          {retryError !== null && (
            <div className="env-pin-error" role="alert">
              <code>{retryError}</code>
            </div>
          )}

          <footer className="env-pin-actions setup-progress-actions">
            {progress.phase === 'failed' ? (
              <>
                <button type="button" className="code-text-button" onClick={dismiss} disabled={retrying}>
                  {text.setupBackground}
                </button>
                <button
                  type="button"
                  className="code-text-button"
                  onClick={() => {
                    openEnvironment()
                    dismiss()
                  }}
                  disabled={retrying}
                >
                  {text.setupOpenEnvironment}
                </button>
                <button
                  type="button"
                  className="env-pin-primary"
                  onClick={() => void retry()}
                  disabled={retrying}
                  data-autofocus
                >
                  {retrying ? text.setupRetrying : text.setupRetry}
                </button>
              </>
            ) : progress.phase === 'complete' ? (
              <button type="button" className="env-pin-primary" onClick={dismiss} data-autofocus>
                {text.setupContinue}
              </button>
            ) : (
              <button type="button" className="code-text-button" onClick={dismiss}>
                {text.setupBackground}
              </button>
            )}
          </footer>
        </div>
      </section>
    </div>
  )
}
