/**
 * Repository context engine — pure logic (PRDIDE §9, PHASE 9).
 *
 * This module holds the parts of the context engine that touch NO filesystem
 * and NO Electron: token estimation, candidate ranking, budget packing, and
 * the manifest/language heuristics for the repo map. Keeping them pure means
 * the budget invariant ("never exceed the token budget") and the redaction
 * boundary can be unit-tested against fixtures without standing up a desktop.
 *
 * The main-process service (`code-context-service.ts`) walks the tree and calls
 * these functions; it never re-implements ranking or packing.
 */

export interface ContextCandidate {
  readonly kind:
    | 'repo-map' | 'file' | 'selection' | 'diagnostics' | 'git' | 'symbol' | 'search' | 'open-tab'
  readonly label: string
  readonly content: string
  readonly explicit: boolean
  readonly weight: number
  readonly secretGuarded: boolean
}

export interface ContextChip {
  readonly kind: ContextCandidate['kind']
  readonly label: string
  readonly content: string
  readonly explicit: boolean
  readonly estimatedTokens: number
  readonly redacted: boolean
}

export interface ContextDropped {
  readonly kind: ContextCandidate['kind']
  readonly label: string
  readonly reason: 'budget' | 'secret-guarded' | 'empty'
}

export interface BuildContextResult {
  readonly chips: readonly ContextChip[]
  readonly dropped: readonly ContextDropped[]
  readonly usedTokens: number
  readonly budgetTokens: number
  readonly estimated: boolean
}

/**
 * Heuristic token count. No provider client here ships a tokenizer, so this is
 * the chars/4 estimate the UI labels "estimated" (§9.4). Deliberately rounds
 * UP: undercounting tokens is the direction that overflows a real context
 * window, so the estimate errs toward packing less, not more.
 */
export function estimateTokens(text: string): number {
  if (text.length === 0) return 0
  return Math.ceil(text.length / 4)
}

/**
 * Default per-kind priority. Higher packs first. Explicit chips are boosted
 * above ALL inferred sources regardless of kind — "what you attached outranks
 * what I guessed" (§9.3). The repo map is capped separately (see BUDGET below)
 * because a large map would otherwise crowd out the actual code under
 * discussion.
 */
const KIND_PRIORITY: Record<ContextCandidate['kind'], number> = {
  selection: 100,
  file: 90,
  diagnostics: 80,
  symbol: 70,
  'open-tab': 60,
  git: 50,
  search: 40,
  'repo-map': 30
}

/** The repo map never consumes more than this share of the budget (§9.4 packing order). */
const REPO_MAP_TOKEN_CAP = 1_024

const rank = (candidate: ContextCandidate): number => {
  const base = KIND_PRIORITY[candidate.kind] + candidate.weight
  return candidate.explicit ? base + 1_000 : base
}

/**
 * Pack ranked candidates into a token budget, reporting every drop.
 *
 * Invariants tested in code-context.test.ts:
 *  - the sum of packed chip tokens never exceeds `budgetTokens`;
 *  - a secret-guarded candidate that was NOT explicitly attached is dropped
 *    with reason 'secret-guarded' and its content never appears in a chip;
 *  - a remote-locality build runs `redact` over every packed chip and marks
 *    the chip `redacted` when the content changed;
 *  - anything that does not fit is dropped with reason 'budget' — never
 *    silently truncated into a misleading half-chip.
 */
