/**
 * Code patch review state (PRDIDE §7.3, §7.9, PHASE 10).
 *
 * A thin renderer store over the codepatch IPC namespace. It holds the list of
 * proposed patches, the preview (real before/after per file) for the one being
 * reviewed, and the open/closed state of the Changes overlay. It NEVER computes
 * a diff or touches a file itself — every before/after comes from main, every
 * accept/reject is an IPC call, and the store just reflects the result. That
 * keeps "what you see is what applies" honest (RULE A).
 */

import type {
  CodePatch,
  CodePatchApplyResult,
  CodePatchFileDiff,
  CodePatchHunk,
  CodePatchHunkReview,
  CodePatchHunkStatus,
  CodePatchIssue
} from '@openassist/shared-contracts'
import { create } from 'zustand'
import { opError } from '../errors/opError'
import { useCodeStore } from './code-store'
import { useEditorDraft } from './editor-draft'
import type { PatchStoreError } from './codeErrorModel'

// Keep the lightweight decision index in sync even when the Changes panel is closed.
type PatchDecision = Pick<CodePatch, 'status' | 'fileStatuses' | 'turnId'>
function decisions(patches: readonly CodePatch[]) {
  return new Map(patches.map(({ id, status, fileStatuses, turnId }) => [id, { status, fileStatuses, turnId }]))
}

interface PatchState {
  readonly decisions: ReadonlyMap<string, PatchDecision>
  readonly open: boolean
  readonly patches: readonly CodePatch[]
  /** The patch currently expanded for review, or null. */
  readonly activePatchId: string | null
  readonly files: readonly CodePatchFileDiff[]
  readonly issues: readonly CodePatchIssue[]
  readonly loading: boolean
  readonly applying: boolean
  /** The last failure, as a locale-free operation id + normalized cause (§31). The
   *  Changes view localizes it into the shared ErrorAnatomy card. */
  readonly error: PatchStoreError | null
  /** Count of proposed patches, for the top-bar badge; refreshed cheaply. */
  readonly pendingCount: number
  /**
   * The proposal whose real before/after is being previewed INSIDE the editor.
   * Separate from the Changes overlay: this is a transient visual layer, never
   * an editor group or a file write. `inlineFiles` still comes from MAIN's
   * codepatch.review response.
   */
  readonly inlinePatchId: string | null
  readonly inlineFiles: readonly CodePatchFileDiff[]
  readonly inlineIssues: readonly CodePatchIssue[]
  readonly inlineLoading: boolean
  /** MAIN-owned hunk identities and persisted decisions for the active file. */
  readonly inlineHunkReview: CodePatchHunkReview | null
  readonly hunkBusy: boolean

  readonly refreshCount: () => Promise<void>
  readonly previewInline: (patchId: string, reveal?: boolean) => Promise<void>
  readonly reviewInlineHunks: (patchId: string, path: string) => Promise<void>
  readonly setInlineHunk: (patchId: string, path: string, hunkId: string, status: CodePatchHunkStatus) => Promise<void>
  readonly applyInlineHunks: (patchId: string, path: string) => Promise<void>
  readonly dismissInline: () => void
  readonly resetInline: () => void
  readonly resetForWorkspace: () => void
  readonly openPanel: () => Promise<void>
  readonly closePanel: () => void
  readonly refresh: () => Promise<void>
  readonly review: (patchId: string) => Promise<void>
  readonly acceptAll: (patchId: string) => Promise<void>
  readonly acceptFile: (patchId: string, path: string) => Promise<void>
  readonly reject: (patchId: string) => Promise<void>
  readonly rejectFile: (patchId: string, path: string) => Promise<void>
  readonly undo: (patchId: string) => Promise<void>
  readonly dismissError: () => void
}

/** Apply is all-or-nothing in main (code-patch-service.apply): when it reports
 *  issues and wrote no path, the click did nothing — that must be surfaced, never
 *  silently refreshed as if it had succeeded. */
// The explorer watcher refreshes the tree, not the saved file hashes. Refresh
// every open target before enabling save/undo, including non-active files.
// reloadFile guards dirty models and discards results after workspace changes.
const refreshOpenTargets = async (paths: readonly string[]): Promise<void> => {
  const state = useCodeStore.getState()
  const open = new Set(state.openTabs)
  await Promise.all([...new Set(paths)].filter(path => open.has(path) && !state.dirty[path])
    .map(path => state.reloadFile(path)))
}

