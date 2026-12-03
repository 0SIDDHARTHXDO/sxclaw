import { NativeSelect } from "../primitives/Select"
/**
 * E15 "Pin for this project" — the confirmation every pin write must pass through.
 *
 * The dialog has exactly one job: show the user the complete file that will change,
 * its current text and its next text, and write only if they confirm that exact
 * version. It has no optimistic path: the preview comes from main (with the trusted
 * workspace guard already applied), and apply echoes the previewed content back so a
 * file edited in another window cannot be overwritten.
 *
 * Only versions that are already installed and whose probe PASSED are offered. The
 * signed catalog (E4) does not exist in this build, so there is no "installable
 * version" list to pretend to show; the dialog says that plainly.
 */

import type { EnvPinFilePlan, EnvPinTool, EnvToolchain } from '@openassist/shared-contracts'
import { X } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import type { en } from '../locales/en'
import { fill } from '../fill-template'
import { useDialogFocus } from '../useDialogFocus'
import { toolName } from './environmentModel'
import { useEnvironmentStore } from './environmentStore'

/** Stable empty list: see the toolchains selector below. */
const NO_TOOLCHAINS: readonly EnvToolchain[] = []

type LocalizedText = Record<keyof typeof en, string>

type PinError = { readonly code: string; readonly message: string }

/** Known pin refusal codes get localized copy; the backend text stays as raw detail. */
const PIN_ERROR_KEY: Readonly<Record<string, keyof LocalizedText>> = {
  'E-PIN-NO-WORKSPACE': 'envPinErrNoWorkspace',
  'E-PIN-UNTRUSTED': 'envPinErrUntrusted',
  'E-PIN-NOT-VERIFIED': 'envPinErrNotVerified',
  'E-PIN-UNSUPPORTED': 'envPinErrUnsupported',
  'E-PIN-STALE': 'envPinErrStale',
  'E-PIN-SYMLINK': 'envPinErrSymlink',
  'E-PIN-FORMAT': 'envPinErrFormat',
  'E-PIN-READ': 'envPinErrRead',
  'E-PIN-WRITE': 'envPinErrWrite',
  'E-PIN-INVALID': 'envPinErrGeneric',
  'E-PIN-FAILED': 'envPinErrGeneric'
}

const errorLabel = (error: PinError, text: LocalizedText): string =>
  text[PIN_ERROR_KEY[error.code] ?? 'envPinErrGeneric']

/** Distinct versions of this tool whose probe passed, newest-looking label first. */
function installedVersions(toolchains: readonly EnvToolchain[], tool: EnvPinTool): string[] {
  const versions = new Set<string>()
  for (const candidate of toolchains) {
    if (candidate.tool !== tool || candidate.version === null) continue
    if (candidate.health !== 'healthy' && candidate.health !== 'outdated') continue
    versions.add(candidate.version)
  }
  return [...versions].sort((a, b) => b.localeCompare(a, undefined, { numeric: true }))
}

