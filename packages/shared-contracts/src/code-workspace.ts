/**
 * Code workspace contracts (PRDIDE §6.1–§6.4, §11.3–§11.4).
 *
 * Two deliberate design points:
 *
 *  1. **The Code section shares SXCLAW's single workspace pointer.** Opening a
 *     folder in CODE writes the same `workspaceStateSchema` record the chat
 *     tools and `ide-service` already read, so the editor, the language
 *     servers, and the agent always look at the same root. `code_workspaces`
 *     only adds recents and per-workspace UI state — it is not a second
 *     source of truth.
 *
 *  2. **Paths cross IPC workspace-relative, never absolute.** The renderer
 *     deals in POSIX-style relative paths (`src/index.ts`); main resolves and
 *     confines them with `resolveWorkspacePath`. A renderer that never sees
 *     absolute paths can never ask for a file outside the root.
 */

import { z } from 'zod'
import { workspaceSchema } from './tools'
import { extensionSidebarTabSchema } from './extensions'

/** PRDIDE §7.4 — permission levels, ordered by increasing capability. */
export const codePermissionLevelSchema = z.enum(['read-only', 'propose', 'edit', 'execute'])

/** A recent-workspace record. `missing` is computed in main via stat — never trusted from disk. */
export const codeRecentWorkspaceSchema = z.object({
  id: z.uuid(),
  rootPath: z.string().min(1).max(4_096),
  name: z.string().min(1).max(255),
  permissionLevel: codePermissionLevelSchema,
  openedAt: z.number().int().nonnegative(),
  lastOpenedAt: z.number().int().nonnegative(),
  missing: z.boolean(),
  /** Lightweight detected project kind for the library badge; null when unknown. */
  kind: z.enum([
    'node', 'python', 'csharp', 'java', 'android', 'flutter', 'dart', 'cpp', 'c', 'go', 'rust', 'php', 'ruby', 'web'
  ]).nullable().optional()
}).strict()

/** The whole Code-section state in one payload so the renderer never merges deltas. */
export const codeStateSchema = z.object({
  workspace: workspaceSchema.nullable(),
  recents: z.array(codeRecentWorkspaceSchema).max(20)
}).strict()

export const codeOpenFolderInputSchema = z.object({
  /** When omitted, main shows the native folder picker. */
  path: z.string().min(1).max(4_096).optional()
}).strict()

export const codeWorkspaceIdSchema = z.object({
  workspaceId: z.uuid()
}).strict()

export const codeFsEntryKindSchema = z.enum(['file', 'directory'])

export const codeFsEntrySchema = z.object({
  /** Basename, e.g. `index.ts`. */
  name: z.string().min(1).max(255),
  /** Workspace-relative POSIX path, e.g. `src/index.ts`. Empty string = root. */
  path: z.string().max(4_096),
  kind: codeFsEntryKindSchema,
  /** Bytes; 0 for directories. */
  size: z.number().int().nonnegative(),
  modifiedAt: z.number().int().nonnegative(),
  /** True when matched by the built-in ignore list (.git, node_modules, …). */
  ignored: z.boolean(),
  /** True for .env*, *.pem, *.key, id_rsa*… — AI context needs explicit consent (PRDIDE FR-CODE-012). */
  secretGuarded: z.boolean(),
  /** Directories only: false until listed, so the tree can lazy-load. */
  hasChildren: z.boolean()
}).strict()

export const codeFsListInputSchema = z.object({
  /** Workspace-relative directory; '' lists the root. */
  dir: z.string().max(4_096).default(''),
  offset: z.number().int().nonnegative().safe().optional(),
  /** Explorer and breadcrumbs need names and guards, without per-entry stat. */
  treeOnly: z.boolean().optional(),
  showIgnored: z.boolean().default(false)
}).strict()

const treeEntry = codeFsEntrySchema.omit({ size: true, modifiedAt: true, hasChildren: true })
export type CodeFsTreeEntry = z.infer<typeof treeEntry>

const listing = z.object({
  dir: z.string().max(4_096),
  total: z.number().int().nonnegative().optional(),
  /** True when the directory held more than the entry cap. */
  truncated: z.boolean()
}).strict()

export const codeFsListSchema = z.discriminatedUnion('treeOnly', [
  listing.extend({ treeOnly: z.literal(true), entries: z.array(treeEntry).max(2_000) }),
  listing.extend({ treeOnly: z.literal(false).optional(), entries: z.array(codeFsEntrySchema).max(2_000) })
])

