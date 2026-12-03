// Checkpoint row (PRD §10.3 "Checkpoint row"). A restore point the agent wrote after a step's
// effects committed: a bracket glyph, the word "Checkpoint", and — revealed on hover/focus — a
// "Restore to here" control whose confirmation lists exactly how many files revert
// (stepTrackModel.restoreConfirmPhrase). Sits at the end of an expanded Step's action list.
import { RotateCcw } from 'lucide-react'
import { restoreConfirmPhrase, type CheckpointState } from '../runtime'

export interface CheckpointRowProps {
  checkpoint: CheckpointState
  onRestore?: (checkpoint: CheckpointState) => void
  className?: string
}

/** A small left square-bracket [ marking the save point on the track. */
function Bracket(): React.JSX.Element {
  return (
    <svg width={14} height={14} viewBox="0 0 14 14" fill="none" aria-hidden="true">
      <path d="M9.5 2 H4 V12 H9.5" stroke="var(--seal-400)" strokeWidth={1.5} strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}

export function CheckpointRow({ checkpoint, onRestore, className }: CheckpointRowProps): React.JSX.Element {
  const confirm = restoreConfirmPhrase(checkpoint.filesChanged)
  return (
    <div className={`ap-checkpoint${className ? ` ${className}` : ''}`} role="treeitem" aria-selected="false" aria-label={`Checkpoint · ${checkpoint.filesChanged} files`}>
      <span className="ap-checkpoint-bracket">
        <Bracket />
      </span>
      <span className="ap-checkpoint-label t-label-s">Checkpoint</span>
      <button
        type="button"
        className="ap-checkpoint-restore t-label-s"
        title={confirm}
        aria-label={confirm}
        onClick={() => onRestore?.(checkpoint)}
      >
        <RotateCcw size={12} absoluteStrokeWidth />
        Restore to here
      </button>
    </div>
  )
}
