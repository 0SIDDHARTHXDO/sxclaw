import {
  Check,
  CircleSlash,
  Cog,
  CreditCard,
  Download,
  Eye,
  FileCheck,
  KeyRound,
  MousePointerClick,
  Package,
  Pencil,
  Send,
  SlidersHorizontal,
  Trash2,
  TriangleAlert
} from 'lucide-react'
import type { ActionCategory } from '@openassist/shared-contracts'
import { RunningArc } from './SpineGlyph'
import { ActivityGlyph, type GlyphKind } from '../motion/ActivityGlyph'

export type ToolCallStatus = 'streaming' | 'completed' | 'interrupted' | 'error'

interface ToolCallCardProps {
  title: string
  detail: string
  status: ToolCallStatus
  // The tool's Sentinel action category, when the transcript knows it. Absent for
  // rows written before categories were recorded, so the card falls back to the
  // plain status glyph rather than guessing a type. `| undefined` is explicit so
  // the caller may forward an optional field under exactOptionalPropertyTypes.
  category?: ActionCategory | undefined
  labels: {
    running: string
    completed: string
    interrupted: string
    failed: string
  }
}

function statusLabel(status: ToolCallStatus, labels: ToolCallCardProps['labels']): string {
  switch (status) {
    case 'streaming':
      return labels.running
    case 'completed':
      return labels.completed
    case 'interrupted':
      return labels.interrupted
    case 'error':
      return labels.failed
  }
}

// One glyph per Sentinel action category. Keyed off the enum as a Record so a new
// category cannot ship without a real icon here — tsc fails until it is added.
// The E25 environment categories each get their own glyph because the consent sheet
// and the ledger say what KIND of install/change was authorized, not just "system".
const CATEGORY_ICON: Record<ActionCategory, React.JSX.Element> = {
  read: <Eye size={13} />,
  write: <Pencil size={13} />,
  delete: <Trash2 size={13} />,
  external_send: <Send size={13} />,
  payment: <CreditCard size={13} />,
  credential: <KeyRound size={13} />,
  system_change: <Cog size={13} />,
  computer_input: <MousePointerClick size={13} />,
  'runtime.install': <Download size={13} />,
  'package.install': <Package size={13} />,
  'env.system_change': <SlidersHorizontal size={13} />,
  'script.approve': <FileCheck size={13} />
}

function settledStatusIcon(status: Exclude<ToolCallStatus, 'streaming'>): React.JSX.Element {
  switch (status) {
    case 'completed':
      return <Check size={13} />
    case 'interrupted':
      return <CircleSlash size={13} />
    case 'error':
      return <TriangleAlert size={13} />
  }
}

/**
 * The leading glyph. While the tool runs, motion is the priority signal, so it is
 * the animated arc. Once the tool settles, the durable identity — what KIND of
 * action this was — is more useful for scanning a transcript, so the badge shows
 * the category icon (tinted to the outcome by the card's `data-status`), with the
 * outcome itself still carried in words by the state label. Without a known
 * category it falls back to the plain check / slash / triangle.
 */
// While a tool RUNS, the motion graphic names the KIND of work (a scanning page
// for reads, a tracing pen for writes, a sealing shield for installs) — the
// category glyph rides its own atelier animation. The PRD arc stays as the
// fallback for rows without a known category.
const CATEGORY_GLYPH: Partial<Record<ActionCategory, GlyphKind>> = {
  read: 'file',
  write: 'patch',
  delete: 'tool',
  external_send: 'tool',
  payment: 'approval',
  credential: 'approval',
  system_change: 'tool',
  computer_input: 'tool',
  'runtime.install': 'verify',
  'package.install': 'verify',
  'env.system_change': 'tool',
  'script.approve': 'approval'
}

function leadingIcon(status: ToolCallStatus, category: ActionCategory | undefined): React.JSX.Element {
  if (status === 'streaming') {
    const glyph = category === undefined ? undefined : CATEGORY_GLYPH[category]
    return glyph === undefined ? <RunningArc size={14} /> : <ActivityGlyph kind={glyph} size={14} />
  }
  if (category !== undefined) return CATEGORY_ICON[category]
  return settledStatusIcon(status)
}

export function ToolCallCard({ title, detail, status, category, labels }: ToolCallCardProps): React.JSX.Element {
  const label = statusLabel(status, labels)

  return (
    <article className="tool-call-card" data-status={status}>
      <span className="tool-call-icon" aria-hidden>
        {leadingIcon(status, category)}
      </span>
      <span className="tool-call-body">
        <strong className="tool-call-title">{title}</strong>
        {detail.length > 0 && (
          <span className="tool-call-detail" title={detail}>
            {detail}
          </span>
        )}
      </span>
      <span className="tool-call-state" aria-live="polite">
        {label}
      </span>
    </article>
  )
}