export const codeFsPathInputSchema = z.object({
  path: z.string().min(1).max(4_096)
}).strict()

/** Files larger than this open as an honest "too large" error, never as a frozen UI (FR-CODE-021). */
export const CODE_MAX_READ_BYTES = 16 * 1024 * 1024
/** Files larger than this are skipped by project search. */
export const CODE_MAX_SEARCH_FILE_BYTES = CODE_MAX_READ_BYTES

export const codeFsReadSchema = z.object({
  path: z.string().min(1).max(4_096),
  content: z.string().max(CODE_MAX_READ_BYTES + 16),
  /** sha256 of the exact bytes returned — the base-version for conflict detection (§7.3). */
  hash: z.string().regex(/^[0-9a-f]{64}$/),
  sizeBytes: z.number().int().nonnegative(),
  modifiedAt: z.number().int().nonnegative(),
  secretGuarded: z.boolean()
}).strict()

export const codeFsWriteInputSchema = z.object({
  path: z.string().min(1).max(4_096),
  content: z.string().max(CODE_MAX_READ_BYTES),
  /**
   * When provided, main refuses the write with E-CODE-CONFLICT unless the
   * on-disk content still matches this hash — a blind overwrite is impossible
   * even if the user edited the file while a patch was being prepared.
   */
  expectedHash: z.string().regex(/^[0-9a-f]{64}$/).optional()
}).strict()

export const codeFsWriteSchema = z.object({
  path: z.string().min(1).max(4_096),
  hash: z.string().regex(/^[0-9a-f]{64}$/),
  sizeBytes: z.number().int().nonnegative(),
  modifiedAt: z.number().int().nonnegative()
}).strict()

export const codeFsCreateInputSchema = z.object({
  path: z.string().min(1).max(4_096),
  kind: codeFsEntryKindSchema
}).strict()

