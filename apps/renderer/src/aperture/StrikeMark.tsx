// Strike Mark (PRD 3.3, place 2 of 3). Left on a timeline row after its action
// committed: three strokes, each 7 px long and 1.5 px thick, slanted 60° (bottom-left
// to top-right), 3 px apart. Each draws in with stroke-dashoffset 7→0 over 140 ms,
// staggered 35 ms; after 1.2 s the mark settles to text-tertiary at 60% and stays as a
// permanent record. volt-400 normally, amber-400 for destructive/outbound actions
// (they passed an approval). Coalesced bursts show a mono "×N" label. Reduced motion
// replaces the draw-in with an instant colour flash (6.11). The draw/settle/flash
// timing lives in aperture.css; this component owns the geometry and the count label.
import type { StrikeTone } from './strikeController'

export interface StrikeMarkProps {
  /** volt for ordinary commits, amber for destructive/outbound ones (3.3). */
  tone?: StrikeTone
  /** Commits coalesced into this mark; >1 renders a mono "×N" label (3.3 rate limit). */
  count?: number
  className?: string
}

// Three 7 px strokes at 60°, 3 px apart. In SVG (y down) "up-right" is +x, −y.
// dx = 7·cos60° = 3.5, dy = 7·sin60° = 6.06.
const STROKES = [0, 3, 6].map((dx) => ({ x1: 1 + dx, y1: 9, x2: 4.5 + dx, y2: 2.94 }))

export function StrikeMark({ tone = 'volt', count = 1, className }: StrikeMarkProps): React.JSX.Element {
  const color = tone === 'amber' ? 'var(--amber-400)' : 'var(--volt-400)'
  return (
    <span className={`strike-mark${className ? ` ${className}` : ''}`} data-tone={tone} aria-hidden>
      <svg width={13} height={9} viewBox="0 0 13 10" fill="none" style={{ color }}>
        {STROKES.map((s, i) => (
          <line
            key={i}
            className="strike-mark-stroke"
            x1={s.x1}
            y1={s.y1}
            x2={s.x2}
            y2={s.y2}
            stroke="currentColor"
            strokeWidth={1.5}
            strokeLinecap="round"
            pathLength={7}
            style={{ animationDelay: `${i * 35}ms` }}
          />
        ))}
      </svg>
      {count > 1 && <span className="strike-mark-count">×{count}</span>}
    </span>
  )
}
