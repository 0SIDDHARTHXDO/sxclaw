// Approval Card model (PRD §10.8 / §13.18). Pure + DOM-free (renderer node vitest env). Turns an
// ApprovalState from the runtime store into everything the Approval Card renders: a typed preview of
// the concrete payload (email / files / command / purchase / form / diff / text), the consequence
// line (residency + reversibility), the action-labelled Approve button, the Remember scope options,
// the card lifecycle state, and the compressed resolved line. The store selectors that pick which
// approval a run is blocked on (activeApproval / pendingApprovals / runApprovals) live in runsStore;
// this module is the presentation projection so the ApprovalCard component stays a thin view.
import type { ApprovalState, Residency, StepState } from '../runtime'

/** Approve ignores clicks for the first 400 ms after the card appears (§13.18) — guards against a
 *  keypress meant for another field landing as an approval. */
export const APPROVE_LOCKOUT_MS = 400

export type ApprovalPreviewKind = 'email' | 'files' | 'command' | 'purchase' | 'form' | 'diff' | 'text'

/** One display row of the payload preview: a labelled field ("To: …") or a plain line. */
export interface ApprovalPreviewRow { key?: string; value: string }

export interface ApprovalPreview {
  kind: ApprovalPreviewKind
  rows: ApprovalPreviewRow[]
  /** Render the rows in mono (command / diff), where exact characters matter. */
  mono: boolean
  /** For files: 'delete' | 'overwrite'; shapes the Approve label and the summary line. */
  verb?: 'delete' | 'overwrite'
}

// --- Safe narrowing of the `unknown` event payload ------------------------------------------------
const asRecord = (x: unknown): Record<string, unknown> | undefined =>
  x !== null && typeof x === 'object' && !Array.isArray(x) ? (x as Record<string, unknown>) : undefined
const asString = (x: unknown): string => (typeof x === 'string' ? x : '')
const asStringArray = (x: unknown): string[] =>
  Array.isArray(x) ? x.filter((v): v is string => typeof v === 'string') : []

/** "a@x, b@y, c@z and 11 more" — the first three recipients, then a count (§10.8 / §13.18). */
export function summarizeRecipients(to: readonly string[]): string {
  if (to.length <= 3) return to.join(', ')
  return `${to.slice(0, 3).join(', ')} and ${to.length - 3} more`
}

/** A file list capped at `max` entries, then "and N more" — keeps the preview box bounded. */
export function summarizeList(items: readonly string[], max = 8): string[] {
  if (items.length <= max) return [...items]
  return [...items.slice(0, max), `and ${items.length - max} more`]
}
/* @APPEND-APPROVAL-MODEL */

/** Parse the opaque event payload into a typed, display-ready preview (§13.18 "Payload preview").
 *  The payload's `kind` selects the shape; anything unrecognised falls back to a plain text block so
 *  the card is never blank. Never throws — a malformed payload degrades to `text`. */
export function approvalPreview(payload: unknown): ApprovalPreview {
  const p = asRecord(payload)
  const kind = p ? asString(p['kind']) : ''
  switch (kind) {
    case 'email': {
      const to = asStringArray(p!['to'])
      const rows: ApprovalPreviewRow[] = [
        { key: 'To', value: summarizeRecipients(to) },
        { key: 'Subject', value: asString(p!['subject']) },
      ]
      const body = asString(p!['body'])
      if (body) rows.push({ key: 'Body', value: body })
      return { kind: 'email', rows, mono: false }
    }
    case 'files': {
      const paths = asStringArray(p!['paths'])
      const verb = asString(p!['verb']) === 'overwrite' ? 'overwrite' : 'delete'
      const head = `${paths.length} file${paths.length === 1 ? '' : 's'} to ${verb}`
      const rows: ApprovalPreviewRow[] = [{ value: head }, ...summarizeList(paths).map((v) => ({ value: v }))]
      return { kind: 'files', rows, mono: true, verb }
    }
    case 'command':
      return { kind: 'command', rows: [{ value: asString(p!['command']) }], mono: true }
    case 'purchase': {
      const last4 = asString(p!['last4'])
      return {
        kind: 'purchase', mono: false, rows: [
          { key: 'Amount', value: asString(p!['amount']) },
          { key: 'Merchant', value: asString(p!['merchant']) },
          { key: 'Payment', value: last4 ? `•••• ${last4}` : '—' },
        ],
      }
    }
    case 'form': {
      const fields = Array.isArray(p!['fields']) ? (p!['fields'] as unknown[]) : []
      const rows = fields.map((f) => {
        const r = asRecord(f)
        return { key: r ? asString(r['name']) : '', value: r ? asString(r['value']) : '' }
      })
      return { kind: 'form', rows, mono: false }
    }
    case 'diff':
      return { kind: 'diff', mono: true, rows: [{ value: asString(p!['diff']) }] }
    default: {
      const text = typeof payload === 'string' ? payload : payload == null ? '' : JSON.stringify(payload, null, 2)
      return { kind: 'text', rows: [{ value: text }], mono: false }
    }
  }
}
/* @APPEND-APPROVAL-MODEL-2 */

