// Tooltip (PRD 13.27). A Radix-free, accessible tooltip: a non-interactive glass label
// portalled to <body>, positioned 6 px from its trigger (top by default, flips when it
// doesn't fit — tooltipModel). Appears on hover (after a short delay) and immediately on
// keyboard focus; hides 80 ms after leave/blur, or at once on Escape. An optional shortcut
// follows the label as a small borderless Kbd (13.33). role="tooltip" wired to the trigger
// via aria-describedby. Never interactive (pointer-events: none) and never the sole home of
// information — icon-only triggers still carry their own aria-label.
import { cloneElement, isValidElement, useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Kbd } from './Kbd'
import {
  positionTooltip,
  TOOLTIP_GAP,
  TOOLTIP_HIDE_MS,
  TOOLTIP_MAX_WIDTH,
  TOOLTIP_SHOW_MS,
  type TooltipPosition,
  type TooltipSide,
} from './tooltipModel'

export interface TooltipProps {
  /** The tooltip text. Icon-only triggers must ALSO carry their own aria-label. */
  label: React.ReactNode
  /** Optional shortcut, rendered after the label as a small Kbd (e.g. "Ctrl+K"). */
  shortcut?: string
  /** Preferred side; flips to the opposite when it doesn't fit. Default "top". */
  side?: TooltipSide
  /** When set, the tooltip never opens (the trigger keeps its own behaviour). */
  disabled?: boolean
  /** A single trigger element; handlers and aria-describedby are merged onto it. */
  children: React.ReactElement
}

export function Tooltip(props: TooltipProps): React.JSX.Element {
  const { label, shortcut, side = 'top', disabled = false, children } = props
  const triggerRef = useRef<HTMLElement | null>(null)
  const tipRef = useRef<HTMLDivElement | null>(null)
  const showTimer = useRef<number | undefined>(undefined)
  const hideTimer = useRef<number | undefined>(undefined)
  const [open, setOpen] = useState(false)
  const [pos, setPos] = useState<TooltipPosition | null>(null)
  const id = `${useId().replace(/:/g, '')}-tip`

  const clearTimers = useCallback((): void => {
    if (showTimer.current !== undefined) window.clearTimeout(showTimer.current)
    if (hideTimer.current !== undefined) window.clearTimeout(hideTimer.current)
    showTimer.current = undefined
    hideTimer.current = undefined
  }, [])

  const doOpen = useCallback(
    (el: HTMLElement): void => {
      clearTimers()
      triggerRef.current = el
      setPos(null)
      setOpen(true)
    },
    [clearTimers],
  )

  const scheduleOpen = useCallback(
    (el: HTMLElement): void => {
      clearTimers()
      showTimer.current = window.setTimeout(() => doOpen(el), TOOLTIP_SHOW_MS)
    },
    [clearTimers, doOpen],
  )

  const scheduleClose = useCallback((): void => {
    clearTimers()
    hideTimer.current = window.setTimeout(() => setOpen(false), TOOLTIP_HIDE_MS)
  }, [clearTimers])

  // Measure trigger + tip and place the tip; reposition on scroll/resize while open.
  useLayoutEffect(() => {
    if (!open) return
    const trigger = triggerRef.current
    const tip = tipRef.current
    if (!trigger || !tip) return
    const compute = (): void => {
      const t = trigger.getBoundingClientRect()
      const r = tip.getBoundingClientRect()
      setPos(
        positionTooltip(
          { x: t.left, y: t.top, width: t.width, height: t.height },
          { width: r.width, height: r.height },
          { width: window.innerWidth, height: window.innerHeight },
          TOOLTIP_GAP,
          side,
        ),
      )
    }
    compute()
    window.addEventListener('scroll', compute, true)
    window.addEventListener('resize', compute)
    return () => {
      window.removeEventListener('scroll', compute, true)
      window.removeEventListener('resize', compute)
    }
  }, [open, side, label, shortcut])

  // Escape hides immediately; timers are cleared on unmount.
  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') {
        clearTimers()
        setOpen(false)
      }
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [open, clearTimers])
  useEffect(() => clearTimers, [clearTimers])

  if (!isValidElement(children)) return <>{children}</>
  const childProps = children.props as Record<string, ((e: unknown) => void) | string | undefined>
  const describedBy = open
    ? [childProps['aria-describedby'], id].filter(Boolean).join(' ')
    : childProps['aria-describedby']

  const merged = {
    onMouseEnter: (e: React.MouseEvent<HTMLElement>): void => {
      ;(childProps.onMouseEnter as ((e: unknown) => void) | undefined)?.(e)
      if (!disabled) scheduleOpen(e.currentTarget)
    },
    onMouseLeave: (e: React.MouseEvent<HTMLElement>): void => {
      ;(childProps.onMouseLeave as ((e: unknown) => void) | undefined)?.(e)
      scheduleClose()
    },
    onFocus: (e: React.FocusEvent<HTMLElement>): void => {
      ;(childProps.onFocus as ((e: unknown) => void) | undefined)?.(e)
      if (!disabled) doOpen(e.currentTarget)
    },
    onBlur: (e: React.FocusEvent<HTMLElement>): void => {
      ;(childProps.onBlur as ((e: unknown) => void) | undefined)?.(e)
      scheduleClose()
    },
    'aria-describedby': describedBy || undefined,
  }

  const tipStyle: React.CSSProperties = {
    position: 'fixed',
    left: pos ? pos.x : 0,
    top: pos ? pos.y : 0,
    maxWidth: TOOLTIP_MAX_WIDTH,
    visibility: pos ? 'visible' : 'hidden',
  }

  return (
    <>
      {cloneElement(children, merged)}
      {open && typeof document !== 'undefined'
        ? createPortal(
            <div ref={tipRef} id={id} role="tooltip" className={`ap-tooltip ap-tooltip--${pos?.side ?? side}`} style={tipStyle} data-visible={pos ? 'true' : 'false'}>
              <span className="ap-tooltip-label">{label}</span>
              {shortcut ? <Kbd keys={shortcut} size="small" className="ap-tooltip-kbd" /> : null}
            </div>,
            document.body,
          )
        : null}
    </>
  )
}
