// System readout (PRD §9.2, §9.7). One caps.xs line sitting 20 px above the Composer:
// "RESEARCH · ON-DEVICE · COMPUTER READY · 2 RUNNING". The workspace segment leads with its
// tint dot; every segment is a popover button (clicking opens the workspace, residency,
// computer, or runs popover — §9.7). Segments are separated by a middot. The line is
// text.tertiary and never dims with the sections.
import type { ReadoutSegment, ReadoutSegmentKind } from './sectionsModel'
import { workspaceTintVar } from './workspaceSelectorModel'

export interface SystemReadoutProps {
  segments: ReadoutSegment[]
  onSegment?: (kind: ReadoutSegmentKind, anchor: HTMLElement) => void
  className?: string
}

export function SystemReadout(props: SystemReadoutProps): React.JSX.Element {
  const { segments, onSegment, className } = props
  return (
    <div className={`ap-readout${className ? ` ${className}` : ''}`} role="group" aria-label="System status">
      {segments.map((seg, i) => (
        <span key={seg.kind} className="ap-readout-seg-wrap">
          {i > 0 ? (
            <span className="ap-readout-sep" aria-hidden="true">
              ·
            </span>
          ) : null}
          <button
            type="button"
            className="ap-readout-seg"
            data-kind={seg.kind}
            onClick={(e) => onSegment?.(seg.kind, e.currentTarget)}
          >
            {seg.kind === 'workspace' && seg.tint ? (
              <span className="ap-readout-dot" aria-hidden="true" style={{ background: workspaceTintVar(seg.tint) }} />
            ) : null}
            <span className="ap-readout-label">{seg.label}</span>
          </button>
        </span>
      ))}
    </div>
  )
}
