// Pure palette keyboard-navigation helpers (PRD §12.7 "Palette" block, §12.2 Ctrl+Enter column).
// DOM-free and deterministic so the component's key handling is stated + tested once. Operates over
// the already-ranked PaletteResults from paletteSearch (flat = the linear selectable order; groups =
// the section order). No wrap vs. clamp guesswork lives in the component — it lives here.
import type { ResultType, ScopeKind } from './commandRegistry'
import type { PaletteResults } from './paletteSearch'

/** Up/Down over the flat row order. Wraps at both ends (matches cmdk list mechanics, §12.9). */
export function moveSelection(
  results: PaletteResults, currentId: string | null, delta: 1 | -1,
): string | null {
  const flat = results.flat
  if (flat.length === 0) return null
  const idx = currentId == null ? -1 : flat.findIndex((r) => r.id === currentId)
  if (idx < 0) return (delta === 1 ? flat[0] : flat[flat.length - 1])?.id ?? null
  const next = (idx + delta + flat.length) % flat.length
  return flat[next]?.id ?? null
}

/** Ctrl+Up / Ctrl+Down: jump to the first row of the previous / next non-empty group (§12.7). */
export function jumpGroup(
  results: PaletteResults, currentId: string | null, dir: 1 | -1,
): string | null {
  const groups = results.groups
  if (groups.length === 0) return null
  const gi = currentId == null ? -1 : groups.findIndex((g) => g.items.some((r) => r.id === currentId))
  // No current group (or unknown id): land on the first/last group's first row.
  if (gi < 0) return (dir === 1 ? groups[0] : groups[groups.length - 1])?.items[0]?.id ?? null
  const next = (gi + dir + groups.length) % groups.length
  return groups[next]?.items[0]?.id ?? null
}
/** Tab scopes to the selected result's own type (§12.4). 'ask' cannot be scoped to → null. */
export function scopeForType(type: ResultType): ScopeKind | null {
  return type === 'ask' ? null : type
}

/** Backspace in an empty input removes the active scope (§12.4). */
export function shouldRemoveScope(query: string, scope: ScopeKind | null): boolean {
  return scope != null && query.length === 0
}

/** §12.3 empty query: the "line of prefix hints" (`> Actions  # Tasks  @ Files …`) shows ONLY when the query
 *  is empty AND no scope is active — once the user types or scopes, the hints give way to results / the scope
 *  chip. Pure predicate so the component states this once and it is tested in node. The hint DATA is the
 *  engine's own SCOPE_PREFIXES (commandRegistry), rendered directly — no derivation to test. */
export function shouldShowPrefixHints(query: string, scope: ScopeKind | null): boolean {
  return scope == null && query.trim() === ''
}

/** The Ctrl+Enter (alternate action) label, which changes with the selection (§12.1 footer, §12.2). */
const ALTERNATE_LABEL: Record<ResultType, string> = {
  action: 'Run with options',
  task: 'Open in new window',
  file: 'Attach to Composer',
  skill: 'Insert command',
  setting: 'Toggle',
  agent: 'Use for next task',
  model: 'Use for next task',
  automation: 'Run now',
  context: 'Attach to Composer',
  workspace: 'Open in new window',
  ask: 'Put in Composer',
}

/** Ctrl+Enter footer label for the selected row; empty string when there is no selection. */
export function alternateActionLabel(results: PaletteResults, selectedId: string | null): string {
  if (selectedId == null) return ''
  const row = results.flat.find((r) => r.id === selectedId)
  return row ? ALTERNATE_LABEL[row.type] : ''
}
/** A footer hint: a chord (Kbd keys) and its label (§12.1). */
export interface FooterHint { keys: string; label: string }

/** Build the footer hint row; the Ctrl+Enter label tracks the selection (§12.1). A parent may OVERRIDE the
 *  alternate label via `altLabel` (§12.2 honesty): pass a string to advertise that exact Ctrl+Enter action,
 *  or `null`/`''` to DROP the Ctrl+Enter hint entirely — for a surface that cannot perform any alternate for
 *  the current selection, so the footer never promises an action that won't happen. Omit `altLabel`
 *  (undefined) to keep the legacy behavior: the label is derived from the selection's own type. */
export function footerHints(
  results: PaletteResults, selectedId: string | null, altLabel?: string | null,
): readonly FooterHint[] {
  if (altLabel === undefined) {
    const alt = alternateActionLabel(results, selectedId)
    return [
      { keys: 'Up Down', label: 'move' },
      { keys: 'Enter', label: 'open' },
      { keys: 'Ctrl+Enter', label: alt || 'alternate' },
      { keys: 'Tab', label: 'scope' },
      { keys: 'Esc', label: 'close' },
    ]
  }
  const hints: FooterHint[] = [
    { keys: 'Up Down', label: 'move' },
    { keys: 'Enter', label: 'open' },
  ]
  if (altLabel !== null && altLabel !== '') hints.push({ keys: 'Ctrl+Enter', label: altLabel })
  hints.push({ keys: 'Tab', label: 'scope' }, { keys: 'Esc', label: 'close' })
  return hints
}
