/**
 * Code context engine service (PRDIDE §9, PHASE 9).
 *
 * Walks the workspace tree in the MAIN process and derives a budgeted
 * repository map — directory skeleton, languages, frameworks, entry points,
 * scripts, dependency NAMES, a symbol outline, and a git summary — cached in
 * SQLite so it is built once per folder and refreshed on demand. It also packs
 * request context through the pure `buildContext` engine with the shared
 * SecretRedactor as the remote boundary.
 *
 * Design rules mirrored from code-workspace-service.ts:
 *  - every path is confined to the workspace root; a renderer never sends an
 *    absolute path and the service never trusts one;
 *  - refusal is explicit — an empty map is reported as "no workspace", never
 *    as a real but empty map;
 *  - the map is honest about being partial: hitting the walk budget sets
 *    `partial = true` so the UI can badge low confidence (§18).
 */

import { readdir, readFile, stat } from 'node:fs/promises'
import { basename, extname, join } from 'node:path'
import type { OpenAssistDatabase } from '@openassist/database'
import { SecretRedactor } from '@openassist/sentinel'
import { toWorkspaceRelative } from '@openassist/tools'
import {
  buildContext,
  contextBudgetFor,
  detectFrameworks,
  detectLanguages,
  formatRepoMapSummary,
  type ContextCandidate
} from '@openassist/computer-use'
import type {
  CodeBuildContextInput,
  CodeBuildContextResult,
  CodeMapNode,
  CodeMapSymbol,
  CodeRepoMap,
  Workspace
} from '@openassist/shared-contracts'
import { codeBuildContextResultSchema, codeRepoMapSchema } from '@openassist/shared-contracts'

export class CodeContextError extends Error {
  readonly code: string
  constructor(code: string, message: string) {
    super(message)
    this.name = 'CodeContextError'
    this.code = code
  }
}

/** A minimal git summary the service asks for lazily; supplied by CodeGitService. */
export interface CodeGitSummaryInput {
  readonly isRepo: boolean
  readonly branch: string | null
  readonly ahead: number
  readonly behind: number
  readonly dirtyCount: number
}

export interface CodeContextServiceOptions {
  readonly database: OpenAssistDatabase
  readonly getWorkspace: () => Workspace | null
  /** Reuses CodeGitService — no second git implementation (RULE E). Returns null on failure. */
  readonly gitSummary: () => Promise<CodeGitSummaryInput | null>
}

const IGNORED_DIRECTORY_NAMES: ReadonlySet<string> = new Set([
  '.git', 'node_modules', '__pycache__', '.venv', 'venv', 'target',
  'dist', 'out', 'build', '.next', '.nuxt', '.turbo', '.cache', 'coverage'
])

const MANIFEST_NAMES: ReadonlySet<string> = new Set([
  'package.json', 'tsconfig.json', 'pyproject.toml', 'requirements.txt',
  'cargo.toml', 'go.mod', 'gemfile', 'pom.xml', 'build.gradle',
  'makefile', 'dockerfile', 'setup.py'
])

/** Extensions the symbol scanner and skeleton consider "source". */
const SOURCE_EXTS: ReadonlySet<string> = new Set([
  '.ts', '.tsx', '.js', '.jsx', '.mjs', '.cjs', '.py', '.rs', '.go',
  '.java', '.kt', '.c', '.h', '.cpp', '.cs', '.rb', '.php', '.swift'
])

const MAX_WALK_FILES = 20_000
const MAX_SKELETON_NODES = 1_500
const MAX_SYMBOL_FILES = 400
const MAX_SYMBOLS = 2_000
const MAX_SYMBOL_FILE_BYTES = 256 * 1024
/** A cached map older than this is treated as stale and rebuilt on next request. */
const MAP_TTL_MS = 5 * 60 * 1000

