// Modal (PRD 13.26). A Radix-free, accessible dialog: glass panel over a scrim, portalled
// to <body>. Widths s/m/l/xl; body scrolls between a sticky 52 px header and 60 px footer,
// capped at 80 % of the window. Focus is trapped and returns to the opener on close; Esc
// closes unless blocking; a scrim click closes only when nothing has been typed (`dirty`),
// otherwise an inline "Discard changes?" appears in the footer. Modals never stack — a
// second step replaces the content. role="dialog" (or "alertdialog" for confirmations)
// with aria-labelledby/‑describedby. ConfirmDialog builds the standard confirmation pattern.
import { useCallback, useEffect, useId, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { X } from 'lucide-react'
import { Button } from './Button'
import { IconButton } from './IconButton'
import { TextField } from './TextField'
import { MODAL_WIDTH, initialFocusTarget, confirmWordMatches, FOCUSABLE_SELECTOR, type ModalSize } from './modalModel'

export interface ModalProps {
  open: boolean
  onClose: () => void
  title: string
  description?: string
  size?: ModalSize
  role?: 'dialog' | 'alertdialog'
  /** Blocking dialogs have no close button, ignore Esc, and ignore scrim clicks. */
  blocking?: boolean
  /** Destructive dialogs put initial focus on Cancel, not the primary. */
  destructive?: boolean
  /** Something has been typed: a scrim click asks before discarding instead of closing. */
  dirty?: boolean
  /** Footer content (buttons); the primary carries data-modal-primary, Cancel data-modal-cancel. */
  footer?: React.ReactNode
  /** Optional left-aligned tertiary element (checkbox or link). */
  footerLeft?: React.ReactNode
  /** Explicit initial-focus override; wins over the input/primary/cancel rule. */
  initialFocusRef?: React.RefObject<HTMLElement | null>
  children?: React.ReactNode
  className?: string
}

function focusInitial(root: HTMLElement, destructive: boolean, override?: React.RefObject<HTMLElement | null>): void {
  if (override?.current) {
    override.current.focus()
    return
  }
  const firstInput = root.querySelector<HTMLElement>('input:not([type="hidden"]):not([disabled]), textarea:not([disabled])')
  const target = initialFocusTarget({ hasInput: firstInput != null, destructive })
  let el: HTMLElement | null = null
  if (target === 'input') el = firstInput
  else if (target === 'cancel') el = root.querySelector<HTMLElement>('[data-modal-cancel]')
  else el = root.querySelector<HTMLElement>('[data-modal-primary]')
  ;(el ?? root.querySelector<HTMLElement>(FOCUSABLE_SELECTOR) ?? root).focus()
}

// @APPEND-MODAL-BODY
export function Modal(props: ModalProps): React.JSX.Element | null {
  const {
    open,
    onClose,
    title,
    description,
    size = 'm',
    role = 'dialog',
    blocking = false,
    destructive = false,
    dirty = false,
    footer,
    footerLeft,
    initialFocusRef,
    children,
    className,
  } = props

  const base = useId().replace(/:/g, '')
  const titleId = `${base}-title`
  const descId = `${base}-desc`
  const dialogRef = useRef<HTMLDivElement | null>(null)
  const [askDiscard, setAskDiscard] = useState(false)

  // Lock body scroll, capture the opener, set initial focus, restore focus on close.
  useEffect(() => {
    if (!open) return
    setAskDiscard(false)
    const opener = document.activeElement as HTMLElement | null
    const prevOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    const root = dialogRef.current
    if (root) focusInitial(root, destructive, initialFocusRef)
    return () => {
      document.body.style.overflow = prevOverflow
      opener?.focus?.()
    }
  }, [open, destructive, initialFocusRef])

  // Keep focus inside the dialog while it is open.
  useEffect(() => {
    if (!open) return
    const onFocusIn = (e: FocusEvent): void => {
      const root = dialogRef.current
      if (root && e.target instanceof Node && !root.contains(e.target)) {
        ;(root.querySelector<HTMLElement>(FOCUSABLE_SELECTOR) ?? root).focus()
      }
    }
    document.addEventListener('focusin', onFocusIn)
    return () => document.removeEventListener('focusin', onFocusIn)
  }, [open])

  const onKeyDown = (e: React.KeyboardEvent): void => {
    if (e.key === 'Escape' && !blocking) {
      e.stopPropagation()
      onClose()
      return
    }
    if (e.key !== 'Tab') return
    const root = dialogRef.current
    if (!root) return
    const items = Array.from(root.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)).filter((el) => el.offsetParent !== null)
    const first = items[0]
    const last = items[items.length - 1]
    if (!first || !last) {
      e.preventDefault()
      root.focus()
      return
    }
    const active = document.activeElement
    if (e.shiftKey && active === first) {
      e.preventDefault()
      last.focus()
    } else if (!e.shiftKey && active === last) {
      e.preventDefault()
      first.focus()
    }
  }

  const onScrimDown = useCallback(
    (e: React.MouseEvent): void => {
      if (e.target !== e.currentTarget || blocking) return
      if (dirty) {
        setAskDiscard(true)
        return
      }
      onClose()
    },
    [blocking, dirty, onClose],
  )

  if (!open || typeof document === 'undefined') return null

  return createPortal(
    <div className="ap-modal-scrim" onMouseDown={onScrimDown}>
      <div
        ref={dialogRef}
        role={role}
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={description ? descId : undefined}
        tabIndex={-1}
        className={`ap-modal ap-modal--${size}${className ? ` ${className}` : ''}`}
        style={{ width: MODAL_WIDTH[size] }}
        onKeyDown={onKeyDown}
      >
        <header className="ap-modal-header">
          <div className="ap-modal-heading">
            <h2 id={titleId} className="ap-modal-title">
              {title}
            </h2>
            {description != null ? (
              <p id={descId} className="ap-modal-desc">
                {description}
              </p>
            ) : null}
          </div>
          {!blocking ? (
            <IconButton
              className="ap-modal-close"
              label="Close"
              icon={<X size={16} aria-hidden />}
              variant="ghost"
              size="m"
              data-modal-close
              onClick={onClose}
            />
          ) : null}
        </header>
        {children != null ? <div className="ap-modal-body">{children}</div> : null}
        {footer != null || footerLeft != null ? (
          <footer className="ap-modal-footer">
            {askDiscard ? (
              <div className="ap-modal-discard" role="alert">
                <span className="ap-modal-discard-label">Discard changes?</span>
                <div className="ap-modal-discard-actions">
                  <Button variant="ghost" size="l" onClick={() => setAskDiscard(false)}>
                    Keep editing
                  </Button>
                  <Button variant="danger" size="l" onClick={onClose}>
                    Discard
                  </Button>
                </div>
              </div>
            ) : (
              <>
                <div className="ap-modal-footer-left">{footerLeft}</div>
                <div className="ap-modal-footer-right">{footer}</div>
              </>
            )}
          </footer>
        ) : null}
      </div>
    </div>,
    document.body,
  )
}

