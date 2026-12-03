import type {
  MemoryDailyNote,
  MemoryFile,
  MemoryFileKind,
  MemorySearchHit,
  MemoryStatus
} from '@openassist/shared-contracts'
import { BrainCircuit, LoaderCircle, Plus, RotateCcw, Save, Search, ShieldCheck, X } from 'lucide-react'
import { useCallback, useEffect, useMemo, useState } from 'react'
import type { en } from '../locales/en'
import { ErrorAnatomy } from '../errors/ErrorAnatomy'
import { buildErrorChrome } from '../errors/errorStrings'
import { opError, type OpError } from '../errors/opError'
import { memoryErrorToSx, type MemoryOp } from './memoryErrorModel'
import { formatDateTime } from './format-datetime'
import { fill } from '../fill-template'
import { MemoryItemsPanel } from './MemoryItemsPanel'

interface MemoryPanelProps {
  text: Record<keyof typeof en, string>
}

export function MemoryPanel({ text }: MemoryPanelProps): React.JSX.Element {
  const [files, setFiles] = useState<readonly MemoryFile[]>([])
  const [activeKind, setActiveKind] = useState<MemoryFileKind>('MEMORY')
  const [draft, setDraft] = useState('')
  const [dirty, setDirty] = useState(false)
  const [status, setStatus] = useState<MemoryStatus | null>(null)
  const [today, setToday] = useState<MemoryDailyNote | null>(null)
  const [noteDraft, setNoteDraft] = useState('')
  const [query, setQuery] = useState('')
  const [hits, setHits] = useState<readonly MemorySearchHit[]>([])
  const [searched, setSearched] = useState(false)
  const [patterns, setPatterns] = useState<readonly string[]>([])
  const [patternDraft, setPatternDraft] = useState('')
  const [error, setError] = useState<OpError<MemoryOp> | null>(null)
  const [loading, setLoading] = useState(true)
  const [pending, setPending] = useState<'save' | 'undo' | 'search' | 'append' | null>(null)

  const activeFile = files.find((file) => file.kind === activeKind)
  const errorChrome = useMemo(() => buildErrorChrome(text), [text])
  const errorRecord = useMemo(
    () => (error === null ? null : memoryErrorToSx(error, text)),
    [error, text]
  )

  const load = useCallback(async (): Promise<void> => {
    const [fileResult, statusResult, dailyResult, redactionResult] = await Promise.all([
      window.desktopApi.memory.list(),
      window.desktopApi.memory.status(),
      window.desktopApi.memory.today(),
      window.desktopApi.memory.getRedactions()
    ])

    if (fileResult.ok) setFiles(fileResult.data)
    else setError(opError('load', fileResult.error))
    if (statusResult.ok) setStatus(statusResult.data)
    else setError(opError('load', statusResult.error))
    if (dailyResult.ok) setToday(dailyResult.data)
    if (redactionResult.ok) setPatterns(redactionResult.data.patterns)
    setLoading(false)
  }, [])

  useEffect(() => {
    void load()
  }, [load])

  useEffect(() => {
    if (dirty) return
    setDraft(files.find((file) => file.kind === activeKind)?.content ?? '')
  }, [activeKind, dirty, files])

  const selectKind = (kind: MemoryFileKind): void => {
    setActiveKind(kind)
    setDirty(false)
    setDraft(files.find((file) => file.kind === kind)?.content ?? '')
  }

  const save = async (): Promise<void> => {
    setPending('save')
    setError(null)
    const result = await window.desktopApi.memory.write({ kind: activeKind, content: draft })
    setPending(null)
    if (!result.ok) {
      setError(opError('save', result.error))
      return
    }
    setDirty(false)
    await load()
  }

  const undo = async (): Promise<void> => {
    setPending('undo')
    setError(null)
    const result = await window.desktopApi.memory.undo({ kind: activeKind })
    setPending(null)
    if (!result.ok) {
      setError(opError('undo', result.error))
      return
    }
    setDirty(false)
    setDraft(result.data.content)
    await load()
  }

  const search = async (): Promise<void> => {
    const trimmed = query.trim()
    if (trimmed.length === 0) {
      setHits([])
      setSearched(false)
      return
    }
    setPending('search')
    const result = await window.desktopApi.memory.search({ query: trimmed })
    setPending(null)
    setSearched(true)
    if (result.ok) setHits(result.data)
    else setError(opError('search', result.error))
  }

  const appendNote = async (): Promise<void> => {
    const trimmed = noteDraft.trim()
    if (trimmed.length === 0) return
    setPending('append')
    const result = await window.desktopApi.memory.appendDaily({ text: trimmed })
    setPending(null)
    if (!result.ok) {
      setError(opError('append', result.error))
      return
    }
    setNoteDraft('')
    setToday(result.data)
  }

  const saveRedactions = async (next: readonly string[]): Promise<void> => {
    const result = await window.desktopApi.memory.setRedactions({ patterns: [...next] })
    if (result.ok) setPatterns(result.data.patterns)
    else setError(opError('redactions', result.error))
  }

  return (
    <>
      <div className="panel-section-title">
        <div>
          <small>{text.memoryEyebrow}</small>
          <h2>{text.memoryTitle}</h2>
        </div>
        <span className="progress-pill">{status?.indexedChunks ?? 0}</span>
      </div>
      <p className="panel-description">{text.memoryIntro}</p>
      <MemoryItemsPanel text={text} />
      {loading && (
        <p className="tutorial-loading" role="status">
          <LoaderCircle size={13} className="spin" /> {text.memoryLoading}
        </p>
      )}

      <section className="status-card">
        <div className="card-heading">
          <span>{text.memoryEmbedder}</span>
          <span className={status?.semanticSearchAvailable === true ? 'privacy-chip' : 'warning-status'}>
            {status?.semanticSearchAvailable === true ? text.memorySemanticOn : text.memorySemanticOff}
          </span>
        </div>
        <div className="model-row">
          <span className="model-icon"><BrainCircuit size={18} /></span>
          <div>
            <small>{status?.embedderLabel ?? '—'}</small>
            <strong>{`${status?.indexedChunks ?? 0} · ${text.memoryIndexedChunks}`}</strong>
          </div>
          <span className="warning-status">
            {status?.lastIndexedAt === null || status?.lastIndexedAt === undefined
              ? text.memoryNeverIndexed
              : `${text.memoryLastIndexed}: ${formatDateTime(status.lastIndexedAt)}`}
          </span>
        </div>
      </section>

      <section className="tasks-section">
        <div className="tasks-title">
          <div>
            <h2>{text.memoryFilesTitle}</h2>
            {activeFile !== undefined && <p>{activeFile.description}</p>}
          </div>
          {dirty && <span className="warning-status">{text.memoryUnsaved}</span>}
        </div>
        {files.length === 0 && !loading
          ? <p className="panel-description">{text.memoryNoFiles}</p>
          : (
            <>
              <div className="memory-tabs" role="tablist" aria-label={text.memoryTabsLabel}>
                {files.map((file) => (
                  <button
                    key={file.kind}
                    role="tab"
                    aria-selected={file.kind === activeKind}
                    data-active={file.kind === activeKind}
                    onClick={() => selectKind(file.kind)}
                  >
                    {file.kind}
                  </button>
                ))}
              </div>
              {activeFile !== undefined && (
                <div className="memory-editor">
                  <label>
                    <span className="visually-hidden">
                      {fill(text.memoryContentLabel, { file: activeFile.fileName })}
                    </span>
                    <textarea
                      value={draft}
                      rows={10}
                      aria-label={fill(text.memoryContentLabel, { file: activeFile.fileName })}
                      onChange={(event) => {
                        setDraft(event.target.value)
                        setDirty(true)
                      }}
                    />
                  </label>
                  <div className="memory-editor-actions">
                    <small>
                      {fill(text.memoryUpdated, { when: formatDateTime(activeFile.updatedAt) })}
                      {' · '}
                      {activeFile.revisions === 0
                        ? text.memoryNoRevisions
                        : fill(text.memoryRevisionCount, { count: String(activeFile.revisions) })}
                    </small>
                    <div>
                      <button
                        className="secondary-button"
                        onClick={() => void undo()}
                        disabled={pending !== null || activeFile.revisions === 0}
                      >
                        <RotateCcw size={13} />
                        {pending === 'undo' ? text.memoryUndoing : text.memoryUndo}
                      </button>
                      <button
                        className="small-primary"
                        onClick={() => void save()}
                        disabled={pending !== null || !dirty}
                      >
                        <Save size={13} />
                        {pending === 'save' ? text.memorySaving : text.memorySave}
                      </button>
                    </div>
                  </div>
                </div>
              )}
            </>
          )}
      </section>

      <section className="tasks-section">
        <div className="tasks-title">
          <div><h2>{text.memorySearchTitle}</h2></div>
        </div>
        <div className="panel-search">
          <Search size={13} />
          <input
            value={query}
            placeholder={text.memorySearchPlaceholder}
            aria-label={text.memorySearchLabel}
            spellCheck={false}
            onChange={(event) => setQuery(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter') void search()
            }}
          />
          <button className="inline-retry" onClick={() => void search()}>
            {pending === 'search' ? text.memorySearching : text.memorySearchAction}
          </button>
        </div>
        {searched && hits.length === 0 && <p className="panel-description">{text.memoryNoMatches}</p>}
        <div className="memory-hits">
          {hits.map((hit) => (
            <article key={hit.id}>
              <strong>{hit.title}</strong>
              <p>{hit.snippet}</p>
              <small>{hit.source}</small>
            </article>
          ))}
        </div>
      </section>

      <section className="tasks-section">
        <div className="tasks-title">
          <div>
            <h2>{text.memoryTodayTitle}</h2>
            <p>{today?.date ?? '—'}</p>
          </div>
        </div>
        <pre className="memory-daily">
          {today !== null && today.content.trim().length > 0 ? today.content.trim() : text.memoryTodayEmpty}
        </pre>
        <div className="memory-note-composer">
          <input
            value={noteDraft}
            placeholder={text.memoryTodayPlaceholder}
            aria-label={text.memoryTodayLabel}
            onChange={(event) => setNoteDraft(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter') void appendNote()
            }}
          />
          <button
            className="small-primary"
            onClick={() => void appendNote()}
            disabled={pending !== null || noteDraft.trim().length === 0}
          >
            <Plus size={13} />
            {pending === 'append' ? text.memoryAppending : text.memoryAppend}
          </button>
        </div>
      </section>

      <section className="tasks-section">
        <div className="panel-callout">
          <ShieldCheck size={15} />
          <span>
            <strong>{text.memoryRedactionTitle}</strong>
            <small>{text.memoryRedactionIntro}</small>
          </span>
        </div>
        {patterns.length === 0
          ? <p className="panel-description">{text.memoryRedactionEmpty}</p>
          : (
            <div className="memory-patterns">
              {patterns.map((pattern) => (
                <span key={pattern}>
                  {pattern}
                  <button
                    aria-label={fill(text.memoryRedactionRemove, { pattern })}
                    onClick={() => void saveRedactions(patterns.filter((candidate) => candidate !== pattern))}
                  >
                    <X size={11} />
                  </button>
                </span>
              ))}
            </div>
          )}
        <div className="memory-note-composer">
          <input
            value={patternDraft}
            placeholder={text.memoryRedactionPlaceholder}
            aria-label={text.memoryRedactionLabel}
            onChange={(event) => setPatternDraft(event.target.value)}
          />
          <button
            className="small-primary"
            disabled={patternDraft.trim().length === 0}
            onClick={() => {
              const next = [...patterns, patternDraft.trim()]
              setPatternDraft('')
              void saveRedactions(next)
            }}
          >
            <Plus size={13} />
            {text.memoryRedactionAdd}
          </button>
        </div>
      </section>

      {errorRecord !== null && (
        <div role="alert">
          <ErrorAnatomy
            key={`${errorRecord.what}\u0000${errorRecord.why}`}
            error={errorRecord}
            chrome={errorChrome}
          />
          <button className="inline-retry" onClick={() => void load()}>{text.retry}</button>
        </div>
      )}
    </>
  )
}
