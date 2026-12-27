/**
 * CodeNewProjectDialog — the "New Project" scaffold flow (FR-CODE-004).
 *
 * Pick one of three built-in templates and a folder name; the store calls main,
 * which writes the embedded files (never a network fetch) into a folder the
 * user chooses via the native picker, then opens it as the workspace. A
 * cancelled picker closes the dialog quietly; a real failure (name taken,
 * folder not empty) is shown inline so the user can correct it.
 */

import { useMemo, useRef, useState } from 'react'
import { exampleRecordBrief, parseRecordBrief, type CodeProjectTemplate, type SxError } from '@openassist/shared-contracts'
import type { en } from '../locales/en'
import { ErrorAnatomy } from '../errors/ErrorAnatomy'
import { buildErrorChrome } from '../errors/errorStrings'
import { useDialogFocus } from '../useDialogFocus'
import { workspaceError, workspaceErrorToSx } from './codeErrorModel'
import { useCodeStore } from './code-store'
import { TEMPLATE_ORDER, TEMPLATE_WORKFLOW, templateCopy, type ProjectFamily } from './project-template-copy'

type LocalizedText = Record<keyof typeof en, string>

export function CodeNewProjectDialog(
  { text, onClose, initialTemplate, initialName }: {
    text: LocalizedText
    onClose: () => void
    /** Smart Entry preselects the workflow's real template; the picker stays editable. */
    initialTemplate?: CodeProjectTemplate
    initialName?: string
  }
): React.JSX.Element {
  const createProject = useCodeStore((state) => state.createProject)
  const [template, setTemplate] = useState<CodeProjectTemplate>(initialTemplate ?? 'node-ts')
  const [brief, setBrief] = useState(exampleRecordBrief)
  const [name, setName] = useState(initialName ?? '')
  const [openInNewWindow, setOpenInNewWindow] = useState(() => useCodeStore.getState().workspace !== null)
  const [busy, setBusy] = useState(false)
  const [family, setFamily] = useState<ProjectFamily | 'all'>('all')
  const [query, setQuery] = useState('')
  const options = TEMPLATE_ORDER.filter((option) => {
    const copy = templateCopy(option, text)
    return (family === 'all' || TEMPLATE_WORKFLOW[option].family === family) &&
      `${copy.name} ${copy.desc} ${TEMPLATE_WORKFLOW[option].language}`.toLowerCase().includes(query.trim().toLowerCase())
  })
  // Field validation is a short inline message under the input (§13 Input); a real
  // scaffold failure (name taken, folder not empty) is a §31 card with the cause in
  // Why/Details, mirroring CodeCloneDialog.
  const [validation, setValidation] = useState<string | null>(null)
  const [failure, setFailure] = useState<SxError | null>(null)
  const errorChrome = useMemo(() => buildErrorChrome(text), [text])
  const failureRecord = useMemo(
    () => (failure === null ? null : workspaceErrorToSx(workspaceError('create-project', failure), text)),
    [failure, text]
  )
  // Real modal focus: focus lands on the name field (data-autofocus), Tab is
  // trapped inside the dialog, Escape cancels (unless mid-scaffold), and focus
  // is restored to the trigger on close. Escape stays guarded by !busy via the
  // latest-ref onClose the hook reads.
  const dialogRef = useRef<HTMLDivElement>(null)
  useDialogFocus(true, () => { if (!busy) onClose() }, dialogRef)

  const submit = async (): Promise<void> => {
    if (busy) return
    const trimmed = name.trim()
    if (trimmed.length === 0) {
      setValidation(text.codeNewProjectNameRequired)
      return
    }
    setBusy(true)
    setValidation(null)
    setFailure(null)
    let outcome
    try {
      if (template === 'web-records') parseRecordBrief(brief)
      outcome = await createProject(template, trimmed, openInNewWindow, template === 'web-records' ? brief : undefined)
    }
    catch (error) {
      setBusy(false)
      setValidation(error instanceof Error ? error.message : text.codeProjectCreateFailed)
      return
    }
    setBusy(false)
    if (outcome.ok || outcome.cancelled) {
      // Success lands us in the fresh workspace; a cancelled picker is a quiet
      // no-op. Either way the dialog is done.
      onClose()
      return
    }
    setFailure(outcome.error)
  }

  return (
    <div className="code-dialog-overlay" role="presentation">
      <div
        className="code-dialog code-new-project"
        role="dialog"
        aria-modal="true"
        aria-label={text.codeNewProjectTitle}
        ref={dialogRef}
        tabIndex={-1}
      >
        <h2 className="code-dialog-title">{text.codeNewProjectTitle}</h2>
        <p className="code-dialog-body">{text.codeNewProjectHint}</p>
        <div className="code-project-filters" role="group" aria-label={text.codeProjectWorkType}>
          {(['all', 'general', 'native', 'mobile'] as const).map((value) => <button
            key={value} type="button" aria-pressed={family === value} disabled={busy}
            onClick={() => {
              setFamily(value)
              setQuery('')
              if (value !== 'all' && TEMPLATE_WORKFLOW[template].family !== value) {
                setTemplate(TEMPLATE_ORDER.find(option => TEMPLATE_WORKFLOW[option].family === value)!)
              }
            }}
          >{text[({ all: 'codeProjectAll', general: 'codeProjectGeneral', native: 'codeProjectNative', mobile: 'codeProjectMobile' } as const)[value]]}</button>)}
        </div>
        <input className="code-inline-input code-project-search" aria-label={text.codeProjectSearch}
          placeholder={text.codeProjectSearch} value={query} disabled={busy} onChange={(event) => setQuery(event.target.value)} />
        <div className="code-project-selection">
        <fieldset className="code-template-picker" aria-label={text.codeNewProjectTemplateLabel}>
          <legend className="code-section-label">{text.codeNewProjectTemplateLabel}</legend>
          {options.length === 0 && <p className="code-dialog-body">{text.codeProjectNoMatches}</p>}
          {options.map((option) => {
            const copy = templateCopy(option, text)
            return (
              <label key={option} className="code-template-option" data-selected={option === template}>
                <input
                  type="radio"
                  name="code-new-project-template"
                  value={option}
                  checked={option === template}
                  disabled={busy}
                  onChange={() => setTemplate(option)}
                />
                <span className="code-template-text">
                  <span className="code-template-name">{copy.name}</span>
                  <span className="code-template-desc">{copy.desc}</span>
                </span>
              </label>
            )
          })}
        </fieldset>
        <aside className="code-project-details" aria-live="polite">
          <h3>{templateCopy(template, text).name}</h3>
          <p>{templateCopy(template, text).desc}</p>
          {template === 'web-records' && <label className="ide-record-brief">Sections and fields
            <textarea rows={4} placeholder={exampleRecordBrief} maxLength={1600} value={brief} disabled={busy}
              onChange={event => setBrief(event.target.value)} />
            <small>One section per line. Use labels only. Run npm run check to test and build.</small>
          </label>}
          <dl>
            <dt>{text.codeProjectLanguage}</dt><dd>{TEMPLATE_WORKFLOW[template].language}</dd>
            <dt>{text.codeProjectTools}</dt><dd>{TEMPLATE_WORKFLOW[template].tools}</dd>
            <dt>{text.codeProjectFirstFile}</dt><dd><code>{TEMPLATE_WORKFLOW[template].entry}</code></dd>
          </dl>
          <p>{text.codeProjectSetupNote}</p>
        </aside>
        </div>
        <label className="code-field-label" htmlFor="code-new-project-name">
          {text.codeNewProjectNameLabel}
        </label>
        <input
          id="code-new-project-name"
          className="code-inline-input code-new-project-name"
          data-autofocus
          value={name}
          placeholder={text.codeNewProjectNamePlaceholder}
          disabled={busy}
          onChange={(event) => setName(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter') void submit()
          }}
        />

        <label className="code-new-project-window">
          <input
            type="checkbox"
            checked={openInNewWindow}
            disabled={busy}
            onChange={(event) => setOpenInNewWindow(event.target.checked)}
          />
          <span>{text.codeNewProjectNewWindow}</span>
        </label>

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
          <button className="code-primary-button" onClick={() => void submit()} disabled={busy || name.trim().length === 0}>
            {text.codeNewProjectCreate}
          </button>
        </div>
      </div>
    </div>
  )
}
