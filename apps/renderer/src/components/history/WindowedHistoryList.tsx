import { useLayoutEffect, useRef, useState } from 'react'
import { historyWindow } from './history-model'

export interface WindowedHistoryListProps<T extends { readonly id: string }> {
  readonly items: readonly T[]
  readonly label: string
  readonly activeId?: string | null | undefined
  readonly renderRow: (item: T) => React.ReactNode
}

/** Single-line rows share measured height; only viewport + overscan + focused row mount. */
export function WindowedHistoryList<T extends { readonly id: string }>({ items, label, activeId, renderRow }: WindowedHistoryListProps<T>): React.JSX.Element {
  const viewport = useRef<HTMLDivElement>(null)
  const sample = useRef<HTMLLIElement>(null)
  const [metrics, setMetrics] = useState({ top: 0, height: 360, rowHeight: 36 })
  const [focusedId, setFocusedId] = useState<string | null>(null)
  useLayoutEffect(() => {
    const element = viewport.current
    if (!element) return
    const measure = (): void => {
      const rowHeight = sample.current?.getBoundingClientRect().height ?? 36
      setMetrics((value) => ({ ...value, top: element.scrollTop, height: element.clientHeight, rowHeight: rowHeight > 0 ? rowHeight : 36 }))
    }
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(element)
    if (sample.current) observer.observe(sample.current)
    return () => observer.disconnect()
  }, [items.length === 0])
  useLayoutEffect(() => {
    const element = viewport.current
    const index = items.findIndex((item) => item.id === activeId)
    if (!element || index < 0) return
    const top = index * metrics.rowHeight
    if (top < element.scrollTop) element.scrollTop = top
    else if (top + metrics.rowHeight > element.scrollTop + element.clientHeight) element.scrollTop = top + metrics.rowHeight - element.clientHeight
  }, [activeId, metrics.rowHeight])
  const range = historyWindow(items.length, metrics.top, metrics.height, metrics.rowHeight)
  const indices = Array.from({ length: range.end - range.start }, (_, i) => range.start + i)
  const focusedIndex = items.findIndex((item) => item.id === focusedId)
  if (focusedIndex >= 0 && !indices.includes(focusedIndex)) indices.push(focusedIndex)
  return (
    <div ref={viewport} className="history-viewport" onScroll={(event) => {
      const element = event.currentTarget
      setMetrics((value) => ({ ...value, top: element.scrollTop }))
    }} onBlur={(event) => {
      if (!event.currentTarget.contains(event.relatedTarget)) setFocusedId(null)
    }} onKeyDown={(event) => {
      if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) return
      const current = (event.target as HTMLElement).closest<HTMLElement>('[data-history-index]')
      if (!current) return
      event.preventDefault()
      const index = Number(current.dataset.historyIndex)
      const next = event.key === 'Home' ? 0 : event.key === 'End' ? items.length - 1
        : Math.max(0, Math.min(items.length - 1, index + (event.key === 'ArrowDown' ? 1 : -1)))
      const element = viewport.current
      if (!element || !items[next]) return
      setFocusedId(items[next].id)
      const top = next * metrics.rowHeight
      if (top < element.scrollTop) element.scrollTop = top
      else if (top + metrics.rowHeight > element.scrollTop + element.clientHeight) element.scrollTop = top + metrics.rowHeight - element.clientHeight
      requestAnimationFrame(() => element.querySelector<HTMLElement>(`[data-history-index="${next}"] button`)?.focus())
    }}>
      <ul aria-label={label} className="history-window" style={{ height: range.total }}>
        {indices.map((index) => {
          const item = items[index]!
          return <li key={item.id} ref={index === range.start ? sample : undefined}
            className="history-window-row" data-history-index={index} aria-posinset={index + 1} aria-setsize={items.length}
            onFocus={() => setFocusedId(item.id)} style={{ top: index * metrics.rowHeight }}>
            {renderRow(item)}
          </li>
        })}
      </ul>
    </div>
  )
}
