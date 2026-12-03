// Approval Card (PRD §10.8 / §13.18) — the most safety-critical surface in the product. Shown inline
// at the waiting step, mirrored at the top of the Now tab, and listed in the Approvals tab. It states
// exactly what will happen (title + reason), previews the concrete payload, spells out the
// consequence (residency + reversibility), and offers Deny / Edit / Approve. Rules honoured here:
// the card never takes focus by itself (tabIndex -1; a parent moves focus to it); A/E/D fire only
// while focus is inside it and never from within an input; Approve ignores clicks for the first
// 400 ms; Deny opens two choices (skip the step / stop the run); the Remember checkbox appears only
// for relaxable, non-purchase classes. Presentation only — every value comes from approvalModel.
import { useCallback, useEffect, useMemo, useState } from 'react'
import { AlertTriangle, Ban, Check, Pencil, RotateCcw } from 'lucide-react'
import { ResidencyGlyph } from '../aperture/ResidencyGlyph'
import { StateDot } from '../aperture'
import { getStep, residencyGlyphKind, type ApprovalState, type Id, type RunStore } from '../runtime'
import { residencyWord } from './nowModel'
import {
  APPROVAL_HEADER, APPROVE_LOCKOUT_MS, DENY_CHOICES, applyEditedFields, approvalCardState,
  approvalPreview, approvalRegionLabel, approveLabel, consequence, editableFields, isEditable,
  rememberOptions, resolvedLine, stepChipLabel,
  type ApprovalScope, type DenyChoice, type EditableField,
} from './approvalModel'

export interface ApprovalCardProps {
  store: RunStore
  approval: ApprovalState
  /** This is the run's blocking approval (full card + amber glow); false renders a queued row. */
  active?: boolean
  /** Approve with the (optionally edited) payload and an optional remember scope. */
  onApprove?: (approvalId: Id, opts: { editedPayload?: unknown; remember?: ApprovalScope }) => void
  /** Deny with the chosen resolution — skip this step, or stop the run. */
  onDeny?: (approvalId: Id, choice: DenyChoice) => void
  className?: string
}

