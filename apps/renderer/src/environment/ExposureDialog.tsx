/**
 * E11 system-exposure confirmation.
 *
 * The dialog shows the exact user-scope target, the complete current value, the
 * complete value after the change, and every command that will be shimmed. Apply
 * echoes those bytes back so a PATH/profile change made in another window cannot be
 * overwritten. Undo uses the same confirmation path with the opposite action.
 */

import type { EnvExposureAction, EnvExposurePreview } from '@openassist/shared-contracts'
import { X } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import type { en } from '../locales/en'
import { useDialogFocus } from '../useDialogFocus'
import { useEnvironmentStore } from './environmentStore'

type LocalizedText = Record<keyof typeof en, string>

type ExposureError = { readonly code: string; readonly message: string }

const ERROR_KEY: Readonly<Record<string, keyof LocalizedText>> = {
  'E-EXPOSURE-STALE': 'envExposureErrStale',
  'E-EXPOSURE-NO-TOOLS': 'envExposureErrNoTools',
  'E-EXPOSURE-UNSUPPORTED': 'envExposureErrUnsupported',
  'E-EXPOSURE-INPUT': 'envExposureErrGeneric',
  'E-EXPOSURE-FAILED': 'envExposureErrGeneric'
}

const errorLabel = (error: ExposureError, text: LocalizedText): string =>
  text[ERROR_KEY[error.code] ?? 'envExposureErrGeneric']

