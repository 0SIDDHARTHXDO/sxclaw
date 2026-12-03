/**
 * Repository context engine contracts (PRDIDE §9, PHASE 9).
 *
 * Three design points shape this file:
 *
 *  1. **The map is a skeleton, not the repo.** Every field is a summary the
 *     model can reason over cheaply — a depth-limited directory outline,
 *     detected languages/frameworks, entry points, script names, dependency
 *     NAMES (never lockfile contents), a per-file symbol outline, and a git
 *     summary. It never carries file bodies; those are attached explicitly as
 *     context blocks (§9.1).
 *
 *  2. **The map is honest about being partial.** A repo larger than the walk
 *     budget sets `partial = true` and says how far it got, so the UI can show
 *     a "map partial / low confidence" badge (§18) instead of implying full
 *     comprehension.
 *
 *  3. **Packing is budgeted and transparent.** `buildContext` packs candidate
 *     sources into a token budget in a fixed priority order and REPORTS what it
 *     dropped. What the chips show is exactly what the model receives (§9.3),
 *     and a remote provider gets secret-redacted content (§9.5).
 */

import { z } from 'zod'

/** A single node in the depth-limited directory skeleton. */
export const codeMapNodeSchema = z.object({
  /** Workspace-relative POSIX path. */
  path: z.string().max(4_096),
  name: z.string().min(1).max(255),
  kind: z.enum(['file', 'directory']),
  /** Directories only: how many direct children were elided by the depth/entry cap. */
  elidedChildren: z.number().int().nonnegative().default(0)
}).strict()

/** A per-file symbol outline entry (from ide-service documentSymbol, else a regex-lite scan). */
export const codeMapSymbolSchema = z.object({
  file: z.string().min(1).max(4_096),
  name: z.string().min(1).max(300),
  /** LSP SymbolKind number, or a coarse fallback tag when derived by regex. */
  kind: z.string().max(40),
  line: z.number().int().positive(),
  /** True when this came from a real language server rather than the regex fallback. */
  fromServer: z.boolean()
}).strict()

export const codeMapGitSummarySchema = z.object({
  isRepo: z.boolean(),
  branch: z.string().max(255).nullable(),
  ahead: z.number().int().nonnegative(),
  behind: z.number().int().nonnegative(),
  dirtyCount: z.number().int().nonnegative()
}).strict()

export const codeRepoMapSchema = z.object({
  rootPath: z.string().min(1).max(4_096),
  name: z.string().min(1).max(255),
  /** Detected languages by file-extension share, most common first. */
  languages: z.array(z.string().max(40)).max(20),
  /** Detected frameworks/toolchains from manifests, e.g. ['react','vite','pytest']. */
  frameworks: z.array(z.string().max(60)).max(40),
  /** Manifest-derived entry points and run scripts. */
  entryPoints: z.array(z.string().max(4_096)).max(40),
  scripts: z.array(z.string().max(200)).max(60),
  /** Dependency NAMES only — never versions from a lockfile, never lockfile bytes. */
  dependencies: z.array(z.string().max(200)).max(300),
  skeleton: z.array(codeMapNodeSchema).max(4_000),
  symbols: z.array(codeMapSymbolSchema).max(4_000),
  git: codeMapGitSummarySchema,
  fileCount: z.number().int().nonnegative(),
  /** True when the walk hit its budget before finishing — the map is a partial view. */
  partial: z.boolean(),
  builtAt: z.number().int().nonnegative(),
  durationMs: z.number().int().nonnegative()
}).strict()

export const codeRepoMapResultSchema = z.object({
  map: codeRepoMapSchema.nullable(),
  /**
   * The map rendered to a compact plain-text summary, ready to attach as a
   * context chip. Formatted in main by `formatRepoMapSummary` so the renderer
   * never re-implements it (and never pulls the Node context engine into the
   * sandboxed bundle). Empty string when `map` is null.
   */
  summary: z.string().max(400_000).default('')
}).strict()

export const codeRepoMapRefreshInputSchema = z.object({
  /** When true, ignore the cache and rebuild from disk. */
  force: z.boolean().default(false)
}).strict()

// ── Context packing ─────────────────────────────────────────────────────────

/** Where a packed context source came from — chips outrank guesses (§9.3). */
export const codeContextSourceKindSchema = z.enum([
  'repo-map', 'file', 'selection', 'diagnostics', 'git', 'symbol', 'search', 'open-tab'
])

export const codeContextChipSchema = z.object({
  kind: codeContextSourceKindSchema,
  label: z.string().min(1).max(200),
  content: z.string().max(400_000),
  /** True when the user explicitly attached it (chip), false when the engine inferred it. */
  explicit: z.boolean(),
  /** Estimated tokens for this chip (chars/4 heuristic unless a tokenizer ships). */
  estimatedTokens: z.number().int().nonnegative(),
  /** True when a remote-provider secret scan changed the content before packing. */
  redacted: z.boolean()
}).strict()

export const codeContextDroppedSchema = z.object({
  kind: codeContextSourceKindSchema,
  label: z.string().min(1).max(200),
  reason: z.enum(['budget', 'secret-guarded', 'empty'])
}).strict()

/** A candidate the engine considers packing; the engine ranks, caps, and reports these. */
export const codeContextCandidateSchema = z.object({
  kind: codeContextSourceKindSchema,
  label: z.string().min(1).max(200),
  content: z.string().max(400_000),
  explicit: z.boolean().default(false),
  /** Higher wins ties; explicit chips are boosted above this regardless. */
  weight: z.number().int().default(0),
  /** True for secret-guarded files (.env, *.pem, keys) — excluded from a build unless the user attached it. */
  secretGuarded: z.boolean().default(false)
}).strict()

export const codeBuildContextInputSchema = z.object({
  candidates: z.array(codeContextCandidateSchema).max(64),
  /** Hard token budget for the whole context block. */
  budgetTokens: z.number().int().min(256).max(1_000_000),
  /** Remote providers get secret redaction at the boundary; local models do not need it. */
  locality: z.enum(['local', 'remote'])
}).strict()

export const codeBuildContextResultSchema = z.object({
  chips: z.array(codeContextChipSchema).max(64),
  dropped: z.array(codeContextDroppedSchema).max(64),
  usedTokens: z.number().int().nonnegative(),
  budgetTokens: z.number().int().nonnegative(),
  /** True when the estimate is chars/4 rather than a real tokenizer count. */
  estimated: z.boolean()
}).strict()

export type CodeMapNode = z.infer<typeof codeMapNodeSchema>
export type CodeMapSymbol = z.infer<typeof codeMapSymbolSchema>
export type CodeMapGitSummary = z.infer<typeof codeMapGitSummarySchema>
export type CodeRepoMap = z.infer<typeof codeRepoMapSchema>
export type CodeRepoMapResult = z.infer<typeof codeRepoMapResultSchema>
export type CodeRepoMapRefreshInput = z.infer<typeof codeRepoMapRefreshInputSchema>
export type CodeContextSourceKind = z.infer<typeof codeContextSourceKindSchema>
export type CodeContextChip = z.infer<typeof codeContextChipSchema>
export type CodeContextDropped = z.infer<typeof codeContextDroppedSchema>
export type CodeContextCandidate = z.infer<typeof codeContextCandidateSchema>
export type CodeBuildContextInput = z.infer<typeof codeBuildContextInputSchema>
export type CodeBuildContextResult = z.infer<typeof codeBuildContextResultSchema>