export const codeFsRenameInputSchema = z.object({
  path: z.string().min(1).max(4_096),
  /** Basename only — moving between directories is a separate operation. */
  newName: z.string().min(1).max(255)
    .refine((name) => !/[\u0000-\u001f\\\\/:*?"<>|]/.test(name) && name !== '.' && name !== '..',
      'The name contains characters that are not allowed.')
}).strict()

/**
 * Move an entry (file or directory) into another directory, keeping its
 * basename (FR-CODE-010, explorer drag-move). `toDir` is the destination
 * directory relative to the workspace root; `''` is the root itself. Main
 * confines both source and destination, refuses moving a directory into its
 * own subtree, and refuses a no-op (destination equals the current parent).
 */
export const codeFsMoveInputSchema = z.object({
  path: z.string().min(1).max(4_096),
  toDir: z.string().max(4_096)
}).strict()

export const codeFsEntryResultSchema = z.object({
  entry: codeFsEntrySchema
}).strict()

/**
 * Built-in "New Project" templates (FR-CODE-004). Each scaffolds a fixed set of
 * starter files from content embedded in the app — there is never a network
 * fetch. `empty` lays down just a README + .gitignore; `node-ts` and `python`
 * add a runnable hello-world plus the manifest each ecosystem expects.
 */
export const codeProjectTemplateSchema = z.enum([
  'node-ts',
  'python',
  'csharp-console',
  'csharp-framework',
  'cpp-cmake',
  'java-maven',
  'android-kotlin',
  'flutter-app',
  'go-mod',
  'rust-cargo',
  'php-composer',
  'ruby-bundler',
  'web-static',
  'web-fullstack',
  'web-fair',
  'web-records',
  'empty'
])

/**
 * Scaffold a new project (FR-CODE-004). `name` is a plain folder name — no path
 * separators or traversal, validated here and again in main. `parentDir` is the
 * absolute directory the new folder is created inside; when omitted, main shows
 * the native folder picker. On success main writes the template, then opens the
 * new folder as the workspace so the user lands inside a real project.
 */
export const exampleRecordBrief = 'Students: Name, Class, Roll number\nClubs: Club name, Coordinator'

/** A small, declarative app specification. Labels are data, never SQL or source. */
export function parseRecordBrief(brief: string) {
  const rows = brief.trim().split(/\r?\n/).map(row => row.trim()).filter(Boolean)
  if (brief.length > 1600 || rows.length < 1 || rows.length > 8) throw Error('Enter one to eight sections, one per line.')
  const names = new Set<string>()
  return rows.map(row => {
    const [label, rest, extra] = row.split(':')
    const title = label!.trim()
    const fields = (rest ?? '').split(',').map(s => s.trim())
    const key = title.toLowerCase()
    if (extra !== undefined || fields.length > 10 ||
        ![title, ...fields].every(s => /^[\p{L}\p{N}][\p{L}\p{M}\p{N} _()-]{0,39}$/u.test(s))) {
      throw Error('Use Section: Field, Field. Enter up to 10 fields and 40 characters per label.')
    }
    if (names.has(key) || new Set(fields.map(s => s.toLowerCase())).size !== fields.length) throw Error('Use distinct section names and distinct fields within a section.')
    names.add(key)
    return {title, fields}
  })
}

export const codeFsCreateProjectInputSchema = z.object({
  name: z.string().min(1).max(214)
    .refine(
      (name) => !/[\u0000-\u001f\\/:*?"<>|]/.test(name) && name !== '.' && name !== '..',
      'The project name contains characters that are not allowed.'
    ),
  template: codeProjectTemplateSchema,
  recordBrief: z.string().max(1600).optional(),
  /** Absolute parent directory; when omitted main shows the native picker. */
  parentDir: z.string().min(1).max(4_096).optional(),
  /** Scaffold only, then open the project in a NEW native window (Session H). */
  openInNewWindow: z.boolean().optional()
}).strict()

export const codeFsCreateProjectDataSchema = z.object({
  /** False when the user cancelled the folder picker; `state` is then unchanged. */
  created: z.boolean(),
  /** Absolute path of the scaffolded folder, or null when the user cancelled. */
  projectPath: z.string().max(4_096).nullable(),
  /** The refreshed Code state — the new workspace when created, else unchanged. */
  state: codeStateSchema
}).strict()

/**
 * A conservative allowlist for `git clone` remotes (FR-CODE-003). The URL is
 * always handed to git as a single argv element — never a shell string — so it
 * cannot inject a command, but two git-specific footguns still have to be closed
 * before the string reaches git:
 *
 *  - **Transport helpers** (`ext::…`, `fd::…`, any `<word>::` prefix) let a
 *    remote string run an arbitrary local program. That is the remote-code-
 *    execution vector, not a real network scheme, so it is refused outright.
 *  - **Option injection**: a value starting with `-` could be parsed as a flag.
 *
 * Accepted forms are http(s)/git/ssh/file URLs and the scp-like `user@host:path`.
 * Everything else — a bare local path, an `ext::` helper, a leading dash — is
 * rejected so an unsafe string never becomes a git argument.
 */
const GIT_CLONE_URL_SCHEME = /^(?:https?|ssh|git|file):\/\//i
const GIT_CLONE_SCP_LIKE = /^[A-Za-z0-9][A-Za-z0-9._-]*@[A-Za-z0-9._-]+:.+$/
const GIT_CLONE_TRANSPORT_HELPER = /^[A-Za-z][A-Za-z0-9+.-]*::/

export const isSafeGitCloneUrl = (value: string): boolean => {
  const url = value.trim()
  if (url.length === 0 || url.length > 2_048) return false
  if (/[\u0000-\u001f\u007f]/.test(url)) return false // control chars never belong in a URL
  if (url.startsWith('-')) return false // an option, not a remote
  if (GIT_CLONE_TRANSPORT_HELPER.test(url)) return false // ext::/fd:: arbitrary-command vector
  return GIT_CLONE_URL_SCHEME.test(url) || GIT_CLONE_SCP_LIKE.test(url)
}

/**
 * Clone a git repository (FR-CODE-003). `url` is validated against
 * `isSafeGitCloneUrl` here and again in main. `folderName` is an optional plain
 * folder name; when omitted main derives one from the URL (`repo.git` → `repo`).
 * `parentDir` is the absolute directory the clone lands inside; when omitted main
 * shows the native picker. On success main opens the cloned folder as the
 * workspace so the user lands inside the real checkout — there is no fake state.
 */
export const codeFsCloneInputSchema = z.object({
  url: z.string().min(1).max(2_048)
    .refine(isSafeGitCloneUrl, 'That does not look like a git remote URL that can be cloned safely.'),
  /** Absolute parent directory; when omitted main shows the native picker. */
  parentDir: z.string().min(1).max(4_096).optional(),
  /** Plain folder name for the checkout; when omitted it is derived from the URL. */
  folderName: z.string().min(1).max(214)
    .refine(
      (name) => !/[\u0000-\u001f\\/:*?"<>|]/.test(name) && name !== '.' && name !== '..',
      'The folder name contains characters that are not allowed.'
    )
    .optional()
}).strict()

export const codeFsCloneDataSchema = z.object({
  /** False when the user cancelled the folder picker; `state` is then unchanged. */
  cloned: z.boolean(),
  /** Absolute path of the cloned folder, or null when the user cancelled. */
  projectPath: z.string().max(4_096).nullable(),
  /** The refreshed Code state — the new workspace when cloned, else unchanged. */
  state: codeStateSchema
}).strict()

export const codeFsSearchInputSchema = z.object({
  panel: z.literal(true).optional(),
  query: z.string().min(1).max(500),
  matchCase: z.boolean().default(false),
  showIgnored: z.boolean().default(false),
  // FR-CODE-026: the renderer virtualises large result sets, so the IPC contract
  // accepts the full 50k-match responsiveness target without truncating at 2k.
  maxResults: z.number().int().min(1).max(50_000).default(200)
}).strict()

export const codeSearchHitSchema = z.object({
  file: z.string().min(1).max(4_096),
  /** 1-based line number. */
  line: z.number().int().positive(),
  /** 1-based column of the first match on the line. */
  column: z.number().int().positive(),
  /** The full source line, trimmed to 300 chars. */
  preview: z.string().max(300)
}).strict()

export const codeSearchDataSchema = z.object({
  // Keep the transport cap aligned with maxResults; the UI only mounts a small window.
  hits: z.array(codeSearchHitSchema).max(50_000),
  truncated: z.boolean(),
  searchedFiles: z.number().int().nonnegative(),
  durationMs: z.number().int().nonnegative()
}).strict()

/** Practical named layouts a workspace can switch between (PRDIDE §4.3). */
export const codeLayoutPresetSchema = z.enum(['default', 'coding', 'desktop', 'review', 'android', 'flutter', 'focus'])
export type CodeLayoutPreset = z.infer<typeof codeLayoutPresetSchema>

/** Restorable editor viewport for one file (bounded; no source content). */
export const codeViewStateSchema = z.object({
  cursorLine: z.number().int().min(1).max(10_000_000).default(1),
  cursorColumn: z.number().int().min(1).max(1_000_000).default(1),
  scrollTop: z.number().min(0).max(10_000_000).default(0),
  selection: z.object({
    startLine: z.number().int().min(1).max(10_000_000),
    startColumn: z.number().int().min(1).max(1_000_000),
    endLine: z.number().int().min(1).max(10_000_000),
    endColumn: z.number().int().min(1).max(1_000_000)
  }).strict().nullable().default(null)
}).strict()
export type CodeViewState = z.infer<typeof codeViewStateSchema>

/** Persisted per-workspace layout (PRDIDE §4.3). Anything not yet built is absent, not faked. */
export const codeUiStateSchema = z.object({
  sidebarTab: extensionSidebarTabSchema,
  sidebarWidth: z.number().int().min(180).max(520),
  sidebarSide: z.enum(['left', 'right']).default('left'),
  sidebarCollapsed: z.boolean(),
  /** Last applied preset; null after a manual layout change (honest label). */
  layoutPreset: codeLayoutPresetSchema.nullable().default(null),
  openTabs: z.array(z.string().max(4_096)).max(40),
  activeTab: z.string().max(4_096).nullable(),
  // Pinned tabs (FR-CODE-014). A subset of openTabs kept as a contiguous prefix;
  // .default([]) keeps every pre-pin saved row valid, so no migration is needed.
  pinnedTabs: z.array(z.string().max(4_096)).max(40).default([]),
  // Bottom panel (PHASE 5): defaults keep Phase 1–2 saved rows valid.
  bottomCollapsed: z.boolean().default(true),
  bottomHeight: z.number().int().min(120).max(700).default(260),
  bottomTab: z.enum(['terminal', 'problems', 'tasks', 'tests', 'build', 'output']).default('terminal'),
  // AI dock (PHASE 8).
  aiDockCollapsed: z.boolean().default(true),
  aiDockWidth: z.number().int().min(260).max(760).default(400),
  // Cursor/selection/scroll per open tab (bounded by openTabs when saved). `.default({})`
  // keeps every pre-Session-U row valid without a migration.
  viewStates: z.record(z.string().max(4_096), codeViewStateSchema).default({}),
  // Breakpoints (PRDIDE run/debug): workspace-relative path → breakpoints.
  // `.default({})` keeps every pre-debug saved row valid. A row saved before
  // conditions/logpoints existed is a bare line number; the current shape is an
  // object. Both parse, and the renderer normalizes on restore, so no migration
  // is needed.
  breakpoints: z.record(
    z.string().max(4_096),
    z.array(z.union([
      z.number().int().positive().max(10_000_000),
      z.object({
        line: z.number().int().positive().max(10_000_000),
        condition: z.string().max(2_000).nullable().default(null),
        logMessage: z.string().max(2_000).nullable().default(null)
      }).strict()
    ])).max(4_000).readonly()
  ).default({})
}).strict()

export const codeUiStateInputSchema = z.object({
  workspaceId: z.uuid(),
  state: codeUiStateSchema
}).strict()

export const codeUiStateDataSchema = z.object({
  state: codeUiStateSchema.nullable()
}).strict()

/** Events pushed from main. `tree` carries the changed directory so the tree refreshes surgically. */
export const codeEventSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('web-preview'), workspace: z.string(), url: z.string().max(300).refine(value => {
    try {
      const url = new URL(value)
      return url.protocol === 'http:' && ['localhost','127.0.0.1','[::1]'].includes(url.hostname) && !!url.port && !url.username && !url.password
    } catch { return false }
  }) }).strict(),
  z.object({
    type: z.literal('ai-draft'), workspace: z.string(), id: z.string(),
    file: z.object({
      path: z.string().min(1).max(4096), kind: z.enum(['create','replace','range','insert','diff','symbol']),
      text: z.string().max(400000), line: z.number().int().positive(), endLine: z.number().int().positive()
    }).nullable()
  }).strict(),
  z.object({ type: z.literal('state'), state: codeStateSchema }).strict(),
  // `origin` tells a self-write echo from a genuine external change (FR-CODE-073).
  // It defaults to 'external' so an emitter that omits it never suppresses a
  // real outside change — the safe direction.
  z.object({
    type: z.literal('tree'),
    gradleGeneratedOnly: z.literal(true).optional(),
    dir: z.string().max(4_096).nullable(),
    origin: z.enum(['self', 'external']).default('external')
  }).strict()
])

