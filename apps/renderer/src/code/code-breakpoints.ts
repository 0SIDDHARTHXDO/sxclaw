/**
 * Breakpoint logic for the CODE section's debugger (PRDIDE run/debug).
 *
 * Pure, model-free functions over an immutable breakpoint map keyed by the
 * workspace-relative file path — the exact same path the editor uses for a
 * tab, so a gutter click and a DAP launch group speak the same coordinate.
 * The map is the single source of truth for both the Monaco glyph gutter and
 * the launch request; keeping the transform pure means the whole toggle →
 * serialize → launch path is unit-testable without Monaco or a live adapter.
 *
 * A breakpoint is now more than a line: it may carry a CONDITION (evaluated by
 * the debugger) and a LOG MESSAGE (a logpoint that prints without pausing).
 * Both are part of the persisted workspace state.
 *
 * Lines are 1-based (DAP + Monaco both count from 1) and every file's set is
 * kept sorted ascending with no duplicate lines, so the gutter and the
 * breakpoints list render in a stable order without re-sorting downstream.
 */

/** One breakpoint: its line plus the optional condition/logpoint attached to it. */
export interface BreakpointEntry {
  readonly line: number
  readonly condition: string | null
  readonly logMessage: string | null
}

/** Path → sorted, unique breakpoints. A file with no breakpoints is absent. */
export type BreakpointMap = Readonly<Record<string, readonly BreakpointEntry[]>>

/** A requested DAP breakpoint (matches the launch contract's item shape). */
export interface BreakpointItem {
  line: number
  condition: string | null
  logMessage: string | null
}

/** A DAP `setBreakpoints` group: one file and its breakpoints. */
export interface BreakpointGroup {
  path: string
  items: BreakpointItem[]
}

/** True only for a real, addressable source line (positive integer). */
function isValidLine(line: number): boolean {
  return Number.isInteger(line) && line >= 1
}

/** Trimmed text or null; an empty field means "not set". */
export function normalizeDetail(value: string | null | undefined): string | null {
  if (typeof value !== 'string') return null
  const trimmed = value.trim()
  return trimmed.length === 0 ? null : trimmed
}

/** A saved row may predate conditions (a bare line number) or be an entry. */
export type PersistedBreakpoint = number | BreakpointEntry

/** Turn legacy `number[]` rows and current entries into the one current shape. */
export function normalizeBreakpointMap(
  raw: Readonly<Record<string, readonly PersistedBreakpoint[]>> | null | undefined
): BreakpointMap {
  const next: Record<string, readonly BreakpointEntry[]> = {}
  for (const [path, entries] of Object.entries(raw ?? {})) {
    if (path.length === 0 || !Array.isArray(entries)) continue
    const normalized: BreakpointEntry[] = []
    for (const entry of entries) {
      if (typeof entry === 'number') {
        if (!isValidLine(entry) || normalized.some((candidate) => candidate.line === entry)) continue
        normalized.push({ line: entry, condition: null, logMessage: null })
        continue
      }
      if (typeof entry !== 'object' || entry === null || !isValidLine(entry.line)) continue
      if (normalized.some((candidate) => candidate.line === entry.line)) continue
      normalized.push({
        line: entry.line,
        condition: normalizeDetail(entry.condition),
        logMessage: normalizeDetail(entry.logMessage)
      })
    }
    if (normalized.length > 0) next[path] = normalized.sort((left, right) => left.line - right.line)
  }
  return next
}

/**
 * Toggle a breakpoint at (path, line): remove it when present, add a plain one
 * when absent. An out-of-range line is ignored (returns the map unchanged), and
 * a file whose last breakpoint is removed drops out of the map entirely so
 * {@link toLaunchGroups} never emits an empty group.
 */
export function toggleBreakpoint(map: BreakpointMap, path: string, line: number): BreakpointMap {
  if (!isValidLine(line) || path.length === 0) return map
  const current = map[path] ?? []
  if (current.some((entry) => entry.line === line)) {
    const remaining = current.filter((existing) => existing.line !== line)
    const next = { ...map }
    if (remaining.length === 0) delete next[path]
    else next[path] = remaining
    return next
  }
  return { ...map, [path]: [...current, { line, condition: null, logMessage: null }].sort((a, b) => a.line - b.line) }
}

/** The breakpoints for one file (empty when the file has none). */
export function breakpointsForFile(map: BreakpointMap, path: string): readonly BreakpointEntry[] {
  return map[path] ?? []
}

/** Just the lines, for the Monaco glyph gutter. */
export function breakpointLines(map: BreakpointMap, path: string): readonly number[] {
  return (map[path] ?? []).map((entry) => entry.line)
}

/**
 * Set/replace the condition and/or log message on an existing breakpoint.
 * Setting both to empty turns it back into a plain line breakpoint. A line
 * without a breakpoint is unchanged (the editor only edits existing rows).
 */
export function setBreakpointDetails(
  map: BreakpointMap,
  path: string,
  line: number,
  details: { readonly condition?: string | null; readonly logMessage?: string | null }
): BreakpointMap {
  const current = map[path] ?? []
  if (!current.some((entry) => entry.line === line)) return map
  return {
    ...map,
    [path]: current.map((entry) => (entry.line === line
      ? {
          ...entry,
          ...(details.condition === undefined ? {} : { condition: normalizeDetail(details.condition) }),
          ...(details.logMessage === undefined ? {} : { logMessage: normalizeDetail(details.logMessage) })
        }
      : entry))
  }
}

/** Drop every breakpoint in one file, returning a new map. */
export function clearFile(map: BreakpointMap, path: string): BreakpointMap {
  if (map[path] === undefined) return map
  const next = { ...map }
  delete next[path]
  return next
}

/** Total breakpoint count across all files. */
export function breakpointCount(map: BreakpointMap): number {
  let total = 0
  for (const entries of Object.values(map)) total += entries.length
  return total
}

/**
 * Serialize to DAP launch groups, one group per file with breakpoints, files in
 * stable alphabetical order. Empty files are never emitted (they are already
 * absent from the map). Returns fresh mutable arrays so the result satisfies
 * the `DapLaunchInput.breakpoints` input shape.
 */
export function toLaunchGroups(map: BreakpointMap): BreakpointGroup[] {
  return Object.keys(map)
    .filter((path) => (map[path]?.length ?? 0) > 0)
    .sort((a, b) => a.localeCompare(b))
    .map((path) => ({
      path,
      items: (map[path] ?? []).map((entry) => ({
        line: entry.line,
        condition: entry.condition,
        logMessage: entry.logMessage
      }))
    }))
}

/** Normalize path separators to forward slashes so `\` and `/` compare equal. */
export function normalizePath(path: string): string {
  return path.replace(/\\/gu, '/')
}

/**
 * Whether two paths point at the same file regardless of separator style — a
 * DAP adapter reports frame source paths with the host separator (`\` on
 * Windows) while editor tabs use `/`, so the current-line highlight must
 * compare on a normalized form.
 */
export function samePath(a: string, b: string): boolean {
  return normalizePath(a) === normalizePath(b)
}