/** Regex-lite symbol outline for the §5.4 language set (no LSP dependency). */
const SYMBOL_PATTERNS: ReadonlyArray<{ kind: string; pattern: RegExp }> = [
  { kind: 'class', pattern: /^\s*(?:export\s+)?(?:abstract\s+)?class\s+([A-Za-z_$][\w$]*)/ },
  { kind: 'interface', pattern: /^\s*(?:export\s+)?interface\s+([A-Za-z_$][\w$]*)/ },
  { kind: 'type', pattern: /^\s*(?:export\s+)?type\s+([A-Za-z_$][\w$]*)/ },
  { kind: 'enum', pattern: /^\s*(?:export\s+)?enum\s+([A-Za-z_$][\w$]*)/ },
  { kind: 'function', pattern: /^\s*(?:export\s+)?(?:async\s+)?function\s+([A-Za-z_$][\w$]*)/ },
  { kind: 'const', pattern: /^\s*(?:export\s+)?const\s+([A-Za-z_$][\w$]*)\s*=\s*(?:async\s+)?(?:\([^)]*\)|[A-Za-z_$][\w$]*)\s*=>/ },
  { kind: 'def', pattern: /^\s*def\s+([A-Za-z_][\w]*)/ },
  { kind: 'class', pattern: /^\s*class\s+([A-Za-z_][\w]*)/ },
  { kind: 'func', pattern: /^\s*func\s+(?:\([^)]*\)\s*)?([A-Za-z_][\w]*)/ },
  { kind: 'fn', pattern: /^\s*(?:pub\s+)?fn\s+([A-Za-z_][\w]*)/ }
]

export class CodeContextService {
  readonly #options: CodeContextServiceOptions
  readonly #redactor = new SecretRedactor()

  constructor(options: CodeContextServiceOptions) {
    this.#options = options
  }

  /** Cached map for the active workspace, or null if none was ever built. */
  getCachedMap(): CodeRepoMap | null {
    const workspace = this.#options.getWorkspace()
    if (workspace === null) return null
    const cached = this.#options.database.code.getMapCache(workspace.path)
    if (cached === null) return null
    const parsed = codeRepoMapSchema.safeParse(safeJsonParse(cached.json))
    return parsed.success ? parsed.data : null
  }

  /** Returns the cached map if fresh, else rebuilds. `force` always rebuilds. */
  async getMap(force: boolean): Promise<CodeRepoMap> {
    const workspace = this.#options.getWorkspace()
    if (workspace === null) {
      throw new CodeContextError('E-CTX-NO-WORKSPACE', 'No workspace folder is open.')
    }
    if (!force) {
      const cached = this.#options.database.code.getMapCache(workspace.path)
      if (cached !== null && Date.now() - cached.at < MAP_TTL_MS) {
        const parsed = codeRepoMapSchema.safeParse(safeJsonParse(cached.json))
        if (parsed.success) return parsed.data
      }
    }
    const map = await this.#buildMap(workspace)
    this.#options.database.code.setMapCache(workspace.path, JSON.stringify(map))
    return map
  }

  /**
   * Renders a map to the compact plain-text summary the chat attaches as a
   * chip. Single source of truth is the pure `formatRepoMapSummary`; a null
   * map yields an empty string so the caller shows "no map" rather than a chip.
   */
  summarize(map: CodeRepoMap | null): string {
    return map === null ? '' : formatRepoMapSummary(map)
  }

  /** Drops the cached map so the next getMap rebuilds; called on external tree change. */
  invalidate(): void {
    const workspace = this.#options.getWorkspace()
    if (workspace === null) return
    this.#options.database.code.clearMapCache(workspace.path)
  }

  /**
   * Packs candidate context sources into a token budget and reports drops.
   * The remote-locality path runs the shared SecretRedactor over every chip so
   * a token-shaped string never crosses to a remote provider (§9.5).
   */
  buildContext(input: CodeBuildContextInput): CodeBuildContextResult {
    const candidates: ContextCandidate[] = input.candidates.map((candidate) => ({
      kind: candidate.kind,
      label: candidate.label,
      content: candidate.content,
      explicit: candidate.explicit,
      weight: candidate.weight,
      secretGuarded: candidate.secretGuarded
    }))
    const result = buildContext(
      { candidates, budgetTokens: input.budgetTokens, locality: input.locality },
      (text) => this.#redactor.redactText(text)
    )
    // Round-trip through the contract: the pure engine returns readonly arrays,
    // and validating here also guarantees the wire shape is exactly what the
    // renderer's schema expects.
    return codeBuildContextResultSchema.parse(result)
  }

