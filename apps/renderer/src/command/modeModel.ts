// Mode Switch model (PRD §13.7) + the four mode definitions (§9.4). Pure + DOM-free
// (renderer node vitest env). <ModeSwitch> renders these; the Composer's HOW row and the
// Alt+1..4 shortcuts drive them.
import type { AgentState } from '../aperture/coreState'

export type Mode = 'ask' | 'plan' | 'act' | 'autopilot'

export const MODE_ORDER: Mode[] = ['ask', 'plan', 'act', 'autopilot']

/** Act is the default (§9.4). */
export const DEFAULT_MODE: Mode = 'act'

export interface ModeDef {
  mode: Mode
  label: string
  /** lucide-react icon name, resolved by <ModeSwitch>. */
  glyph: string
  /** One-line definition shown in the segment tooltip (§9.4). */
  description: string
  /** Approvals policy (§9.4). */
  approvals: string
  /** Whether the Core may Strike in this mode (§9.4). */
  canStrike: boolean
}

export const MODE_DEFS: Record<Mode, ModeDef> = {
  ask: {
    mode: 'ask',
    label: 'Ask',
    glyph: 'MessageSquare',
    description: 'Answers using allowed context. Changes nothing.',
    approvals: 'None needed',
    canStrike: false,
  },
  plan: {
    mode: 'plan',
    label: 'Plan',
    glyph: 'ListChecks',
    description: 'Builds a plan and stops, then runs as Act once you approve.',
    approvals: 'The plan itself',
    canStrike: true,
  },
  act: {
    mode: 'act',
    label: 'Act',
    glyph: 'Play',
    description: 'Executes the plan, asking for sensitive actions.',
    approvals: 'Sensitive actions per the workspace policy',
    canStrike: true,
  },
  autopilot: {
    mode: 'autopilot',
    label: 'Autopilot',
    glyph: 'Zap',
    description: 'Executes end to end, asking only for actions marked Always ask.',
    approvals: 'Only actions marked Always ask',
    canStrike: true,
  },
}
/* @APPEND-MODE-1 */

/** The Mode Switch collapses to a chip+menu below 1280 px, or when the HOW row lacks space (§13.7). */
export const MODE_SWITCH_COMPACT_BELOW = 1280
export function isCompactModeSwitch(availableWidth: number): boolean {
  return availableWidth < MODE_SWITCH_COMPACT_BELOW
}

/** Read-only workspaces offer only Ask (§9.5 "Disabled by policy"). */
export function availableModes(readOnly: boolean): Mode[] {
  return readOnly ? ['ask'] : MODE_ORDER
}

/** Alt+1..Alt+4 -> mode (§9.4 / §9.12). Returns null when it isn't a mode chord. */
export function modeFromAltKey(e: {
  altKey: boolean
  ctrlKey: boolean
  metaKey: boolean
  key: string
}): Mode | null {
  if (!e.altKey || e.ctrlKey || e.metaKey) return null
  const n = Number(e.key)
  if (!Number.isInteger(n) || n < 1 || n > MODE_ORDER.length) return null
  return MODE_ORDER[n - 1] ?? null
}

/** Left/Right in the segmented control move + select, wrapping, skipping unavailable modes (§13.7). */
export function moveMode(current: Mode, dir: 1 | -1, readOnly = false): Mode {
  const modes = availableModes(readOnly)
  const i = modes.indexOf(current)
  if (i === -1) return modes[0] ?? current
  const next = (i + dir + modes.length) % modes.length
  return modes[next] ?? current
}

/** 1-based index used in the Alt+N hint / tooltip. */
export function modeShortcutNumber(mode: Mode): number {
  return MODE_ORDER.indexOf(mode) + 1
}

/** The Core may Strike only in modes that commit (§9.4 "Core can Strike"). */
export function modeCanStrike(mode: Mode): boolean {
  return MODE_DEFS[mode].canStrike
}

/** Autopilot's first use per workspace opens the guard popover (§9.4 item 7). */
export function needsAutopilotGuard(
  next: Mode,
  acknowledgedWorkspaces: readonly string[],
  workspaceId: string,
): boolean {
  return next === 'autopilot' && !acknowledgedWorkspaces.includes(workspaceId)
}

export const AUTOPILOT_GUARD_TEXT =
  "Autopilot runs without asking, except for actions you've set to always ask: deleting files, sending messages, payments."

/**
 * The Composer Core's resting state for a mode when idle (Ask never strikes so it never
 * leaves Idle on keystrokes; the others go Ready). Used only for the at-rest hint; live
 * run states come from the runtime.
 */
export function modeIdleCoreState(): AgentState {
  return 'idle'
}
