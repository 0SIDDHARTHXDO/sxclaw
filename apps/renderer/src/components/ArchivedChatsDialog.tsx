import type { HistoryCursor, HistoryPage, Session } from '@openassist/shared-contracts'
import { Archive, RotateCcw, Trash2, X } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { useDialogFocus } from '../useDialogFocus'
import { Button } from '../primitives/Button'
import { TextField } from '../primitives/TextField'
import { HistoryActionDialog } from './history/HistoryActionDialog'
import { WindowedHistoryList } from './history/WindowedHistoryList'
import { historyActionSucceeded, historyAfterMutation, mergeHistoryPage, type HistoryLabels } from './history/history-model'
import './history/history.css'

export interface ArchivedChatsLabels extends HistoryLabels {
  readonly title: string
  readonly empty: string
  readonly restore: string
  readonly restoreLabel: string
  readonly delete: string
  readonly deleteLabel: string
  readonly deleteConfirm: string
  readonly close: string
  readonly untitled: string
}

export interface ArchivedChatsDialogProps {
  readonly open: boolean
  readonly onClose: () => void
  readonly labels: ArchivedChatsLabels
  /** Compatibility only. New callers should pass loadPage. */
  readonly load?: () => Promise<readonly Session[]>
  readonly loadPage?: (input: { cursor?: HistoryCursor | null; query?: string }) => Promise<HistoryPage<Session>>
  readonly onRestore: (sessionId: string) => Promise<boolean>
  readonly onDelete: (sessionId: string) => Promise<boolean>
}
const dateFormat = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' })
const fill = (template: string, title: string): string => template.replace('{title}', title)

export function ArchivedChatsDialog({ open, onClose, labels, load, loadPage, onRestore, onDelete }: ArchivedChatsDialogProps): React.JSX.Element | null {
  const ref = useRef<HTMLDivElement | null>(null)
  const [sessions, setSessions] = useState<readonly Session[]>([])
  const [cursor, setCursor] = useState<HistoryCursor | null>(null)
  const [query, setQuery] = useState('')
  const [loading, setLoading] = useState(false)
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)
  const [confirm, setConfirm] = useState<Session | null>(null)
  const epoch = useRef(0)
  const inFlight = useRef(false)
  useDialogFocus(open && confirm === null, () => { if (!busy) onClose() }, ref)
  useEffect(() => {
    const request = ++epoch.current
    inFlight.current = false
    if (!open) { setSessions([]); setCursor(null); setQuery(''); setConfirm(null); return }
    setSessions([]); setCursor(null); setLoading(true); setFailed(false)
    const pending = loadPage ? loadPage({ query }) : load ? load().then((items) => ({ items, nextCursor: null })) : Promise.reject(new Error('No history loader'))
    void pending.then((page) => {
      if (request !== epoch.current) return
      setSessions(page.items); setCursor(page.nextCursor)
    }).catch(() => { if (request === epoch.current) setFailed(true) })
      .finally(() => { if (request === epoch.current) setLoading(false) })
    return () => { epoch.current++ }
  }, [open, query, load, loadPage])
  if (!open) return null

  const mutate = async (session: Session, action: (id: string) => Promise<boolean>): Promise<boolean> => {
    if (inFlight.current) return false
    inFlight.current = true; setBusy(true); setFailed(false)
    const request = epoch.current
    const succeeded = await historyActionSucceeded(() => action(session.id))
    if (request === epoch.current) {
      setSessions((current) => historyAfterMutation(current, session.id, succeeded))
      setFailed(!succeeded)
    }
    inFlight.current = false; setBusy(false)
    return succeeded
  }
  const more = async (): Promise<void> => {
    if (!loadPage || !cursor || inFlight.current || loading) return
    const request = epoch.current
    inFlight.current = true; setLoading(true); setFailed(false)
    try {
      const page = await loadPage({ cursor, query })
      if (request === epoch.current) { setSessions((current) => mergeHistoryPage(current, page.items)); setCursor(page.nextCursor) }
    } catch { if (request === epoch.current) setFailed(true) }
    finally { if (request === epoch.current) { setLoading(false); inFlight.current = false } }
  }
  return <>
    <div className="command-overlay" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget && !busy) onClose() }}>
      <div ref={ref} className="archived-dialog" role="dialog" aria-modal="true" aria-labelledby="archived-dialog-title" tabIndex={-1}>
        <div className="archived-dialog-header">
          <h2 id="archived-dialog-title"><Archive size={15} aria-hidden /> {labels.title}</h2>
          <button className="shortcut-sheet-close" aria-label={labels.close} disabled={busy} onClick={onClose}><X size={16} aria-hidden /></button>
        </div>
        <div className="archived-dialog-body" aria-busy={loading || busy}>
          {loadPage && <TextField variant="search" label={labels.historySearch} value={query} onChange={setQuery} disabled={busy} />}
          {sessions.length === 0 && !loading && !failed && <p className="archived-empty">{query ? labels.historySearchEmpty : labels.empty}</p>}
          <WindowedHistoryList items={sessions} label={labels.title} renderRow={(session) => {
            const name = session.title || labels.untitled
            return <div className="archived-row">
              <span className="archived-row-title" title={name}>{name}</span>
              <time className="archived-row-date" dateTime={new Date(session.updatedAt).toISOString()}>{dateFormat.format(session.updatedAt)}</time>
              <button className="archived-restore" aria-label={fill(labels.restoreLabel, name)} disabled={busy || loading} onClick={() => { void mutate(session, onRestore) }}>
                <RotateCcw size={13} aria-hidden /> {labels.restore}
              </button>
              <button className="archived-delete" aria-label={fill(labels.deleteLabel, name)} disabled={busy || loading} onClick={() => setConfirm(session)}>
                <Trash2 size={13} aria-hidden /> {labels.delete}
              </button>
            </div>
          }} />
          {loading && <p role="status">{labels.historyLoading}</p>}
          {failed && <p role="alert">{labels.historyActionFailed}</p>}
          {cursor && <Button block loading={loading} disabled={busy} onClick={() => { void more() }}>{labels.historyLoadMore}</Button>}
          <p className="agent-rail-empty">{labels.historyLocalNotice}</p>
        </div>
      </div>
    </div>
    {confirm && <HistoryActionDialog kind="delete" name={confirm.title || labels.untitled} labels={labels}
      onClose={() => setConfirm(null)} onConfirm={() => mutate(confirm, onDelete)} />}
  </>
}