export type CodePermissionLevel = z.infer<typeof codePermissionLevelSchema>
export type CodeProjectKind = z.infer<typeof codeProjectKindSchema>
export type CodeRecentWorkspace = z.infer<typeof codeRecentWorkspaceSchema>
export type CodeState = z.infer<typeof codeStateSchema>
export type CodeOpenFolderInput = z.infer<typeof codeOpenFolderInputSchema>
export type CodeWorkspaceId = z.infer<typeof codeWorkspaceIdSchema>
export type CodeFsEntryKind = z.infer<typeof codeFsEntryKindSchema>
export type CodeFsEntry = z.infer<typeof codeFsEntrySchema>
export type CodeFsListInput = z.infer<typeof codeFsListInputSchema>
export type CodeFsList = z.infer<typeof codeFsListSchema>
export type CodeFsPathInput = z.infer<typeof codeFsPathInputSchema>
export type CodeFsRead = z.infer<typeof codeFsReadSchema>
export type CodeFsWriteInput = z.infer<typeof codeFsWriteInputSchema>
export type CodeFsWrite = z.infer<typeof codeFsWriteSchema>
export type CodeFsCreateInput = z.infer<typeof codeFsCreateInputSchema>
export type CodeFsRenameInput = z.infer<typeof codeFsRenameInputSchema>
export type CodeFsMoveInput = z.infer<typeof codeFsMoveInputSchema>
export const codeProjectKindSchema = z.enum([
  'node', 'python', 'csharp', 'java', 'android', 'flutter', 'dart', 'cpp', 'c', 'go', 'rust', 'php', 'ruby', 'web'
])
export const codeProjectBuildSystemSchema = z.enum([
  'npm', 'yarn', 'pnpm', 'bun', 'pip', 'poetry', 'uv', 'pipenv', 'dotnet', 'gradle',
  'maven', 'cmake', 'make', 'cargo', 'go', 'composer', 'bundler', 'pub', 'csc', 'msbuild'
])
export const codeProjectCapabilitiesSchema = z.object({
  build: z.boolean(), run: z.boolean(), test: z.boolean(), debug: z.boolean()
}).strict()
export const codeProjectDescriptorSchema = z.object({
  kind: codeProjectKindSchema,
  /** Workspace-relative directory; '' is the workspace root. */
  root: z.string().max(1_024),
  name: z.string().min(1).max(120),
  manifests: z.array(z.string().max(1_024)).max(40),
  buildSystems: z.array(codeProjectBuildSystemSchema).max(8),
  capabilities: codeProjectCapabilitiesSchema
}).strict()
export type CodeProjectDescriptor = z.infer<typeof codeProjectDescriptorSchema>
/** One project in the workspace graph (PRD PRJ-008). Ids are workspace-relative POSIX paths. */
export const codeProjectGraphNodeSchema = z.object({
  id: z.string().min(1).max(1_024),
  kind: codeProjectKindSchema,
  name: z.string().min(1).max(120),
  root: z.string().max(1_024),
  /** Ids of the projects this one depends on; these build first. */
  references: z.array(z.string().min(1).max(1_024)).max(64)
}).strict()

