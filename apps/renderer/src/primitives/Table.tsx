// Table (PRD 13.32). A 32px sticky header (surface.stage, aria-sort + a 12px arrow on sortable
// columns), --row-table rows with 12px cell padding and line.subtle dividers, right-aligned mono
// tabular numbers, 4px column resize handles (min 64px, widths kept in state), an optional 32px
// checkbox column with a tri-state header box, cell truncation with a native tooltip, and windowed
// virtualisation past 60 rows. Interactive tables use role="grid" with roving-tabindex row
// navigation (arrows/Home/End, Space to select, Enter to activate); read-only tables use native
// <table> semantics. Sort and selection are controlled or uncontrolled. Arithmetic lives in
// tableModel; this file owns the DOM.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Checkbox } from './Checkbox'
import {
  ariaSort,
  cycleSort,
  resizeColumn,
  selectionSummary,
  shouldVirtualize,
  sortRows,
  toggleAll,
  toggleSelection,
  virtualWindow,
  type SortState,
} from './tableModel'

const DEFAULT_ROW_HEIGHT = 40
const DEFAULT_COLUMN_WIDTH = 160

export interface TableColumn<T> {
  id: string
  header: string
  /** Value used for sorting and, when `cell` is omitted, for the cell text. */
  accessor?: (row: T) => unknown
  /** Custom cell renderer (overrides accessor for display). */
  cell?: (row: T) => React.ReactNode
  align?: 'left' | 'right'
  /** Mono with tabular figures (numbers, sizes, times). */
  mono?: boolean
  sortable?: boolean
  width?: number
  minWidth?: number
}

export interface TableProps<T> {
  columns: TableColumn<T>[]
  rows: T[]
  getRowId: (row: T) => string
  selectable?: boolean
  selected?: string[]
  onSelectedChange?: (selected: string[]) => void
  sort?: SortState | null
  onSortChange?: (sort: SortState | null) => void
  rowHeight?: number
  /** Bounds the scroll viewport; when set and rows exceed 60, rows virtualise. */
  maxHeight?: number
  /** role="grid" + arrow-key row navigation. */
  interactive?: boolean
  onRowActivate?: (row: T) => void
  'aria-label'?: string
  className?: string
}

function cellText(value: unknown): string {
  if (value === null || value === undefined) return ''
  return String(value)
}

