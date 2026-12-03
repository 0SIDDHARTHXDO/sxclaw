// Custody glyph (PRD 3.6 + 13.23 + 13.29). One monitor outline carries all eight custody
// states; the inner mark cross-fades (140 ms) and the outline colour transitions (220 ms)
// between states, matching the large-glyph morph described for the Computer screen (§11).
// Drawn on the shared 24 px icon grid with round caps/joins. Every state mark is rendered
// and toggled by opacity (via data-custody on the root) so the swap is a true cross-fade,
// never a pop. Colour is carried by --custody-color so the outline can transition smoothly.
import { custodyColor, type CustodyState } from './custodyModel'

export interface CustodyGlyphProps {
  state: CustodyState
  size?: number
  /** Accessible label. Omit when custody text sits beside the glyph (then it's decorative). */
  label?: string
  className?: string
}

// Inner mark per state, centred in the screen area (~cx 12, cy 10.5). Each is wrapped by
// the caller in a <g data-mark> so CSS can cross-fade them. Colours are the mark's own;
// the monitor outline uses --custody-color and transitions between states.
const MARKS: Record<CustodyState, React.JSX.Element> = {
  off: <line x1={6.5} y1={14.5} x2={17.5} y2={6.5} stroke="var(--text-tertiary)" strokeWidth={1.75} strokeLinecap="round" />,
  permission: <circle cx={17.5} cy={6} r={2.2} fill="var(--amber-400)" />,
  ready: <circle cx={12} cy={10.5} r={2.1} fill="var(--volt-300)" />,
  // Agent: a small aperture — a ring with three gaps, echoing the Core.
  agent: <circle cx={12} cy={10.5} r={3.1} fill="none" stroke="var(--volt-500)" strokeWidth={1.6} strokeLinecap="round" strokeDasharray="3.4 2.1" />,
  // User: a cursor pointer, filled white.
  user: <path d="M10 7 L15.5 10.2 L12.7 11 L14 14 L12.4 14.7 L11.1 11.7 L9 13 Z" fill="#FFFFFF" />,
  // Paused: two bars.
  paused: (
    <>
      <rect x={10} y={7.5} width={1.7} height={6} rx={0.6} fill="var(--neutral-300)" />
      <rect x={12.8} y={7.5} width={1.7} height={6} rx={0.6} fill="var(--neutral-300)" />
    </>
  ),
  // Approval: an exclamation, amber.
  approval: (
    <>
      <line x1={12} y1={6.6} x2={12} y2={11.4} stroke="var(--amber-400)" strokeWidth={1.9} strokeLinecap="round" />
      <circle cx={12} cy={13.9} r={1.15} fill="var(--amber-400)" />
    </>
  ),
  // Denied: a red cross.
  denied: (
    <>
      <line x1={8.5} y1={7} x2={15.5} y2={14} stroke="var(--red-400)" strokeWidth={1.9} strokeLinecap="round" />
      <line x1={15.5} y1={7} x2={8.5} y2={14} stroke="var(--red-400)" strokeWidth={1.9} strokeLinecap="round" />
    </>
  ),
}

const MARK_ORDER: CustodyState[] = ['off', 'permission', 'ready', 'agent', 'user', 'paused', 'approval', 'denied']

export function CustodyGlyph({ state, size = 16, label, className }: CustodyGlyphProps): React.JSX.Element {
  const aria = label ? { role: 'img', 'aria-label': label } : { 'aria-hidden': true as const }
  const style = { '--custody-color': custodyColor(state) } as React.CSSProperties & Record<string, string>
  return (
    <svg
      className={`custody-glyph${className ? ` ${className}` : ''}`}
      data-custody={state}
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      style={style}
      {...aria}
    >
      {/* Monitor outline: screen + neck + base. Colour transitions via --custody-color. */}
      <g className="custody-glyph-outline" stroke="var(--custody-color)" strokeWidth={1.75} strokeLinecap="round" strokeLinejoin="round">
        <rect x={3} y={4} width={18} height={13} rx={2} fill="none" />
        <line x1={12} y1={17} x2={12} y2={20} />
        <line x1={8} y1={20.5} x2={16} y2={20.5} />
      </g>
      {MARK_ORDER.map((s) => (
        <g key={s} className="custody-glyph-mark" data-mark={s}>
          {MARKS[s]}
        </g>
      ))}
    </svg>
  )
}
