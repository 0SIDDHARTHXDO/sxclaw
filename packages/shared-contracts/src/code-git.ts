/**
 * Code git contracts (PRDIDE §6.9, FR-CODE-051…057).
 *
 * Design points:
 *  - The service shells out to the system `git` as an ARGV VECTOR — never a
 *    shell string (house rule from CIDE.txt). Every user-supplied value
 *    (paths, branch names, commit messages) travels as a single argv element.
 *  - Diffs return CONTENTS (original/modified), not patch text — the renderer
 *    renders them in a real diff editor and never re-parses unified diffs.
 *  - `isRepo: false` is a first-class state: the panel offers initialization
 *    instead of pretending an empty status means "clean tree".
 */

import { z } from 'zod'

export const codeGitFileStatusSchema = z.object({
  /** Workspace-relative POSIX path. */
  path: z.string().min(1).max(4_096),
  /** Rename/copy source when applicable. */
  origPath: z.string().max(4_096).nullable(),
  /** Porcelain index status char: 'M' 'A' 'D' 'R' 'C' 'T' 'U' or null. */
  indexStatus: z.string().max(1).nullable(),
  /** Porcelain worktree status char, or null. */
  worktreeStatus: z.string().max(1).nullable(),
  staged: z.boolean(),
  unstaged: z.boolean(),
  untracked: z.boolean()
}).strict()

export const codeGitStatusSchema = z.object({
  isRepo: z.boolean(),
  branch: z.string().max(300).nullable(),
  upstream: z.string().max(300).nullable(),
  detached: z.boolean(),
  ahead: z.number().int().nonnegative(),
  behind: z.number().int().nonnegative(),
  files: z.array(codeGitFileStatusSchema).max(5_000)
}).strict()

export const codeGitDiffSchema = z.object({
  path: z.string().min(1).max(4_096),
  original: z.string().max(2_000_000),
  modified: z.string().max(2_000_000),
  isBinary: z.boolean(),
  /** Present when the file is new (no HEAD version) or deleted. */
  untracked: z.boolean(),
  deleted: z.boolean(),
  additions: z.number().int().nonnegative(),
  deletions: z.number().int().nonnegative()
}).strict()

export const codeGitLogEntrySchema = z.object({
  hash: z.string().min(7).max(64),
  shortHash: z.string().min(4).max(16),
  author: z.string().max(300),
  email: z.string().max(320),
  /** Unix epoch seconds. */
  timestamp: z.number().int().nonnegative(),
  subject: z.string().max(1_000),
  refs: z.array(z.string().max(200)).max(10)
}).strict()

export const codeGitLogSchema = z.object({
  entries: z.array(codeGitLogEntrySchema).max(200),
  truncated: z.boolean()
}).strict()

export const codeGitBranchSchema = z.object({
  name: z.string().min(1).max(300),
  current: z.boolean(),
  upstream: z.string().max(300).nullable()
}).strict()

export const codeGitBranchesSchema = z.object({
  branches: z.array(codeGitBranchSchema).max(200),
  current: z.string().max(300).nullable()
}).strict()

export const codeGitStashEntrySchema = z.object({
  /** The stash index in `stash@{index}`. */
  index: z.number().int().min(0),
  subject: z.string().max(400)
}).strict()

export const codeGitStashListSchema = z.object({
  stashes: z.array(codeGitStashEntrySchema).max(200)
}).strict()

export const codeGitStashDropInputSchema = z.object({
  index: z.number().int().min(0).max(199)
}).strict()

export const codeGitRemoteSchema = z.object({
  name: z.string().min(1).max(100),
  fetchUrl: z.string().max(500),
  pushUrl: z.string().max(500)
}).strict()

export const codeGitRemotesSchema = z.object({
  remotes: z.array(codeGitRemoteSchema).max(50)
}).strict()

/** Adds a remote. `url` must not start with `-` so it can never be read as a git option. */
export const codeGitRemoteAddInputSchema = z.object({
  name: z.string().min(1).max(100).refine((name) => !/[\s-]/.test(name), 'Not a valid remote name.'),
  url: z.string().min(1).max(500).refine((url) => !url.startsWith('-'), 'Not a valid remote URL.')
}).strict()

export const codeGitRemoteRemoveInputSchema = z.object({
  name: z.string().min(1).max(100)
}).strict()

export const codeGitRemoteRenameInputSchema = z.object({
  from: z.string().min(1).max(100).refine((name) => !/[\s-]/.test(name), 'Not a valid remote name.'),
  to: z.string().min(1).max(100).refine((name) => !/[\s-]/.test(name), 'Not a valid remote name.')
}).strict()

