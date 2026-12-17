import { useEffect, useMemo, useRef, useState, type RefObject } from 'react'
import type { editor } from 'monaco-editor'
import type { IdeLocation } from '@openassist/shared-contracts'
import { ChevronLeft, ChevronRight, GitMerge, GitFork, X } from 'lucide-react'
import type { en } from '../locales/en'
import { useCodeStore } from './code-store'
import './phase-one.css'

type Direction = 'incomingCalls' | 'outgoingCalls'
type Props = {
  editor: editor.IStandaloneCodeEditor
  sessions: RefObject<Map<string, string>>
  path: string
  text: Record<keyof typeof en, string>
}
type Query = { direction: Direction; word: string; locations?: IdeLocation[]; error?: string }
const limit = 40

export function CallHierarchy({ editor, sessions, path, text }: Props) {
  const [query, setQuery] = useState<Query | null>(null)
  const [filter, setFilter] = useState('')
  const [page, setPage] = useState(0)
  const cancel = useRef<(() => void) | null>(null)
  const close = () => {
    cancel.current?.()
    setQuery(null)
    editor.focus()
  }

  useEffect(() => {
    const inspect = async (direction: Direction) => {
      cancel.current?.()
      const model = editor.getModel()
      const position = editor.getPosition()
      if (!model || !position) return
      const version = model.getVersionId()
      const word = model.getWordAtPosition(position)?.word ?? ''
      setFilter('')
      setPage(0)
      const sessionId = sessions.current.get(path)
      if (!sessionId) {
        setQuery({ direction, word, error: text.codeCallsServer })
        return
      }
      const requestId = crypto.randomUUID()
      let active = true
      cancel.current = () => {
        active = false
        cancel.current = null
        void window.desktopApi.ide.cancelQuery({ sessionId, requestId }).catch(() => undefined)
      }
      setQuery({ direction, word })
      try {
        const result = await window.desktopApi.ide.definition({
          sessionId,
          requestId,
          navigation: direction,
          line: position.lineNumber - 1,
          character: position.column - 1
        })
        if (!active) return
        if (
          editor.getModel() !== model ||
          model.isDisposed() ||
          model.getVersionId() !== version ||
          sessions.current.get(path) !== sessionId
        ) {
          setQuery(null)
          return
        }
        if (!result.ok) {
          setQuery({ direction, word, error: result.error.message })
          return
        }
        const locations = result.data.locations.filter((loc) => loc.file !== null)
        setQuery({ direction, word, locations })
      } catch {
        if (active) setQuery({ direction, word, error: text.codeCallsServer })
      } finally {
        if (active) cancel.current = null
      }
    }
    const actions = (['incomingCalls', 'outgoingCalls'] as const).map((direction, index) =>
      editor.addAction({
        id: 'sxclaw.' + direction,
        label: index === 0 ? text.codeCallers : text.codeCallees,
        contextMenuGroupId: 'navigation',
        contextMenuOrder: 10 + index,
        run: () => inspect(direction)
      })
    )
    const change = editor.onDidChangeModelContent(() => {
      cancel.current?.()
      setQuery(null)
    })
    return () => {
      cancel.current?.()
      change.dispose()
      actions.forEach((a) => a.dispose())
    }
  }, [editor, sessions, path, text.codeCallers, text.codeCallees, text.codeCallsServer])

  const results = useMemo(() => {
    const q = filter.trim().toLowerCase()
    return (query?.locations ?? []).filter(
      (loc) => !q || [loc.symbol, loc.file].some((s) => s?.toLowerCase().includes(q))
    )
  }, [filter, query])
  if (!query) return null
  const incoming = query.direction === 'incomingCalls'
  const Icon = incoming ? GitMerge : GitFork
  const heading = incoming ? text.codeCallers : text.codeCallees
  return (
    <section
      className="code-calls"
      aria-label={heading}
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          e.stopPropagation()
          close()
        }
      }}
    >
      <header>
        <Icon size={15} />
        <strong>{heading}</strong>
        <code>{query.word}</code>
        <span role="status">{query.locations ? results.length : ''}</span>
        {query.locations && query.locations.length > 5 && (
          <input
            type="search"
            value={filter}
            onChange={(e) => {
              setFilter(e.target.value)
              setPage(0)
            }}
            placeholder={text.codeCallsFilter}
            aria-label={text.codeCallsFilter}
          />
        )}
        {results.length > limit && (
          <>
            <button
              className="code-icon-button"
              disabled={!page}
              onClick={() => setPage(page - 1)}
              aria-label={text.codeRenamePrevFiles}
            >
              <ChevronLeft size={14} />
            </button>
            <span>
              {page + 1}/{Math.ceil(results.length / limit)}
            </span>
            <button
              className="code-icon-button"
              disabled={(page + 1) * limit >= results.length}
              onClick={() => setPage(page + 1)}
              aria-label={text.codeRenameNextFiles}
            >
              <ChevronRight size={14} />
            </button>
          </>
        )}
        <button className="code-icon-button" onClick={close} aria-label={text.codeExtensionsDismiss}>
          <X size={15} />
        </button>
      </header>
      {results.length === 0 && (
        <p role="status">
          {query.error ?? (query.locations ? (filter ? text.codeSearchEmpty : text.codeCallsEmpty) : text.codeLoading)}
        </p>
      )}
      <div className="code-call-list" key={page + filter}>
        {results.slice(page * limit, page * limit + limit).map((loc) => (
          <button
            key={loc.uri + '#' + loc.line + ',' + loc.character}
            onClick={() => {
              close()
              void useCodeStore.getState().requestReveal(loc.file!, loc.line + 1, loc.character + 1)
            }}
          >
            <strong>{loc.symbol}</strong>
            <span>
              {loc.file}:{loc.line + 1}
            </span>
          </button>
        ))}
      </div>
    </section>
  )
}
