// Rail icons (PRD §13.23). One library — Lucide with `absoluteStrokeWidth` — plus two
// custom brand glyphs drawn on the same 24px grid with the same 2px stroke, round caps
// and joins: `i-command` (the aperture) and `i-agents` (two nested aperture brackets).
// All use `currentColor`; no emoji anywhere. `RailGlyph` resolves an icon id to a node.
import {
  ListChecks,
  Monitor,
  Folder,
  BookOpen,
  Workflow,
  Blocks,
  Cpu,
  Settings2,
  type LucideIcon,
} from 'lucide-react'

export interface GlyphProps {
  size?: number
  strokeWidth?: number
  className?: string
}

/** `i-command`: the aperture — a lens rim with the three-blade iris (brand home glyph). */
export function CommandGlyph({ size = 24, strokeWidth = 2, className }: GlyphProps): React.JSX.Element {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden="true"
    >
      <circle cx="12" cy="12" r="10" />
      <path d="M14.31 8 20.05 17.94" />
      <path d="M9.69 8H21.17" />
      <path d="M7.38 12 13.12 2.06" />
      <path d="M9.69 16 3.95 6.06" />
      <path d="M14.31 16H2.83" />
      <path d="M16.62 12 10.88 21.94" />
    </svg>
  )
}
/** `i-agents`: two nested aperture brackets — a smaller bracket pair inside a larger one. */
export function AgentsGlyph({ size = 24, strokeWidth = 2, className }: GlyphProps): React.JSX.Element {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden="true"
    >
      <path d="M8.5 4 H5 V20 H8.5" />
      <path d="M15.5 4 H19 V20 H15.5" />
      <path d="M11 8 H9.5 V16 H11" />
      <path d="M13 8 H14.5 V16 H13" />
    </svg>
  )
}

/** Lucide glyphs for the remaining rail destinations (§13.23), keyed by icon id. */
const LUCIDE_BY_ID: Record<string, LucideIcon> = {
  'i-tasks': ListChecks,
  'i-computer': Monitor,
  'i-files': Folder,
  'i-context': BookOpen,
  'i-automations': Workflow,
  'i-skills': Blocks,
  'i-models': Cpu,
  'i-settings': Settings2,
}
export interface RailGlyphProps extends GlyphProps {
  /** Icon id from §13.23, e.g. `i-command`, `i-tasks`. */
  icon: string
}

/**
 * Resolve a §13.23 rail icon id to its glyph node: the two custom brand glyphs, else the
 * mapped Lucide icon (drawn with `absoluteStrokeWidth` so the 2px stroke holds at any size).
 * An unknown id renders nothing visible, so a missing mapping never throws in the Rail.
 */
export function RailGlyph({ icon, size = 20, strokeWidth = 2, className }: RailGlyphProps): React.JSX.Element {
  // Only forward className when set — exactOptionalPropertyTypes rejects an explicit
  // `className={undefined}` against a `className?: string` prop.
  const cls = className !== undefined ? { className } : {}
  if (icon === 'i-command') return <CommandGlyph size={size} strokeWidth={strokeWidth} {...cls} />
  if (icon === 'i-agents') return <AgentsGlyph size={size} strokeWidth={strokeWidth} {...cls} />
  const Lucide = LUCIDE_BY_ID[icon]
  if (Lucide) {
    return <Lucide size={size} strokeWidth={strokeWidth} absoluteStrokeWidth {...cls} aria-hidden="true" />
  }
  return <span {...cls} aria-hidden="true" />
}