export const codeProjectGraphSchema = z.object({
  nodes: z.array(codeProjectGraphNodeSchema).max(24),
  /** `reference` = build order; `contains` = module/subdirectory ownership. */
  edges: z.array(z.object({
    from: z.string().min(1).max(1_024),
    to: z.string().min(1).max(1_024),
    kind: z.enum(['reference', 'contains'])
  }).strict()).max(200),
  /** Reference cycles, first id repeated at the end; scheduling never guesses an order. */
  cycles: z.array(z.array(z.string().min(1).max(1_024)).min(2).max(25)).max(24),
  /** Projects that look runnable, best first. */
  startups: z.array(z.string().min(1).max(1_024)).max(24)
}).strict()
export type CodeProjectGraph = z.infer<typeof codeProjectGraphSchema>

/** One discovered test suite (PRD TST-001/002). Files are real file names, not cases. */
export const codeTestSuiteSchema = z.object({
  id: z.string().min(1).max(120),
  label: z.string().min(1).max(200),
  projectKind: codeProjectKindSchema,
  root: z.string().max(1_024),
  /** The managed task that runs it; null means "files found, no runner task". */
  taskId: z.string().min(1).max(120).nullable(),
  commandPreview: z.string().min(1).max(400).nullable(),
  files: z.array(z.string().min(1).max(1_024)).max(50),
  note: z.enum(['no-test-task', 'no-test-files']).nullable()
}).strict()
export type CodeTestSuite = z.infer<typeof codeTestSuiteSchema>

