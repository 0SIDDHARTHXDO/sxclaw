import { createHash, randomUUID } from 'node:crypto'
import { mkdir, readdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises'
import { isAbsolute, join } from 'node:path'
import type { OpenAssistDatabase } from '@openassist/database'
import type { CheckpointRecord, CheckpointReview, CheckpointReviewFile } from '@openassist/shared-contracts'
import { resolveWorkspacePath } from '@openassist/tools'
import { ledgerWorkspaceId } from './run-ledger'
import { planCheckpointGc, type BlobEntry, type GcPlan } from './checkpoint-retention'

const hashBytes = (bytes: Buffer): string => createHash('sha256').update(bytes).digest('hex')
const isMissing = (error: unknown): boolean => typeof error === 'object' && error !== null && 'code' in error && error.code === 'ENOENT'
const HASH_PATTERN = /^[a-f0-9]{64}$/
const REVIEW_TTL_MS = 5 * 60 * 1000
const MAX_REVIEWS = 256
/** §17.4 defaults: keep checkpoint blobs for 14 days and cap the CAS at 2 GB. */
const RETENTION_MAX_AGE_MS = 14 * 24 * 60 * 60 * 1000
const RETENTION_MAX_BYTES = 2 * 1024 * 1024 * 1024

type CheckpointFile = {
  readonly path: string
  readonly blobHash: string
  readonly existed: boolean
}
type StoredCheckpoint = {
  readonly id: string
  readonly runId: string
  readonly createdAt: number
  readonly files: readonly CheckpointFile[]
}

type ReviewState = {
  readonly review: CheckpointReview
  readonly workspaceRoot: string
}

const checkpointError = (message: string): Error => new Error(message)

/**
 * Content-addressed file snapshots for real agent writes. The store owns only
 * files under its configured app-data directory; workspace paths are resolved
 * and checked before every read/write. Metadata is kept in the Run Ledger so a
 * restart can still find the exact bytes needed for a revert.
 *
 * Reviews are deliberately process-local and short-lived. A review token is
 * not a capability to read bytes: it binds the workspace, run, checkpoint,
 * selected paths, and the current hashes observed during review.
 */
export class CheckpointStore {
  readonly #database: OpenAssistDatabase
  readonly #blobsRoot: string
  readonly #reviews = new Map<string, ReviewState>()
  #restoring = false

  constructor(database: OpenAssistDatabase, blobsRoot: string) {
    this.#database = database
    this.#blobsRoot = blobsRoot
  }

  async snapshot(input: {
    readonly runId: string
    readonly workspaceRoot: string
    readonly paths: readonly string[]
  }): Promise<CheckpointRecord | null> {
    const run = this.#database.runs.getRun(input.runId)?.run
    if (run === undefined) return null
    if (run.workspaceId !== ledgerWorkspaceId(input.workspaceRoot)) throw checkpointError('The checkpoint workspace does not match its run.')
    const paths = [...new Set(input.paths)]
    if (paths.length > 10_000) throw checkpointError('A checkpoint cannot contain more than 10,000 files.')
    for (const path of paths) this.#validatePath(input.workspaceRoot, path)

    const files: { path: string; blobHash: string; existed: boolean }[] = []
    for (const path of paths) {
      const absolute = resolveWorkspacePath(input.workspaceRoot, path)
      let bytes: Buffer | null
      try {
        bytes = await readFile(absolute)
      } catch (error) {
        if (isMissing(error)) bytes = null
        else throw error
      }
      if (bytes === null) {
        files.push({ path, blobHash: 'missing', existed: false })
        continue
      }
      const blobHash = hashBytes(bytes)
      await this.#writeBlob(blobHash, bytes)
      files.push({ path, blobHash, existed: true })
    }
    const record = this.#database.runs.createCheckpoint({
      id: randomUUID(),
      runId: input.runId,
      files
    })
    this.#database.runs.appendEvent({
      runId: input.runId,
      type: 'checkpoint.created',
      checkpointId: record.id,
      payload: { fileCount: files.length }
    })
    return {
      id: record.id,
      runId: record.runId,
      createdAt: record.createdAt,
      files: record.files.map((file) => ({ ...file }))
    }
  }

  async review(input: {
    readonly runId: string
    readonly checkpointId: string
    readonly workspaceRoot: string
    readonly paths?: readonly string[]
  }): Promise<CheckpointReview> {
    const checkpoint = this.#getValidatedCheckpoint(input.runId, input.checkpointId, input.workspaceRoot)
    const paths = this.#selectPaths(checkpoint.files, input.paths)
    const files: CheckpointReviewFile[] = []
    for (const file of paths.map((path) => checkpoint.files.find((candidate) => candidate.path === path)!)) {
      const absolute = resolveWorkspacePath(input.workspaceRoot, file.path)
      const current = await this.#currentMetadata(absolute, file.path)
      this.#validateRestoreMetadata(file)
      files.push({
        path: file.path,
        currentExists: current.exists,
        currentHash: current.hash,
        restoreExists: file.existed,
        restoreHash: file.existed ? file.blobHash : null
      })
    }

    this.#pruneReviews()
    const review: CheckpointReview = {
      runId: input.runId,
      checkpointId: input.checkpointId,
      reviewToken: randomUUID(),
      expiresAt: Date.now() + REVIEW_TTL_MS,
      files
    }
    this.#reviews.set(review.reviewToken, { review, workspaceRoot: input.workspaceRoot })
    while (this.#reviews.size > MAX_REVIEWS) {
      const oldest = this.#reviews.keys().next().value
      if (oldest === undefined) break
      this.#reviews.delete(oldest)
    }
    return review
  }

  async revert(input: {
    readonly runId: string
    readonly checkpointId: string
    readonly workspaceRoot: string
    readonly reviewToken: string
    readonly paths: readonly string[]
  }): Promise<readonly string[]> {
    if (this.#restoring) throw checkpointError('Another checkpoint restore is in progress. Wait for it to finish, then review again.')
    this.#restoring = true
    try { return await this.#applyReview(input) }
    finally { this.#restoring = false }
  }

  async #applyReview(input: {
    readonly runId: string
    readonly checkpointId: string
    readonly workspaceRoot: string
    readonly reviewToken: string
    readonly paths: readonly string[]
  }): Promise<readonly string[]> {
    const state = this.#reviews.get(input.reviewToken)
    if (state === undefined || state.review.expiresAt <= Date.now()) {
      this.#reviews.delete(input.reviewToken)
      throw checkpointError('The checkpoint review is missing or expired. Review the checkpoint again.')
    }
    if (state.workspaceRoot !== input.workspaceRoot || state.review.runId !== input.runId || state.review.checkpointId !== input.checkpointId) {
      throw checkpointError('The checkpoint review does not match this workspace, run, or checkpoint.')
    }
    const reviewedPaths = state.review.files.map((file) => file.path)
    if (!this.#samePathSelection(reviewedPaths, input.paths)) {
      throw checkpointError('The selected checkpoint paths do not exactly match the reviewed paths.')
    }

    // Re-read the durable record and validate every selected path/blob before
    // making any filesystem mutation. The in-memory review is not trusted as
    // restore metadata; it only binds the observed current state.
    const checkpoint = this.#getValidatedCheckpoint(input.runId, input.checkpointId, input.workspaceRoot)
    const selected = this.#selectPaths(checkpoint.files, input.paths).map((path) => checkpoint.files.find((file) => file.path === path)!)
    const preflight: { file: CheckpointFile; absolute: string; bytes: Buffer | null }[] = []
    for (const file of selected) {
      this.#validateRestoreMetadata(file)
      const absolute = resolveWorkspacePath(input.workspaceRoot, file.path)
      const current = await this.#currentMetadata(absolute, file.path)
      const reviewed = state.review.files.find((candidate) => candidate.path === file.path)!
      if (reviewed.restoreExists !== file.existed || reviewed.restoreHash !== (file.existed ? file.blobHash : null)) {
        throw checkpointError('The checkpoint metadata changed after review. Review again.')
      }
      if (current.exists !== reviewed.currentExists || current.hash !== reviewed.currentHash) {
        throw checkpointError(`The file changed after review: ${file.path}. Review the checkpoint again.`)
      }
      let bytes: Buffer | null = null
      if (file.existed) {
        bytes = await this.#readVerifiedBlob(file)
      }
      preflight.push({ file, absolute, bytes })
    }

    const restored: string[] = []
    try {
      for (const item of preflight) {
        if (item.bytes === null) {
          await rm(item.absolute, { force: true })
        } else {
          await mkdir(join(item.absolute, '..'), { recursive: true })
          const temporary = `${item.absolute}.sxclaw-revert-${randomUUID()}`
          try {
            await writeFile(temporary, item.bytes, { flag: 'wx' })
            await rename(temporary, item.absolute)
          } finally {
            await rm(temporary, { force: true }).catch(() => undefined)
          }
        }
        restored.push(item.file.path)
      }
    } catch (error) {
      throw checkpointError(`Checkpoint restore failed after applying ${restored.length} file(s); filesystem state may be partially restored. ${error instanceof Error ? error.message : 'The operating system rejected the change.'}`)
    }

    try {
      this.#database.runs.appendEvent({
        runId: input.runId,
        type: 'checkpoint.reverted',
        payload: { checkpointId: input.checkpointId, fileCount: restored.length }
      })
    } catch (error) {
      throw checkpointError(`Checkpoint restore applied, but recording the ledger event failed. ${error instanceof Error ? error.message : 'The local ledger rejected the event.'}`)
    }
    // A token is consumed only after every requested restore and its ledger
    // event succeed. Any failed retry still re-checks current hashes and fails
    // closed rather than silently applying a stale review.
    this.#reviews.delete(input.reviewToken)
    return restored
  }

  #getValidatedCheckpoint(runId: string, checkpointId: string, workspaceRoot: string): StoredCheckpoint {
    const detail = this.#database.runs.getRun(runId)
    if (detail === undefined) throw checkpointError('The run is not present in the local ledger.')
    if (!['completed', 'failed', 'stopped', 'interrupted'].includes(detail.run.status)) {
      throw checkpointError('A checkpoint can only be reviewed or reverted after the run has stopped.')
    }
    if (detail.run.workspaceId !== ledgerWorkspaceId(workspaceRoot)) {
      throw checkpointError('The current workspace does not match the workspace that created this checkpoint.')
    }
    const checkpoint = detail.checkpoints.find((candidate) => candidate.id === checkpointId)
    if (checkpoint === undefined) throw checkpointError('The checkpoint is not present in this run.')
    if (checkpoint.files.length === 0 || checkpoint.files.length > 10_000) throw checkpointError('Checkpoint metadata contains an invalid file count.')
    const seen = new Set<string>()
    for (const file of checkpoint.files) {
      this.#validatePath(workspaceRoot, file.path)
      if (seen.has(file.path)) throw checkpointError(`Checkpoint metadata contains a duplicate path: ${file.path}.`)
      seen.add(file.path)
      this.#validateRestoreMetadata(file)
    }
    return checkpoint
  }

  #selectPaths(files: readonly CheckpointFile[], requested: readonly string[] | undefined): readonly string[] {
    const paths = requested === undefined ? files.map((file) => file.path) : [...requested]
    if (paths.length === 0) throw checkpointError('Select at least one checkpoint file to review.')
    if (paths.length > 10_000 || new Set(paths).size !== paths.length) throw checkpointError('Checkpoint paths must be unique and bounded.')
    const available = new Set(files.map((file) => file.path))
    for (const path of paths) {
      if (!available.has(path)) throw checkpointError(`The selected path is not present in the checkpoint: ${path}.`)
    }
    return paths
  }

  #samePathSelection(left: readonly string[], right: readonly string[]): boolean {
    return left.length === right.length && left.every((path) => right.includes(path)) && new Set(right).size === right.length
  }

  #validatePath(workspaceRoot: string, path: string): void {
    const segments = path.split(/[\\/]+/)
    if (path.length === 0 || path.includes('\0') || path.includes(':') || isAbsolute(path) || /^[a-zA-Z]:[\\/]/.test(path) || segments.includes('..') || segments.every((segment) => segment.length === 0 || segment === '.')) {
      throw checkpointError(`Checkpoint metadata contains an unsafe path: ${path}.`)
    }
    resolveWorkspacePath(workspaceRoot, path)
  }

  #validateRestoreMetadata(file: CheckpointFile): void {
    if (file.existed) {
      if (!HASH_PATTERN.test(file.blobHash)) throw checkpointError(`Checkpoint blob metadata is invalid for ${file.path}.`)
    } else if (file.blobHash !== 'missing') {
      throw checkpointError(`Missing checkpoint file metadata is invalid for ${file.path}.`)
    }
  }

  async #currentMetadata(absolute: string, path: string): Promise<{ exists: boolean; hash: string | null }> {
    try {
      const bytes = await readFile(absolute)
      return { exists: true, hash: hashBytes(bytes) }
    } catch (error) {
      if (isMissing(error)) return { exists: false, hash: null }
      throw checkpointError(`The current file cannot be reviewed: ${path}.`)
    }
  }

  async #readVerifiedBlob(file: CheckpointFile): Promise<Buffer> {
    const blobPath = join(this.#blobsRoot, file.blobHash)
    let bytes: Buffer
    try {
      bytes = await readFile(blobPath)
    } catch {
      throw checkpointError(`Checkpoint blob is missing for ${file.path}.`)
    }
    if (hashBytes(bytes) !== file.blobHash) throw checkpointError(`Checkpoint blob verification failed for ${file.path}.`)
    return bytes
  }

  /**
   * §17.4 retention: evict UNREFERENCED blobs beyond the age/size policy. A blob still named
   * by any checkpoint in the ledger is never removed, so a revert can always find its bytes.
   * Returns the plan plus the bytes actually freed (a failed unlink is not counted).
   */
  async collectGarbage(policy: Partial<{ now: number; maxAgeMs: number; maxBytes: number; dryRun: boolean }> = {}): Promise<GcPlan> {
    await mkdir(this.#blobsRoot, { recursive: true })
    const dirents = await readdir(this.#blobsRoot, { withFileTypes: true })
    const blobs: BlobEntry[] = []
    for (const dirent of dirents) {
      if (!dirent.isFile() || !HASH_PATTERN.test(dirent.name)) continue
      const info = await stat(join(this.#blobsRoot, dirent.name))
      blobs.push({ hash: dirent.name, size: info.size, mtimeMs: info.mtimeMs })
    }

    const referenced = new Set<string>()
    for (const checkpoint of this.#database.runs.listCheckpoints()) {
      for (const file of checkpoint.files) {
        if (file.existed && HASH_PATTERN.test(file.blobHash)) referenced.add(file.blobHash)
      }
    }

    const plan = planCheckpointGc(blobs, referenced, {
      now: policy.now ?? Date.now(),
      maxAgeMs: policy.maxAgeMs ?? RETENTION_MAX_AGE_MS,
      maxBytes: policy.maxBytes ?? RETENTION_MAX_BYTES
    })
    // A dry run answers "what WOULD be removed?" without touching anything — the basis for the
    // §17.4 pre-eviction warning shown in Settings.
    if (policy.dryRun === true) return plan

    const sizeByHash = new Map(blobs.map((blob) => [blob.hash, blob.size]))
    let freedBytes = 0
    for (const hash of plan.remove) {
      try {
        await rm(join(this.#blobsRoot, hash), { force: true })
        freedBytes += sizeByHash.get(hash) ?? 0
      } catch {
        // A blob we could not remove simply stays; it is not counted as freed.
      }
    }
    return { ...plan, freedBytes }
  }

  #pruneReviews(): void {
    const now = Date.now()
    for (const [token, state] of this.#reviews) {
      if (state.review.expiresAt <= now) this.#reviews.delete(token)
    }
  }

  async #writeBlob(hash: string, bytes: Buffer): Promise<void> {
    if (!HASH_PATTERN.test(hash) || hashBytes(bytes) !== hash) throw checkpointError('Checkpoint blob hash verification failed before storage.')
    await mkdir(this.#blobsRoot, { recursive: true })
    const path = join(this.#blobsRoot, hash)
    const existing = await stat(path).catch(() => null)
    if (existing !== null) {
      await this.#readVerifiedBlob({ path: '<existing blob>', blobHash: hash, existed: true })
      return
    }
    try {
      await writeFile(path, bytes, { flag: 'wx' })
    } catch (error) {
      const nowExists = await stat(path).catch(() => null)
      if (nowExists === null) throw error
      await this.#readVerifiedBlob({ path: '<concurrent blob>', blobHash: hash, existed: true })
    }
  }
}