const nothingApplied = (result: CodePatchApplyResult): boolean =>
  result.appliedPaths.length === 0 && result.issues.length > 0

/**
 * "The AI changed a file → it comes to the front and the new lines glow green."
 * Runs after a REAL apply: opens the first written file in the editor (auto
 * reveal), arms the green write-flash over the applied hunks' new-line ranges
 * (whole-file pulse when the review had no hunk ranges, e.g. a created file),
 * and lands the cursor on the first written line. Purely presentational — a
 * failure here must never fail the apply itself, so every step is guarded.
 */
const celebrateApply = async (
  result: CodePatchApplyResult,
  files: ReadonlyArray<Pick<CodePatchFileDiff, 'path' | 'toPath'> & { readonly hunks?: readonly CodePatchHunk[] | undefined }>
): Promise<void> => {
  try {
    const path = result.appliedPaths[0]
    if (path === undefined) return
    const diff = files.find((row) => row.path === path || row.toPath === path)
    const ranges = (diff?.hunks ?? [])
      .filter((hunk) => hunk.status !== 'rejected' && hunk.newLines > 0)
      .map((hunk) => ({ start: Math.max(1, hunk.newStart), end: hunk.newStart + hunk.newLines - 1 }))
    const code = useCodeStore.getState()
    code.flashAiWrite(path, ranges)
    const firstLine = ranges.length > 0 ? ranges[0]!.start : 1
    await code.requestReveal(path, firstLine, 1)
  } catch {
    // The apply itself already succeeded; presentation must not raise errors.
  }
}

type ReviewChannel = 'panel' | 'count' | 'inline' | 'hunks' | 'mutation'
interface PatchRequest {
  wait: <T>(request: Promise<T>) => Promise<T>
  result: <T>(request: Promise<{ ok: true; data: T } | { ok: false; error: unknown }>) => Promise<T>
}
const emptyPatchState = {
  open: false, decisions: decisions([]), patches: [], activePatchId: null, files: [], issues: [], loading: false,
  applying: false, error: null, pendingCount: 0, inlinePatchId: null, inlineFiles: [],
  inlineIssues: [], inlineLoading: false, inlineHunkReview: null, hunkBusy: false
} satisfies Partial<PatchState>

