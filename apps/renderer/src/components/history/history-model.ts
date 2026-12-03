export interface HistoryLabels {
  readonly historySearch: string
  readonly historySearchEmpty: string
  readonly historyActions: string
  readonly historyRename: string
  readonly historyArchive: string
  readonly historyDelete: string
  readonly historyRenameTitle: string
  readonly historyDeleteTitle: string
  readonly historyDeleteDescription: string
  readonly historyCancel: string
  readonly historySave: string
  readonly historyActionFailed: string
  readonly historyLoadMore: string
  readonly historyLoading: string
  readonly historyLocalNotice: string
  readonly historyTitleLabel: string
}

/** Homogeneous, single-line rows. Use the observed border-box height, not a guessed constant. */
export function historyWindow(count: number, scrollTop: number, viewportHeight: number, measuredRowHeight = 36, overscan = 5) {
  const rowHeight = Number.isFinite(measuredRowHeight) && measuredRowHeight > 0 ? measuredRowHeight : 36
  const start = Math.max(0, Math.min(count, Math.floor(Math.max(0, scrollTop) / rowHeight) - overscan))
  const end = Math.min(count, Math.max(start, Math.ceil((Math.max(0, scrollTop) + Math.max(0, viewportHeight)) / rowHeight) + overscan))
  return { start, end, before: start * rowHeight, after: (count - end) * rowHeight, total: count * rowHeight }
}

/** Preserve server ordering while deduplicating overlapping live-list pages. */
export function mergeHistoryPage<T extends { readonly id: string }>(current: readonly T[], incoming: readonly T[]): T[] {
  const positions = new Map(current.map((item, index) => [item.id, index]))
  const next = [...current]
  for (const item of incoming) {
    const position = positions.get(item.id)
    if (position === undefined) { positions.set(item.id, next.length); next.push(item) }
    else next[position] = item
  }
  return next
}

/** Undefined/void is NOT a success; old swallowing callbacks cannot discard a row. */
export async function historyActionSucceeded(action: () => Promise<boolean | void>): Promise<boolean> {
  try { return await action() === true } catch { return false }
}

export function historyAfterMutation<T extends { readonly id: string }>(items: readonly T[], id: string, succeeded: boolean): readonly T[] {
  return succeeded ? items.filter((item) => item.id !== id) : items
}