/** Point an existing remote at a different URL. */
export const codeGitRemoteSetUrlInputSchema = z.object({
  name: z.string().min(1).max(100).refine((name) => !/[\s-]/.test(name), 'Not a valid remote name.'),
  url: z.string().min(1).max(500).refine((url) => !url.startsWith('-'), 'Not a valid remote URL.')
}).strict()

/** Set (or clear, with null) a local branch's upstream branch. */
export const codeGitBranchSetUpstreamInputSchema = z.object({
  branch: z.string().min(1).max(300).refine((value) => !value.startsWith('-'), 'Not a valid branch name.'),
  upstream: z.string().min(1).max(300).refine((value) => !value.startsWith('-'), 'Not a valid upstream.').nullable()
}).strict()

/** §23 seven-day discard recovery: what a "recover last discard" would bring back, and its result. */
export const codeGitDiscardStateSchema = z.object({
  available: z.boolean(),
  fileCount: z.number().int().min(0)
}).strict()

export const codeGitRecoverDiscardResultSchema = z.object({
  restored: z.number().int().min(0)
}).strict()

/** Pushes the current branch. `setUpstream` publishes it to the first remote and records the
 *  upstream, so a branch created locally can be pushed without a detached error. */
export const codeGitPushInputSchema = z.object({
  setUpstream: z.boolean().default(false)
}).strict()

export const codeGitOperationKindSchema = z.enum(['merge', 'rebase', 'cherry-pick', 'revert'])

/** An in-progress merge/rebase/cherry-pick/revert (detected from `.git`), plus conflicted paths. */
export const codeGitOperationStateSchema = z.object({
  kind: codeGitOperationKindSchema.nullable(),
  conflicted: z.array(z.string().max(400)).max(10_000)
}).strict()

export const codeGitAbortOperationInputSchema = z.object({
  kind: codeGitOperationKindSchema
}).strict()

export const codeGitContinueOperationInputSchema = z.object({
  kind: codeGitOperationKindSchema
}).strict()

/** Cherry-pick a commit onto the current branch. `hash` must not start with `-`. */
export const codeGitCherryPickInputSchema = z.object({
  hash: z.string().min(1).max(100).refine((value) => !value.startsWith('-'), 'Not a valid commit reference.')
}).strict()

export const codeGitPathsInputSchema = z.object({
  paths: z.array(z.string().min(1).max(4_096)).min(1).max(500)
}).strict()

export const codeGitCommitInputSchema = z.object({
  message: z.string().min(1).max(4_000),
  stageAll: z.boolean().default(false),
  author: z.object({ name: z.string().trim().min(1).max(150).regex(/^[^\r\n<>]+$/u), email: z.email().max(254) }).strict().optional()
}).strict()

/**
 * Amend the previous commit. With no message git runs `--amend --no-edit` (folding any staged
 * changes in); with a message it replaces the subject. This REWRITES history, so the UI only
 * offers it behind a confirm — like every other history-rewriting action (arreui §23).
 */
export const codeGitAmendInputSchema = z.object({
  message: z.string().min(1).max(4_000).optional()
}).strict()

export const codeGitResetModeSchema = z.enum(['soft', 'mixed', 'hard'])

/**
 * Reset the branch to a commit. `soft` keeps the index and worktree, `mixed` (git's default)
 * unstages, and `hard` DISCARDS worktree changes — the UI only offers `hard` behind a confirm.
 * `to` must not start with `-` so a value can never be read as an option.
 */
export const codeGitResetInputSchema = z.object({
  mode: codeGitResetModeSchema,
  to: z.string().min(1).max(300).refine((value) => !value.startsWith('-'), 'Not a valid commit reference.')
}).strict()

export const codeGitDiffInputSchema = z.object({
  path: z.string().min(1).max(4_096),
  /** true = HEAD vs index; false (default) = HEAD vs worktree. */
  staged: z.boolean().default(false)
}).strict()

/** Git's own ref-name rules (see git-check-ref-format): no leading dash/dot, no `..`, no
 *  `@{`, no trailing `.lock`, and none of space ~ ^ : ? * [ \\ . */