  /** Convenience for the chat path: computes the budget then packs. */
  budgetFor(contextWindowTokens: number | null, userSettingTokens: number): { budget: number; conservative: boolean } {
    return contextBudgetFor(contextWindowTokens, userSettingTokens)
  }

  // ── Repo map builder ────────────────────────────────────────────────────────

  async #buildMap(workspace: Workspace): Promise<CodeRepoMap> {
    const startedAt = Date.now()
    const root = workspace.path
    const relativePaths: string[] = []
    const manifestFiles: string[] = []
    const skeleton: CodeMapNode[] = []
    let partial = false

    const walk = async (directory: string, depth: number): Promise<void> => {
      if (partial) return
      const dirents = await readdir(directory, { withFileTypes: true }).catch(() => null)
      if (dirents === null) return
      const sorted = [...dirents].sort((a, b) => {
        if (a.isDirectory() !== b.isDirectory()) return a.isDirectory() ? -1 : 1
        return a.name.localeCompare(b.name)
      })
      let elided = 0
      for (const dirent of sorted) {
        if (relativePaths.length >= MAX_WALK_FILES) {
          partial = true
          return
        }
        const absolutePath = join(directory, dirent.name)
        if (dirent.isDirectory()) {
          if (IGNORED_DIRECTORY_NAMES.has(dirent.name)) continue
          // Skeleton is depth-limited to keep the map a cheap summary (§9.2).
          if (depth < 3 && skeleton.length < MAX_SKELETON_NODES) {
            skeleton.push({
              path: toWorkspaceRelative(root, absolutePath),
              name: dirent.name,
              kind: 'directory',
              elidedChildren: 0
            })
          } else {
            elided += 1
          }
          await walk(absolutePath, depth + 1)
          continue
        }
        if (!dirent.isFile()) continue
        const relative = toWorkspaceRelative(root, absolutePath)
        relativePaths.push(relative)
        const lowerName = dirent.name.toLowerCase()
        if (MANIFEST_NAMES.has(lowerName)) manifestFiles.push(lowerName)
        if (depth < 2 && skeleton.length < MAX_SKELETON_NODES) {
          skeleton.push({ path: relative, name: dirent.name, kind: 'file', elidedChildren: 0 })
        }
      }
      void elided
    }

    await walk(root, 0)

    const { scripts, dependencies, entryPoints } = await this.#readManifests(root)
    const languages = detectLanguages(relativePaths)
    const frameworks = detectFrameworks(dependencies, manifestFiles)
    const symbols = await this.#buildSymbolOutline(root, relativePaths)
    const gitSummary = await this.#options.gitSummary().catch(() => null)

