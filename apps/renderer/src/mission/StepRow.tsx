// Step Row (PRD §10.3 "Step Row anatomy"). Collapsed it is a 52 px two-line row: Line 1 = node +
// zero-padded step number + title + (right) duration and action count; Line 2 = the "Why:" one-line
// rationale. Expanding reveals the step's Action Rows (indented, in a role=group) followed by a
// Checkpoint row. Pending rows render at 56% opacity; the node shape encodes the step state. The
// row is a tree node (role=treeitem, aria-expanded) — the StepTrack owns roving focus and keys.
import { ChevronRight } from 'lucide-react'
import { StepNode } from './StepNode'
import { ActionRow } from './ActionRow'
import { CheckpointRow } from './CheckpointRow'
import {
  actionCountPhrase, formatRunDuration, stepDurationMs, stepNodeShape, stepNumberLabel,
  stepRowDimmed, type CheckpointState, type Id, type StepView,
} from '../runtime'

export interface StepRowProps {
  view: StepView
  expanded: boolean
  onToggle: (stepId: Id) => void
  segment?: 'completed' | 'default'
  first?: boolean
  checkpoint?: CheckpointState
  onRestore?: (checkpoint: CheckpointState) => void
  /** Roving tabindex assigned by the StepTrack (0 for the focused row, -1 otherwise). */
  tabIndex?: number
  className?: string
}

export function StepRow(props: StepRowProps): React.JSX.Element {
  const { view, expanded, onToggle, segment = 'default', first = false, checkpoint, onRestore, tabIndex = -1, className } = props
  const { step, actions, rows } = view
  const expandable = rows.length > 0 || checkpoint !== undefined
  const durMs = stepDurationMs(actions)
  const number = stepNumberLabel(step.index)
  return (
    <div
      className={`ap-srow-wrap${className ? ` ${className}` : ''}`}
      role="treeitem"
      aria-selected="false"
      data-status={step.status}
      data-step-id={step.stepId}
      data-dimmed={stepRowDimmed(step.status) ? 'true' : 'false'}
      tabIndex={tabIndex}
      {...(expandable ? { 'aria-expanded': expanded } : {})}
    >
      <div className="ap-srow" data-expandable={expandable ? 'true' : 'false'} onClick={expandable ? () => onToggle(step.stepId) : undefined}>
        <span className="ap-srow-rail" data-segment={segment} data-first={first ? 'true' : 'false'} aria-hidden="true">
          <StepNode shape={stepNodeShape(step.status)} />
        </span>
        <span className="ap-srow-body">
          <span className="ap-srow-line1">
            {expandable ? <ChevronRight className="ap-srow-chev" size={14} absoluteStrokeWidth aria-hidden="true" data-open={expanded ? 'true' : 'false'} /> : <span className="ap-srow-chev" aria-hidden="true" />}
            <span className="ap-srow-num t-mono-xs">{number}</span>
            <span className="ap-srow-title t-body-m">{step.title || `Step ${number}`}</span>
            <span className="ap-srow-meta">
              {durMs > 0 ? <span className="ap-srow-dur t-mono-xs">{formatRunDuration(durMs)}</span> : null}
              {actions.length > 0 ? <span className="ap-srow-count t-caps-xs">{actionCountPhrase(actions.length)}</span> : null}
            </span>
          </span>
          {step.rationale ? <span className="ap-srow-why t-body-s"><span className="ap-srow-why-k">Why:</span> {step.rationale}</span> : null}
          {step.revisedFrom ? <span className="ap-srow-revised t-caps-xs">Revised from “{step.revisedFrom}”</span> : null}
        </span>
      </div>
      {expandable && expanded ? (
        <div className="ap-srow-children" role="group">
          {rows.map((item) => (
            <ActionRow key={item.type === 'aggregate' ? `agg:${item.seq}` : item.action.actionId} item={item} />
          ))}
          {checkpoint ? <CheckpointRow checkpoint={checkpoint} {...(onRestore ? { onRestore } : {})} /> : null}
        </div>
      ) : null}
    </div>
  )
}
