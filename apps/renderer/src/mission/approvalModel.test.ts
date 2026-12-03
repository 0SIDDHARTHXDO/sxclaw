// Approval Card model tests (PRD §10.8 / §13.18). Pure logic only (renderer node vitest env); the
// ApprovalCard component is not render-tested, per the mission increment convention. Fixtures feed
// AgentEvents through the real projection so ApprovalState is always contract-accurate.
import { describe, expect, it } from 'vitest'
import {
  activeApproval, applyEvents, emptyRunStore, getApproval, getStep, pendingApprovals, runApprovals,
  type AgentEvent, type RunStore,
} from '../runtime'
import {
  APPROVE_LOCKOUT_MS, applyEditedFields, approvalCardState, approvalKeyDecision, approvalPreview,
  approvalRegionLabel, approveLabel, consequence, editableFields, isApproveLocked, isEditable,
  rememberOptions, resolvedLine, stepChipLabel, summarizeList, summarizeRecipients,
} from './approvalModel'

const T0 = Date.parse('2026-01-01T00:00:00.000Z')
const iso = (ms: number): string => new Date(ms).toISOString()
type RawEvent = { type: AgentEvent['type']; [k: string]: unknown }
function feed(partials: RawEvent[]): RunStore {
  const base = { runId: 'r1', taskId: 't1', workspaceId: 'w1' }
  const events = partials.map((p, i) => ({ ...base, seq: i, at: iso(T0 + i * 1000), ...p }) as unknown as AgentEvent)
  return applyEvents(emptyRunStore(), events)
}

// A run with two approvals: ap1 (email, cloud, relaxable, reversible) resolved-approved on step s1,
// ap2 (files delete, local, non-relaxable, irreversible) still pending and blocking on step s2.
const EMAIL_PAYLOAD = { kind: 'email', to: ['a@x.com', 'b@y.com', 'c@z.com', 'd@w.com'], subject: 'Q3 summary', body: 'Here is the report.' }
const FILES_PAYLOAD = { kind: 'files', verb: 'delete', paths: ['/tmp/a.log', '/tmp/b.log'] }
const runWithApprovals = (): RunStore => feed([
  { type: 'run.started', mode: 'act', modelId: 'm1', profileId: 'p1', origin: 'composer' },
  { type: 'plan.proposed', steps: [
    { stepId: 's1', title: 'Email the team', rationale: 'share the summary' },
    { stepId: 's2', title: 'Clean up logs', rationale: 'remove temp files' },
  ] },
  { type: 'step.started', stepId: 's1', index: 0, total: 2 },
  { type: 'approval.requested', approvalId: 'ap1', stepId: 's1', actionClass: 'email.send', title: 'Send email to 4 recipients', reason: 'To share the Q3 summary you asked for.', payload: EMAIL_PAYLOAD, reversible: true, residency: 'cloud', relaxable: true },
  { type: 'approval.resolved', approvalId: 'ap1', decision: 'approved' },
  { type: 'step.completed', stepId: 's1', status: 'done' },
  { type: 'step.started', stepId: 's2', index: 1, total: 2 },
  { type: 'approval.requested', approvalId: 'ap2', stepId: 's2', actionClass: 'files.delete', title: 'Delete 2 files', reason: 'To remove the temp logs.', payload: FILES_PAYLOAD, reversible: false, residency: 'local', relaxable: false },
])
const ap = (id: string): ReturnType<typeof getApproval> => getApproval(runWithApprovals(), id)
/* @APPEND-APPROVAL-TEST */
describe('store selectors', () => {
  it('lists a run\'s approvals oldest first', () => {
    expect(runApprovals(runWithApprovals(), 'r1').map((a) => a.approvalId)).toEqual(['ap1', 'ap2'])
  })
  it('pendingApprovals excludes the resolved one', () => {
    expect(pendingApprovals(runWithApprovals(), 'r1').map((a) => a.approvalId)).toEqual(['ap2'])
  })
  it('activeApproval is the run\'s blocking approval', () => {
    expect(activeApproval(runWithApprovals(), 'r1')?.approvalId).toBe('ap2')
  })
  it('activeApproval is undefined once resolved', () => {
    const store = feed([
      { type: 'run.started', mode: 'act', modelId: 'm1', profileId: 'p1', origin: 'composer' },
      { type: 'plan.proposed', steps: [{ stepId: 's1', title: 'A' }] },
      { type: 'step.started', stepId: 's1', index: 0, total: 1 },
      { type: 'approval.requested', approvalId: 'ap1', stepId: 's1', actionClass: 'c', title: 'T', reason: 'R', payload: {}, reversible: true, residency: 'local', relaxable: true },
      { type: 'approval.resolved', approvalId: 'ap1', decision: 'approved' },
    ])
    expect(activeApproval(store, 'r1')).toBeUndefined()
  })
})