const APPROVE_VERB: Record<ApprovalPreviewKind, string> = {
  email: 'Send email', files: 'Delete files', command: 'Run command',
  purchase: 'Confirm purchase', form: 'Submit form', diff: 'Apply changes', text: 'Approve',
}

/** The Approve button's label — the action, not "OK" (§13.18 / §16.6 rule 14, verb-first). */
export function approveLabel(preview: ApprovalPreview): string {
  if (preview.kind === 'files') return preview.verb === 'overwrite' ? 'Overwrite files' : 'Delete files'
  return APPROVE_VERB[preview.kind]
}

export interface Consequence {
  residencyText: string
  reversibleText: string
  offDevice: boolean
  reversible: boolean
}

/** The consequence line (§13.18): where the data goes (residency) and whether it can be undone. */
export function consequence(ap: ApprovalState): Consequence {
  const offDevice = ap.residency !== 'local'
  const residencyText = residencyConsequence(ap.residency)
  return {
    residencyText,
    reversibleText: ap.reversible ? 'Can be undone from a checkpoint' : "Can't be undone",
    offDevice,
    reversible: ap.reversible,
  }
}
function residencyConsequence(r: Residency): string {
  if (r === 'cloud') return 'Leaves this device'
  if (r === 'lan') return 'Stays on your local network'
  return 'Stays on this device'
}

export type ApprovalScope = 'task' | 'workspace'
export interface RememberOption { scope: ApprovalScope; label: string }

/** Remember-my-choice options (§10.8): "…in this task" always for relaxable classes; "…in this
 *  workspace" only for non-destructive (reversible) ones. Never shown for purchases (§13.18). */
export function rememberOptions(ap: ApprovalState, preview: ApprovalPreview): RememberOption[] {
  if (!ap.relaxable || preview.kind === 'purchase') return []
  const opts: RememberOption[] = [{ scope: 'task', label: "Don't ask again for this kind of action in this task" }]
  if (ap.reversible) opts.push({ scope: 'workspace', label: 'Also allow it in this workspace' })
  return opts
}
/* @APPEND-APPROVAL-MODEL-3 */

/** Resolved lifecycle states from the store; `active`/`queued` add the live positions, `editing`
 *  is a component-local UI state (the payload turned editable) layered on `active`. */
export type ApprovalCardState = 'active' | 'queued' | 'editing' | 'approved' | 'denied' | 'expired'

/** The store-derived card state (§13.18 States). `isActive` = this is the run's blocking approval;
 *  the others queue. `editing` is applied by the component, never returned here. */
export function approvalCardState(ap: ApprovalState, isActive: boolean): Exclude<ApprovalCardState, 'editing'> {
  if (ap.decision === 'approved') return 'approved'
  if (ap.decision === 'denied') return 'denied'
  if (ap.decision === 'expired') return 'expired'
  return isActive ? 'active' : 'queued'
}

/** The compressed one-liner a resolved card collapses to (§13.18 / T16). Null while still open. */
export function resolvedLine(ap: ApprovalState, preview: ApprovalPreview): string | null {
  if (ap.decision === 'approved') return `Approved: ${approveLabel(preview)}`
  if (ap.decision === 'denied') return 'Denied'
  if (ap.decision === 'expired') return 'Expired. The run is paused.'
  return null
}

/** "Step 4" chip for the card header (§13.18), from the owning step's zero-based index. */
export function stepChipLabel(step: StepState | undefined): string | null {
  return step ? `Step ${step.index + 1}` : null
}

export type DenyChoice = 'skip' | 'stop'
export interface DenyChoiceOption { id: DenyChoice; label: string }
/** Deny opens two choices (§10.8): skip just this step, or stop the whole run. */
export const DENY_CHOICES: readonly DenyChoiceOption[] = [
  { id: 'skip', label: 'Skip this step' },
  { id: 'stop', label: 'Stop the run' },
]

