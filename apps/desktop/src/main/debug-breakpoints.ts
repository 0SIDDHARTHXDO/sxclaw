import type { DapBreakpointGroup, DapSourceBreakpoint } from '@openassist/shared-contracts'

/** Merge duplicate source groups before they cross the DAP boundary. */
export function normalizeDapBreakpointGroups(
  groups: readonly { readonly path: string; readonly items: readonly DapSourceBreakpoint[] }[],
  canonicalizePath: (path: string) => string = (path) => path,
  caseInsensitive = false
): DapBreakpointGroup[] {
  const byPath = new Map<string, { path: string; lines: Map<number, DapSourceBreakpoint> }>()
  for (const group of groups) {
    const path = canonicalizePath(group.path)
    const key = caseInsensitive ? path.toLowerCase() : path
    let entry = byPath.get(key)
    if (entry === undefined) {
      entry = { path, lines: new Map() }
      byPath.set(key, entry)
    }
    for (const item of group.items) entry.lines.set(item.line, { ...item })
  }
  return [...byPath.values()].map(({ path, lines }) => ({
    path,
    items: [...lines.values()].sort((left, right) => left.line - right.line)
  }))
}

/** Normalize a live one-file replacement with deterministic last-edit-wins semantics. */
export function normalizeDapSourceBreakpoints(items: readonly DapSourceBreakpoint[]): DapSourceBreakpoint[] {
  const lines = new Map<number, DapSourceBreakpoint>()
  for (const item of items) lines.set(item.line, { ...item })
  return [...lines.values()].sort((left, right) => left.line - right.line)
}