describe('approvalPreview', () => {
  it('summarises email recipients, subject and body', () => {
    const pv = approvalPreview(EMAIL_PAYLOAD)
    expect(pv.kind).toBe('email')
    expect(pv.rows).toEqual([
      { key: 'To', value: 'a@x.com, b@y.com, c@z.com and 1 more' },
      { key: 'Subject', value: 'Q3 summary' },
      { key: 'Body', value: 'Here is the report.' },
    ])
    expect(pv.mono).toBe(false)
  })
  it('heads a file list with a count and verb, in mono', () => {
    const pv = approvalPreview(FILES_PAYLOAD)
    expect(pv.kind).toBe('files'); expect(pv.verb).toBe('delete'); expect(pv.mono).toBe(true)
    expect(pv.rows.map((r) => r.value)).toEqual(['2 files to delete', '/tmp/a.log', '/tmp/b.log'])
  })
  it('renders a command and a diff in mono', () => {
    expect(approvalPreview({ kind: 'command', command: 'rm -rf build' })).toMatchObject({ kind: 'command', mono: true, rows: [{ value: 'rm -rf build' }] })
    expect(approvalPreview({ kind: 'diff', diff: '- a\n+ b' })).toMatchObject({ kind: 'diff', mono: true })
  })
  it('masks a purchase card to the last four', () => {
    const pv = approvalPreview({ kind: 'purchase', amount: '$40.00', merchant: 'Acme', last4: '4242' })
    expect(pv.rows).toEqual([
      { key: 'Amount', value: '$40.00' }, { key: 'Merchant', value: 'Acme' }, { key: 'Payment', value: '•••• 4242' },
    ])
  })
  it('falls back to a text block for an unknown payload', () => {
    expect(approvalPreview('just words').rows[0]?.value).toBe('just words')
    expect(approvalPreview({ foo: 1 }).kind).toBe('text')
    expect(approvalPreview(null).rows[0]?.value).toBe('')
  })
})
/* @APPEND-APPROVAL-TEST-2 */
describe('summaries', () => {
  it('lists up to three recipients verbatim', () => {
    expect(summarizeRecipients(['a', 'b'])).toBe('a, b')
    expect(summarizeRecipients(['a', 'b', 'c'])).toBe('a, b, c')
    expect(summarizeRecipients(['a', 'b', 'c', 'd', 'e'])).toBe('a, b, c and 2 more')
  })
  it('caps a file list then counts the rest', () => {
    expect(summarizeList(['1', '2', '3'], 8)).toEqual(['1', '2', '3'])
    expect(summarizeList(['1', '2', '3', '4'], 2)).toEqual(['1', '2', 'and 2 more'])
  })
})

describe('approveLabel', () => {
  it('labels the button with the action', () => {
    expect(approveLabel(approvalPreview(EMAIL_PAYLOAD))).toBe('Send email')
    expect(approveLabel(approvalPreview(FILES_PAYLOAD))).toBe('Delete files')
    expect(approveLabel(approvalPreview({ kind: 'files', verb: 'overwrite', paths: ['x'] }))).toBe('Overwrite files')
    expect(approveLabel(approvalPreview({ kind: 'command', command: 'ls' }))).toBe('Run command')
    expect(approveLabel(approvalPreview({ kind: 'purchase' }))).toBe('Confirm purchase')
    expect(approveLabel(approvalPreview('x'))).toBe('Approve')
  })
})

describe('consequence', () => {
  it('reports a cloud, irreversible action as off-device', () => {
    const c = consequence(ap('ap2')!)
    expect(c).toMatchObject({ offDevice: false, reversible: false, reversibleText: "Can't be undone", residencyText: 'Stays on this device' })
  })
  it('reports a cloud, reversible action leaving the device', () => {
    const c = consequence(ap('ap1')!)
    expect(c).toMatchObject({ offDevice: true, reversible: true, residencyText: 'Leaves this device', reversibleText: 'Can be undone from a checkpoint' })
  })
})

describe('rememberOptions', () => {
  it('offers task + workspace for a relaxable, non-destructive class', () => {
    expect(rememberOptions(ap('ap1')!, approvalPreview(EMAIL_PAYLOAD)).map((o) => o.scope)).toEqual(['task', 'workspace'])
  })
  it('offers nothing for a non-relaxable class', () => {
    expect(rememberOptions(ap('ap2')!, approvalPreview(FILES_PAYLOAD))).toEqual([])
  })
  it('never offers remember for a purchase', () => {
    const purchase = { ...ap('ap1')!, relaxable: true }
    expect(rememberOptions(purchase, approvalPreview({ kind: 'purchase' }))).toEqual([])
  })
  it('offers task only for a relaxable but destructive class', () => {
    const relaxableFiles = { ...ap('ap2')!, relaxable: true, reversible: false }
    expect(rememberOptions(relaxableFiles, approvalPreview(FILES_PAYLOAD)).map((o) => o.scope)).toEqual(['task'])
  })
})

