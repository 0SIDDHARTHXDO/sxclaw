// Action Row (PRD §10.3 "Action Row anatomy"). A 30 px (--row-action) row inside an expanded
// Step: [Mark 16px | Kind glyph 16px | Description | Residency 12px | Duration 48px]. The Mark is
// a Strike Mark for a committed effect, a 4 px dot for a read-only action, or a hollow pending
// ring for an effect not yet committed (runsStore.actionMark). An aggregate row collapses ≥4
// same-kind actions on one target/folder into one counted row (stepTrackModel.aggregateActions).
// Presentation only — every value comes from the pure models; nothing is inferred here.
import {
  MousePointerClick, Keyboard, FileText, FilePen, Compass, SquareTerminal,
  Camera, Hourglass, MessageCircleQuestion, Send, type LucideIcon,
} from 'lucide-react'
import { StrikeMark } from '../aperture/StrikeMark'
import { ResidencyGlyph } from '../aperture/ResidencyGlyph'
import {
  ACTION_KIND_GLYPH, actionDescription, actionMark, aggregatePhrase, formatActionDuration,
  residencyGlyphKind, showsResidency, type ActionKind, type ActionRowItem, type ActionState,
} from '../runtime'

const GLYPH: Record<string, LucideIcon> = {
  MousePointerClick, Keyboard, FileText, FilePen, Compass,
  SquareTerminal, Camera, Hourglass, MessageCircleQuestion, Send,
}
/** Aggregate kinds whose mark is a read-only dot rather than a committed Strike Mark. */
const AGG_DOT_KINDS: ReadonlySet<ActionKind> = new Set(['read', 'screenshot', 'wait', 'ask'])

export interface ActionRowProps { item: ActionRowItem; className?: string }

function KindGlyph({ kind }: { kind: ActionKind }): React.JSX.Element {
  const Glyph = GLYPH[ACTION_KIND_GLYPH[kind]] ?? FileText
  return <span className="ap-arow-glyph" aria-hidden="true"><Glyph size={14} absoluteStrokeWidth /></span>
}

function Mark(props: { mark: 'strike' | 'dot' | 'pending'; tone: 'volt' | 'amber'; count: number }): React.JSX.Element {
  if (props.mark === 'strike') return <span className="ap-arow-mark"><StrikeMark tone={props.tone} count={props.count} /></span>
  return <span className="ap-arow-mark" aria-hidden="true"><span className={props.mark === 'dot' ? 'ap-arow-dot' : 'ap-arow-pending'} /></span>
}

export function ActionRow({ item, className }: ActionRowProps): React.JSX.Element {
  const cls = `ap-arow${className ? ` ${className}` : ''}`
  if (item.type === 'aggregate') {
    return (
      <div className={cls} role="treeitem" aria-selected="false" data-agg="true" aria-label={aggregatePhrase(item)}>
        <Mark mark={AGG_DOT_KINDS.has(item.actionKind) ? 'dot' : 'strike'} tone={item.anyOffDevice ? 'amber' : 'volt'} count={item.count} />
        <KindGlyph kind={item.actionKind} />
        <span className="ap-arow-desc t-body-s"><span className="ap-arow-agg">{aggregatePhrase(item)}</span></span>
        {item.anyOffDevice
          ? <ResidencyGlyph residency="cloud" size={12} className="ap-arow-res" label="sent off-device" />
          : <span className="ap-arow-res" aria-hidden="true" />}
        <span className="ap-arow-dur t-mono-xs">{formatActionDuration(item.totalDurationMs)}</span>
      </div>
    )
  }
  const a: ActionState = item.action
  const desc = actionDescription(a)
  const dur = a.durationMs !== undefined ? formatActionDuration(a.durationMs) : ''
  const running = a.status === 'started'
  return (
    <div
      className={cls}
      role="treeitem"
      aria-selected="false"
      data-status={a.status}
      {...(a.destructive ? { 'data-destructive': 'true' } : {})}
      {...(a.retrying ? { 'data-retrying': 'true' } : {})}
      aria-label={`${desc.verb} ${desc.target}${desc.location ? `, ${desc.location}` : ''}`}
    >
      <Mark mark={actionMark(a)} tone={a.destructive ? 'amber' : 'volt'} count={1} />
      <KindGlyph kind={a.kind} />
      <span className="ap-arow-desc t-body-s">
        <span className="ap-arow-verb">{desc.verb}</span>{' '}
        <span className="ap-arow-target">{desc.target}</span>
        {desc.location ? <span className="ap-arow-loc t-mono-xs">{desc.location}</span> : null}
      </span>
      {showsResidency(a)
        ? <ResidencyGlyph residency={residencyGlyphKind(a.residency)} size={12} className="ap-arow-res" label={`residency: ${a.residency}`} />
        : <span className="ap-arow-res" aria-hidden="true" />}
      <span className="ap-arow-dur t-mono-xs" data-running={running ? 'true' : 'false'}>{dur}</span>
    </div>
  )
}
