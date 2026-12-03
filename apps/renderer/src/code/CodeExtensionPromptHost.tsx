/**
 * Session J — real Quick Pick and Input Box dialogs for extension prompts.
 *
 * These are modal SXCLAW surfaces, not browser dialogs. Every answer is sent to the
 * owning window's extension host; cancelling answers null. Input validation calls the
 * extension's actual validateInput callback through typed IPC.
 */

import { Check, ListFilter, X } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import type { en } from '../locales/en'
import { useExtensionPromptStore } from './extension-prompt-store'
import { useDialogFocus } from '../useDialogFocus'

type LocalizedText = Record<keyof typeof en, string>

export function CodeExtensionPromptHost({ text }: { text: LocalizedText }): React.JSX.Element | null {
  const requests = useExtensionPromptStore((state) => state.requests)
  const respond = useExtensionPromptStore((state) => state.respond)
  const validate = useExtensionPromptStore((state) => state.validate)
  const request = requests[0] ?? null
  const dialogRef = useRef<HTMLDivElement | null>(null)
  const inputRef = useRef<HTMLInputElement | null>(null)
  const [filter, setFilter] = useState('')
  const [activeIndex, setActiveIndex] = useState(0)
  const [selected, setSelected] = useState<number[]>([])
  const [value, setValue] = useState('')
  const [message, setMessage] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const close = (): void => {
    if (busy || request === null) return
    void respond(request.kind === 'quickPick'
      ? { requestId: request.requestId, kind: 'quickPick', selected: null }
      : { requestId: request.requestId, kind: 'inputBox', value: null })
  }
  useDialogFocus(request !== null, close, dialogRef)

  useEffect(() => {
    if (request === null) return
    setFilter('')
    setActiveIndex(0)
    setMessage(null)
    setError(null)
    setBusy(false)
    if (request.kind === 'quickPick') {
      setSelected(request.items.flatMap((item, index) => item.picked ? [index] : []))
      setValue('')
    } else {
      setSelected([])
      setValue(request.options.value)
    }
  }, [request?.requestId])

  const visible = useMemo(() => {
    if (request === null || request.kind !== 'quickPick') return []
    const needle = filter.trim().toLowerCase()
    return request.items
      .map((item, index) => ({ item, index }))
      .filter(({ item }) => needle.length === 0 ||
        item.label.toLowerCase().includes(needle) ||
        (request.options.matchOnDescription && (item.description ?? '').toLowerCase().includes(needle)) ||
        (request.options.matchOnDetail && (item.detail ?? '').toLowerCase().includes(needle)))
  }, [request, filter])

  useEffect(() => {
    setActiveIndex(0)
  }, [filter])

  useEffect(() => {
    if (request === null || request.kind !== 'inputBox' || !request.options.validates) {
      setMessage(null)
      return
    }
    const timer = window.setTimeout(() => {
      void validate(request.requestId, value).then((next) => setMessage(next))
    }, 250)
    return () => window.clearTimeout(timer)
  }, [request, value, validate])

  if (request === null) return null

  const submitQuickPick = async (indices: number[]): Promise<void> => {
    if (busy || request.kind !== 'quickPick') return
    setBusy(true)
    setError(null)
    const ok = await respond({ requestId: request.requestId, kind: 'quickPick', selected: indices })
    if (!ok) {
      setBusy(false)
      setError(text.codeExtensionPromptFailed)
    }
  }

  const submitInput = async (): Promise<void> => {
    if (busy || message !== null || request.kind !== 'inputBox') return
    setBusy(true)
    setError(null)
    if (request.options.validates) {
      const next = await validate(request.requestId, value)
      if (next !== null) {
        setBusy(false)
        setMessage(next)
        return
      }
    }
    const ok = await respond({ requestId: request.requestId, kind: 'inputBox', value })
    if (!ok) {
      setBusy(false)
      setError(text.codeExtensionPromptFailed)
    }
  }

  const heading = request.options.title ?? (request.kind === 'quickPick' ? text.codeExtensionQuickPickTitle : text.codeExtensionInputTitle)

  return (
    <div className="code-prompt-backdrop">
      <div
        ref={dialogRef}
        className="code-prompt"
        role="dialog"
        aria-modal="true"
        aria-label={heading}
        tabIndex={-1}
        data-kind={request.kind}
        data-extension-id={request.extensionId}
      >
        <header className="code-prompt-head">
          <span className="code-prompt-icon" aria-hidden="true">
            {request.kind === 'quickPick' ? <ListFilter size={14} /> : <Check size={14} />}
          </span>
          <div>
            <strong>{heading}</strong>
            <small>{request.extensionId}</small>
          </div>
          <button type="button" className="code-icon-button" title={text.codeExtensionPromptCancel} aria-label={text.codeExtensionPromptCancel} onClick={close}>
            <X size={14} />
          </button>
        </header>

        {request.kind === 'quickPick' ? (
          <>
            {request.options.placeHolder !== null && <p className="code-prompt-prompt">{request.options.placeHolder}</p>}
            <input
              ref={inputRef}
              className="code-prompt-filter"
              data-autofocus
              placeholder={text.codeExtensionQuickPickFilter}
              value={filter}
              onChange={(event) => setFilter(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'ArrowDown') {
                  event.preventDefault()
                  setActiveIndex((index) => Math.min(index + 1, Math.max(0, visible.length - 1)))
                } else if (event.key === 'ArrowUp') {
                  event.preventDefault()
                  setActiveIndex((index) => Math.max(index - 1, 0))
                } else if (event.key === 'Enter') {
                  event.preventDefault()
                  const entry = visible[activeIndex]
                  if (entry === undefined) return
                  if (request.options.canPickMany) {
                    setSelected((current) => current.includes(entry.index)
                      ? current.filter((index) => index !== entry.index)
                      : [...current, entry.index])
                  } else {
                    void submitQuickPick([entry.index])
                  }
                }
              }}
            />
            <ul className="code-prompt-list" role="listbox" aria-multiselectable={request.options.canPickMany}>
              {visible.length === 0 ? (
                <li className="code-prompt-empty">{text.codeExtensionQuickPickNoMatches}</li>
              ) : visible.map(({ item, index }, position) => {
                const checked = selected.includes(index)
                return (
                  <li key={`${item.label}-${index}`}>
                    <button
                      type="button"
                      role="option"
                      aria-selected={request.options.canPickMany ? checked : position === activeIndex}
                      data-active={position === activeIndex}
                      className="code-prompt-option"
                      onClick={() => {
                        setActiveIndex(position)
                        if (request.options.canPickMany) {
                          setSelected((current) => current.includes(index)
                            ? current.filter((entry) => entry !== index)
                            : [...current, index])
                        } else {
                          void submitQuickPick([index])
                        }
                      }}
                      onDoubleClick={() => { if (request.options.canPickMany) void submitQuickPick(selected) }}
                    >
                      {request.options.canPickMany && <span className="code-prompt-check" data-checked={checked} aria-hidden="true">{checked ? <Check size={11} /> : null}</span>}
                      <span className="code-prompt-label">{item.label}</span>
                      {item.description !== null && <span className="code-prompt-description">{item.description}</span>}
                      {item.detail !== null && <span className="code-prompt-detail">{item.detail}</span>}
                    </button>
                  </li>
                )
              })}
            </ul>
            {request.options.canPickMany && (
              <div className="code-prompt-actions">
                <button type="button" className="code-text-button" onClick={close}>{text.codeExtensionPromptCancel}</button>
                <button
                  type="button"
                  className="code-primary-button"
                  disabled={busy || selected.length === 0}
                  onClick={() => void submitQuickPick(selected)}
                >
                  {text.codeExtensionPromptConfirm}
                </button>
              </div>
            )}
          </>
        ) : (
          <>
            {request.options.prompt !== null && <p className="code-prompt-prompt">{request.options.prompt}</p>}
            <input
              ref={inputRef}
              className="code-prompt-input"
              data-autofocus
              type={request.options.password ? 'password' : 'text'}
              value={value}
              placeholder={request.options.placeHolder ?? ''}
              aria-invalid={message !== null}
              onChange={(event) => setValue(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Enter') {
                  event.preventDefault()
                  void submitInput()
                }
              }}
            />
            {message !== null && <p className="code-prompt-validation" role="alert">{message}</p>}
            <div className="code-prompt-actions">
              <button type="button" className="code-text-button" onClick={close} disabled={busy}>{text.codeExtensionPromptCancel}</button>
              <button type="button" className="code-primary-button" onClick={() => void submitInput()} disabled={busy || message !== null}>
                {text.codeExtensionPromptConfirm}
              </button>
            </div>
          </>
        )}
        {error !== null && <p className="code-prompt-validation" role="alert">{error}</p>}
      </div>
    </div>
  )
}
