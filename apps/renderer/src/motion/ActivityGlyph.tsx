/**
 * Motion-graphic activity glyphs (rc42 Motion Atelier).
 *
 * Each glyph is a small multi-part SVG whose parts animate with atelier
 * keyframes — the AI's REAL activity states get real motion symbols: a pulsing
 * brain for thinking, a sweeping magnifier for search, a scanning page for file
 * reads, a tracing pen for patches, a bubbling flask for tests, a sealing
 * shield for verification. They ride the genuine activity stream; nothing here
 * animates without a real state behind it (RULE A/B).
 */
import type { ReactElement } from 'react'

export type GlyphKind = 'thinking' | 'file' | 'search' | 'patch' | 'test' | 'verify' | 'tool' | 'approval' | 'error' | 'done'

interface ActivityGlyphProps {
  readonly kind: GlyphKind
  /** Rendered size in px (the glyph stays crisp at any size). */
  readonly size?: number
}

const brain = (size: number): ReactElement => (
  <svg className="atelier-glyph" width={size} height={size} viewBox="0 0 16 16" fill="none" aria-hidden="true">
    <path d="M8 2.6c-1.7-1.3-4.4-.6-4.9 1.5-.1.6 0 1.1.2 1.6-1 .8-1.2 2.3-.3 3.3-.5 1.6.7 3.3 2.4 3.4.4 1 1.5 1.6 2.6 1.3V2.6Z" stroke="currentColor" strokeWidth="1.1" strokeLinejoin="round" />
    <path d="M8 2.6c1.7-1.3 4.4-.6 4.9 1.5.1.6 0 1.1-.2 1.6 1 .8 1.2 2.3.3 3.3.5 1.6-.7 3.3-2.4 3.4-.4 1-1.5 1.6-2.6 1.3" stroke="currentColor" strokeWidth="1.1" strokeLinejoin="round" className="atelier-glyph-right" />
    <circle cx="5.4" cy="6.4" r="1" fill="currentColor" className="atelier-syn-1" />
    <circle cx="10.6" cy="8.2" r="1" fill="currentColor" className="atelier-syn-2" />
    <circle cx="7" cy="10.6" r="1" fill="currentColor" className="atelier-syn-3" />
  </svg>
)

const search = (size: number): ReactElement => (
  <svg className="atelier-glyph" width={size} height={size} viewBox="0 0 16 16" fill="none" aria-hidden="true">
    <circle cx="6.8" cy="6.8" r="4.3" stroke="currentColor" strokeWidth="1.2" />
    <path d="m10.2 10.2 3.4 3.4" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" />
    <path d="M6.8 3.4a3.4 3.4 0 0 1 3.4 3.4" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" className="atelier-beam" />
    <circle cx="6.8" cy="6.8" r="1.4" fill="currentColor" className="atelier-find" />
  </svg>
)

const fileRead = (size: number): ReactElement => (
  <svg className="atelier-glyph" width={size} height={size} viewBox="0 0 16 16" fill="none" aria-hidden="true">
    <path d="M4 1.8h5.2L12.6 5v9.2H4V1.8Z" stroke="currentColor" strokeWidth="1.1" strokeLinejoin="round" />
    <path d="M9 2v3.4h3.4" stroke="currentColor" strokeWidth="1.1" strokeLinejoin="round" />
    <path d="M5.6 8h4.8" stroke="currentColor" strokeWidth="1.1" strokeLinecap="round" className="atelier-scan-1" />
    <path d="M5.6 10.2h3.4" stroke="currentColor" strokeWidth="1.1" strokeLinecap="round" className="atelier-scan-2" />
  </svg>
)

const patch = (size: number): ReactElement => (
  <svg className="atelier-glyph" width={size} height={size} viewBox="0 0 16 16" fill="none" aria-hidden="true">
    <path d="m9.4 2.9 3.7 3.7-6.9 6.9-4.3.6.6-4.3 6.9-6.9Z" stroke="currentColor" strokeWidth="1.1" strokeLinejoin="round" />
    <path d="m12.3 5.8-2.1-2.1" stroke="currentColor" strokeWidth="1.1" className="atelier-nib" />
    <path d="M3.2 13.4c2.4.5 4.8.5 7.2 0" stroke="currentColor" strokeWidth="1.1" strokeLinecap="round" strokeDasharray="2 2.4" className="atelier-inkline" />
  </svg>
)

const flask = (size: number): ReactElement => (
  <svg className="atelier-glyph" width={size} height={size} viewBox="0 0 16 16" fill="none" aria-hidden="true">
    <path d="M6.4 1.8h3.2M7 1.8v4L3.6 12a1.6 1.6 0 0 0 1.4 2.4h6a1.6 1.6 0 0 0 1.4-2.4L9 5.8v-4" stroke="currentColor" strokeWidth="1.1" strokeLinecap="round" strokeLinejoin="round" />
    <circle cx="6.6" cy="11.4" r=".9" fill="currentColor" className="atelier-bub-1" />
    <circle cx="9.2" cy="12.6" r=".7" fill="currentColor" className="atelier-bub-2" />
    <circle cx="8" cy="10.2" r=".6" fill="currentColor" className="atelier-bub-3" />
  </svg>
)

