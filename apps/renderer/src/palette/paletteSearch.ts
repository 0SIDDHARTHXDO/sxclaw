// Pure palette search + ranking engine (PRD §12.3 ranking, §12.5 universal search). DOM-free and
// deterministic: the caller passes `now` (epoch ms) — no Date.now / Math.random here — so frecency
// decay is reproducible in the node vitest env. The live search worker (Increment C) calls this; it
// never touches the network or disk (§12.5 privacy: queries never leave the device).
import {
  type ResultType, type PaletteGroup, type ScopeKind, type PaletteContext,
  RESULT_GROUP_ORDER, GROUP_LABEL, GROUP_PAGE_SIZE, ASK_MIN_CHARS,
  parseScope, scopeAllows,
} from './commandRegistry'

/** Match-quality tiers (§12.3): exact prefix, word-start, fuzzy subsequence, then typo-tolerant. */
export const MATCH_EXACT_PREFIX = 1.0
export const MATCH_WORD_START = 0.8
export const MATCH_FUZZY = 0.5
export const MATCH_TYPO = 0.4

/** Frecency: a 14-day half-life decay on use-count (§12.3), weighted into the score. */
export const FRECENCY_HALF_LIFE_DAYS = 14
export const FRECENCY_WEIGHT = 0.6
const MS_PER_DAY = 86_400_000

/** Context boosts (§12.3): a direct boostOn match adds 40%, a type-level match adds 20%. */
export const CONTEXT_BOOST_DIRECT = 0.4
export const CONTEXT_BOOST_TYPE = 0.2
export const CONTEXT_TYPE_BOOST: Partial<Record<PaletteContext, readonly ResultType[]>> = {
  'run-live': ['task'],
  'run-custody': ['task'],
  'composer-focused': ['skill', 'model', 'context'],
  'list-focused': ['task', 'file'],
}

/** A result is promoted to the synthetic Top hit when it scores >= 1.5x the next best (§12.3). */
export const TOP_HIT_RATIO = 1.5

/** Typo tolerance (§12.3): 1 edit for queries >= 4 chars, 2 edits for >= 8. */
export const TYPO_1_MIN_LEN = 4
export const TYPO_2_MIN_LEN = 8
export interface SearchItem {
  id: string
  type: ResultType
  title: string
  subtitle?: string
  keywords?: readonly string[]
  /** Context key that boosts this item's rank when active (§12.3). */
  boostOn?: PaletteContext
  hasPreview?: boolean
}

/** Per-item usage snapshot the caller persists; drives frecency. `lastUsedAt` is epoch ms. */
export interface UsageStat { count: number; lastUsedAt: number }

/** A half-open [start, end) slice of the title that matched, for highlighting matched chars. */
export type MatchRange = readonly [number, number]

export interface MatchResult {
  tier: 'prefix' | 'word' | 'fuzzy' | 'typo'
  score: number
  ranges: readonly MatchRange[]
}

export interface PaletteResult {
  id: string
  type: ResultType
  title: string
  subtitle?: string
  score: number
  ranges: readonly MatchRange[]
  hasPreview: boolean
  isTopHit: boolean
}

export interface PaletteResultGroup {
  group: PaletteGroup | 'recent' | 'suggested'
  label: string
  items: readonly PaletteResult[]
  total: number
  hasMore: boolean
}

export interface PaletteResults {
  groups: readonly PaletteResultGroup[]
  flat: readonly PaletteResult[]
  topHitId: string | null
  scope: ScopeKind | null
}
/**
 * Bounded Levenshtein distance; returns `max + 1` once it provably exceeds `max` (cheap early-out).
 * Uses two module-level scratch rows and charCodeAt so the typo tier costs no per-call allocation
 * when scanned across a large index each keystroke (§7.9 budget). Not reentrant — single-threaded.
 */
