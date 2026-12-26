/**
 * Structured patch service (PRDIDE §7.3, §7.9, PHASE 10; Session G hardening).
 *
 * This is the validation pipeline the agent, AI editor actions and hand-authored
 * patches run through before anything reaches disk. Per op:
 *
 *   confine path → reject symlink/junction escapes → target exists (for edits) →
 *   base-version hash matches → compute new content → preview diff / apply.
 *
 * Session G adds:
 *  - `REPLACE_FILE` for full-file AI proposals;
 *  - per-file status and file-level reject/accept;
 *  - dirty-buffer refusal (the renderer supplies unsaved paths; main enforces it);
 *  - pre-write snapshots, rollback on any mid-sequence failure, and persisted
 *    undo backups;
 *  - workspace scoping: a patch can only be read/applied from the folder it was
 *    created in.
 *
 * A base-hash mismatch means the file changed since the patch was prepared, so
 * the affected files are marked `conflicted` and nothing is written — never a
 * blind overwrite (RULE C). Preview NEVER writes; apply is the only path that
 * touches disk and re-checks every hash first.
 */

import { createHash, randomUUID } from 'node:crypto'
import { checkProjectRules, readProjectRules } from './code-project-rules'
import { reviewDiff } from './code-review'
import { lstat, mkdir, readFile, realpath, rename, rm, stat, writeFile } from 'node:fs/promises'
import { basename, dirname, isAbsolute, join, relative, sep } from 'node:path'
import type { OpenAssistDatabase, CodePatchRow } from '@openassist/database'
import { resolveWorkspacePath, toWorkspaceRelative, WorkspacePathError } from '@openassist/tools'
import {
  applyInsertText,
  applyReplaceRange,
  applyReplaceSymbol,
  applyUnifiedDiff,
  countLineDelta,
  type ContentOpResult
} from '@openassist/computer-use'
import type {
  CodePatch,
  CodePatchApplyInput,
  CodePatchApplyResult,
  CodePatchFileDiff,
  CodePatchFileInput,
  CodePatchHunkApplyInput,
  CodePatchHunkDecisionInput,
  CodePatchHunkReview,
  CodePatchHunkReviewInput,
  CodePatchInput,
  CodePatchIssue,
  CodePatchList,
  CodePatchListInput,
  CodePatchOp,
  CodePatchPreview,
  CodePatchStatus,
  CodePatchUndoInput,
  CodePatchUndoResult,
  Workspace
} from '@openassist/shared-contracts'
import {
  codePatchApplyResultSchema,
  codePatchHunkReviewSchema,
  codePatchListSchema,
  codePatchPreviewSchema,
  codePatchSchema,
  codePatchUndoResultSchema
} from '@openassist/shared-contracts'
import { applyAcceptedHunks, computeHunks } from './code-hunk-diff'

export class CodePatchError extends Error {
  readonly code: string
  constructor(code: string, message: string) {
    super(message)
    this.name = 'CodePatchError'
    this.code = code
  }
}

export interface CodePatchServiceOptions {
  readonly database: OpenAssistDatabase
  readonly getWorkspace: () => Workspace | null
  /** Snapshot affected paths before the first disk write, when this patch belongs to a durable run. */
  readonly createCheckpoint?: (input: { readonly runId: string; readonly workspaceRoot: string; readonly paths: readonly string[] }) => Promise<string | null>
  /** Sends the OS recycle-bin trash for a DELETE_FILE op — reuses the app's shell.trashItem. */
  readonly trashItem: (absolutePath: string) => Promise<void>
  /** Notifies that files changed on disk so the tree/editor can refresh. */
  readonly onApplied: (paths: readonly string[]) => void
}

type FileStatus = 'proposed' | 'partially-applied' | 'applied' | 'rejected' | 'conflicted'

const CODE_MAX_READ_BYTES = 2 * 1024 * 1024
/** Total before/after text retained for rollback+undo; a patch beyond this is refused before writing. */
const MAX_BACKUP_BYTES = 4 * 1024 * 1024
const sha256 = (content: string | Buffer): string => createHash('sha256').update(content).digest('hex')

interface ResolvedOp {
  readonly op: CodePatchOp
  readonly index: number
  readonly absolutePath: string
  readonly absoluteToPath: string | null
  readonly relPath: string
  readonly relToPath: string | null
}

interface FileSnapshot {
  readonly absolutePath: string
  readonly relPath: string
  readonly existed: boolean
  readonly content: string
}

export class CodePatchService {
  readonly #options: CodePatchServiceOptions
  readonly #applying = new Set<string>()

  constructor(options: CodePatchServiceOptions) {
    this.#options = options
  }

  // ── Public API ──────────────────────────────────────────────────────────────

  async preview(input: CodePatchInput): Promise<CodePatchPreview> {
    const root = this.#requireRoot()
    const row = this.#proposalRow(input, root)
    const patch = this.#rowToPatch(row)
    if (patch.turnId !== null) await this.#checkRules(patch, root)
    this.#options.database.codePatches.insert(row)
    const { files, issues } = await this.#computePreview(patch)
    return codePatchPreviewSchema.parse({
      patchId: patch.id,
      files,
      issues,
      clean: issues.length === 0
    })
  }

  /**
   * Recompute an existing proposal's real before/after against CURRENT disk.
   *
   * Reviewing a proposal must never create another row: the previous `preview`
   * path re-persisted on every review, leaving duplicate proposals that shared
   * one visible card. This loads the stored ops/base hashes and runs the same
   * conflict-aware diff.
   */
  async reviewExisting(patchId: string): Promise<CodePatchPreview> {
    this.#requireRoot()
    const patch = this.#load(patchId)
    // Recompute EVERY proposed op against current disk, exactly as the original
    // preview did. The stored statuses may now be conflicted/rejected; showing
    // that state must not hide the very conflict that caused it.
    const reviewPatch: CodePatch = {
      ...patch,
      fileStatuses: Object.fromEntries(patch.ops.map((op) => [op.path, 'proposed' as const]))
    }
    const { files, issues } = await this.#computePreview(reviewPatch)
    return codePatchPreviewSchema.parse({
      patchId: patch.id,
      files,
      issues,
      clean: issues.length === 0
    })
  }

