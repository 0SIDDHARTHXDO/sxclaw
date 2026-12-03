// Context screen model (PRD §11.3). Pure logic for what the agent knows and follows: the four
// kinds (Instructions, Facts, Notes, Memories), the tab filter and per-tab counts, each item's
// scope and enabled state, the amber Proposed state for agent-suggested memories (A accepts,
// D dismisses — nothing is remembered silently), first-line preview extraction, ordering, the
// New-item kinds, and per-tab empty copy. Deterministic; imports nothing from the components.

export type ContextKind = 'instruction' | 'fact' | 'note' | 'memory'
export const CONTEXT_KIND_LABEL: Record<ContextKind, string> = {
  instruction: 'Instruction', fact: 'Fact', note: 'Note', memory: 'Memory',
}

export type ContextTab = 'all' | 'instructions' | 'facts' | 'notes' | 'memories'
export const CONTEXT_TAB_ORDER: readonly ContextTab[] = ['all', 'instructions', 'facts', 'notes', 'memories']
export const CONTEXT_TAB_LABEL: Record<ContextTab, string> = {
  all: 'All', instructions: 'Instructions', facts: 'Facts', notes: 'Notes', memories: 'Memories',
}
const TAB_KIND: Record<Exclude<ContextTab, 'all'>, ContextKind> = {
  instructions: 'instruction', facts: 'fact', notes: 'note', memories: 'memory',
}

/** Where an item applies: this workspace, or pinned to an agent profile (§11.3). */
export type ContextScope = 'workspace' | 'agent-profile'
export interface ContextItem {
  id: string
  kind: ContextKind
  title: string
  content: string
  scope: ContextScope
  /** Agent profile name when scope is 'agent-profile'. */
  agentProfile?: string
  /** The "Used by SXCLAW" toggle (§11.3). */
  enabled: boolean
  /** Memories proposed by the agent carry an amber Proposed chip until accepted/dismissed. */
  proposed?: boolean
  lastUsedMs?: number
  lastUsedByTask?: string
  updatedMs: number
}
/** Scope line for the two-line row (§11.3): "This workspace" or "Pinned to <profile>". */
export function contextScopeLabel(item: ContextItem): string {
  if (item.scope === 'agent-profile') {
    return item.agentProfile ? `Pinned to ${item.agentProfile}` : 'Pinned to an agent profile'
  }
  return 'This workspace'
}

/** First non-empty line of the content, trimmed, for the row's second line (§11.3). */
export function firstLine(content: string): string {
  for (const raw of content.split('\n')) {
    const line = raw.trim()
    if (line.length > 0) return line
  }
  return ''
}

export function contextItemInTab(item: ContextItem, tab: ContextTab): boolean {
  return tab === 'all' || item.kind === TAB_KIND[tab]
}
export function contextTabCounts(items: readonly ContextItem[]): Record<ContextTab, number> {
  const counts = {} as Record<ContextTab, number>
  for (const tab of CONTEXT_TAB_ORDER) counts[tab] = items.filter((i) => contextItemInTab(i, tab)).length
  return counts
}
export function filterContext(items: readonly ContextItem[], tab: ContextTab, query: string): readonly ContextItem[] {
  const q = query.trim().toLowerCase()
  return items.filter(
    (i) => contextItemInTab(i, tab) &&
      (!q || i.title.toLowerCase().includes(q) || i.content.toLowerCase().includes(q)),
  )
}

/** Proposed memories rise to the top (they await a decision); then most-recently-used. */
export function sortContext(items: readonly ContextItem[]): readonly ContextItem[] {
  return items.slice().sort((a, b) => {
    const ap = a.proposed === true
    const bp = b.proposed === true
    if (ap !== bp) return ap ? -1 : 1
    return (b.lastUsedMs ?? b.updatedMs) - (a.lastUsedMs ?? a.updatedMs)
  })
}
/** On a focused proposed memory, A accepts and D dismisses (§11.3 point 6). */
export type MemoryDecision = 'accept' | 'dismiss'
export function memoryKeyDecision(key: string): MemoryDecision | null {
  const k = key.toLowerCase()
  if (k === 'a') return 'accept'
  if (k === 'd') return 'dismiss'
  return null
}

/** New-item menu offers the three authorable kinds; memories are agent-proposed only (§11.3). */
export const NEW_CONTEXT_KINDS: readonly { kind: ContextKind; label: string }[] = [
  { kind: 'instruction', label: 'Instruction' },
  { kind: 'fact', label: 'Fact' },
  { kind: 'note', label: 'Note' },
]

