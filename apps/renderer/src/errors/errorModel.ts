// Error presentation model (arreui 31). Pure and DOM-free (renderer runs under the
// node vitest env): it turns a transport SxError into the exact fields the inline,
// banner, toast-detail, and Ledger error views render - a title, the cause, an
// optional copyable Details block (only when a raw cause exists), what was tried,
// the offered actions, and a shape-independent semantic tone (never colour alone,
// 32). It adds no behaviour of its own; it only projects the shared SxError so every
// error surface renders the same anatomy identically.
import {
  SX_ERROR_CATALOG,
  isKnownSxErrorCode,
  type SxError,
  type SxErrorAction
} from '@openassist/shared-contracts'

export type ErrorTone = 'danger' | 'warning'

export interface ErrorView {
  readonly title: string
  readonly why: string
  readonly tried: readonly string[]
  readonly actions: readonly SxErrorAction[]
  /** Raw cause for the expandable, copyable "Details" (31) - null when absent. */
  readonly raw: string | null
  readonly hasDetails: boolean
  readonly tone: ErrorTone
}

/** Retryable/transient failures read as a 'warning'; everything else is 'danger'.
 *  Tone is advisory for styling only - the title and actions carry the meaning, so
 *  status is never conveyed by colour alone (32). */
export function errorTone(err: SxError): ErrorTone {
  return isKnownSxErrorCode(err.code) && SX_ERROR_CATALOG[err.code].retryable ? 'warning' : 'danger'
}

/** The offered actions: the producer's own `next` when present, else the catalog's
 *  default set for the code (empty for an unknown code - never a fabricated action). */
export function errorActions(err: SxError): readonly SxErrorAction[] {
  if (err.next && err.next.length > 0) return err.next
  return (isKnownSxErrorCode(err.code) ? SX_ERROR_CATALOG[err.code].actions : []).map((id) => ({ id }))
}

/** Project an SxError into the fields every error surface renders. */
export function errorView(err: SxError): ErrorView {
  const raw = typeof err.raw === 'string' && err.raw.length > 0 ? err.raw : null
  return {
    title: err.what,
    why: err.why,
    tried: err.tried ?? [],
    actions: errorActions(err),
    raw,
    hasDetails: raw !== null,
    tone: errorTone(err)
  }
}