export function buildContext(
  input: {
    readonly candidates: readonly ContextCandidate[]
    readonly budgetTokens: number
    readonly locality: 'local' | 'remote'
  },
  redact: (text: string) => string
): BuildContextResult {
  const chips: ContextChip[] = []
  const dropped: ContextDropped[] = []
  let used = 0
  let repoMapUsed = 0

  const ordered = [...input.candidates].sort((a, b) => rank(b) - rank(a))

  for (const candidate of ordered) {
    // A secret-guarded file must be explicitly attached to be sent to a model
    // (RULE D, §9.5). Inferred attachment of one is refused, not redacted —
    // the safe default for a credential file is "not in the prompt at all".
    if (candidate.secretGuarded && !candidate.explicit) {
      dropped.push({ kind: candidate.kind, label: candidate.label, reason: 'secret-guarded' })
      continue
    }

    const content = input.locality === 'remote' ? redact(candidate.content) : candidate.content
    const redacted = content !== candidate.content
    if (content.trim().length === 0) {
      dropped.push({ kind: candidate.kind, label: candidate.label, reason: 'empty' })
      continue
    }

    const tokens = estimateTokens(content)

    // The repo map is capped so a big skeleton never starves the real code.
    if (candidate.kind === 'repo-map' && repoMapUsed + tokens > REPO_MAP_TOKEN_CAP) {
      dropped.push({ kind: candidate.kind, label: candidate.label, reason: 'budget' })
      continue
    }
    if (used + tokens > input.budgetTokens) {
      dropped.push({ kind: candidate.kind, label: candidate.label, reason: 'budget' })
      continue
    }

    used += tokens
    if (candidate.kind === 'repo-map') repoMapUsed += tokens
    chips.push({
      kind: candidate.kind,
      label: candidate.label,
      content,
      explicit: candidate.explicit,
      estimatedTokens: tokens,
      redacted
    })
  }

  return { chips, dropped, usedTokens: used, budgetTokens: input.budgetTokens, estimated: true }
}

/**
 * The token budget for a model, per §9.4: min(contextWindow × 0.6, userSetting).
 * An unknown context window falls back to a conservative 8k, which the UI notes.
 */
export function contextBudgetFor(
  contextWindowTokens: number | null,
  userSettingTokens: number
): { budget: number; conservative: boolean } {
  if (contextWindowTokens === null || contextWindowTokens <= 0) {
    return { budget: Math.min(8_192, userSettingTokens), conservative: true }
  }
  const modelShare = Math.floor(contextWindowTokens * 0.6)
  return { budget: Math.max(256, Math.min(modelShare, userSettingTokens)), conservative: false }
}

/**
 * Render a repo map to a compact plain-text summary for a context chip.
 *
 * Deliberately bounded: the skeleton and symbol list are capped so the summary
 * stays a cheap orientation aid, not a second copy of the tree. A `partial`
 * map is announced up front so the model treats it as a skeleton, not full
 * comprehension (§18).
 */
export function formatRepoMapSummary(map: {
  readonly name: string
  readonly languages: readonly string[]
  readonly frameworks: readonly string[]
  readonly entryPoints: readonly string[]
  readonly scripts: readonly string[]
  readonly dependencies: readonly string[]
  readonly symbols: ReadonlyArray<{ file: string; name: string; kind: string; line: number }>
  readonly git: { isRepo: boolean; branch: string | null; ahead: number; behind: number; dirtyCount: number }
  readonly fileCount: number
  readonly partial: boolean
}): string {
  const lines: string[] = []
  lines.push(`# Repository map: ${map.name}${map.partial ? ' (PARTIAL — large repo, skeleton only)' : ''}`)
  lines.push(`Files scanned: ${map.fileCount}`)
  if (map.languages.length > 0) lines.push(`Languages: ${map.languages.join(', ')}`)
  if (map.frameworks.length > 0) lines.push(`Frameworks/tools: ${map.frameworks.join(', ')}`)
  if (map.entryPoints.length > 0) lines.push(`Entry points: ${map.entryPoints.join(', ')}`)
  if (map.scripts.length > 0) lines.push(`Scripts: ${map.scripts.slice(0, 30).join(', ')}`)
  if (map.dependencies.length > 0) lines.push(`Dependencies: ${map.dependencies.slice(0, 60).join(', ')}`)
  if (map.git.isRepo) {
    lines.push(`Git: branch ${map.git.branch ?? 'unknown'}, ahead ${map.git.ahead}, behind ${map.git.behind}, ${map.git.dirtyCount} changed`)
  }
  const symbolsByFile = new Map<string, string[]>()
  for (const symbol of map.symbols.slice(0, 400)) {
    const list = symbolsByFile.get(symbol.file) ?? []
    list.push(`${symbol.kind} ${symbol.name}:${symbol.line}`)
    symbolsByFile.set(symbol.file, list)
  }
  if (symbolsByFile.size > 0) {
    lines.push('', 'Key symbols:')
    for (const [file, names] of [...symbolsByFile.entries()].slice(0, 60)) {
      lines.push(`  ${file}: ${names.slice(0, 12).join(', ')}`)
    }
  }
  return lines.join('\n')
}

