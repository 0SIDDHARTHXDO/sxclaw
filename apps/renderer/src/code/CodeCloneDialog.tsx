/**
 * CodeCloneDialog — the "Clone repository" flow (FR-CODE-003).
 *
 * Enter a git remote URL and, optionally, a folder name; the store calls main,
 * which runs `git clone` (as an argv vector, transport helpers disabled) into a
 * folder the user chooses via the native picker, then opens the checkout as the
 * workspace. A cancelled picker closes the dialog quietly; a real failure — a
 * URL that is not clonable, a non-empty destination, a missing git, an
 * unreachable remote — is shown inline so the user can correct it.
 */

import { useMemo, useRef, useState } from 'react'
import type { SxError } from '@openassist/shared-contracts'
import type { en } from '../locales/en'
import { ErrorAnatomy } from '../errors/ErrorAnatomy'
import { buildErrorChrome } from '../errors/errorStrings'
import { useDialogFocus } from '../useDialogFocus'
import { workspaceError, workspaceErrorToSx } from './codeErrorModel'
import { useCodeStore } from './code-store'

type LocalizedText = Record<keyof typeof en, string>

export function CodeCloneDialog(
  { text, onClose }: { text: LocalizedText; onClose: () => void }
): React.JSX.Element {
  const cloneRepository = useCodeStore((state) => state.cloneRepository)
  const [url, setUrl] = useState('')
  const [folderName, setFolderName] = useState('')
  const [busy, setBusy] = useState(false)
  // Field validation is a short inline message under the inputs (§13 Input);
  // a real clone failure is a §31 card with git's own cause in Why/Details.
  const [validation, setValidation] = useState<string | null>(null)
  const [failure, setFailure] = useState<SxError | null>(null)
  const errorChrome = useMemo(() => buildErrorChrome(text), [text])
  const failureRecord = useMemo(
    () => (failure === null ? null : workspaceErrorToSx(workspaceError('clone', failure), text)),
    [failure, text]
  )
  // Real modal focus: focus lands on the URL field (data-autofocus), Tab is
  // trapped inside the dialog, Escape cancels (unless mid-clone), and focus is
  // restored to the trigger on close. Escape stays guarded by !busy via the
  // latest-ref onClose the hook reads.
  const dialogRef = useRef<HTMLDivElement>(null)
  useDialogFocus(true, () => { if (!busy) onClose() }, dialogRef)

  const submit = async (): Promise<void> => {
    const trimmedUrl = url.trim()
    if (trimmedUrl.length === 0) {
      setValidation(text.codeCloneUrlRequired)
      return
    }
    setBusy(true)
    setValidation(null)
    setFailure(null)
    const outcome = await cloneRepository(trimmedUrl, folderName)
    setBusy(false)
    if (outcome.ok || outcome.cancelled) {
      // A successful clone lands us in the checkout; a cancelled picker is a
      // quiet no-op. Either way the dialog is done.
      onClose()
      return
    }
    setFailure(outcome.error)
  }

  return (
    <div className="code-dialog-overlay" role="presentation">
      <div
        className="code-dialog code-clone"
        role="dialog"
        aria-modal="true"
        aria-label={text.codeCloneTitle}
        ref={dialogRef}
        tabIndex={-1}
      >
        <h2 className="code-dialog-title">{text.codeCloneTitle}</h2>
        <p className="code-dialog-body">{text.codeCloneHint}</p>

        <label className="code-field-label" htmlFor="code-clone-url">
          {text.codeCloneUrlLabel}
        </label>
        <input
          id="code-clone-url"
          className="code-inline-input code-clone-input"
          data-autofocus
          value={url}
          placeholder={text.codeCloneUrlPlaceholder}
          spellCheck={false}
          autoCapitalize="off"
          autoCorrect="off"
          disabled={busy}
          onChange={(event) => setUrl(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter') void submit()
          }}
        />

        <label className="code-field-label" htmlFor="code-clone-folder">
          {text.codeCloneFolderLabel}
        </label>
        <input
          id="code-clone-folder"
          className="code-inline-input code-clone-input"
          value={folderName}
          placeholder={text.codeCloneFolderPlaceholder}
          spellCheck={false}
          autoCapitalize="off"
          autoCorrect="off"
          disabled={busy}
          onChange={(event) => setFolderName(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter') void submit()
          }}
        />

        {validation !== null && <p className="code-dialog-error" role="alert">{validation}</p>}
        {failureRecord !== null && (
          <ErrorAnatomy
            key={`${failureRecord.what}\u0000${failureRecord.why}`}
            className="code-dialog-error-card"
            error={failureRecord}
            chrome={errorChrome}
          />
        )}

        <div className="code-dialog-actions">
          <button className="code-secondary-button" onClick={onClose} disabled={busy}>
            {text.codeCancel}
          </button>
          <button
            className="code-primary-button"
            onClick={() => void submit()}
            disabled={busy || url.trim().length === 0}
          >
            {busy ? text.codeCloning : text.codeCloneSubmit}
          </button>
        </div>
      </div>
    </div>
  )
}
