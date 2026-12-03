import { CircleSlash, TriangleAlert } from 'lucide-react'

export type SpineStatus = 'streaming' | 'completed' | 'interrupted' | 'error'
export type SpineRole = 'user' | 'assistant' | 'tool'

/**
 * The Running arc — the ONE looping motion the PRD permits (§57), shown only
 * while a turn is genuinely streaming (RULE B). Under prefers-reduced-motion it
 * stops spinning but stays a distinct hollow ring, so state remains shape-coded
 * (not motion-dependent) and legible without color for accessibility.
 */
export function RunningArc({ size = 16 }: { size?: number }): React.JSX.Element {
  return (
    <svg className="running-arc" width={size} height={size} viewBox="0 0 16 16" aria-hidden focusable="false">
      <circle className="running-arc-track" cx="8" cy="8" r="6" fill="none" strokeWidth="1.5" />
      <path className="running-arc-head" d="M8 2 A6 6 0 0 1 14 8" fill="none" strokeWidth="1.5" strokeLinecap="round" />
    </svg>
  )
}

/**
 * A node on the Spine — the vertical run timeline down the transcript's left
 * edge. Shape + hue are bound to the REAL message state only (RULE A/B): the
 * app's honest vocabulary is {streaming, completed, interrupted, error} × role,
 * never the PRD's aspirational 15 states. A solid dot marks a settled step
 * (user = user-blue, agent = teal) — a green check is reserved for VERIFIED, so
 * "completed" never over-claims. Purely visual, hence aria-hidden: the message's
 * own status text is the accessible source of truth.
 */
export function SpineGlyph({ role, status }: { role: SpineRole; status: SpineStatus }): React.JSX.Element {
  return (
    <span className="spine-node" data-role={role} data-state={status} aria-hidden>
      {role === 'user' || status === 'completed' ? (
        <span className="spine-dot" />
      ) : status === 'streaming' ? (
        <RunningArc size={16} />
      ) : status === 'interrupted' ? (
        <CircleSlash size={13} strokeWidth={1.5} />
      ) : (
        <TriangleAlert size={13} strokeWidth={1.5} />
      )}
    </span>
  )
}
