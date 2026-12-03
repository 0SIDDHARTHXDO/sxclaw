// Standard error anatomy (arreui 31, E24): the ONE shape every surface uses to
// explain a failure - inline, banner, toast detail, and the Ledger. An error is
// never a bare string. It carries What happened (`what`, the title) -> Why (`why`,
// the cause) -> What SXCLAW tried (`tried`) -> What you can do (`next`, 1-3 real
// actions), with the raw error kept in `raw` for an expandable, copyable Details
// view. This is the transport-level `SxError` the PRD pins at E/44, living in
// shared-contracts so main (producers) and renderer (presentation) can never
// disagree about the shape - the same single-sourcing the quiet-hours predicate uses.
//
// Hard rule (31): the string "Something went wrong" is BANNED. `toSxError` can be
// handed literally anything a `catch` caught and still produce a specific,
// structured record - it never emits a generic dead-end. `BANNED_ERROR_PHRASES`
// lets tests (and a future lint) assert that guarantee.
//
// Secrets: `raw` may hold a path or a provider message. It is for the ephemeral
// in-app Details view only. Producers MUST redact `raw` before an SxError is
// persisted, logged, or exported (the Ledger/diagnostics secret policy); this
// contract carries the field but takes no part in persistence.
import { z } from 'zod'

/** A single offered action (31 "What you can do"). `id` is a stable, localisable
 *  identifier the presentation layer maps to a label and a real handler; `commandId`
 *  optionally binds it to the command registry. No display text lives here, so the
 *  contract adds no locale-specific string and renders no dead control. */
export const sxErrorActionSchema = z.object({
  id: z.string().min(1),
  commandId: z.string().min(1).optional()
})
export type SxErrorAction = z.infer<typeof sxErrorActionSchema>

/** The error anatomy itself. `code` is open (any producer code; mirrors apiError),
 *  while `SX_ERROR_CATALOG` catalogs the known ones. */
export const sxErrorSchema = z.object({
  code: z.string().min(1),
  what: z.string().min(1),
  why: z.string().min(1),
  tried: z.array(z.string().min(1)).optional(),
  next: z.array(sxErrorActionSchema).optional(),
  raw: z.string().optional()
})
export type SxError = z.infer<typeof sxErrorSchema>

/** The lint-banned generic strings (31). `toSxError` output never contains one. */
export const BANNED_ERROR_PHRASES = ['Something went wrong'] as const

/** Known codes with their faithful 31 action sets and retryability. Producers
 *  compose the runtime `what`/`why` (they hold the real paths/exit codes); this
 *  table supplies the stable, code-keyed parts the UI relies on. Action ids are
 *  localised + bound to handlers by the presentation layer, never here. */
