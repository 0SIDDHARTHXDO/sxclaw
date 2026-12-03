// Tabs (PRD 13.17). Two variants: Underline (36 px, Inspector / page sections — one
// shared 2 px volt-400 bar slides between labels with spring.snappy; counts in mono.xs;
// tabs that do not fit collapse into a More dropdown) and Pill (24 px, toolbars — a
// surface.selected fill slides between pills). Arrow keys move focus and, for light
// panels, activate immediately; heavy panels (activateOnFocus:false) wait for Enter.
// Ctrl+Tab / Ctrl+Shift+Tab cycle. Roles: tablist / tab / tabpanel with aria-controls +
// aria-selected. The sliding element is driven by the shared rAF scheduler + SpringValue.
import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from 'react'
import { MoreHorizontal } from 'lucide-react'
import { edgeIndex, nextEnabledIndex, type MenuItemModel } from './menuModel'
import { Menu, type MenuItem } from './Menu'
import { SpringValue } from '../motion/spring'
import { useReducedMotion } from '../motion/useMotionMode'
import { frames } from '../motion/raf'
import { computeVisibleCount } from './tabsModel'

export interface TabItem {
  id: string
  label: string
  count?: number
  icon?: React.ReactNode
  disabled?: boolean
  /** Heavy panels (Screenshot, Raw) activate on Enter, not on focus. Default true. */
  activateOnFocus?: boolean
}

export interface TabsProps {
  tabs: TabItem[]
  value?: string
  defaultValue?: string
  variant?: 'underline' | 'pill'
  onChange?: (id: string) => void
  /** Accessible name for the tablist. */
  label?: string
  /** When given, a tabpanel is rendered and wired with aria-controls / aria-labelledby. */
  renderPanel?: (id: string) => React.ReactNode
  className?: string
}

const MORE_W = 44

