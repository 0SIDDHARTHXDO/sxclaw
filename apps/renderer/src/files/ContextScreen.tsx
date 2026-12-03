// Context screen (PRD §11.3): what the agent knows and follows. A 56 px header (title + New item),
// a 40 px toolbar (pill Tabs All / Instructions / Facts / Notes / Memories with counts, plus a
// filter field), the two-line item list on the Stage, and a markdown-editor Inspector for the
// selected item. Agent-proposed memories float to the top with an amber Proposed chip and are
// accepted (A) or dismissed (D) — nothing is remembered silently. Presentational: data + callbacks
// come from props. Mounting is the caller's job.
import { useCallback, useMemo, useRef, useState } from 'react'
import { Plus, ChevronDown, Sparkles } from 'lucide-react'
import { Button } from '../primitives/Button'
import { TextField } from '../primitives/TextField'
import { Tabs, type TabItem } from '../primitives/Tabs'
import { Toggle } from '../primitives/Toggle'
import { Menu, type MenuItem } from '../primitives/Menu'
import { EmptyState } from '../primitives/EmptyState'
import { ErrorPanel } from '../primitives/ErrorPanel'
import { ContextItemRow } from './ContextItemRow'
import './files.css'
import {
  contextTabCounts, filterContext, sortContext, contextEmptyCopy, contextScopeLabel,
  CONTEXT_TAB_ORDER, CONTEXT_TAB_LABEL, CONTEXT_KIND_LABEL, NEW_CONTEXT_KINDS,
  matchContextShortcut, flatContextOrder, moveContextSelection, toggleContextSelection,
  contextRangeIds, selectedContext,
  type ContextItem, type ContextTab, type ContextKind,
} from './contextModel'

