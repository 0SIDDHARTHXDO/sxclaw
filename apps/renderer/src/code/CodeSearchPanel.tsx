/**
 * CodeSearchPanel — project-wide text search (FR-CODE-023…027).
 *
 * Results are grouped by file with line:column positions; clicking a hit
 * opens the file in the editor. The counters (files searched, duration,
 * truncated flag) are always rendered so the user knows what was covered.
 */

import { LoaderCircle, Search, X } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import type { CodeFsSearchInput, CodeSearchData } from '@openassist/shared-contracts'
import type { en } from '../locales/en'
import { ErrorAnatomy } from '../errors/ErrorAnatomy'
import { buildErrorChrome } from '../errors/errorStrings'
import { opError, type OpError } from '../errors/opError'
import { codeSearchErrorToSx, type CodeSearchOp } from './codeErrorModel'
import { useCodeStore } from './code-store'
import { flattenSearchRows, SEARCH_ROW_HEIGHT, visibleSearchRows } from './searchModel'

type LocalizedText = Record<keyof typeof en, string>

export function CodeSearchPanel({ text }: { text: LocalizedText }): React.JSX.Element {
  const openFile = useCodeStore((state) => state.openFile)
  const [query, setQuery] = useState('')
  const [matchCase, setMatchCase] = useState(false)
  const [showIgnored, setShowIgnored] = useState(false)
  const [running, setRunning] = useState(false)
  const [error, setError] = useState<OpError<CodeSearchOp> | null>(null)
  const runToken = useRef(0)
  const inFlight = useRef(false)
  const cancel = (): void => {
    runToken.current++
    if (!inFlight.current) return
    inFlight.current = false
    void window.desktopApi.codefs.cancelPanelSearch().catch(() => undefined)
  }
  const errorChrome = useMemo(() => buildErrorChrome(text), [text])
  const errorRecord = useMemo(
    () => (error === null ? null : codeSearchErrorToSx(error, text)),
    [error, text]
  )

  const runSearch = async (input: CodeFsSearchInput): Promise<void> => {
    const token = runToken.current + 1
    runToken.current = token
    setRunning(true)
    setError(null)
    inFlight.current = true
    const result = await window.desktopApi.codefs.searchText({ ...input, panel: true }).catch(() => ({
      ok: false as const, error: { code: 'E-CODE-SEARCH', message: 'Search failed. Check your query and try again.' }
    }))
    if (runToken.current !== token) return // a newer search superseded this one
    inFlight.current = false
    setRunning(false)
    if (result.ok) {
      setSearchData(result.data)
    } else {
      setError(opError('search', result.error))
    }
  }

  const [searchData, setSearchData] = useState<CodeSearchData | null>(null)
  const [virtualScrollTop, setVirtualScrollTop] = useState(0)

  // Debounced auto-run: 300ms after the query stops changing.
  useEffect(() => {
    runToken.current++
    setRunning(false)
    setSearchData(null)
    setVirtualScrollTop(0)
    if (query.trim().length === 0) {
      setSearchData(null)
      setError(null)
      return
    }
    const scheduled = runToken.current
    const timer = window.setTimeout(() => {
      if (runToken.current !== scheduled) return
      void runSearch({ query, matchCase, showIgnored, maxResults: 50_000 })
    }, 300)
    return () => {
      window.clearTimeout(timer)
      cancel()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query, matchCase, showIgnored])

  const rows = useMemo(() => flattenSearchRows(searchData?.hits ?? []), [searchData?.hits])
  const visible = visibleSearchRows(rows.length, virtualScrollTop)

  return (
    <div className="code-search-panel">
      <div className="code-sidebar-header">
        <span className="code-sidebar-title">{text.codeSearch}</span>
      </div>
      <div className="code-search-controls">
        <div className="code-search-input-wrap">
          <Search size={13} className="code-search-input-icon" />
          <input
            className="code-search-input"
            value={query}
            placeholder={text.codeSearchPlaceholder}
            aria-label={text.codeSearchPlaceholder}
            autoFocus
            spellCheck={false}
            onChange={(event) => setQuery(event.target.value)}
            onKeyDown={(event) => {
              // §43 Search: Esc clears a non-empty query; a second Esc on an
              // already-empty field blurs, returning keyboard focus to the
              // results/editor. Scoped to this input (not a global keydown) so
              // the shell's other Esc bindings — stop-a-run, close-panel — stand.
              if (event.key === 'Enter' && !running && query.trim() && !searchData) {
                void runSearch({ query, matchCase, showIgnored, maxResults: 50_000 })
                return
              }
              if (event.key !== 'Escape') return
              if (query.length > 0) setQuery('')
              else event.currentTarget.blur()
            }}
          />
          {query.length > 0 && (
            <button className="code-search-clear" onClick={() => setQuery('')} aria-label={text.codeClear}>
              <X size={12} />
            </button>
          )}
        </div>
        <div className="code-search-toggles">
          <button className="code-mini-toggle" data-on={matchCase} aria-pressed={matchCase} onClick={() => setMatchCase((current) => !current)}>
            Aa
          </button>
          <button
            className="code-mini-toggle"
            data-on={showIgnored}
            aria-pressed={showIgnored}
            onClick={() => setShowIgnored((current) => !current)}
            title={showIgnored ? text.codeHideIgnored : text.codeShowIgnored}
          >
            {text.codeIgnoredShort}
          </button>
        </div>
      </div>
      <div className="code-search-results">
        {running && (
          <div className="code-search-status" role="status">
            <LoaderCircle size={13} className="spin" /> {text.codeSearching}
            <button className="code-secondary-button" onClick={() => { cancel(); setRunning(false) }}>{text.stop}</button>
          </div>
        )}
        {errorRecord !== null && (
          <ErrorAnatomy
            key={`${errorRecord.what}\u0000${errorRecord.why}`}
            className="code-tree-error"
            error={errorRecord}
            chrome={errorChrome}
          />
        )}
        {!running && searchData !== null && (
          <>
            <p className="code-search-status" role="status">
              {text.codeSearchSummary
                .replace('{hits}', String(searchData.hits.length))
                .replace('{files}', String(searchData.searchedFiles))
                .replace('{ms}', String(searchData.durationMs))}
              <br/>{text.codeSearchScope}
              {searchData.truncated ? ` · ${text.codeSearchTruncated}` : ''}
            </p>
            {searchData.hits.length === 0 && <p className="code-search-empty">{text.codeNoResults}</p>}
            {rows.length > 0 && (
              <div
                className="code-search-virtual-viewport"
                role="list"
                aria-label={text.codeSearch}
                onScroll={(event) => setVirtualScrollTop(event.currentTarget.scrollTop)}
              >
                <div className="code-search-virtual-canvas" style={{ height: rows.length * SEARCH_ROW_HEIGHT }}>
                  {rows.slice(visible.start, visible.end).map((row, offset) => {
                    const rowIndex = visible.start + offset
                    if (row.kind === 'file') {
                      return <div key={`file:${row.file}`} className="code-search-file code-search-virtual-row" style={{ transform: `translateY(${rowIndex * SEARCH_ROW_HEIGHT}px)` }} title={row.file}>{row.file}</div>
                    }
                    return (
                      <button
                        key={`${row.file}:${row.hit.line}:${row.hit.column}:${row.index}`}
                        className="code-search-hit code-search-virtual-row"
                        style={{ transform: `translateY(${rowIndex * SEARCH_ROW_HEIGHT}px)` }}
                        onClick={() => void openFile(row.hit.file)}
                        title={`${row.file}:${row.hit.line}:${row.hit.column}`}
                      >
                        <span className="code-search-line">{row.hit.line}</span>
                        <span className="code-search-preview">{row.hit.preview}</span>
                      </button>
                    )
                  })}
                </div>
              </div>
            )}
          </>
        )}
        {query.trim().length === 0 && <p className="code-search-empty">{text.codeSearchHint}</p>}
      </div>
    </div>
  )
}
