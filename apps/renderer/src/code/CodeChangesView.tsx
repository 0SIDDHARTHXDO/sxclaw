/**
 * CodeChangesView — the patch review surface (PRDIDE §7.3, §7.9, FR-058…061,
 * PHASE 10).
 *
 * A full-area overlay (same pattern as CodeGitDiffView) listing proposed
 * patches on the left and, for the reviewed one, the REAL before/after of each
 * touched file in a Monaco DiffEditor. Accept/Reject act at both the file level
 * (apply just this file) and the turn level (apply or reject the whole patch).
 * Every diff is the content main computed — nothing here is reconstructed, and
 * a file with an issue (conflict, missing anchor, binary) shows the issue
 * instead of a misleading empty diff.
 */

import { AlertTriangle, Check, FileDiff, LoaderCircle, RotateCcw, X } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import type * as MonacoNamespace from 'monaco-editor'
import type { CodePatchFileDiff } from '@openassist/shared-contracts'
import type { en } from '../locales/en'
import { useShellStore } from '../store'
import { ErrorAnatomy } from '../errors/ErrorAnatomy'
import { buildErrorChrome } from '../errors/errorStrings'
import { patchErrorToSx } from './codeErrorModel'
import { useCodeStore } from './code-store'
import { usePatchStore } from './patch-store'
import { CodeReviewFindings, PatchTypeCheck } from './CodeReviewFindings'
import { loadMonaco, type MonacoApi } from './monaco-setup'
import { languageIdForPath } from './editor-language'

type LocalizedText = Record<keyof typeof en, string>