export interface ContextScreenError { title: string; description?: string }
export interface ContextScreenProps {
  items: readonly ContextItem[]
  loading?: boolean
  error?: ContextScreenError | null
  defaultTab?: ContextTab
  onNewItem?: (kind: ContextKind) => void
  onSelectItem?: (item: ContextItem) => void
  onQuickLook?: (item: ContextItem) => void
  onAttachItems?: (items: ContextItem[]) => void
  onDeleteItems?: (items: ContextItem[]) => void
  onToggleEnabled?: (item: ContextItem, enabled: boolean) => void
  onEditContent?: (item: ContextItem, content: string) => void
  onAcceptMemory?: (item: ContextItem) => void
  onDismissMemory?: (item: ContextItem) => void
  onRetry?: () => void
  className?: string
}
export function ContextScreen(props: ContextScreenProps): React.JSX.Element {
  const { items, loading = false, error, className } = props
  const { onNewItem, onSelectItem, onQuickLook, onAttachItems, onDeleteItems,
    onToggleEnabled, onEditContent, onAcceptMemory, onDismissMemory, onRetry } = props
  const sectionRef = useRef<HTMLElement | null>(null)

  const [tab, setTab] = useState<ContextTab>(props.defaultTab ?? 'all')
  const [query, setQuery] = useState('')
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [selectedIds, setSelectedIds] = useState<string[]>([])
  const [anchorId, setAnchorId] = useState<string | null>(null)
  const [focusedId, setFocusedId] = useState<string | null>(null)

  const counts = useMemo(() => contextTabCounts(items), [items])
  const filtered = useMemo(() => sortContext(filterContext(items, tab, query)), [items, tab, query])
  const selected = useMemo(() => filtered.find((i) => i.id === selectedId) ?? null, [filtered, selectedId])
  const order = useMemo(() => flatContextOrder(filtered), [filtered])
  const rovingId = focusedId && order.includes(focusedId) ? focusedId : (order[0] ?? null)
  const itemById = useCallback((id: string | null): ContextItem | undefined =>
    id ? filtered.find((i) => i.id === id) : undefined, [filtered])
  const focusRow = useCallback((id: string | null): void => {
    setFocusedId(id)
    setSelectedId(id)
    if (!id) return
    setSelectedIds([id])
    setAnchorId(id)
    const el = sectionRef.current?.querySelector(`[data-context-id="${id}"]`)
    if (el instanceof HTMLElement) el.focus()
  }, [])
  const select = useCallback((item: ContextItem, e?: React.MouseEvent): void => {
    const additive = !!e && (e.ctrlKey || e.metaKey)
    const range = !!e?.shiftKey && anchorId !== null
    setFocusedId(item.id)
    setSelectedId(item.id)
    setSelectedIds((previous) => {
      if (range && anchorId) return Array.from(new Set([...previous, ...contextRangeIds(order, anchorId, item.id)]))
      if (additive) return toggleContextSelection(previous, item.id)
      return [item.id]
    })
    setAnchorId(item.id)
    onSelectItem?.(item)
  }, [anchorId, onSelectItem, order])
  const actionItems = useCallback((activeId: string | null): ContextItem[] => {
    const ids = selectedIds.length > 0 ? selectedIds : (activeId ? [activeId] : [])
    return selectedContext(filtered, ids)
  }, [filtered, selectedIds])
  const hasQuery = query.trim().length > 0
  const copy = contextEmptyCopy(tab, hasQuery)

  // §11.3 keyboard map. Optional callbacks keep the mounted demo honest while allowing the live
  // host to supply quick-look, attach, and confirmation-backed delete behaviour.
  const onKeyDown = (e: React.KeyboardEvent): void => {
    const target = e.target as HTMLElement | null
    const typing = !!target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)
    if (typing && !(e.ctrlKey || e.metaKey)) return
    if (target?.closest('button,a,input,textarea,select,[contenteditable="true"]')) return
    const shortcut = matchContextShortcut(e.key, e.ctrlKey || e.metaKey, e.shiftKey)
    if (!shortcut) return
    const activeId = focusedId ?? rovingId
    const active = itemById(activeId)
    switch (shortcut) {
      case 'down': e.preventDefault(); focusRow(moveContextSelection(order, activeId, 1)); break
      case 'up': e.preventDefault(); focusRow(moveContextSelection(order, activeId, -1)); break
      case 'open': if (active) { e.preventDefault(); select(active) } break
      case 'quick-look': if (active && onQuickLook) { e.preventDefault(); onQuickLook(active) } break
      case 'attach': { const picked = actionItems(activeId); if (picked.length && onAttachItems) { e.preventDefault(); onAttachItems(picked) } break }
      case 'delete': { const picked = actionItems(activeId); if (picked.length && onDeleteItems) { e.preventDefault(); onDeleteItems(picked) } break }
    }
  }

  const newItems: MenuItem[] = NEW_CONTEXT_KINDS.map((k) => ({
    id: k.kind, label: k.label, onSelect: () => onNewItem?.(k.kind),
  }))
  const tabs: TabItem[] = CONTEXT_TAB_ORDER.map((t) => ({ id: t, label: CONTEXT_TAB_LABEL[t], count: counts[t] }))

  return (
    <section ref={sectionRef} className={`ap-context${className ? ` ${className}` : ''}`} onKeyDown={onKeyDown}>
      <header className="ap-context-header">
        <h1 className="ap-context-title t-title-l">Context</h1>
        <div className="ap-context-header-actions">
          <MenuTrigger items={newItems} minWidth={180}>
            {(toggle) => (
              <Button variant="primary" size="m" leadingIcon={<Plus size={16} strokeWidth={2} />} trailingIcon={<ChevronDown size={14} />} onClick={toggle}>
                New item
              </Button>
            )}
          </MenuTrigger>
        </div>
      </header>

      <div className="ap-context-toolbar">
        <Tabs variant="pill" label="Context kinds" tabs={tabs} value={tab} onChange={(v) => { setTab(v as ContextTab); setSelectedId(null); setSelectedIds([]); setAnchorId(null); setFocusedId(null) }} className="ap-context-tabs" />
        <div className="ap-context-toolbar-spacer" />
        <div className="ap-context-search">
          <TextField variant="search" size="s" label="Filter context" placeholder="Filter context" value={query} onChange={setQuery} />
        </div>
      </div>
      <div className="ap-context-body">
        <div className="ap-context-main">
          {loading ? (
            <div className="ap-context-skeletons" aria-hidden>
              {Array.from({ length: 6 }).map((_, i) => <div key={i} className="ap-context-skeleton" />)}
            </div>
          ) : error ? (
            <ErrorPanel title={error.title} {...(error.description ? { description: error.description } : {})} {...(onRetry ? { onRetry } : {})} />
          ) : filtered.length === 0 ? (
            <div className="ap-context-empty-wrap">
              <EmptyState
                icon={<Sparkle20 />}
                title={copy.title}
                description={copy.description}
                {...(copy.action && onNewItem ? { action: { label: copy.action, variant: 'primary' as const, leadingIcon: <Plus size={16} strokeWidth={2} />, onClick: () => onNewItem('instruction') } } : {})}
              />
            </div>
          ) : (
            <div className="ap-context-list" role="grid" aria-label={`Context, ${CONTEXT_TAB_LABEL[tab]}`} aria-rowcount={filtered.length}>
              {filtered.map((item) => (
                <ContextItemRow
                  key={item.id}
                  item={item}
                  selected={selectedIds.includes(item.id)}
                  tabIndex={item.id === rovingId ? 0 : -1}
                  onSelect={(e) => select(item, e)}
                  onFocus={() => { setFocusedId(item.id); setSelectedId(item.id); setSelectedIds([item.id]); setAnchorId(item.id) }}
                  {...(onToggleEnabled ? { onToggleEnabled: (en: boolean) => onToggleEnabled(item, en) } : {})}
                  {...(onAcceptMemory ? { onAccept: () => onAcceptMemory(item) } : {})}
                  {...(onDismissMemory ? { onDismiss: () => onDismissMemory(item) } : {})}
                />
              ))}
            </div>
          )}
        </div>

        {selected ? (
          <ContextInspector
            item={selected}
            {...(onEditContent ? { onEditContent } : {})}
            {...(onToggleEnabled ? { onToggleEnabled } : {})}
            {...(onAcceptMemory ? { onAccept: onAcceptMemory } : {})}
            {...(onDismissMemory ? { onDismiss: onDismissMemory } : {})}
          />
        ) : null}
      </div>

    </section>
  )
}
// A button that opens a Menu anchored to its own bottom-left; open state is local (mirrors the
// Tasks/Files screens).
function MenuTrigger({ items, minWidth, children }: {
  items: MenuItem[]
  minWidth?: number
  children: (toggle: () => void, open: boolean) => React.ReactNode
}): React.JSX.Element {
  const ref = useRef<HTMLSpanElement | null>(null)
  const [open, setOpen] = useState(false)
  const r = open ? ref.current?.getBoundingClientRect() : undefined
  const anchorRect = r ? { left: r.left, bottom: r.bottom, width: r.width } : null
  return (
    <span className="ap-menu-anchor" ref={ref}>
      {children(() => setOpen((o) => !o), open)}
      <Menu open={open} items={items} anchorRect={anchorRect} onClose={() => setOpen(false)} minWidth={minWidth ?? 180} />
    </span>
  )
}
function Sparkle20(): React.JSX.Element {
  return <Sparkles size={20} strokeWidth={2} aria-hidden />
}