const LEV_A: number[] = []
const LEV_B: number[] = []
export function levenshtein(a: string, b: string, max: number): number {
  if (Math.abs(a.length - b.length) > max) return max + 1
  const n = b.length
  let prev = LEV_A
  let curr = LEV_B
  for (let j = 0; j <= n; j++) prev[j] = j
  for (let i = 1; i <= a.length; i++) {
    curr[0] = i
    let rowMin = i
    const ac = a.charCodeAt(i - 1)
    for (let j = 1; j <= n; j++) {
      const cost = ac === b.charCodeAt(j - 1) ? 0 : 1
      const v = Math.min((prev[j] ?? 0) + 1, (curr[j - 1] ?? 0) + 1, (prev[j - 1] ?? 0) + cost)
      curr[j] = v
      if (v < rowMin) rowMin = v
    }
    if (rowMin > max) return max + 1
    const tmp = prev; prev = curr; curr = tmp
  }
  return prev[n] ?? max + 1
}

const WORD_SPLIT = /[\s\-_./:]+/
function words(text: string): string[] { return text.split(WORD_SPLIT).filter((w) => w.length > 0) }

/** Edit budget for typo tolerance by query length (§12.3). */
function typoBudget(len: number): number {
  if (len >= TYPO_2_MIN_LEN) return 2
  if (len >= TYPO_1_MIN_LEN) return 1
  return 0
}
/** Build a highlight range tuple (keeps tuple typing under strict / noUncheckedIndexedAccess). */
const rng = (start: number, end: number): MatchRange => [start, end]

/** Merge adjacent/overlapping ranges so a run of matched chars renders as one mark. */
export function mergeRanges(ranges: readonly MatchRange[]): MatchRange[] {
  if (ranges.length === 0) return []
  const sorted = ranges.map((r) => [r[0], r[1]] as [number, number]).sort((a, b) => a[0] - b[0])
  const first = sorted[0]!
  const out: [number, number][] = [[first[0], first[1]]]
  for (let i = 1; i < sorted.length; i++) {
    const last = out[out.length - 1]!
    const cur = sorted[i]!
    if (cur[0] <= last[1]) last[1] = Math.max(last[1], cur[1])
    else out.push([cur[0], cur[1]])
  }
  return out
}
/**
 * A search text reduced to the forms the tiers need, computed ONCE per text so a keystroke over a
 * large index never re-lowercases or re-splits (the §7.9 budget: results per keystroke with 10,000
 * items under 30 ms). `starts` are the whitespace-delimited tokens (lowercased, with their offset in
 * the original) for word-start; `typoWords` are the WORD_SPLIT tokens for typo tolerance.
 */
interface TextNorm {
  lower: string
  starts: readonly { lower: string; offset: number }[]
  typoWords: readonly string[]
}

function normalizeText(text: string): TextNorm {
  const lower = text.toLowerCase()
  const starts: { lower: string; offset: number }[] = []
  let offset = 0
  for (const w of text.split(/(\s+)/)) {
    if (w.trim().length > 0) starts.push({ lower: w.toLowerCase(), offset })
    offset += w.length
  }
  return { lower, starts, typoWords: words(lower) }
}

/** Score a query against an already-normalized text (§12.3 tiers), producing ranges over the text. */
function matchNorm(query: string, norm: TextNorm): MatchResult | null {
  const q = query.toLowerCase().trim()
  if (q === '') return null
  const t = norm.lower
  if (t.startsWith(q)) return { tier: 'prefix', score: MATCH_EXACT_PREFIX, ranges: [rng(0, q.length)] }
  // Word-start: a token begins with the query.
  for (const s of norm.starts) {
    if (s.lower.startsWith(q)) return { tier: 'word', score: MATCH_WORD_START, ranges: [rng(s.offset, s.offset + q.length)] }
  }
  // Fuzzy subsequence: every query char appears in order. Scan cheaply first (no allocation); only
  // rebuild highlight ranges once it's a confirmed match — the common case at scale is a miss.
  let qi = 0
  for (let ti = 0; ti < t.length && qi < q.length; ti++) {
    if (t.charCodeAt(ti) === q.charCodeAt(qi)) qi++
  }
  if (qi === q.length) {
    const hit: MatchRange[] = []
    let k = 0
    for (let ti = 0; ti < t.length && k < q.length; ti++) {
      if (t.charCodeAt(ti) === q.charCodeAt(k)) { hit.push(rng(ti, ti + 1)); k++ }
    }
    return { tier: 'fuzzy', score: MATCH_FUZZY, ranges: mergeRanges(hit) }
  }
  // Typo tolerance: bounded edit distance against the whole text or its best word.
  const budget = typoBudget(q.length)
  if (budget > 0) {
    if (levenshtein(q, t, budget) <= budget) return { tier: 'typo', score: MATCH_TYPO, ranges: [] }
    for (const c of norm.typoWords) {
      if (levenshtein(q, c, budget) <= budget) return { tier: 'typo', score: MATCH_TYPO, ranges: [] }
    }
  }
  return null
}

