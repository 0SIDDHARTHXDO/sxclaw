// Table model (PRD 13.32). Pure, DOM-free logic the table relies on: the header sort cycle and
// its aria-sort value, a stable value comparator, row sorting, the selection summary + toggles,
// column-width clamping/resize, and the virtual window for tables over 60 rows. Table.tsx owns
// the DOM (sticky header, resize handles, the scroll container, focus/roving tabindex).

export type SortDirection = 'asc' | 'desc'

export interface SortState {
  columnId: string
  direction: SortDirection
}

export const MIN_COLUMN_WIDTH = 64
export const VIRTUALIZE_THRESHOLD = 60

/** Header click cycle: unsorted/other column → asc → desc → cleared (null). */
export function cycleSort(current: SortState | null, columnId: string): SortState | null {
  if (!current || current.columnId !== columnId) return { columnId, direction: 'asc' }
  if (current.direction === 'asc') return { columnId, direction: 'desc' }
  return null
}

/** The aria-sort value for a column header given the active sort. */
export function ariaSort(current: SortState | null, columnId: string): 'ascending' | 'descending' | 'none' {
  if (!current || current.columnId !== columnId) return 'none'
  return current.direction === 'asc' ? 'ascending' : 'descending'
}

/** Compare two cell values; numbers numerically, everything else as natural-ordered text, nullish last. */
export function compareCells(a: unknown, b: unknown): number {
  const an = a === null || a === undefined
  const bn = b === null || b === undefined
  if (an && bn) return 0
  if (an) return 1
  if (bn) return -1
  if (typeof a === 'number' && typeof b === 'number') return a - b
  return String(a).localeCompare(String(b), undefined, { numeric: true, sensitivity: 'base' })
}

/** Stable sort of rows by an accessor and direction (does not mutate the input). */
export function sortRows<T>(rows: readonly T[], accessor: (row: T) => unknown, direction: SortDirection): T[] {
  const sign = direction === 'asc' ? 1 : -1
  return rows
    .map((row, index) => ({ row, index }))
    .sort((x, y) => {
      const c = compareCells(accessor(x.row), accessor(y.row))
      return c !== 0 ? c * sign : x.index - y.index
    })
    .map((w) => w.row)
}

export type SelectionSummary = 'none' | 'some' | 'all'

/** Header checkbox state: none (unchecked), some (indeterminate), all (checked). */
export function selectionSummary(selectedCount: number, totalCount: number): SelectionSummary {
  if (totalCount <= 0 || selectedCount <= 0) return 'none'
  if (selectedCount >= totalCount) return 'all'
  return 'some'
}

/** Add or remove a row id from the selection (returns a new array). */
export function toggleSelection(selected: readonly string[], id: string): string[] {
  return selected.includes(id) ? selected.filter((s) => s !== id) : [...selected, id]
}

/** Select all rows, or clear when every row is already selected (returns a new array). */
export function toggleAll(selected: readonly string[], allIds: readonly string[]): string[] {
  const set = new Set(selected)
  const allSelected = allIds.length > 0 && allIds.every((id) => set.has(id))
  return allSelected ? [] : [...allIds]
}

/** Clamp a column width to the minimum and round to a whole pixel (non-finite → min). */
export function clampColumnWidth(width: number, min = MIN_COLUMN_WIDTH): number {
  if (!Number.isFinite(width)) return min
  return Math.max(min, Math.round(width))
}

/** New width map after dragging a column's resize handle by deltaX from its start width. */
export function resizeColumn(
  widths: Readonly<Record<string, number>>,
  columnId: string,
  startWidth: number,
  deltaX: number,
  min = MIN_COLUMN_WIDTH,
): Record<string, number> {
  return { ...widths, [columnId]: clampColumnWidth(startWidth + deltaX, min) }
}

/** Tables over the threshold (default 60 rows) are virtualised. */
export function shouldVirtualize(rowCount: number, threshold = VIRTUALIZE_THRESHOLD): boolean {
  return rowCount > threshold
}

export interface VirtualWindow {
  /** First row index to render (inclusive). */
  startIndex: number
  /** One past the last row index to render (exclusive; slice-ready). */
  endIndex: number
  /** Pixel offset of the first rendered row from the top (spacer height). */
  offsetTop: number
  /** Total scrollable height of all rows. */
  totalHeight: number
}

/** The slice of rows to render for the current scroll position, with overscan above and below. */
export function virtualWindow(
  scrollTop: number,
  viewportHeight: number,
  rowHeight: number,
  rowCount: number,
  overscan = 6,
): VirtualWindow {
  const totalHeight = Math.max(0, rowCount * rowHeight)
  if (!(rowHeight > 0) || rowCount <= 0) return { startIndex: 0, endIndex: 0, offsetTop: 0, totalHeight }
  const first = Math.floor(Math.max(0, scrollTop) / rowHeight)
  const visible = Math.ceil(Math.max(0, viewportHeight) / rowHeight)
  const startIndex = Math.max(0, first - overscan)
  const endIndex = Math.min(rowCount, first + visible + overscan)
  return { startIndex, endIndex, offsetTop: startIndex * rowHeight, totalHeight }
}
