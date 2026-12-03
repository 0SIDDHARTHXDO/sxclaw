import { useEffect, useId, useLayoutEffect, useRef, useState, type CSSProperties, type RefObject } from 'react'
import { createPortal } from 'react-dom'
import { ChevronRight } from 'lucide-react'
import { advanceTypeAhead, edgeIndex, isFocusable, nextEnabledIndex } from './menuModel'
import { focusAfterDropdown, useDropdownHost, useDropdownPosition, useDropdownPresence } from './menuPopover'
import { Kbd } from './Kbd'
import './select-menu.css'

export interface MenuItem {
  id: string
  label?: string
  kind?: 'item' | 'separator' | 'group' | 'submenu'
  icon?: React.ReactNode
  shortcut?: string
  destructive?: boolean
  disabled?: boolean
  disabledReason?: string
  onSelect?: () => void
  items?: MenuItem[]
}
export interface MenuProps {
  open: boolean
  items: MenuItem[]
  at?: { x: number; y: number }
  anchorRect?: { left: number; top?: number; bottom: number; width: number } | null
  onClose: () => void
  minWidth?: number
  labelledBy?: string
  className?: string
}

export function Menu({ open, items, at, anchorRect, onClose, minWidth, labelledBy, className }: MenuProps): React.JSX.Element {
  const marker = useRef<HTMLSpanElement | null>(null)
  const trigger = useRef<HTMLElement | null>(null)
  const anchor = useRef<HTMLElement | null>(null)
  const surface = useRef<HTMLDivElement | null>(null)
  const previousOpen = useRef(false)
  const presence = useDropdownPresence(open)
  useLayoutEffect(() => {
    if (open && !previousOpen.current) {
      trigger.current = document.activeElement instanceof HTMLElement ? document.activeElement : null
      const bounds = trigger.current?.getBoundingClientRect()
      anchor.current = !at && anchorRect && bounds && Math.abs(bounds.left - anchorRect.left) < 2 && Math.abs(bounds.bottom - anchorRect.bottom) < 2 ? trigger.current : null
    }
    previousOpen.current = open
  }, [open, at, anchorRect])
  const host = useDropdownHost(marker, presence.present)
  const position = useDropdownPosition(surface, host, anchor, { point: at, rect: anchorRect, minWidth })
  const close = (restore = true): void => { onClose(); if (restore) trigger.current?.focus() }
  const closeRef = useRef(close)
  closeRef.current = close
  useEffect(() => {
    if (!open || !host) return
    const down = (event: PointerEvent): void => {
      if (event.target instanceof Node && !host.contains(event.target)) closeRef.current(false)
    }
    document.addEventListener('pointerdown', down, true)
    return () => document.removeEventListener('pointerdown', down, true)
  }, [open, host])
  return <><span ref={marker} hidden />{presence.present && host ? createPortal(
    <div ref={surface} data-ap-dropdown-popup="true" data-state={presence.phase} inert={!open} aria-hidden={!open || undefined}
      className={`ap-menu ap-dropdown-surface${className ? ` ${className}` : ''}`} style={{ ...presence.motionStyle, ...position }}>
      <MenuList items={items} onClose={() => close()} host={host} open={open && position.visibility === 'visible'} trigger={trigger} labelledBy={labelledBy} onTab={(backwards) => { close(false); focusAfterDropdown(trigger.current, backwards) }} />
    </div>, host) : null}</>
}

