/**
 * CodeGitDiffView — a full-area Monaco DiffEditor overlay (PRDIDE FR-052).
 *
 * The service returns REAL before/after contents (not patch text); this view
 * hands them to Monaco's DiffEditor side by side, read-only. The overlay
 * lives inside the Code root so it never steals focus from the shell.
 */

import { LoaderCircle, X } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import type * as MonacoNamespace from 'monaco-editor'
import type { en } from '../locales/en'
import { ErrorAnatomy } from '../errors/ErrorAnatomy'
import { buildErrorChrome } from '../errors/errorStrings'
import { opError } from '../errors/opError'
import { codeGitDiffErrorToSx, type CodeGitDiffError } from './codeErrorModel'
import { useShellStore } from '../store'
import { loadMonaco, type MonacoApi } from './monaco-setup'
import { languageIdForPath } from './editor-language'

type LocalizedText = Record<keyof typeof en, string>

interface CodeGitDiffViewProps {
  readonly path: string
  readonly onEdit?: () => void
  readonly staged: boolean
  readonly text: LocalizedText
  readonly onClose: () => void
}

export function CodeGitDiffView({ path, staged, text, onClose, onEdit }: CodeGitDiffViewProps): React.JSX.Element {
  const theme = useShellStore((state) => state.theme)
  const [api, setApi] = useState<MonacoApi | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<CodeGitDiffError | null>(null)
  const [contents, setContents] = useState<{ original: string; modified: string; binary: boolean } | null>(null)
  const errorChrome = useMemo(() => buildErrorChrome(text), [text])
  const errorRecord = useMemo(
    () => (error === null ? null : codeGitDiffErrorToSx(error, text)),
    [error, text]
  )
  const containerRef = useRef<HTMLDivElement | null>(null)
  const editorRef = useRef<MonacoNamespace.editor.IStandaloneDiffEditor | null>(null)
  const overlayRef = useRef<HTMLDivElement | null>(null)

  // Modal focus: move focus into the overlay on open and restore it to the
  // trigger on close. We GUIDE focus (no Tab-trap) rather than trap it, so
  // Monaco's own keyboard navigation inside the diff editor is never
  // intercepted; Escape (below) still closes. Mount-only, so a fresh onClose
  // per render never re-runs this and re-steals focus.
  useEffect(() => {
    const previouslyFocused = document.activeElement instanceof HTMLElement ? document.activeElement : null
    overlayRef.current?.focus()
    return () => previouslyFocused?.focus()
  }, [])

  useEffect(() => {
    void loadMonaco().then(setApi).catch(() => setError({ op: 'editor' }))
  }, [])

  useEffect(() => {
    let cancelled = false
    void window.desktopApi.codegit.diff({ path, staged }).then((result) => {
      if (cancelled) return
      setLoading(false)
      if (!result.ok) {
        setError(opError('diff', result.error))
        return
      }
      setContents({
        original: result.data.original,
        modified: result.data.modified,
        binary: result.data.isBinary
      })
    })
    return () => {
      cancelled = true
    }
  }, [path, staged])

  useEffect(() => {
    if (api === null || contents === null || contents.binary || containerRef.current === null) return
    const language = languageIdForPath(path)
    const originalModel = api.monaco.editor.createModel(contents.original, language)
    const modifiedModel = api.monaco.editor.createModel(contents.modified, language)
    const editor = api.monaco.editor.createDiffEditor(containerRef.current, {
      readOnly: true,
      renderSideBySide: true,
      automaticLayout: true,
      fontSize: 12.5,
      fontFamily: "'Cascadia Code', 'JetBrains Mono', Consolas, 'Courier New', monospace",
      scrollBeyondLastLine: false,
      theme: theme === 'light' ? 'sxclaw-light' : 'sxclaw-dark'
    })
    editor.setModel({ original: originalModel, modified: modifiedModel })
    editorRef.current = editor
    return () => {
      editor.dispose()
      originalModel.dispose()
      modifiedModel.dispose()
      editorRef.current = null
    }
  }, [api, contents, theme])

  // Escape closes the overlay.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [onClose])

  return (
    <div className="code-git-diff-overlay" role="dialog" aria-modal="true" aria-label={`${text.codeGitDiffTitle}: ${path}`} ref={overlayRef} tabIndex={-1}>
      <div className="code-git-diff-header">
        <span className="code-git-diff-title" title={path}>
          {text.codeGitDiffTitle}: {path}
          {staged ? ` (${text.codeGitStaged.toLowerCase()})` : ''}
        </span>
        {onEdit && <button className="code-text-button" onClick={onEdit}>Edit file</button>}
        <button className="code-icon-button" onClick={onClose} aria-label={text.codeClose}>
          <X size={14} />
        </button>
      </div>
      <div className="code-git-diff-body" ref={containerRef}>
        {loading && <div className="code-editor-empty"><LoaderCircle size={20} className="spin" /></div>}
        {errorRecord !== null && (
          <div className="code-editor-empty">
            <ErrorAnatomy
              key={`${errorRecord.what}\u0000${errorRecord.why}`}
              className="code-editor-empty-body"
              error={errorRecord}
              chrome={errorChrome}
            />
          </div>
        )}
        {contents?.binary === true && (
          <div className="code-editor-empty"><p className="code-editor-empty-body">{text.codeGitBinaryDiff}</p></div>
        )}
      </div>
    </div>
  )
}