export const SX_ERROR_CATALOG = {
  GIT_UNAVAILABLE: { actions: ['install-guide', 'locate-git', 'retry'], retryable: false },
  RUNTIME_MISSING: { actions: ['select-interpreter', 'install-guide', 'create-venv'], retryable: false },
  PERMISSION_DENIED_OS: { actions: ['open-os-privacy', 'choose-folder'], retryable: false },
  PERMISSION_DENIED_POLICY: { actions: ['change-mode', 'proceed-differently'], retryable: false },
  FILE_LOCKED: { actions: ['retry', 'show-process'], retryable: true },
  COMMAND_FAILED: { actions: ['view-output', 'ask-agent-fix', 'rerun'], retryable: true },
  NETWORK_UNAVAILABLE: { actions: ['retry', 'switch-local-model'], retryable: true },
  AI_PROVIDER_ERROR: { actions: ['open-models-settings', 'switch-model'], retryable: true },
  EXTENSION_INCOMPATIBLE: { actions: ['install-previous', 'disable'], retryable: false },
  LSP_CRASHED: { actions: ['show-log', 'restart', 'disable-for-workspace'], retryable: false },
  NOT_FOUND: { actions: ['retry'], retryable: false },
  UNKNOWN: { actions: [], retryable: false },

  // ── Environment (Part E, E24) — the codes the environment producers actually
  // emit. Every code here has a real handler in a shipped producer (the exposure,
  // pin, repair, verify and provisioning services); none is a dead control, and no
  // surface renders their actions without an onAction binding (ErrorAnatomy hides
  // the actions row when the caller supplies none).
  'E-INSTALL-INTEGRITY': { actions: ['view-output'], retryable: true },
  'E-INSTALL-NO-CATALOG': { actions: [], retryable: false },
  'E-INSTALL-UNKNOWN-TOOLCHAIN': { actions: [], retryable: false },
  'E-INSTALL-VERIFY-UNSUPPORTED': { actions: ['view-output'], retryable: false },
  'E-INSTALL-NO-CHECKSUM': { actions: [], retryable: false },
  'E-INSTALL-EXTRACT': { actions: ['view-output', 'retry'], retryable: true },
  'E-INSTALL-FAILED': { actions: ['view-output', 'retry'], retryable: true },
  'E-INSTALL-PROBE': { actions: ['view-output'], retryable: true },
  'E-INSTALL-RUN-FAILED': { actions: ['view-output', 'retry'], retryable: true },
  'E-INSTALL-INTERRUPTED': { actions: ['retry'], retryable: true },
  'E-INSTALL-BUSY': { actions: ['retry'], retryable: true },
  'E-INSTALL-JOB-UNKNOWN': { actions: [], retryable: false },
  'E-EXPOSURE-INPUT': { actions: [], retryable: false },
  'E-EXPOSURE-STALE': { actions: ['retry'], retryable: true },
  'E-EXPOSURE-NO-TOOLS': { actions: [], retryable: false },
  'E-EXPOSURE-UNSUPPORTED': { actions: [], retryable: false },
  'E-EXPOSURE-FAILED': { actions: ['view-output'], retryable: false },
  'E-REPAIR-STALE': { actions: ['retry'], retryable: true },
  'E-REPAIR-DOWNLOAD-UNAVAILABLE': { actions: [], retryable: false },
  'E-REPAIR-FAILED': { actions: ['view-output'], retryable: false },
  'E-REPAIR-INPUT': { actions: [], retryable: false },
  'E-VERIFY-FAILED': { actions: ['retry'], retryable: true },
  'E-VERIFY-NO-WORKSPACE': { actions: [], retryable: false },
  'E-PIN-STALE': { actions: ['retry'], retryable: true },
  'E-PIN-FAILED': { actions: ['view-output'], retryable: false },
  'E-PIN-READ': { actions: [], retryable: false },
  'E-PIN-WRITE': { actions: ['retry'], retryable: true },
  'E-PIN-SYMLINK': { actions: [], retryable: false },
  'E-PIN-INVALID': { actions: [], retryable: false },
  'E-PIN-NOT-VERIFIED': { actions: [], retryable: false },
  'E-PIN-NO-WORKSPACE': { actions: [], retryable: false },
  'E-PIN-UNTRUSTED': { actions: [], retryable: false },
  'E-PIN-UNSUPPORTED': { actions: [], retryable: false },
  'E-DEFAULT-NOT-FOUND': { actions: [], retryable: false },
  'E-DEFAULT-WRONG-TOOL': { actions: [], retryable: false },
  'E-DEFAULT-UNVERIFIED': { actions: [], retryable: false },
  'E-DEFAULT-UNHEALTHY': { actions: [], retryable: false },
  'E-DEFAULT-NO-STORE': { actions: [], retryable: false },
  'E-DEFAULT-WRITE': { actions: ['retry'], retryable: true },
  'E-DEFAULT-INVALID': { actions: [], retryable: false }
} as const

export type SxErrorCode = keyof typeof SX_ERROR_CATALOG
export const SX_ERROR_CODES = Object.keys(SX_ERROR_CATALOG) as SxErrorCode[]
export const isKnownSxErrorCode = (code: string): code is SxErrorCode =>
  Object.prototype.hasOwnProperty.call(SX_ERROR_CATALOG, code)

/** True when `v` is already a well-formed SxError (so normalisation is idempotent). */
export const isSxError = (v: unknown): v is SxError => sxErrorSchema.safeParse(v).success

// --- normalisation -----------------------------------------------------------

/** Unambiguous Node runtime codes we can classify without guessing. Anything else
 *  stays UNKNOWN with a specific cause rather than a mislabelled category. */
const NODE_CODE_MAP: Record<string, SxErrorCode> = {
  EACCES: 'PERMISSION_DENIED_OS',
  EPERM: 'PERMISSION_DENIED_OS',
  EBUSY: 'FILE_LOCKED',
  ETXTBSY: 'FILE_LOCKED',
  ENOENT: 'NOT_FOUND',
  ECONNREFUSED: 'NETWORK_UNAVAILABLE',
  ENOTFOUND: 'NETWORK_UNAVAILABLE',
  EAI_AGAIN: 'NETWORK_UNAVAILABLE',
  ETIMEDOUT: 'NETWORK_UNAVAILABLE',
  ENETUNREACH: 'NETWORK_UNAVAILABLE'
}

const containsBanned = (s: string): boolean => BANNED_ERROR_PHRASES.some((p) => s.includes(p))

const firstLine = (s: string): string => {
  const line = (s.split('\n', 1)[0] ?? '').trim()
  return line.length > 140 ? `${line.slice(0, 139)}...` : line
}

const looksLikeApiError = (v: unknown): v is { code: string; message: string } =>
  typeof v === 'object' &&
  v !== null &&
  typeof (v as { code?: unknown }).code === 'string' &&
  (v as { code: string }).code.length > 0 &&
  typeof (v as { message?: unknown }).message === 'string' &&
  (v as { message: string }).message.length > 0