// ── Repo-map heuristics (pure; the service supplies the file list) ───────────

const EXTENSION_LANGUAGE: Record<string, string> = {
  ts: 'TypeScript', tsx: 'TypeScript', mts: 'TypeScript', cts: 'TypeScript',
  js: 'JavaScript', jsx: 'JavaScript', mjs: 'JavaScript', cjs: 'JavaScript',
  py: 'Python', rs: 'Rust', go: 'Go', java: 'Java', kt: 'Kotlin',
  c: 'C', h: 'C', cpp: 'C++', cc: 'C++', hpp: 'C++', cs: 'C#',
  rb: 'Ruby', php: 'PHP', swift: 'Swift', scala: 'Scala', sh: 'Shell',
  html: 'HTML', css: 'CSS', scss: 'CSS', json: 'JSON', md: 'Markdown',
  yml: 'YAML', yaml: 'YAML', sql: 'SQL', vue: 'Vue', svelte: 'Svelte'
}

/** Detect languages by file-extension frequency, most common first. */
export function detectLanguages(relativePaths: readonly string[]): string[] {
  const counts = new Map<string, number>()
  for (const path of relativePaths) {
    const dot = path.lastIndexOf('.')
    if (dot < 0) continue
    const ext = path.slice(dot + 1).toLowerCase()
    const language = EXTENSION_LANGUAGE[ext]
    if (language === undefined) continue
    counts.set(language, (counts.get(language) ?? 0) + 1)
  }
  return [...counts.entries()].sort((a, b) => b[1] - a[1]).map(([language]) => language).slice(0, 20)
}

/**
 * Detect frameworks/toolchains from dependency names and manifest presence.
 * Names only — the caller passes the dependency name list it already parsed,
 * never lockfile contents (RULE D). Matching is on exact name or a known
 * prefix so `react-dom` implies React without a fuzzy false positive.
 */
export function detectFrameworks(
  dependencyNames: readonly string[],
  manifestFiles: readonly string[]
): string[] {
  const found = new Set<string>()
  const deps = new Set(dependencyNames.map((name) => name.toLowerCase()))
  const has = (name: string): boolean => deps.has(name) || [...deps].some((d) => d.startsWith(`${name}/`) || d.startsWith(`${name}-`))

  const depRules: Array<[string, string]> = [
    ['react', 'React'], ['vue', 'Vue'], ['svelte', 'Svelte'], ['@angular/core', 'Angular'],
    ['next', 'Next.js'], ['nuxt', 'Nuxt'], ['vite', 'Vite'], ['webpack', 'Webpack'],
    ['express', 'Express'], ['fastify', 'Fastify'], ['electron', 'Electron'],
    ['vitest', 'Vitest'], ['jest', 'Jest'], ['playwright', 'Playwright'], ['mocha', 'Mocha'],
    ['tailwindcss', 'Tailwind'], ['zod', 'Zod'], ['prisma', 'Prisma'], ['typeorm', 'TypeORM'],
    ['django', 'Django'], ['flask', 'Flask'], ['fastapi', 'FastAPI'], ['pytest', 'pytest'],
    ['numpy', 'NumPy'], ['pandas', 'pandas'], ['torch', 'PyTorch'], ['tensorflow', 'TensorFlow']
  ]
  for (const [dep, label] of depRules) {
    if (has(dep)) found.add(label)
  }

  const manifestSet = new Set(manifestFiles.map((file) => file.toLowerCase()))
  const manifestRules: Array<[string, string]> = [
    ['cargo.toml', 'Cargo'], ['go.mod', 'Go modules'], ['pyproject.toml', 'Python (pyproject)'],
    ['requirements.txt', 'pip'], ['gemfile', 'Bundler'], ['pom.xml', 'Maven'],
    ['build.gradle', 'Gradle'], ['makefile', 'Make'], ['dockerfile', 'Docker']
  ]
  for (const [file, label] of manifestRules) {
    if (manifestSet.has(file)) found.add(label)
  }
  return [...found].slice(0, 40)
}