  /**
   * Hunk review is MAIN-owned and one file at a time. The captured original source
   * and hashes are persisted so later decisions are applied to the SAME base, never
   * to offsets trusted from the renderer or to a file edited after capture.
   */
  async reviewHunks(input: CodePatchHunkReviewInput): Promise<CodePatchHunkReview> {
    const patch = this.#load(input.patchId)
    const root = this.#requireRoot()
    const entry = this.#resolveOps(patch).find((candidate) => candidate.relPath === input.path)
    if (entry === undefined) throw new CodePatchError('E-PATCH-NOT-FOUND', 'That file is not part of this proposal.')
    const statuses = this.#statusMap(patch)
    if (statuses[input.path] !== 'proposed') {
      throw new CodePatchError('E-PATCH-HUNK-DECIDED', 'This file already has a decision; undo or regenerate the proposal.')
    }
    await this.#assertSafePaths(root, [entry])
    // A captured baseline is checked against the bytes that decisions were made
    // on BEFORE the patch engine re-diffs; this produces the specific stale error
    // instead of a generic "file unavailable".
    const existingBaseline = this.#options.database.codePatches.getHunkFile(patch.id, input.path)
    if (existingBaseline !== undefined) {
      const live = await this.#readRaw(entry.absolutePath)
      const liveHash = live === null || live.binary ? null : sha256(live.content)
      if (liveHash !== existingBaseline.currentHash) {
        throw new CodePatchError('E-PATCH-HUNK-STALE', 'The file changed after the hunk review was captured; regenerate the proposal.')
      }
    }
    const { files, issues } = await this.#computePreview(patch)
    const file = files.find((candidate) => candidate.path === input.path)
    if (file === undefined) {
      const issue = issues.find((candidate) => candidate.path === input.path)
      throw new CodePatchError('E-PATCH-HUNK', issue?.message ?? 'The real before/after for this file is unavailable.')
    }
    if (file.change !== 'modify' || file.binary) {
      throw new CodePatchError('E-PATCH-HUNK-UNSUPPORTED', 'Hunk-level approval is available for text modifications only.')
    }
    const current = await this.#readRaw(entry.absolutePath)
    if (current === null || current.binary) throw new CodePatchError('E-PATCH-HUNK', 'The file is missing or binary.')
    const beforeHash = sha256(file.before)
    const currentHash = sha256(current.content)
    const computed = computeHunks(patch.id, input.path, file.before, file.after)
    const stored = this.#options.database.codePatches.getHunkFile(patch.id, input.path)
    if (stored === undefined || stored.beforeHash !== beforeHash || stored.beforeContent !== file.before) {
      this.#options.database.codePatches.putHunkFile({
        patchId: patch.id,
        path: input.path,
        beforeHash,
        beforeContent: file.before,
        currentHash,
        updatedAt: Date.now()
      })
      this.#options.database.codePatches.deleteHunks(patch.id, input.path)
      for (const hunk of computed) {
        this.#options.database.codePatches.putHunk({
          patchId: patch.id,
          path: input.path,
          hunkId: hunk.id,
          oldStart: hunk.oldStart,
          oldLines: hunk.oldLines,
          newStart: hunk.newStart,
          newLines: hunk.newLines,
          status: 'pending',
          updatedAt: Date.now()
        })
      }
    } else if (stored.currentHash !== currentHash) {
      throw new CodePatchError('E-PATCH-HUNK-STALE', 'The file changed after the hunk review was captured; regenerate the proposal.')
    }
    const rows = this.#options.database.codePatches.listHunks(patch.id, input.path)
    const statusById = new Map(rows.map((row) => [row.hunkId, row.status]))
    return codePatchHunkReviewSchema.parse({
      patchId: patch.id,
      path: input.path,
      baseHash: beforeHash,
      currentHash,
      hunks: computed.map((hunk) => ({
        ...hunk,
        status: statusById.get(hunk.id) ?? 'pending'
      }))
    })
  }

  async setHunkDecision(input: CodePatchHunkDecisionInput): Promise<CodePatchHunkReview> {
    if (this.#applying.has(input.patchId)) throw new CodePatchError('E-PATCH-BUSY', 'This patch is already being changed.')
    this.#applying.add(input.patchId)
    try {
      const review = await this.reviewHunks({ patchId: input.patchId, path: input.path })
      const hunk = review.hunks.find((candidate) => candidate.id === input.hunkId)
      if (hunk === undefined) throw new CodePatchError('E-PATCH-HUNK-NOT-FOUND', 'That hunk no longer exists in this file.')
      this.#options.database.codePatches.putHunk({
        patchId: input.patchId,
        path: input.path,
        hunkId: hunk.id,
        oldStart: hunk.oldStart,
        oldLines: hunk.oldLines,
        newStart: hunk.newStart,
        newLines: hunk.newLines,
        status: input.status,
        updatedAt: Date.now()
      })
      return await this.reviewHunks({ patchId: input.patchId, path: input.path })
    } finally {
      this.#applying.delete(input.patchId)
    }
  }

  /**
   * Apply all hunk decisions in ONE atomic write against the captured base. A
   * pending hunk blocks the write instead of acquiring an implicit action.
   */
  async applyHunkDecisions(input: CodePatchHunkApplyInput): Promise<CodePatchApplyResult> {
    const patch = this.#load(input.patchId)
    if (this.#applying.has(patch.id)) throw new CodePatchError('E-PATCH-BUSY', 'This patch is already being applied.')
    this.#applying.add(patch.id)
    try {
      if (patch.turnId !== null) await this.#checkRules(patch, this.#patchRoot(patch), new Set([input.path]))
      const review = await this.reviewHunks({ patchId: patch.id, path: input.path })
      if (review.hunks.some((hunk) => hunk.status === 'pending')) {
        throw new CodePatchError('E-PATCH-HUNKS-PENDING', 'Decide every hunk before applying; pending hunks are never applied implicitly.')
      }
      if (input.dirtyPaths.includes(input.path)) {
        const issue: CodePatchIssue = { opIndex: -1, path: input.path, code: 'dirty', message: 'The editor has unsaved changes for this file.' }
        return codePatchApplyResultSchema.parse({ patchId: patch.id, status: patch.status, appliedPaths: [], issues: [issue], fileStatuses: patch.fileStatuses })
      }
      const entry = this.#resolveOps(patch).find((candidate) => candidate.relPath === input.path)
      if (entry === undefined) throw new CodePatchError('E-PATCH-NOT-FOUND', 'That file is not part of this proposal.')
      const { files } = await this.#computePreview(patch)
      const file = files.find((candidate) => candidate.path === input.path)
      const stored = this.#options.database.codePatches.getHunkFile(patch.id, input.path)
      if (file === undefined || stored === undefined) throw new CodePatchError('E-PATCH-HUNK', 'The hunk baseline is missing; review the proposal again.')
      const current = await this.#readRaw(entry.absolutePath)
      const currentHash = current === null || current.binary ? null : sha256(current.content)
      if (current === null || currentHash !== stored.currentHash) {
        throw new CodePatchError('E-PATCH-HUNK-STALE', 'The file changed since the hunk review; no partial change was written.')
      }
      const accepted = new Set(review.hunks.filter((hunk) => hunk.status === 'accepted').map((hunk) => hunk.id))
      const fileStatuses = this.#statusMap(patch)
      if (accepted.size === 0) {
        fileStatuses[input.path] = 'rejected'
        const status = this.#statusFrom(fileStatuses, this.#resolveOps(patch))
        this.#options.database.codePatches.setFileStatuses(patch.id, JSON.stringify(fileStatuses), status)
        return codePatchApplyResultSchema.parse({ patchId: patch.id, status, appliedPaths: [], issues: [], fileStatuses })
      }
      let next: string
      try {
        next = applyAcceptedHunks(stored.beforeContent, file.after, review.hunks, accepted)
      } catch (error) {
        throw new CodePatchError('E-PATCH-HUNK-STALE', error instanceof Error ? error.message : String(error))
      }
      const beforeSnapshot = current.content
      await this.#writeAtomic(entry.absolutePath, next)
      this.#options.database.codePatches.putBackup({
        patchId: patch.id,
        path: input.path,
        beforeExists: true,
        beforeContent: beforeSnapshot,
        afterHash: sha256(next),
        afterContent: next,
        afterExists: true,
        appliedAt: Date.now()
      })
      fileStatuses[input.path] = accepted.size === review.hunks.length ? 'applied' : 'partially-applied'
      const status = this.#statusFrom(fileStatuses, this.#resolveOps(patch))
      this.#options.database.codePatches.setFileStatuses(patch.id, JSON.stringify(fileStatuses), status)
      this.#options.database.codePatches.putHunkFile({
        ...stored,
        currentHash: sha256(next),
        updatedAt: Date.now()
      })
      this.#options.onApplied([input.path])
      return codePatchApplyResultSchema.parse({ patchId: patch.id, status, appliedPaths: [input.path], issues: [], fileStatuses })
    } finally {
      this.#applying.delete(patch.id)
    }
  }

  /**
   * Applies the proposed files (optionally a subset). Validation happens before
   * the first write; a per-op failure rolls every already-written path back and
   * throws, so a half-applied edit never lands.
   */
  async apply(input: CodePatchApplyInput): Promise<CodePatchApplyResult> {
    const root = this.#requireRoot()
    const patch = this.#load(input.patchId)
    if (patch.status === 'applied') {
      throw new CodePatchError('E-PATCH-ALREADY-APPLIED', 'This patch was already applied.')
    }
    if (patch.status === 'rejected') {
      throw new CodePatchError('E-PATCH-REJECTED', 'This patch was rejected. Reopen it by proposing the change again.')
    }
    if (this.#applying.has(patch.id)) {
      throw new CodePatchError('E-PATCH-BUSY', 'This patch is already being applied.')
    }
    this.#applying.add(patch.id)
    try {
      const fileStatuses = this.#statusMap(patch)
      const resolved = this.#resolveOps(patch)
      const only = input.onlyPaths === undefined ? null : new Set(input.onlyPaths)
      const selected = resolved.filter((entry) =>
        (fileStatuses[entry.relPath] ?? 'proposed') === 'proposed' &&
        (only === null || only.has(entry.relPath) || (entry.relToPath !== null && only.has(entry.relToPath)))
      )
      if (patch.turnId !== null && selected.length) {
        await this.#checkRules(patch, root, new Set(selected.map(entry => entry.relPath)))
      }
      if (selected.length === 0) {
        return codePatchApplyResultSchema.parse({
          patchId: patch.id,
          status: patch.status,
          appliedPaths: [],
          issues: [],
          fileStatuses
        })
      }

      const issues: CodePatchIssue[] = []
      const dirty = new Set(input.dirtyPaths)
      for (const entry of selected) {
        if (dirty.has(entry.relPath) || (entry.relToPath !== null && dirty.has(entry.relToPath))) {
          issues.push({
            opIndex: entry.index,
            path: entry.relPath,
            code: 'dirty',
            message: `${entry.relPath} has unsaved editor changes. Save or discard them before applying.`
          })
        }
      }
      if (issues.length > 0) {
        return codePatchApplyResultSchema.parse({ patchId: patch.id, status: patch.status, appliedPaths: [], issues, fileStatuses })
      }

      await this.#assertSafePaths(root, selected)
      for (const entry of selected) {
        const validation = await this.#validateForApply(entry, patch.baseHashes)
        if (validation !== null) issues.push(validation)
      }
      if (issues.length > 0) {
        let conflicted = false
        for (const issue of issues) {
          if (issue.code === 'conflict' || issue.code === 'symlink') {
            fileStatuses[issue.path] = 'conflicted'
            conflicted = true
          }
        }
        const status = conflicted ? 'conflicted' : patch.status
        this.#options.database.codePatches.setFileStatuses(patch.id, JSON.stringify(fileStatuses), status)
        return codePatchApplyResultSchema.parse({ patchId: patch.id, status, appliedPaths: [], issues, fileStatuses })
      }

      const snapshots = await this.#snapshotPaths(selected)
      const totalBackup = snapshots.reduce((sum, snapshot) => sum + snapshot.content.length, 0)
      if (totalBackup > MAX_BACKUP_BYTES) {
        throw new CodePatchError('E-PATCH-BACKUP-LIMIT', 'The affected files are too large to snapshot for rollback, so the patch was not applied.')
      }

      const touched = new Set<string>()
      try {
        for (const entry of selected) {
          for (const path of await this.#applyOp(entry)) touched.add(path)
        }
      } catch (error) {
        const rollbackIssues = await this.#rollback(snapshots)
        if (rollbackIssues.length > 0) {
          throw new CodePatchError(
            'E-PATCH-ROLLBACK-FAILED',
            `The patch failed and rollback was incomplete: ${rollbackIssues.map((issue) => `${issue.path}: ${issue.message}`).join('; ')}`
          )
        }
        throw new CodePatchError(
          'E-PATCH-ROLLBACK',
          `The patch failed and was rolled back: ${error instanceof Error ? error.message : String(error)}`
        )
      }

      const now = Date.now()
      for (const snapshot of snapshots) {
        const current = await this.#readRaw(snapshot.absolutePath)
        const afterExists = current !== null
        const afterContent = current !== null && !current.binary ? current.content : ''
        this.#options.database.codePatches.putBackup({
          patchId: patch.id,
          path: snapshot.relPath,
          beforeExists: snapshot.existed,
          beforeContent: snapshot.content,
          afterHash: sha256(afterContent),
          afterContent,
          afterExists,
          appliedAt: now
        })
      }

      for (const entry of selected) fileStatuses[entry.relPath] = 'applied'
      const status = this.#statusFrom(fileStatuses, resolved)
      this.#options.database.codePatches.setFileStatuses(patch.id, JSON.stringify(fileStatuses), status)
      const paths = [...touched]
      this.#options.onApplied(paths)
      return codePatchApplyResultSchema.parse({ patchId: patch.id, status, appliedPaths: paths, issues: [], fileStatuses })
    } finally {
      this.#applying.delete(patch.id)
    }
  }

  /** Reject the whole proposal; files already applied stay applied. */
  reject(patchId: string): CodePatch {
    if (this.#applying.has(patchId)) throw new CodePatchError('E-PATCH-BUSY', 'This patch is already being changed.')
    const patch = this.#load(patchId)
    if (patch.status === 'applied') {
      throw new CodePatchError('E-PATCH-ALREADY-APPLIED', 'An applied patch cannot be rejected.')
    }
    const fileStatuses = this.#statusMap(patch)
    for (const [path, status] of Object.entries(fileStatuses)) {
      if (status === 'proposed' || status === 'conflicted') fileStatuses[path] = 'rejected'
    }
    const status = this.#statusFrom(fileStatuses, this.#resolveOps(patch))
    this.#options.database.codePatches.setFileStatuses(patch.id, JSON.stringify(fileStatuses), status)
    return { ...patch, fileStatuses, status }
  }

  /** Reject ONE file, keeping the rest reviewable. */
  rejectFile(input: CodePatchFileInput): CodePatch {
    if (this.#applying.has(input.patchId)) throw new CodePatchError('E-PATCH-BUSY', 'This patch is already being changed.')
    const patch = this.#load(input.patchId)
    const resolved = this.#resolveOps(patch)
    if (!resolved.some((entry) => entry.relPath === input.path || entry.relToPath === input.path)) {
      throw new CodePatchError('E-PATCH-NOT-FOUND', 'That file is not part of this proposal.')
    }
    const fileStatuses = this.#statusMap(patch)
    if (fileStatuses[input.path] === 'applied') {
      throw new CodePatchError('E-PATCH-ALREADY-APPLIED', 'An applied file cannot be rejected; undo the patch instead.')
    }
    fileStatuses[input.path] = 'rejected'
    const status = this.#statusFrom(fileStatuses, resolved)
    this.#options.database.codePatches.setFileStatuses(patch.id, JSON.stringify(fileStatuses), status)
    return { ...patch, fileStatuses, status }
  }

  /**
   * Restore every applied file from its pre-write backup. Every current file is
   * hash-checked against what the apply wrote BEFORE the first restore; if any
   * file changed since, nothing is restored.
   */
  async undo(input: CodePatchUndoInput): Promise<CodePatchUndoResult> {
    const root = this.#requireRoot()
    const patch = this.#load(input.patchId)
    if (this.#applying.has(patch.id)) throw new CodePatchError('E-PATCH-BUSY', 'This patch is already being applied.')
    this.#applying.add(patch.id)
    try {
      const fileStatuses = this.#statusMap(patch)
      const backups = this.#options.database.codePatches.listBackups(patch.id)
      // Every backup belongs to a selected (applied) file, including rename destinations.
      const applied = [...backups]
      if (applied.length === 0) {
        throw new CodePatchError('E-PATCH-NOT-APPLIED', 'No applied files to undo.')
      }
      const issues: CodePatchIssue[] = []
      const dirty = new Set(input.dirtyPaths ?? [])
      const snapshots: FileSnapshot[] = []
      for (const backup of applied) {
        if (dirty.has(backup.path)) {
          issues.push({ opIndex: -1, path: backup.path, code: 'dirty', message: `${backup.path} has unsaved changes; save or discard them before undo.` })
          continue
        }
        const absolute = this.#confine(root, backup.path)
        await this.#assertSafePaths(root, [{ index: -1, relPath: backup.path, relToPath: null, absolutePath: absolute, absoluteToPath: null, op: { op: 'DELETE_FILE', path: backup.path } }])
        const current = await this.#readRaw(absolute)
        const currentHash = current === null ? null : current.binary ? null : sha256(current.content)
        snapshots.push({ absolutePath: absolute, relPath: backup.path, existed: current !== null, content: current?.content ?? '' })
        if ((backup.afterExists && currentHash !== backup.afterHash) || (!backup.afterExists && current !== null)) {
          issues.push({
            opIndex: -1,
            path: backup.path,
            code: 'conflict',
            message: `${backup.path} changed since it was applied; undo was refused.`
          })
        }
      }
      if (issues.length > 0) {
        return codePatchUndoResultSchema.parse({ patchId: patch.id, status: patch.status, restoredPaths: [], issues })
      }

      const restored: string[] = []
      try {
        for (const backup of applied) {
          const absolute = this.#confine(root, backup.path)
          if (backup.beforeExists) await this.#writeAtomic(absolute, backup.beforeContent)
          else await rm(absolute, { force: true })
          restored.push(backup.path)
        }
      } catch (error) {
        const rollbackIssues = await this.#rollback(snapshots)
        if (rollbackIssues.length > 0) {
          throw new CodePatchError('E-PATCH-ROLLBACK-FAILED', `Undo failed and rollback needs attention: ${rollbackIssues.map((issue) => `${issue.path}: ${issue.message}`).join('; ')}`)
        }
        throw new CodePatchError('E-PATCH-ROLLBACK', `Undo failed; all files were restored to their applied state. ${error instanceof Error ? error.message : String(error)}`)
      }
      // Keep recovery data and decisions intact until every file is restored.
      for (const backup of applied) {
        fileStatuses[backup.path] = 'proposed'
        this.#options.database.codePatches.deleteHunks(patch.id, backup.path)
        this.#options.database.codePatches.deleteHunkFile(patch.id, backup.path)
      }
      const status = this.#statusFrom(fileStatuses, this.#resolveOps(patch))
      this.#options.database.codePatches.setFileStatuses(patch.id, JSON.stringify(fileStatuses), status)
      this.#options.database.codePatches.setStatus(patch.id, status, null)
      this.#options.database.codePatches.deleteBackups(patch.id)
      this.#options.onApplied(restored)
      return codePatchUndoResultSchema.parse({ patchId: patch.id, status, restoredPaths: restored, issues: [] })
    } finally {
      this.#applying.delete(patch.id)
    }
  }

  list(input: CodePatchListInput): CodePatchList {
    const root = this.#requireRoot()
    const rows = this.#options.database.codePatches.list({
      turnId: input.turnId,
      status: input.status,
      workspacePath: root,
      limit: input.limit
    })
    return codePatchListSchema.parse({ patches: rows.map((row) => this.#rowToPatch(row)) })
  }

  get(patchId: string): CodePatch {
    return this.#load(patchId)
  }

  // ── Preview computation ───────────────────────────────────────────────────

  async #computePreview(patch: CodePatch): Promise<{ files: CodePatchFileDiff[]; issues: CodePatchIssue[] }> {
    const files: CodePatchFileDiff[] = []
    const issues: CodePatchIssue[] = []
    const workingContent = new Map<string, string>()
    const fileStatuses = this.#statusMap(patch)
    const resolved = this.#resolveOps(patch)
    const root = this.#patchRoot(patch)

    for (const entry of resolved) {
      if ((fileStatuses[entry.relPath] ?? 'proposed') !== 'proposed') continue
      try {
        await this.#assertSafePaths(root, [entry])
      } catch (error) {
        if (error instanceof CodePatchError && (error.code === 'E-PATCH-SYMLINK' || error.code === 'E-PATCH-OUTSIDE')) {
          issues.push({ opIndex: entry.index, path: entry.relPath, code: error.code === 'E-PATCH-SYMLINK' ? 'symlink' : 'confine', message: error.message })
          continue
        }
        throw error
      }
      const result = await this.#previewOp(entry, patch.baseHashes, workingContent)
      if ('issue' in result) {
        issues.push(result.issue)
        continue
      }
      const review = reviewDiff(result.file)
      files.push(review.length ? { ...result.file, review } : result.file)
    }
    return { files, issues }
  }

  async #previewOp(
    entry: ResolvedOp,
    baseHashes: Record<string, string>,
    working: Map<string, string>
  ): Promise<{ file: CodePatchFileDiff } | { issue: CodePatchIssue }> {
    const { op, index, relPath } = entry
    const issue = (code: CodePatchIssue['code'], message: string): { issue: CodePatchIssue } =>
      ({ issue: { opIndex: index, path: relPath, code, message } })

    if (op.op === 'CREATE_FILE') {
      const exists = await stat(entry.absolutePath).catch(() => null)
      if (exists !== null) return issue('already-exists', 'A file already exists at that path.')
      working.set(relPath, op.content)
      return { file: this.#diffFor(relPath, null, 'create', '', op.content, false) }
    }

    if (op.op === 'REPLACE_FILE') {
      const read = await this.#readText(entry.absolutePath)
      if (read === null) return issue('missing-target', 'The file to replace does not exist.')
      if (read.binary) return issue('binary', 'The file looks binary and cannot be patched as text.')
      const conflict = this.#hashIssue(relPath, read.content, baseHashes, index)
      if (conflict !== null) return issue('conflict', conflict.message)
      working.set(relPath, op.content)
      return { file: this.#diffFor(relPath, null, 'modify', read.content, op.content, false) }
    }

    if (op.op === 'DELETE_FILE') {
      const read = await this.#readText(entry.absolutePath)
      if (read === null) return issue('missing-target', 'The file to delete does not exist.')
      if (read.binary) return issue('binary', 'Binary files cannot be deleted through a text proposal.')
      const conflict = this.#hashIssue(relPath, read.content, baseHashes, index)
      if (conflict !== null) return issue('conflict', conflict.message)
      return { file: this.#diffFor(relPath, null, 'delete', read.content, '', false) }
    }

    if (op.op === 'RENAME_FILE' || op.op === 'MOVE_FILE') {
      const read = await this.#readText(entry.absolutePath)
      if (read === null) return issue('missing-target', 'The file to rename/move does not exist.')
      const dest = await stat(entry.absoluteToPath ?? '').catch(() => null)
      if (dest !== null) return issue('already-exists', 'The destination path already exists.')
      if (!read.binary) {
        const conflict = this.#hashIssue(relPath, read.content, baseHashes, index)
        if (conflict !== null) return issue('conflict', conflict.message)
      }
      return { file: this.#diffFor(relPath, entry.relToPath, 'rename', read.content, read.content, read.binary) }
    }

    const before = working.get(relPath) ?? (await this.#loadForEdit(entry, baseHashes))
    if (typeof before !== 'string') return { issue: before }
    const transformed = this.#transform(op, before)
    if (!transformed.ok) {
      const map: Record<string, CodePatchIssue['code']> = {
        'anchor-not-found': 'anchor-not-found',
        'ambiguous-symbol': 'ambiguous-symbol',
        'diff-parse': 'diff-parse',
        'diff-context': 'diff-context',
        range: 'anchor-not-found'
      }
      return issue(map[transformed.code] ?? 'diff-context', transformed.message)
    }
    working.set(relPath, transformed.content)
    return { file: this.#diffFor(relPath, null, 'modify', before, transformed.content, false) }
  }

  async #loadForEdit(entry: ResolvedOp, baseHashes: Record<string, string>): Promise<string | CodePatchIssue> {
    const read = await this.#readText(entry.absolutePath)
    if (read === null) return { opIndex: entry.index, path: entry.relPath, code: 'missing-target', message: 'The file to edit does not exist.' }
    if (read.binary) return { opIndex: entry.index, path: entry.relPath, code: 'binary', message: 'The file looks binary and cannot be patched as text.' }
    const conflict = this.#hashIssue(entry.relPath, read.content, baseHashes, entry.index)
    if (conflict !== null) return conflict
    return read.content
  }

  #transform(op: CodePatchOp, before: string): ContentOpResult {
    switch (op.op) {
      case 'REPLACE_FILE': return { ok: true, content: op.content }
      case 'REPLACE_RANGE': return applyReplaceRange(before, op.start, op.end, op.text)
      case 'INSERT_TEXT': return applyInsertText(before, op.at, op.text)
      case 'REPLACE_SYMBOL': return applyReplaceSymbol(before, op.symbol, op.newText)
      case 'PATCH_FILE': return applyUnifiedDiff(before, op.diff)
      default: return { ok: false, code: 'diff-context', message: 'Not a content op.' }
    }
  }

  #diffFor(
    path: string,
    toPath: string | null,
    change: CodePatchFileDiff['change'],
    before: string,
    after: string,
    binary: boolean
  ): CodePatchFileDiff {
    const delta = binary ? { added: 0, removed: 0 } : countLineDelta(before, after)
    return { path, toPath, change, before, after, binary, addedLines: delta.added, removedLines: delta.removed }
  }

  // ── Apply ─────────────────────────────────────────────────────────────────

  async #validateForApply(entry: ResolvedOp, baseHashes: Record<string, string>): Promise<CodePatchIssue | null> {
    const { op, index, relPath } = entry
    if (op.op === 'CREATE_FILE') {
      const exists = await stat(entry.absolutePath).catch(() => null)
      return exists === null ? null : { opIndex: index, path: relPath, code: 'already-exists', message: 'A file already exists at that path.' }
    }
    if (op.op === 'RENAME_FILE' || op.op === 'MOVE_FILE') {
      const src = await stat(entry.absolutePath).catch(() => null)
      if (src === null) return { opIndex: index, path: relPath, code: 'missing-target', message: 'The file to rename/move does not exist.' }
      const dest = await stat(entry.absoluteToPath ?? '').catch(() => null)
      if (dest !== null) return { opIndex: index, path: relPath, code: 'already-exists', message: 'The destination path already exists.' }
      const read = await this.#readText(entry.absolutePath)
      if (read !== null && !read.binary) {
        const conflict = this.#hashIssue(relPath, read.content, baseHashes, index)
        if (conflict !== null) return conflict
      }
      return null
    }
    const read = await this.#readText(entry.absolutePath)
    if (read === null) return { opIndex: index, path: relPath, code: 'missing-target', message: 'The target file does not exist.' }
    if (read.binary) return { opIndex: index, path: relPath, code: 'binary', message: 'Binary files cannot be patched as text.' }
    return this.#hashIssue(relPath, read.content, baseHashes, index)
  }

  async #applyOp(entry: ResolvedOp): Promise<string[]> {
    const { op } = entry
    if (op.op === 'CREATE_FILE') {
      await mkdir(dirname(entry.absolutePath), { recursive: true })
      await writeFile(entry.absolutePath, op.content, { encoding: 'utf8', flag: 'wx' })
      return [entry.relPath]
    }
    if (op.op === 'REPLACE_FILE') {
      await this.#writeAtomic(entry.absolutePath, op.content)
      return [entry.relPath]
    }
    if (op.op === 'DELETE_FILE') {
      await this.#options.trashItem(entry.absolutePath)
      return [entry.relPath]
    }
    if (op.op === 'RENAME_FILE' || op.op === 'MOVE_FILE') {
      const dest = entry.absoluteToPath ?? entry.absolutePath
      await mkdir(dirname(dest), { recursive: true })
      await rename(entry.absolutePath, dest)
      return [entry.relPath, entry.relToPath ?? entry.relPath]
    }
    const read = await this.#readText(entry.absolutePath)
    if (read === null || read.binary) {
      throw new CodePatchError('E-PATCH-APPLY', 'The file vanished or became binary during apply.')
    }
    const transformed = this.#transform(op, read.content)
    if (!transformed.ok) throw new CodePatchError('E-PATCH-APPLY', transformed.message)
    await this.#writeAtomic(entry.absolutePath, transformed.content)
    return [entry.relPath]
  }

  async #snapshotPaths(entries: readonly ResolvedOp[]): Promise<FileSnapshot[]> {
    const unique = new Map<string, string>()
    for (const entry of entries) {
      unique.set(entry.relPath, entry.absolutePath)
      if (entry.relToPath !== null && entry.absoluteToPath !== null) unique.set(entry.relToPath, entry.absoluteToPath)
    }
    const snapshots: FileSnapshot[] = []
    for (const [relPath, absolutePath] of unique) {
      const read = await this.#readRaw(absolutePath)
      if (read !== null && read.binary) {
        throw new CodePatchError('E-PATCH-BINARY', `${relPath} is binary and cannot be snapshotted for rollback.`)
      }
      snapshots.push({
        absolutePath,
        relPath,
        existed: read !== null,
        content: read?.content ?? ''
      })
    }
    return snapshots
  }

  async #rollback(snapshots: readonly FileSnapshot[]): Promise<CodePatchIssue[]> {
    const issues: CodePatchIssue[] = []
    for (const snapshot of [...snapshots].reverse()) {
      try {
        if (snapshot.existed) await this.#writeAtomic(snapshot.absolutePath, snapshot.content)
        else await rm(snapshot.absolutePath, { force: true })
      } catch (error) {
        issues.push({
          opIndex: -1,
          path: snapshot.relPath,
          code: 'conflict',
          message: `Rollback failed: ${error instanceof Error ? error.message : String(error)}`
        })
      }
    }
    return issues
  }

  // ── Helpers ─────────────────────────────────────────────────────────────────

  #statusMap(patch: CodePatch): Record<string, FileStatus> {
    const statuses: Record<string, FileStatus> = {}
    for (const op of patch.ops) statuses[op.path] = 'proposed'
    for (const [path, status] of Object.entries(patch.fileStatuses)) statuses[path] = status
    return statuses
  }

  #statusFrom(fileStatuses: Record<string, FileStatus>, resolved: readonly ResolvedOp[]): CodePatchStatus {
    const values = [...new Set(resolved.map((entry) => fileStatuses[entry.relPath] ?? 'proposed'))]
    const applied = values.filter((value) => value === 'applied').length
    const partial = values.filter((value) => value === 'partially-applied').length
    const proposed = values.filter((value) => value === 'proposed').length
    const rejected = values.filter((value) => value === 'rejected').length
    const conflicted = values.filter((value) => value === 'conflicted').length
    if (conflicted > 0 && applied === 0 && partial === 0) return 'conflicted'
    if (applied > 0 || partial > 0) {
      return proposed === 0 && rejected === 0 && conflicted === 0 && partial === 0 ? 'applied' : 'partially-applied'
    }
    if (rejected > 0 && proposed === 0) return 'rejected'
    return 'proposed'
  }

  #hashIssue(relPath: string, content: string, baseHashes: Record<string, string>, index: number): CodePatchIssue | null {
    const expected = baseHashes[relPath]
    if (expected === undefined) return null
    if (sha256(content) === expected) return null
    return {
      opIndex: index,
      path: relPath,
      code: 'conflict',
      message: `${relPath} changed on disk since the patch was prepared.`
    }
  }

  async #readRaw(absolutePath: string): Promise<{ content: string; binary: boolean } | null> {
    const fileStat = await stat(absolutePath).catch(() => null)
    if (fileStat === null || !fileStat.isFile()) return null
    if (fileStat.size > CODE_MAX_READ_BYTES) return { content: '', binary: true }
    const buffer = await readFile(absolutePath).catch(() => null)
    if (buffer === null) return null
    if (buffer.subarray(0, 8_000).includes(0)) return { content: '', binary: true }
    return { content: buffer.toString('utf8'), binary: false }
  }

  async #readText(absolutePath: string): Promise<{ content: string; binary: boolean } | null> {
    return await this.#readRaw(absolutePath)
  }

  #patchRoot(patch: CodePatch): string {
    const row = this.#options.database.codePatches.get(patch.id)
    if (row === null) throw new CodePatchError('E-PATCH-NOT-FOUND', 'No patch with that id exists.')
    return row.workspacePath
  }

  #resolveOps(patch: CodePatch, root = this.#patchRoot(patch)): ResolvedOp[] {
    // Async work may outlive a workspace switch. Entry points validate the
    // active workspace; every subsequent path stays bound to the persisted one.
    return patch.ops.map((op, index) => {
      const absolutePath = this.#confine(root, op.path)
      let relToPath: string | null = null
      let absoluteToPath: string | null = null
      if (op.op === 'RENAME_FILE') {
        absoluteToPath = this.#confine(root, join(dirname(op.path), op.newName).split(/[\\/]/).join('/'))
        relToPath = toWorkspaceRelative(root, absoluteToPath)
      } else if (op.op === 'MOVE_FILE') {
        absoluteToPath = this.#confine(root, op.toPath)
        relToPath = toWorkspaceRelative(root, absoluteToPath)
      }
      return { op, index, absolutePath, absoluteToPath, relPath: op.path, relToPath }
    })
  }

  /**
   * Refuse symlink/junction components and a realpath outside the workspace
   * BEFORE any read/write. `resolveWorkspacePath` only rejects lexical escapes.
   */
  async #assertSafePaths(root: string, entries: readonly ResolvedOp[]): Promise<void> {
    const realRoot = await realpath(root)
    const absolutePaths = new Set<string>()
    for (const entry of entries) {
      absolutePaths.add(entry.absolutePath)
      if (entry.absoluteToPath !== null) absolutePaths.add(entry.absoluteToPath)
    }
    for (const absolute of absolutePaths) {
      const inside = relative(root, absolute)
      if (inside.length === 0 || inside.startsWith('..') || isAbsolute(inside)) {
        throw new CodePatchError('E-PATCH-OUTSIDE', 'The path resolves outside the workspace.')
      }
      let current = root
      for (const part of inside.split(sep)) {
        current = join(current, part)
        const entryStat = await lstat(current).catch(() => null)
        if (entryStat === null) break
        if (entryStat.isSymbolicLink()) {
          throw new CodePatchError('E-PATCH-SYMLINK', `${toWorkspaceRelative(root, current)} is a symlink and cannot be patched.`)
        }
        const real = await realpath(current)
        if (real !== realRoot && !real.startsWith(`${realRoot}${sep}`)) {
          throw new CodePatchError('E-PATCH-OUTSIDE', 'The path resolves outside the workspace.')
        }
      }
    }
  }

  async #writeAtomic(absolutePath: string, content: string): Promise<void> {
    await mkdir(dirname(absolutePath), { recursive: true })
    const temp = join(dirname(absolutePath), `.${basename(absolutePath)}.sxclaw-${randomUUID()}.tmp`)
    try {
      await writeFile(temp, content, { encoding: 'utf8', flag: 'wx' })
      await rename(temp, absolutePath)
    } catch (error) {
      await rm(temp, { force: true }).catch(() => undefined)
      throw error
    }
  }

  async #checkRules(patch: CodePatch, root: string, selected?: ReadonlySet<string>) {
    const targets = this.#resolveOps(patch, root).filter(entry =>
      !selected || selected.has(entry.relPath) || patch.fileStatuses[entry.relPath] === 'applied'
    ).map(entry => ({
      path: toWorkspaceRelative(root, entry.absolutePath),
      to: entry.relToPath, remove: entry.op.op === 'DELETE_FILE'
    }))
    try {
      checkProjectRules(await readProjectRules(root), targets)
    } catch (error) {
      throw new CodePatchError('E-PATCH-RULES', error instanceof Error ? error.message : 'Cannot validate project rules.')
    }
    if (this.#requireRoot() !== root) throw new CodePatchError('E-PATCH-WORKSPACE', 'Workspace changed while checking rules.')
  }

  #proposalRow(input: CodePatchInput, root: string): CodePatchRow {
    const fileStatuses: Record<string, FileStatus> = {}
    for (const op of input.ops) fileStatuses[op.path] = 'proposed'
    const row: CodePatchRow = {
      id: randomUUID(),
      turnId: input.turnId,
      sessionId: input.sessionId,
      opsJson: JSON.stringify(input.ops),
      baseHashesJson: JSON.stringify(input.baseHashes),
      status: 'proposed',
      workspacePath: root,
      fileStatusesJson: JSON.stringify(fileStatuses),
      createdAt: Date.now(),
      appliedAt: null
    }
    return row
  }

  #load(patchId: string): CodePatch {
    const row = this.#options.database.codePatches.get(patchId)
    if (row === null) throw new CodePatchError('E-PATCH-NOT-FOUND', 'No patch with that id exists.')
    if (row.workspacePath !== this.#requireRoot()) {
      throw new CodePatchError('E-PATCH-OTHER-WORKSPACE', 'That proposal belongs to a different workspace.')
    }
    return this.#rowToPatch(row)
  }

  #rowToPatch(row: CodePatchRow): CodePatch {
    const patch = codePatchSchema.parse({
      id: row.id,
      turnId: row.turnId,
      sessionId: row.sessionId,
      ops: JSON.parse(row.opsJson),
      baseHashes: JSON.parse(row.baseHashesJson),
      status: row.status,
      fileStatuses: JSON.parse(row.fileStatusesJson),
      createdAt: row.createdAt,
      appliedAt: row.appliedAt
    })
    return patch
  }

  #requireRoot(): string {
    const workspace = this.#options.getWorkspace()
    if (workspace === null) throw new CodePatchError('E-PATCH-NO-WORKSPACE', 'No workspace folder is open.')
    return workspace.path
  }

  #confine(root: string, relativePath: string): string {
    try {
      return resolveWorkspacePath(root, relativePath)
    } catch (error) {
      if (error instanceof WorkspacePathError) {
        throw new CodePatchError(error.code === 'OUTSIDE_WORKSPACE' ? 'E-PATCH-OUTSIDE' : 'E-PATCH-INVALID-PATH', error.message)
      }
      throw error
    }
  }
}