export function ExposureDialog({
  open,
  action,
  text,
  onClose
}: {
  readonly open: boolean
  readonly action: EnvExposureAction
  readonly text: LocalizedText
  readonly onClose: () => void
}): React.JSX.Element | null {
  const dialogRef = useRef<HTMLElement>(null)
  const loadExposure = useEnvironmentStore((state) => state.loadExposure)

  const [preview, setPreview] = useState<EnvExposurePreview | null>(null)
  const [previewing, setPreviewing] = useState(false)
  const [previewError, setPreviewError] = useState<ExposureError | null>(null)
  const [nonce, setNonce] = useState(0)
  const [applying, setApplying] = useState(false)
  const [applyError, setApplyError] = useState<ExposureError | null>(null)
  const [done, setDone] = useState(false)

  useDialogFocus(open, onClose, dialogRef)

  useEffect(() => {
    if (!open) return
    let cancelled = false
    setPreviewing(true)
    setPreview(null)
    setPreviewError(null)
    setApplyError(null)
    setDone(false)
    void window.desktopApi.env
      .previewExposure({ action })
      .then((result) => {
        if (cancelled) return
        if (result.ok) setPreview(result.data)
        else setPreviewError(result.error)
      })
      .catch((caught: unknown) => {
        if (cancelled) return
        setPreviewError({
          code: 'E-EXPOSURE-FAILED',
          message: caught instanceof Error ? caught.message : String(caught)
        })
      })
      .finally(() => {
        if (!cancelled) setPreviewing(false)
      })
    return () => {
      cancelled = true
    }
  }, [open, action, nonce])

  if (!open) return null

  const apply = async (): Promise<void> => {
    if (preview === null || !preview.changed) return
    setApplying(true)
    setApplyError(null)
    try {
      const result = await window.desktopApi.env.applyExposure({
        action: preview.action,
        targetPath: preview.target.path,
        expectedBefore: preview.before,
        expectedAfter: preview.after,
        expectedCommands: [...preview.commands]
      })
      if (!result.ok) {
        setApplyError(result.error)
        return
      }
      setDone(true)
      await loadExposure()
    } catch (caught) {
      setApplyError({
        code: 'E-EXPOSURE-FAILED',
        message: caught instanceof Error ? caught.message : String(caught)
      })
    } finally {
      setApplying(false)
    }
  }

  const title = action === 'enable' ? text.envExposureDialogTitleEnable : text.envExposureDialogTitleDisable

  return (
    <div
      className="modal-backdrop env-pin-backdrop"
      role="presentation"
      onClick={(event) => {
        if (event.target === event.currentTarget && !applying) onClose()
      }}
    >
      <section
        ref={dialogRef}
        className="provider-dialog env-pin-dialog env-exposure-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="env-exposure-title"
        tabIndex={-1}
      >
        <header>
          <div>
            <small>{text.envEyebrow}</small>
            <h2 id="env-exposure-title">{title}</h2>
          </div>
          <button type="button" aria-label={text.envExposureClose} onClick={onClose} disabled={applying}>
            <X size={15} aria-hidden="true" />
          </button>
        </header>

        <div className="env-pin-body">
          {done ? (
            <div className="env-pin-success" role="status" aria-live="polite">
              <p>{action === 'enable' ? text.envExposureEnabled : text.envExposureDisabled}</p>
              <p>{text.envExposureRestart}</p>
            </div>
          ) : (
            <>
              <p className="env-pin-intro">{text.envExposureIntro}</p>
              {previewing && <p className="env-pin-loading" role="status">{text.envExposureLoading}</p>}

              {previewError !== null && (
                <div className="env-pin-error" role="alert">
                  <strong>{errorLabel(previewError, text)}</strong>
                  <code>{previewError.message}</code>
                </div>
              )}

              {preview !== null && (
                <>
                  <dl className="env-pin-target">
                    <div>
                      <dt>{text.envExposureTarget}</dt>
                      <dd><code>{preview.target.label}</code></dd>
                    </div>
                    <div>
                      <dt>{text.envExposureShimDir}</dt>
                      <dd><code>{preview.shimDirectory}</code></dd>
                    </div>
                  </dl>

                  {preview.action === 'enable' && (
                    <section className="env-exposure-commands" aria-label={text.envExposureCommands}>
                      <h3>{text.envExposureCommands}</h3>
                      {preview.commands.length === 0
                        ? <p className="env-empty-note">{text.envExposureNoCommands}</p>
                        : (
                          <ul>
                            {preview.commands.map((command) => <li key={command}><code>{command}</code></li>)}
                          </ul>
                        )}
                    </section>
                  )}

                  {preview.changed ? (
                    <div className="env-pin-diff">
                      <section aria-labelledby="env-exposure-before-title">
                        <h3 id="env-exposure-before-title">{text.envExposureBefore}</h3>
                        <pre>{preview.before ?? text.envExposureNoChange}</pre>
                      </section>
                      <section aria-labelledby="env-exposure-after-title">
                        <h3 id="env-exposure-after-title">{text.envExposureAfter}</h3>
                        <pre>{preview.after}</pre>
                      </section>
                    </div>
                  ) : (
                    <p className="env-pin-unchanged" role="status">{text.envExposureNoChange}</p>
                  )}

                  {preview.note !== null && <p className="env-pin-scope">{preview.note}</p>}
                  <p className="env-pin-scope">{text.envExposureScope}</p>
                </>
              )}

              {applyError !== null && (
                <div className="env-pin-error" role="alert">
                  <strong>{errorLabel(applyError, text)}</strong>
                  <code>{applyError.message}</code>
                  <button
                    type="button"
                    className="env-pin-review"
                    onClick={() => setNonce((value) => value + 1)}
                    disabled={applying}
                  >
                    {text.envPinReviewAgain}
                  </button>
                </div>
              )}
            </>
          )}
        </div>

        <footer className="env-pin-actions">
          {done ? (
            <button type="button" className="env-pin-primary" onClick={onClose}>{text.envPinDone}</button>
          ) : (
            <>
              <button type="button" onClick={onClose} data-autofocus disabled={applying}>
                {text.envExposureCancel}
              </button>
              <button
                type="button"
                className="env-pin-primary"
                disabled={preview === null || !preview.changed || previewing || applying}
                aria-busy={applying}
                onClick={() => void apply()}
              >
                {applying
                  ? text.envExposureWorking
                  : action === 'enable' ? text.envExposureApply : text.envExposureUndo}
              </button>
            </>
          )}
        </footer>
      </section>
    </div>
  )
}
