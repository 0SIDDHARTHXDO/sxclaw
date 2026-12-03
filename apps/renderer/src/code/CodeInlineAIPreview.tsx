/**
 * Session L — transient inline AI change preview.
 *
 * The before/after content is the REAL preview computed in MAIN by
 * codepatch.review. This component only maps those changes onto Monaco:
 *  - removed/modified source lines get a red whole-line decoration;
 *  - proposed new lines are rendered in a green read-only view zone;
 *  - the model, cursor, selection and scroll position are not modified.
 *
 * Acceptance still goes through patch-store → codepatch.apply (base hash,
 * dirty buffer, confinement and rollback all remain in main). File-level
 * acceptance is deliberate: MAIN's apply supports onlyPaths, and the detailed
 * overlay remains the place for the whole patch.
 */

import { Check, ChevronDown, ChevronUp, FileDiff, LoaderCircle, RotateCcw, Sparkles, X } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import type * as MonacoNamespace from 'monaco-editor'
import type { CodePatchFileDiff } from '@openassist/shared-contracts'
import type { en } from '../locales/en'
import { fill } from '../fill-template'
import type { MonacoApi } from './monaco-setup'
import { draftLines, useEditorDraft } from './editor-draft'
import { usePatchStore } from './patch-store'
import { useCodeStore } from './code-store'
import { sameWorkspace } from './run-editor-file'
import { computeInlineHunks, hunkNewLines, type InlineHunk } from './inline-diff'

type LocalizedText = Record<keyof typeof en, string>

interface Props {
  readonly api: MonacoApi | null
  readonly editor: MonacoNamespace.editor.IStandaloneCodeEditor | null
  readonly path: string | null
  readonly text: LocalizedText
}

