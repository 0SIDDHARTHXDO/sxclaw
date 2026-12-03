import { useEffect, useRef, type CSSProperties, type ReactNode, type RefObject } from 'react'
import { createPortal } from 'react-dom'
import { useDropdownHost, useDropdownPosition, useDropdownPresence } from './menuPopover'
import './select-menu.css'

/** Shared floating ownership for searchable panels that contain multiple actions per row. */
export function FloatingPanel({ open, anchor, onClose, label, children, className, width = 360 }: {
  open: boolean; anchor: RefObject<HTMLElement | null>; onClose(): void; label: string; children: ReactNode; className?: string; width?: number
}): React.JSX.Element | null {
  const surface = useRef<HTMLDivElement | null>(null)
  const presence = useDropdownPresence(open)
  const host = useDropdownHost(anchor, presence.present)
  const position = useDropdownPosition(surface, host, anchor, { minWidth: width })
  const close = useRef(onClose); close.current = onClose
  useEffect(() => {
    if (!open || !host) return
    const panel = surface.current
    if (!panel) return
    const initial = panel.querySelector<HTMLElement>('input:not(:disabled),button:not(:disabled),[tabindex="0"]')
    initial?.focus({ preventScroll: true })
    const down = (event: PointerEvent): void => {
      if (event.target instanceof Node && !panel.contains(event.target) && !anchor.current?.contains(event.target)) close.current()
    }
    document.addEventListener('pointerdown', down, true)
    return () => document.removeEventListener('pointerdown', down, true)
  }, [open, host, anchor])
  if (!presence.present || !host) return null
  return createPortal(<div ref={surface} className={`ap-menu ap-dropdown-surface ap-floating-panel ${className ?? ''}`} style={{ ...presence.motionStyle, ...position, width } as CSSProperties}
    data-ap-dropdown-popup="true" data-state={presence.phase} inert={!open} aria-hidden={!open || undefined} role="dialog" aria-label={label}
    onKeyDown={event => {
      if (event.nativeEvent.isComposing) return
      if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); close.current(); anchor.current?.focus(); return }
      if (!['Tab', 'ArrowDown', 'ArrowUp'].includes(event.key)) return
      const controls = Array.from(surface.current?.querySelectorAll<HTMLElement>('input:not(:disabled),button:not(:disabled),a[href],[tabindex="0"]') ?? []).filter(element => element.getClientRects().length > 0)
      const index = controls.indexOf(document.activeElement as HTMLElement)
      if (!controls.length) return
      event.preventDefault(); event.stopPropagation()
      const direction = event.key === 'ArrowUp' || event.key === 'Tab' && event.shiftKey ? -1 : 1
      controls[(index + direction + controls.length) % controls.length]?.focus()
    }}>{children}</div>, host)
}