// @APPEND-CONFIRM-DIALOG
export interface ConfirmDialogProps {
  open: boolean
  onCancel: () => void
  onConfirm: () => void
  /** The title, phrased as a question ("Delete 3 tasks?"). */
  title: string
  /** The consequence ("Their outputs stay in your folders. This can't be undone."). */
  consequence: string
  /** The Danger button label, naming the action ("Delete"). */
  confirmLabel: string
  cancelLabel?: string
  /** When set, the user must type this word before Confirm enables (reset / delete workspace). */
  confirmWord?: string
}

export function ConfirmDialog(props: ConfirmDialogProps): React.JSX.Element {
  const { open, onCancel, onConfirm, title, consequence, confirmLabel, cancelLabel = 'Cancel', confirmWord } = props
  const [typed, setTyped] = useState('')
  useEffect(() => {
    if (open) setTyped('')
  }, [open])

  const needsWord = confirmWord != null && confirmWord.trim().length > 0
  const canConfirm = !needsWord || confirmWordMatches(typed, confirmWord)

  const footer = (
    <>
      <Button variant="secondary" size="l" data-modal-cancel onClick={onCancel}>
        {cancelLabel}
      </Button>
      <Button
        variant="danger"
        size="l"
        data-modal-primary
        disabled={!canConfirm}
        onClick={() => {
          if (canConfirm) onConfirm()
        }}
      >
        {confirmLabel}
      </Button>
    </>
  )

  return (
    <Modal
      open={open}
      onClose={onCancel}
      title={title}
      description={consequence}
      size="s"
      role="alertdialog"
      destructive
      dirty={needsWord && typed.length > 0}
      footer={footer}
    >
      {needsWord ? (
        <TextField label={`Type "${confirmWord}" to confirm`} value={typed} onChange={setTyped} />
      ) : null}
    </Modal>
  )
}