export function ApprovalCard(props: ApprovalCardProps): React.JSX.Element {
  const { store, approval, active = true, onApprove, onDeny, className } = props
  const preview = useMemo(() => approvalPreview(approval.payload), [approval.payload])
  const step = getStep(store, approval.stepId)
  const cardState = approvalCardState(approval, active)
  const cons = useMemo(() => consequence(approval), [approval])
  const rememberOpts = useMemo(() => rememberOptions(approval, preview), [approval, preview])
  const label = approveLabel(preview)
  const stepChip = stepChipLabel(step)
  const resolved = resolvedLine(approval, preview)
  const editable = isEditable(preview)

  const [editing, setEditing] = useState(false)
  const [denyOpen, setDenyOpen] = useState(false)
  const [armed, setArmed] = useState(false)
  const [remembered, setRemembered] = useState<Set<ApprovalScope>>(() => new Set())
  const [fields, setFields] = useState<EditableField[]>([])

  // Approve arms only after the lockout, and resets on every new approval identity so a queued card
  // promoted to active can't inherit an already-armed button (§13.18). Transient UI resets with it.
  useEffect(() => {
    setArmed(false)
    setEditing(false)
    setDenyOpen(false)
    setRemembered(new Set())
    const t = setTimeout(() => setArmed(true), APPROVE_LOCKOUT_MS)
    return () => clearTimeout(t)
  }, [approval.approvalId])

  const startEdit = useCallback(() => {
    setFields(editableFields(approval.payload, preview))
    setEditing(true)
  }, [approval.payload, preview])

  const approve = useCallback(() => {
    if (!armed) return
    const opts: { editedPayload?: unknown; remember?: ApprovalScope } = {}
    const scope: ApprovalScope | undefined =
      remembered.has('workspace') ? 'workspace' : remembered.has('task') ? 'task' : undefined
    if (scope) opts.remember = scope
    if (editing) opts.editedPayload = applyEditedFields(approval.payload, preview, fields)
    onApprove?.(approval.approvalId, opts)
  }, [armed, remembered, editing, approval.payload, approval.approvalId, preview, fields, onApprove])

  const deny = useCallback((choice: DenyChoice) => {
    setDenyOpen(false)
    onDeny?.(approval.approvalId, choice)
  }, [approval.approvalId, onDeny])

  const toggleRemember = useCallback((scope: ApprovalScope) => {
    setRemembered((s) => { const n = new Set(s); if (n.has(scope)) n.delete(scope); else n.add(scope); return n })
  }, [])

  const setField = useCallback((key: string, value: string) => {
    setFields((fs) => fs.map((x) => (x.key === key ? { ...x, value } : x)))
  }, [])

  // A / E / D fire only while focus is inside the card and never from within an input; Ctrl/Cmd+Enter
  // approves from anywhere in the card (§10.8 / §13.18).
  const onKeyDown = useCallback((e: React.KeyboardEvent<HTMLElement>) => {
    if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); approve(); return }
    const tag = (e.target as HTMLElement).tagName
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return
    const k = e.key.toLowerCase()
    if (k === 'a') { e.preventDefault(); approve() }
    else if (k === 'e' && editable) { e.preventDefault(); if (editing) setEditing(false); else startEdit() }
    else if (k === 'd') { e.preventDefault(); setDenyOpen((o) => !o) }
  }, [approve, startEdit, editable, editing])
  /* @APPEND-APPROVAL-CARD-2 */

  // Resolved (T16): the card collapses to a single line — a state glyph, the outcome, no controls.
  if (cardState === 'approved' || cardState === 'denied' || cardState === 'expired') {
    const dot = cardState === 'approved' ? 'completed' : cardState === 'expired' ? 'paused' : 'stopped'
    return (
      <div
        className={`ap-approval ap-approval--resolved${className ? ` ${className}` : ''}`}
        data-state={cardState}
        role="region"
        aria-label={approvalRegionLabel(approval)}
      >
        <StateDot state={dot} size={14} />
        <span className="ap-approval-resolved-t t-body-s">{resolved}</span>
        {stepChip ? <span className="ap-approval-step t-mono-xs">{stepChip}</span> : null}
      </div>
    )
  }

  // Queued: a pending approval that isn't the one the run is blocked on. It collapses to a compact
  // row under the active card (§13.18) — display only; the runtime decides which becomes active.
  if (cardState === 'queued') {
    return (
      <div
        className={`ap-approval ap-approval--queued${className ? ` ${className}` : ''}`}
        data-state="queued"
        role="region"
        aria-label={approvalRegionLabel(approval)}
      >
        <StateDot state="waiting" size={12} />
        <span className="ap-approval-queued-t t-body-s" title={approval.title}>{approval.title}</span>
        {stepChip ? <span className="ap-approval-step t-mono-xs">{stepChip}</span> : null}
      </div>
    )
  }

  const state = editing ? 'editing' : 'active'

  return (
    <section
      className={`ap-approval ap-approval--active${className ? ` ${className}` : ''}`}
      data-state={state}
      {...(active ? { 'data-active': 'true' } : {})}
      role="region"
      aria-label={approvalRegionLabel(approval)}
      tabIndex={-1}
      onKeyDown={onKeyDown}
    >
      <header className="ap-approval-h">
        <StateDot state="waiting" size={16} />
        <span className="ap-approval-h-title t-caps-xs">{APPROVAL_HEADER}</span>
        {stepChip ? <span className="ap-approval-step t-mono-xs">{stepChip}</span> : null}
      </header>

      <p className="ap-approval-title t-title-m">{approval.title}</p>
      {approval.reason ? <p className="ap-approval-reason t-body-s">{approval.reason}</p> : null}

      <div className="ap-approval-preview" data-mono={preview.mono ? 'true' : 'false'} data-editing={editing ? 'true' : 'false'}>
        {editing ? (
          <div className="ap-approval-edit">
            {fields.map((f) => (
              <label className="ap-approval-field" key={f.key}>
                <span className="ap-approval-field-k t-label-s">{f.label}</span>
                {f.multiline ? (
                  <textarea className="ap-approval-input" rows={3} value={f.value}
                    onChange={(e) => setField(f.key, e.target.value)} />
                ) : (
                  <input className="ap-approval-input" type="text" value={f.value}
                    onChange={(e) => setField(f.key, e.target.value)} />
                )}
              </label>
            ))}
          </div>
        ) : (
          <ul className="ap-approval-rows" role="list">
            {preview.rows.map((r, i) => (
              <li className="ap-approval-prow" key={i}>
                {r.key ? <span className="ap-approval-prow-k t-label-s">{r.key}</span> : null}
                <span className={`ap-approval-prow-v ${preview.mono ? 't-mono-xs' : 't-body-s'}`}>{r.value}</span>
              </li>
            ))}
          </ul>
        )}
      </div>
      {/* @APPEND-APPROVAL-CARD-4 */}

      <p className="ap-approval-cons t-body-s">
        <span className="ap-approval-cons-part">
          <ResidencyGlyph residency={residencyGlyphKind(approval.residency)} size={12} label={residencyWord(approval.residency)} />
          <span>{cons.residencyText}</span>
        </span>
        <span className="ap-approval-cons-part" data-danger={cons.reversible ? 'false' : 'true'}>
          {cons.reversible
            ? <RotateCcw size={12} absoluteStrokeWidth aria-hidden="true" />
            : <AlertTriangle size={12} absoluteStrokeWidth aria-hidden="true" />}
          <span>{cons.reversibleText}</span>
        </span>
      </p>

      <div className="ap-approval-actions">
        <button type="button" className="ap-approval-btn ap-approval-btn--deny"
          onClick={() => setDenyOpen((o) => !o)} aria-expanded={denyOpen} aria-haspopup="menu">
          <Ban size={15} absoluteStrokeWidth aria-hidden="true" /> Deny
        </button>
        {editable ? (
          <button type="button" className="ap-approval-btn ap-approval-btn--edit"
            onClick={() => (editing ? setEditing(false) : startEdit())}>
            <Pencil size={15} absoluteStrokeWidth aria-hidden="true" /> {editing ? 'Cancel edit' : 'Edit'}
          </button>
        ) : null}
        <button type="button" className="ap-approval-btn ap-approval-btn--approve"
          onClick={approve} disabled={!armed}>
          <Check size={15} absoluteStrokeWidth aria-hidden="true" /> {editing ? `${label} (edited)` : label}
        </button>
      </div>
      {!armed ? <p className="ap-approval-hint t-mono-xs">Reading the details…</p> : null}

      {denyOpen ? (
        <div className="ap-approval-deny" role="menu" aria-label="Deny options">
          {DENY_CHOICES.map((c) => (
            <button type="button" role="menuitem" key={c.id}
              className="ap-approval-deny-opt t-body-s" onClick={() => deny(c.id)}>{c.label}</button>
          ))}
        </div>
      ) : null}

      {rememberOpts.length > 0 ? (
        <div className="ap-approval-remember">
          {rememberOpts.map((o) => (
            <label className="ap-approval-check t-body-s" key={o.scope}>
              <input type="checkbox" checked={remembered.has(o.scope)} onChange={() => toggleRemember(o.scope)} />
              <span>{o.label}</span>
            </label>
          ))}
        </div>
      ) : null}
    </section>
  )
}
