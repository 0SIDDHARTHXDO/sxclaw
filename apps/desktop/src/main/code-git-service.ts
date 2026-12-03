/**
 * Code git service (PRDIDE §6.9, FR-CODE-051…057).
 *
 * Non-negotiables:
 *  1. **argv, never shell strings.** Every git invocation is
 *     spawn('git', [...args]) with user values as single argv elements —
 *     a branch name or path can never become shell interpretation.
 *  2. **The workspace is the repo root.** Paths cross IPC
 *     workspace-relative; git runs with cwd = workspace root, and every
 *     path is confined with resolveWorkspacePath before it reaches git.
 *  3. **A failed git call is a reported failure.** Non-zero exits carry
 *     git's stderr (trimmed) as the error message — never a generic shrug.
 *  4. **Push/pull/fetch are user-initiated only.** The service exposes them
 *     for the UI; the coding agent's tool surface deliberately omits them.
 */

import { spawn } from 'node:child_process'
import { mkdir, readFile, rm, stat, writeFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { dirname, join, sep } from 'node:path'
import { createSerialQueue } from './serial-queue'
import { sanitiseEnv } from './process-utils'
import { createGitWatch, type GitWatch } from './git-watch'
import { resolveWorkspacePath, toWorkspaceRelative, WorkspacePathError } from '@openassist/tools'
import type {
  CodeGitBranch,
  CodeGitBranches,
  CodeGitDiff,
  CodeGitDiffInput,
  CodeGitDiscardState,
  CodeGitEvent,
  CodeGitFileStatus,
  CodeGitLog,
  CodeGitLogEntry,
  CodeGitOperationState,
  CodeGitRemotes,
  CodeGitStashList,
  CodeGitStatus
} from '@openassist/shared-contracts'

export class CodeGitError extends Error {
  readonly code: string

  constructor(code: string, message: string) {
    super(message)
    this.name = 'CodeGitError'
    this.code = code
  }
}

export interface CodeGitServiceOptions {
  readonly getWorkspaceRoot: () => string | null
  readonly onEvent: (event: CodeGitEvent) => void
  /** Overridable in tests; defaults to `git` from PATH. */
  readonly gitExecutable?: string
  /** Durable dir for §23 discard recovery (a single "last discard" slot). Omitted disables it. */
  readonly discardStorePath?: string
  /** Overridable in tests; defaults to process.env. */
  readonly baseEnv?: NodeJS.ProcessEnv
  /**
   * The composed environment for the current workspace, from the Environment Service
   * (E2's main rule). Git is one of the processes that rule names explicitly, so this
   * hook gets the SAME resolved `git` the terminal and the runner see.
   *
   * It also closes a hole: before this hook existed, a git child was spawned with no
   * `env` option at all, so it inherited the parent's environment in full — including
   * any provider credential the user had exported. Now every git process gets a
   * sanitised environment, hook or no hook.
   */
  readonly getChildEnv?: () => Record<string, string> | undefined
}

const DISCARD_RETENTION_MS = 7 * 24 * 60 * 60 * 1000

interface DiscardManifestFile { readonly path: string; readonly existed: boolean; readonly blob: string | null }
interface DiscardManifest { readonly createdAt: number; readonly workspaceRoot: string; readonly files: readonly DiscardManifestFile[] }

const RUN_TIMEOUT_MS = 30_000
const NETWORK_RUN_MS = 180_000
const MAX_DIFF_BYTES = 2_000_000

interface GitOutcome {
  readonly stdout: string
  readonly stderr: string
  readonly exitCode: number
}

/** A git status line, pre-split. */
interface PorcelainRow {
  readonly x: string
  readonly y: string
  readonly path: string
  readonly origPath: string | null
}

const isWindows = process.platform === 'win32'

/** First line of multi-line stderr, safely (strict index access). */
const firstLineOf = (text: string): string => text.split('\n')[0] ?? text

export class CodeGitService {
  readonly #options: CodeGitServiceOptions
  /** Serializes MUTATING operations so two writers never interleave (arreui §826). */
  readonly #mutations = createSerialQueue()
  // A recursive watch on the current repo root covers the worktree AND `.git`, so external
  // edits/commits/checkouts emit a status event the UI refreshes on (§826/§1334).
  readonly #watch: GitWatch = createGitWatch(() => this.#emitStatus())

  constructor(options: CodeGitServiceOptions) {
    this.#options = options
  }

  /**
   * The environment every git process runs with.
   *
   * The composed plan when the Environment Service is wired in, otherwise the sanitised
   * inherited environment. Either way git never sees the parent's provider credentials,
   * and `git` stays findable because the composed PATH ends with the inherited PATH
   * (E11's order).
   */
  #childEnv(): Record<string, string> {
    const composed = this.#options.getChildEnv?.()
    if (composed !== undefined) return sanitiseEnv(composed)
    return sanitiseEnv(this.#options.baseEnv ?? process.env)
  }

  // ── git invocation core ───────────────────────────────────────────────────

  #requireRoot(): string {
    const root = this.#options.getWorkspaceRoot()
    if (root === null) {
      throw new CodeGitError('E-GIT-NO-WORKSPACE', 'Open a workspace folder first.')
    }
    return root
  }

  /** Runs git as an argv vector and rejects on non-zero exit with git's stderr. */
  async #run(args: readonly string[], timeoutMs: number = RUN_TIMEOUT_MS, env?: Record<string, string>, cwd = this.#requireRoot()): Promise<GitOutcome> {
    return await new Promise<GitOutcome>((resolve, reject) => {
      let child
      try {
        child = spawn(this.#options.gitExecutable ?? 'git', args, {
          cwd,
          windowsHide: true,
          // The caller's overrides (GIT_EDITOR) layer ON TOP of the composed environment,
          // so an override can never resurrect a variable the composer withheld.
          env: { ...this.#childEnv(), ...(env ?? {}) }
        })
      } catch (error) {
        reject(new CodeGitError('E-GIT-MISSING', `git could not be started: ${error instanceof Error ? error.message : String(error)}`))
        return
      }
      let stdout = ''
      let stderr = ''
      let settled = false
      const timer = setTimeout(() => {
        if (settled) return
        settled = true
        child.kill('SIGKILL')
        reject(new CodeGitError('E-GIT-TIMEOUT', `git ${args[0] ?? ''} timed out after ${Math.round(timeoutMs / 1000)}s.`))
      }, timeoutMs)
      timer.unref?.()
      child.stdout?.on('data', (chunk: Buffer) => {
        stdout += chunk.toString('utf8')
      })
      child.stderr?.on('data', (chunk: Buffer) => {
        stderr += chunk.toString('utf8')
      })
      child.on('error', (error) => {
        if (settled) return
        settled = true
        clearTimeout(timer)
        const message = error.message.toLowerCase().includes('enoent')
          ? 'The git executable was not found on this machine.'
          : error.message
        reject(new CodeGitError('E-GIT-MISSING', message))
      })
      child.on('close', (code) => {
        if (settled) return
        settled = true
        clearTimeout(timer)
        resolve({ stdout, stderr, exitCode: code ?? -1 })
      })
    })
  }

  async #runOk(args: readonly string[], timeoutMs?: number, env?: Record<string, string>): Promise<string> {
    const outcome = await this.#run(args, timeoutMs, env)
    if (outcome.exitCode !== 0) {
      const message = outcome.stderr.trim() || `git ${args[0] ?? ''} exited with code ${outcome.exitCode}`
      throw new CodeGitError('E-GIT-COMMAND', firstLineOf(message).slice(0, 400))
    }
    return outcome.stdout
  }

  async #isRepo(): Promise<boolean> {
    try {
      const outcome = await this.#run(['rev-parse', '--is-inside-work-tree'])
      return outcome.exitCode === 0 && outcome.stdout.trim() === 'true'
    } catch {
      return false
    }
  }

  #confine(relativePath: string): string {
    const root = this.#requireRoot()
    try {
      return resolveWorkspacePath(root, relativePath)
    } catch (error) {
      if (error instanceof WorkspacePathError) {
        throw new CodeGitError(
          error.code === 'OUTSIDE_WORKSPACE' ? 'E-GIT-OUTSIDE' : 'E-GIT-INVALID-PATH',
          error.message
        )
      }
      throw error
    }
  }

  #toRelative(absolutePath: string): string {
    const root = this.#requireRoot()
    return toWorkspaceRelative(root, absolutePath)
  }

  #emitStatus(): void {
    this.#options.onEvent({ type: 'status' })
  }

  // ── status ────────────────────────────────────────────────────────────────

  async getStatus(): Promise<CodeGitStatus> {
    const root = this.#requireRoot()
    if (!(await this.#isRepo())) {
      // Not a repo → nothing to watch; stop any watcher from a previous workspace.
      this.#watch.sync(null)
      return { isRepo: false, branch: null, upstream: null, detached: false, ahead: 0, behind: 0, files: [] }
    }
    // A real repo: retarget the watcher at the current root (a no-op when unchanged).
    this.#watch.sync(root)
    // -z is NUL-delimited, so a path containing spaces, newlines, or quotes can never be
    // mis-split (arreui §23 "NUL-safe filenames"). The `-b` header is one NUL-terminated record.
    // A background status read should not update the index and trigger its own watcher.
    const output = await this.#runOk(['status', '--porcelain=v1', '-b', '-z', '--untracked-files=normal'], undefined, { GIT_OPTIONAL_LOCKS: '0' })
    const records = output.split('\0')
    const files: CodeGitFileStatus[] = []
    let branch: string | null = null
    let upstream: string | null = null
    let detached = false
    let ahead = 0
    let behind = 0

    for (let index = 0; index < records.length; index += 1) {
      const record = records[index]
      if (record === undefined || record.length === 0) continue
      if (record.startsWith('#')) {
        // ## branch...upstream [ahead N, behind M]  |  ## HEAD (no branch)
        const header = record.slice(2).trim().replace(/^(?:No commits yet on |Initial commit on )/u, '')
        if (header.startsWith('HEAD (no branch)')) {
          detached = true
          continue
        }
        const dotIndex = header.indexOf('...')
        const bracketIndex = header.indexOf('[')
        if (dotIndex === -1) {
          branch = bracketIndex === -1 ? header : header.slice(0, bracketIndex).trim()
        } else {
          branch = header.slice(0, dotIndex).trim()
          const rest = header.slice(dotIndex + 3)
          const closeBracket = rest.indexOf(']')
          upstream = (closeBracket === -1 ? rest : rest.slice(0, closeBracket)).trim() || null
          const tracking = closeBracket === -1 ? '' : rest.slice(closeBracket)
          const aheadMatch = /\bahead (\d+)/.exec(tracking)
          const behindMatch = /\bbehind (\d+)/.exec(tracking)
          ahead = aheadMatch === null ? 0 : Number(aheadMatch[1])
          behind = behindMatch === null ? 0 : Number(behindMatch[1])
        }
        continue
      }
      if (record.length < 4) continue
      const x = record[0] ?? ' '
      const y = record[1] ?? ' '
      const body = record.slice(3)
      let origPath: string | null = null
      // A rename/copy in -z puts the NEW path in this record and the ORIGINAL path in the
      // NEXT NUL-separated record (verified against real git: `R  new\0old\0`). -z never quotes.
      if (x === 'R' || x === 'C' || y === 'R' || y === 'C') {
        const previous = records[index + 1]
        if (previous !== undefined && previous.length > 0) {
          origPath = previous
          index += 1
        }
      }
      const staged = x !== ' ' && x !== '?'
      const worktree = y !== ' ' && y !== '?'
      const untracked = x === '?' && y === '?'
      files.push({
        path: body,
        origPath,
        indexStatus: x === '?' ? null : x,
        worktreeStatus: untracked ? null : y,
        staged,
        unstaged: worktree || untracked,
        untracked
      })
    }
    if (branch === null && !detached) {
      branch = 'main'
    }
    return { isRepo: true, branch, upstream, detached, ahead, behind, files }
  }

  // ── staging ───────────────────────────────────────────────────────────────

  #relativeOf(path: string): string {
    const absolute = this.#confine(path)
    return this.#toRelative(absolute)
  }

  async stage(paths: readonly string[]): Promise<void> {
    return this.#mutations.run(() => this.#stage(paths))
  }

  async #stage(paths: readonly string[]): Promise<void> {
    const clean = paths.map((path) => this.#relativeOf(path))
    await this.#runOk(['add', '--', ...clean])
    this.#emitStatus()
  }

  async unstage(paths: readonly string[]): Promise<void> {
    return this.#mutations.run(() => this.#unstage(paths))
  }

  async #unstage(paths: readonly string[]): Promise<void> {
    const clean = paths.map((path) => this.#relativeOf(path))
    const outcome = await this.#run(['restore', '--staged', '--', ...clean])
    if (outcome.exitCode !== 0) {
      // Older git falls back to reset HEAD -- <paths>.
      await this.#runOk(['reset', 'HEAD', '--', ...clean])
    }
    this.#emitStatus()
  }

  async discard(paths: readonly string[]): Promise<void> {
    return this.#mutations.run(() => this.#discard(paths))
  }

  async #discard(paths: readonly string[]): Promise<void> {
    // §23: snapshot what we are about to throw away so the user can recover it within 7 days.
    await this.#snapshotForRecovery(paths)
    const status = await this.getStatus()
    const byPath = new Map(status.files.map((entry) => [entry.path, entry]))
    const restored: string[] = []
    for (const path of paths) {
      const entry = byPath.get(path)
      if (entry === undefined) continue
      if (entry.untracked) {
        // Untracked "discard" = the file never existed in git — send it to
        // the OS recycle bin instead of hard-deleting (RULE C).
        const { shell } = await import('electron')
        await shell.trashItem(this.#confine(path)).catch(() => {
          throw new CodeGitError('E-GIT-DISCARD', `The untracked file could not be moved to the recycle bin: ${path}`)
        })
      } else {
        restored.push(path)
      }
    }
    if (restored.length > 0) {
      const outcome = await this.#run(['checkout', 'HEAD', '--', ...restored])
      if (outcome.exitCode !== 0) {
        const message = outcome.stderr.trim() || 'checkout HEAD failed'
        throw new CodeGitError('E-GIT-DISCARD', firstLineOf(message).slice(0, 400))
      }
    }
    this.#emitStatus()
  }


  // ── diff (contents, rendered by the renderer's diff editor) ──────────────

  async diff(input: CodeGitDiffInput): Promise<CodeGitDiff> {
    const root = this.#requireRoot()
    const relative = this.#relativeOf(input.path)
    const status = await this.getStatus()
    const entry = status.files.find((file) => file.path === relative) ?? null

    if (entry === null) {
      throw new CodeGitError('E-GIT-CLEAN', 'The file has no changes to diff.')
    }

    const headContent = await this.#gitShow(`HEAD:${relative}`)
    let original = headContent ?? ''
    let modified = ''

    if (input.staged) {
      const indexContent = await this.#gitShow(`:${relative}`)
      modified = indexContent ?? ''
    } else {
      const worktree = await readFile(join(root, relative.split('/').join(sep)), 'utf8').catch(() => null)
      modified = worktree ?? ''
    }
    if (entry.worktreeStatus === 'D' && !input.staged) modified = ''

    const isBinary =
      original.slice(0, 8_000).includes('\u0000') || modified.slice(0, 8_000).includes('\u0000')

    // numstat gives honest line counts without parsing a patch.
    let additions = 0
    let deletions = 0
    const numstat = await this.#run([
      'diff',
      ...(input.staged ? ['--cached'] : []),
      '--numstat',
      '--',
      relative
    ])
    if (numstat.exitCode === 0) {
      const firstLine = numstat.stdout.trim().split('\n')[0] ?? ''
      const parts = firstLine.trim().split('\t')
      const adds = parts[0]
      const dels = parts[1]
      if (parts.length >= 3 && adds !== undefined && dels !== undefined) {
        additions = adds === '-' ? 0 : Number(adds)
        deletions = dels === '-' ? 0 : Number(dels)
      }
    }

    return {
      path: relative,
      original: original.slice(0, MAX_DIFF_BYTES),
      modified: modified.slice(0, MAX_DIFF_BYTES),
      isBinary,
      untracked: entry.untracked,
      deleted: entry.worktreeStatus === 'D' || entry.indexStatus === 'D',
      additions,
      deletions
    }
  }

  /** `git show <rev>`; null when the revision does not have the path. */
  async #gitShow(revisionPath: string): Promise<string | null> {
    const outcome = await this.#run(['show', revisionPath])
    if (outcome.exitCode !== 0) return null
    return outcome.stdout
  }

  // ── commit, log, branches, network ───────────────────────────────────────

  async commit(input: { message: string; stageAll: boolean; author?: { name: string; email: string } | undefined }): Promise<void> {
    return this.#mutations.run(() => this.#commit(input))
  }

  async #commit(input: { message: string; stageAll: boolean; author?: { name: string; email: string } | undefined }): Promise<void> {
    if (input.stageAll) {
      await this.#runOk(['add', '-A'])
    }
    const identity = input.author ? ['-c', `user.name=${input.author.name}`, '-c', `user.email=${input.author.email}`] : []
    const outcome = await this.#run([...identity, 'commit', '-m', input.message])
    if (outcome.exitCode !== 0) {
      const message = outcome.stderr.trim() || 'commit failed'
      throw new CodeGitError('E-GIT-COMMIT', firstLineOf(message).slice(0, 400))
    }
    this.#emitStatus()
  }

  async log(input: { limit: number; skip?: number }): Promise<CodeGitLog> {
    const isRepo = await this.#isRepo()
    if (!isRepo) return { entries: [], truncated: false }
    // %x1f field sep, %x1e record sep — values can contain any other byte.
    const skip = input.skip ?? 0
    const output = await this.#runOk([
      'log', '--pretty=format:%H%x1f%h%x1f%an%x1f%ae%x1f%at%x1f%s%x1f%D%x1e',
      '-n', String(input.limit),
      ...(skip > 0 ? ['--skip', String(skip)] : [])
    ])
    const entries: CodeGitLogEntry[] = []
    for (const record of output.split('\u001e')) {
      const trimmed = record.trim()
      if (trimmed.length === 0) continue
      const fields = trimmed.split('\u001f')
      const hash = fields[0]
      const shortHash = fields[1]
      const author = fields[2]
      const email = fields[3]
      const timestamp = fields[4]
      const subject = fields[5]
      const refs = fields[6]
      if (hash === undefined || shortHash === undefined || author === undefined || email === undefined ||
          timestamp === undefined || subject === undefined) continue
      entries.push({
        hash,
        shortHash,
        author,
        email,
        timestamp: Number(timestamp),
        subject,
        refs: refs === undefined || refs.length === 0 ? [] : refs.split(', ').filter((ref) => ref.length > 0)
      })
    }
    return { entries, truncated: entries.length >= input.limit }
  }

  async branches(): Promise<CodeGitBranches> {
    const isRepo = await this.#isRepo()
    if (!isRepo) return { branches: [], current: null }
    const output = await this.#runOk(['branch', '--format=%(refname:short)%09%(upstream:short)%09%(HEAD)'])
    const branchList: CodeGitBranch[] = []
    let current: string | null = null
    for (const line of output.split('\n')) {
      if (line.trim().length === 0) continue
      const fields = line.split('\t')
      const name = fields[0]
      if (name === undefined) continue
      const upstream = fields[1]
      const head = fields[2]
      const isCurrent = head?.trim() === '*'
      if (isCurrent) current = name
      branchList.push({
        name,
        current: isCurrent,
        upstream: upstream === undefined || upstream.length === 0 ? null : upstream
      })
    }
    return { branches: branchList, current }
  }

  async checkout(name: string, stash = false): Promise<void> {
    return this.#mutations.run(() => this.#checkout(name, stash))
  }

  /**
   * Switches branches. With `stash` the service saves a dirty tree first and restores it if the
   * checkout then fails, so a "Stash & switch" never loses the user's changes (git keeps the
   * stash even if a later `pop` conflicts). Plain checkout keeps git's normal behaviour.
   */
  async #checkout(name: string, stash: boolean): Promise<void> {
    if (!stash) {
      await this.#runOk(['checkout', name])
      this.#emitStatus()
      return
    }
    const status = await this.getStatus()
    const dirty = status.files.length > 0
    if (dirty) {
      await this.#runOk(['stash', 'push', '-m', `sxclaw: switch to ${name}`])
    }
    const outcome = await this.#run(['checkout', name])
    if (outcome.exitCode !== 0) {
      // Restore what we stashed; the stash survives even if this pop conflicts.
      if (dirty) await this.#run(['stash', 'pop'])
      const message = outcome.stderr.trim() || 'checkout failed'
      throw new CodeGitError('E-GIT-COMMAND', firstLineOf(message).slice(0, 400))
    }
    this.#emitStatus()
  }

  /** Amends the previous commit (rewrites history). `--no-edit` folds staged changes in. */
  async amendCommit(input: { message?: string | undefined }): Promise<void> {
    return this.#mutations.run(() => this.#amendCommit(input))
  }

  async #amendCommit(input: { message?: string | undefined }): Promise<void> {
    const args = input.message === undefined
      ? ['commit', '--amend', '--no-edit']
      : ['commit', '--amend', '-m', input.message]
    const outcome = await this.#run(args)
    if (outcome.exitCode !== 0) {
      const message = outcome.stderr.trim() || 'amend failed'
      throw new CodeGitError('E-GIT-COMMIT', firstLineOf(message).slice(0, 400))
    }
    this.#emitStatus()
  }

  /** Reset the current branch to `to`. `hard` DISCARDS worktree changes (the UI confirms it). */
  async reset(input: { mode: 'soft' | 'mixed' | 'hard'; to: string }): Promise<void> {
    return this.#mutations.run(() => this.#reset(input))
  }

  async #reset(input: { mode: 'soft' | 'mixed' | 'hard'; to: string }): Promise<void> {
    const outcome = await this.#run(['reset', `--${input.mode}`, input.to])
    if (outcome.exitCode !== 0) {
      const message = outcome.stderr.trim() || 'reset failed'
      throw new CodeGitError('E-GIT-COMMAND', firstLineOf(message).slice(0, 400))
    }
    this.#emitStatus()
  }

  /** Lists configured remotes (read-only; `git remote -v`). */
  async remotes(): Promise<CodeGitRemotes> {
    if (!(await this.#isRepo())) return { remotes: [] }
    const output = await this.#runOk(['remote', '-v'])
    const byName = new Map<string, { name: string; fetchUrl: string; pushUrl: string }>()
    for (const line of output.split('\n')) {
      const match = /^(\S+)\s+(\S+)\s+\((fetch|push)\)\s*$/.exec(line)
      if (match === null) continue
      const name = match[1] ?? ''
      const url = match[2] ?? ''
      const kind = match[3]
      const entry = byName.get(name) ?? { name, fetchUrl: '', pushUrl: '' }
      if (kind === 'fetch') entry.fetchUrl = url
      else entry.pushUrl = url
      byName.set(name, entry)
    }
    return { remotes: [...byName.values()].map((remote) => ({ name: remote.name, fetchUrl: remote.fetchUrl, pushUrl: remote.pushUrl !== '' ? remote.pushUrl : remote.fetchUrl })) }
  }

  async addRemote(input: { name: string; url: string }): Promise<void> {
    return this.#mutations.run(() => this.#addRemote(input))
  }

  async #addRemote(input: { name: string; url: string }): Promise<void> {
    const outcome = await this.#run(['remote', 'add', input.name, input.url])
    if (outcome.exitCode !== 0) {
      const message = outcome.stderr.trim() || 'remote add failed'
      throw new CodeGitError('E-GIT-REMOTE', firstLineOf(message).slice(0, 400))
    }
    this.#emitStatus()
  }

  async removeRemote(name: string): Promise<void> {
    return this.#mutations.run(() => this.#removeRemote(name))
  }

  /** Detects an in-progress operation from `.git` and lists the currently conflicted paths. */
  async operation(): Promise<CodeGitOperationState> {
    if (!(await this.#isRepo())) return { kind: null, conflicted: [] }
    const kind = await this.#detectOperation()
    if (kind === null) return { kind: null, conflicted: [] }
    const status = await this.getStatus()
    const conflicted = status.files
      .filter((file) => file.indexStatus === 'U' || file.worktreeStatus === 'U')
      .map((file) => file.path)
    return { kind, conflicted }
  }

  async #detectOperation(): Promise<CodeGitOperationState['kind']> {
    const gitDir = join(this.#requireRoot(), '.git')
    const has = async (name: string): Promise<boolean> => {
      try { await stat(join(gitDir, name)); return true } catch { return false }
    }
    if (await has('MERGE_HEAD')) return 'merge'
    if (await has('rebase-merge') || await has('rebase-apply')) return 'rebase'
    if (await has('CHERRY_PICK_HEAD')) return 'cherry-pick'
    if (await has('REVERT_HEAD')) return 'revert'
    return null
  }

  /** Aborts the in-progress operation (`git <kind> --abort`). */
  /** §23: write a one-slot recovery snapshot of the paths a discard is about to touch. */
  async #snapshotForRecovery(paths: readonly string[]): Promise<void> {
    const dir = this.#discardDir()
    if (dir === null || paths.length === 0) return
    const files: DiscardManifestFile[] = []
    for (const path of paths) {
      try {
        const bytes = await readFile(this.#confine(path))
        files.push({ path, existed: true, blob: bytes.toString('base64') })
      } catch {
        files.push({ path, existed: false, blob: null })
      }
    }
    try {
      await mkdir(dir, { recursive: true })
      await writeFile(join(dir, 'manifest.json'), JSON.stringify({ createdAt: Date.now(), workspaceRoot: this.#requireRoot(), files }), 'utf8')
    } catch {
      // Recovery is best-effort; a failed snapshot must never block the discard itself.
    }
  }

  #discardDir(): string | null {
    const base = this.#options.discardStorePath
    return base === undefined ? null : join(base, 'last-discard')
  }

  /** Whether a recoverable (≤7 day, same-workspace) discard exists, and how many files. */
  async discardState(): Promise<CodeGitDiscardState> {
    const manifest = await this.#readDiscardManifest()
    return manifest === null ? { available: false, fileCount: 0 } : { available: true, fileCount: manifest.files.length }
  }

  /** Restores the last discarded files. Returns how many were written back. */
  async recoverDiscard(): Promise<{ restored: number }> {
    return this.#mutations.run(() => this.#recoverDiscard())
  }

  async #recoverDiscard(): Promise<{ restored: number }> {
    const manifest = await this.#readDiscardManifest()
    if (manifest === null) return { restored: 0 }
    let restored = 0
    for (const file of manifest.files) {
      if (!file.existed || file.blob === null) continue
      const target = this.#confine(file.path)
      await mkdir(dirname(target), { recursive: true })
      await writeFile(target, Buffer.from(file.blob, 'base64'))
      restored += 1
    }
    const dir = this.#discardDir()
    if (dir !== null) await rm(dir, { recursive: true, force: true }).catch(() => undefined)
    this.#emitStatus()
    return { restored }
  }

  async #readDiscardManifest(): Promise<{ readonly files: readonly DiscardManifestFile[] } | null> {
    const dir = this.#discardDir()
    if (dir === null) return null
    try {
      const parsed = JSON.parse(await readFile(join(dir, 'manifest.json'), 'utf8')) as {
        createdAt?: unknown; workspaceRoot?: unknown; files?: unknown
      }
      if (typeof parsed.createdAt !== 'number' || typeof parsed.workspaceRoot !== 'string' || !Array.isArray(parsed.files)) return null
      if (Date.now() - parsed.createdAt > DISCARD_RETENTION_MS) return null
      // Recovery only applies to the workspace the discard happened in.
      if (parsed.workspaceRoot !== this.#requireRoot()) return null
      const files = parsed.files.filter((entry): entry is DiscardManifestFile =>
        typeof entry === 'object' && entry !== null &&
        typeof (entry as DiscardManifestFile).path === 'string' &&
        typeof (entry as DiscardManifestFile).existed === 'boolean' &&
        (typeof (entry as DiscardManifestFile).blob === 'string' || (entry as DiscardManifestFile).blob === null)
      )
      return { files }
    } catch {
      return null
    }
  }

  async abortOperation(kind: Exclude<CodeGitOperationState['kind'], null>): Promise<void> {
    return this.#mutations.run(() => this.#abortOperation(kind))
  }

  async #abortOperation(kind: Exclude<CodeGitOperationState['kind'], null>): Promise<void> {
    const outcome = await this.#run([kind, '--abort'])
    if (outcome.exitCode !== 0) {
      const message = outcome.stderr.trim() || 'abort failed'
      throw new CodeGitError('E-GIT-COMMAND', firstLineOf(message).slice(0, 400))
    }
    this.#emitStatus()
  }

  /**
   * Continues the in-progress operation once its conflicts are resolved. Rebase/cherry-pick/revert
   * use `--continue` (with a no-op editor so git never blocks on `GIT_EDITOR`); a merge is finished
   * by committing the resolved worktree.
   */
  async continueOperation(kind: Exclude<CodeGitOperationState['kind'], null>): Promise<void> {
    return this.#mutations.run(() => this.#continueOperation(kind))
  }

  async #continueOperation(kind: Exclude<CodeGitOperationState['kind'], null>): Promise<void> {
    const outcome = kind === 'merge'
      ? await this.#run(['commit', '--no-edit'])
      : await this.#run([kind, '--continue'], RUN_TIMEOUT_MS, { GIT_EDITOR: 'true' })
    if (outcome.exitCode !== 0) {
      const message = outcome.stderr.trim() || 'continue failed'
      throw new CodeGitError('E-GIT-COMMAND', firstLineOf(message).slice(0, 400))
    }
    this.#emitStatus()
  }

  /** Cherry-picks a commit onto the current branch (conflicts surface via `operation()`). */
  async cherryPick(hash: string): Promise<void> {
    return this.#mutations.run(() => this.#cherryPick(hash))
  }

  async #cherryPick(hash: string): Promise<void> {
    const outcome = await this.#run(['cherry-pick', hash])
    if (outcome.exitCode !== 0) {
      const message = outcome.stderr.trim() || 'cherry-pick failed'
      throw new CodeGitError('E-GIT-COMMAND', firstLineOf(message).slice(0, 400))
    }
    this.#emitStatus()
  }

  async #removeRemote(name: string): Promise<void> {
    const outcome = await this.#run(['remote', 'remove', name])
    if (outcome.exitCode !== 0) {
      const message = outcome.stderr.trim() || 'remote remove failed'
      throw new CodeGitError('E-GIT-REMOTE', firstLineOf(message).slice(0, 400))
    }
    this.#emitStatus()
  }

  async renameRemote(from: string, to: string): Promise<void> {
    return this.#mutations.run(() => this.#renameRemote(from, to))
  }

  async #renameRemote(from: string, to: string): Promise<void> {
    const outcome = await this.#run(['remote', 'rename', from, to])
    if (outcome.exitCode !== 0) {
      const message = outcome.stderr.trim() || 'remote rename failed'
      throw new CodeGitError('E-GIT-REMOTE', firstLineOf(message).slice(0, 400))
    }
    this.#emitStatus()
  }

  async setRemoteUrl(name: string, url: string): Promise<void> {
    return this.#mutations.run(() => this.#setRemoteUrl(name, url))
  }

  async #setRemoteUrl(name: string, url: string): Promise<void> {
    const outcome = await this.#run(['remote', 'set-url', name, url])
    if (outcome.exitCode !== 0) {
      const message = outcome.stderr.trim() || 'remote set-url failed'
      throw new CodeGitError('E-GIT-REMOTE', firstLineOf(message).slice(0, 400))
    }
    this.#emitStatus()
  }

  async createBranch(input: { name: string; checkout: boolean }): Promise<void> {
    return this.#mutations.run(() => this.#createBranch(input))
  }

  async #createBranch(input: { name: string; checkout: boolean }): Promise<void> {
    if (input.checkout) {
      await this.#runOk(['checkout', '-b', input.name])
    } else {
      await this.#runOk(['branch', input.name])
    }
    this.#emitStatus()
  }

  /**
   * Deletes a branch. Safe by default (`-d`): git refuses an unmerged branch and the
   * checked-out branch, so a mistaken delete cannot lose work. `force` runs `-D` and is the
   * caller's explicit, confirmed choice — the UI only reaches it through a typed confirmation.
   */
  async deleteBranch(name: string, force = false): Promise<void> {
    return this.#mutations.run(() => this.#deleteBranch(name, force))
  }

  async #deleteBranch(name: string, force: boolean): Promise<void> {
    const outcome = await this.#run(['branch', force ? '-D' : '-d', name])
    if (outcome.exitCode !== 0) {
      const message = outcome.stderr.trim() || 'branch delete failed'
      throw new CodeGitError('E-GIT-BRANCH', firstLineOf(message).slice(0, 400))
    }
    this.#emitStatus()
  }

  async renameBranch(from: string, to: string): Promise<void> {
    return this.#mutations.run(() => this.#renameBranch(from, to))
  }

  async #renameBranch(from: string, to: string): Promise<void> {
    const outcome = await this.#run(['branch', '-m', from, to])
    if (outcome.exitCode !== 0) {
      const message = outcome.stderr.trim() || 'branch rename failed'
      throw new CodeGitError('E-GIT-BRANCH', firstLineOf(message).slice(0, 400))
    }
    this.#emitStatus()
  }

  /** Sets a branch's upstream (`git branch --set-upstream-to`), or clears it with null. */
  async setBranchUpstream(branch: string, upstream: string | null): Promise<void> {
    return this.#mutations.run(() => this.#setBranchUpstream(branch, upstream))
  }

  async #setBranchUpstream(branch: string, upstream: string | null): Promise<void> {
    const outcome = upstream === null
      ? await this.#run(['branch', '--unset-upstream', branch])
      : await this.#run(['branch', `--set-upstream-to=${upstream}`, branch])
    if (outcome.exitCode !== 0) {
      const message = outcome.stderr.trim() || 'set-upstream failed'
      throw new CodeGitError('E-GIT-BRANCH', firstLineOf(message).slice(0, 400))
    }
    this.#emitStatus()
  }

  async stashSave(): Promise<void> {
    return this.#mutations.run(() => this.#stashSave())
  }

  async #stashSave(): Promise<void> {
    const outcome = await this.#run(['stash', 'push', '-m', 'sxclaw stash'])
    if (outcome.exitCode !== 0) {
      const message = outcome.stderr.trim() || 'stash failed'
      throw new CodeGitError('E-GIT-STASH', firstLineOf(message).slice(0, 400))
    }
    this.#emitStatus()
  }

  async stashList(): Promise<CodeGitStashList> {
    if (!(await this.#isRepo())) return { stashes: [] }
    const output = await this.#runOk(['stash', 'list', '--format=%gd%x1f%s'])
    const stashes: { index: number; subject: string }[] = []
    for (const line of output.split('\n')) {
      if (line.trim().length === 0) continue
      const fields = line.split('\u001f')
      const match = /(\d+)/.exec(fields[0] ?? '')
      const index = match === null ? stashes.length : Number(match[1])
      stashes.push({ index, subject: (fields[1] ?? '').slice(0, 400) })
      if (stashes.length >= 200) break
    }
    return { stashes }
  }

  async stashPop(): Promise<void> {
    return this.#mutations.run(() => this.#stashPop())
  }

  async #stashPop(): Promise<void> {
    const outcome = await this.#run(['stash', 'pop'])
    if (outcome.exitCode !== 0) {
      const message = outcome.stderr.trim() || 'stash pop failed'
      throw new CodeGitError('E-GIT-STASH', firstLineOf(message).slice(0, 400))
    }
    this.#emitStatus()
  }

  /** Drops a stash without applying it (stash@{index}). */
  async stashDrop(index: number): Promise<void> {
    return this.#mutations.run(() => this.#stashDrop(index))
  }

  async #stashDrop(index: number): Promise<void> {
    const outcome = await this.#run(['stash', 'drop', `stash@{${index}}`])
    if (outcome.exitCode !== 0) {
      const message = outcome.stderr.trim() || 'stash drop failed'
      throw new CodeGitError('E-GIT-STASH', firstLineOf(message).slice(0, 400))
    }
    this.#emitStatus()
  }

  /**
   * Pushes the current branch. With `setUpstream` (used when the branch has no upstream yet) it
   * publishes to the FIRST remote and records the upstream, so a locally-created branch can be
   * pushed without a detached error. Falls back to a plain `git push` when there is nothing to
   * target (no remote / detached HEAD).
   */
  async push(setUpstream = false): Promise<void> {
    return this.#mutations.run(() => this.#push(setUpstream))
  }

  async #push(setUpstream: boolean): Promise<void> {
    if (setUpstream) {
      const branch = (await this.getStatus()).branch
      const remote = (await this.remotes()).remotes[0]?.name
      if (branch !== null && remote !== undefined) {
        const outcome = await this.#run(['push', '--set-upstream', remote, branch], NETWORK_RUN_MS)
        if (outcome.exitCode !== 0) {
          const message = outcome.stderr.trim() || 'push failed'
          throw new CodeGitError('E-GIT-COMMAND', firstLineOf(message).slice(0, 400))
        }
        this.#emitStatus()
        return
      }
    }
    await this.#runOk(['push'], NETWORK_RUN_MS)
    this.#emitStatus()
  }

  async pull(): Promise<void> {
    return this.#mutations.run(() => this.#pull())
  }

  async #pull(): Promise<void> {
    await this.#runOk(['pull'], NETWORK_RUN_MS)
    this.#emitStatus()
  }

  async fetch(): Promise<void> {
    return this.#mutations.run(() => this.#fetch())
  }

  async #fetch(): Promise<void> {
    await this.#runOk(['fetch'], NETWORK_RUN_MS)
    this.#emitStatus()
  }

  async githubAccounts(login: boolean): Promise<string[]> {
    // Authentication belongs to the OS credential store and must not inherit repository config.
    const args = ['credential-manager', 'github']
    if (login) {
      const result = await this.#run([...args, 'login', '--browser'], 300_000, { GCM_INTERACTIVE: 'always' }, homedir())
      if (result.exitCode !== 0) throw new CodeGitError('E-GIT-GITHUB', 'GitHub sign-in did not complete. Check Git Credential Manager and finish authorization in the browser.')
    }
    const accounts = await this.#run([...args, 'list', '--no-ui'], 15_000, undefined, homedir())
    if (accounts.exitCode !== 0) throw new CodeGitError('E-GIT-GITHUB', 'Git Credential Manager is required. Install it with Git for Windows to connect a GitHub account.')
    return accounts.stdout.split(/\r?\n/u).map(line => line.trim()).filter(line => /^[a-z0-9][a-z0-9-]{0,38}$/iu.test(line))
  }

  async init(): Promise<CodeGitStatus> {
    return this.#mutations.run(() => this.#init())
  }

  async #init(): Promise<CodeGitStatus> {
    const outcome = await this.#run(['init'])
    if (outcome.exitCode !== 0) {
      throw new CodeGitError('E-GIT-INIT', outcome.stderr.trim() || 'git init failed')
    }
    this.#emitStatus()
    return await this.getStatus()
  }
}

