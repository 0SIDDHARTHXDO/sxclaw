/**
 * ToolchainBanner — the honest "something is installing" line.
 *
 * A new project can need a compiler, a runtime or a whole SDK, and SXCLAW starts
 * that install automatically. Without a surface the user never learns it is
 * happening: the Languages panel only polls while it is open, and the CODE
 * section has no Settings panel at all. This banner is mounted once in the shell
 * and listens to the main process's real toolchain events, so:
 *
 *  - while an install runs it names the tool and says it can take a few minutes;
 *  - it never shows a percentage (the installer reports phases, not progress);
 *  - when the tool answers its version probe it says so, and when it fails it
 *    says where the installer's own output lives;
 *  - "View" opens the real Languages surface for the section the user is in —
 *    the CODE sidebar panel in the editor, Settings › Environment elsewhere.
 *
 * Nothing is invented here: every row comes from `onLanguageEvent`, which the
 * main process emits only from a real child-process state change.
 */

import type { LanguageId, LanguageToolchain } from '@openassist/shared-contracts'
import { Check, Download, Loader2, X } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import type { en } from '../locales/en'
import { fill } from '../fill-template'
import { useEnvironmentStore } from '../environment/environmentStore'
import { useShellStore } from '../store'
import { useCodeStore } from '../code/code-store'
import { useToasts } from './toast-store'

type LocalizedText = Record<keyof typeof en, string>

type RowState = Record<string, LanguageToolchain>

/** How long a finished/failed notice stays up before the banner hides itself. */
const NOTICE_MS = 8_000

export function ToolchainBanner({ text }: { text: LocalizedText }): React.JSX.Element | null {
  const [rows, setRows] = useState<RowState>({})
  /** ids we have seen in `installing`, so we can report their real end state. */
  const seen = useRef<Set<LanguageId>>(new Set())
  const [notice, setNotice] = useState<{ tone: 'ok' | 'error'; message: string; id: LanguageId } | null>(null)
  const noticeTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const pushToast = useToasts((state) => state.push)

  const showNotice = (tone: 'ok' | 'error', message: string, id: LanguageId): void => {
    setNotice({ tone, message, id })
    if (noticeTimer.current !== null) clearTimeout(noticeTimer.current)
    noticeTimer.current = setTimeout(() => setNotice(null), NOTICE_MS)
    // The shell toaster is not mounted inside CODE, where the banner itself is the
    // visible surface; pushing anyway would queue a toast that never paints.
    // Read the live section (this closure is bound once, on mount).
    if (useShellStore.getState().primarySection !== 'code') {
      pushToast({ message, tone: tone === 'error' ? 'danger' : 'default', dedupeKey: `toolchain-${id}` })
    }
  }

  useEffect(() => {
    const off = window.desktopApi.env.onLanguageEvent((event) => {
      setRows((current) => {
        const next: RowState = { ...current }
        for (const language of event.languages) next[language.id] = language
        for (const language of event.languages) {
          if (language.state === 'installing') {
            seen.current.add(language.id)
            continue
          }
          // A row we watched installing has now reached a real end state.
          if (!seen.current.has(language.id)) continue
          seen.current.delete(language.id)
          if (language.state === 'ready') {
            showNotice('ok', fill(text.toolchainBannerDone, { name: language.label }), language.id)
          } else if (language.state === 'failed') {
            showNotice('error', fill(text.toolchainBannerFailed, { name: language.label }), language.id)
          }
        }
        return next
      })
    })
    return () => {
      off()
      if (noticeTimer.current !== null) clearTimeout(noticeTimer.current)
    }
    // Subscribed once: re-subscribing per render would drop events between the
    // unsubscribe and the next subscribe, and the localized strings only change
    // with the language.
  }, [])

  const openLanguages = (): void => {
    if (useShellStore.getState().primarySection === 'code') {
      useCodeStore.getState().setSidebarTab('languages')
      return
    }
    useEnvironmentStore.getState().openEnvironment()
  }

  const installing = Object.values(rows).filter((language) => language.state === 'installing')
  if (installing.length === 0 && notice === null) return null

  return (
    <div
      className="toolchain-banner"
      role="status"
      aria-live="polite"
      data-tone={notice !== null ? notice.tone : 'busy'}
    >
      {notice !== null ? (
        <>
          <span className="toolchain-banner-icon" aria-hidden="true">
            {notice.tone === 'ok' ? <Check size={13} /> : <Download size={13} />}
          </span>
          <span className="toolchain-banner-text">{notice.message}</span>
          <button type="button" className="toolchain-banner-action" onClick={openLanguages}>
            {text.toolchainBannerView}
          </button>
          <button type="button" className="toolchain-banner-close" aria-label={text.toolchainBannerDismiss} onClick={() => setNotice(null)}>
            <X size={12} aria-hidden="true" />
          </button>
        </>
      ) : (
        <>
          <span className="toolchain-banner-icon" aria-hidden="true"><Loader2 size={13} className="spin" /></span>
          <span className="toolchain-banner-text">
            {installing.length === 1
              ? fill(text.toolchainBannerInstallingOne, { name: installing[0]?.label ?? '' })
              : fill(text.toolchainBannerInstallingMany, { count: String(installing.length) })}
          </span>
          <span className="toolchain-banner-phase">
            {progressLabel(installing[0]?.progress?.phase ?? 'starting', text)}
          </span>
          <button type="button" className="toolchain-banner-action" onClick={openLanguages}>
            {text.toolchainBannerView}
          </button>
        </>
      )}
    </div>
  )
}

function progressLabel(phase: NonNullable<LanguageToolchain['progress']>['phase'], text: LocalizedText): string {
  if (phase === 'downloading') return text.langPhaseDownloading
  if (phase === 'installing') return text.langPhaseInstalling
  if (phase === 'done') return text.langPhaseDone
  if (phase === 'failed') return text.langPhaseFailed
  return text.langPhaseStarting
}
