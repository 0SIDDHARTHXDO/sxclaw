import { readCapture } from './renderdoc-capture'
import { inspectAndroidArchive } from './android-archive'
/**
 * Code workspace service (PRDIDE PHASE 2 — filesystem backbone).
 *
 * Three rules shape this file, mirroring ide-service.ts:
 *
 *  1. **Paths are confined to the workspace.** Every relative path from the
 *     renderer goes through `resolveWorkspacePath`, which fails closed on
 *     traversal, absolute outsiders, and symlink escapes. The renderer never
 *     sends absolute paths and the service never trusts one.
 *
 *  2. **The workspace pointer is shared, not duplicated.** Opening a folder
 *     here writes the same settings row the chat tools and ide-service read,
 *     via the injected `getWorkspace`/`setWorkspace` pair. `code_workspaces`
 *     only adds recents and per-workspace UI state.
 *
 *  3. **Refusal is explicit.** Too-large files, binary files, missing
 *     targets, and hash conflicts are typed errors with stable codes — never
 *     empty content that reads as a real file.
 */

import { spawn } from 'node:child_process'
import { createRequire } from 'node:module'
import { createHash, randomUUID } from 'node:crypto'
import { watch, type FSWatcher } from 'node:fs'
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs'
import { open, mkdir, readdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises'
import { basename, dirname, isAbsolute, join, relative, resolve } from 'node:path'
import { windowsTaskJobPath } from './windows-task-job'
import type { OpenAssistDatabase } from '@openassist/database'
import { resolveWorkspacePath, toWorkspaceRelative, WorkspacePathError } from '@openassist/tools'
import type {
  CodeEvent,
  CodeFsCloneData,
  CodeFsCloneInput,
  CodeFsCreateInput,
  CodeFsCreateProjectData,
  CodeFsCreateProjectInput,
  CodeFsEntry,
  CodeFsList,
  CodeFsListInput,
  CodeFsMoveInput,
  CodeFsPathInput,
  CodeFsRead,
  CodeFsRenameInput,
  CodeFsSearchInput,
  CodeFsWrite,
  CodeFsWriteInput,
  CodeSearchData,
  CodeSearchHit,
  CodeState,
  CodeUiStateInput,
  CodeWorkspaceId,
  Workspace
} from '@openassist/shared-contracts'
import { codeUiStateSchema, isSafeGitCloneUrl, parseSxclawProjectMetadata, CODE_MAX_READ_BYTES, CODE_MAX_SEARCH_FILE_BYTES } from '@openassist/shared-contracts'
import { isProjectTemplate, projectTemplateFiles, type TemplateFile } from './code-project-templates'
import { classifyBurst, gradleGeneratedOnly, markSelfWrites, normaliseWatchPath, type SelfWriteMarker } from './watch-origin'
import { sanitiseEnv } from './process-utils'

/** A structured failure the IPC layer turns into an `ok: false` result. */
export class CodeServiceError extends Error {
  readonly code: string

  constructor(code: string, message: string) {
    super(message)
    this.name = 'CodeServiceError'
    this.code = code
  }
}

type RecentKind = NonNullable<import('@openassist/shared-contracts').CodeState['recents'][number]['kind']>

/** A bounded library badge probe; never a full project scan. */
const detectRecentKind = (root: string): RecentKind | null => {
  try {
    if (!statSync(root).isDirectory()) return null
    if (existsSync(join(root, 'pubspec.yaml'))) {
      try {
        return /(^|\n)\s*flutter\s*:/u.test(readFileSync(join(root, 'pubspec.yaml'), 'utf8')) ? 'flutter' : 'dart'
      } catch {
        return null
      }
    }
    if (existsSync(join(root, 'package.json'))) return 'node'
    if (existsSync(join(root, 'pyproject.toml')) || existsSync(join(root, 'requirements.txt'))) return 'python'
    if (existsSync(join(root, 'Cargo.toml'))) return 'rust'
    if (existsSync(join(root, 'go.mod'))) return 'go'
    if (existsSync(join(root, 'composer.json'))) return 'php'
    if (existsSync(join(root, 'Gemfile'))) return 'ruby'
    if (existsSync(join(root, 'CMakeLists.txt'))) return 'cpp'
    const names = readdirSync(root)
    if (names.some((name) => name.endsWith('.csproj'))) return 'csharp'
    if (existsSync(join(root, 'app', 'build.gradle')) || existsSync(join(root, 'app', 'build.gradle.kts'))) return 'android'
    if (existsSync(join(root, 'pom.xml')) || existsSync(join(root, 'build.gradle')) || existsSync(join(root, 'build.gradle.kts'))) return 'java'
    if (existsSync(join(root, 'index.html'))) return 'web'
    return null
  } catch {
    return null
  }
}

/**
 * How template files reach disk. The production default writes every file with `wx`
 * (never clobber); tests inject a writer to simulate a mid-write failure deterministically.
 */
export type TemplateWriter = (
  projectDir: string,
  files: readonly TemplateFile[],
  mode: 'create' | 'resume'
) => Promise<void>

// Never let a workspace or a machine-specific PATH supply the default search
// executable. Electron must launch the real unpacked copy outside the ASAR.
export function resolveRipgrepBinary(): string | null {
  try {
    const {rgPath} = createRequire(import.meta.url)('@vscode/ripgrep') as {rgPath?: unknown}
    if (typeof rgPath === 'string' && isAbsolute(rgPath)) {
      const binary = rgPath.replace(/\bapp\.asar([\\/])/u,'app.asar.unpacked$1')
      if (existsSync(binary)) return binary
    }
  } catch { /* The in-process scanner is available on unsupported hosts. */ }
  return null
}

export interface CodeWorkspaceServiceOptions {
  readonly database: OpenAssistDatabase
  /** The shared workspace pointer (settings row), same one the tools read. */
  readonly getWorkspace: () => Workspace | null
  readonly setWorkspace: (workspace: Workspace | null) => void
  /** Session H: refuse a project already owned by another native window. */
  readonly guardWorkspace?: (path: string) => void
  /** Native folder picker; resolves undefined when the user cancels. */
  readonly pickFolder: () => Promise<string | undefined>
  readonly trashItem: (absolutePath: string) => Promise<void>
  readonly onEvent: (event: CodeEvent) => void
  /**
   * Omit to use packaged ripgrep. Pass null to always walk files in process.
   */
  readonly ripgrepPath?: string | null
  /** Allows tests to drive a hung or partially responsive child without sleeping. */
  readonly spawnSearch?: typeof spawn
  /** Test seam for failure recovery; production uses the built-in `wx` writer. */
  readonly templateWriter?: TemplateWriter
  /**
   * Git binary used for `cloneRepository` (FR-CODE-003). Overridable in tests;
   * defaults to `git` from PATH. Clone runs *before* a workspace exists, so it
   * lives here rather than in the workspace-bound git service.
   */
  readonly gitExecutable?: string
  /** Overridable in tests; defaults to process.env. */
  readonly baseEnv?: NodeJS.ProcessEnv
  /**
   * The composed environment for the current workspace, from the Environment Service
   * (E2's main rule: every process SXCLAW starts goes through the Env Composer).
   *
   * Two spawns in this service read it: the `git clone` that runs BEFORE a workspace
   * exists (which passes `null` as its workspace, so it composes the base plan), and the
   * ripgrep search, which runs inside the workspace and must find the same `rg` the rest
   * of the app uses.
   *
   * Both spawns previously passed NO env at all, so they inherited the parent's
   * environment in full - including any provider credential the user had exported.
   * Now they are sanitised, hook or no hook.
   */
  readonly getChildEnv?: (workspaceRoot: string | null) => Record<string, string>
}

/**
 * Built-in ignore list for Phase 2 (PRDIDE FR-CODE-007). Deliberately short
 * and conservative: only directories that are essentially never edited by
 * hand. .gitignore parsing arrives with the search upgrade in Phase 4.
 */
const IGNORED_DIRECTORY_NAMES: ReadonlySet<string> = new Set([
  '.git', 'node_modules', '__pycache__', '.venv', 'venv', 'target',
  'dist', 'out', 'build', '.next', '.nuxt', '.turbo', '.cache', 'coverage'
])

const SECRET_FILE_PATTERN = /(^\.env($|\.)|\.(pem|key|p12|pfx|keystore)$|^id_(rsa|dsa|ecdsa|ed25519)$)/i

const MAX_LIST_ENTRIES = 2_000
const MAX_SEARCH_WALK_FILES = 100_000
const sortNames = new Intl.Collator(undefined, { sensitivity: "base", numeric: true })
const WATCH_DEBOUNCE_MS = 120
/**
 * How long a self-write marker suppresses its own watch echo (FR-CODE-073).
 * Comfortably longer than the debounce so the echo is still attributable when
 * the burst flushes, yet short enough that a genuine outside edit to the same
 * path seconds later is correctly reported as external.
 */
const SELF_WRITE_TTL_MS = 2_000

const readdirSyncSafe = (dir: string): string[] => {
  try {
    return readdirSync(dir)
  } catch {
    return []
  }
}

const sha256 = (content: string | Buffer): string =>
  createHash('sha256').update(content).digest('hex')

const isSecretGuarded = (name: string): boolean => SECRET_FILE_PATTERN.test(name)

/** A network clone can be slow; give it a generous ceiling before we give up. */
const CLONE_TIMEOUT_MS = 180_000
/** `dotnet new` on first use can restore template packs; 3 minutes is generous. */
const DOTNET_TEMPLATE_TIMEOUT_MS = 180_000
const MAX_TEMPLATE_STDERR = 8_000
/** Cap accumulated git stderr so a chatty remote can never balloon memory. */
const MAX_CLONE_STDERR = 128_000

/** First line of multi-line text, safely (strict index access). */
const firstLineOf = (text: string): string => text.split('\n')[0] ?? text

/**
 * Strip `//user:token@` (or `//user@`) userinfo out of any text before it can
 * reach an error message, a log, or a diagnostic. A clone URL may carry a
 * personal-access token, and a credential must never be surfaced or persisted.
 */
const redactUrlCredentials = (text: string): string => text.replace(/\/\/[^/@\s]+@/g, '//')

/**
 * Derive a plain checkout folder name from a clone URL when the user gave none:
 * `https://host/owner/repo.git` → `repo`, `git@host:owner/repo.git` → `repo`.
 * Falls back to `repository` when nothing usable survives sanitisation.
 */
const deriveCloneFolderName = (url: string): string => {
  const withoutSuffix = url.trim().replace(/[/\\]+$/, '').replace(/\.git$/i, '')
  const segments = withoutSuffix.split(/[/\\:]/).filter((part) => part.length > 0)
  const last = segments[segments.length - 1] ?? ''
  const cleaned = last.replace(/[\u0000-\u001f\\/:*?"<>|]/g, '').trim()
  return cleaned.length > 0 && cleaned !== '.' && cleaned !== '..' ? cleaned : 'repository'
}

/**
 * The slice of ripgrep's `--json` protocol we consume. rg emits one NDJSON
 * object per line: `begin`/`end` bracket each file it opens, and `match` carries
 * the line and byte offsets we translate into a CodeSearchHit. Everything is
 * optional because the stream is untrusted parser output, not a guaranteed shape.
 */
interface RipgrepMatchData {
  readonly path?: { readonly text?: string }
  readonly line_number?: number
  readonly lines?: { readonly text?: string }
  readonly submatches?: readonly { readonly start?: number }[]
}
type RipgrepEvent =
  | { readonly type: 'match'; readonly data?: RipgrepMatchData }
  | { readonly type: 'summary'; readonly data?: {stats?: {searches?: number}} }
  | { readonly type: 'begin' | 'end' | 'context' }

/** Translates one rg `match` event into the same hit shape the walker produces. */
const ripgrepHit = (root: string, data: RipgrepMatchData | undefined): CodeSearchHit | null => {
  const rawPath = data?.path?.text
  const lineNumber = data?.line_number
  const start = data?.submatches?.[0]?.start
  if (typeof rawPath !== 'string' || typeof lineNumber !== 'number' || typeof start !== 'number') return null
  const absolutePath = isAbsolute(rawPath) ? rawPath : resolve(root, rawPath)
  const lineText = typeof data?.lines?.text === 'string' ? data.lines.text : ''
  return {
    file: toWorkspaceRelative(root, absolutePath),
    line: lineNumber,
    // ripgrep uses bytes, Monaco uses UTF-16 code units.
    column: Buffer.from(lineText).subarray(0, start).toString('utf8').length + 1,
    preview: lineText.trim().slice(0, 300)
  }
}

export class CodeWorkspaceService {
  readonly #options: CodeWorkspaceServiceOptions
  #panelSearch: AbortController | null = null
  #watcher: FSWatcher | null = null
  #watchTimer: NodeJS.Timeout | null = null
  // dir → the changed workspace-relative paths under it, collected across one
  // debounce window so each dir's burst can be classified self vs. external.
  #pendingChanges = new Map<string, Set<string>>()
  #renamedPaths = new Set<string>()
  #watchTimes = new Map<string, { first: number; last: number }>()
  // Recent paths WE wrote, with a TTL, so the watcher can suppress our own echo
  // and only surface genuine external changes (FR-CODE-073).
  #selfWrites: SelfWriteMarker[] = []

  constructor(options: CodeWorkspaceServiceOptions) {
    this.#options = options
    const workspace = this.#options.getWorkspace()
    if (workspace !== null) this.#startWatcher(workspace.path)
  }

  /**
   * The environment a clone or a search runs with.
   *
   * The composed plan when the Environment Service is wired in, otherwise the sanitised
   * inherited environment. `workspaceRoot` is `null` for the clone, which runs before a
   * workspace exists, and the real root for the search - so a workspace with a project
   * venv gets its own `rg` and a bare clone does not.
   */
  #childEnv(workspaceRoot: string | null): Record<string, string> {
    const composed = this.#options.getChildEnv?.(workspaceRoot)
    if (composed !== undefined) return sanitiseEnv(composed)
    return sanitiseEnv(this.#options.baseEnv ?? process.env)
  }

  // ── Workspace lifecycle ────────────────────────────────────────────────────

  /** Active workspace + recents in one payload; `missing` is statted live. */
  getState(): CodeState {
    const workspace = this.#options.getWorkspace()
    if (workspace !== null) {
      // A workspace chosen from the chat side still earns a recents row, so
      // the Code landing page reflects reality regardless of entry point.
      this.#options.database.code.upsertOpened(workspace.path, workspace.name)
    }
    const recents = this.#options.database.code.listRecent(20).map((row) => ({
      id: row.id,
      rootPath: row.rootPath,
      name: row.name,
      permissionLevel: row.permissionLevel,
      openedAt: row.openedAt,
      lastOpenedAt: row.lastOpenedAt,
      missing: !isDirectory(row.rootPath),
      kind: detectRecentKind(row.rootPath)
    }))
    return { workspace, recents }
  }

  async openFolder(input: { path?: string | undefined }): Promise<CodeState> {
    const selected = input.path ?? await this.#options.pickFolder()
    if (selected === undefined) return this.getState()
    if (!isDirectory(selected)) {
      throw new CodeServiceError('E-CODE-NOT-DIRECTORY', 'The selected path is not a folder on disk.')
    }
    const workspace: Workspace = { path: selected, name: basename(selected) || selected }
    this.#options.guardWorkspace?.(selected)
    this.#options.database.code.upsertOpened(selected, workspace.name)
    this.#options.setWorkspace(workspace)
    this.#startWatcher(selected)
    const state = this.getState()
    this.#options.onEvent({ type: 'state', state })
    return state
  }

  closeFolder(): CodeState {
    this.#stopWatcher()
    this.#options.setWorkspace(null)
    const state = this.getState()
    this.#options.onEvent({ type: 'state', state })
    return state
  }

  removeRecent(input: CodeWorkspaceId): CodeState {
    this.#options.database.code.remove(input.workspaceId)
    return this.getState()
  }

  // ── Filesystem operations ─────────────────────────────────────────────────

  async listDir(input: CodeFsListInput): Promise<CodeFsList> {
    const root = this.#requireRoot()
    const absoluteDir = this.#confine(input.dir)
    const dirStat = await stat(absoluteDir).catch(() => null)
    if (dirStat === null || !dirStat.isDirectory()) {
      throw new CodeServiceError('E-CODE-NOT-FOUND', 'The folder does not exist in the workspace.')
    }
    const dirents = await readdir(absoluteDir, { withFileTypes: true })
    // Sort all names before paging. Only read metadata for the requested page.
    const visible = dirents.filter(entry => entry.isFile() || (entry.isDirectory() &&
      (input.showIgnored || !IGNORED_DIRECTORY_NAMES.has(entry.name))))
    visible.sort((a,b) => Number(b.isDirectory()) - Number(a.isDirectory()) ||
      sortNames.compare(a.name,b.name) || (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))
    const offset = input.offset ?? 0
    const page = visible.slice(offset, offset + MAX_LIST_ENTRIES)
    const result = {dir: input.dir, total: visible.length, truncated: offset + page.length < visible.length}
    if (input.treeOnly) {
      // Use the already filtered Dirents. File metadata and subdirectory contents
      // are fetched only on demand. The full listing remains the default.
      // Dirent names are single path components. Normalize the confined parent
      // once, including inputs such as ./src, rather than resolving every child.
      const parent = toWorkspaceRelative(root, absoluteDir)
      const prefix = parent === '.' ? '' : parent + '/'
      const entries = page.map(entry => {
        const folder = entry.isDirectory()
        return {
          name: entry.name, path: prefix + entry.name,
          kind: folder ? 'directory' as const : 'file' as const,
          ignored: folder && IGNORED_DIRECTORY_NAMES.has(entry.name),
          secretGuarded: !folder && isSecretGuarded(entry.name)
        }
      })
      return {...result, treeOnly: true, entries}
    }
    const entries: CodeFsEntry[] = []
    for (let i = 0; i < page.length; i += 32) {
      const batch = await Promise.all(page.slice(i,i+32).map(entry => this.#entryFor(root, join(absoluteDir,entry.name))))
      entries.push(...batch)
    }
    return {...result, entries}
  }

  async inspectWorkspaceFile(input: CodeFsPathInput) {
    const handle = await open(this.#confine(input.path), 'r')
    try {
      const info = await handle.stat()
      if (!info.isFile()) throw new CodeServiceError('E-CODE-IS-DIRECTORY', 'Choose a regular file.')
      const buffer = Buffer.alloc(8192)
      const { bytesRead } = await handle.read(buffer, 0, buffer.length, 0)
      const bytes = buffer.subarray(0, bytesRead)
      const binary = bytes.includes(0) || /\.(dll|exe|lib|obj|pdb|so|dylib|a|o|class|jar|apk|aab|zip)$/iu.test(input.path)
      const sample = binary
        ? Array.from({ length: Math.ceil(Math.min(256, bytesRead) / 16) }, (_, i) =>
          (i * 16).toString(16).padStart(8, '0') + '  ' + (bytes.subarray(i * 16, i * 16 + 16).toString('hex').match(/../gu) ?? []).join(' ')).join('\n')
        : bytes.toString('utf8')
      const archive = /\.(apk|aab)$/iu.test(input.path) ? await inspectAndroidArchive(handle, info.size) : undefined
      const gpuCapture = /\.rdc$/iu.test(input.path) ? await readCapture(handle,info.size) : undefined
      return { ...(gpuCapture ? {gpuCapture} : {}), ...(archive ? { archive } : {}), size: info.size, modifiedAt: Math.round(info.mtimeMs), format: binary ? 'binary' as const : 'text' as const, sample }
    } finally { await handle.close() }
  }

  async readWorkspaceFile(input: CodeFsPathInput): Promise<CodeFsRead> {
    const absolutePath = this.#confine(input.path)
    const fileStat = await stat(absolutePath).catch(() => null)
    if (fileStat === null) {
      throw new CodeServiceError('E-CODE-NOT-FOUND', 'The file does not exist in the workspace.')
    }
    if (!fileStat.isFile()) {
      throw new CodeServiceError('E-CODE-IS-DIRECTORY', 'The path is a folder, not a file.')
    }
    if (/\.(dll|exe|lib|obj|pdb|so|dylib|a|o|class|jar|apk|aab|zip)$/iu.test(input.path)) {
      throw new CodeServiceError('E-CODE-BINARY', 'This file opens in the binary inspector.')
    }
    if (fileStat.size > CODE_MAX_READ_BYTES) {
      throw new CodeServiceError(
        'E-CODE-TOO-LARGE',
        `The file is larger than the ${Math.round(CODE_MAX_READ_BYTES / 1024 / 1024)} MB preview cap and was not loaded.`
      )
    }
    const buffer = await readFile(absolutePath)
    if (buffer.subarray(0, 8_000).includes(0)) {
      throw new CodeServiceError('E-CODE-BINARY', 'The file looks binary and cannot be previewed as text.')
    }
    return {
      path: input.path,
      content: buffer.toString('utf8'),
      hash: sha256(buffer),
      sizeBytes: fileStat.size,
      modifiedAt: Math.round(fileStat.mtimeMs),
      secretGuarded: isSecretGuarded(basename(absolutePath))
    }
  }

  async writeWorkspaceFile(input: CodeFsWriteInput): Promise<CodeFsWrite> {
    const absolutePath = this.#confine(input.path)
    if (Buffer.byteLength(input.content, 'utf8') > CODE_MAX_READ_BYTES) {
      throw new CodeServiceError('E-CODE-TOO-LARGE', 'The UTF-8 file would exceed the editor size limit. Nothing was written.')
    }
    if (input.expectedHash !== undefined) {
      const current = await readFile(absolutePath).catch(() => null)
      if (current === null) {
        throw new CodeServiceError('E-CODE-NOT-FOUND', 'The file no longer exists on disk.')
      }
      if (sha256(current) !== input.expectedHash) {
        throw new CodeServiceError(
          'E-CODE-CONFLICT',
          'The file changed on disk since it was read. Reopen it before saving over it.'
        )
      }
    }
    await mkdir(dirname(absolutePath), { recursive: true })
    await writeFile(absolutePath, input.content, 'utf8')
    this.#markSelfWrite(absolutePath)
    const fileStat = await stat(absolutePath)
    return {
      path: input.path,
      hash: sha256(input.content),
      sizeBytes: fileStat.size,
      modifiedAt: Math.round(fileStat.mtimeMs)
    }
  }

  async createEntry(input: CodeFsCreateInput): Promise<{ entry: CodeFsEntry }> {
    const root = this.#requireRoot()
    const absolutePath = this.#confine(input.path)
    const existing = await stat(absolutePath).catch(() => null)
    if (existing !== null) {
      throw new CodeServiceError('E-CODE-EXISTS', 'An entry with that name already exists.')
    }
    if (input.kind === 'directory') {
      await mkdir(absolutePath, { recursive: true })
    } else {
      await mkdir(dirname(absolutePath), { recursive: true })
      // 'wx' keeps a same-instant race from clobbering a file that appeared
      // between the existence check and the create.
      await writeFile(absolutePath, '', { encoding: 'utf8', flag: 'wx' })
    }
    this.#markSelfWrite(absolutePath)
    return { entry: await this.#entryFor(root, absolutePath) }
  }

  /**
   * Scaffold a new project from a built-in template (FR-CODE-004), then open it
   * as the workspace. `parentDir` is the absolute directory the new folder is
   * created inside; when omitted the native picker runs and a cancel returns
   * `{ created: false }` with the shared state untouched. The folder name is
   * re-validated for traversal here (the service is its own security boundary),
   * and an existing non-empty target is refused rather than merged into.
   */
  async createProject(input: CodeFsCreateProjectInput): Promise<CodeFsCreateProjectData> {
    const name = input.name.trim()
    if (
      name.length === 0 ||
      name.includes('/') ||
      name.includes('\\') ||
      name.includes('\0') ||
      name === '.' ||
      name === '..'
    ) {
      throw new CodeServiceError('E-CODE-INVALID-PATH', 'The project name must be a plain folder name.')
    }

    const parent = input.parentDir ?? await this.#options.pickFolder()
    if (parent === undefined) {
      // The user cancelled the picker — nothing changes, and the caller tells
      // this apart from a real scaffold by the `created` flag.
      return { created: false, projectPath: null, state: this.getState() }
    }
    if (!isAbsolute(parent) || !isDirectory(parent)) {
      throw new CodeServiceError('E-CODE-NOT-DIRECTORY', 'The destination is not a folder on disk.')
    }

    const projectDir = join(parent, name)
    const existing = await stat(projectDir).catch(() => null)
    if (existing !== null) {
      if (!existing.isDirectory()) {
        throw new CodeServiceError('E-CODE-EXISTS', 'A file with that name already exists in the destination.')
      }
      const contents = await readdir(projectDir)
      if (contents.length > 0) {
        throw new CodeServiceError('E-CODE-NOT-EMPTY', 'A folder with that name already exists and is not empty.')
      }
    }

    // PRD PRJ-006: every attempt after the collision checks is journaled so an
    // interrupted creation can be resumed without regenerating edited source.
    const creations = this.#options.database.projectCreations
    const creationId = randomUUID()
    creations.create({
      id: creationId,
      parentDir: parent,
      projectName: name,
      template: input.template,
      now: Date.now()
    })
    try {
      creations.setStage(creationId, 'generating', null, Date.now())
      await this.#materializeProject(projectDir, input.template, name, 'create', input.recordBrief)
      creations.setStage(creationId, 'written', null, Date.now())
      await this.#verifyCreatedProject(projectDir, input.template, name)
      creations.setStage(creationId, 'verified', null, Date.now())
      if (input.openInNewWindow) {
        // Session H: scaffold only. The caller opens the new project in another
        // native window; this window keeps its current workspace and editor state.
        creations.remove(creationId)
        return { created: true, projectPath: projectDir, state: this.getState() }
      }
      // Land the user inside the real project: reuse openFolder so the workspace
      // pointer, recents, watcher, and state event all follow the normal path.
      const state = await this.openFolder({ path: projectDir })
      creations.remove(creationId)
      return { created: true, projectPath: projectDir, state }
    } catch (error) {
      creations.setStage(creationId, 'failed', (error instanceof Error ? error.message : String(error)).slice(0, 500), Date.now())
      throw error
    }
  }

  /**
   * Creations this app started and did not finish (PRD PRJ-006). Ready rows are removed,
   * so only repairable attempts are returned.
   */
  pendingProjectCreations(): Array<{
    id: string
    projectName: string
    template: string
    stage: string
    error: string | null
    projectPath: string
    updatedAt: number
  }> {
    return this.#options.database.projectCreations.incomplete().map((record) => ({
      id: record.id,
      projectName: record.projectName,
      template: record.template,
      stage: record.stage,
      error: record.error,
      projectPath: join(record.parentDir, record.projectName),
      updatedAt: record.updatedAt
    }))
  }

  /**
   * Resume a failed/interrupted creation. Existing files are NEVER rewritten: a file the
   * user edited between attempts is left exactly as it is, and only missing files are
   * written. The stage then advances through structural verification to `ready`.
   */
  async resumeProjectCreation(id: string): Promise<CodeFsCreateProjectData> {
    const creations = this.#options.database.projectCreations
    const record = creations.get(id)
    if (record === null) {
      throw new CodeServiceError('E-CODE-CREATION-UNKNOWN', 'That project creation was not found.')
    }
    if (!isProjectTemplate(record.template)) {
      throw new CodeServiceError('E-CODE-CREATION-UNKNOWN', 'That project creation names an unknown template.')
    }
    const projectDir = join(record.parentDir, record.projectName)
    try {
      creations.setStage(id, 'generating', null, Date.now())
      await this.#materializeProject(projectDir, record.template, record.projectName, 'resume')
      creations.setStage(id, 'written', null, Date.now())
      await this.#verifyCreatedProject(projectDir, record.template, record.projectName)
      creations.setStage(id, 'verified', null, Date.now())
      const state = await this.openFolder({ path: projectDir })
      creations.remove(id)
      return { created: true, projectPath: projectDir, state }
    } catch (error) {
      creations.setStage(id, 'failed', (error instanceof Error ? error.message : String(error)).slice(0, 500), Date.now())
      throw error
    }
  }

  /** Stop tracking a creation. Files are left untouched (removal is never silent). */
  forgetProjectCreation(id: string): void {
    if (!this.#options.database.projectCreations.remove(id)) {
      throw new CodeServiceError('E-CODE-CREATION-UNKNOWN', 'That project creation was not found.')
    }
  }

  /**
   * Write a template into a project directory. `create` refuses to clobber (`wx`);
   * `resume` writes only MISSING files so user edits made after a failed attempt survive.
   */
  async #materializeProject(
    projectDir: string,
    template: Parameters<typeof projectTemplateFiles>[0],
    name: string,
    mode: 'create' | 'resume',
    recordBrief?: string
  ): Promise<void> {
    await mkdir(projectDir, { recursive: true })
    if (template === 'csharp-console' && !existsSync(join(projectDir, 'Program.cs'))) {
      await this.#scaffoldDotnetConsole(projectDir, name)
    }
    // A resumed project keeps its original definition. Never synthesize sample
    // fields for an interrupted custom project whose first file was lost.
    if (mode === 'resume' && template === 'web-records' && !existsSync(join(projectDir, 'app.json'))) {
      throw new CodeServiceError('E-CODE-INVALID-PATH', 'The original app.json is missing. Recreate the project with your section list in an empty folder.')
    }
    const files = projectTemplateFiles(template, name, recordBrief)
    if (this.#options.templateWriter !== undefined) {
      await this.#options.templateWriter(projectDir, files, mode)
      return
    }
    for (const file of files) {
      const absolute = join(projectDir, ...file.path.split('/'))
      if (mode === 'resume' && existsSync(absolute)) continue
      await mkdir(dirname(absolute), { recursive: true })
      await writeFile(absolute, file.content, { encoding: 'utf8', flag: 'wx' })
    }
  }

  /**
   * Structural verification for a just-created/resumed project: every manifest file exists
   * as a real file and the portable metadata parses. This is deliberately NOT a build —
   * compilation/probe evidence belongs to the Tasks panel, which refuses by name when a
   * toolchain is missing.
   */
  async #verifyCreatedProject(projectDir: string, template: Parameters<typeof projectTemplateFiles>[0], name: string): Promise<void> {
    for (const file of projectTemplateFiles(template, name)) {
      const absolute = join(projectDir, ...file.path.split('/'))
      const info = await stat(absolute).catch(() => null)
      if (info === null || !info.isFile()) {
        throw new CodeServiceError('E-CODE-CREATION-INCOMPLETE', `The project is missing ${file.path}. Retry the creation to write it.`)
      }
    }
    try {
      const raw = await readFile(join(projectDir, '.sxclaw', 'project.json'), 'utf8')
      if (parseSxclawProjectMetadata(JSON.parse(raw) as unknown) === null) {
        throw new Error('invalid metadata')
      }
    } catch {
      throw new CodeServiceError('E-CODE-CREATION-INCOMPLETE', 'The portable project metadata is unreadable. Retry the creation to write it.')
    }
  }

  /**
   * Clone a git repository (FR-CODE-003), then open the checkout as the
   * workspace. The URL is re-validated here (the service is its own security
   * boundary), the target folder is derived from the URL when the user gave no
   * name, and an existing non-empty destination is refused before git runs.
   * `parentDir` is the absolute directory the checkout lands inside; when
   * omitted the native picker runs and a cancel returns `{ cloned: false }` with
   * the shared state untouched. git is invoked as an argv vector with the
   * `ext`/`fd` transport helpers disabled — a remote string can never run a
   * local command — and submodules are deliberately not recursed.
   */
  async cloneRepository(input: CodeFsCloneInput): Promise<CodeFsCloneData> {
    const url = input.url.trim()
    if (!isSafeGitCloneUrl(url)) {
      throw new CodeServiceError('E-CODE-CLONE-URL', 'That does not look like a git remote URL that can be cloned safely.')
    }

    const parent = input.parentDir ?? await this.#options.pickFolder()
    if (parent === undefined) {
      // The user cancelled the picker — nothing changes; the caller tells this
      // apart from a real clone by the `cloned` flag.
      return { cloned: false, projectPath: null, state: this.getState() }
    }
    if (!isAbsolute(parent) || !isDirectory(parent)) {
      throw new CodeServiceError('E-CODE-NOT-DIRECTORY', 'The destination is not a folder on disk.')
    }

    const requested = (input.folderName ?? '').trim()
    const folderName = requested.length > 0 ? requested : deriveCloneFolderName(url)
    if (
      folderName.includes('/') ||
      folderName.includes('\\') ||
      folderName.includes('\0') ||
      folderName === '.' ||
      folderName === '..'
    ) {
      throw new CodeServiceError('E-CODE-INVALID-PATH', 'The folder name must be a plain folder name.')
    }

    const targetDir = join(parent, folderName)
    const existing = await stat(targetDir).catch(() => null)
    if (existing !== null) {
      if (!existing.isDirectory()) {
        throw new CodeServiceError('E-CODE-EXISTS', 'A file with that name already exists in the destination.')
      }
      const contents = await readdir(targetDir)
      if (contents.length > 0) {
        throw new CodeServiceError('E-CODE-NOT-EMPTY', 'A folder with that name already exists and is not empty.')
      }
    }

    await this.#gitClone(url, parent, folderName)
    const state = await this.openFolder({ path: targetDir })
    return { cloned: true, projectPath: targetDir, state }
  }

  /**
   * Scaffold a C# console project through the user's REAL .NET SDK. The executable
   * is spawned as an argv vector (no shell string), the output is verified on disk
   * (a .csproj AND Program.cs must exist), and the common failure modes are named:
   * a missing executable, a missing SDK, or `dotnet new`'s own first stderr line.
   * Nothing is installed and no system setting is touched.
   */
  #scaffoldDotnetConsole(projectDir: string, projectName: string): Promise<void> {
    const safeName = /^[A-Za-z_][A-Za-z0-9._-]*$/u.test(projectName) ? projectName : 'App'
    return new Promise<void>((resolveScaffold, reject) => {
      let child
      try {
        child = spawn(
          'dotnet',
          ['new', 'console', '--name', safeName, '--output', '.', '--no-restore'],
          {
            cwd: projectDir,
            windowsHide: true,
            env: {
              ...this.#childEnv(null),
              DOTNET_CLI_TELEMETRY_OPTOUT: '1',
              DOTNET_NOLOGO: '1',
              DOTNET_SKIP_FIRST_TIME_EXPERIENCE: '1',
              DOTNET_CLI_UI_LANGUAGE: 'en'
            }
          }
        )
      } catch (error) {
        reject(new CodeServiceError(
          'E-CODE-DOTNET-MISSING',
          `The dotnet executable could not be started: ${error instanceof Error ? error.message : String(error)}`
        ))
        return
      }
      let stderr = ''
      let stdout = ''
      let settled = false
      const finish = (error: CodeServiceError | null): void => {
        if (settled) return
        settled = true
        clearTimeout(timer)
        if (error !== null) {
          reject(error)
          return
        }
        const entries = readdirSyncSafe(projectDir)
        const hasProject = entries.some((entry) => entry.endsWith('.csproj'))
        const hasProgram = entries.includes('Program.cs')
        if (!hasProject || !hasProgram) {
          reject(new CodeServiceError(
            'E-CODE-TEMPLATE-FAILED',
            'dotnet new reported success but the expected .csproj/Program.cs are missing on disk.'
          ))
          return
        }
        resolveScaffold()
      }
      const timer = setTimeout(() => {
        child.kill('SIGKILL')
        finish(new CodeServiceError('E-CODE-TEMPLATE-TIMEOUT', `dotnet new timed out after ${Math.round(DOTNET_TEMPLATE_TIMEOUT_MS / 1000)}s.`))
      }, DOTNET_TEMPLATE_TIMEOUT_MS)
      timer.unref?.()
      child.stdout?.on('data', (chunk: Buffer) => {
        if (stdout.length < MAX_TEMPLATE_STDERR) stdout += chunk.toString('utf8')
      })
      child.stderr?.on('data', (chunk: Buffer) => {
        if (stderr.length < MAX_TEMPLATE_STDERR) stderr += chunk.toString('utf8')
      })
      child.on('error', (error) => {
        const message = error.message.toLowerCase().includes('enoent')
          ? 'The dotnet executable was not found. Install the .NET SDK and retry.'
          : error.message
        finish(new CodeServiceError('E-CODE-DOTNET-MISSING', message))
      })
      child.on('close', (code) => {
        if (code === 0) {
          finish(null)
          return
        }
        const combined = `${stderr}
${stdout}`
        const detail = firstLineOf(stderr.trim()) || firstLineOf(stdout.trim()) || `dotnet new exited with code ${code ?? -1}`
        // The SDK note is not always on the first line (the launcher prints a multi-line
        // help block), so the whole captured output decides the named failure.
        if (/no \.net sdk/i.test(combined) || /sdk.*not found/i.test(combined)) {
          finish(new CodeServiceError(
            'E-CODE-DOTNET-SDK-MISSING',
            'No .NET SDK is installed on this machine. Install the .NET SDK, then create the project again.'
          ))
          return
        }
        finish(new CodeServiceError('E-CODE-TEMPLATE-FAILED', detail.slice(0, 400)))
      })
    })
  }

  /**
   * Run `git clone` as an argv vector inside `cwd`, writing into `folderName`.
   * The two transport helpers that can execute a local program are disabled via
   * `-c`, `--` ends option parsing so the URL is never read as a flag, and a
   * non-zero exit is reported with git's own stderr — with any embedded
   * credential redacted first.
   */
  #gitClone(url: string, cwd: string, folderName: string): Promise<void> {
    return new Promise<void>((resolveClone, reject) => {
      let child
      try {
        child = spawn(
          this.#options.gitExecutable ?? 'git',
          [
            '-c', 'protocol.ext.allow=never',
            '-c', 'protocol.fd.allow=never',
            'clone', '--progress', '--', url, folderName
          ],
          { cwd, windowsHide: true, env: this.#childEnv(null) }
        )
      } catch (error) {
        reject(new CodeServiceError(
          'E-CODE-GIT-MISSING',
          `git could not be started: ${error instanceof Error ? error.message : String(error)}`
        ))
        return
      }
      let stderr = ''
      let settled = false
      const timer = setTimeout(() => {
        if (settled) return
        settled = true
        child.kill('SIGKILL')
        reject(new CodeServiceError('E-CODE-CLONE-TIMEOUT', `The clone timed out after ${Math.round(CLONE_TIMEOUT_MS / 1000)}s.`))
      }, CLONE_TIMEOUT_MS)
      timer.unref?.()
      child.stderr?.on('data', (chunk: Buffer) => {
        if (stderr.length < MAX_CLONE_STDERR) stderr += chunk.toString('utf8')
      })
      child.on('error', (error) => {
        if (settled) return
        settled = true
        clearTimeout(timer)
        const message = error.message.toLowerCase().includes('enoent')
          ? 'The git executable was not found on this machine.'
          : error.message
        reject(new CodeServiceError('E-CODE-GIT-MISSING', message))
      })
      child.on('close', (code) => {
        if (settled) return
        settled = true
        clearTimeout(timer)
        if (code === 0) {
          resolveClone()
          return
        }
        const detail = redactUrlCredentials(firstLineOf(stderr.trim())) || `git clone exited with code ${code ?? -1}`
        reject(new CodeServiceError('E-CODE-CLONE-FAILED', detail.slice(0, 400)))
      })
    })
  }

  async deleteEntry(input: CodeFsPathInput): Promise<void> {
    const absolutePath = this.#confine(input.path)
    const target = await stat(absolutePath).catch(() => null)
    if (target === null) {
      throw new CodeServiceError('E-CODE-NOT-FOUND', 'The entry does not exist in the workspace.')
    }
    try {
      await this.#options.trashItem(absolutePath)
    } catch {
      throw new CodeServiceError('E-CODE-DELETE', 'The entry could not be moved to the recycle bin.')
    }
    this.#markSelfWrite(absolutePath)
  }

  async renameEntry(input: CodeFsRenameInput): Promise<{ entry: CodeFsEntry }> {
    const root = this.#requireRoot()
    // Defense in depth: the zod schema validates the basename at the IPC
    // boundary, but a service is a security boundary of its own — reject any
    // name that would escape the entry's directory even if a future caller
    // skips the schema.
    if (
      input.newName.includes('/') ||
      input.newName.includes('\\') ||
      input.newName.includes('\0') ||
      input.newName === '.' ||
      input.newName === '..'
    ) {
      throw new CodeServiceError('E-CODE-INVALID-PATH', 'The new name must be a plain file name.')
    }
    const absolutePath = this.#confine(input.path)
    const source = await stat(absolutePath).catch(() => null)
    if (source === null) {
      throw new CodeServiceError('E-CODE-NOT-FOUND', 'The entry does not exist in the workspace.')
    }
    const targetPath = join(dirname(absolutePath), input.newName)
    const clash = await stat(targetPath).catch(() => null)
    if (clash !== null) {
      throw new CodeServiceError('E-CODE-EXISTS', 'An entry with that name already exists.')
    }
    await rename(absolutePath, targetPath)
    this.#markSelfWrite(absolutePath, targetPath)
    return { entry: await this.#entryFor(root, targetPath) }
  }

  /**
   * Move an entry into another directory, keeping its basename (FR-CODE-010,
   * explorer drag-move). Both the source and the destination directory are
   * confined to the workspace. The service refuses four unsafe shapes so a
   * drag can never corrupt the tree or silently do nothing:
   *
   *  - a missing source (`E-CODE-NOT-FOUND`) or a destination that is missing
   *    or not a directory (`E-CODE-NOT-FOUND`);
   *  - a no-op where the entry already lives directly in that folder
   *    (`E-CODE-MOVE-NOOP`) — `rename` would otherwise succeed as a no-change,
   *    hiding a misfired drop;
   *  - moving a directory into itself or one of its own descendants
   *    (`E-CODE-MOVE-INTO-SELF`), which `rename` reports with an opaque errno;
   *  - a name clash in the destination (`E-CODE-EXISTS`) — a plain `rename`
   *    would overwrite the existing target on POSIX.
   */
  async moveEntry(input: CodeFsMoveInput): Promise<{ entry: CodeFsEntry }> {
    const root = this.#requireRoot()
    const absoluteSource = this.#confine(input.path)
    const source = await stat(absoluteSource).catch(() => null)
    if (source === null) {
      throw new CodeServiceError('E-CODE-NOT-FOUND', 'The entry does not exist in the workspace.')
    }
    const absoluteTargetDir = this.#confine(input.toDir)
    const targetDirStat = await stat(absoluteTargetDir).catch(() => null)
    if (targetDirStat === null || !targetDirStat.isDirectory()) {
      throw new CodeServiceError('E-CODE-NOT-FOUND', 'The destination folder does not exist in the workspace.')
    }
    if (resolve(dirname(absoluteSource)) === resolve(absoluteTargetDir)) {
      throw new CodeServiceError('E-CODE-MOVE-NOOP', 'The entry is already in that folder.')
    }
    if (source.isDirectory()) {
      // `relative(source, dest)` is '' when they are the same path and a
      // non-'..', non-absolute path when dest sits inside source — either way
      // the move would fold the directory into its own subtree.
      const inward = relative(absoluteSource, absoluteTargetDir)
      if (inward === '' || (!inward.startsWith('..') && !isAbsolute(inward))) {
        throw new CodeServiceError('E-CODE-MOVE-INTO-SELF', 'A folder cannot be moved inside itself.')
      }
    }
    const targetPath = join(absoluteTargetDir, basename(absoluteSource))
    const clash = await stat(targetPath).catch(() => null)
    if (clash !== null) {
      throw new CodeServiceError('E-CODE-EXISTS', 'An entry with that name already exists in the destination folder.')
    }
    await rename(absoluteSource, targetPath)
    this.#markSelfWrite(absoluteSource, targetPath)
    return { entry: await this.#entryFor(root, targetPath) }
  }

  cancelPanelSearch(): void {
    this.#panelSearch?.abort()
  }

  /**
   * Project text search (PRDIDE §7 / FR-023, PHASE 4). Streams ripgrep when it
   * is on PATH — spawning `rg --json` in the main process, parsing NDJSON events
   * as they arrive, and killing the child the instant the result cap is reached
   * so a huge tree never blocks or buffers. When rg is missing or fails to start
   * it transparently falls back to the in-process walker, which yields the
   * byte-identical CodeSearchData shape. Both paths skip the same ignored
   * directories and over-cap files, and the counters say so — a result set never
   * silently covers less ground than it claims.
   */
  async searchText(input: CodeFsSearchInput): Promise<CodeSearchData> {
    const root = this.#requireRoot()
    // Only interactive queries supersede each other. Other callers can search independently.
    const request = new AbortController()
    if (input.panel) {
      this.#panelSearch?.abort()
      this.#panelSearch = request
    }
    try {
      const result = await this.#runSearch(root, input, request.signal)
      if (request.signal.aborted) throw new CodeServiceError('E-SEARCH-CANCELLED', 'Search stopped.')
      return result
    } finally {
      if (this.#panelSearch === request) this.#panelSearch = null
    }
  }

  async #runSearch(root: string, input: CodeFsSearchInput, signal: AbortSignal): Promise<CodeSearchData> {
    // `null` disables ripgrep outright; anything else names the binary (default
    // the bundled executable). A failure falls back to the in-process walker.
    const binary = this.#options.ripgrepPath === undefined ? resolveRipgrepBinary() : this.#options.ripgrepPath
    if (binary !== null) {
      const viaRipgrep = await this.#searchWithRipgrep(binary, root, input, signal)
      if (viaRipgrep !== null) return viaRipgrep
    }
    if (signal.aborted) throw new CodeServiceError('E-SEARCH-CANCELLED', 'Search stopped.')
    return this.#searchWithWalker(root, input, signal)
  }

  /**
   * Streaming ripgrep backend. Resolves `null` (never throws) when rg cannot be
   * used, so the caller falls back to the walker without losing the request. rg
   * exit codes: 0 = matched, 1 = no match (both success here), 2 = hard error.
   */
  #searchWithRipgrep(binary: string, root: string, input: CodeFsSearchInput, signal: AbortSignal): Promise<CodeSearchData | null> {
    return new Promise<CodeSearchData | null>((resolveResult) => {
      const startedAt = Date.now()
      const args = [
        '--no-config', '--json', '--fixed-strings', '--no-messages', '--no-ignore', '--hidden',
        `--max-filesize=${CODE_MAX_SEARCH_FILE_BYTES}`
      ]
      if (!input.matchCase) args.push('--ignore-case')
      if (!input.showIgnored) for (const name of IGNORED_DIRECTORY_NAMES) args.push('-g', `!${name}`)
      // `--` terminates flags so a query beginning with `-` is never read as one;
      // argv is passed without a shell, so the untrusted query cannot inject.
      args.push('--', input.query, '.')

      let child: ReturnType<typeof spawn>
      try {
        // The bundled absolute rg executable is owned until its entire job
        // exits, including when a result cap cancels an active search.
        const job = isAbsolute(binary) ? windowsTaskJobPath() : null
        // The Windows job treats EOF on its input pipe as cancellation.
        child = (this.#options.spawnSearch ?? spawn)(job ?? binary, job === null ? args : ['--argv', binary, ...args],
          { cwd: root, windowsHide: true, env: this.#childEnv(root) })
      } catch {
        resolveResult(null)
        return
      }

      const hits: CodeSearchHit[] = []
      let searchedFiles = 0
      let sawSummary = false
      let truncated = false
      let settled = false
      // Reset on progress so a large, active search has no fixed total limit.
      const watchdog = setTimeout(() => {
        if (settled) return
        finish(truncated ? {hits, truncated, searchedFiles, durationMs:Date.now()-startedAt} : null)
        child.kill()
      }, 10_000)
      const finish = (value: CodeSearchData | null): void => {
        if (settled) return
        settled = true
        clearTimeout(watchdog)
        signal.removeEventListener('abort', cancel)
        resolveResult(value)
      }

      const cancel = (): void => {
        finish(null)
        child.kill()
      }
      signal.addEventListener('abort', cancel, { once: true })
      child.on('error', () => finish(null)) // rg not on PATH → fall back to walker.
      const stdout = child.stdout
      if (stdout === null) { cancel(); return }
      child.stderr?.resume() // Drain stderr so the pipe never stalls the child.

      // A single generated line may yield millions of submatches in rg JSON.
      // Stop parsing oversized events and use the bounded text scanner instead.
      const fallback = () => {
        finish(null)
        child.kill()
      }
      const consume = (raw: string) => {
        if (settled || truncated || raw.length === 0) return
        let event: RipgrepEvent
        try {
          event = JSON.parse(raw) as RipgrepEvent
        } catch {
          fallback()
          return
        }
        if (event.type === 'summary') {
          sawSummary = true
          const searches = event.data?.stats?.searches
          if (typeof searches === 'number' && Number.isSafeInteger(searches)) searchedFiles = Math.max(searchedFiles, searches)
          return
        }
        if (event.type === 'begin') { searchedFiles += 1; return }
        if (event.type !== 'match') return
        const hit = ripgrepHit(root, event.data)
        if (hit === null) return
        hits.push(hit)
        if (hits.length >= input.maxResults) {
          truncated = true
          child.kill()
        }
      }
      let pending = ''
      stdout.setEncoding('utf8')
      stdout.on('data', (chunk:string) => {
        if (settled || truncated) return
        watchdog.refresh()
        const block = pending + chunk
        let start = 0
        for (let end=block.indexOf('\n'); end>=0; end=block.indexOf('\n',start)) {
          if (end-start > 1024*1024) return fallback()
          consume(block.slice(start,end))
          if (settled || truncated) return
          start = end+1
        }
        pending = block.slice(start)
        if (pending.length > 1024*1024) fallback()
      })
      stdout.on('error', () => { if (!settled && !truncated) fallback() })

      child.on('close', (code) => {
        if (pending && !settled && !truncated) consume(pending)
        // Fall back only on a hard error with nothing salvaged; a cap-triggered
        // kill (truncated) is a successful early stop, not a failure.
        // The job can also exit 1 on cancellation. An incomplete stream without
        // a summary cannot prove a negative search result.
        if (!truncated && (!sawSummary || (code !== 0 && code !== 1))) { finish(null); return }
        finish({ hits, truncated, searchedFiles, durationMs: Date.now() - startedAt })
      })
    })
  }

  /**
   * In-process fallback used when ripgrep is unavailable. Ignored directories
   * and files over the search cap are skipped, matching the ripgrep backend.
   */
  async #searchWithWalker(root: string, input: CodeFsSearchInput, signal: AbortSignal): Promise<CodeSearchData> {
    const startedAt = Date.now()
    const needle = input.matchCase ? input.query : input.query.toLowerCase()
    const hits: CodeSearchHit[] = []
    let searchedFiles = 0
    let walkedFiles = 0
    let incomplete = false
    let truncated = false

    const walk = async (directory: string): Promise<void> => {
      if (truncated || signal.aborted) return
      const dirents = await readdir(directory, { withFileTypes: true }).catch(() => null)
      if (dirents === null) { incomplete = true; return }
      for (const dirent of dirents) {
        if (truncated || signal.aborted) return
        const absolutePath = join(directory, dirent.name)
        if (dirent.isDirectory()) {
          if (!input.showIgnored && IGNORED_DIRECTORY_NAMES.has(dirent.name)) continue
          await walk(absolutePath)
          continue
        }
        if (!dirent.isFile()) continue
        walkedFiles += 1
        if (walkedFiles > MAX_SEARCH_WALK_FILES) {
          truncated = true
          return
        }
        const fileStat = await stat(absolutePath).catch(() => null)
        if (!fileStat) { incomplete = true; continue }
        if (fileStat.size > CODE_MAX_SEARCH_FILE_BYTES) continue
        const handle = await open(absolutePath, 'r').catch(() => null)
        if (!handle) { incomplete = true; continue }
        try {
          // Never split a whole generated source into hundreds of thousands of strings.
          const stream = handle.createReadStream({ autoClose: false, end: CODE_MAX_SEARCH_FILE_BYTES - 1, encoding: 'utf8' })
          const fragments: string[] = []
          let line = 0
          let first = true
          const scan = (source: string) => {
            line++
            const column = (input.matchCase ? source : source.toLowerCase()).indexOf(needle)
            if (column === -1) return
            hits.push({file: toWorkspaceRelative(root, absolutePath), line, column: column+1, preview: source.trim().slice(0,300)})
            truncated = hits.length >= input.maxResults
          }
          for await (const chunk of stream) {
            if (signal.aborted) return
            const text = String(chunk)
            if (first) {
              if (text.slice(0,8000).includes('\0')) break
              searchedFiles++
              first = false
            }
            // Scan each chunk once, even when generated code has no line breaks.
            let start = 0
            for (let end = text.indexOf('\n'); end >= 0; end = text.indexOf('\n', start)) {
              const piece = text.slice(start, end)
              scan(fragments.length ? fragments.join('') + piece : piece)
              fragments.length = 0
              if (truncated) return
              start = end + 1
            }
            if (start < text.length) fragments.push(text.slice(start))
          }
          if (fragments.length) scan(fragments.join(''))
        } catch { incomplete = true }
        finally { await handle.close() }
      }
    }

    await walk(root)
    return { hits, truncated: truncated || incomplete, searchedFiles, durationMs: Date.now() - startedAt }
  }

  // ── Per-workspace UI state ─────────────────────────────────────────────────

  getUiState(input: CodeWorkspaceId): { state: ReturnType<typeof codeUiStateSchema.parse> | null } {
    const raw = this.#options.database.code.getUiState(input.workspaceId)
    if (raw === null) return { state: null }
    try {
      const parsed = codeUiStateSchema.safeParse(JSON.parse(raw))
      return { state: parsed.success ? parsed.data : null }
    } catch {
      return { state: null }
    }
  }

  setUiState(input: CodeUiStateInput): void {
    const row = this.#options.database.code.listRecent(100).find((r) => r.id === input.workspaceId)
    if (row === undefined) {
      throw new CodeServiceError('E-CODE-UNKNOWN-WORKSPACE', 'No recent workspace with that id exists.')
    }
    this.#options.database.code.setUiState(input.workspaceId, JSON.stringify(input.state))
  }

  // ── Internals ─────────────────────────────────────────────────────────────

  /** Builds a contract entry for an absolute path known to be inside root. */
  async #entryFor(root: string, absolutePath: string): Promise<CodeFsEntry> {
    const fileStat = await stat(absolutePath)
    const name = basename(absolutePath)
    const isDir = fileStat.isDirectory()
    let hasChildren = false
    if (isDir) {
      const children = await readdir(absolutePath).catch(() => [] as string[])
      hasChildren = children.length > 0
    }
    return {
      name,
      path: toWorkspaceRelative(root, absolutePath),
      kind: isDir ? 'directory' : 'file',
      size: isDir ? 0 : fileStat.size,
      modifiedAt: Math.round(fileStat.mtimeMs),
      ignored: isDir && IGNORED_DIRECTORY_NAMES.has(name),
      secretGuarded: !isDir && isSecretGuarded(name),
      hasChildren
    }
  }

  #requireRoot(): string {
    const workspace = this.#options.getWorkspace()
    if (workspace === null) {
      throw new CodeServiceError('E-CODE-NO-WORKSPACE', 'No workspace folder is open.')
    }
    return workspace.path
  }

  #confine(relativePath: string): string {
    const root = this.#requireRoot()
    try {
      return resolveWorkspacePath(root, relativePath)
    } catch (error) {
      if (error instanceof WorkspacePathError) {
        throw new CodeServiceError(
          error.code === 'OUTSIDE_WORKSPACE' ? 'E-CODE-OUTSIDE' : 'E-CODE-INVALID-PATH',
          error.message
        )
      }
      throw error
    }
  }

  #startWatcher(rootPath: string): void {
    this.#stopWatcher()
    try {
      this.#watcher = watch(rootPath, { recursive: true }, (_event, filename) => {
        if (filename === null) return
        const topSegment = filename.split(/[\\/]/)[0] ?? ''
        if (IGNORED_DIRECTORY_NAMES.has(topSegment)) return
        const path = normaliseWatchPath(filename)
        if (path.length === 0) return
        const dir = path.includes('/') ? path.slice(0, path.lastIndexOf('/')) : ''
        const changed = this.#pendingChanges.get(dir) ?? new Set<string>()
        changed.add(path)
        const at = Date.now()
        this.#watchTimes.set(path, {first: this.#watchTimes.get(path)?.first ?? at, last: at})
        if (_event === 'rename') this.#renamedPaths.add(path)
        this.#pendingChanges.set(dir, changed)
        if (this.#watchTimer !== null) return
        const flush = (): void => {
          this.#watchTimer = null
          const bursts = [...this.#pendingChanges.entries()]
          this.#pendingChanges.clear()
          // Windows emits directory timestamp changes all the way up the tree
          // on an atomic save. Classify the actual child paths first. A folder
          // rename or any unmarked sibling still counts as an external edit.
          const parents = new Set<string>()
          for (const [dir] of bursts) {
            let parent = dir
            while (parent && !parents.has(parent)) {
              parents.add(parent)
              parent = parent.slice(0, Math.max(0, parent.lastIndexOf('/')))
            }
          }
          const renamed = this.#renamedPaths
          this.#renamedPaths = new Set()
          const now = Date.now()
          // One event per watched dir; the renderer refetches listed dirs. Each
          // burst is classified so only a genuine external change toasts — an
          // unattributed path anywhere in the burst is treated as external, so
          // we never suppress a real outside edit (RULE B).
          let emitted = 0
          let overflowExternal = false
          let overflowGenerated = true
          for (const [dir, paths] of bursts) {
            const sources: string[] = []
            for (const path of paths) {
              const times = this.#watchTimes.get(path)
              if (parents.has(path) && !renamed.has(path)) {
                this.#watchTimes.delete(path)
                continue
              }
              // A Windows rename can emit several notifications across a timer tick.
              // Wait for this path to settle without blocking unrelated paths.
              if (times && now - times.last < 40 && now - times.first < 800) {
                const queued = this.#pendingChanges.get(dir) ?? new Set<string>()
                queued.add(path)
                this.#pendingChanges.set(dir, queued)
                if (renamed.has(path)) this.#renamedPaths.add(path)
                continue
              }
              this.#watchTimes.delete(path)
              sources.push(path)
            }
            if (sources.length === 0) continue
            const { origin, remaining } = classifyBurst(this.#selfWrites, sources, now)
            this.#selfWrites = remaining
            if (emitted++ < 23) this.#options.onEvent({
              type: 'tree', dir, origin, ...(gradleGeneratedOnly(sources) ? { gradleGeneratedOnly: true } : {})
            })
            else {
              if (origin === 'external') overflowExternal = true
              if (!gradleGeneratedOnly(sources)) overflowGenerated = false
            }
          }
          if (emitted > 23) {
            this.#options.onEvent({
              type: 'tree', dir: '', origin: overflowExternal ? 'external' : 'self',
              ...(overflowGenerated ? { gradleGeneratedOnly: true } : {})
            })
          }
          if (this.#pendingChanges.size) this.#watchTimer = setTimeout(flush, WATCH_DEBOUNCE_MS).unref()
        }
        this.#watchTimer = setTimeout(flush, WATCH_DEBOUNCE_MS).unref()
      })
      this.#watcher.on('error', () => {
        // A dead watcher degrades to manual refresh — never to a silent lie.
        this.#stopWatcher()
      })
    } catch {
      this.#watcher = null
    }
  }

  #stopWatcher(): void {
    this.#panelSearch?.abort()
    if (this.#watchTimer !== null) {
      clearTimeout(this.#watchTimer)
      this.#watchTimer = null
    }
    this.#pendingChanges.clear()
    this.#renamedPaths.clear()
    this.#watchTimes.clear()
    this.#selfWrites = []
    this.#watcher?.close()
    this.#watcher = null
  }

  /**
   * Record paths this service just wrote so the watcher can recognise their
   * echo as self-originated (FR-CODE-073). A no-op when there is no workspace
   * (the watcher is not running then). Absolute paths are mapped to the same
   * workspace-relative shape the watcher reports.
   */
  #markSelfWrite(...absolutePaths: string[]): void {
    const root = this.#options.getWorkspace()?.path
    if (root === undefined) return
    const relatives = absolutePaths.map((absolute) => toWorkspaceRelative(root, absolute))
    this.#selfWrites = markSelfWrites(this.#selfWrites, relatives, Date.now(), SELF_WRITE_TTL_MS)
  }

  /**
   * Public counterpart of {@link #markSelfWrite} for sibling services (the patch
   * engine) that write into this workspace directly. They already hold
   * workspace-relative POSIX paths, so those are marked as-is — the watcher's
   * echo of a patch apply is then classified `self`, not a false external toast
   * (FR-CODE-073). Marking is idempotent and self-pruning; unknown paths simply
   * expire.
   */
  noteSelfWrites(relativePaths: readonly string[]): void {
    if (relativePaths.length === 0) return
    this.#selfWrites = markSelfWrites(this.#selfWrites, relativePaths, Date.now(), SELF_WRITE_TTL_MS)
  }

  shutdown(): void {
    this.#stopWatcher()
  }
}

function isDirectory(path: string): boolean {
  try {
    return statSync(path).isDirectory()
  } catch {
    return false
  }
}