describe('lifecycle', () => {
  it('derives the card state from the decision and active position', () => {
    expect(approvalCardState(ap('ap2')!, true)).toBe('active')
    expect(approvalCardState(ap('ap2')!, false)).toBe('queued')
    expect(approvalCardState(ap('ap1')!, false)).toBe('approved')
    expect(approvalCardState({ ...ap('ap1')!, decision: 'denied' }, true)).toBe('denied')
    expect(approvalCardState({ ...ap('ap1')!, decision: 'expired' }, true)).toBe('expired')
  })
  it('compresses a resolved card to one line', () => {
    expect(resolvedLine(ap('ap1')!, approvalPreview(EMAIL_PAYLOAD))).toBe('Approved: Send email')
    expect(resolvedLine({ ...ap('ap1')!, decision: 'denied' }, approvalPreview(EMAIL_PAYLOAD))).toBe('Denied')
    expect(resolvedLine({ ...ap('ap1')!, decision: 'expired' }, approvalPreview(EMAIL_PAYLOAD))).toBe('Expired. The run is paused.')
    expect(resolvedLine(ap('ap2')!, approvalPreview(FILES_PAYLOAD))).toBeNull()
  })
  it('labels the step chip and the a11y region, and locks out for 400ms', () => {
    expect(stepChipLabel(getStep(runWithApprovals(), 's2'))).toBe('Step 2')
    expect(stepChipLabel(undefined)).toBeNull()
    expect(approvalRegionLabel(ap('ap2')!)).toBe('Approval needed: Delete 2 files')
    expect(APPROVE_LOCKOUT_MS).toBe(400)
  })
})

describe('editing', () => {
  it('exposes editable fields for email (subject + body, never the recipient list)', () => {
    const pv = approvalPreview(EMAIL_PAYLOAD)
    expect(isEditable(pv)).toBe(true)
    expect(editableFields(EMAIL_PAYLOAD, pv).map((f) => f.key)).toEqual(['subject', 'body'])
  })
  it('is not editable for a file deletion or a purchase', () => {
    expect(isEditable(approvalPreview(FILES_PAYLOAD))).toBe(false)
    expect(isEditable(approvalPreview({ kind: 'purchase' }))).toBe(false)
    expect(editableFields(FILES_PAYLOAD, approvalPreview(FILES_PAYLOAD))).toEqual([])
  })
  it('rebuilds the payload from edited fields, keeping recipients intact', () => {
    const pv = approvalPreview(EMAIL_PAYLOAD)
    const fields = editableFields(EMAIL_PAYLOAD, pv).map((f) => f.key === 'subject' ? { ...f, value: 'Edited subject' } : f)
    const next = applyEditedFields(EMAIL_PAYLOAD, pv, fields) as Record<string, unknown>
    expect(next['subject']).toBe('Edited subject')
    expect(next['to']).toEqual(EMAIL_PAYLOAD.to) // recipients untouched by the edit
    expect(next['body']).toBe('Here is the report.')
  })
  it('rebuilds a form by field name and a command line', () => {
    const formPayload = { kind: 'form', fields: [{ name: 'Total', value: '10' }, { name: 'Note', value: 'x' }] }
    const pv = approvalPreview(formPayload)
    const edited = editableFields(formPayload, pv).map((f) => f.key === 'field:Total' ? { ...f, value: '42' } : f)
    expect(applyEditedFields(formPayload, pv, edited)).toEqual({ kind: 'form', fields: [{ name: 'Total', value: '42' }, { name: 'Note', value: 'x' }] })
    const cmd = approvalPreview({ kind: 'command', command: 'ls' })
    expect(applyEditedFields({ kind: 'command', command: 'ls' }, cmd, [{ key: 'command', label: 'Command', value: 'ls -la', multiline: true }])).toEqual({ kind: 'command', command: 'ls -la' })
  })
})

describe('keyboard (§10.13 A / E / D on a focused Approval Card)', () => {
  it('maps A → approve, E → edit, D → deny (case-insensitive), null for anything else', () => {
    expect(approvalKeyDecision('a')).toBe('approve')
    expect(approvalKeyDecision('A')).toBe('approve')
    expect(approvalKeyDecision('e')).toBe('edit')
    expect(approvalKeyDecision('E')).toBe('edit')
    expect(approvalKeyDecision('d')).toBe('deny')
    expect(approvalKeyDecision('D')).toBe('deny')
    expect(approvalKeyDecision('x')).toBeNull()
    expect(approvalKeyDecision('Enter')).toBeNull()
    expect(approvalKeyDecision(' ')).toBeNull()
  })
  it('locks out Approve for the first 400ms after the card appears, then allows it', () => {
    expect(isApproveLocked(0)).toBe(true)
    expect(isApproveLocked(APPROVE_LOCKOUT_MS - 1)).toBe(true)
    expect(isApproveLocked(APPROVE_LOCKOUT_MS)).toBe(false) // lockout is over at exactly 400ms
    expect(isApproveLocked(1200)).toBe(false)
  })
})
