// Rail model (PRD §4.2, §4.6). Pure + node-safe: the nine destinations plus Settings in
// their three groups, each with its §13.23 icon id and Ctrl+N shortcut and badge kind;
// the Recent-list rule (running tasks never fall out even when older); the Pinned
// subsection cap; keyboard item movement; and the collapse / hover-peek timings for T19.
// The Rail component owns the DOM, focus and animation; this owns the ordering and the
// arithmetic so all of it is testable without a renderer.

export type RailDestinationId =
  | 'command'
  | 'tasks'
  | 'computer'
  | 'files'
  | 'context'
  | 'automations'
  | 'skills'
  | 'agents'
  | 'models'
  | 'settings'

/** The three destination groups (§4.2); Settings sits on its own at the bottom. */
export type RailGroupId = 'primary' | 'workspace' | 'capabilities'

/** Badge a destination can carry (§4.2); the component renders the actual glyph/count. */
export type RailBadgeKind =
  | 'none'
  | 'task-counters'
  | 'custody-dot'
  | 'indexing'
  | 'failures'
  | 'updates'
  | 'model-error'
  | 'update-dot'

export interface RailDestination {
  id: RailDestinationId
  label: string
  /** Icon id from §13.23, resolved by icons.tsx. */
  icon: string
  /** Primary shortcut, e.g. 'Ctrl+1' or 'Ctrl+,'. */
  shortcut: string
  group: RailGroupId | 'bottom'
  badge: RailBadgeKind
}
/** All destinations in Rail order (§4.2), Settings last (rendered at the bottom). */
export const RAIL_DESTINATIONS: RailDestination[] = [
  { id: 'command', label: 'Command', icon: 'i-command', shortcut: 'Ctrl+1', group: 'primary', badge: 'none' },
  { id: 'tasks', label: 'Tasks', icon: 'i-tasks', shortcut: 'Ctrl+2', group: 'primary', badge: 'task-counters' },
  { id: 'computer', label: 'Computer', icon: 'i-computer', shortcut: 'Ctrl+3', group: 'primary', badge: 'custody-dot' },
  { id: 'files', label: 'Files', icon: 'i-files', shortcut: 'Ctrl+4', group: 'workspace', badge: 'indexing' },
  { id: 'context', label: 'Context', icon: 'i-context', shortcut: 'Ctrl+5', group: 'workspace', badge: 'none' },
  { id: 'automations', label: 'Automations', icon: 'i-automations', shortcut: 'Ctrl+6', group: 'workspace', badge: 'failures' },
  { id: 'skills', label: 'Skills', icon: 'i-skills', shortcut: 'Ctrl+7', group: 'capabilities', badge: 'updates' },
  { id: 'agents', label: 'Agents', icon: 'i-agents', shortcut: 'Ctrl+8', group: 'capabilities', badge: 'none' },
  { id: 'models', label: 'Models', icon: 'i-models', shortcut: 'Ctrl+9', group: 'capabilities', badge: 'model-error' },
  { id: 'settings', label: 'Settings', icon: 'i-settings', shortcut: 'Ctrl+,', group: 'bottom', badge: 'update-dot' },
]

export interface RailGroup {
  id: RailGroupId
  /** Group heading in `type.caps.xs`; null for the unlabelled top group (§4.2). */
  label: string | null
  destinations: RailDestination[]
}

/**
 * The three labelled groups in order (§4.2). The workspace group's label is the active
 * workspace's name (with its tint dot in the component); Settings is excluded here since
 * it renders on its own at the Rail's bottom.
 */
export function railGroups(workspaceName: string): RailGroup[] {
  const inGroup = (g: RailGroupId): RailDestination[] => RAIL_DESTINATIONS.filter((d) => d.group === g)
  return [
    { id: 'primary', label: null, destinations: inGroup('primary') },
    { id: 'workspace', label: workspaceName, destinations: inGroup('workspace') },
    { id: 'capabilities', label: 'CAPABILITIES', destinations: inGroup('capabilities') },
  ]
}

/** The Settings destination, rendered pinned to the bottom of the Rail (§4.2). */
export const RAIL_SETTINGS: RailDestination = RAIL_DESTINATIONS[RAIL_DESTINATIONS.length - 1]!

/** Look up a destination by id. */
export function destinationById(id: RailDestinationId): RailDestination | undefined {
  return RAIL_DESTINATIONS.find((d) => d.id === id)
}
/** Recent shows this many tasks by default (§4.2). */
export const RECENT_LIMIT = 5
/** Pinned subsection cap (§4.6). */
export const MAX_PINS = 8

export interface RecentTaskLike {
  id: string
  /** When the task was last opened (epoch ms); higher is more recent. */
  openedAt: number
  /** Running tasks stay in Recent while running, even if older (§4.2). */
  running: boolean
}

/**
 * The Recent list (§4.2): the most-recently-opened tasks, but every running task stays
 * in the list even if it is older than the cutoff. Running tasks lead, then the most
 * recent idle tasks fill the remaining slots; the list grows past `limit` only when there
 * are more running tasks than slots, so a run is never evicted.
 */
export function recentTasks<T extends RecentTaskLike>(tasks: T[], limit = RECENT_LIMIT): T[] {
  const byRecency = (a: T, b: T): number => b.openedAt - a.openedAt
  const running = tasks.filter((t) => t.running).sort(byRecency)
  const idle = tasks.filter((t) => !t.running).sort(byRecency)
  const slots = Math.max(limit, running.length)
  return [...running, ...idle].slice(0, slots)
}

/**
 * The Pinned subsection (§4.6): tasks in pin order, capped at `max` (8). Ids with no
 * matching task are skipped, so a stale pin never leaves a hole.
 */
export function pinnedTasks<T extends { id: string }>(pinnedIds: string[], tasks: T[], max = MAX_PINS): T[] {
  const byId = new Map(tasks.map((t) => [t.id, t]))
  const out: T[] = []
  for (const id of pinnedIds) {
    const t = byId.get(id)
    if (t && out.length < max) out.push(t)
  }
  return out
}

/** Whether another task can be pinned (§4.6: max 8). */
export function canPin(pinnedIds: string[], max = MAX_PINS): boolean {
  return pinnedIds.length < max
}

/**
 * Move focus within the Rail's flat focusable order (§4.6: Up/Down between items),
 * wrapping at the ends. `order` is the visible item ids top-to-bottom (destinations,
 * pins, recent, Settings); an unknown current id starts from the first item.
 */
export function moveRailFocus(order: string[], currentId: string, dir: 1 | -1): string {
  if (order.length === 0) return currentId
  const i = order.indexOf(currentId)
  if (i === -1) return order[0]!
  const next = (i + dir + order.length) % order.length
  return order[next]!
}

// Collapse / expand (T19) and hover-peek timings (§4.6), in ms.
/** Labels + group names fade out before the width FLIP (T19). */
export const RAIL_LABEL_FADE_OUT_MS = 100
/** On expand, labels fade in after the layout settles (T19). */
export const RAIL_LABEL_FADE_IN_MS = 80
/** Collapsed: resting the pointer this long peeks the Rail open as an overlay (§4.6). */
export const HOVER_PEEK_ENTER_MS = 350
/** Leaving for this long re-collapses a peeked Rail (§4.6). */
export const HOVER_PEEK_LEAVE_MS = 200
/** Collapsed item tooltip delay (§4.6). */
export const COLLAPSED_TOOLTIP_MS = 500