export const codeProjectsResultSchema = z.discriminatedUnion('ok', [
  z.object({
    ok: z.literal(true),
    data: z.object({
      projects: z.array(codeProjectDescriptorSchema).max(24),
      languages: z.array(z.string().min(1).max(80)).max(40),
      graph: codeProjectGraphSchema
    }).strict()
  }).strict(),
  z.object({ ok: z.literal(false), error: z.object({ code: z.string().min(1), message: z.string().min(1) }).strict() }).strict()
])
export type CodeProjectsResult = z.infer<typeof codeProjectsResultSchema>

export type CodeProjectTemplate = z.infer<typeof codeProjectTemplateSchema>
export type CodeFsCreateProjectInput = z.infer<typeof codeFsCreateProjectInputSchema>
export type CodeFsCreateProjectData = z.infer<typeof codeFsCreateProjectDataSchema>
export type CodeFsCloneInput = z.infer<typeof codeFsCloneInputSchema>
export type CodeFsCloneData = z.infer<typeof codeFsCloneDataSchema>
export type CodeFsSearchInput = z.infer<typeof codeFsSearchInputSchema>
export type CodeSearchHit = z.infer<typeof codeSearchHitSchema>
export type CodeSearchData = z.infer<typeof codeSearchDataSchema>
export type CodeUiState = z.infer<typeof codeUiStateSchema>
export type CodeUiStateInput = z.infer<typeof codeUiStateInputSchema>
export type CodeUiStateData = z.infer<typeof codeUiStateDataSchema>
export type CodeEvent = z.infer<typeof codeEventSchema>

