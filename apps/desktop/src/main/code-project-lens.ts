import { parse } from '@babel/parser'
import ignore, { type Ignore } from 'ignore'
import { lstat, readFile, readdir, realpath } from 'node:fs/promises'
import { basename, extname, join, posix, resolve } from 'node:path'
import { setImmediate } from 'node:timers/promises'
import { readProjectRules } from './code-project-rules'

const MAX_FILES = 50_000
const MAX_BYTES = 256 * 1024 * 1024
const skip = /^(?:node_modules|bower_components|__pycache__|vendor|dist|out|target|build|coverage|obj|bin|venv|generated|secrets?|credentials?)$/i
const source = /\.(?:[cm]?[jt]sx?|py|rb|rs|go|cs|java|kt|swift|php|cpp|cc|cxx|c|h|hpp|sql|prisma|proto|dart|vue|svelte|graphql)$/i
const privateFile = /(?:^|[.\-_])(?:secrets?|credentials?|private[-_]?key|passwords?|tokens?|auth[-_]?keys|id_rsa|min|bundle|generated)(?:[.\-_]|$)/i
const js = /\.[cm]?[jt]sx?$/i
const generic = new Set('the and this that add update remove change file create with about from return async for into new all test tests function class export import const default true false null string void public private static get set'.split(' '))
const terms = (s: string) => s.replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase().split(/[^a-z0-9]+/).filter(t => t.length > 1 && !generic.has(t))
type Rule = { prefix: string; rule: Ignore }
// Local query expansion. A term from one group never recursively expands into
// another. Weight an actual identifier match above a related concept.
const vocabulary = [
  'login signin authentication auth identity session oauth password sign',
  'register signup onboarding registration',
  'basket cart shopping checkout',
  'billing payment invoice charges refund transaction',
  'stock inventory warehouse sku availability',
  'shipment shipping tracking dispatch delivery logistics',
  'price discount coupon subtotal totals pricing tax',
  'access permission permissions authorization roles rbac',
  'storage database db migration migrations schema persistence repository',
  'client frontend ui view components screen',
  'backend server controller endpoint route api',
  'search filter query lookup',
  'queue background job worker schedule scheduler',
  'settings preferences configuration config'
].map(group => group.split(' '))
function expand(keys: Set<string>) {
  const near = new Set<string>()
  for (const group of vocabulary) {
    if (group.some(word => keys.has(word))) for (const word of group) if (!keys.has(word)) near.add(word)
  }
  return near
}
type Domains = NonNullable<NonNullable<Awaited<ReturnType<typeof readProjectRules>>>['domains']>
type Entry = { stamp: string; names: string[]; uses: string[]; imports: string[]; signals: string[]; words: string[]; ast: boolean }
type Link = { path: string; via: string }
type Graph = { files: Map<string, Entry>; dependencies: Map<string, Link[]>; consumers: Map<string, Link[]>; lookup: Lookup }

