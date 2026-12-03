import { useLayoutEffect, useRef, useState, type CSSProperties, type RefObject } from 'react'
import { useReducedMotion } from '../motion/useMotionMode'
import { cssEase, exitMs, ms } from '../motion/motion'
import { anchoredPlacement } from './menuModel'

export const dropdownDialogSelector = '[role="dialog"], dialog, [aria-modal="true"]'
export type DropdownPhase = 'opening' | 'open' | 'closing' | 'closed'

/** A cancelled exit never gets to unmount a newly reopened surface. */
export function useDropdownPresence(open: boolean): { present: boolean; phase: DropdownPhase; motionStyle: CSSProperties } {
  const reduced = useReducedMotion()
  const [phase, setPhase] = useState<DropdownPhase>(open ? 'opening' : 'closed')
  useLayoutEffect(() => {
    setPhase(open ? 'opening' : (current) => current === 'closed' ? 'closed' : 'closing')
    const timer = window.setTimeout(() => setPhase(open ? 'open' : 'closed'), open ? ms('fast') : exitMs(ms('fast')))
    return () => window.clearTimeout(timer)
  }, [open])
  return {
    present: open || phase !== 'closed', phase: open && phase === 'closed' ? 'opening' : phase,
    motionStyle: {
      '--ap-drop-enter': `${ms('fast')}ms`, '--ap-drop-exit': `${exitMs(ms('fast'))}ms`,
      '--ap-drop-ease': cssEase('enter'), '--ap-drop-exit-ease': cssEase('exit'),
      '--ap-drop-scale': reduced ? 1 : .97, '--ap-drop-shift': reduced ? '0px' : '3px',
      '--ap-drop-stagger': reduced ? '0ms' : '12ms',
    } as CSSProperties,
  }
}

/** Portals stay descendants of their dialog for accessibility/focus containment.
 * A manual popover promotes that host to the top layer, avoiding overflow and
 * transformed-dialog clipping without moving it outside the modal DOM subtree.
 */
export function useDropdownHost(anchor: RefObject<HTMLElement | null>, present: boolean): HTMLElement | null {
  const [host, setHost] = useState<HTMLElement | null>(null)
  useLayoutEffect(() => {
    if (!present) return
    const origin = anchor.current ?? (document.activeElement instanceof HTMLElement ? document.activeElement : null)
    const parent = origin?.closest(dropdownDialogSelector) ?? document.body
    const element = document.createElement('div')
    element.className = 'ap-dropdown-host'
    element.dataset.apDropdownHost = 'true'
    element.setAttribute('popover', 'manual')
    parent.appendChild(element)
    if (typeof element.showPopover === 'function') {
      try { element.showPopover() } catch { element.removeAttribute('popover') }
    } else element.removeAttribute('popover')
    setHost(element)
    return () => { element.remove(); setHost(null) }
  }, [present, anchor])
  return host
}

export type DropdownAnchor = { left: number; right?: number; top?: number; bottom: number; width?: number }
export function useDropdownPosition(
  surface: RefObject<HTMLElement | null>, host: HTMLElement | null,
  anchor: RefObject<HTMLElement | null>,
  settings: { point?: { x: number; y: number } | undefined; rect?: DropdownAnchor | null | undefined; minWidth?: number | undefined; submenu?: boolean | undefined; matchWidth?: boolean | undefined },
): CSSProperties {
  const [position, setPosition] = useState<CSSProperties>({ visibility: 'hidden' })
  const latest = useRef(settings)
  latest.current = settings
  useLayoutEffect(() => {
    const el = surface.current
    if (!host || !el) return
    let frame = 0
    const update = (): void => {
      const config = latest.current
      const rect = config.point ? null : (anchor.current?.getBoundingClientRect() ?? config.rect)
      const viewport = window.visualViewport
      const vw = viewport?.width ?? window.innerWidth
      const vh = viewport?.height ?? window.innerHeight
      const x = viewport?.offsetLeft ?? 0
      const y = viewport?.offsetTop ?? 0
      const width = Math.min(Math.max(config.minWidth ?? 200, config.matchWidth ? rect?.width ?? 0 : 0), Math.max(0, vw - 16))
      el.style.minWidth = `${width}px`
      el.style.maxWidth = `${Math.max(0, vw - 16)}px`
      if (config.matchWidth) el.style.width = `${width}px`
      const top = rect?.top ?? rect?.bottom ?? config.point?.y ?? 8
      const bottom = rect?.bottom ?? config.point?.y ?? 8
      const below = vh + y - bottom - 12
      const above = top - y - 12
      el.style.maxHeight = `${Math.max(0, Math.min(360, config.submenu || config.point ? vh - 16 : Math.max(below, above)))}px`
      const size = el.getBoundingClientRect()
      const next = anchoredPlacement({
        left: (config.submenu ? rect?.right : rect?.left) ?? config.point?.x ?? 8,
        top, bottom: config.submenu ? top - 4 : bottom,
        width: size.width, height: size.height, viewportWidth: vw, viewportHeight: vh,
        viewportLeft: x, viewportTop: y, point: Boolean(config.point), submenu: Boolean(config.submenu),
      })
      setPosition({ left: next.left, top: next.top, minWidth: width, maxWidth: Math.max(0, vw - 16), maxHeight: el.style.maxHeight,
        ...(config.matchWidth ? { width } : {}), visibility: 'visible', transformOrigin: next.above ? 'bottom left' : 'top left' })
    }
    const schedule = (event?: Event): void => {
      if (event?.target instanceof Node && el.contains(event.target)) return
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(update)
    }
    update()
    const observer = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(() => schedule()) : null
    observer?.observe(el)
    if (anchor.current) observer?.observe(anchor.current)
    window.addEventListener('resize', schedule)
    window.addEventListener('scroll', schedule, true)
    window.visualViewport?.addEventListener('resize', schedule)
    window.visualViewport?.addEventListener('scroll', schedule)
    return () => {
      observer?.disconnect(); cancelAnimationFrame(frame)
      window.removeEventListener('resize', schedule); window.removeEventListener('scroll', schedule, true)
      window.visualViewport?.removeEventListener('resize', schedule); window.visualViewport?.removeEventListener('scroll', schedule)
    }
  }, [host, surface, anchor, settings.point?.x, settings.point?.y, settings.rect?.left, settings.rect?.bottom, settings.minWidth, settings.matchWidth, settings.submenu])
  return position
}

/** Tab advances from the trigger, not from the end of a portal; wrap only in modals. */
export function focusAfterDropdown(trigger: HTMLElement | null, backwards: boolean): void {
  if (!trigger) return
  const dialog = trigger.closest(dropdownDialogSelector)
  const scope = dialog ?? document.body
  const items = Array.from(scope.querySelectorAll<HTMLElement>('a[href],button,input,textarea,[tabindex]'))
    .filter((el) => el.tabIndex >= 0 && !el.matches(':disabled') && !el.closest('[inert],[aria-hidden="true"],[data-ap-dropdown-host]') && el.getClientRects().length > 0)
  const index = items.indexOf(trigger)
  const next = index + (backwards ? -1 : 1)
  const target = items[next] ?? (dialog ? items[backwards ? items.length - 1 : 0] : undefined)
  if (target) target.focus()
  else trigger.focus()
}
