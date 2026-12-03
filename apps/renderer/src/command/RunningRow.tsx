// Running Now row (PRD §9.6, §13.20). A 52 px two-line row for one live run: a core.s
// showing progress, the task title, the current step in text.secondary, a 48-tick progress
// bar, elapsed time in mono, a custody glyph when the run holds the computer, and hover
// actions Pause and Stop. Clicking the row opens Mission Control; the hover buttons stop
// propagation so they act without navigating.
import { useCallback } from 'react'
import { Pause, Square } from 'lucide-react'
import { Core, CustodyGlyph } from '../aperture'
import type { RunningItem } from './sectionsModel'
import { formatElapsed, progressTickCount, stepPhrase, RUN_PROGRESS_TICKS } from './sectionsModel'

export interface RunningRowProps {
  item: RunningItem
  onOpen: (item: RunningItem) => void
  onPause: (item: RunningItem) => void
  onStop: (item: RunningItem) => void
  className?: string
}

export function RunningRow(props: RunningRowProps): React.JSX.Element {
  const { item, onOpen, onPause, onStop, className } = props
  const lit = progressTickCount(item.progress)

  const open = useCallback(() => onOpen(item), [onOpen, item])
  const onKeyDown = useCallback(
    (e: React.KeyboardEvent): void => {
      if (e.key === 'Enter') {
        e.preventDefault()
        onOpen(item)
      }
    },
    [onOpen, item],
  )
  const stop = useCallback(
    (e: React.MouseEvent, fn: (i: RunningItem) => void): void => {
      e.stopPropagation()
      fn(item)
    },
    [item],
  )

  return (
    <div
      className={`ap-rrow${className ? ` ${className}` : ''}`}
      role="listitem"
      tabIndex={0}
      onClick={open}
      onKeyDown={onKeyDown}
    >
      <span className="ap-rrow-core" aria-hidden="true">
        <Core state={item.state} progress={item.progress} custody={item.holdsComputer} size="s" />
      </span>
      <div className="ap-rrow-body">
        <div className="ap-rrow-line1">
          <span className="ap-rrow-title">{item.title}</span>
          <span className="ap-rrow-meta">
            {item.holdsComputer ? (
              <span className="ap-rrow-custody" aria-hidden="true" title="This run holds the computer">
                <CustodyGlyph state="agent" size={14} />
              </span>
            ) : null}
            <span className="ap-rrow-elapsed t-mono-xs">{formatElapsed(item.elapsedSeconds)}</span>
          </span>
          <span className="ap-rrow-hover">
            <button type="button" className="ap-row-icon" title="Pause" onClick={(e) => stop(e, onPause)}>
              <Pause size={14} absoluteStrokeWidth />
            </button>
            <button type="button" className="ap-row-icon" title="Stop" onClick={(e) => stop(e, onStop)}>
              <Square size={14} absoluteStrokeWidth />
            </button>
          </span>
        </div>
        <div className="ap-rrow-line2">
          <span className="ap-rrow-step">{stepPhrase(item)}</span>
          <span
            className="ap-rrow-bar"
            role="progressbar"
            aria-valuenow={lit}
            aria-valuemin={0}
            aria-valuemax={RUN_PROGRESS_TICKS}
          >
            {Array.from({ length: RUN_PROGRESS_TICKS }, (_, i) => (
              <span key={i} className="ap-rrow-tick" data-lit={i < lit ? 'true' : 'false'} aria-hidden="true" />
            ))}
          </span>
        </div>
      </div>
    </div>
  )
}
