// Notification Center (PRD §13.22). The Spine bell's popover: a self-contained trigger
// (IconButton with a level-1 ambient unread badge, §14.5) that opens a 400 px popover
// (≤560 px tall, surface.elevated, radius.l, shadow.e3, z-popover) over the list the store
// holds. The header carries "Mark all read" and a settings button; items group into Today /
// Earlier (groupByDay), each a 60 px row with a 6 px volt unread dot, a 16 px kind glyph,
// title + detail, a mono.xs relative stamp, an approval Review button, and a hover dismiss
// button; empty reads "You're all caught up." Ctrl+Shift+N opens it via openSignal. Popover
// interaction mirrors ModelSelector (pointerdown-outside + Escape close, focus management).
// Controlled + additive — NOT mounted into App.tsx. Verified by tsc + build.
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import {
  type LucideIcon,
  ArrowUpCircle, Bell, CheckCircle2, Info, Settings, ShieldQuestion, Workflow, X, XCircle,
} from 'lucide-react'
import './notifications.css'
import { IconButton } from '../primitives/IconButton'
import {
  groupByDay, relativeTime, unreadCount,
  type NotificationItem, type NotificationKind,
} from './notificationModel'

export interface NotificationCenterProps {
  notifications: readonly NotificationItem[]
  /** Epoch ms — drives Today/Earlier grouping and the relative stamps (§13.22). */
  now: number
  onOpenTarget: (item: NotificationItem) => void
  onDismiss: (id: string) => void
  onMarkAllRead: () => void
  /** Approval items carry a Review button (§13.22); falls back to onOpenTarget. */
  onReview?: (item: NotificationItem) => void
  onOpenSettings?: () => void
  /** Bumping this counter opens the popover (§13.22 Ctrl+Shift+N); 0 leaves it closed. */
  openSignal?: number
  className?: string
}

const KIND_ICON: Record<NotificationKind, LucideIcon> = {
  approval: ShieldQuestion,
  completed: CheckCircle2,
  failed: XCircle,
  automation: Workflow,
  update: ArrowUpCircle,
  system: Info,
}

const KIND_LABEL: Record<NotificationKind, string> = {
  approval: 'Approval',
  completed: 'Completed',
  failed: 'Failed',
  automation: 'Automation',
  update: 'Update',
  system: 'System',
}
export function NotificationCenter(props: NotificationCenterProps): React.JSX.Element {
  const {
    notifications, now, onOpenTarget, onDismiss, onMarkAllRead,
    onReview, onOpenSettings, openSignal = 0, className,
  } = props
  const [open, setOpen] = useState(false)
  const rootRef = useRef<HTMLDivElement>(null)
  const popoverRef = useRef<HTMLDivElement>(null)

  const close = (refocus: boolean): void => {
    setOpen(false)
    if (refocus) rootRef.current?.querySelector<HTMLButtonElement>('.ap-notif-trigger')?.focus()
  }

  // Focus the dialog on open so Escape/arrows land inside it.
  useLayoutEffect(() => { if (open) popoverRef.current?.focus() }, [open])
  // Ctrl+Shift+N (§13.22) opens the popover from the Spine via a counter.
  useEffect(() => { if (openSignal > 0) setOpen(true) }, [openSignal])
  useEffect(() => {
    if (!open) return
    const onDoc = (e: PointerEvent): void => {
      if (!rootRef.current?.contains(e.target as Node)) setOpen(false)
    }
    document.addEventListener('pointerdown', onDoc)
    return () => document.removeEventListener('pointerdown', onDoc)
  }, [open])

  const groups = groupByDay(notifications, now)
  const unread = unreadCount(notifications)
  const renderItem = (item: NotificationItem): React.JSX.Element => {
    const Glyph = KIND_ICON[item.kind]
    return (
      <div
        className={`ap-notif-item${item.read ? '' : ' is-unread'}`}
        key={item.id}
        role="button"
        tabIndex={0}
        aria-label={`${KIND_LABEL[item.kind]}: ${item.title}`}
        onClick={() => onOpenTarget(item)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onOpenTarget(item) }
        }}
      >
        <span className="ap-notif-dot" aria-hidden="true" />
        <Glyph
          size={16}
          strokeWidth={2}
          absoluteStrokeWidth
          aria-hidden="true"
          className={`ap-notif-glyph ap-notif-glyph--${item.kind}`}
        />
        <span className="ap-notif-text">
          <span className="ap-notif-title">{item.title}</span>
          {item.detail != null ? <span className="ap-notif-detail">{item.detail}</span> : null}
        </span>
        <span className="ap-notif-meta">
          <time className="ap-notif-time">{relativeTime(item.time, now)}</time>
          {item.needsReview === true ? (
            <button
              type="button"
              className="ap-notif-review"
              onClick={(e) => { e.stopPropagation(); (onReview ?? onOpenTarget)(item) }}
            >
              Review
            </button>
          ) : null}
        </span>
        <IconButton
          label="Dismiss"
          icon={<X size={14} strokeWidth={2} absoluteStrokeWidth aria-hidden="true" />}
          variant="ghost"
          size="s"
          className="ap-notif-dismiss"
          onClick={(e) => { e.stopPropagation(); onDismiss(item.id) }}
        />
      </div>
    )
  }
  const hasItems = notifications.length > 0
  return (
    <div ref={rootRef} className={`ap-notif${className ? ` ${className}` : ''}`}>
      <IconButton
        label="Notifications"
        icon={<Bell size={16} strokeWidth={2} absoluteStrokeWidth aria-hidden="true" />}
        variant="ghost"
        size="m"
        className="ap-notif-trigger"
        aria-haspopup="dialog"
        aria-expanded={open}
        {...(unread > 0 ? { badge: unread } : {})}
        onClick={() => setOpen((o) => !o)}
      />
      {open ? (
        <div
          ref={popoverRef}
          role="dialog"
          aria-label="Notifications"
          tabIndex={-1}
          className="ap-notif-popover"
          onKeyDown={(e) => { if (e.key === 'Escape') { e.preventDefault(); close(true) } }}
        >
          <header className="ap-notif-header">
            <h2 className="ap-notif-heading">Notifications</h2>
            <div className="ap-notif-header-actions">
              <button
                type="button"
                className="ap-notif-markall"
                disabled={unread === 0}
                onClick={onMarkAllRead}
              >
                Mark all read
              </button>
              {onOpenSettings != null ? (
                <IconButton
                  label="Notification settings"
                  icon={<Settings size={16} strokeWidth={2} absoluteStrokeWidth aria-hidden="true" />}
                  variant="ghost"
                  size="s"
                  onClick={onOpenSettings}
                />
              ) : null}
            </div>
          </header>
          {hasItems ? (
            <div className="ap-notif-list">
              {groups.today.length > 0 ? (
                <section className="ap-notif-group" aria-label="Today">
                  <h3 className="ap-notif-group-title">Today</h3>
                  {groups.today.map(renderItem)}
                </section>
              ) : null}
              {groups.earlier.length > 0 ? (
                <section className="ap-notif-group" aria-label="Earlier">
                  <h3 className="ap-notif-group-title">Earlier</h3>
                  {groups.earlier.map(renderItem)}
                </section>
              ) : null}
            </div>
          ) : (
            <p className="ap-notif-empty">You&rsquo;re all caught up.</p>
          )}
        </div>
      ) : null}
    </div>
  )
}
