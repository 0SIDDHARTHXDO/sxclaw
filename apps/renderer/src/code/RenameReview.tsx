import { useEffect, useMemo, useRef, useState } from 'react'
import { ArrowRight, ChevronDown, ChevronLeft, ChevronRight, ChevronUp, FileCode2, Files, RefreshCw, Search } from 'lucide-react'
import type { IdeRenamePreview } from '@openassist/shared-contracts'
import type { en } from '../locales/en'
import type { MonacoApi } from './monaco-setup'
import { languageIdForPath } from './editor-language'
import './rename-review.css'

type Copy = Record<keyof typeof en, string>
type ReviewProps = {
  api: MonacoApi
  operation?: string | undefined
  text: Copy
  plan: IdeRenamePreview
  activePath: string
  from: string
  to: string
  busy: boolean
  error: string | null
  dirty: Readonly<Record<string, boolean>>
  onBack: () => void
  onCancel: () => void
  onRefresh: () => void
  onApply: () => void
}

type Source = { path: string; before: string; after: string }
const pageSize = 50
const sortPaths = new Intl.Collator('en', { numeric: true })

function Diff({ api, text, source }: { api: MonacoApi; text: Copy; source: Source }): React.JSX.Element {
  const host = useRef<HTMLDivElement>(null)
  const editor = useRef<ReturnType<MonacoApi['monaco']['editor']['createDiffEditor']> | null>(null)
  const [changes, setChanges] = useState(0)
  useEffect(() => {
    if (!host.current) return
    const language = languageIdForPath(source.path)
    const engine = api.monaco.editor
    const original = engine.createModel(source.before, language)
    const modified = engine.createModel(source.after, language)
    const view = engine.createDiffEditor(host.current, {
      readOnly: true, originalEditable: false, renderSideBySide: false,
      renderOverviewRuler: false, automaticLayout: true, fontSize: 14, lineHeight: 22,
      minimap: { enabled: false }, scrollBeyondLastLine: false, ignoreTrimWhitespace: false,
      folding: false, lineNumbersMinChars: 4, padding: { top: 12 },
      ariaLabel: text.codeRenamePreview
    })
    editor.current = view
    let initial = true
    const subscription = view.onDidUpdateDiff(() => {
      const hunks = view.getLineChanges() ?? []
      setChanges(hunks.length)
      if (initial && hunks[0]) {
        initial = false
        const pane = view.getModifiedEditor()
        const lineNumber = Math.max(1, hunks[0].modifiedStartLineNumber)
        pane.setPosition({ lineNumber, column: 1 })
        pane.revealLineInCenterIfOutsideViewport(lineNumber)
      }
    })
    view.setModel({ original, modified })
    return () => {
      subscription.dispose()
      editor.current = null
      view.dispose()
      original.dispose()
      modified.dispose()
    }
  }, [api, source, text.codeRenamePreview])

  return <>
    <div className="rr-path">
      <FileCode2 size={16} aria-hidden />
      <bdi title={source.path}>{source.path}</bdi>
      {changes > 1 && <>
        <button aria-label={text.codeRenamePrevChange} title={text.codeRenamePrevChange}
          onClick={() => editor.current?.goToDiff('previous')}><ChevronUp size={16} /></button>
        <button aria-label={text.codeRenameNextChange} title={text.codeRenameNextChange}
          onClick={() => editor.current?.goToDiff('next')}><ChevronDown size={16} /></button>
      </>}
    </div>
    <div ref={host} className="rr-diff" />
  </>
}

