// Toast (PRD 13.21). Glass cards in the Stage's bottom-right corner (16 px from the right,
// 16 px above the Spine, 360 px wide). At most 3 show at once, newest at the bottom (T22).
// Anatomy: a 16 px kind glyph (seal success / volt info / amber warning / red error), a
// label.m title, an optional body.s body (2 lines), up to 2 ghost-s actions, an xs close
// button, and a decorative 24-tick timeout bar that drains along the bottom edge. Hover or
// focus inside ANY toast pauses every toast's timer. role="status" (polite), "alert" for
// errors. Mount <Toaster /> once near the Stage root; raise toasts with the toast.* API.
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { AlertCircle, AlertTriangle, CheckCircle2, Info, X } from 'lucide-react'
import { Button } from './Button'
import { IconButton } from './IconButton'
import { filledTicks } from './progressModel'
import { visibleToasts, type ToastKind } from './toastModel'
import { dismissToast, getToasts, subscribeToasts, type ToastEntry } from './toastStore'
import { frames } from '../motion/raf'

export { toast } from './toastStore'
export type { ToastKind } from './toastModel'
export type { ToastEntry, ToastAction, ToastOptions } from './toastStore'

const GLYPH_SIZE = 16

function KindGlyph({ kind }: { kind: ToastKind }): React.JSX.Element {
  switch (kind) {
    case 'success':
      return <CheckCircle2 size={GLYPH_SIZE} aria-hidden />
    case 'warning':
      return <AlertTriangle size={GLYPH_SIZE} aria-hidden />
    case 'error':
      return <AlertCircle size={GLYPH_SIZE} aria-hidden />
    default:
      return <Info size={GLYPH_SIZE} aria-hidden />
  }
}

const EXIT_MS = 180
const TIMEOUT_TICKS = 24

export function Toaster(): React.JSX.Element {
  const entries = useSyncExternalStore(subscribeToasts, getToasts, getToasts)
  const visible = visibleToasts(entries)

  // Hover or focus anywhere in the viewport pauses every toast's timer (13.21).
  const [hovered, setHovered] = useState(false)
  const [focused, setFocused] = useState(false)
  const paused = hovered || focused

  return (
    <div
      className="ap-toast-viewport"
      role="region"
      aria-label="Notifications"
      onPointerEnter={() => setHovered(true)}
      onPointerLeave={() => setHovered(false)}
      onFocusCapture={() => setFocused(true)}
      onBlurCapture={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setFocused(false)
      }}
    >
      {visible.map((entry) => (
        <ToastCard key={entry.id} entry={entry} paused={paused} />
      ))}
    </div>
  )
}

function ToastCard({ entry, paused }: { entry: ToastEntry; paused: boolean }): React.JSX.Element {
  const { id, kind, title, body, actions, duration } = entry

  // Leave animation: a dismiss request plays the exit, then removes from the store.
  const [leaving, setLeaving] = useState(false)
  const leaveRef = useRef(false)
  const beginLeave = useCallback(() => {
    if (leaveRef.current) return
    leaveRef.current = true
    setLeaving(true)
    window.setTimeout(() => dismissToast(id), EXIT_MS)
  }, [id])

  // Countdown timer + draining tick bar, driven by the shared rAF scheduler. The pause
  // flag is mirrored into a ref so the subscription reads it without re-subscribing.
  const [filled, setFilled] = useState(TIMEOUT_TICKS)
  const remainingRef = useRef(duration ?? 0)
  const pausedRef = useRef(paused)
  useEffect(() => {
    pausedRef.current = paused
  }, [paused])
  useEffect(() => {
    if (duration == null) return // sticky (errors) — no timer, no bar
    remainingRef.current = duration
    setFilled(TIMEOUT_TICKS)
    const unsub = frames.subscribe((_now, dt) => {
      if (pausedRef.current || leaveRef.current) return
      remainingRef.current = Math.max(0, remainingRef.current - dt * 1000)
      const f = filledTicks(remainingRef.current, duration, TIMEOUT_TICKS)
      setFilled((prev) => (prev === f ? prev : f))
      if (remainingRef.current <= 0) {
        unsub()
        beginLeave()
      }
    })
    return () => unsub()
  }, [duration, beginLeave])

  const runAction = (onAction: (() => void) | undefined, keepOpen: boolean | undefined): void => {
    onAction?.()
    if (!keepOpen) beginLeave()
  }

  return (
    <div
      className={`ap-toast ap-toast--${kind}${leaving ? ' is-leaving' : ''}`}
      role={kind === 'error' ? 'alert' : 'status'}
      aria-live={kind === 'error' ? 'assertive' : 'polite'}
    >
      <span className="ap-toast-glyph" aria-hidden="true">
        <KindGlyph kind={kind} />
      </span>
      <div className="ap-toast-content">
        <div className="ap-toast-title">{title}</div>
        {body != null ? <div className="ap-toast-body">{body}</div> : null}
        {actions && actions.length > 0 ? (
          <div className="ap-toast-actions">
            {actions.slice(0, 2).map((a, i) => (
              <Button key={i} variant="ghost" size="s" onClick={() => runAction(a.onAction, a.keepOpen)}>
                {a.label}
              </Button>
            ))}
          </div>
        ) : null}
      </div>
      <IconButton
        className="ap-toast-close"
        label="Dismiss"
        icon={<X size={14} aria-hidden={true} />}
        variant="ghost"
        size="xs"
        onClick={beginLeave}
      />
      {duration != null ? (
        <div className="ap-toast-timeout" aria-hidden="true">
          {Array.from({ length: TIMEOUT_TICKS }, (_, i) => (
            <span key={i} className={`ap-tick${i < filled ? ' is-filled' : ''}`} />
          ))}
        </div>
      ) : null}
    </div>
  )
}