const isValidBranchName = (name: string): boolean => !/^[-.]|\.\.|\/\.|\.lock$|[ ~^:?*[\\]/.test(name)

export const codeGitBranchNameInputSchema = z.object({
  name: z.string().min(1).max(300).refine(isValidBranchName, 'Not a valid branch name.'),
  checkout: z.boolean().default(true)
}).strict()

export const codeGitCheckoutInputSchema = z.object({
  name: z.string().min(1).max(300),
  /**
   * When true the service stashes local changes before switching and, if the checkout then
   * fails, restores them — so a dirty switch never loses work and never surprises the user
   * (the UI only sends this for its explicit "Stash & switch" action).
   */
  stash: z.boolean().default(false)
}).strict()

/**
 * A branch delete is SAFE by default: the service runs `git branch -d`, which git refuses on
 * an unmerged branch, so a mistaken delete can never lose work. `force: true` is an explicit
 * opt-in (the UI only offers it after a typed confirmation) and runs `git branch -D`.
 */
export const codeGitDeleteBranchInputSchema = z.object({
  name: z.string().min(1).max(300).refine(isValidBranchName, 'Not a valid branch name.'),
  force: z.boolean().default(false)
}).strict()

export const codeGitRenameBranchInputSchema = z.object({
  from: z.string().min(1).max(300).refine(isValidBranchName, 'Not a valid branch name.'),
  to: z.string().min(1).max(300).refine(isValidBranchName, 'Not a valid branch name.')
}).strict()

export const codeGitLogInputSchema = z.object({
  limit: z.number().int().min(1).max(200).default(50),
  // Cursor for paging older commits: skip this many from the tip before collecting `limit`.
  skip: z.number().int().min(0).max(100_000).default(0)
}).strict()

/** Events pushed when a git operation completes, so panels stay fresh. */
export const codeGitEventSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('status') }).strict()
])

export type CodeGitFileStatus = z.infer<typeof codeGitFileStatusSchema>
export type CodeGitStatus = z.infer<typeof codeGitStatusSchema>
export type CodeGitDiff = z.infer<typeof codeGitDiffSchema>
export type CodeGitLogEntry = z.infer<typeof codeGitLogEntrySchema>
export type CodeGitLog = z.infer<typeof codeGitLogSchema>
export type CodeGitBranch = z.infer<typeof codeGitBranchSchema>
export type CodeGitBranches = z.infer<typeof codeGitBranchesSchema>
export type CodeGitStashEntry = z.infer<typeof codeGitStashEntrySchema>
export type CodeGitStashList = z.infer<typeof codeGitStashListSchema>
export type CodeGitStashDropInput = z.infer<typeof codeGitStashDropInputSchema>
export type CodeGitRemote = z.infer<typeof codeGitRemoteSchema>
export type CodeGitRemotes = z.infer<typeof codeGitRemotesSchema>
export type CodeGitRemoteAddInput = z.infer<typeof codeGitRemoteAddInputSchema>
export type CodeGitRemoteRemoveInput = z.infer<typeof codeGitRemoteRemoveInputSchema>
export type CodeGitRemoteRenameInput = z.infer<typeof codeGitRemoteRenameInputSchema>
export type CodeGitRemoteSetUrlInput = z.infer<typeof codeGitRemoteSetUrlInputSchema>
export type CodeGitBranchSetUpstreamInput = z.infer<typeof codeGitBranchSetUpstreamInputSchema>
export type CodeGitDiscardState = z.infer<typeof codeGitDiscardStateSchema>
export type CodeGitPushInput = z.infer<typeof codeGitPushInputSchema>
export type CodeGitOperationKind = z.infer<typeof codeGitOperationKindSchema>
export type CodeGitOperationState = z.infer<typeof codeGitOperationStateSchema>
export type CodeGitAbortOperationInput = z.infer<typeof codeGitAbortOperationInputSchema>
export type CodeGitContinueOperationInput = z.infer<typeof codeGitContinueOperationInputSchema>
export type CodeGitCherryPickInput = z.infer<typeof codeGitCherryPickInputSchema>
export type CodeGitPathsInput = z.infer<typeof codeGitPathsInputSchema>
export type CodeGitCommitInput = z.infer<typeof codeGitCommitInputSchema>
export type CodeGitAmendInput = z.infer<typeof codeGitAmendInputSchema>
export type CodeGitResetMode = z.infer<typeof codeGitResetModeSchema>
export type CodeGitResetInput = z.infer<typeof codeGitResetInputSchema>
export type CodeGitDiffInput = z.infer<typeof codeGitDiffInputSchema>
export type CodeGitBranchNameInput = z.infer<typeof codeGitBranchNameInputSchema>
export type CodeGitCheckoutInput = z.infer<typeof codeGitCheckoutInputSchema>
export type CodeGitDeleteBranchInput = z.infer<typeof codeGitDeleteBranchInputSchema>
export type CodeGitRenameBranchInput = z.infer<typeof codeGitRenameBranchInputSchema>
export type CodeGitLogInput = z.infer<typeof codeGitLogInputSchema>
export type CodeGitEvent = z.infer<typeof codeGitEventSchema>
