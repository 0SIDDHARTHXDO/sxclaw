// Spine model (PRD §4.4). Pure, node-tested logic for the 28px status ledge: segment order
// and the below-1440 workspace hide, the 12-tick resource fill (amber past 85%), the runs
// summary counts, the model-status → AgentState mapping, and mono latency formatting. The
// egress bytes/residency segment reuses the Aperture EgressMeter, so no math for it here.
import type { AgentState } from '../aperture'

/** The eight Spine segments, left → right (§4.4). A flex spacer sits after `runs`. */
export type SpineSegmentId =
  | 'workspace'
  | 'residency'
  | 'model'
  | 'computer'
  | 'runs'
  | 'resources'
  | 'notifications'
  | 'version'

export const SPINE_SEGMENT_ORDER: readonly SpineSegmentId[] = [
  'workspace',
  'residency',
  'model',
  'computer',
  'runs',
  'resources',
  'notifications',
  'version',
] as const

/** Segment id after which the flexible spacer pushes the rest to the right edge (§4.4). */
export const SPINE_FLEX_AFTER: SpineSegmentId = 'runs'

/** The workspace name/tint segment is hidden below 1440px (§4.4). */
export function workspaceSegmentVisible(windowWidth: number): boolean {
  return windowWidth >= 1440
}

/** Number of ticks in a Spine resource micro-bar. */
export const SPINE_RESOURCE_TICKS = 12
/** Resource load turns amber above this percentage (§4.4). */
export const SPINE_RESOURCE_AMBER_PCT = 85

export interface ResourceTicks {
  /** How many of SPINE_RESOURCE_TICKS are lit (0–12). */
  filled: number
  /** True once load exceeds SPINE_RESOURCE_AMBER_PCT — the whole bar goes amber. */
  amber: boolean
}
/** Map a 0–100 load percent to the 12-tick fill + amber flag (§4.4). */
export function resourceTicks(percent: number): ResourceTicks {
  const pct = percent < 0 ? 0 : percent > 100 ? 100 : percent
  const filled = Math.round((pct / 100) * SPINE_RESOURCE_TICKS)
  return { filled, amber: pct > SPINE_RESOURCE_AMBER_PCT }
}

export interface RunsSummary {
  running: number
  needsYou: number
  /** e.g. "2 running, 1 needs you"; "2 running"; "No runs" when both are zero. */
  text: string
}
/** Build the runs-segment summary (§4.4: "'2 running, 1 needs you' with coloured counts"). */
export function runsSummary(running: number, needsYou: number): RunsSummary {
  const r = Math.max(0, Math.trunc(running))
  const n = Math.max(0, Math.trunc(needsYou))
  const parts: string[] = []
  if (r > 0) parts.push(`${r} running`)
  if (n > 0) parts.push(`${n} needs you`)
  return { running: r, needsYou: n, text: parts.length ? parts.join(', ') : 'No runs' }
}

/** Reachability of the active model endpoint, shown as the model segment's status dot. */
export type ModelStatus = 'connected' | 'connecting' | 'unreachable' | 'idle'
/** Map model reachability to an AgentState so <StateDot> tints it consistently (§4.4). */
export function modelStatusState(status: ModelStatus): AgentState {
  switch (status) {
    case 'connected': return 'ready'
    case 'connecting': return 'thinking'
    case 'unreachable': return 'error'
    default: return 'idle'
  }
}

/** Latency p50 in mono (§4.4): "<1000 → N ms", otherwise "N.N s". */
export function formatLatency(ms: number): string {
  if (!Number.isFinite(ms) || ms < 0) return '— ms'
  return ms < 1000 ? `${Math.round(ms)} ms` : `${(ms / 1000).toFixed(1)} s`
}