interface MenuListProps {
  items: MenuItem[]
  onClose: () => void
  host: HTMLElement
  open: boolean
  trigger: RefObject<HTMLElement | null>
  labelledBy?: string | undefined
  onTab: (backwards: boolean) => void
  onCloseSubmenu?: (() => void) | undefined
}
function MenuList({ items, onClose, host, open, trigger, labelledBy, onTab, onCloseSubmenu }: MenuListProps): React.JSX.Element {
  const [active, setActive] = useState(() => edgeIndex(items, 'first'))
  const [openSub, setOpenSub] = useState<string | null>(null)
  const rows = useRef<Array<HTMLButtonElement | null>>([])
  const list = useRef<HTMLUListElement | null>(null)
  const typed = useRef({ buffer: '', time: 0 })
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const base = useId().replace(/:/g, '')
  const activeIndex = isFocusable(items[active]) ? active : edgeIndex(items, 'first')
  const focus = (index: number): void => { setActive(index); rows.current[index]?.focus({ preventScroll: true }); rows.current[index]?.scrollIntoView({ block: 'nearest' }) }
  useLayoutEffect(() => { if (open) { setOpenSub(null); focus(edgeIndex(items, 'first')); if (edgeIndex(items, 'first') < 0) list.current?.focus() } }, [open])
  useEffect(() => () => { if (timer.current) clearTimeout(timer.current) }, [])
  const activate = (index: number): void => {
    const item = items[index]
    if (!open || !item || !isFocusable(item)) return
    if (item.kind === 'submenu') setOpenSub(item.id)
    else { item.onSelect?.(); onClose() }
  }
  const onKey = (event: React.KeyboardEvent): void => {
    if (event.nativeEvent.isComposing || event.keyCode === 229) return
    switch (event.key) {
      case 'ArrowDown': event.preventDefault(); event.stopPropagation(); focus(nextEnabledIndex(items, activeIndex, 1)); break
      case 'ArrowUp': event.preventDefault(); event.stopPropagation(); focus(nextEnabledIndex(items, activeIndex, -1)); break
      case 'Home': event.preventDefault(); event.stopPropagation(); focus(edgeIndex(items, 'first')); break
      case 'End': event.preventDefault(); event.stopPropagation(); focus(edgeIndex(items, 'last')); break
      case 'ArrowRight': event.preventDefault(); event.stopPropagation(); if (items[activeIndex]?.kind === 'submenu') activate(activeIndex); break
      case 'ArrowLeft': event.preventDefault(); event.stopPropagation(); onCloseSubmenu?.(); break
      case 'Escape': event.preventDefault(); event.stopPropagation(); if (onCloseSubmenu) onCloseSubmenu(); else onClose(); break
      case 'Tab': event.preventDefault(); event.stopPropagation(); onTab(event.shiftKey); break
      case 'Enter': case ' ': event.preventDefault(); event.stopPropagation(); activate(activeIndex); break
      default:
        if (event.key.length === 1 && !event.ctrlKey && !event.metaKey && !event.altKey) {
          event.preventDefault(); event.stopPropagation()
          const time = Date.now()
          const next = advanceTypeAhead(items, time - typed.current.time < 650 ? typed.current.buffer : '', event.key, activeIndex)
          typed.current = { buffer: next.buffer, time }
          if (next.index >= 0) focus(next.index)
        }
    }
  }
  return <ul ref={list} className="ap-menu-list" role="menu" tabIndex={-1} aria-label={labelledBy ? undefined : 'Menu'} aria-labelledby={labelledBy} onKeyDown={onKey}>
    {items.map((item, index) => {
      if (item.kind === 'separator') return <li key={item.id} role="separator" className="ap-menu-sep" />
      if (item.kind === 'group') return <li key={item.id} role="presentation" className="ap-menu-group">{item.label}</li>
      const isSub = item.kind === 'submenu'
      const expanded = open && openSub === item.id && !item.disabled
      return <li key={item.id} role="none" className="ap-menu-subwrap">
        <button type="button" ref={(element) => { rows.current[index] = element }} role="menuitem" tabIndex={activeIndex === index ? 0 : -1}
          id={`${base}-${index}`} className={`ap-menu-item${activeIndex === index ? ' is-active' : ''}${item.destructive ? ' ap-menu-item--danger' : ''}`}
          style={{ '--ap-option-index': Math.min(index, 7) } as CSSProperties}
          aria-haspopup={isSub ? 'menu' : undefined} aria-expanded={isSub ? expanded : undefined} aria-controls={expanded ? `${base}-sub-${index}` : undefined}
          aria-disabled={item.disabled || undefined} title={item.disabled ? item.disabledReason : undefined}
          onFocus={() => { if (!item.disabled) setActive(index) }}
          onPointerEnter={() => {
            if (timer.current) clearTimeout(timer.current)
            if (item.disabled) return
            setActive(index)
            if (isSub) timer.current = setTimeout(() => setOpenSub(item.id), 150)
            else setOpenSub(null)
          }} onPointerLeave={() => { if (timer.current) clearTimeout(timer.current) }} onClick={() => activate(index)}>
          <span className="ap-menu-icon" aria-hidden="true">{item.icon}</span><span className="ap-menu-label">{item.label}</span>
          {isSub ? <ChevronRight size={14} className="ap-menu-chev" aria-hidden="true" /> : item.shortcut ? <Kbd keys={item.shortcut} size="small" className="ap-menu-kbd" /> : null}
        </button>
        {isSub ? <Submenu open={expanded} anchor={() => rows.current[index] ?? null} host={host} id={`${base}-sub-${index}`}>
          <MenuList items={item.items ?? []} onClose={onClose} host={host} open={expanded} trigger={trigger} labelledBy={`${base}-${index}`} onTab={onTab}
            onCloseSubmenu={() => { setOpenSub(null); focus(index) }} />
        </Submenu> : null}
      </li>
    })}
    {items.length === 0 ? <li role="presentation" className="ap-select-empty">No actions available</li> : null}
  </ul>
}
function Submenu({ open, anchor, host, id, children }: { open: boolean; anchor: () => HTMLElement | null; host: HTMLElement; id: string; children: React.ReactNode }): React.JSX.Element | null {
  const surface = useRef<HTMLDivElement | null>(null)
  const anchorRef = useRef<HTMLElement | null>(null)
  const presence = useDropdownPresence(open)
  useLayoutEffect(() => { anchorRef.current = anchor() })
  const position = useDropdownPosition(surface, presence.present ? host : null, anchorRef, { submenu: true })
  return presence.present ? createPortal(<div id={id} ref={surface} className="ap-menu ap-dropdown-surface ap-dropdown-submenu" data-ap-dropdown-popup="true" data-state={presence.phase}
    inert={!open} aria-hidden={!open || undefined} style={{ ...presence.motionStyle, ...position }}>{position.visibility === 'visible' ? children : null}</div>, host) : null
}