/** The assertive region name announced once on arrival (§13.18 Accessibility). */
export const approvalRegionLabel = (ap: ApprovalState): string => `Approval needed: ${ap.title}`

/** The amber caps header (§13.18). */
export const APPROVAL_HEADER = 'Approval needed'

// --- Editing (§13.18 "Edit turns the payload into editable fields") -------------------------------
/** Payload kinds whose fields can be safely edited before approving. Destructive lists (files),
 *  purchases, and diffs are not free-text editable — the user denies those instead. */
export const EDITABLE_KINDS: ReadonlySet<ApprovalPreviewKind> = new Set(['email', 'command', 'form', 'text'])
export const isEditable = (preview: ApprovalPreview): boolean => EDITABLE_KINDS.has(preview.kind)

export interface EditableField { key: string; label: string; value: string; multiline: boolean }

/** The editable fields for a payload (§13.18). Email exposes Subject + Body (not the recipient list),
 *  command the command line, a form each of its values, text the block. Empty for non-editable kinds. */
export function editableFields(payload: unknown, preview: ApprovalPreview): EditableField[] {
  const p = asRecord(payload)
  switch (preview.kind) {
    case 'email':
      return [
        { key: 'subject', label: 'Subject', value: p ? asString(p['subject']) : '', multiline: false },
        { key: 'body', label: 'Body', value: p ? asString(p['body']) : '', multiline: true },
      ]
    case 'command':
      return [{ key: 'command', label: 'Command', value: p ? asString(p['command']) : '', multiline: true }]
    case 'form': {
      const fields = p && Array.isArray(p['fields']) ? (p['fields'] as unknown[]) : []
      return fields.map((f, i) => {
        const r = asRecord(f)
        const name = r ? asString(r['name']) : `Field ${i + 1}`
        return { key: `field:${name}`, label: name, value: r ? asString(r['value']) : '', multiline: false }
      })
    }
    case 'text':
      return [{ key: 'text', label: 'Value', value: typeof payload === 'string' ? payload : '', multiline: true }]
    default:
      return []
  }
}

/** Rebuild the payload from edited field values, preserving the original shape (§13.18). */
export function applyEditedFields(payload: unknown, preview: ApprovalPreview, fields: readonly EditableField[]): unknown {
  const by = (k: string): string => fields.find((f) => f.key === k)?.value ?? ''
  const p = asRecord(payload) ?? {}
  switch (preview.kind) {
    case 'email':
      return { ...p, kind: 'email', subject: by('subject'), body: by('body') }
    case 'command':
      return { ...p, kind: 'command', command: by('command') }
    case 'form': {
      const orig = Array.isArray(p['fields']) ? (p['fields'] as unknown[]) : []
      const next = orig.map((f) => {
        const r = asRecord(f)
        const name = r ? asString(r['name']) : ''
        return { ...(r ?? {}), name, value: by(`field:${name}`) }
      })
      return { ...p, kind: 'form', fields: next }
    }
    case 'text':
      return by('text')
    default:
      return payload
  }
}

// --- Keyboard (§10.13 "A, E, D (Approval Card focused) → Approve, Edit, Deny") ---------------------
// Mirrors contextModel.memoryKeyDecision: a pure key→intent map the caller routes ONLY while an
// Approval Card is focused, so it never collides with the global mission hotkeys (missionModel.
// missionHotkey deliberately does not claim A/E/D). The 400 ms Approve lockout (§13.18) and the
// "Edit only when the payload is editable" rule stay SEPARATE predicates the caller checks
// (isApproveLocked / isEditable), matching the resolver + guard split used across the screen models.
export type ApprovalKey = 'approve' | 'edit' | 'deny'
export function approvalKeyDecision(key: string): ApprovalKey | null {
  switch (key.toLowerCase()) {
    case 'a': return 'approve'
    case 'e': return 'edit'
    case 'd': return 'deny'
    default: return null
  }
}
/** Approve is ignored for the first APPROVE_LOCKOUT_MS after the card appears (§13.18) — a stray
 *  keypress (or click) meant for another field can't approve. Edit / Deny are never locked out. */
export function isApproveLocked(msSinceShown: number): boolean {
  return msSinceShown < APPROVE_LOCKOUT_MS
}
