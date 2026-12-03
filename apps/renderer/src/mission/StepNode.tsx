// Step node (PRD §10.3 state table). The 12 px mark drawn on the track line for each step
// state: hollow ring (pending), breathing volt ring + dot (active), amber diamond (waiting),
// filled seal with a check (done), red circle with an x (failed), dashed ring (skipped),
// iris ring (replanned). Pure SVG on a 16 px grid (node centred at 8,8, r=6). The active
// ring's 60→100% breathe over 1.2 s lives in mission.css (.ap-node-breathe).
import type { StepNodeShape } from '../runtime'

export interface StepNodeProps { shape: StepNodeShape; className?: string }

function nodeBody(shape: StepNodeShape): React.JSX.Element {
  switch (shape) {
    case 'ring':
      return <circle cx={8} cy={8} r={6} fill="none" stroke="var(--text-tertiary)" strokeWidth={1.5} />
    case 'volt-ring':
      return (
        <>
          <circle className="ap-node-breathe" cx={8} cy={8} r={6} fill="none" stroke="var(--volt-500)" strokeWidth={1.5} />
          <circle cx={8} cy={8} r={2} fill="var(--volt-500)" />
        </>
      )
    case 'diamond':
      return <rect x={3} y={3} width={10} height={10} rx={1} fill="var(--amber-400)" transform="rotate(45 8 8)" />
    case 'seal':
      return (
        <>
          <circle cx={8} cy={8} r={6} fill="var(--seal-500)" />
          <path d="M5 8.2 L7.1 10.3 L11 5.9" fill="none" stroke="var(--surface-stage)" strokeWidth={1.6} strokeLinecap="round" strokeLinejoin="round" />
        </>
      )
    case 'error':
      return (
        <>
          <circle cx={8} cy={8} r={6} fill="var(--red-500)" />
          <path d="M5.6 5.6 L10.4 10.4 M10.4 5.6 L5.6 10.4" stroke="var(--surface-stage)" strokeWidth={1.6} strokeLinecap="round" />
        </>
      )
    case 'dashed-ring':
      return <circle cx={8} cy={8} r={6} fill="none" stroke="var(--text-tertiary)" strokeWidth={2} strokeDasharray="2 2" />
    case 'iris-ring':
      return <circle cx={8} cy={8} r={6} fill="none" stroke="var(--iris-400)" strokeWidth={1.5} />
  }
}

export function StepNode({ shape, className }: StepNodeProps): React.JSX.Element {
  return (
    <span className={`ap-node${className ? ` ${className}` : ''}`} data-shape={shape} aria-hidden="true">
      <svg width={16} height={16} viewBox="0 0 16 16" fill="none">{nodeBody(shape)}</svg>
    </span>
  )
}