// Inspector (§11.3): the selected item's kind, title, scope, its enabled toggle (or Accept/Dismiss
// for a proposed memory), and a markdown editor for the content.
function ContextInspector({ item, onEditContent, onToggleEnabled, onAccept, onDismiss }: {
  item: ContextItem
  onEditContent?: (item: ContextItem, content: string) => void
  onToggleEnabled?: (item: ContextItem, enabled: boolean) => void
  onAccept?: (item: ContextItem) => void
  onDismiss?: (item: ContextItem) => void
}): React.JSX.Element {
  return (
    <aside className="ap-context-inspector" aria-label="Context item">
      <div className="ap-context-inspector-head">
        <span className="ap-context-inspector-kind t-caps-xs" data-kind={item.kind}>{CONTEXT_KIND_LABEL[item.kind]}</span>
        <h2 className="ap-context-inspector-title">{item.title}</h2>
        <span className="ap-context-inspector-scope t-caps-xs">{contextScopeLabel(item)}</span>
      </div>

      {item.proposed ? (
        <div className="ap-context-inspector-proposed">
          <span className="ap-ctx-row-proposed t-caps-xs">Proposed</span>
          <p className="ap-context-inspector-proposed-note">SXCLAW proposed this memory after a run. Accept to keep it, or dismiss it — nothing is remembered silently.</p>
          <div className="ap-context-inspector-decide">
            <Button variant="primary" size="s" onClick={() => onAccept?.(item)}>Accept</Button>
            <Button variant="ghost" size="s" onClick={() => onDismiss?.(item)}>Dismiss</Button>
          </div>
        </div>
      ) : (
        <label className="ap-context-inspector-toggle">
          <Toggle checked={item.enabled} aria-label="Used by SXCLAW" {...(onToggleEnabled ? { onChange: (en: boolean) => onToggleEnabled(item, en) } : {})} />
          <span>Used by SXCLAW</span>
        </label>
      )}

      <div className="ap-context-editor">
        <label className="ap-context-editor-label t-caps-xs" htmlFor={`ctx-editor-${item.id}`}>Content · Markdown</label>
        <textarea
          id={`ctx-editor-${item.id}`}
          className="ap-context-editor-area"
          value={item.content}
          readOnly={!onEditContent}
          spellCheck={false}
          onChange={(e) => onEditContent?.(item, e.target.value)}
        />
      </div>
    </aside>
  )
}
