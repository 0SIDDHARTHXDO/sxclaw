// Rail (PRD §4.2, §4.6, §13.23). The left navigation region: three destination groups
// plus Settings pinned at the bottom, an optional Pinned subsection and a scrollable
// Recent-tasks list. A single volt-400 bar slides between destinations (spring.snappy,
// shared-layout). Collapsing (Ctrl+B, owned by the parent) fades the labels then FLIPs
// the width (T19); collapsed, hovering peeks the Rail open as a shadowed overlay that
// never pushes the Stage. Keyboard: Up/Down roves items, Enter opens, Right/Left
// expand/collapse. All arithmetic lives in railModel (node-tested); this owns the DOM,
// focus, timers and animation. Every class is ap-namespaced.
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { ChevronsLeft, ChevronsRight } from 'lucide-react'
import { Kbd } from '../primitives/Kbd'
import { Tooltip } from '../primitives/Tooltip'
import { RailGlyph } from './icons'
import {
  RAIL_DESTINATIONS,
  RAIL_SETTINGS,
  railGroups,
  recentTasks,
  pinnedTasks,
  canPin,
  moveRailFocus,
  HOVER_PEEK_ENTER_MS,
  HOVER_PEEK_LEAVE_MS,
  type RailDestination,
  type RailDestinationId,
} from './railModel'

/** A task as the Rail needs it for the Recent list and Pinned subsection. */
export interface RailTask {
  id: string
  title: string
  /** Epoch ms; higher is more recent (drives Recent ordering). */
  openedAt: number
  /** Running tasks stay in Recent even when older, and show a live state dot. */
  running: boolean
  /** Task is waiting on the user (needs-you) — shown with an amber dot. */
  needsYou?: boolean
}
/** Live badge values the Rail paints onto destinations (§4.2). Absent = no badge. */
export interface RailBadges {
  tasksRunning?: number
  tasksNeedsYou?: number
  computerCustody?: boolean
  filesIndexing?: boolean
  automationsFailures?: number
  skillsUpdates?: number
  modelsUnreachable?: boolean
  settingsUpdate?: boolean
}

