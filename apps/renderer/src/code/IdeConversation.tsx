import { ArrowDown, Clock3, Paperclip } from 'lucide-react'
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { BrandMark } from '../components/BrandMark'
import { CopyTextButton } from '../components/CopyTextButton'
import { formatLatency } from './usage-meter'

export function elapsedLabel(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000))
  const pad = (value: number) => String(value).padStart(2, '0')
  const hours = Math.floor(total / 3600)
  return (hours ? hours + ':' : '') + pad(Math.floor(total / 60) % 60) + ':' + pad(total % 60)
}

// Use the turn epoch even after the dock is closed or Electron reconnects.
// Only this small component needs to render on every tick.
export function RunClock({ startedAt }: { startedAt: number }) {
  const [now, setNow] = useState(Date.now)
  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 1000)
    return () => window.clearInterval(id)
  }, [])
  const elapsed = Math.max(0, now - startedAt)
  return <time className="ide-run-clock" role="timer" aria-label="Elapsed time" aria-live="off"
    dateTime={'PT' + Math.floor(elapsed / 1000) + 'S'} title="Elapsed time including pauses and approvals">
    <Clock3 size={13} aria-hidden />{elapsedLabel(elapsed)}
  </time>
}

export function MessageHeading({ user, at, duration, copy }: {
  user?: string | undefined
  at?: number | undefined
  duration?: number | undefined
  copy?: string | undefined
}) {
  const date = at == null ? null : new Date(at)
  return <header className="ide-message-heading">
    {user ? <strong>{user}</strong> : <><BrandMark /><strong>SXCLAW</strong></>}
    {date && <time title={date.toLocaleString()}>{date.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })}</time>}
    {duration != null && <span className="ide-message-duration" title="Elapsed time for this reply">
      <Clock3 size={12} aria-hidden />{duration < 60000 ? formatLatency(duration) : elapsedLabel(duration)}
    </span>}
    {copy && <CopyTextButton value={copy} />}
  </header>
}

// Context is stored alongside the prompt. Preserve it verbatim for inspection
// without filling the thread or copying source code with the user's question.
export function PromptMessage({ content, at, user }: { content: string; at: number; user: string }) {
  const marker = content.indexOf('\n\n--- untrusted context data: ')
  const question = marker > 0 ? content.slice(0, marker) : content
  return <>
    <MessageHeading user={user} at={at} copy={question}/>
    <p className="ide-user-text">{question}</p>
    {marker > 0 && <details className="ide-prompt-context">
      <summary><Paperclip size={13} aria-hidden />Attached context</summary>
      <pre>{content.slice(marker + 2)}</pre>
    </details>}
  </>
}

export function useTranscript(session: string | null, running: boolean, visible = true) {
  const ref = useRef<HTMLDivElement>(null)
  const pinned = useRef(true)
  const [away, setAway] = useState(false)
  const latest = useCallback(() => {
    pinned.current = true
    setAway(false)
    const el = ref.current
    if (el) el.scrollTop = el.scrollHeight
  }, [])
  useLayoutEffect(latest, [session, latest, visible])
  useLayoutEffect(() => { if (running) latest() }, [running, latest])
  const onScroll = useCallback(() => {
    const el = ref.current
    if (!el) return
    pinned.current = el.scrollHeight - el.scrollTop - el.clientHeight < 36
    setAway(!pinned.current)
  }, [])
  // Observe transcript and content sizes instead of forcing a layout on
  // every model token. Keep the reader's position when they scroll back.
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    const resize = new ResizeObserver(() => {
      if (pinned.current) el.scrollTop = el.scrollHeight
      else if (el.scrollHeight <= el.clientHeight) latest()
    })
    resize.observe(el)
    if (el.firstElementChild) resize.observe(el.firstElementChild)
    return () => resize.disconnect()
  }, [latest, session, visible])
  const prepend = async (load: () => Promise<void>) => {
    const el = ref.current
    if (!el) return
    const distance = el.scrollHeight - el.scrollTop
    pinned.current = false
    await load()
    requestAnimationFrame(() => {
      if (el === ref.current && !pinned.current) {
        el.scrollTop = el.scrollHeight - distance
        onScroll()
      }
    })
  }
  const jump = away && <button type="button" className="ide-jump" onClick={latest}
    aria-label="Jump to latest message" title="Jump to latest message"><ArrowDown size={15} /> Latest</button>
  return { ref, onScroll, jump, prepend }
}
