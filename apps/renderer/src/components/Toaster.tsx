/**
 * Toaster — the shell-global tier-1 toast stack (§33 / P10). Bottom-right, at
 * most 3 cards, each auto-dismissing after 5 s (paused while hovered). Mounted
 * OUTSIDE the CODE section only (App.tsx), matching CommandMenu/ShortcutSheet
 * and leaving CODE's own CodeNotifications to own that corner there.
 *
 * The stack is an aria-live polite region so a screen reader announces a toast
 * without stealing focus. Each card is role="status". Enter/exit motion lives
 * in styles.css behind prefers-reduced-motion (P9: "nothing loops … those stop
 * under reduced motion"). Copy is fully localized; the only literal is the
 * {count} template token in the coalesced label (§20 law 9).
 */

import { X } from 'lucide-react'
import type { en } from '../locales/en'
import { useToasts } from './toast-store'

type LocalizedText = Record<keyof typeof en, string>

export function Toaster({ text }: { text: LocalizedText }): React.JSX.Element | null {
  const toasts = useToasts((state) => state.toasts)
  const dismiss = useToasts((state) => state.dismiss)
  const pause = useToasts((state) => state.pause)
  const resume = useToasts((state) => state.resume)

  if (toasts.length === 0) return null

  return (
    <div className="toast-stack" role="region" aria-label={text.toastRegionLabel} aria-live="polite">
      {toasts.map((toast) => {
        // Coalesced toasts (count > 1) read as "N tasks finished"; a lone toast
        // keeps its own message. The single {count} token stays literal.
        const label =
          toast.count > 1 ? text.toastTasksFinished.replace('{count}', String(toast.count)) : toast.message
        return (
          <div
            key={toast.id}
            className="toast"
            data-tone={toast.tone}
            role="status"
            onMouseEnter={() => pause(toast.id)}
            onMouseLeave={() => resume(toast.id)}
          >
            <span className="toast-message">{label}</span>
            {toast.count === 1 && toast.actionLabel !== undefined && toast.onAction !== undefined && (
              <button
                className="toast-action"
                onClick={() => {
                  toast.onAction?.()
                  dismiss(toast.id)
                }}
              >
                {toast.actionLabel}
              </button>
            )}
            <button className="toast-close" aria-label={text.dismiss} onClick={() => dismiss(toast.id)}>
              <X size={14} />
            </button>
          </div>
        )
      })}
    </div>
  )
}