export interface RailProps {
  /** The active destination (drives the sliding volt-400 bar + surface.selected). */
  activeId: RailDestinationId
  /** Active workspace name — the middle group's label, with a tint dot. */
  workspaceName: string
  /** Optional workspace tint colour for the group-label dot. */
  workspaceTint?: string
  /** Collapsed to 56px (labels hidden); the parent owns the toggle (Ctrl+B). */
  collapsed?: boolean
  badges?: RailBadges
  /** Task pool for Recent/Pinned; Recent is derived (running-aware), capped at 5. */
  tasks?: RailTask[]
  /** The currently open task id (highlighted in Recent/Pinned). */
  activeTaskId?: string
  /** Pinned task ids in pin order (max 8); drag a Recent item here to pin. */
  pinnedIds?: string[]
  onSelect: (id: RailDestinationId) => void
  onOpenTask?: (taskId: string) => void
  onToggleCollapse?: () => void
  onPinnedIdsChange?: (ids: string[]) => void
  /** Fires when the collapsed Rail peeks open / closes (so the parent can dim, etc.). */
  onPeekChange?: (peeked: boolean) => void
  className?: string
  id?: string
}
export function Rail(props: RailProps): React.JSX.Element {
  const {
    activeId, workspaceName, workspaceTint, collapsed = false, badges, activeTaskId,
    pinnedIds = [], onSelect, onOpenTask, onToggleCollapse, onPinnedIdsChange,
    onPeekChange, className, id,
  } = props
  const tasks = useMemo(() => props.tasks ?? [], [props.tasks])

  const groups = useMemo(() => railGroups(workspaceName), [workspaceName])
  const recent = useMemo(() => recentTasks(tasks), [tasks])
  const pinned = useMemo(() => pinnedTasks(pinnedIds, tasks), [pinnedIds, tasks])

  const rootRef = useRef<HTMLDivElement | null>(null)
  const itemRefs = useRef<Map<string, HTMLElement>>(new Map())
  const enterTimer = useRef<number | undefined>(undefined)
  const leaveTimer = useRef<number | undefined>(undefined)

  const [focusKey, setFocusKey] = useState<string>(activeId)
  const [peeked, setPeeked] = useState(false)
  const [bar, setBar] = useState<{ top: number; visible: boolean }>({ top: 0, visible: false })
  const [dragging, setDragging] = useState(false)
  const [dragOverPins, setDragOverPins] = useState(false)

  const expanded = !collapsed || peeked

  // Flat top-to-bottom focus order (§4.6): destinations, pins, recent, then Settings.
  const flatOrder = useMemo(() => {
    const dests = RAIL_DESTINATIONS.filter((d) => d.group !== 'bottom').map((d) => d.id as string)
    const pins = pinned.map((t) => `pin:${t.id}`)
    const recents = recent.map((t) => `rec:${t.id}`)
    return [...dests, ...pins, ...recents, 'settings']
  }, [pinned, recent])
  const rovingKey = flatOrder.includes(focusKey) ? focusKey : flatOrder[0]!

  const setItemRef = useCallback(
    (key: string) =>
      (el: HTMLElement | null): void => {
        if (el) itemRefs.current.set(key, el)
        else itemRefs.current.delete(key)
      },
    [],
  )
  const focusItem = useCallback((key: string): void => {
    setFocusKey(key)
    itemRefs.current.get(key)?.focus()
  }, [])
  const clearPeekTimers = useCallback((): void => {
    if (enterTimer.current !== undefined) window.clearTimeout(enterTimer.current)
    if (leaveTimer.current !== undefined) window.clearTimeout(leaveTimer.current)
    enterTimer.current = undefined
    leaveTimer.current = undefined
  }, [])
  const handleMouseEnter = useCallback((): void => {
    if (!collapsed) return
    clearPeekTimers()
    enterTimer.current = window.setTimeout(() => setPeeked(true), HOVER_PEEK_ENTER_MS)
  }, [collapsed, clearPeekTimers])
  const handleMouseLeave = useCallback((): void => {
    clearPeekTimers()
    leaveTimer.current = window.setTimeout(() => setPeeked(false), HOVER_PEEK_LEAVE_MS)
  }, [clearPeekTimers])

  useEffect(() => {
    if (!collapsed) {
      clearPeekTimers()
      setPeeked(false)
    }
  }, [collapsed, clearPeekTimers])
  useEffect(() => clearPeekTimers, [clearPeekTimers])
  useEffect(() => {
    onPeekChange?.(peeked)
  }, [peeked, onPeekChange])

  // The active bar tracks the active destination's box, measured against the Rail root so
  // it slides across group boundaries (§4.6). Recompute on selection, collapse and resize.
  const measureBar = useCallback((): void => {
    const root = rootRef.current
    const el = itemRefs.current.get(activeId)
    if (!root || !el) {
      setBar((b) => (b.visible ? { ...b, visible: false } : b))
      return
    }
    const r = root.getBoundingClientRect()
    const e = el.getBoundingClientRect()
    setBar({ top: e.top - r.top + (e.height - 16) / 2, visible: true })
  }, [activeId])
  useLayoutEffect(measureBar, [measureBar, expanded, groups, pinned, recent])
  useEffect(() => {
    const root = rootRef.current
    if (!root || typeof ResizeObserver === 'undefined') return
    const ro = new ResizeObserver(() => measureBar())
    ro.observe(root)
    return () => ro.disconnect()
  }, [measureBar])
  const onKeyDown = useCallback(
    (e: React.KeyboardEvent): void => {
      switch (e.key) {
        case 'ArrowDown':
          e.preventDefault()
          focusItem(moveRailFocus(flatOrder, rovingKey, 1))
          break
        case 'ArrowUp':
          e.preventDefault()
          focusItem(moveRailFocus(flatOrder, rovingKey, -1))
          break
        case 'ArrowRight':
          if (collapsed) {
            e.preventDefault()
            onToggleCollapse?.()
          }
          break
        case 'ArrowLeft':
          if (!collapsed) {
            e.preventDefault()
            onToggleCollapse?.()
          }
          break
        case 'Home':
          e.preventDefault()
          focusItem(flatOrder[0]!)
          break
        case 'End':
          e.preventDefault()
          focusItem(flatOrder[flatOrder.length - 1]!)
          break
        default:
          break
      }
    },
    [flatOrder, rovingKey, focusItem, collapsed, onToggleCollapse],
  )

  const handleDropPin = useCallback(
    (e: React.DragEvent): void => {
      e.preventDefault()
      setDragOverPins(false)
      const taskId = e.dataTransfer.getData('text/x-sxclaw-task')
      if (!taskId || !onPinnedIdsChange || pinnedIds.includes(taskId) || !canPin(pinnedIds)) return
      onPinnedIdsChange([...pinnedIds, taskId])
    },
    [pinnedIds, onPinnedIdsChange],
  )
  const unpin = useCallback(
    (taskId: string): void => {
      onPinnedIdsChange?.(pinnedIds.filter((x) => x !== taskId))
    },
    [pinnedIds, onPinnedIdsChange],
  )
  const renderBadge = (d: RailDestination): React.JSX.Element | null => {
    const b = badges
    if (!b) return null
    switch (d.id) {
      case 'tasks': {
        const run = b.tasksRunning ?? 0
        const need = b.tasksNeedsYou ?? 0
        if (run <= 0 && need <= 0) return null
        return (
          <span className="ap-rail-badge ap-rail-badge--counters" aria-hidden="true">
            {run > 0 ? <span className="ap-rail-count ap-rail-count--run">{run}</span> : null}
            {need > 0 ? <span className="ap-rail-count ap-rail-count--need">{need}</span> : null}
          </span>
        )
      }
      case 'computer':
        return b.computerCustody ? <span className="ap-rail-badge ap-rail-dot ap-rail-dot--custody" aria-hidden="true" /> : null
      case 'files':
        return b.filesIndexing ? <span className="ap-rail-badge ap-rail-indexing" aria-hidden="true" /> : null
      case 'automations': {
        const n = b.automationsFailures ?? 0
        return n > 0 ? <span className="ap-rail-badge ap-rail-count ap-rail-count--fail">{n}</span> : null
      }
      case 'skills': {
        const n = b.skillsUpdates ?? 0
        return n > 0 ? <span className="ap-rail-badge ap-rail-count ap-rail-count--neutral">{n}</span> : null
      }
      case 'models':
        return b.modelsUnreachable ? <span className="ap-rail-badge ap-rail-dot ap-rail-dot--error" aria-hidden="true" /> : null
      case 'settings':
        return b.settingsUpdate ? <span className="ap-rail-badge ap-rail-dot ap-rail-dot--update" aria-hidden="true" /> : null
      default:
        return null
    }
  }
  const renderDestination = (d: RailDestination): React.JSX.Element => {
    const active = d.id === activeId
    const btn = (
      <button
        type="button"
        ref={setItemRef(d.id)}
        className={`ap-rail-item${active ? ' is-active' : ''}`}
        aria-current={active ? 'page' : undefined}
        aria-keyshortcuts={d.shortcut.replace('Ctrl+', 'Control+')}
        tabIndex={rovingKey === d.id ? 0 : -1}
        onClick={() => {
          setFocusKey(d.id)
          onSelect(d.id)
        }}
        onFocus={() => setFocusKey(d.id)}
      >
        <span className="ap-rail-icon">
          <RailGlyph icon={d.icon} />
        </span>
        <span className="ap-rail-label">{d.label}</span>
        {renderBadge(d)}
        {expanded ? <Kbd keys={d.shortcut} size="small" className="ap-rail-kbd" /> : null}
      </button>
    )
    return (
      <li key={d.id} className="ap-rail-item-wrap">
        <Tooltip label={d.label} shortcut={d.shortcut} side="right" disabled={expanded}>
          {btn}
        </Tooltip>
      </li>
    )
  }
  const renderTask = (t: RailTask, kind: 'pin' | 'rec'): React.JSX.Element => {
    const key = `${kind}:${t.id}`
    const isOpen = t.id === activeTaskId
    const state = t.running ? 'running' : t.needsYou ? 'needs' : 'idle'
    const btn = (
      <button
        type="button"
        ref={setItemRef(key)}
        className={`ap-rail-task${isOpen ? ' is-active' : ''}`}
        aria-current={isOpen ? 'true' : undefined}
        tabIndex={rovingKey === key ? 0 : -1}
        draggable={kind === 'rec'}
        title={!expanded ? t.title : undefined}
        onDragStart={
          kind === 'rec'
            ? (e) => {
                e.dataTransfer.setData('text/x-sxclaw-task', t.id)
                e.dataTransfer.effectAllowed = 'copy'
                setDragging(true)
              }
            : undefined
        }
        onDragEnd={kind === 'rec' ? () => setDragging(false) : undefined}
        onClick={() => {
          setFocusKey(key)
          onOpenTask?.(t.id)
        }}
        onFocus={() => setFocusKey(key)}
      >
        <span className={`ap-rail-task-dot ap-rail-task-dot--${state}`} aria-hidden="true" />
        <span className="ap-rail-label ap-rail-task-title">{t.title}</span>
      </button>
    )
    if (kind === 'pin') {
      return (
        <li key={key} className="ap-rail-task-wrap ap-rail-pinned">
          {btn}
          {expanded ? (
            <button type="button" className="ap-rail-unpin" aria-label={`Unpin ${t.title}`} tabIndex={-1} onClick={() => unpin(t.id)}>
              <span aria-hidden="true">×</span>
            </button>
          ) : null}
        </li>
      )
    }
    return (
      <li key={key} className="ap-rail-task-wrap">
        {btn}
      </li>
    )
  }
  const tintStyle = { '--ap-tint': workspaceTint ?? 'var(--volt-400)' } as React.CSSProperties & Record<string, string>
  const barStyle = { transform: `translateY(${bar.top}px)`, opacity: bar.visible ? 1 : 0 } as React.CSSProperties
  const showPinned = pinned.length > 0 || (dragging && Boolean(onPinnedIdsChange))
  const rootClass = ['ap-rail', collapsed ? 'is-collapsed' : '', peeked ? 'is-peek' : '', className ?? ''].filter(Boolean).join(' ')

  return (
    <div
      ref={rootRef}
      id={id}
      className={rootClass}
      data-collapsed={collapsed ? 'true' : undefined}
      onMouseEnter={handleMouseEnter}
      onMouseLeave={handleMouseLeave}
      onKeyDown={onKeyDown}
    >
      <span className="ap-rail-active-bar" aria-hidden="true" style={barStyle} />

      {groups.map((g) => (
        <div key={g.id} className="ap-rail-group" role="group" aria-label={g.label ?? undefined}>
          {g.label !== null ? (
            <div className="ap-rail-group-label" aria-hidden="true">
              {g.id === 'workspace' ? <span className="ap-rail-tint" style={tintStyle} /> : null}
              <span className="ap-rail-group-text">{g.label}</span>
            </div>
          ) : null}
          <ul className="ap-rail-list">{g.destinations.map(renderDestination)}</ul>
        </div>
      ))}
      <div className="ap-rail-scroll">
        {showPinned ? (
          <div
            className={`ap-rail-sub ap-rail-sub--pins${dragOverPins ? ' is-drop' : ''}`}
            onDragOver={
              onPinnedIdsChange
                ? (e) => {
                    e.preventDefault()
                    e.dataTransfer.dropEffect = 'copy'
                    setDragOverPins(true)
                  }
                : undefined
            }
            onDragLeave={() => setDragOverPins(false)}
            onDrop={onPinnedIdsChange ? handleDropPin : undefined}
          >
            {expanded ? <div className="ap-rail-sub-label" aria-hidden="true">PINNED</div> : null}
            <ul className="ap-rail-list">{pinned.map((t) => renderTask(t, 'pin'))}</ul>
            {pinned.length === 0 && expanded ? <div className="ap-rail-drop-hint">Drop to pin</div> : null}
          </div>
        ) : null}

        {recent.length > 0 ? (
          <div className="ap-rail-sub ap-rail-sub--recent">
            {expanded ? <div className="ap-rail-sub-label" aria-hidden="true">RECENT</div> : null}
            <ul className="ap-rail-list">{recent.map((t) => renderTask(t, 'rec'))}</ul>
          </div>
        ) : null}
      </div>

      <div className="ap-rail-footer">
        <ul className="ap-rail-list ap-rail-bottom">{renderDestination(RAIL_SETTINGS)}</ul>
        {onToggleCollapse ? (
          <button
            type="button"
            className="ap-rail-collapse"
            aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            aria-keyshortcuts="Control+B"
            aria-expanded={expanded}
            tabIndex={-1}
            onClick={onToggleCollapse}
          >
            <span className="ap-rail-icon">{collapsed ? <ChevronsRight size={18} /> : <ChevronsLeft size={18} />}</span>
            {expanded ? <span className="ap-rail-label">Collapse</span> : null}
          </button>
        ) : null}
      </div>

    </div>
  )
}