/** `next` actions for a code, from the catalog (empty for an unknown code - never
 *  a fabricated action). */
const actionsForCode = (code: string): SxErrorAction[] =>
  (isKnownSxErrorCode(code) ? SX_ERROR_CATALOG[code].actions : []).map((id) => ({ id }))

/** A specific, non-banned title for a code. For an unknown code it falls back to the
 *  cause's first clause, and only to a plain "Unexpected error" when even that would
 *  be empty or the banned phrase - never a generic dead-end. */
export function titleForCode(code: string, why: string): string {
  switch (code) {
    case 'GIT_UNAVAILABLE': return "Git isn't available"
    case 'RUNTIME_MISSING': return 'No runtime found'
    case 'PERMISSION_DENIED_OS': return 'Access denied by the system'
    case 'PERMISSION_DENIED_POLICY': return 'Blocked by the current mode'
    case 'FILE_LOCKED': return 'File is in use'
    case 'COMMAND_FAILED': return 'Command failed'
    case 'NETWORK_UNAVAILABLE': return 'No network connection'
    case 'AI_PROVIDER_ERROR': return 'The model provider returned an error'
    case 'EXTENSION_INCOMPATIBLE': return "Extension isn't compatible"
    case 'LSP_CRASHED': return 'Language server stopped'
    case 'NOT_FOUND': return 'Not found'
    default: {
      const clause = (why.split(/[.:;!?\n]/, 1)[0] ?? '').trim()
      return clause.length >= 3 && !containsBanned(clause) ? clause : 'Unexpected error'
    }
  }
}

/** Last line of defence for the title: guarantees `what` is specific and is never a
 *  banned phrase, whatever a producer passed or a cause contained. */
const ensureSpecific = (title: string, why: string): string => {
  const t = title.trim()
  if (t.length > 0 && !containsBanned(t)) return t
  const clause = (why.split(/[.:;!?\n]/, 1)[0] ?? '').trim()
  return clause.length >= 3 && !containsBanned(clause) ? clause : 'Unexpected error'
}

export interface ToSxErrorContext {
  /** Override the inferred code (a producer that knows the category). */
  readonly code?: string
  /** Override the title; otherwise a specific one is derived from the cause. */
  readonly what?: string
  /** What was attempted before failing (retries, fallbacks). */
  readonly tried?: readonly string[]
}

/**
 * Turn anything a `catch` caught - an SxError, an apiError `{code,message}`, an
 * `Error`, a string, or an arbitrary value - into a structured SxError. The result
 * always has a specific `what` and `why` and NEVER the banned generic phrase.
 */
export function toSxError(input: unknown, context: ToSxErrorContext = {}): SxError {
  if (isSxError(input)) return sxErrorSchema.parse(input)

  const tried = context.tried && context.tried.length > 0 ? [...context.tried] : undefined

  // Error (optionally carrying a Node `code`). Checked before the apiError shape:
  // a Node Error also has string `code` + `message`, so it would otherwise be
  // mistaken for an apiError and skip classification.
  if (input instanceof Error) {
    const maybeCode = (input as { code?: unknown }).code
    const nodeCode = typeof maybeCode === 'string' ? maybeCode : undefined
    const code = context.code ?? (nodeCode !== undefined ? NODE_CODE_MAP[nodeCode] : undefined) ?? 'UNKNOWN'
    const why = firstLine(input.message) || `${input.name} (no message)`
    return sxErrorSchema.parse({
      code,
      what: ensureSpecific(context.what ?? titleForCode(code, why), why),
      why,
      tried,
      next: actionsForCode(code),
      raw: input.stack ?? input.message
    })
  }

  // apiError {code,message} - the existing IPC failure shape.
  if (looksLikeApiError(input)) {
    const code = context.code ?? input.code
    const why = firstLine(input.message)
    return sxErrorSchema.parse({
      code,
      what: ensureSpecific(context.what ?? titleForCode(code, why), why),
      why,
      tried,
      next: actionsForCode(code),
      raw: input.message
    })
  }

  // Bare non-empty string.
  if (typeof input === 'string' && input.trim().length > 0) {
    const code = context.code ?? 'UNKNOWN'
    const why = firstLine(input)
    return sxErrorSchema.parse({
      code,
      what: ensureSpecific(context.what ?? titleForCode(code, why), why),
      why,
      tried,
      next: actionsForCode(code),
      raw: input
    })
  }

  // Anything else (null, undefined, number, empty string, object without message):
  // stay specific about the fact that a non-error value surfaced, rather than
  // inventing a cause - and still never a generic dead-end.
  const code = context.code ?? 'UNKNOWN'
  const why = `An unexpected ${input === null ? 'null' : typeof input} value was raised instead of an error.`
  return sxErrorSchema.parse({
    code,
    what: ensureSpecific(context.what ?? titleForCode(code, why), why),
    why,
    tried,
    next: actionsForCode(code)
  })
}
