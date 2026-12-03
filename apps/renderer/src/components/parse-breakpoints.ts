/**
 * Parse a free-text breakpoint list — one `path:line` per line — into the
 * grouped `{ path, items }[]` shape the DAP launch contract expects.
 *
 * Extracted from DebugPanel so the parsing can be exercised in isolation: the
 * split has real edge cases that are invisible until they bite. The line number
 * is the trailing `:digits`, and because a Windows path ALSO contains a colon
 * (`C:\proj\app.ts`), matching greedily from the end is the only reliable split
 * — a naive `split(':')` would tear the drive letter off the path. Blank lines,
 * lines with no numeric suffix, and non-positive line numbers are dropped rather
 * than forwarded to the adapter as a broken breakpoint; repeated lines for the
 * same path accumulate into one group in first-seen order (no dedup — that is
 * the adapter's concern, and pinning it here documents the contract).
 */
export function parseBreakpointText(input: string): { path: string; items: { line: number; condition: null; logMessage: null }[] }[] {
  const grouped = new Map<string, number[]>()
  for (const raw of input.split('\n')) {
    const entry = raw.trim()
    if (entry.length === 0) continue
    const match = /^(.*):(\d+)$/u.exec(entry)
    if (match === null) continue
    const path = match[1]?.trim() ?? ''
    const line = Number.parseInt(match[2] ?? '', 10)
    if (path.length === 0 || !Number.isFinite(line) || line <= 0) continue
    grouped.set(path, [...(grouped.get(path) ?? []), line])
  }
  return [...grouped.entries()].map(([path, lines]) => ({
    path,
    items: lines.map((line) => ({ line, condition: null, logMessage: null }))
  }))
}