export const usePatchStore = create<PatchState>((set, get) => {
  let epoch = 0
  const tickets: Record<ReviewChannel, number> = { panel: 0, count: 0, inline: 0, hunks: 0, mutation: 0 }
  const stale = Symbol('obsolete patch request')
  // Every continuation belongs to one workspace and one request. A reset or
  // newer selection invalidates it even if IPC resolves after the user leaves.
  const run = async (
    channel: ReviewChannel,
    op: 'list' | 'preview' | 'apply' | 'reject',
    work: (scope: PatchRequest) => Promise<void>,
    hunkMutation = false
  ): Promise<void> => {
    if (channel === 'mutation' && get().applying) return
    const ticket = ++tickets[channel]
    const generation = epoch
    const workspace = useCodeStore.getState().workspace?.path
    const current = (): boolean => generation === epoch && tickets[channel] === ticket && useCodeStore.getState().workspace?.path === workspace
    const wait = async <T,>(request: Promise<T>): Promise<T> => {
      const result = await request
      if (!current()) throw stale
      return result
    }
    const scope: PatchRequest = {
      wait,
      result: async (request) => {
        const result = await wait(request)
        if (!result.ok) throw result.error
        return result.data
      }
    }
    const busy = (value: boolean): void => {
      if (channel === 'panel') set({ loading: value })
      if (channel === 'inline') set({ inlineLoading: value })
      if (channel === 'hunks') set({ hunkBusy: value })
      if (channel === 'mutation') set({ applying: value, ...(hunkMutation ? { hunkBusy: value } : {}) })
    }
    if (channel === 'mutation') set({ error: null })
    busy(true)
    try { await work(scope) }
    catch (error) {
      if (error !== stale && current()) set({ error: opError(op, error) })
    } finally { if (current()) busy(false) }
  }
  const clearInline = (): void => {
    ++tickets.inline
    ++tickets.hunks
    set({ inlinePatchId: null, inlineFiles: [], inlineIssues: [], inlineLoading: false, inlineHunkReview: null, hunkBusy: false })
  }
  const pending = (patches: readonly CodePatch[]): number => patches.filter((patch) =>
    patch.status === 'proposed' || patch.status === 'partially-applied' || patch.status === 'conflicted').length
  const accept = (patchId: string, path?: string): Promise<void> => run('mutation', 'apply', async (scope) => {
    const files = get().files.filter((row) => path === undefined || row.path === path || row.toPath === path)
    const result = await scope.result(window.desktopApi.codepatch.apply({ patchId, ...(path === undefined ? {} : { onlyPaths: [path] }), dirtyPaths: Object.keys(useCodeStore.getState().dirty) }))
    if (result.status === 'conflicted') {
      set({ error: { op: 'conflict', path: path ?? null } })
      await scope.wait(get().review(patchId))
      return
    }
    if (nothingApplied(result)) {
      set({ error: { op: 'not-applied', issues: result.issues }, issues: result.issues })
      if (!result.issues.some((issue) => issue.code === 'dirty')) await scope.wait(get().review(patchId))
      return
    }
    await scope.wait(refreshOpenTargets(result.appliedPaths))
    await scope.wait(get().refresh())
    await scope.wait(celebrateApply(result, files))
    if (get().inlinePatchId === patchId) await scope.wait(get().previewInline(patchId))
  })
  return {
    ...emptyPatchState,
    resetForWorkspace: () => { ++epoch; set(emptyPatchState) },
    refreshCount: () => run('count', 'list', async (scope) => {
      const data = await scope.result(window.desktopApi.codepatch.list({ turnId: null, status: null, limit: 200 }))
      set({ decisions: decisions(data.patches), pendingCount: pending(data.patches) })
    }),
    previewInline: (patchId, reveal = false) => {
      clearInline()
      set({ inlinePatchId: patchId })
      return run('inline', 'preview', async (scope) => {
        const data = await scope.result(window.desktopApi.codepatch.review({ patchId }))
        const patch = get().patches.find((candidate) => candidate.id === patchId)
        const decided = new Set(Object.entries(patch?.fileStatuses ?? {}).filter(([, status]) => status === 'applied' || status === 'rejected').map(([path]) => path))
        const files = data.files.filter((file) => !decided.has(file.path))
        const issues = data.issues.filter((issue) => !decided.has(issue.path))
        if (files.length === 0 && issues.length === 0) clearInline()
        else {
          set({ inlineFiles: files, inlineIssues: issues })
          if (reveal) {
            const code = useCodeStore.getState()
            const editable = files.filter(file => !file.binary)
            const next = editable.find(file => file.path === code.activeTab) ?? editable[0]
            useEditorDraft.setState({ newPath: next?.change === 'create' ? next.path : null })
            if (next !== undefined && next.change !== 'create' && (code.activeTab !== next.path || code.focusedGroup !== 'primary')) {
              code.setFocusedGroup('primary')
              await scope.wait(code.requestReveal(next.path, Math.max(1, next.hunks?.[0]?.oldStart ?? 1), 1))
            }
          }
        }
      })
    },
    reviewInlineHunks: (patchId, path) => {
      if (get().inlinePatchId !== patchId) return Promise.resolve()
      set({ inlineHunkReview: null })
      return run('hunks', 'preview', async (scope) => {
        const data = await scope.result(window.desktopApi.codepatch.reviewHunks({ patchId, path }))
        set({ inlineHunkReview: data })
      })
    },
    setInlineHunk: (patchId, path, hunkId, status) => {
      const review = get().inlineHunkReview
      if (review?.patchId !== patchId || review.path !== path || get().hunkBusy) return Promise.resolve()
      ++tickets.hunks
      const inlineTicket = tickets.inline
      return run('mutation', 'apply', async (scope) => {
        const data = await scope.result(window.desktopApi.codepatch.setHunk({ patchId, path, hunkId, status }))
        if (tickets.inline === inlineTicket && get().inlineHunkReview?.path === path) set({ inlineHunkReview: data })
      }, true)
    },
    applyInlineHunks: (patchId, path) => {
      const review = get().inlineHunkReview
      if (review?.patchId !== patchId || review.path !== path || get().hunkBusy || review.hunks.some((hunk) => hunk.status === 'pending')) return Promise.resolve()
      const inlineTicket = tickets.inline
      return run('mutation', 'apply', async (scope) => {
        const data = await scope.result(window.desktopApi.codepatch.applyHunks({ patchId, path, dirtyPaths: Object.keys(useCodeStore.getState().dirty) }))
        if (data.issues.length > 0) {
          set({ error: { op: 'not-applied', issues: data.issues }, issues: data.issues })
          return
        }
        if (useCodeStore.getState().dirty[path] !== true) await scope.wait(useCodeStore.getState().reloadFile(path))
        await scope.wait(get().refresh())
        await scope.wait(celebrateApply(data, [{ path, toPath: null, hunks: review.hunks }]))
        if (tickets.inline === inlineTicket) clearInline()
      }, true)
    },
    dismissInline: clearInline,
    resetInline: clearInline,
    openPanel: async () => { clearInline(); set({ open: true }); await get().refresh() },
    closePanel: () => {
      ++tickets.panel
      const activePatchId = get().activePatchId
      set({ open: false, loading: false, activePatchId: null, files: [], issues: [] })
      if (activePatchId !== null) void get().previewInline(activePatchId)
    },
    refresh: () => {
      ++tickets.count
      return run('panel', 'list', async (scope) => {
        const data = await scope.result(window.desktopApi.codepatch.list({ turnId: null, status: null, limit: 50 }))
        set({ patches: data.patches, decisions: decisions(data.patches), pendingCount: pending(data.patches) })
        const active = get().activePatchId
        const selected = data.patches.find((patch) => patch.id === active)
        if (selected === undefined || get().files.length === 0) {
          const next = selected ?? data.patches.at(0)
          if (next !== undefined) await get().review(next.id)
          else set({ activePatchId: null, files: [], issues: [] })
        }
      })
    },
    review: (patchId) => {
      if (!get().patches.some((patch) => patch.id === patchId)) return Promise.resolve()
      set({ activePatchId: patchId, files: [], issues: [] })
      return run('panel', 'preview', async (scope) => {
        const data = await scope.result(window.desktopApi.codepatch.review({ patchId }))
        set({ files: data.files, issues: data.issues })
      })
    },
    acceptAll: (patchId) => accept(patchId),
    acceptFile: (patchId, path) => accept(patchId, path),
    reject: (patchId) => run('mutation', 'reject', async (scope) => {
      await scope.result(window.desktopApi.codepatch.reject({ patchId }))
      await scope.wait(get().refresh())
      if (get().inlinePatchId === patchId) clearInline()
    }),
    rejectFile: (patchId, path) => run('mutation', 'reject', async (scope) => {
      await scope.result(window.desktopApi.codepatch.rejectFile({ patchId, path }))
      await scope.wait(get().refresh())
      if (get().inlinePatchId === patchId) await scope.wait(get().previewInline(patchId))
    }),
    undo: (patchId) => run('mutation', 'apply', async (scope) => {
      const data = await scope.result(window.desktopApi.codepatch.undo({ patchId, dirtyPaths: Object.keys(useCodeStore.getState().dirty) }))
      if (data.restoredPaths.length) await scope.wait(refreshOpenTargets(data.restoredPaths))
      if (data.issues.length > 0) {
        set({ error: { op: 'not-applied', issues: data.issues }, issues: data.issues })
        if (!data.issues.some((issue) => issue.code === 'dirty')) await scope.wait(get().review(patchId))
        return
      }
      await scope.wait(get().refresh())
      if (get().activePatchId === patchId) await scope.wait(get().review(patchId))
      if (get().inlinePatchId === patchId) await scope.wait(get().previewInline(patchId))
    }),
    dismissError: () => set({ error: null })
  }
})

// Invalidate synchronously, including while the IDE view is unmounted. A→B→A
// must not revive a request from the first visit to A. Metadata refreshes for
// the same root do not cancel work or strand its loading indicator.
useCodeStore.subscribe((state, previous) => {
  if (state.workspace?.path !== previous.workspace?.path) usePatchStore.getState().resetForWorkspace()
})
