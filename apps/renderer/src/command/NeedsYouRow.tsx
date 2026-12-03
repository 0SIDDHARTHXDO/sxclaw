// Needs You row (PRD §9.6, §9.12, §9.13). A 32 px row with a 2 px amber left bar, a
// core.s in Waiting, the task title, the pending question in text.secondary, and a
// right-aligned Review (secondary) plus — only when the approval is low risk — Approve
// (primary). Enter on a focused row opens Review; "A" approves when the row allows it.
import { useCallback } from 'react'
import { Core } from '../aperture'
import type { NeedsYouItem } from './sectionsModel'
import { workspaceTintVar } from './workspaceSelectorModel'

export interface NeedsYouRowProps {
  item: NeedsYouItem
  /** Show the owning-workspace dot (cross-workspace viewing). */
  showWorkspaceDot?: boolean
  onReview: (item: NeedsYouItem) => void
  onApprove: (item: NeedsYouItem) => void
  className?: string
}

export function NeedsYouRow(props: NeedsYouRowProps): React.JSX.Element {
  const { item, showWorkspaceDot = false, onReview, onApprove, className } = props

  const onKeyDown = useCallback(
    (e: React.KeyboardEvent): void => {
      if (e.key === 'Enter') {
        e.preventDefault()
        onReview(item)
      } else if ((e.key === 'a' || e.key === 'A') && item.lowRisk) {
        e.preventDefault()
        onApprove(item)
      }
    },
    [item, onReview, onApprove],
  )

  return (
    <div
      className={`ap-nrow${className ? ` ${className}` : ''}`}
      role="listitem"
      tabIndex={0}
      onKeyDown={onKeyDown}
    >
      <span className="ap-nrow-bar" aria-hidden="true" />
      <span className="ap-nrow-core" aria-hidden="true">
        <Core state="waiting" size="s" />
      </span>
      {showWorkspaceDot && item.workspaceTint ? (
        <span className="ap-nrow-ws" aria-hidden="true" style={{ background: workspaceTintVar(item.workspaceTint) }} />
      ) : null}
      <span className="ap-nrow-title">{item.title}</span>
      <span className="ap-nrow-question">{item.question}</span>
      <span className="ap-nrow-actions">
        <button type="button" className="ap-row-btn ap-row-btn--secondary" onClick={() => onReview(item)}>
          Review
        </button>
        {item.lowRisk ? (
          <button type="button" className="ap-row-btn ap-row-btn--primary" onClick={() => onApprove(item)}>
            Approve
          </button>
        ) : null}
      </span>
    </div>
  )
}