export interface ContextEmptyCopy { title: string; description: string; action?: string }
/** Per-tab empty copy (§11.3 point 11). A query overrides with the no-match copy. */
export function contextEmptyCopy(tab: ContextTab, hasQuery: boolean): ContextEmptyCopy {
  if (hasQuery) return { title: 'No context items match.', description: 'Try a different search, or switch tabs.' }
  switch (tab) {
    case 'all': return { title: 'Nothing for SXCLAW to follow yet.', description: 'Add instructions and facts SXCLAW should always use in this workspace.', action: 'New item' }
    case 'instructions': return { title: 'No instructions.', description: 'Rules SXCLAW should always follow, like naming conventions.', action: 'New item' }
    case 'facts': return { title: 'No facts.', description: 'Stable truths about your work SXCLAW can rely on.', action: 'New item' }
    case 'notes': return { title: 'No notes.', description: 'Freeform context kept alongside this workspace.', action: 'New item' }
    case 'memories': return { title: 'No memories yet.', description: 'SXCLAW proposes memories after runs. Nothing is remembered silently.' }
  }
}

/** Row accessible name (§11.3 point 15): kind, title, scope, enabled, proposed. */
export function contextAccessibleName(item: ContextItem): string {
  const parts = [CONTEXT_KIND_LABEL[item.kind], item.title, contextScopeLabel(item), item.enabled ? 'used by SXCLAW' : 'not used']
  if (item.proposed) parts.push('proposed')
  return parts.join(', ')
}

// ---- Keyboard + selection (§11.3 pt14/pt6) ----
// Mirrors the sibling screen models: a discriminated action id, never a localized string, so the
// context .tsx owns wording (locale parity N/A). Here Delete deletes after confirmation (§11.3),
// where the Files screen's Delete excludes (filesModel.matchFilesShortcut). The A/D accept/dismiss
// keys on a focused proposed memory stay in memoryKeyDecision, so the caller checks that first.
export type ContextShortcut = 'down' | 'up' | 'open' | 'quick-look' | 'attach' | 'delete'
export function matchContextShortcut(key: string, ctrlOrMeta: boolean, shift = false): ContextShortcut | null {
  if (ctrlOrMeta) {
    if (shift && (key === 'a' || key === 'A')) return 'attach' // Ctrl+Shift+A attaches the selection to the Composer
    return null
  }
  if (key === 'j' || key === 'J' || key === 'ArrowDown') return 'down'
  if (key === 'k' || key === 'K' || key === 'ArrowUp') return 'up'
  if (key === 'Enter') return 'open'
  if (key === ' ' || key === 'Spacebar' || key === 'Space') return 'quick-look'
  if (key === 'Delete' || key === 'Backspace') return 'delete'
  return null
}
/** Flat item-id order for J / K navigation: the already filtered + sorted items in list order. */
export function flatContextOrder(items: readonly ContextItem[]): string[] {
  return items.map((i) => i.id)
}
/** J / K move, clamped; from null lands on the first (down) or last (up) row. */
export function moveContextSelection(order: readonly string[], current: string | null, dir: 1 | -1): string | null {
  if (order.length === 0) return null
  if (current === null) return dir === 1 ? order[0]! : order[order.length - 1]!
  const i = order.indexOf(current)
  if (i === -1) return dir === 1 ? order[0]! : order[order.length - 1]!
  return order[Math.max(0, Math.min(order.length - 1, i + dir))]!
}
/** Toggle a single row's membership in the multi-selection (feeds Ctrl+Shift+A attach). */
export function toggleContextSelection(selected: readonly string[], id: string): string[] {
  return selected.includes(id) ? selected.filter((s) => s !== id) : [...selected, id]
}
/** Shift+click range: the ids from anchor to clicked, inclusive, in visual order. */
export function contextRangeIds(order: readonly string[], anchorId: string, clickedId: string): string[] {
  const b = order.indexOf(clickedId)
  if (b === -1) return []
  const a = order.indexOf(anchorId)
  if (a === -1) return [clickedId]
  const [lo, hi] = a <= b ? [a, b] : [b, a]
  return order.slice(lo, hi + 1)
}
/** Resolve a selection id set back to items, preserving the given list order. */
export function selectedContext(items: readonly ContextItem[], selectedIds: readonly string[]): ContextItem[] {
  const set = new Set(selectedIds)
  return items.filter((i) => set.has(i.id))
}