/** Score one query against one text (§12.3 tiers), producing highlight ranges over the text. */
export function matchText(query: string, text: string): MatchResult | null {
  return matchNorm(query, normalizeText(text))
}
/** Frecency score for an item: use-count decayed by a 14-day half-life since last use (§12.3). */
export function frecency(stat: UsageStat | undefined, now: number): number {
  if (!stat || stat.count <= 0) return 0
  const ageDays = Math.max(0, (now - stat.lastUsedAt) / MS_PER_DAY)
  return stat.count * Math.pow(0.5, ageDays / FRECENCY_HALF_LIFE_DAYS)
}

/** Context multiplier (§12.3): 1.4 for a direct boostOn match, 1.2 for a type-level match, else 1.0. */
export function contextMultiplier(item: SearchItem, context: PaletteContext | null): number {
  if (context == null) return 1
  if (item.boostOn === context) return 1 + CONTEXT_BOOST_DIRECT
  if ((CONTEXT_TYPE_BOOST[context] ?? []).includes(item.type)) return 1 + CONTEXT_BOOST_TYPE
  return 1
}

/**
 * Per-item normalized text, memoized on the item object. The live search worker holds a stable item
 * index across keystrokes, so each item's title/keywords are normalized once and every subsequent
 * keystroke reuses it — that is what keeps per-keystroke work under the §7.9 budget at 10,000 items.
 */
interface ItemNorm { title: TextNorm; keywords: readonly TextNorm[] }
const NORM_CACHE = new WeakMap<SearchItem, ItemNorm>()
function itemNorm(item: SearchItem): ItemNorm {
  let n = NORM_CACHE.get(item)
  if (n == null) {
    n = { title: normalizeText(item.title), keywords: (item.keywords ?? []).map(normalizeText) }
    NORM_CACHE.set(item, n)
  }
  return n
}

/** Score one item against the query; null when nothing matches. Ranges are over the title only. */
export function scoreItem(
  item: SearchItem, query: string, context: PaletteContext | null,
  stat: UsageStat | undefined, now: number,
): PaletteResult | null {
  const norm = itemNorm(item)
  const titleMatch = matchNorm(query, norm.title)
  let best = titleMatch
  for (const kw of norm.keywords) {
    const m = matchNorm(query, kw)
    if (m && (!best || m.score > best.score)) best = m
  }
  if (!best) return null
  const base = (best.score + FRECENCY_WEIGHT * frecency(stat, now)) * contextMultiplier(item, context)
  return {
    id: item.id, type: item.type, title: item.title,
    ...(item.subtitle != null ? { subtitle: item.subtitle } : {}),
    score: base, ranges: titleMatch?.ranges ?? [], hasPreview: item.hasPreview === true, isTopHit: false,
  }
}
export interface SearchOptions {
  now: number
  context?: PaletteContext | null
  scope?: ScopeKind | null
  stats?: Record<string, UsageStat>
  recent?: readonly string[]
  suggested?: readonly string[]
  pageSize?: number
  askMinChars?: number
}

