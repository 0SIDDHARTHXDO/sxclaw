// Modal model (PRD 13.26). Pure, DOM-free rules the dialog shell relies on: the four
// widths, where initial focus lands, whether a typed confirmation word matches, and the
// selector the focus trap cycles. Modal.tsx renders and owns the DOM (scrim, trap, portal).

/** Dialog widths in px: s 400, m 520, l 600, xl 880. */
export const MODAL_WIDTH = { s: 400, m: 520, l: 600, xl: 880 } as const
export type ModalSize = keyof typeof MODAL_WIDTH

export type InitialFocus = 'input' | 'primary' | 'cancel'

/**
 * Where focus goes when the dialog opens (13.26): the first input, else the primary
 * button — except destructive dialogs, which focus Cancel so the dangerous action is
 * never one stray Enter away.
 */
export function initialFocusTarget(opts: { hasInput: boolean; destructive: boolean }): InitialFocus {
  if (opts.destructive) return 'cancel'
  if (opts.hasInput) return 'input'
  return 'primary'
}

/** Type-to-confirm match (reset app / delete workspace): case-insensitive after trimming. */
export function confirmWordMatches(input: string, word: string): boolean {
  return input.trim().toLowerCase() === word.trim().toLowerCase() && word.trim().length > 0
}

/** Tabbable elements the focus trap wraps around. */
export const FOCUSABLE_SELECTOR = [
  'a[href]',
  'button:not([disabled]):not([aria-disabled="true"])',
  'textarea:not([disabled])',
  'input:not([disabled]):not([type="hidden"])',
  'select:not([disabled])',
  '[tabindex]:not([tabindex="-1"])',
].join(', ')