export function PinVersionDialog({
  open,
  tool,
  initialVersion,
  text,
  onClose
}: {
  readonly open: boolean
  readonly tool: EnvPinTool | null
  readonly initialVersion: string | null
  readonly text: LocalizedText
  readonly onClose: () => void
}): React.JSX.Element | null {
  const dialogRef = useRef<HTMLElement>(null)
  // A `?? []` literal here would hand useSyncExternalStore a FRESH array on every
  // snapshot check and loop React #185 (infinite update depth) while the snapshot is
  // still null — the whole app black-screened on that. One stable module constant.
  const toolchains = useEnvironmentStore((state) => state.snapshot?.toolchains ?? NO_TOOLCHAINS)
  const replaceSnapshot = useEnvironmentStore((state) => state.replaceSnapshot)

  const [version, setVersion] = useState(initialVersion ?? '')
  const [plan, setPlan] = useState<EnvPinFilePlan | null>(null)
  const [previewError, setPreviewError] = useState<PinError | null>(null)
  const [previewing, setPreviewing] = useState(false)
  const [previewNonce, setPreviewNonce] = useState(0)
  const [applying, setApplying] = useState(false)
  const [applyError, setApplyError] = useState<PinError | null>(null)
  const [applied, setApplied] = useState<EnvPinFilePlan | null>(null)

  useDialogFocus(open, onClose, dialogRef)

  // A new tool/version starts a new confirmation; an old success never carries over.
  useEffect(() => {
    if (!open || initialVersion === null) return
    setVersion(initialVersion)
    setPlan(null)
    setPreviewError(null)
    setApplyError(null)
    setApplied(null)
    setPreviewNonce(0)
  }, [open, tool, initialVersion])

  // Preview on open and on every version choice. The cleanup flag prevents a slow
  // earlier request from replacing the plan for the version now selected.
  useEffect(() => {
    if (!open || tool === null || version.length === 0) return
    let cancelled = false
    setPreviewing(true)
    setPlan(null)
    setPreviewError(null)
    setApplyError(null)
    setApplied(null)
    void window.desktopApi.env
      .previewPin({ tool, version })
      .then((result) => {
        if (cancelled) return
        if (result.ok) setPlan(result.data)
        else setPreviewError(result.error)
      })
      .catch((caught: unknown) => {
        if (cancelled) return
        setPreviewError({
          code: 'E-PIN-FAILED',
          message: caught instanceof Error ? caught.message : String(caught)
        })
      })
      .finally(() => {
        if (!cancelled) setPreviewing(false)
      })
    return () => {
      cancelled = true
    }
  }, [open, tool, version, previewNonce])

  if (!open || tool === null || initialVersion === null) return null

  const toolLabel = toolName(tool, text)
  const versions = installedVersions(toolchains, tool)
  if (!versions.includes(version) && isPassingVersion(toolchains, tool, version)) {
    versions.unshift(version)
  }
  const title = fill(text.envPinTitle, { tool: toolLabel, version })

  const apply = async (): Promise<void> => {
    if (plan === null || !plan.changed) return
    setApplying(true)
    setApplyError(null)
    try {
      const result = await window.desktopApi.env.applyPin({
        tool,
        version,
        file: plan.file,
        expectedCurrentContent: plan.currentContent,
        expectedNextContent: plan.nextContent
      })
      if (!result.ok) {
        setApplyError(result.error)
        return
      }
      // Main returned the re-composed state. Adopt it so the panel and status strip
      // show the new requirement without waiting for the broadcast.
      replaceSnapshot(result.data.state)
      setApplied(result.data.plan)
      setPlan(result.data.plan)
    } catch (caught) {
      setApplyError({
        code: 'E-PIN-FAILED',
        message: caught instanceof Error ? caught.message : String(caught)
      })
    } finally {
      setApplying(false)
    }
  }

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
        className="provider-dialog env-pin-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="env-pin-title"
        tabIndex={-1}
      >
        <header>
          <div>
            <small>{text.envEyebrow}</small>
            <h2 id="env-pin-title">
              {applied === null
                ? title
                : fill(text.envPinSuccess, {
                    tool: toolLabel,
                    version: applied.version,
                    file: applied.file
                  })}
            </h2>
          </div>
          <button type="button" aria-label={text.envPinClose} onClick={onClose} disabled={applying}>
            <X size={15} aria-hidden="true" />
          </button>
        </header>

        <div className="env-pin-body">
          {applied !== null ? (
            <div className="env-pin-success" role="status" aria-live="polite">
              <p>{fill(text.envPinSuccess, { tool: toolLabel, version: applied.version, file: applied.file })}</p>
              <p><code>{applied.absolutePath}</code></p>
              <p>{text.envPinSuccessHint}</p>
            </div>
          ) : (
            <>
              <p className="env-pin-intro">{text.envPinBody}</p>

              {versions.length > 1 ? (
                <label className="env-pin-version">
                  <span>{text.envPinInstalledVersion}</span>
                  <NativeSelect value={version} onChange={(event) => setVersion(event.target.value)} disabled={applying}>
                    {versions.map((candidate) => (
                      <option key={candidate} value={candidate}>{candidate}</option>
                    ))}
                  </NativeSelect>
                </label>
              ) : (
                <p className="env-pin-version-static">
                  {text.envPinInstalledVersion} <code>{version}</code>
                </p>
              )}

              {previewing && <p className="env-pin-loading" role="status">{text.envPinLoading}</p>}

              {previewError !== null && (
                <div className="env-pin-error" role="alert">
                  <strong>{errorLabel(previewError, text)}</strong>
                  <code>{previewError.message}</code>
                </div>
              )}

              {plan !== null && (
                <>
                  <dl className="env-pin-target">
                    <div>
                      <dt>{text.envPinFile}</dt>
                      <dd><code>{plan.file}</code></dd>
                    </div>
                    <div>
                      <dt>{text.envPinPath}</dt>
                      <dd><code>{plan.absolutePath}</code></dd>
                    </div>
                  </dl>

                  {plan.changed ? (
                    <div className="env-pin-diff">
                      <section aria-labelledby="env-pin-current-title">
                        <h3 id="env-pin-current-title">{text.envPinCurrent}</h3>
                        <pre>{plan.currentContent ?? text.envPinNewFile}</pre>
                      </section>
                      <section aria-labelledby="env-pin-next-title">
                        <h3 id="env-pin-next-title">{text.envPinNext}</h3>
                        <pre>{plan.nextContent}</pre>
                      </section>
                    </div>
                  ) : (
                    <p className="env-pin-unchanged" role="status">{text.envPinAlready}</p>
                  )}

                  <p className="env-pin-scope">{text.envPinScope}</p>
                  <p className="env-pin-note">{text.envPinInstalledOnly}</p>
                </>
              )}

              {applyError !== null && (
                <div className="env-pin-error" role="alert">
                  <strong>{errorLabel(applyError, text)}</strong>
                  <code>{applyError.message}</code>
                  <button
                    type="button"
                    className="env-pin-review"
                    onClick={() => setPreviewNonce((value) => value + 1)}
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
          {applied !== null ? (
            <button type="button" className="env-pin-primary" onClick={onClose}>{text.envPinDone}</button>
          ) : (
            <>
              <button type="button" onClick={onClose} data-autofocus disabled={applying}>
                {text.envPinCancel}
              </button>
              <button
                type="button"
                className="env-pin-primary"
                disabled={plan === null || !plan.changed || previewing || applying}
                aria-busy={applying}
                onClick={() => void apply()}
              >
                {applying
                  ? text.envPinWriting
                  : plan === null
                    ? text.envPinWrite
                    : fill(text.envPinWriteFile, { file: plan.file })}
              </button>
            </>
          )}
        </footer>
      </section>
    </div>
  )
}

function isPassingVersion(toolchains: readonly EnvToolchain[], tool: EnvPinTool, version: string): boolean {
  return toolchains.some(
    (candidate) =>
      candidate.tool === tool &&
      candidate.version === version &&
      (candidate.health === 'healthy' || candidate.health === 'outdated')
  )
}