export function Table<T>(props: TableProps<T>): React.JSX.Element {
  const { columns, rows, getRowId, selectable = false, interactive = false } = props
  const { rowHeight = DEFAULT_ROW_HEIGHT, maxHeight, className, onRowActivate } = props
  const ariaLabel = props['aria-label']

  // Sort — controlled when `sort` is passed (even as null), else internal.
  const [innerSort, setInnerSort] = useState<SortState | null>(null)
  const sortState = props.sort !== undefined ? props.sort : innerSort
  const setSort = (next: SortState | null): void => {
    if (props.sort === undefined) setInnerSort(next)
    props.onSortChange?.(next)
  }

  // Selection — controlled when `selected` is passed, else internal.
  const [innerSel, setInnerSel] = useState<string[]>([])
  const selected = props.selected !== undefined ? props.selected : innerSel
  const setSelected = (next: string[]): void => {
    if (props.selected === undefined) setInnerSel(next)
    props.onSelectedChange?.(next)
  }

  const [widths, setWidths] = useState<Record<string, number>>(() => {
    const seed: Record<string, number> = {}
    for (const c of columns) if (c.width != null) seed[c.id] = c.width
    return seed
  })
  const widthOf = (c: TableColumn<T>): number => widths[c.id] ?? c.width ?? DEFAULT_COLUMN_WIDTH

  const resizeCleanup = useRef<(() => void) | null>(null)
  useEffect(() => () => resizeCleanup.current?.(), [])

  const sorted = useMemo(() => {
    if (!sortState) return rows
    const col = columns.find((c) => c.id === sortState.columnId)
    if (!col?.accessor) return rows
    return sortRows(rows, col.accessor, sortState.direction)
  }, [rows, columns, sortState])

  const allIds = useMemo(() => rows.map(getRowId), [rows, getRowId])
  const summary = selectionSummary(selected.length, rows.length)

  const [scrollTop, setScrollTop] = useState(0)
  const virtual = maxHeight != null && shouldVirtualize(sorted.length)
  const win = virtual && maxHeight != null ? virtualWindow(scrollTop, maxHeight, rowHeight, sorted.length) : null
  const visibleRows = win ? sorted.slice(win.startIndex, win.endIndex) : sorted
  const colSpan = columns.length + (selectable ? 1 : 0)

  const onHeaderClick = (col: TableColumn<T>): void => {
    if (!col.sortable) return
    setSort(cycleSort(sortState, col.id))
  }

  const onResizeStart = (e: React.PointerEvent, col: TableColumn<T>): void => {
    e.preventDefault()
    e.stopPropagation()
    const startX = e.clientX
    const startW = widthOf(col)
    const min = col.minWidth
    const move = (ev: PointerEvent): void => setWidths((w) => resizeColumn(w, col.id, startW, ev.clientX - startX, min))
    const up = (): void => resizeCleanup.current?.()
    resizeCleanup.current = () => {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', up)
      resizeCleanup.current = null
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
  }

  // Interactive row navigation (roving tabindex + arrow keys).
  const [focusedIndex, setFocusedIndex] = useState(0)
  const scrollRef = useRef<HTMLDivElement | null>(null)
  const rowRefs = useRef<Map<number, HTMLTableRowElement>>(new Map())
  const movedRef = useRef(false)
  const setRowRef = useCallback(
    (index: number) => (el: HTMLTableRowElement | null): void => {
      if (el) rowRefs.current.set(index, el)
      else rowRefs.current.delete(index)
    },
    [],
  )

  useEffect(() => {
    if (focusedIndex > sorted.length - 1) setFocusedIndex(Math.max(0, sorted.length - 1))
  }, [sorted.length, focusedIndex])

  useEffect(() => {
    if (!interactive || !movedRef.current) return
    const el = rowRefs.current.get(focusedIndex)
    if (el) el.focus()
    else if (virtual && scrollRef.current) scrollRef.current.scrollTop = focusedIndex * rowHeight
  }, [focusedIndex, interactive, virtual, rowHeight, visibleRows.length])

  const onGridKeyDown = (e: React.KeyboardEvent): void => {
    if (!interactive || sorted.length === 0) return
    let next = focusedIndex
    switch (e.key) {
      case 'ArrowDown': next = Math.min(sorted.length - 1, focusedIndex + 1); break
      case 'ArrowUp': next = Math.max(0, focusedIndex - 1); break
      case 'Home': next = 0; break
      case 'End': next = sorted.length - 1; break
      case ' ':
      case 'Enter': {
        const row = sorted[focusedIndex]
        if (!row) return
        e.preventDefault()
        if (e.key === ' ' && selectable) setSelected(toggleSelection(selected, getRowId(row)))
        else if (e.key === 'Enter') onRowActivate?.(row)
        return
      }
      default:
        return
    }
    e.preventDefault()
    movedRef.current = true
    setFocusedIndex(next)
  }

  const bottomSpacer = win ? win.totalHeight - win.offsetTop - visibleRows.length * rowHeight : 0

  return (
    <div className={`ap-table-wrap${className ? ` ${className}` : ''}`}>
      <div
        ref={scrollRef}
        className="ap-table-scroll"
        style={maxHeight != null ? { maxHeight } : undefined}
        onScroll={virtual ? (e) => setScrollTop(e.currentTarget.scrollTop) : undefined}
      >
        <table
          className="ap-table"
          role={interactive ? 'grid' : undefined}
          aria-label={ariaLabel}
          aria-rowcount={virtual ? sorted.length : undefined}
          onKeyDown={interactive ? onGridKeyDown : undefined}
        >
          <colgroup>
            {selectable ? <col className="ap-table-selcol" /> : null}
            {columns.map((c) => (
              <col key={c.id} style={{ width: widthOf(c) }} />
            ))}
          </colgroup>
          <thead className="ap-table-head">
            <tr>
              {selectable ? (
                <th scope="col" className="ap-table-th ap-table-select">
                  <Checkbox
                    checked={summary === 'all'}
                    indeterminate={summary === 'some'}
                    onChange={() => setSelected(toggleAll(selected, allIds))}
                    aria-label="Select all rows"
                  />
                </th>
              ) : null}
              {columns.map((col) => {
                const isSorted = sortState?.columnId === col.id
                return (
                  <th
                    key={col.id}
                    scope="col"
                    aria-sort={col.sortable ? ariaSort(sortState, col.id) : undefined}
                    className={`ap-table-th${col.align === 'right' ? ' is-right' : ''}${col.sortable ? ' is-sortable' : ''}${isSorted ? ' is-sorted' : ''}`}
                  >
                    {col.sortable ? (
                      <button type="button" className="ap-table-sort" onClick={() => onHeaderClick(col)}>
                        <span className="ap-table-th-label">{col.header}</span>
                        {isSorted ? <span className="ap-table-sort-arrow" aria-hidden>{sortState?.direction === 'asc' ? '↑' : '↓'}</span> : null}
                      </button>
                    ) : (
                      <span className="ap-table-th-label">{col.header}</span>
                    )}
                    <span className="ap-table-resize" aria-hidden onPointerDown={(e) => onResizeStart(e, col)} />
                  </th>
                )
              })}
            </tr>
          </thead>
          <tbody>
            {win && win.offsetTop > 0 ? (
              <tr aria-hidden className="ap-table-spacer" style={{ height: win.offsetTop }}>
                <td colSpan={colSpan} />
              </tr>
            ) : null}
            {visibleRows.map((row, i) => {
              const index = win ? win.startIndex + i : i
              const id = getRowId(row)
              const isSel = selected.includes(id)
              return (
                <tr
                  key={id}
                  ref={interactive ? setRowRef(index) : undefined}
                  role={interactive ? 'row' : undefined}
                  aria-rowindex={virtual ? index + 1 : undefined}
                  aria-selected={interactive && selectable ? isSel : undefined}
                  tabIndex={interactive ? (index === focusedIndex ? 0 : -1) : undefined}
                  className={`ap-table-row${isSel ? ' is-selected' : ''}`}
                  style={virtual ? { height: rowHeight } : undefined}
                  onClick={onRowActivate ? () => onRowActivate(row) : undefined}
                >
                  {selectable ? (
                    <td className="ap-table-td ap-table-select">
                      <Checkbox checked={isSel} onChange={() => setSelected(toggleSelection(selected, id))} aria-label="Select row" />
                    </td>
                  ) : null}
                  {columns.map((col) => {
                    const content = col.cell ? col.cell(row) : cellText(col.accessor?.(row))
                    const title = typeof content === 'string' ? content : undefined
                    return (
                      <td
                        key={col.id}
                        role={interactive ? 'gridcell' : undefined}
                        className={`ap-table-td${col.align === 'right' ? ' is-right' : ''}${col.mono ? ' is-mono' : ''}`}
                      >
                        <span className="ap-table-cell" title={title}>{content}</span>
                      </td>
                    )
                  })}
                </tr>
              )
            })}
            {win && bottomSpacer > 0 ? (
              <tr aria-hidden className="ap-table-spacer" style={{ height: bottomSpacer }}>
                <td colSpan={colSpan} />
              </tr>
            ) : null}
          </tbody>
        </table>
      </div>
    </div>
  )
}
