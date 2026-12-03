// Readiness row (PRD §9.6, §9.10). Shown only when something is not ready: a model not
// connected, computer access not granted, files still indexing (with a tick bar and
// percentage), or a capability needing re-authentication. Each row leads with a kind glyph,
// states the problem, and offers exactly one action button. The indexing row also shows a
// progress tick bar and percent.
import { Server, Monitor, Database, KeyRound, type LucideIcon } from 'lucide-react'
import type { ReadinessItem, ReadinessKind } from './sectionsModel'
import { percentPhrase, progressTickCount } from './sectionsModel'

const KIND_GLYPH: Record<ReadinessKind, LucideIcon> = {
  model: Server,
  computer: Monitor,
  index: Database,
  reauth: KeyRound,
}

const READINESS_BAR_TICKS = 24

export interface ReadinessRowProps {
  item: ReadinessItem
  onAction: (item: ReadinessItem) => void
  className?: string
}

export function ReadinessRow(props: ReadinessRowProps): React.JSX.Element {
  const { item, onAction, className } = props
  const Glyph = KIND_GLYPH[item.kind]
  const showBar = item.kind === 'index' && item.progress !== undefined
  const lit = showBar ? progressTickCount(item.progress ?? 0, READINESS_BAR_TICKS) : 0

  return (
    <div className={`ap-krow${className ? ` ${className}` : ''}`} role="listitem" data-kind={item.kind}>
      <span className="ap-krow-glyph" aria-hidden="true">
        <Glyph size={14} absoluteStrokeWidth />
      </span>
      <span className="ap-krow-label">{item.label}</span>
      {showBar ? (
        <span className="ap-krow-progress">
          <span
            className="ap-krow-bar"
            role="progressbar"
            aria-valuenow={Math.round((item.progress ?? 0) * 100)}
            aria-valuemin={0}
            aria-valuemax={100}
          >
            {Array.from({ length: READINESS_BAR_TICKS }, (_, i) => (
              <span key={i} className="ap-krow-tick" data-lit={i < lit ? 'true' : 'false'} aria-hidden="true" />
            ))}
          </span>
          <span className="ap-krow-percent t-mono-xs">{percentPhrase(item.progress ?? 0)}</span>
        </span>
      ) : null}
      <button type="button" className="ap-row-btn ap-row-btn--secondary ap-krow-action" onClick={() => onAction(item)}>
        {item.actionLabel}
      </button>
    </div>
  )
}
