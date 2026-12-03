// §31 operation errors for renderer stores. A zustand store holds no locale, yet the
// §31 card's "What happened" title must be localized and specific to the operation
// that failed ("Couldn't apply the change", not the provider's raw text). So a store
// records WHICH operation failed as a stable, locale-free id next to the cause
// normalized through `toSxError` (never the banned generic phrase), and the view
// supplies the localized title for that id at render time. The raw cause stays in
// `why` + `raw` (Details), so nothing the backend reported is lost or reworded.
import {
  BANNED_ERROR_PHRASES,
  toSxError,
  type SxError,
  type ToSxErrorContext
} from '@openassist/shared-contracts'

export interface OpError<Op extends string> {
  /** Stable, locale-free id of the store operation that failed. */
  readonly op: Op
  /** The normalized cause (a specific SxError, never a bare string). */
  readonly error: SxError
}

/** Record a failure of `op`, normalizing ANY caught value / IPC apiError / string. */
export function opError<Op extends string>(op: Op, cause: unknown, context?: ToSxErrorContext): OpError<Op> {
  return { op, error: toSxError(cause, context) }
}

const isUsableTitle = (title: string): boolean =>
  title.trim().length > 0 && !BANNED_ERROR_PHRASES.some((phrase) => title.includes(phrase))

/** Present an operation error as the SxError the §31 card renders: the localized,
 *  operation-specific title becomes `what`; the normalized cause keeps `why`, `tried`,
 *  `next` and `raw`. A blank or banned title falls back to the normalizer's own
 *  specific title, so the card can never show an empty or generic heading. */
export function presentOpError<Op extends string>(err: OpError<Op>, titleFor: (op: Op) => string): SxError {
  const title = titleFor(err.op)
  return isUsableTitle(title) ? { ...err.error, what: title.trim() } : err.error
}
