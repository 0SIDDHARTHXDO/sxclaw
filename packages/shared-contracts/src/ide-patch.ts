/**
 * Structured patch contracts (PRDIDE §7.3, §7.9, §11.4, PHASE 10).
 *
 * The agent never rewrites a whole file blindly. It emits a `Patch` — an
 * ordered list of typed `PatchOp`s plus the sha256 of every file it read to
 * build them (`baseHashes`). Before anything touches disk the engine checks
 * each base hash against the current file; a mismatch means the user (or
 * another process) edited the file while the patch was being prepared, so the
 * patch goes `conflicted` and the §7.9 flow runs — never a blind overwrite
 * (RULE C).
 *
 * Design points:
 *  1. Ops are content-addressed by workspace-relative POSIX path; the engine
 *     confines every path in main. The renderer never sees an absolute path.
 *  2. Line/column are 1-based to match Monaco, so an applied patch maps to one
 *     editor undo step and one audit event (§7.3).
 *  3. What the review surface shows is the REAL before/after content the engine
 *     computed, side by side — not reconstructed patch text (RULE A).
 */

import { z } from 'zod'

const relPath = z.string().min(1).max(4_096)
const sha256Hex = z.string().regex(/^[0-9a-f]{64}$/)

/** A plain basename with no separators — shared by CREATE and RENAME targets. */
const baseName = z.string().min(1).max(255)
  .refine((name) => !/[\u0000-\u001f\\/:*?"<>|]/.test(name) && name !== '.' && name !== '..',
    'The name contains characters that are not allowed.')

/** A 1-based editor position (Monaco convention). */
export const codePatchPositionSchema = z.object({
  line: z.number().int().positive(),
  /** 1-based column; column 1 is before the first character. */
  column: z.number().int().positive()
}).strict()

// ── The operation union (§7.3) ───────────────────────────────────────────────

export const codePatchOpSchema = z.discriminatedUnion('op', [
  z.object({
    op: z.literal('CREATE_FILE'),
    path: relPath,
    content: z.string().max(400_000)
  }).strict(),
  z.object({
    op: z.literal('REPLACE_FILE'),
    path: relPath,
    /** Full replacement text (used by AI proposals; the base hash is still enforced). */
    content: z.string().max(400_000)
  }).strict(),
  z.object({
    op: z.literal('DELETE_FILE'),
    path: relPath
  }).strict(),
  z.object({
    op: z.literal('RENAME_FILE'),
    path: relPath,
    /** New basename in the SAME directory; moving folders is MOVE_FILE. */
    newName: baseName
  }).strict(),
  z.object({
    op: z.literal('MOVE_FILE'),
    path: relPath,
    /** Destination workspace-relative path (may change directory). */
    toPath: relPath
  }).strict(),
  z.object({
    op: z.literal('REPLACE_RANGE'),
    path: relPath,
    start: codePatchPositionSchema,
    end: codePatchPositionSchema,
    text: z.string().max(400_000)
  }).strict(),
  z.object({
    op: z.literal('INSERT_TEXT'),
    path: relPath,
    at: codePatchPositionSchema,
    text: z.string().min(1).max(400_000)
  }).strict(),
  z.object({
    op: z.literal('REPLACE_SYMBOL'),
    path: relPath,
    /** The symbol name to locate (first declaration wins; ambiguity is refused). */
    symbol: z.string().min(1).max(300),
    /** The full replacement for the symbol's declaration block. */
    newText: z.string().max(400_000)
  }).strict(),
  z.object({
    op: z.literal('PATCH_FILE'),
    path: relPath,
    /** A unified diff (one or more @@ hunks) applied against the current file. */
    diff: z.string().min(1).max(400_000)
  }).strict()
])

export const codePatchOpKindSchema = z.enum([
  'CREATE_FILE', 'REPLACE_FILE', 'DELETE_FILE', 'RENAME_FILE', 'MOVE_FILE',
  'REPLACE_RANGE', 'INSERT_TEXT', 'REPLACE_SYMBOL', 'PATCH_FILE'
])

export const codePatchStatusSchema = z.enum([
  'proposed', 'partially-applied', 'applied', 'rejected', 'conflicted'
])

export const codePatchSchema = z.object({
  id: z.uuid(),
  /** The agent turn that produced this patch; null for a hand-authored patch. */
  turnId: z.uuid().nullable(),
  sessionId: z.uuid().nullable(),
  ops: z.array(codePatchOpSchema).min(1).max(64),
  /** sha256 of each touched file at read time — the conflict guard (§7.3). */
  baseHashes: z.record(relPath, sha256Hex),
  status: codePatchStatusSchema,
  /** Per-file acceptance state. Absent in rows created before the per-file workflow. */
  fileStatuses: z.record(relPath, z.enum(['proposed', 'partially-applied', 'applied', 'rejected', 'conflicted'])).default({}),
  createdAt: z.number().int().nonnegative(),
  appliedAt: z.number().int().nonnegative().nullable()
}).strict()

// ── Preview ──────────────────────────────────────────────────────────────────

/** How an op affects one file, for the Changes review surface. */
export const codePatchFileChangeKindSchema = z.enum(['create', 'modify', 'delete', 'rename'])

export const codePatchHunkStatusSchema = z.enum(['pending', 'accepted', 'rejected'])
export type CodePatchHunkStatus = z.infer<typeof codePatchHunkStatusSchema>

/** One deterministic changed-line group computed by MAIN from the real before/after. */
export const codePatchHunkSchema = z.object({
  /** sha256-derived identity; stable for the same patch/base/hunk range. */
  id: z.string().regex(/^[0-9a-f]{64}$/u),
  /** 1-based first old line; for a pure insertion this is the line AFTER which it appears (0 = top). */
  oldStart: z.number().int().nonnegative(),
  oldLines: z.number().int().nonnegative(),
  /** 1-based first proposed line. */
  newStart: z.number().int().nonnegative(),
  newLines: z.number().int().nonnegative(),
  status: codePatchHunkStatusSchema
}).strict()
export type CodePatchHunk = z.infer<typeof codePatchHunkSchema>

/** The real before/after for one file, ready for a Monaco DiffEditor. */
export const codePatchFileDiffSchema = z.object({
  path: relPath,
  /** For rename/move: the destination path; null otherwise. */
  toPath: relPath.nullable(),
  change: codePatchFileChangeKindSchema,
  /** File content before the patch ('' for a create). */
  before: z.string().max(400_000),
  /** File content after the patch ('' for a delete). */
  after: z.string().max(400_000),
  /** True when the file could not be diffed as text (binary/too large). */
  binary: z.boolean(),
  addedLines: z.number().int().nonnegative(),
  removedLines: z.number().int().nonnegative(),
  review: z.array(z.object({
    line: z.number().int().positive(),
    severity: z.enum(['warning', 'error']),
    message: z.string().min(1).max(180)
  }).strict()).max(12).optional(),
  /** Present when the review surface asked for hunk-level decisions. */
  hunks: z.array(codePatchHunkSchema).max(500).optional()
}).strict()

/** A per-op failure surfaced during preview or apply — never a silent skip. */
export const codePatchIssueSchema = z.object({
  /** Index of the op in the patch, or -1 for a whole-patch issue. */
  opIndex: z.number().int().min(-1),
  path: relPath,
  code: z.enum([
    'confine', 'missing-target', 'already-exists', 'conflict',
    'anchor-not-found', 'ambiguous-symbol', 'diff-parse', 'diff-context', 'too-large', 'binary',
    'dirty', 'symlink', 'not-proposed'
  ]),
  message: z.string().min(1).max(1_000)
}).strict()

export const codePatchInputSchema = z.object({
  turnId: z.uuid().nullable().default(null),
  sessionId: z.uuid().nullable().default(null),
  ops: z.array(codePatchOpSchema).min(1).max(64),
  baseHashes: z.record(relPath, sha256Hex).default({})
}).strict()

export const patchTypeReportSchema = z.object({
  checked: z.number().int().min(0).max(32),
  added: z.number().int().nonnegative(),
  unresolved: z.number().int().nonnegative(),
  findings: z.array(z.object({
    path: relPath, line: z.number().int().positive(), code: z.number().int().positive(),
    message: z.string().min(1).max(240)
  }).strict()).max(12)
}).strict()
export type PatchTypeReport = z.infer<typeof patchTypeReportSchema>

export const codePatchPreviewSchema = z.object({
  typeReport: patchTypeReportSchema.optional(),
  patchId: z.uuid(),
  files: z.array(codePatchFileDiffSchema).max(64),
  issues: z.array(codePatchIssueSchema).max(128),
  /** True when every op previewed cleanly (no issues). */
  clean: z.boolean()
}).strict()

export const codePatchIdInputSchema = z.object({
  patchId: z.uuid()
}).strict()

export const codePatchReviewInputSchema = codePatchIdInputSchema.extend({checkTypes: z.boolean().optional()})
export type CodePatchReviewInput = z.infer<typeof codePatchReviewInputSchema>

/** Apply may be scoped to a subset of the patch's files (file-level accept). */
export const codePatchApplyInputSchema = z.object({
  patchId: z.uuid(),
  /** When present, only these paths are applied; the rest stay proposed. */
  onlyPaths: z.array(relPath).max(64).optional(),
  /** Paths with unsaved editor buffers. Main refuses to overwrite them. */
  dirtyPaths: z.array(relPath).max(64).default([])
}).strict()

export const codePatchApplyResultSchema = z.object({
  patchId: z.uuid(),
  status: codePatchStatusSchema,
  /** Paths written/created/deleted/renamed on disk. */
  appliedPaths: z.array(relPath).max(64),
  issues: z.array(codePatchIssueSchema).max(128),
  /** Every file's state after the operation. */
  fileStatuses: z.record(relPath, z.enum(['proposed', 'partially-applied', 'applied', 'rejected', 'conflicted'])).default({})
}).strict()

/** Hunk-level review is scoped to one file so the base/current hash is unambiguous. */
export const codePatchHunkReviewInputSchema = z.object({
  patchId: z.uuid(),
  path: relPath
}).strict()
export type CodePatchHunkReviewInput = z.infer<typeof codePatchHunkReviewInputSchema>

export const codePatchHunkReviewSchema = z.object({
  patchId: z.uuid(),
  path: relPath,
  baseHash: sha256Hex,
  /** Hash of the bytes currently on disk while decisions are being made. */
  currentHash: sha256Hex,
  hunks: z.array(codePatchHunkSchema).max(500)
}).strict()
export type CodePatchHunkReview = z.infer<typeof codePatchHunkReviewSchema>

export const codePatchHunkDecisionInputSchema = z.object({
  patchId: z.uuid(),
  path: relPath,
  hunkId: z.string().regex(/^[0-9a-f]{64}$/u),
  status: codePatchHunkStatusSchema
}).strict()
export type CodePatchHunkDecisionInput = z.infer<typeof codePatchHunkDecisionInputSchema>

/** Apply requires every hunk decision; pending hunks never get an implicit action. */
export const codePatchHunkApplyInputSchema = z.object({
  patchId: z.uuid(),
  path: relPath,
  dirtyPaths: z.array(relPath).max(64).default([])
}).strict()
export type CodePatchHunkApplyInput = z.infer<typeof codePatchHunkApplyInputSchema>

export const codePatchListInputSchema = z.object({
  /** When present, only this turn's patches. */
  turnId: z.uuid().nullable().default(null),
  status: codePatchStatusSchema.nullable().default(null),
  limit: z.number().int().min(1).max(200).default(50)
}).strict()

/** Reject ONE file while the rest of the proposal stays reviewable. */
export const codePatchFileInputSchema = z.object({
  patchId: z.uuid(),
  path: relPath
}).strict()
export type CodePatchFileInput = z.infer<typeof codePatchFileInputSchema>

/** Restore every applied file from the pre-write backup, after re-checking hashes. */
export const codePatchUndoInputSchema = z.object({
  patchId: z.uuid(),
  dirtyPaths: z.array(relPath).max(2000).optional()
}).strict()
export type CodePatchUndoInput = z.infer<typeof codePatchUndoInputSchema>

export const codePatchUndoResultSchema = z.object({
  patchId: z.uuid(),
  status: codePatchStatusSchema,
  restoredPaths: z.array(relPath).max(64),
  issues: z.array(codePatchIssueSchema).max(128)
}).strict()
export type CodePatchUndoResult = z.infer<typeof codePatchUndoResultSchema>

export const codePatchListSchema = z.object({
  patches: z.array(codePatchSchema).max(200)
}).strict()

export type CodePatchPosition = z.infer<typeof codePatchPositionSchema>
export type CodePatchOp = z.infer<typeof codePatchOpSchema>
export type CodePatchOpKind = z.infer<typeof codePatchOpKindSchema>
export type CodePatchStatus = z.infer<typeof codePatchStatusSchema>
export type CodePatch = z.infer<typeof codePatchSchema>
export type CodePatchFileChangeKind = z.infer<typeof codePatchFileChangeKindSchema>
export type CodePatchFileDiff = z.infer<typeof codePatchFileDiffSchema>
export type CodePatchIssue = z.infer<typeof codePatchIssueSchema>
export type CodePatchInput = z.infer<typeof codePatchInputSchema>
export type CodePatchPreview = z.infer<typeof codePatchPreviewSchema>
export type CodePatchIdInput = z.infer<typeof codePatchIdInputSchema>
export type CodePatchApplyInput = z.infer<typeof codePatchApplyInputSchema>
export type CodePatchApplyResult = z.infer<typeof codePatchApplyResultSchema>
export type CodePatchListInput = z.infer<typeof codePatchListInputSchema>
export type CodePatchList = z.infer<typeof codePatchListSchema>

export const codePatchUndoResultEnvelopeSchema = z.discriminatedUnion('ok', [
  z.object({ ok: z.literal(true), data: codePatchUndoResultSchema }).strict(),
  z.object({ ok: z.literal(false), error: z.object({ code: z.string(), message: z.string() }).strict() }).strict()
])
export type CodePatchUndoResultEnvelope = z.infer<typeof codePatchUndoResultEnvelopeSchema>