// Bound auxiliary memory independently from the source budget. If a particularly
// diverse corpus exceeds it, keep full search coverage with a linear fallback.
class Lookup {
  readonly #modules = new Map<string, number>()
  modules: [string, number][] = []
  finish() { this.modules = [...this.#modules].sort((a,b) => b[1]-a[1]).slice(0, 12); this.#modules.clear() }
  readonly #terms = new Map<string, string[]>()
  #count = 0
  #limited = false
  index(path: string, entry: Entry) {
    const group = path.includes('/') ? path.slice(0, path.indexOf('/')) : '(root)'
    this.#modules.set(group, (this.#modules.get(group) ?? 0) + 1)
    if (this.#limited) return
    for (const key of new Set([...entry.words, ...entry.names.map(name => name.toLowerCase())])) {
      if (++this.#count > 900_000 || this.#terms.size > 200_000) {
        this.#terms.clear()
        this.#limited = true
        return
      }
      const paths = this.#terms.get(key)
      if (paths) paths.push(path)
      else this.#terms.set(key, [path])
    }
  }

  find(files: Map<string, Entry>, path: string | undefined, keys: Set<string>, symbols: Set<string>, exact: string): Iterable<string> {
    if (path) return files.has(path) ? [path] : []
    if (this.#limited) return files.keys()
    if (symbols.has(exact)) {
      const declarations = this.#terms.get(exact)?.filter(file =>
        files.get(file)!.names.some(name => name.toLowerCase() === exact))
      if (declarations?.length) return declarations
    }
    const candidates = new Set<string>()
    for (const key of new Set([...keys, ...symbols])) {
      for (const file of this.#terms.get(key) ?? []) candidates.add(file)
    }
    return candidates
  }
}

const testFile = /(?:^|\/)(?:__tests__|tests?|spec|androidTest)\/|(?:^|\/)test_[^/]+\.py$|(?:\.spec|\.test|_test|Tests?|Spec)\.[a-z0-9]+$/
function impactedTests(file: string, consumers: Map<string, Link[]>) {
  const seen = new Set([file])
  const queue = [{path:file, depth:0}]
  const tests: {path:string; depth:number}[] = []
  let inspected = 0
  for (let index = 0; index < queue.length; index++) {
    const current = queue[index]!
    if (current.depth >= 5) break
    for (const link of consumers.get(current.path) ?? []) {
      if (++inspected > 3000) return tests
      if (link.via !== 'import' || seen.has(link.path)) continue
      seen.add(link.path)
      const target = {path:link.path, depth:current.depth + 1}
      if (testFile.test(link.path)) {
        tests.push(target)
        if (tests.length === 5) return tests
      } else queue.push(target)
    }
  }
  return tests
}
export type LensSummary = { indexed: number; parsed: number; reused: number; skipped: number; limited: boolean; astFiles: number }

export function parseScript(path: string, text: string) {
  const ts = /\.[cm]?tsx?$/i.test(path)
  return parse(text, { sourceType: 'unambiguous', plugins: [
    ...(ts ? ['typescript' as const] : []), ...(!ts || /x$/i.test(path) ? ['jsx' as const] : []), 'decorators-legacy'
  ], attachComment: false })
}

function extract(path: string, text: string, stamp: string): Entry {
  const names = new Set<string>(), uses = new Set<string>(), imports = new Set<string>(), signals = new Set<string>()
  let ast = false
  if (js.test(path)) {
    try {
      const stack: unknown[] = [parseScript(path, text).program]
      while (stack.length) {
        const value = stack.pop()
        if (!value || typeof value !== 'object') continue
        if (Array.isArray(value)) { for (const item of value) stack.push(item); continue }
        const node = value as { type?: string; name?: string; id?: { name?: string }; source?: { value?: string }; key?: { name?: string } }
        if (!node.type) continue
        if (node.type === 'Identifier' && node.name) uses.add(node.name)
        if (node.id?.name && /Declaration$|Declarator$/.test(node.type)) names.add(node.id.name)
        if (node.key?.name && /Method$/.test(node.type)) names.add(node.key.name)
        if (node.source?.value && /Import|Export/.test(node.type)) imports.add(node.source.value)
        for (const item of Object.values(node)) if (item && typeof item === 'object') stack.push(item)
      }
      ast = true
    } catch { /* Unfinished edits still get a lexical outline. */ }
  }
  if (!ast) {
    for (const m of text.matchAll(/\b(?:class|struct|interface|fn|def|enum|type|func|function|fun|model|const|record|trait|message|void|int|string|bool|double|float)\s+([A-Za-z_]\w*)/g)) names.add(m[1]!)
    for (const m of text.matchAll(/[A-Za-z_]\w{2,}/g)) uses.add(m[0])
    for (const m of text.matchAll(/(?:^|\n)\s*(?:from|import|using|use|#include)\s+["<]?([\w./:]+)/g)) imports.add(m[1]!)
  }
  for (const m of text.matchAll(/\b(?:require|import)\s*\(\s*['"]([^'"]+)['"]/g)) imports.add(m[1]!)
  // Keep only static route and table identifiers. Never include literals, query strings or row data.
  for (const m of text.matchAll(/(?:\b(?:get|post|put|patch|delete|route|fetch|request)|Mapping)\s*\(\s*['"](\/[\w/:\-{}]{2,100})['"]/gi)) signals.add('route ' + m[1]!.replace(/\/(?::\w+|\{\w+\})/g, '/{}'))
  for (const m of text.matchAll(/\b(?:create\s+table(?:\s+if\s+not\s+exists)?|select[^\n;]{1,100}?\s+from|insert\s+into|delete\s+from|update(?=\s+\w+\s+set\b))\s+["[]?(\w{2,80})/gi)) signals.add('table ' + m[1]!.toLowerCase())
  if (path.endsWith('.prisma')) for (const m of text.matchAll(/\bmodel\s+(\w+)\s*\{/g)) signals.add('table ' + m[1]!.toLowerCase())
  for (const m of text.matchAll(/(?:\b(?:db|prisma)\.(\w+)\.(?:findMany|findUnique|findFirst|update|delete|create|upsert|count)\b|\b(?:__tablename__\s*=|ToTable\s*\(|Table\s*\()\s*['"]([a-zA-Z_]\w*)['"])/g)) {
    signals.add('table ' + (m[1] ?? m[2]!).toLowerCase())
  }
  // ASP.NET minimal APIs, Node dispatch and Flask path parameters. Never
  // retain query strings, interpolated values or absolute request URLs.
  for (const m of text.matchAll(/\b(?:Map(?:Get|Post|Put|Delete|Patch)|Http(?:Get|Post|Put|Delete|Patch)|route|fetch|request|api|get|post)\s*\(\s*['"](\/[\w/:\-{}<>]{2,100})(?=['"?])|\b(?:req\.url|url\.pathname|pathname)\s*===?\s*['"](\/[\w/\-]{2,100})['"]/gi)) {
    signals.add('route ' + (m[1] ?? m[2]!).replace(/\/(?::\w+|\{\w+(?::\w+)?\}|<(?:\w+:)?\w+>)/g, '/{}'))
  }
  const route = path.match(/(?:^|\/)(?:app\/(api\/[\w/[\]-]+)\/route|pages\/(api\/[\w/[\]-]+))\.[cm]?[jt]sx?$/)
  if (route) signals.add('route /' + (route[1] ?? route[2]!).replace(/\/index$/, '').replace(/\/\[\w+\]/g, '/{}'))
  for (const m of text.matchAll(/(?:\b(?:get|post|put|patch|delete|route|fetch|request)|Mapping)\s*\(\s*\x60(\/[\w/\-{}$]{2,100})\x60/gi)) {
    signals.add('route ' + m[1]!.replace(/\/\$\{\w+\}/g, '/{}'))
  }
  const limit = (values: Set<string>, n: number) => [...values].filter(s => s.length <= 128).slice(0, n)
  const defs = limit(names, 60), signalsList = limit(signals, 32)
  return { stamp, names: defs, uses: limit(uses, 160), imports: limit(imports, 1024), signals: signalsList, ast,
    words: [...new Set(terms([path, ...defs, ...signalsList].join(' ')))].slice(0, 100) }
}

async function graph(files: Map<string, Entry>, signal: AbortSignal): Promise<Graph> {
  const lookup = new Lookup()
  const dependencies = new Map<string, Link[]>(), consumers = new Map<string, Link[]>()
  const defs = new Map<string, string | null>(), routes = new Map<string, string[]>(), stems = new Map<string, string>()
  let i = 0
  for (const [path, entry] of files) {
    if (++i % 500 === 0) await setImmediate(undefined, { signal })
    lookup.index(path, entry)
    for (const name of entry.names) defs.set(name, defs.has(name) ? null : path)
    for (const item of entry.signals) {
      const paths = routes.get(item) ?? []
      if (paths.length < 16) paths.push(path)
      routes.set(item, paths)
    }
    stems.set(path.slice(0, -extname(path).length), path)
  }
  for (const [path, entry] of files) {
    if (++i % 500 === 0) await setImmediate(undefined, { signal })
    const links = new Map<string, string>()
    const add = (to: string | undefined | null, via: string) => {
      if (to && to !== path && !links.has(to) && (via === 'import' || links.size < 60)) links.set(to, via)
    }
    for (const spec of entry.imports) {
      const local = spec.startsWith('.') || spec.endsWith('.h') || spec.endsWith('.hpp')
      const alias = spec.match(/^[@~]\/([\w./-]+)$/)
      if (alias && !alias[1]!.split('/').includes('..')) {
        const base = alias[1]!.replace(/\.[cm]?[jt]sx?$/, '')
        const hits = [base, 'src/' + base].flatMap(key => [stems.get(key), stems.get(key + '/index')]).filter(Boolean)
        if (hits.length === 1) add(hits[0], 'possible alias')
        continue
      }
      const stem = local ? posix.join(posix.dirname(path), spec) : spec.replace(/\.|::/g, '/')
      add(files.has(stem) ? stem : stems.get(stem.replace(/\.[cm]?jsx?$/, '')) ?? stems.get(stem + '/index') ?? stems.get(stem + '/__init__'), 'import')
    }
    for (const item of entry.signals) for (const other of routes.get(item) ?? []) add(other, item)
    // JS module-local variable names are not evidence of a dependency between
    // modules. Prefer actual imports and explicit network/schema signals.
    if (!entry.ast) for (const name of entry.uses) {
      if (name.length >= 4 && !generic.has(name.toLowerCase())) add(defs.get(name), 'possible use of ' + name)
    }
    dependencies.set(path, [...links].map(([other, via]) => ({ path: other, via })))
    for (const [other, via] of links) {
      const list = consumers.get(other) ?? []
      if (via === 'import' && list.length < 2000) list.push({ path, via })
      else if (list.length < 200) list.push({ path, via })
      consumers.set(other, list)
    }
  }
  for (const list of consumers.values()) list.sort((a, b) => Number(b.via === 'import') - Number(a.via === 'import'))
  lookup.finish()
  return { files, dependencies, consumers, lookup }
}

// Follow only observed links. Bound the walk even for hub modules, and
// present the actual intermediate paths so a user can audit the inference.
function storageTrace(file: string, graph: Graph) {
  const paths: Link[][] = []
  const queue: Link[][] = [[]]
  const seen = new Set([file])
  for (let i = 0; i < queue.length && i < 48; i++) {
    const chain = queue[i]!
    const current = chain.at(-1)?.path ?? file
    for (const edge of (graph.dependencies.get(current) ?? []).slice(0, 24)) {
      const route = edge.via.startsWith('route ')
      const table = edge.via.startsWith('table ')
      if (seen.has(edge.path) || (!route && !table && edge.via !== 'import')) continue
      if (route && chain.some(step => step.via.startsWith('route '))) continue
      seen.add(edge.path)
      const next = [...chain, edge]
      if (table) {
        if (chain.length && paths.length < 2) paths.push(next)
      } else if (next.length < 4 && queue.length < 48) queue.push(next)
    }
  }
  return paths
}

/** Per workspace, in-memory only. Publish a complete new snapshot atomically after a scan. */
export class ProjectLens {
  #domains: Domains = []
  #graph: Graph = { files: new Map(), dependencies: new Map(), consumers: new Map(), lookup: new Lookup() }
  constructor(readonly root: string) {}

  async refresh(signal: AbortSignal): Promise<LensSummary> {
    const root = await realpath(this.root)
    const domains = (await readProjectRules(root))?.domains ?? []
    const files = new Map<string, Entry>()
    let size = 0, scanned = 0
    const stats: LensSummary = { indexed: 0, parsed: 0, reused: 0, limited: false, skipped: 0, astFiles: 0 }
    const visit = async (prefix: string, inherited: Rule[]): Promise<void> => {
      signal.throwIfAborted()
      const dir = join(root, prefix)
      if (resolve(await realpath(dir)) !== resolve(dir)) { stats.skipped++; return }
      const entries = await readdir(dir, { withFileTypes: true })
      let rules = inherited
      if (entries.some(e => e.name === '.gitignore')) {
        const p = join(dir, '.gitignore')
        const info = await lstat(p)
        if (!info.isFile() || info.size > 256_000) { stats.skipped++; return }
        rules = [...inherited, { prefix, rule: ignore().add(await readFile(p, 'utf8')) }]
      }
      const children: string[] = [], batch: string[] = []
      const flush = async () => {
        signal.throwIfAborted()
        await Promise.all(batch.splice(0).map(async path => {
          try {
            const full = join(root, path)
            const info = await lstat(full)
            if (!info.isFile() || info.nlink !== 1 || info.size > 1_048_576) { stats.skipped++; return }
            if (size + info.size > MAX_BYTES) { stats.limited = true; return }
            size += info.size
            const stamp = [info.size, info.ctimeMs, info.mtimeMs, info.ino].join(':')
            let entry = this.#graph.files.get(path)
            if (entry?.stamp === stamp) stats.reused++
            else {
              // Only open a changed file after validating its canonical path.
              // Reused entries need no disk content and the directory was checked above.
              if (await realpath(full) !== full) { stats.skipped++; return }
              const text = await readFile(full, 'utf8')
              if (text.includes('\0')) { stats.skipped++; return }
              entry = extract(path, text, stamp)
              stats.parsed++
            }
            files.set(path, entry)
            if (entry.ast) stats.astFiles++
          } catch { stats.skipped++ }
        }))
      }
      for (const e of entries) {
        if (e.name.startsWith('.') || e.isSymbolicLink() || /[\\\x00-\x1f]/.test(e.name)) continue
        const path = prefix + e.name
        if (rules.some(r => r.rule.ignores(path.slice(r.prefix.length) + (e.isDirectory() ? '/' : '')))) continue
        if (e.isDirectory() && !skip.test(e.name) && path.length < 480) children.push(path + '/')
        else if (e.isFile() && source.test(path) && !privateFile.test(e.name)) {
          if (scanned >= MAX_FILES) { stats.limited = true; break }
          scanned++
          batch.push(path)
          if (batch.length === 16) await flush()
        }
      }
      await flush()
      for (const child of children) {
        if (scanned >= MAX_FILES) { stats.limited = true; break }
        try { await visit(child, rules) } catch { signal.throwIfAborted(); stats.skipped++ }
      }
    }
    await visit('', [])
    signal.throwIfAborted()
    if (stats.parsed || files.size !== this.#graph.files.size) {
      const next = await graph(new Map([...files].sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0)), signal)
      signal.throwIfAborted()
      this.#graph = next
    }
    this.#domains = domains
    return { ...stats, indexed: files.size }
  }

  query(text: string, path?: string) {
    const { files, consumers, dependencies, lookup } = this.#graph
    const keys = new Set(terms(text.slice(0, 4096)).slice(0, 40))
    const symbols = new Set(text.slice(0, 4096).toLowerCase().match(/[a-z_]\w{2,}/g))
    const near = expand(keys)
    const queryWords = new Set(text.slice(0,4096).toLowerCase().split(/[^\p{L}\p{N}_-]+/u))
    const areas = path ? [] : this.#domains.filter(domain => domain.words.some(word => queryWords.has(word.toLowerCase()))).flatMap(domain => domain.paths.map(p => p.replace(/\/$/, '')))
    const hits: { path: string; score: number }[] = []
    const modules = lookup.modules
    const candidates = areas.length ? files.keys() :
      lookup.find(files, path, new Set([...keys, ...near]), symbols, text.slice(0, 4096).trim().toLowerCase())
    for (const file of candidates) {
      const entry = files.get(file)!
      let score = file === path ? 10000 : 0
      if (!path) {
        let related = 0
        for (const word of entry.words) {
          if (keys.has(word)) score += 3
          else if (near.has(word)) related++
        }
        if (score && terms(basename(file)).some(term => keys.has(term))) score += 2
        score += Math.min(2, related)
        if (areas.some(prefix => file === prefix || file.startsWith(prefix + '/'))) score += 10
        if (entry.names.some(name => symbols.has(name.toLowerCase()))) score += 8
      }
      if (score > 0) hits.push({ path: file, score })
    }
    const matches = hits.sort((a, b) => b.score - a.score || (a.path < b.path ? -1 : 1)).slice(0, 6).map(({ path: file }) => {
      const entry = files.get(file)!
      const direct = consumers.get(file) ?? []
      const seen = new Set([file, ...direct.map(e => e.path)])
      const downstream: string[] = []
      for (const consumer of direct.slice(0, 16)) for (const other of consumers.get(consumer.path) ?? []) {
        if (downstream.length < 6 && !seen.has(other.path)) { downstream.push(other.path); seen.add(other.path) }
      }
      return { path: file, symbols: entry.names.slice(0, 14), signals: entry.signals.slice(0, 6),
        related: dependencies.get(file)?.slice(0, 6), impact: direct.slice(0, 8), downstream,
        traces: storageTrace(file, this.#graph), tests: impactedTests(file, consumers) }
    })
    return { files: files.size, modules, matches }
  }
}
