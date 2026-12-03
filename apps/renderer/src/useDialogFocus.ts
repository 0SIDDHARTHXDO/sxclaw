import { useEffect, useRef, type RefObject } from 'react'

const dialogStack: HTMLElement[] = []

/**
 * Focus management for a modal dialog. When `open` turns true this:
 *   1. moves focus INTO the dialog (first focusable control, else the container),
 *   2. traps Tab / Shift+Tab inside it (wrapping at both ends, and pulling focus
 *      back if it ever escapes),
 *   3. closes it on Escape (via the caller's `onClose`), and
 *   4. on close, restores focus to whatever was focused before it opened.
 *
 * This makes a dialog that declares `aria-modal="true"` actually behave modally
 * (WCAG 2.1.2 no-keyboard-trap done correctly + 2.4.3 focus order) instead of
 * only claiming to. The dialog element needs `tabIndex={-1}` so the container is
 * a valid focus fallback; give it `role="dialog"` + a label as usual.
 *
 * `onClose` is read through a ref so passing a fresh inline closure every render
 * does NOT re-run the effect (which would steal focus back to the first control
 * on every keystroke) — the effect depends only on `open` and the stable `ref`.
 */
export function useDialogFocus<T extends HTMLElement>(
  open: boolean,
  onClose: () => void,
  ref: RefObject<T | null>
): void {
  const onCloseRef = useRef(onClose)
  useEffect(() => {
    onCloseRef.current = onClose
  })

  useEffect(() => {
    if (!open) return
    const dialog = ref.current
    if (dialog === null) return
    const previouslyFocused = document.activeElement instanceof HTMLElement ? document.activeElement : null
    dialogStack.push(dialog)

    // Visible, enabled, tabbable controls in DOM order. getClientRects() is the
    // reliable "is rendered" test (offsetParent lies for position:fixed dialogs).
    const focusable = (): HTMLElement[] =>
      Array.from(
        dialog.querySelectorAll<HTMLElement>(
          'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
        )
      ).filter((element) => element.getClientRects().length > 0)

    const first = focusable()[0]
    // Prefer an explicit `[data-autofocus]` control (e.g. a form's first field) so
    // focus lands somewhere useful, else the first focusable, else the container.
    // Note: use `data-autofocus`, NOT React's `autoFocus`, on such fields — React's
    // autoFocus fires during commit (before this effect), which would poison the
    // pre-open focus capture above and break focus restore on close.
    const preferred = dialog.querySelector<HTMLElement>('[data-autofocus]') ?? first
    if (preferred !== undefined) preferred.focus()
    else dialog.focus()

    const onKey = (event: KeyboardEvent): void => {
      if (dialogStack.at(-1) !== dialog || event.defaultPrevented) return
      // A portalled child dropdown owns Escape and Tab until it closes. Its
      // handler restores/advances focus within this dialog without closing it.
      if (event.target instanceof Element && event.target.closest('[data-ap-dropdown-popup="true"]')) return
      if (event.key === 'Escape') {
        event.preventDefault()
        onCloseRef.current()
        return
      }
      if (event.key !== 'Tab') return
      const items = focusable()
      if (items.length === 0) {
        event.preventDefault()
        dialog.focus()
        return
      }
      const firstItem = items[0]
      const lastItem = items[items.length - 1]
      const active = document.activeElement
      const outside = active instanceof Node && !dialog.contains(active)
      if (event.shiftKey) {
        if (active === firstItem || outside) {
          event.preventDefault()
          lastItem?.focus()
        }
      } else if (active === lastItem || outside) {
        event.preventDefault()
        firstItem?.focus()
      }
    }
    window.addEventListener('keydown', onKey, true)
    return () => {
      window.removeEventListener('keydown', onKey, true)
      const top = dialogStack.at(-1) === dialog
      const index = dialogStack.lastIndexOf(dialog)
      if (index >= 0) dialogStack.splice(index, 1)
      if (top && previouslyFocused?.isConnected) previouslyFocused.focus()
    }
  }, [open, ref])
}