    const map: CodeRepoMap = {
      rootPath: root,
      name: basename(root) || root,
      languages,
      frameworks,
      entryPoints,
      scripts,
      dependencies: dependencies.slice(0, 300),
      skeleton: skeleton.slice(0, MAX_SKELETON_NODES),
      symbols,
      git: gitSummary === null
        ? { isRepo: false, branch: null, ahead: 0, behind: 0, dirtyCount: 0 }
        : {
            isRepo: gitSummary.isRepo,
            branch: gitSummary.branch,
            ahead: gitSummary.ahead,
            behind: gitSummary.behind,
            dirtyCount: gitSummary.dirtyCount
          },
      fileCount: relativePaths.length,
      partial,
      builtAt: Date.now(),
      durationMs: Date.now() - startedAt
    }
    // Validate before caching: a malformed map is a bug, and it must never be
    // persisted as if it were real (RULE A/B).
    return codeRepoMapSchema.parse(map)
  }

  /** Parses package.json / pyproject / cargo / go.mod for scripts, deps, and entry points. */
  async #readManifests(root: string): Promise<{ scripts: string[]; dependencies: string[]; entryPoints: string[] }> {
    const scripts: string[] = []
    const dependencies = new Set<string>()
    const entryPoints: string[] = []

    const pkgRaw = await readFile(join(root, 'package.json'), 'utf8').catch(() => null)
    if (pkgRaw !== null) {
      const pkg = safeJsonParse(pkgRaw)
      if (typeof pkg === 'object' && pkg !== null && !Array.isArray(pkg)) {
        const record = pkg as Record<string, unknown>
        if (typeof record.main === 'string') entryPoints.push(record.main)
        if (typeof record.module === 'string') entryPoints.push(record.module)
        const scriptsBlock = record.scripts
        if (typeof scriptsBlock === 'object' && scriptsBlock !== null && !Array.isArray(scriptsBlock)) {
          for (const name of Object.keys(scriptsBlock as Record<string, unknown>)) scripts.push(name.slice(0, 200))
        }
        for (const field of ['dependencies', 'devDependencies', 'peerDependencies'] as const) {
          const block = record[field]
          if (typeof block === 'object' && block !== null && !Array.isArray(block)) {
            for (const name of Object.keys(block as Record<string, unknown>)) dependencies.add(name.slice(0, 200))
          }
        }
      }
    }

    const requirementsRaw = await readFile(join(root, 'requirements.txt'), 'utf8').catch(() => null)
    if (requirementsRaw !== null) {
      for (const line of requirementsRaw.split(/\r?\n/)) {
        const name = line.split(/[=<>!~;\s]/)[0]?.trim()
        if (name !== undefined && name.length > 0 && !name.startsWith('#')) dependencies.add(name.slice(0, 200))
      }
    }

    const goMod = await readFile(join(root, 'go.mod'), 'utf8').catch(() => null)
    if (goMod !== null) {
      for (const match of goMod.matchAll(/^\s*require\s+([^\s]+)/gmu)) {
        const name = match[1]
        if (name !== undefined) dependencies.add(name.slice(0, 200))
      }
    }

    return { scripts: scripts.slice(0, 60), dependencies: [...dependencies], entryPoints: entryPoints.slice(0, 40) }
  }

  /** Builds a regex-lite symbol outline (the LSP path is added by the agent later). */
  async #buildSymbolOutline(root: string, relativePaths: readonly string[]): Promise<CodeMapSymbol[]> {
    const symbols: CodeMapSymbol[] = []
    const sourceFiles = relativePaths.filter((path) => SOURCE_EXTS.has(extname(path).toLowerCase())).slice(0, MAX_SYMBOL_FILES)
    for (const relative of sourceFiles) {
      if (symbols.length >= MAX_SYMBOLS) break
      const absolutePath = join(root, relative)
      const fileStat = await stat(absolutePath).catch(() => null)
      if (fileStat === null || fileStat.size > MAX_SYMBOL_FILE_BYTES) continue
      const buffer = await readFile(absolutePath).catch(() => null)
      if (buffer === null || buffer.subarray(0, 4_000).includes(0)) continue
      const lines = buffer.toString('utf8').split(/\r?\n/)
      for (let index = 0; index < lines.length; index += 1) {
        if (symbols.length >= MAX_SYMBOLS) break
        const line = lines[index]
        if (line === undefined || line.length > 400) continue
        for (const { kind, pattern } of SYMBOL_PATTERNS) {
          const match = pattern.exec(line)
          if (match?.[1] !== undefined) {
            symbols.push({ file: relative, name: match[1], kind, line: index + 1, fromServer: false })
            break
          }
        }
      }
    }
    return symbols
  }
}

function safeJsonParse(text: string): unknown {
  try {
    return JSON.parse(text)
  } catch {
    return null
  }
}
