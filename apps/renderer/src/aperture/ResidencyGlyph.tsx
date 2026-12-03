// Residency glyph (PRD 3.7). Shows where data is processed, replacing generic green
// "secure" badges with a precise glyph. Drawn on a 16 px icon grid with a 1.5 px
// stroke and round joins: a 12×12 rounded-square outline (radius 2) plus a filled 5×5
// square whose position and colour encode residency. Appears as the leading element on
// chips and as a 2 px left stripe on rows (the stripe is applied by the row, not here).
export type Residency = 'local' | 'cloud' | 'hybrid' | 'offline' | 'permission'

export interface ResidencyGlyphProps {
  residency: Residency
  size?: number
  /** Accessible label. When omitted the glyph is decorative (text usually sits beside it). */
  label?: string
  className?: string
}

const LOCAL = 'var(--residency-local)' // signal cyan
const CLOUD = 'var(--residency-cloud)' // iris violet
const OFFLINE = 'var(--text-tertiary)'
const WAITING = 'var(--state-waiting)'

// The shared 12×12 outline (centre 8,8) and the centred inner 5×5 square.
function outline(stroke: string, dashed = false): React.JSX.Element {
  return (
    <rect
      x={2}
      y={2}
      width={12}
      height={12}
      rx={2}
      fill="none"
      stroke={stroke}
      strokeWidth={1.5}
      strokeLinejoin="round"
      {...(dashed ? { strokeDasharray: '2 2' } : {})}
    />
  )
}
const innerSquare = (fill: string): React.JSX.Element => <rect x={5.5} y={5.5} width={5} height={5} rx={0.75} fill={fill} />
// The outer 5×5 square sits at the top-right, offset up and right, joined by a line.
const outerSquare = (fill: string): React.JSX.Element => (
  <>
    <line x1={10.5} y1={5.5} x2={12.5} y2={3.5} stroke={fill} strokeWidth={1.5} strokeLinecap="round" />
    <rect x={10.5} y={0.5} width={5} height={5} rx={0.75} fill={fill} />
  </>
)

function glyph(residency: Residency): React.JSX.Element {
  switch (residency) {
    case 'local':
      return (
        <>
          {outline(LOCAL)}
          {innerSquare(LOCAL)}
        </>
      )
    case 'cloud':
      return (
        <>
          {outline(CLOUD)}
          {outerSquare(CLOUD)}
        </>
      )
    case 'hybrid':
      return (
        <>
          {outline(OFFLINE)}
          {innerSquare(LOCAL)}
          {outerSquare(CLOUD)}
        </>
      )
    case 'offline':
      return (
        <>
          {outline(OFFLINE, true)}
          {innerSquare(OFFLINE)}
        </>
      )
    case 'permission':
      return (
        <>
          {outline('var(--text-secondary)')}
          {innerSquare('var(--text-secondary)')}
          <circle cx={13.5} cy={2.5} r={2} fill={WAITING} />
        </>
      )
  }
}

export function ResidencyGlyph({ residency, size = 16, label, className }: ResidencyGlyphProps): React.JSX.Element {
  const aria = label ? { role: 'img', 'aria-label': label } : { 'aria-hidden': true as const }
  return (
    <svg
      className={`residency-glyph${className ? ` ${className}` : ''}`}
      data-residency={residency}
      width={size}
      height={size}
      viewBox="0 0 16 16"
      fill="none"
      {...aria}
    >
      {glyph(residency)}
    </svg>
  )
}