export function Tabs(props: TabsProps): React.JSX.Element {
  const { tabs, value, defaultValue, variant = 'underline', onChange, label, renderPanel, className } = props
  const base = useId().replace(/:/g, '')
  const gap = variant === 'pill' ? 4 : 12
  const nav: MenuItemModel[] = tabs.map((t) => ({ id: t.id, label: t.label, disabled: t.disabled ?? false }))

  const firstId = tabs[edgeIndex(nav, 'first')]?.id ?? tabs[0]?.id ?? ''
  const controlled = value !== undefined
  const [inner, setInner] = useState<string>(() => (defaultValue != null ? defaultValue : firstId))
  const active = controlled ? (value as string) : inner
  const activeIndex = tabs.findIndex((t) => t.id === active)
  const [roving, setRoving] = useState<number>(activeIndex >= 0 ? activeIndex : 0)
  const [moreOpen, setMoreOpen] = useState(false)

  const listRef = useRef<HTMLDivElement | null>(null)
  const measureRefs = useRef<Array<HTMLSpanElement | null>>([])
  const tabRefs = useRef<Array<HTMLButtonElement | null>>([])
  const moreRef = useRef<HTMLButtonElement | null>(null)
  const indRef = useRef<HTMLDivElement | null>(null)
  const posS = useRef<SpringValue | null>(null)
  const sizeS = useRef<SpringValue | null>(null)
  const [widths, setWidths] = useState<number[]>([])
  const [containerW, setContainerW] = useState(0)
  const reduced = useReducedMotion()

  const visibleCount =
    variant === 'pill' || widths.length === 0 || containerW === 0
      ? tabs.length
      : computeVisibleCount(widths, gap, containerW, MORE_W)
  const hasMore = visibleCount < tabs.length
  const activeOverflowed = activeIndex >= visibleCount

  const firstPlace = useRef(true)

  // Natural tab widths come from the always-complete hidden measure row, so collapsing
  // tabs into More never changes the numbers computeVisibleCount is fed (no oscillation).
  useLayoutEffect(() => {
    const next = measureRefs.current.map((el) => (el ? el.getBoundingClientRect().width : 0))
    setWidths((prev) => (prev.length === next.length && prev.every((w, i) => Math.abs(w - (next[i] ?? 0)) < 0.5) ? prev : next))
  }, [tabs])

  useLayoutEffect(() => {
    const el = listRef.current
    if (!el) return
    setContainerW(el.clientWidth)
    if (typeof ResizeObserver === 'undefined') return
    const ro = new ResizeObserver((entries) => {
      const w = entries[0]?.contentRect.width
      if (w != null) setContainerW(w)
    })
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  // Keep the roving-tabindex tab in step with the selection (focus follows selection).
  useEffect(() => {
    if (activeIndex >= 0) setRoving(activeIndex)
  }, [activeIndex])

  // Slide the shared underline / pill-fill to the active tab with spring.snappy.
  useEffect(() => {
    const list = listRef.current
    const ind = indRef.current
    if (!list || !ind) return
    if (activeOverflowed) {
      ind.style.opacity = '0'
      return
    }
    const btn = tabRefs.current[activeIndex]
    if (!btn) return
    const lr = list.getBoundingClientRect()
    const br = btn.getBoundingClientRect()
    const left = br.left - lr.left + list.scrollLeft
    const width = br.width
    ind.style.opacity = '1'
    if (!posS.current) posS.current = new SpringValue(left, 'snappy')
    if (!sizeS.current) sizeS.current = new SpringValue(width, 'snappy')
    const paint = (): void => {
      ind.style.transform = `translateX(${posS.current!.value}px)`
      ind.style.width = `${sizeS.current!.value}px`
    }
    if (reduced || firstPlace.current) {
      posS.current.jump(left)
      sizeS.current.jump(width)
      paint()
      firstPlace.current = false
      if (reduced) return
    }
    posS.current.set(left)
    sizeS.current.set(width)
    let unsub = (): void => {}
    unsub = frames.subscribe((_n, dt) => {
      const moving = posS.current!.tick(dt)
      const sizing = sizeS.current!.tick(dt)
      paint()
      if (!moving && !sizing) unsub()
    })
    return () => unsub()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeIndex, activeOverflowed, variant, containerW, widths, reduced])

  const select = useCallback(
    (id: string): void => {
      if (!controlled) setInner(id)
      onChange?.(id)
    },
    [controlled, onChange],
  )

  // Move focus to a visible tab; light panels also select on focus, heavy ones wait for Enter.
  const focusTab = useCallback(
    (i: number): void => {
      const t = tabs[i]
      if (i < 0 || !t) return
      setRoving(i)
      tabRefs.current[i]?.focus()
      if (t.activateOnFocus !== false && !t.disabled) select(t.id)
    },
    [tabs, select],
  )

  const onKeyDown = (e: React.KeyboardEvent): void => {
    const navVisible = nav.slice(0, visibleCount)
    if (e.ctrlKey && e.key === 'Tab') {
      e.preventDefault()
      const ni = nextEnabledIndex(nav, activeIndex, e.shiftKey ? -1 : 1)
      if (ni < 0) return
      select(tabs[ni]!.id)
      setRoving(ni)
      ;(ni < visibleCount ? tabRefs.current[ni] : moreRef.current)?.focus()
      return
    }
    switch (e.key) {
      case 'ArrowRight':
      case 'ArrowDown': {
        e.preventDefault()
        const from = roving >= visibleCount ? -1 : roving
        focusTab(nextEnabledIndex(navVisible, from, 1))
        break
      }
      case 'ArrowLeft':
      case 'ArrowUp': {
        e.preventDefault()
        const from = roving >= visibleCount ? visibleCount : roving
        focusTab(nextEnabledIndex(navVisible, from, -1))
        break
      }
      case 'Home':
        e.preventDefault()
        focusTab(edgeIndex(navVisible, 'first'))
        break
      case 'End':
        e.preventDefault()
        focusTab(edgeIndex(navVisible, 'last'))
        break
      case 'Enter':
      case ' ': {
        const t = tabs[roving]
        if (t && !t.disabled) {
          e.preventDefault()
          select(t.id)
        }
        break
      }
    }
  }

  const overflowItems: MenuItem[] = tabs.slice(visibleCount).map((t) => ({
    id: t.id,
    label: t.label,
    disabled: t.disabled ?? false,
    ...(t.icon != null ? { icon: t.icon } : {}),
    onSelect: () => select(t.id),
  }))

  // @APPEND-TABS-RENDER
  const panelId = `${base}-panel`
  return (
    <div className={`ap-tabs ap-tabs--${variant}${className ? ` ${className}` : ''}`}>
      <div className="ap-tabs-bar">
        <div
          ref={listRef}
          className="ap-tabs-list"
          role="tablist"
          aria-label={label}
          aria-orientation="horizontal"
          onKeyDown={onKeyDown}
        >
          {tabs.slice(0, visibleCount).map((t, i) => {
            const selected = t.id === active
            return (
              <button
                key={t.id}
                ref={(el) => {
                  tabRefs.current[i] = el
                }}
                type="button"
                role="tab"
                id={`${base}-tab-${t.id}`}
                aria-selected={selected}
                aria-controls={renderPanel ? panelId : undefined}
                aria-disabled={t.disabled || undefined}
                tabIndex={i === roving && !t.disabled ? 0 : -1}
                className={`ap-tab${selected ? ' is-selected' : ''}${t.disabled ? ' is-disabled' : ''}`}
                onClick={() => !t.disabled && select(t.id)}
              >
                {t.icon != null ? (
                  <span className="ap-tab-icon" aria-hidden="true">
                    {t.icon}
                  </span>
                ) : null}
                <span className="ap-tab-label">{t.label}</span>
                {t.count != null ? <span className="ap-tab-count">{t.count}</span> : null}
              </button>
            )
          })}
          <div ref={indRef} className="ap-tabs-ind" aria-hidden="true" style={{ opacity: 0 }} />
        </div>
        {hasMore ? (
          <>
            <button
              ref={moreRef}
              type="button"
              className={`ap-tabs-more${activeOverflowed ? ' is-selected' : ''}`}
              aria-haspopup="menu"
              aria-expanded={moreOpen}
              aria-label="More tabs"
              onClick={() => setMoreOpen((o) => !o)}
            >
              <MoreHorizontal size={16} aria-hidden="true" />
            </button>
            <Menu
              open={moreOpen}
              items={overflowItems}
              anchorRect={
                moreOpen && moreRef.current
                  ? {
                      left: moreRef.current.getBoundingClientRect().left,
                      bottom: moreRef.current.getBoundingClientRect().bottom,
                      width: moreRef.current.getBoundingClientRect().width,
                    }
                  : null
              }
              onClose={() => setMoreOpen(false)}
              minWidth={180}
            />
          </>
        ) : null}
      </div>
      <div className="ap-tabs-measure" aria-hidden="true">
        {tabs.map((t, i) => (
          <span
            key={t.id}
            ref={(el) => {
              measureRefs.current[i] = el
            }}
            className="ap-tab"
          >
            {t.icon != null ? (
              <span className="ap-tab-icon" aria-hidden="true">
                {t.icon}
              </span>
            ) : null}
            <span className="ap-tab-label">{t.label}</span>
            {t.count != null ? <span className="ap-tab-count">{t.count}</span> : null}
          </span>
        ))}
      </div>
      {renderPanel ? (
        <div
          id={panelId}
          role="tabpanel"
          tabIndex={0}
          aria-labelledby={active ? `${base}-tab-${active}` : undefined}
          className="ap-tabpanel"
        >
          {renderPanel(active)}
        </div>
      ) : null}
    </div>
  )
}