export function CodeChangesView({ text }: { text: LocalizedText }): React.JSX.Element {
  const theme = useShellStore((state) => state.theme)
  const patches = usePatchStore((state) => state.patches)
  const activePatchId = usePatchStore((state) => state.activePatchId)
  const files = usePatchStore((state) => state.files)
  const issues = usePatchStore((state) => state.issues)
  const loading = usePatchStore((state) => state.loading)
  const applying = usePatchStore((state) => state.applying)
  const error = usePatchStore((state) => state.error)
  const closePanel = usePatchStore((state) => state.closePanel)
  const review = usePatchStore((state) => state.review)
  const acceptAll = usePatchStore((state) => state.acceptAll)
  const acceptFile = usePatchStore((state) => state.acceptFile)
  const reject = usePatchStore((state) => state.reject)
  const rejectFile = usePatchStore((state) => state.rejectFile)
  const undo = usePatchStore((state) => state.undo)
  const dismissError = usePatchStore((state) => state.dismissError)
  // §31: the store keeps a locale-free op id + normalized cause; localize it here.
  const errorRecord = useMemo(() => (error === null ? null : patchErrorToSx(error, text)), [error, text])
  const errorChrome = useMemo(() => buildErrorChrome(text), [text])

  const [api, setApi] = useState<MonacoApi | null>(null)
  const [selectedPath, setSelectedPath] = useState<string | null>(null)
  const overlayRef = useRef<HTMLDivElement | null>(null)

  useEffect(() => {
    void loadMonaco().then(setApi).catch(() => undefined)
  }, [])

  // Modal focus: move focus into the overlay on open and restore it to the
  // trigger on close. We GUIDE focus (no Tab-trap) rather than trap it, so
  // Monaco's own keyboard navigation inside the patch diff is never
  // intercepted; Escape (below) still closes. Mount-only, so a fresh closePanel
  // per render never re-runs this and re-steals focus.
  useEffect(() => {
    const previouslyFocused = document.activeElement instanceof HTMLElement ? document.activeElement : null
    overlayRef.current?.focus()
    return () => previouslyFocused?.focus()
  }, [])

  // Escape closes the overlay.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key !== 'Escape') return
      event.preventDefault()
      event.stopPropagation()
      closePanel()
    }
    // Monaco consumes Escape during bubbling; the modal owns this key first.
    window.addEventListener('keydown', onKeyDown, true)
    return () => window.removeEventListener('keydown', onKeyDown, true)
  }, [closePanel])

  // Default the file selection to the first file of the reviewed patch.
  useEffect(() => {
    if (files.length === 0) {
      setSelectedPath(null)
      return
    }
    setSelectedPath((current) => (current !== null && files.some((file) => file.path === current) ? current : files[0]?.path ?? null))
  }, [files])

  const activePatch = patches.find((patch) => patch.id === activePatchId) ?? null
  const selectedFile = files.find((file) => file.path === selectedPath) ?? null
  const selectedIssue = issues.find((issue) => issue.path === selectedPath) ?? null
  const decidedFiles = activePatch === null
    ? []
    : Object.entries(activePatch.fileStatuses).filter(([, status]) => status !== 'proposed')
  const canUndo = activePatch !== null && (activePatch.status === 'applied' || activePatch.status === 'partially-applied')

  return (
    <div className="code-changes-overlay" role="dialog" aria-modal="true" aria-label={text.codeChangesTitle} ref={overlayRef} tabIndex={-1}>
      <div className="code-changes-header">
        <span className="code-changes-title">
          <FileDiff size={14} /> {text.codeChangesTitle}
        </span>
        {activePatchId && selectedFile?.change === 'modify' && !selectedFile.binary && <button className="code-text-button" onClick={() => {
          closePanel()
          useCodeStore.getState().setFocusedGroup('primary')
          void useCodeStore.getState().openFile(selectedFile.path)
        }}>Edit file</button>}
        <button className="code-icon-button" onClick={closePanel} aria-label={text.codeClose}>
          <X size={14} />
        </button>
      </div>

      {errorRecord !== null && (
        <ErrorAnatomy
          // Keyed on the cause so a different failure remounts (collapses Details).
          key={`${errorRecord.what}\u0000${errorRecord.why}`}
          className="code-error-card"
          error={errorRecord}
          chrome={errorChrome}
          onDismiss={dismissError}
        />
      )}

      <div className="code-changes-body">
        <div className="code-changes-list" aria-label={text.codeChangesPending}>
          {patches.length === 0 && <p className="code-ai-menu-empty">{text.codeChangesEmpty}</p>}
          {patches.map((patch) => {
            const changed = patch.ops.length
            return (
              <button
                key={patch.id}
                className="code-changes-patch"
                data-active={patch.id === activePatchId}
                onClick={() => void review(patch.id)}
              >
                <span className="code-changes-patch-title">
                  {patch.turnId === null ? text.codeChangesManual : text.codeChangesFromAI}
                </span>
                <span className="code-changes-patch-meta">
                  <span data-status={patch.status}>{patch.status}</span> · {changed} {changed === 1 ? text.codeChangesOp : text.codeChangesOps}
                </span>
              </button>
            )
          })}
        </div>

        <div className="code-changes-detail">
          {activePatchId === null ? (
            <div className="code-editor-empty"><p className="code-editor-empty-body">{text.codeChangesSelect}</p></div>
          ) : (
            <>
              <div className="code-changes-files" aria-label={text.codeChangesFiles}>
                {!issues.length && <PatchTypeCheck key={activePatchId} patchId={activePatchId} files={files}/>}
                {files.map((file) => {
                  const fileIssue = issues.find((issue) => issue.path === file.path)
                  return (
                    <div key={`${file.path}-${file.change}`} className="code-changes-file-row" data-active={file.path === selectedPath}>
                      <button className="code-changes-file" onClick={() => setSelectedPath(file.path)} title={file.path}>
                        <span className="code-changes-file-badge" data-change={file.change}>{changeLabel(file, text)}</span>
                        <span className="code-changes-file-path">{file.toPath !== null ? `${file.path} → ${file.toPath}` : file.path}</span>
                        {!file.binary && (
                          <span className="code-changes-file-stat">
                            <span className="code-changes-add">+{file.addedLines}</span> <span className="code-changes-del">−{file.removedLines}</span>
                          </span>
                        )}
                      </button>
                      <button
                        className="code-mini-toggle"
                        onClick={() => void acceptFile(activePatchId, file.path)}
                        disabled={applying || fileIssue !== undefined}
                        title={text.codeChangesAcceptFile}
                      >
                        <Check size={11} /> {text.codeChangesAcceptFile}
                      </button>
                      <button
                        className="code-mini-toggle"
                        onClick={() => void rejectFile(activePatchId, file.path)}
                        disabled={applying}
                        title={text.codeChangesRejectFile}
                      >
                        <X size={11} /> {text.codeChangesRejectFile}
                      </button>
                      {fileIssue !== undefined && (
                        <p className="code-changes-file-issue" role="alert">
                          <AlertTriangle size={11} /> {fileIssue.path}: {fileIssue.message}
                        </p>
                      )}
                      <CodeReviewFindings file={file} />
                    </div>
                  )
                })}
                {decidedFiles.map(([path, status]) => (
                  <div key={`decided-${path}`} className="code-changes-file-row" data-decision={status}>
                    <span className="code-changes-file-path">{path}</span>
                    <span className="code-changes-file-status" data-status={status}>{status}</span>
                  </div>
                ))}
                {issues.filter((issue) => !files.some((file) => file.path === issue.path)).map((issue) => (
                  <div key={`issue-${issue.opIndex}-${issue.path}`} className="code-changes-file-row" data-issue="true">
                    <span className="code-changes-file-issue">
                      <AlertTriangle size={11} /> {issue.path}: {issue.message}
                    </span>
                  </div>
                ))}
              </div>

              <div className="code-changes-diff">
                {loading ? (
                  <div className="code-editor-empty"><LoaderCircle size={20} className="code-spin" /></div>
                ) : selectedIssue !== null ? (
                  <div className="code-editor-empty">
                    <AlertTriangle size={20} />
                    <p className="code-editor-empty-body">{selectedIssue.message}</p>
                  </div>
                ) : selectedFile !== null ? (
                  <PatchDiff api={api} file={selectedFile} theme={theme} binaryLabel={text.codeGitBinaryDiff} />
                ) : (
                  <div className="code-editor-empty"><p className="code-editor-empty-body">{text.codeChangesSelectFile}</p></div>
                )}
              </div>

              <div className="code-changes-actions">
                <button
                  className="code-changes-accept-all"
                  onClick={() => void acceptAll(activePatchId)}
                  disabled={applying || issues.length > 0}
                  title={issues.length > 0 ? text.codeChangesBlockedByIssues : text.codeChangesAcceptAll}
                >
                  {applying ? <LoaderCircle size={13} className="code-spin" /> : <Check size={13} />}
                  {text.codeChangesAcceptAll}
                </button>
                <button className="code-changes-reject" onClick={() => void reject(activePatchId)} disabled={applying}>
                  <X size={13} /> {text.codeChangesReject}
                </button>
                {canUndo && (
                  <button className="code-changes-undo" onClick={() => void undo(activePatchId)} disabled={applying} data-testid="patch-undo">
                    <RotateCcw size={13} /> {text.codeChangesUndo}
                  </button>
                )}
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  )
}

function changeLabel(file: CodePatchFileDiff, text: LocalizedText): string {
  switch (file.change) {
    case 'create': return text.codeChangesCreate
    case 'delete': return text.codeChangesDelete
    case 'rename': return text.codeChangesRename
    default: return text.codeChangesModify
  }
}

/** One Monaco DiffEditor over the real before/after of a single file. */
function PatchDiff({
  api,
  file,
  theme,
  binaryLabel
}: {
  api: MonacoApi | null
  file: CodePatchFileDiff
  theme: string
  binaryLabel: string
}): React.JSX.Element {
  const containerRef = useRef<HTMLDivElement | null>(null)
  const editorRef = useRef<MonacoNamespace.editor.IStandaloneDiffEditor | null>(null)

  useEffect(() => {
    if (api === null || file.binary || containerRef.current === null) return
    const language = languageIdForPath(file.toPath ?? file.path)
    const originalModel = api.monaco.editor.createModel(file.before, language)
    const modifiedModel = api.monaco.editor.createModel(file.after, language)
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
  }, [api, file, theme])

  if (file.binary) {
    return <div className="code-editor-empty"><p className="code-editor-empty-body">{binaryLabel}</p></div>
  }
  return <div className="code-changes-diff-body" ref={containerRef} />
}