export function CodeInlineAIPreview({ api, editor, path, text }: Props): React.JSX.Element | null {
  const inlinePatchId = usePatchStore((state) => state.inlinePatchId)
  const draft = useEditorDraft(state => state.current?.file)
  const saved = useCodeStore(state => path ? state.fileCache[path] : undefined)
  const dirty = useCodeStore(state => path ? state.dirty[path] : false)
  const patches = usePatchStore((state) => state.patches)
  const inlineFiles = usePatchStore((state) => state.inlineFiles)
  const inlineIssues = usePatchStore((state) => state.inlineIssues)
  const inlineLoading = usePatchStore((state) => state.inlineLoading)
  const inlineHunkReview = usePatchStore((state) => state.inlineHunkReview)
  const hunkBusy = usePatchStore((state) => state.hunkBusy)
  const applying = usePatchStore((state) => state.applying)
  const acceptFile = usePatchStore((state) => state.acceptFile)
  const rejectFile = usePatchStore((state) => state.rejectFile)
  const reviewInlineHunks = usePatchStore((state) => state.reviewInlineHunks)
  const setInlineHunk = usePatchStore((state) => state.setInlineHunk)
  const applyInlineHunks = usePatchStore((state) => state.applyInlineHunks)
  const dismissInline = usePatchStore((state) => state.dismissInline)
  const openPanel = usePatchStore((state) => state.openPanel)
  const previewInline = usePatchStore((state) => state.previewInline)

  const file = path === null ? null : inlineFiles.find((candidate) => candidate.path === path) ?? null
  const issue = path === null ? null : inlineIssues.find((candidate) => candidate.path === path) ?? null
  const fileStatus = inlinePatchId === null || path === null
    ? undefined
    : patches.find((candidate) => candidate.id === inlinePatchId)?.fileStatuses[path]
  const decided = fileStatus === 'applied' || fileStatus === 'rejected'
  const hunks = useMemo(
    () => (file === null || file.binary ? [] : computeInlineHunks(file.before, file.after)),
    [file]
  )
  const hunkReview = inlineHunkReview !== null && inlineHunkReview.patchId === inlinePatchId && inlineHunkReview.path === path
    ? inlineHunkReview
    : null
  const hunkMeta = useMemo(
    () => new Map((hunkReview?.hunks ?? []).map((hunk) => [`${hunk.oldStart}:${hunk.oldLines}:${hunk.newStart}:${hunk.newLines}`, hunk])),
    [hunkReview]
  )
  const statusOf = (hunk: InlineHunk): 'pending' | 'accepted' | 'rejected' =>
    hunkMeta.get(`${hunk.oldStart}:${hunk.oldLines}:${hunk.newStart}:${hunk.newLines}`)?.status ?? 'pending'
  const hunkCounts = {
    accepted: hunks.filter((hunk) => statusOf(hunk) === 'accepted').length,
    rejected: hunks.filter((hunk) => statusOf(hunk) === 'rejected').length,
    pending: hunks.filter((hunk) => statusOf(hunk) === 'pending').length
  }
  const [currentHunk, setCurrentHunk] = useState(0)
  const [stale, setStale] = useState(false)
  const [refreshNonce, setRefreshNonce] = useState(0)
  // Monaco attaches the next model AFTER React's file/prop update; without this
  // signal the preview effect can inspect the previous model and wrongly mark a
  // valid switch stale.
  const [modelNonce, setModelNonce] = useState(0)
  useEffect(() => {
    const model = editor?.getModel()
    if (!api || !editor || !model || !path || !draft || draft.path !== path || draft.kind === 'create' ||
        model.uri.toString() !== api.uriForPath(path).toString() || !saved || saved.secretGuarded || dirty || model.getValue() !== saved.content) return
    const { line, removed, lines } = draftLines(draft, model.getLinesContent())
    const start = Math.min(line, model.getLineCount())
    const decorations = editor.createDecorationsCollection(removed > 0 ? [{
      range: new api.monaco.Range(start, 1, Math.min(model.getLineCount(), start + removed - 1), 1),
      options: { isWholeLine: true, className: 'code-ai-inline-removed-line', linesDecorationsClassName: 'code-ai-inline-removed-gutter' }
    }] : [])
    const zone = document.createElement('div')
    zone.className = 'code-ai-inline-zone sx-live-lines'
    zone.dataset.testid = 'streaming-inline-code'
    zone.textContent = lines.join('\n')
    let zoneId = ''
    if (lines.length) editor.changeViewZones(accessor => {
      zoneId = accessor.addZone({ afterLineNumber: Math.max(0, start - 1), heightInLines: Math.min(lines.length, 10), domNode: zone })
    })
    zone.scrollTop = zone.scrollHeight
    return () => {
      decorations.clear()
      if (zoneId) editor.changeViewZones(accessor => accessor.removeZone(zoneId))
    }
  }, [api, editor, modelNonce, draft, path, saved, dirty])
  const zoneIdsRef = useRef<string[]>([])
  const decorationIdsRef = useRef<string[]>([])
  // Decorations are per-model. Keep the model they belong to so a tab switch
  // cleans the OLD model rather than failing to find the ids on the new one.
  const decoratedModelRef = useRef<MonacoNamespace.editor.ITextModel | null>(null)
  const hunksRef = useRef<InlineHunk[]>(hunks)
  hunksRef.current = hunks

  useEffect(() => {
    setCurrentHunk((current) => (hunks.length === 0 ? 0 : Math.min(current, hunks.length - 1)))
  }, [hunks.length])

  useEffect(() => {
    if (editor === null) return
    const disposable = editor.onDidChangeModel(() => setModelNonce((value) => value + 1))
    return () => disposable.dispose()
  }, [editor])

  // Hunk identities/statuses are MAIN-owned. Loading this review never writes.
  useEffect(() => {
    if (inlinePatchId === null || path === null || file === null || file.change !== 'modify' || file.binary) return
    void reviewInlineHunks(inlinePatchId, path)
  }, [inlinePatchId, path, file?.before, file?.change, file?.binary, reviewInlineHunks])

  // Apply and dispose the transient decorations/view zones. Nothing here
  // changes the model; every piece of text comes from file.after.
  useEffect(() => {
    if (api === null || editor === null || file === null || file.binary || hunks.length === 0 || decided) {
      setStale(false)
      return
    }
    const model = editor.getModel()
    if (model === null) return
    if (model.getValue() !== file.before) {
      setStale(true)
      return
    }
    setStale(false)

    const monaco = api.monaco
    const decorations: MonacoNamespace.editor.IModelDeltaDecoration[] = []
    for (const hunk of hunks) {
      if (hunk.oldLines === 0 || statusOf(hunk) === 'rejected') continue
      decorations.push({
        range: new monaco.Range(hunk.oldStart, 1, hunk.oldStart + hunk.oldLines - 1, 1),
        options: {
          isWholeLine: true,
          className: statusOf(hunk) === 'accepted' ? 'code-ai-inline-removed-line code-ai-inline-accepted-line' : 'code-ai-inline-removed-line',
          linesDecorationsClassName: 'code-ai-inline-removed-gutter'
        }
      })
    }
    decorationIdsRef.current = model.deltaDecorations(decorationIdsRef.current, decorations)
    decoratedModelRef.current = model

    const lineHeight = editor.getOption(monaco.editor.EditorOption.lineHeight)
    const zones: Array<{
      afterLineNumber: number
      heightInPx: number
      domNode: HTMLElement
    }> = []
    for (const hunk of hunks) {
      if (hunk.newLines === 0 || statusOf(hunk) === 'rejected') continue
      const afterLineNumber = hunk.oldLines > 0
        ? hunk.oldStart + hunk.oldLines - 1
        : hunk.oldStart
      const visible = Math.min(Math.max(hunk.newLines, 1), 6)
      const zone = document.createElement('div')
      zone.className = 'code-ai-inline-zone'
      zone.dataset.hunk = String(hunk.newStart)
      zone.dataset.status = statusOf(hunk)
      zone.style.height = `${visible * lineHeight}px`
      zone.style.overflow = 'hidden'
      zone.setAttribute('aria-label', fill(text.codeInlineAddedLines, { count: String(hunk.newLines) }))
      const body = document.createElement('div')
      body.className = 'code-ai-inline-zone-body'
      body.style.maxHeight = `${visible * lineHeight}px`
      for (const line of hunkNewLines(file.after, hunk)) {
        const row = document.createElement('div')
        row.className = 'code-ai-inline-added-line'
        row.style.height = `${lineHeight}px`
        row.style.lineHeight = `${lineHeight}px`
        row.textContent = line.length === 0 ? '\u00a0' : line
        body.appendChild(row)
      }
      zone.appendChild(body)
      zones.push({ afterLineNumber, heightInPx: visible * lineHeight, domNode: zone })
    }
    if (zones.length > 0) {
      editor.changeViewZones((accessor) => {
        for (const zone of zones) {
          zoneIdsRef.current.push(accessor.addZone({
            afterLineNumber: zone.afterLineNumber,
            heightInPx: zone.heightInPx,
            domNode: zone.domNode,
            suppressMouseDown: true
          }))
        }
      })
    }

    return () => {
      const modelAtCleanup = decoratedModelRef.current
      if (modelAtCleanup !== null && !modelAtCleanup.isDisposed()) {
        decorationIdsRef.current = modelAtCleanup.deltaDecorations(decorationIdsRef.current, [])
      }
      decoratedModelRef.current = null
      if (zoneIdsRef.current.length > 0) {
        const ids = zoneIdsRef.current
        zoneIdsRef.current = []
        editor.changeViewZones((accessor) => {
          for (const id of ids) accessor.removeZone(id)
        })
      }
    }
  }, [api, editor, file, hunks, hunkMeta, refreshNonce, decided, modelNonce, text.codeInlineAddedLines])

  // A user edit invalidates the line map immediately; the real proposal is
  // never applied to a buffer it was not computed against.
  useEffect(() => {
    if (editor === null || file === null) return
    const disposable = editor.onDidChangeModelContent(() => {
      const model = editor.getModel()
      if (model !== null && model.getValue() !== file.before) setStale(true)
    })
    return () => disposable.dispose()
  }, [editor, file])

  const gotoHunk = (delta: number): void => {
    if (hunks.length === 0 || editor === null) return
    const next = (currentHunk + delta + hunks.length) % hunks.length
    setCurrentHunk(next)
    const hunk = hunks[next]
    if (hunk === undefined) return
    const line = hunk.oldLines > 0 ? hunk.oldStart : Math.max(1, hunk.oldStart + 1)
    editor.revealLinesInCenter(line, line, api?.monaco.editor.ScrollType.Smooth ?? 0)
  }

  if (inlinePatchId === null || decided || (file === null && issue === null)) return null

  const isHunkMode = file !== null && file.change === 'modify' && !file.binary && hunks.length > 0
  const current = hunks[currentHunk]
  const currentStatus = current === undefined ? 'pending' : statusOf(current)
  const currentMeta = current === undefined
    ? undefined
    : hunkMeta.get(`${current.oldStart}:${current.oldLines}:${current.newStart}:${current.newLines}`)
  const allDecided = isHunkMode && hunkReview !== null && hunkCounts.pending === 0
  const otherFiles = inlineFiles.filter((candidate) => candidate.path !== path).length
  const decideAll = async (status: 'accepted' | 'rejected'): Promise<void> => {
    if (inlinePatchId === null || path === null) return
    for (const hunk of hunks) {
      const meta = hunkMeta.get(`${hunk.oldStart}:${hunk.oldLines}:${hunk.newStart}:${hunk.newLines}`)
      if (meta === undefined || meta.status === status) continue
      await setInlineHunk(inlinePatchId, path, meta.id, status)
    }
  }
  const accept = async (): Promise<void> => {
    if (path === null) return
    const origin = useCodeStore.getState()
    await acceptFile(inlinePatchId, path)
    // The write came from MAIN; reload the clean buffer so the accepted text is
    // the real source and all transient decorations disappear with the patch.
    const current = useCodeStore.getState()
    if (sameWorkspace(origin, current) && !current.dirty[path]) await current.reloadFile(path)
  }

  return (
    <div
      className="code-ai-inline-preview"
      data-testid="inline-ai-preview"
      data-state={stale ? 'stale' : issue !== null ? 'issue' : inlineLoading ? 'loading' : 'ready'}
      role="status"
      aria-live="polite"
    >
      <span className="code-ai-inline-title">
        {inlineLoading ? <LoaderCircle size={12} className="spin" /> : <Sparkles size={12} />}
        <strong>{text.codeInlinePreviewTitle}</strong>
      </span>
      {file !== null && !stale && issue === null && (
        <>
          <span className="code-ai-inline-file" title={file.path}>{file.path.split('/').at(-1)}</span>
          <span className="code-ai-inline-stat"><span className="code-ai-inline-add">+{file.addedLines}</span> <span className="code-ai-inline-del">−{file.removedLines}</span></span>
          {hunks.length > 0 && (
            <>
              <span className="code-ai-inline-hunks">{fill(text.codeInlineHunks, { current: String(currentHunk + 1), total: String(hunks.length) })}</span>
              <button type="button" className="code-icon-button" onClick={() => gotoHunk(-1)} title={text.codeInlinePreviousChange} aria-label={text.codeInlinePreviousChange}>
                <ChevronUp size={12} />
              </button>
              <button type="button" className="code-icon-button" onClick={() => gotoHunk(1)} title={text.codeInlineNextChange} aria-label={text.codeInlineNextChange}>
                <ChevronDown size={12} />
              </button>
            </>
          )}
          {otherFiles > 0 && <button type="button" className="code-ai-inline-action" onClick={() => {
            const editable = inlineFiles.filter(candidate => !candidate.binary)
            const index = editable.findIndex(candidate => candidate.path === path)
            const next = editable[(index + 1) % editable.length]
            if (!next || next.path === path) return
            useEditorDraft.setState({ newPath: next.change === 'create' ? next.path : null })
            if (next.change === 'create') return
            const code = useCodeStore.getState()
            code.setFocusedGroup('primary')
            void code.requestReveal(next.path, Math.max(1, next.hunks?.[0]?.oldStart ?? 1), 1)
          }}>{fill(text.codeInlineOtherFiles, { count: String(otherFiles) })}</button>}
          {isHunkMode && (
            <span className="code-ai-inline-hunk-state" data-status={currentStatus}>
              {currentStatus} · {fill(text.codeInlineHunkCounts, { accepted: String(hunkCounts.accepted), rejected: String(hunkCounts.rejected), pending: String(hunkCounts.pending) })}
            </span>
          )}
          <span className="code-ai-inline-spacer" />
          {isHunkMode && !allDecided && (
            <>
              <button
                type="button"
                className="code-ai-inline-action"
                disabled={hunkBusy || currentMeta === undefined || currentStatus === 'rejected'}
                onClick={() => { if (inlinePatchId !== null && path !== null && currentMeta !== undefined) void setInlineHunk(inlinePatchId, path, currentMeta.id, 'rejected') }}
              >
                <X size={11} /> {text.codeInlineRejectHunk}
              </button>
              <button
                type="button"
                className="code-ai-inline-action"
                disabled={hunkBusy || (currentMeta !== undefined && currentStatus === 'accepted') || currentMeta === undefined}
                onClick={() => { if (inlinePatchId !== null && path !== null && currentMeta !== undefined) void setInlineHunk(inlinePatchId, path, currentMeta.id, 'accepted') }}
              >
                <Check size={11} /> {text.codeInlineAcceptHunk}
              </button>
              <button type="button" className="code-text-button" disabled={hunkBusy} onClick={() => void decideAll('rejected')}>
                {text.codeInlineRejectAllHunks}
              </button>
              <button type="button" className="code-text-button" disabled={hunkBusy} onClick={() => void decideAll('accepted')}>
                {text.codeInlineAcceptAllHunks}
              </button>
            </>
          )}
          {isHunkMode && allDecided && (
            <button type="button" className="code-ai-inline-accept" disabled={hunkBusy} onClick={() => void applyInlineHunks(inlinePatchId, file.path)}>
              {hunkBusy ? <LoaderCircle size={11} className="spin" /> : <Check size={11} />} {text.codeInlineApplyHunks}
            </button>
          )}
          <button type="button" className="code-ai-inline-action" onClick={() => void openPanel()}>
            <FileDiff size={11} /> {text.codeAIReviewChanges}
          </button>
          {!isHunkMode && (
            <>
              <button type="button" className="code-ai-inline-action" onClick={() => void rejectFile(inlinePatchId, file.path)} disabled={applying}>
                <X size={11} /> {text.codeChangesRejectFile}
              </button>
              <button type="button" className="code-ai-inline-accept" onClick={() => void accept()} disabled={applying}>
                {applying ? <LoaderCircle size={11} className="spin" /> : <Check size={11} />} {text.codeChangesAcceptFile}
              </button>
            </>
          )}
        </>
      )}
      {stale && (
        <>
          <span className="code-ai-inline-stale">{text.codeInlineStale}</span>
          <span className="code-ai-inline-spacer" />
          <button
            type="button"
            className="code-ai-inline-action"
            onClick={() => {
              setRefreshNonce((value) => value + 1)
              void previewInline(inlinePatchId)
            }}
          >
            <RotateCcw size={11} /> {text.codeInlineRefresh}
          </button>
          <button type="button" className="code-ai-inline-action" onClick={() => void openPanel()}>
            <FileDiff size={11} /> {text.codeAIReviewChanges}
          </button>
        </>
      )}
      {issue !== null && (
        <>
          <span className="code-ai-inline-stale">{issue.message}</span>
          <span className="code-ai-inline-spacer" />
          <button type="button" className="code-ai-inline-action" onClick={() => void openPanel()}>
            <FileDiff size={11} /> {text.codeAIReviewChanges}
          </button>
        </>
      )}
      <button
        type="button"
        className="code-icon-button"
        onClick={dismissInline}
        title={text.codeInlineDismiss}
        aria-label={text.codeInlineDismiss}
      >
        <X size={12} />
      </button>
    </div>
  )
}
