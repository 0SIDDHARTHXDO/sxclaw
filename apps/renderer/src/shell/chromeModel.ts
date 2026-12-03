// Top Chrome model (PRD §4.3, §8.4). Pure, node-tested logic for the 44px title bar:
// platform inset + window-control mode, the search trigger width, breadcrumb collapse,
// and the one-line agent-status string that sits beside the Core glyph. No React here.
import type { AgentState } from '../aperture'

/** Host platform. Drives the traffic-light inset and which window controls we draw. */
export type Platform = 'mac' | 'win' | 'linux'

/**
 * Left inset reserved before the first chrome zone (§8.4). macOS hiddenInset leaves the
 * traffic lights at the far left, so we push content in 76px; Windows/Linux only need the
 * standard 12px gutter (Windows' native overlay lives on the RIGHT, not the left).
 */
export function platformInsetPx(platform: Platform): number {
  return platform === 'mac' ? 76 : 12
}

/**
 * How the window min/max/close controls are provided (§4.3 item 8 as overridden by §8.4):
 * - mac    → 'none'          (native traffic lights, drawn by the OS on the left)
 * - win    → 'native-overlay'(titleBarOverlay keeps native controls + Snap Layouts, right)
 * - linux  → 'custom'        (we draw our own minimise / maximise / close)
 */
export type WindowControlsMode = 'none' | 'native-overlay' | 'custom'
export function windowControlsMode(platform: Platform): WindowControlsMode {
  if (platform === 'mac') return 'none'
  if (platform === 'win') return 'native-overlay'
  return 'custom'
}

/** Search trigger width (§4.3): 360px at ≥1440 viewport, 280px below. */
export function searchTriggerWidthPx(windowWidth: number): number {
  return windowWidth >= 1440 ? 360 : 280
}

/** One breadcrumb hop: a clickable section/item label. */
export interface Crumb {
  id: string
  label: string
}
/** A run of hidden middle crumbs, surfaced behind an ellipsis overflow menu. */
export interface CrumbEllipsis {
  ellipsis: true
  hidden: Crumb[]
}
export type CrumbNode = Crumb | CrumbEllipsis
export function isCrumbEllipsis(node: CrumbNode): node is CrumbEllipsis {
  return (node as CrumbEllipsis).ellipsis === true
}

/**
 * Collapse a breadcrumb trail so it fits the chrome (§4.3: "collapses to an ellipsis past
 * 420px"). We can't measure text in a pure model, so collapse by count: the first and last
 * crumbs are always kept; the middle ones collapse into a single ellipsis node once the
 * trail exceeds `maxVisible` (default 3 = first · … · last). Trails within budget pass
 * through untouched, and one hidden crumb is kept inline rather than hidden behind a menu.
 */
export function collapseBreadcrumb(crumbs: Crumb[], maxVisible = 3): CrumbNode[] {
  if (crumbs.length <= maxVisible) return [...crumbs]
  const first = crumbs[0]!
  const last = crumbs[crumbs.length - 1]!
  const middle = crumbs.slice(1, -1)
  // If only one crumb would hide, showing the ellipsis buys nothing — keep it inline.
  if (middle.length === 1) return [first, middle[0]!, last]
  return [first, { ellipsis: true, hidden: middle }, last]
}

/**
 * Inputs for the agent-status line beside the Top Chrome Core (§4.3). `state` is the same
 * union the Core glyph animates to; `detail`, `step` and `totalSteps` fill the documented
 * "Thinking: …", "Running: Step N of M" and "Needs you: …" phrasings.
 */
export interface AgentStatusInput {
  state: AgentState
  detail?: string
  step?: number
  totalSteps?: number
}
export interface AgentStatusView {
  /** Human string shown beside the Core, e.g. "Running: Step 2 of 5". */
  text: string
  /** State forwarded to <Core state=…> so the glyph matches the words. */
  coreState: AgentState
  /** 0–1 arc progress for the Core when a step count is known, else 0. */
  progress: number
}

function clamp01(n: number): number {
  return n < 0 ? 0 : n > 1 ? 1 : n
}

/** Format the agent-status line + the Core props that must agree with it (§4.3). */
export function agentStatusView(input: AgentStatusInput): AgentStatusView {
  const { state, detail, step, totalSteps } = input
  const hasSteps = typeof step === 'number' && typeof totalSteps === 'number' && totalSteps > 0
  const progress = hasSteps ? clamp01(step! / totalSteps!) : 0
  let text: string
  switch (state) {
    case 'idle': text = 'Idle'; break
    case 'ready': text = 'Ready'; break
    case 'thinking': text = detail ? `Thinking: ${detail}` : 'Thinking'; break
    case 'executing':
      text = hasSteps ? `Running: Step ${step} of ${totalSteps}` : detail ? `Running: ${detail}` : 'Running'
      break
    case 'waiting': text = detail ? `Needs you: ${detail}` : 'Needs you'; break
    case 'completed': text = detail ? `Done: ${detail}` : 'Done'; break
    case 'error': text = detail ? `Error: ${detail}` : 'Error'; break
    case 'paused': text = 'Paused'; break
    case 'stopped': text = 'Stopped'; break
    case 'offline': text = 'Offline'; break
    default: text = 'Idle'
  }
  return { text, coreState: state, progress }
}