/** Rank items for a query and shape them into palette groups (§12.3). Pure + deterministic. */
export function searchPalette(items: readonly SearchItem[], rawQuery: string, opts: SearchOptions): PaletteResults {
  const { now } = opts
  const context = opts.context ?? null
  const stats = opts.stats ?? {}
  const pageSize = opts.pageSize ?? GROUP_PAGE_SIZE
  const askMinChars = opts.askMinChars ?? ASK_MIN_CHARS
  const parsed = parseScope(rawQuery)
  const scope = opts.scope ?? parsed.scope
  const term = parsed.term
  const inScope = (t: ResultType): boolean => scope == null || scopeAllows(scope, t)

  // Empty query: Recent (up to pageSize) + Suggested (§12.3).
  if (term.trim() === '') {
    return emptyQueryResults(items, opts.recent ?? [], opts.suggested ?? [], scope, pageSize)
  }

  const scored: PaletteResult[] = []
  for (const item of items) {
    if (!inScope(item.type)) continue
    const r = scoreItem(item, term, context, stats[item.id], now)
    if (r) scored.push(r)
  }
  scored.sort((a, b) => b.score - a.score || a.title.localeCompare(b.title) || a.id.localeCompare(b.id))
  return shapeResults(scored, scope, term, pageSize, askMinChars)
}
/** Group ranked results by type in the fixed order, mark the Top hit, append the Ask row (§12.3). */
function shapeResults(
  scored: PaletteResult[], scope: ScopeKind | null, term: string, pageSize: number, askMinChars: number,
): PaletteResults {
  // Top hit: the best result when it clears 1.5x the runner-up (§12.3).
  const first = scored[0]
  const second = scored[1]
  let topHitId: string | null = null
  if (first && (!second || first.score >= second.score * TOP_HIT_RATIO)) {
    topHitId = first.id
    first.isTopHit = true
  }
  const groups: PaletteResultGroup[] = []
  const flat: PaletteResult[] = []
  if (topHitId && first) {
    groups.push({ group: 'top', label: GROUP_LABEL.top, items: [first], total: 1, hasMore: false })
    flat.push(first)
  }
  for (const group of RESULT_GROUP_ORDER) {
    if (group === 'top' || group === 'ask') continue
    const all = scored.filter((r) => r.type === group && r.id !== topHitId)
    if (all.length === 0) continue
    const items = all.slice(0, pageSize)
    groups.push({ group, label: GROUP_LABEL[group], items, total: all.length, hasMore: all.length > items.length })
    flat.push(...items)
  }
  // Ask SXCLAW: a fallback row once the (unscoped) query is long enough (§12.2).
  if (scope == null && term.trim().length >= askMinChars) {
    const ask: PaletteResult = {
      id: 'ask:sxclaw', type: 'ask', title: `Ask SXCLAW: “${term.trim()}”`,
      score: 0, ranges: [], hasPreview: false, isTopHit: false,
    }
    groups.push({ group: 'ask', label: GROUP_LABEL.ask, items: [ask], total: 1, hasMore: false })
    flat.push(ask)
  }
  return { groups, flat, topHitId, scope }
}
/** Empty-query view: Recent then Suggested, resolved from item ids (§12.3). */
function emptyQueryResults(
  items: readonly SearchItem[], recentIds: readonly string[], suggestedIds: readonly string[],
  scope: ScopeKind | null, pageSize: number,
): PaletteResults {
  const byId = new Map(items.map((it) => [it.id, it]))
  const toResult = (id: string): PaletteResult | null => {
    const it = byId.get(id)
    if (!it || (scope != null && !scopeAllows(scope, it.type))) return null
    return {
      id: it.id, type: it.type, title: it.title,
      ...(it.subtitle != null ? { subtitle: it.subtitle } : {}),
      score: 0, ranges: [], hasPreview: it.hasPreview === true, isTopHit: false,
    }
  }
  const notNull = (r: PaletteResult | null): r is PaletteResult => r !== null
  const groups: PaletteResultGroup[] = []
  const flat: PaletteResult[] = []
  const recent = recentIds.map(toResult).filter(notNull).slice(0, pageSize)
  if (recent.length > 0) {
    groups.push({ group: 'recent', label: 'Recent', items: recent, total: recent.length, hasMore: false })
    flat.push(...recent)
  }
  const suggested = suggestedIds.map(toResult).filter(notNull).slice(0, pageSize)
  if (suggested.length > 0) {
    groups.push({ group: 'suggested', label: 'Suggested', items: suggested, total: suggested.length, hasMore: false })
    flat.push(...suggested)
  }
  return { groups, flat, topHitId: null, scope }
}

/** Keep the selection on the same result id across re-ranks; fall back to the first row (§12.5). */
export function pinSelection(prevId: string | null, results: PaletteResults): string | null {
  if (prevId != null && results.flat.some((r) => r.id === prevId)) return prevId
  return results.flat[0]?.id ?? null
}