const shield = (size: number): ReactElement => (
  <svg className="atelier-glyph" width={size} height={size} viewBox="0 0 16 16" fill="none" aria-hidden="true">
    <path d="M8 1.8 13 3.6v4c0 3.2-2.1 5.5-5 6.6-2.9-1.1-5-3.4-5-6.6v-4L8 1.8Z" stroke="currentColor" strokeWidth="1.1" strokeLinejoin="round" />
    <path d="m5.8 7.9 1.7 1.7 3-3.4" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round" className="atelier-shield-check" />
  </svg>
)

const terminalGlyph = (size: number): ReactElement => (
  <svg className="atelier-glyph" width={size} height={size} viewBox="0 0 16 16" fill="none" aria-hidden="true">
    <rect x="1.8" y="2.6" width="12.4" height="10.8" rx="1.6" stroke="currentColor" strokeWidth="1.1" />
    <path d="m4.4 6.2 2.2 2-2.2 2" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" strokeLinejoin="round" />
    <path d="M8.4 10.4h3.2" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" className="atelier-caret" />
  </svg>
)

const seal = (size: number): ReactElement => (
  <svg className="atelier-glyph" width={size} height={size} viewBox="0 0 16 16" fill="none" aria-hidden="true">
    <circle cx="8" cy="6.6" r="4.2" stroke="currentColor" strokeWidth="1.1" className="atelier-seal-ring" />
    <path d="m5.9 10.1-1.3 4 2.7-1.4L8 14.2l.7-1.5 2.7 1.4-1.3-4" stroke="currentColor" strokeWidth="1.1" strokeLinejoin="round" />
    <path d="M8 4.6v2.8M6.6 6h2.8" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" />
  </svg>
)

const laurel = (size: number): ReactElement => (
  <svg className="atelier-glyph" width={size} height={size} viewBox="0 0 16 16" fill="none" aria-hidden="true">
    <path d="M8 2.2 9.5 5.4l3.4.5-2.4 2.4.6 3.4L8 10.1l-3.1 1.6.6-3.4L3.1 5.9l3.4-.5L8 2.2Z" stroke="currentColor" strokeWidth="1.1" strokeLinejoin="round" className="atelier-star" />
    <path d="M2.6 9.4c1.6 2.8 4 4 5.4 4.2 1.4-.2 3.8-1.4 5.4-4.2" stroke="currentColor" strokeWidth="1" strokeLinecap="round" strokeDasharray="2.4 2" className="atelier-laurel" />
  </svg>
)

const broken = (size: number): ReactElement => (
  <svg className="atelier-glyph" width={size} height={size} viewBox="0 0 16 16" fill="none" aria-hidden="true">
    <path d="M6.2 9.8 4.4 11.6a2.3 2.3 0 0 1-3.2-3.2l2.4-2.4a2.3 2.3 0 0 1 3.2 0" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" />
    <path d="M9.8 6.2l1.8-1.8a2.3 2.3 0 0 1 3.2 3.2l-2.4 2.4a2.3 2.3 0 0 1-3.2 0" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" />
    <path d="m7.2 5.4.9 1.6M8.8 9l.9 1.6" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" className="atelier-crack" />
  </svg>
)

const GLYPHS: Record<GlyphKind, (size: number) => ReactElement> = {
  thinking: brain,
  search: (size) => search(size),
  file: (size) => fileRead(size),
  patch: (size) => patch(size),
  test: (size) => flask(size),
  verify: (size) => shield(size),
  tool: (size) => terminalGlyph(size),
  approval: (size) => seal(size),
  done: (size) => laurel(size),
  error: (size) => broken(size)
}

/** The kind an agent activity maps to (mirrors the main-process activity kinds). */
export const glyphForActivityKind = (kind: string): GlyphKind => {
  switch (kind) {
    case 'thinking': return 'thinking'
    case 'file': return 'file'
    case 'search': return 'search'
    case 'patch': return 'patch'
    case 'test': return 'test'
    case 'verify': return 'verify'
    case 'approval': return 'approval'
    case 'error': return 'error'
    case 'done': return 'done'
    default: return 'tool'
  }
}

export function ActivityGlyph({ kind, size = 14 }: ActivityGlyphProps): ReactElement {
  const glyph = GLYPHS[kind](size)
  // The whole-glyph choreography is keyed by data-glyph; rendering only the
  // part classes left the brain/search/pen/flask body animations disconnected.
  return <svg {...glyph.props as React.SVGProps<SVGSVGElement>} data-glyph={kind} />
}
