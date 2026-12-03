/**
 * CodeNotifications — the FR-CODE-073 toast stack.
 *
 * Renders the notification store's small, rate-limited set of toasts. It is a
 * dumb view: every row already exists because a REAL terminal event happened
 * (a finished task, a finished agent turn, a failed model call), and the
 * coalesce counter/TTL were decided by the pure core. This component only
 * localises each descriptor and lets the user dismiss.
 */

import { CheckCircle2, Info, X, XCircle } from 'lucide-react'
import type { en } from '../locales/en'
import type { CodeNotification } from './code-notifications'
import { useNotificationStore } from './notification-store'

type LocalizedText = Record<keyof typeof en, string>

const TONE_ICON = { success: CheckCircle2, error: XCircle, info: Info } as const

function notificationTitle(n: CodeNotification, text: LocalizedText): string {
  switch (n.data.kind) {
    case 'task':
      return n.data.state === 'passed' ? text.codeNotifTaskPassed
        : n.data.state === 'failed' ? text.codeNotifTaskFailed
        : text.codeNotifTaskStopped
    case 'agent':
      return n.data.outcome === 'completed' ? text.codeNotifAgentCompleted
        : n.data.outcome === 'failed' ? text.codeNotifAgentFailed
        : text.codeNotifAgentStopped
    case 'model-unreachable':
      return text.codeNotifModelUnreachable
    case 'external-change':
      return text.codeNotifExternalChange
  }
}

function formatDuration(ms: number): string {
  return ms < 1_000 ? `${ms}ms` : `${(ms / 1_000).toFixed(1)}s`
}

function notificationBody(n: CodeNotification): string {
  switch (n.data.kind) {
    case 'task': {
      const parts = [n.data.label]
      if (n.data.state === 'failed' && n.data.exitCode !== null) parts.push(`exit ${n.data.exitCode}`)
      else if (n.data.durationMs !== null) parts.push(formatDuration(n.data.durationMs))
      return parts.join(' · ')
    }
    case 'agent':
      return n.data.detail
    case 'model-unreachable':
      return n.data.detail
    case 'external-change':
      // The changed directory ('' = workspace root shows no body); the path is
      // data, not localised. Title conveys the meaning on its own.
      return n.data.dir
  }
}

export function CodeNotifications({ text }: { text: LocalizedText }): React.JSX.Element | null {
  const notifications = useNotificationStore((state) => state.notifications)
  const dismiss = useNotificationStore((state) => state.dismiss)
  const clear = useNotificationStore((state) => state.clear)

  if (notifications.length === 0) return null

  return (
    <div className="code-notifications" role="region" aria-label={text.codeNotifications}>
      {notifications.length > 1 && (
        <button className="code-notif-clear" onClick={clear}>{text.codeNotifClear}</button>
      )}
      {notifications.map((n) => {
        const Icon = TONE_ICON[n.tone]
        const body = notificationBody(n)
        return (
          <div
            key={n.id}
            className="code-notif"
            data-tone={n.tone}
            role={n.tone === 'error' ? 'alert' : 'status'}
          >
            <Icon size={15} className="code-notif-icon" aria-hidden="true" />
            <div className="code-notif-main">
              <span className="code-notif-title">
                {notificationTitle(n, text)}
                {n.coalescedCount > 0 && <span className="code-notif-count">×{n.coalescedCount + 1}</span>}
              </span>
              {body.length > 0 && <span className="code-notif-body">{body}</span>}
            </div>
            <button className="code-notif-dismiss" onClick={() => dismiss(n.id)} aria-label={text.codeDismiss}>
              <X size={13} />
            </button>
          </div>
        )
      })}
    </div>
  )
}
