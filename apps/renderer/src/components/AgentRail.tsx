import { Archive, MessageSquareText, MoreHorizontal, Pencil, Plus, Search, Trash2 } from 'lucide-react'
import { useId, useRef, useState } from 'react'
import { useCommandMenu } from './command-menu-store'
import type { ChatController } from '../useChat'
import { Menu } from '../primitives/Menu'
import { TextField } from '../primitives/TextField'
import { Button } from '../primitives/Button'
import { WindowedHistoryList } from './history/WindowedHistoryList'
import { HistoryActionDialog } from './history/HistoryActionDialog'
import { historyActionSucceeded, type HistoryLabels } from './history/history-model'
import './history/history.css'

export interface AgentRailLabels extends HistoryLabels {
  readonly newChat: string
  readonly commandEntryLabel: string
  readonly commandShortLabel: string
  readonly agentRailRecent: string
  readonly agentRailEmpty: string
  readonly navigatorLabel: string
}

export interface AgentRailProps {
  readonly text: AgentRailLabels
  readonly chat: ChatController
  readonly onRename?: (id: string, title: string) => Promise<boolean>
  readonly onArchive?: (id: string) => Promise<boolean>
  readonly onDelete?: (id: string) => Promise<boolean>
  readonly onLoadMore?: () => Promise<void>
  readonly hasMore?: boolean
  readonly isLoading?: boolean
  readonly searchQuery?: string
  readonly onSearchChange?: (query: string) => void
}

export function AgentRail({ text, chat, onRename, onArchive, onDelete, onLoadMore, hasMore = false, isLoading = false, searchQuery = '', onSearchChange }: AgentRailProps): React.JSX.Element {
  const openCommandMenu = useCommandMenu((state) => state.openMenu)
  const base = useId()
  const [menu, setMenu] = useState<{ id: string; name: string; anchor: DOMRect; trigger: HTMLButtonElement } | null>(null)
  const [dialog, setDialog] = useState<{ id: string; name: string; kind: 'rename' | 'delete' } | null>(null)
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)
  const inFlight = useRef(false)
  const closeMenu = (): void => { menu?.trigger.focus(); setMenu(null) }
  const archive = async (id: string): Promise<void> => {
    if (!onArchive || inFlight.current) return
    inFlight.current = true; setBusy(true); setFailed(false)
    const succeeded = await historyActionSucceeded(() => onArchive(id))
    inFlight.current = false; setBusy(false); setFailed(!succeeded)
  }
  const loadMore = async (): Promise<void> => {
    if (!onLoadMore || inFlight.current || isLoading) return
    inFlight.current = true; setBusy(true); setFailed(false)
    try { await onLoadMore() } catch { setFailed(true) }
    finally { inFlight.current = false; setBusy(false) }
  }
  return (
    <aside className="agent-rail" aria-label={text.navigatorLabel} tabIndex={-1}>
      <div className="agent-rail-actions">
        <button className="agent-rail-new" aria-keyshortcuts="Control+N" onClick={() => { window.dispatchEvent(new Event('openassist:new-chat')) }}>
          <Plus size={15} aria-hidden /><span>{text.newChat}</span>
        </button>
        <button className="agent-rail-command" aria-label={text.commandEntryLabel} title={text.commandEntryLabel} aria-keyshortcuts="Control+K" onClick={() => openCommandMenu()}>
          <Search size={14} aria-hidden /><span>{text.commandShortLabel}</span><kbd>Ctrl+K</kbd>
        </button>
        {onSearchChange && <TextField label={text.historySearch} variant="search" value={searchQuery} onChange={onSearchChange} />}
      </div>
      <div className="agent-rail-section history-section" aria-busy={isLoading || busy}>
        <div className="agent-rail-label">{text.agentRailRecent}</div>
        {chat.sessions.length === 0 && !isLoading ? <p className="agent-rail-empty">{searchQuery ? text.historySearchEmpty : text.agentRailEmpty}</p> : (
          <WindowedHistoryList items={chat.sessions} activeId={chat.activeSessionId} label={text.agentRailRecent} renderRow={(session) => {
            const name = session.title || text.newChat
            return <>
              <button className="agent-rail-item" aria-current={session.id === chat.activeSessionId ? 'true' : undefined}
                title={name} onClick={() => { void chat.selectSession(session.id) }}>
                <MessageSquareText size={13} className="agent-rail-item-icon" aria-hidden /><span className="agent-rail-item-title">{name}</span>
              </button>
              {(onRename || onArchive || onDelete) && <button id={`${base}-${session.id}`} className="history-row-actions"
                aria-label={`${text.historyActions}: ${name}`} aria-haspopup="menu" aria-expanded={menu?.id === session.id}
                disabled={busy} onClick={(event) => { setMenu({ id: session.id, name, anchor: event.currentTarget.getBoundingClientRect(), trigger: event.currentTarget }) }}>
                <MoreHorizontal size={15} aria-hidden />
              </button>}
            </>
          }} />
        )}
        {isLoading && <p role="status" className="agent-rail-empty">{text.historyLoading}</p>}
        {failed && <p role="alert" className="agent-rail-empty">{text.historyActionFailed}</p>}
        {hasMore && onLoadMore && <Button block loading={isLoading || busy} onClick={() => { void loadMore() }}>{text.historyLoadMore}</Button>}
      </div>
      <p className="agent-rail-empty history-local-notice">{text.historyLocalNotice}</p>
      {menu && <Menu open anchorRect={menu.anchor} labelledBy={`${base}-${menu.id}`} onClose={closeMenu} items={[
        ...(onRename ? [{ id: 'rename', label: text.historyRename, icon: <Pencil size={14} />, onSelect: () => setDialog({ id: menu.id, name: menu.name, kind: 'rename' as const }) }] : []),
        ...(onArchive ? [{ id: 'archive', label: text.historyArchive, icon: <Archive size={14} />, onSelect: () => { void archive(menu.id) } }] : []),
        ...(onDelete ? [{ id: 'delete', label: text.historyDelete, destructive: true, icon: <Trash2 size={14} />, onSelect: () => setDialog({ id: menu.id, name: menu.name, kind: 'delete' as const }) }] : [])
      ]} />}
      {dialog && <HistoryActionDialog key={`${dialog.kind}-${dialog.id}`} kind={dialog.kind} name={dialog.name} labels={text}
        onClose={() => setDialog(null)} onConfirm={(title) => dialog.kind === 'rename'
          ? onRename?.(dialog.id, title) ?? Promise.resolve(false)
          : onDelete?.(dialog.id) ?? Promise.resolve(false)} />}
    </aside>
  )
}