export function RenameReview(props: ReviewProps): React.JSX.Element {
  const { api, text, plan, activePath, from, to, busy, dirty } = props
  const [query, setQuery] = useState('')
  const [selection, select] = useState(activePath)
  const list = useRef<HTMLDivElement>(null)
  const [expired, setExpired] = useState(() => Date.now() >= plan.expiresAt)
  const [source, setSource] = useState<Source | null>(null)
  const [failure, setFailure] = useState<string | null>(null)
  const filter = useRef<HTMLInputElement>(null)
  const files = useMemo(() => [...plan.files].sort((a, b) =>
    Number(b.path === activePath) - Number(a.path === activePath) || sortPaths.compare(a.path, b.path)
  ), [plan, activePath])
  const matches = useMemo(() => {
    const needle = query.trim().replaceAll('\\', '/').toLowerCase()
    return needle ? files.filter(file => file.path.toLowerCase().includes(needle)) : files
  }, [files, query])
  const index = Math.max(0, matches.findIndex(file => file.path === selection))
  const path = matches[index]?.path
  const start = Math.floor(index / pageSize) * pageSize
  useEffect(() => {
    list.current?.querySelector('[aria-current]')?.scrollIntoView({ block: 'nearest' })
  }, [path, query])
  const unsaved = files.find(file => dirty[file.path])
  const error = props.error ?? failure ?? (expired ? text.codeRenameExpired : unsaved
    ? text.codeRenameDirty.replace('{files}', unsaved.path) : null)

  useEffect(() => {
    filter.current?.focus()
    const timer = window.setTimeout(() => setExpired(true), Math.max(0, plan.expiresAt - Date.now()))
    return () => window.clearTimeout(timer)
  }, [plan])
  useEffect(() => {
    if (!path || expired || failure) return
    let disposed = false
    setSource(null)
    // A later selection must win even if the first file is much slower to read.
    const timer = window.setTimeout(() => {
      void window.desktopApi.ide.renameDiff({ planId: plan.planId, path }).then(result => {
        if (disposed) return
        if (result.ok) setSource({ path, ...result.data })
        else setFailure(result.error.message)
      }).catch((reason: unknown) => {
        if (!disposed) setFailure(reason instanceof Error ? reason.message : String(reason))
      })
    }, 65)
    return () => { disposed = true; window.clearTimeout(timer) }
  }, [plan, path, expired, failure])

  const ready = source !== null && source.path === path
  return <>
    <header className="rr-header">
      <div>
        <h2>{props.operation ?? text.codeRenameTitle}</h2>
        <div className="rr-symbol">
          {from && <><del title={from}>{from}</del><ArrowRight size={18} aria-hidden /></>}
          <ins title={to}>{to}</ins>
        </div>
      </div>
      <span><Files size={16} aria-hidden />{text.codeRenameSummary.replace('{files}', String(files.length)).replace('{edits}', String(plan.totalEdits))}</span>
    </header>
    <div className="rr-body">
      <section className="rr-navigator" aria-label={text.codeRenameFilter}>
        <label className="rr-search">
          <Search size={15} aria-hidden />
          <input ref={filter} type="search" aria-label={text.codeRenameFilter}
            placeholder={text.codeRenameFilter} value={query}
            onChange={event => setQuery(event.target.value)} />
        </label>
        <div className="rr-list" ref={list} key={start}>
          {matches.slice(start, start + pageSize).map(file => {
            const split = file.path.lastIndexOf('/')
            return <button key={file.path} title={file.path} aria-label={file.path}
              aria-current={file.path === path ? 'true' : undefined} onClick={() => select(file.path)}>
              <FileCode2 size={16} aria-hidden />
              <span><bdi>{file.path.slice(split + 1)}</bdi>{split >= 0 && <small>{file.path.slice(0, split)}</small>}</span>
              <span className="rr-count">{file.created && text.projectRefactorNew + " · "}{file.edits.length}</span>
            </button>
          })}
        </div>
        {matches.length > pageSize && <div className="rr-pages">
          <button aria-label={text.codeRenamePrevFiles} disabled={!start} onClick={() => select(matches[start - pageSize]!.path)}><ChevronLeft size={16} /></button>
          <span>{start + 1}–{Math.min(start + pageSize, matches.length)} / {matches.length}</span>
          <button aria-label={text.codeRenameNextFiles} disabled={start + pageSize >= matches.length}
            onClick={() => select(matches[start + pageSize]!.path)}><ChevronRight size={16} /></button>
        </div>}
      </section>
      <section className="rr-inspector" aria-label={text.codeRenamePreview}>
        {ready && !failure && !expired ? <Diff key={source.path} api={api} source={source} text={text} />
          : <div className="rr-state" role="status">{failure || expired ? text.codeRenameRefresh : path ? text.codeRenameWorking : text.codeRenameNoFiles}</div>}
      </section>
    </div>
    {error && <div role="alert" className="rr-alert">{error}</div>}
    <footer className="rr-actions">
      <button className="code-secondary-button" disabled={busy} onClick={props.onBack}><ChevronLeft size={15} />{text.codeRenameBack}</button>
      <span>{files.length > 1 ? text.codeRenameScope.replace('{files}', String(files.length)) : ''}</span>
      <button className="code-secondary-button" disabled={busy} onClick={props.onCancel}>{text.codeRenameCancel}</button>
      {expired || failure || props.error
        ? <button className="code-primary-button" disabled={busy} onClick={props.onRefresh}><RefreshCw size={14} />{text.codeRenameRefresh}</button>
        : <button className="code-primary-button" disabled={busy || !ready || !!error} onClick={props.onApply}>
            {busy ? text.codeRenameWorking : props.operation ? text.projectRefactorApply : text.codeRenameApply}
          </button>}
    </footer>
  </>
}
