import { parse } from '@babel/parser'
import { createHash, randomUUID } from 'node:crypto'
import ignore, { type Ignore } from 'ignore'
import { lstat, mkdir, readFile, readdir, realpath, rename, unlink, writeFile } from 'node:fs/promises'
import { basename, dirname, extname, join, posix, resolve } from 'node:path'
import { setImmediate } from 'node:timers/promises'
import { readProjectRules } from './code-project-rules'
import { parseJsoncLoose } from './extension-jsonc'
import { WorkspacePackages, workspaceManifest } from './code-workspace-imports'
import { sourceImports, SourceLinks } from './code-source-links'
import { affectedProjects, type ImpactRequest } from './code-project-impact'
import { staticMsbuildReferences } from '@openassist/environment'

const MAX_FILES = 50_000
const MAX_CACHE_BYTES = 16 * 1024 * 1024
const MAX_BYTES = 256 * 1024 * 1024
const skip = /^(?:node_modules|bower_components|__pycache__|vendor|dist|out|target|build|coverage|obj|bin|venv|generated|secrets?|credentials?)$/i
const source = /\.(?:[cm]?[jt]sx?|py|rb|rs|go|cs|java|kt|swift|php|cpp|cc|cxx|c|h|hh|hpp|hxx|inl|ipp|sql|prisma|proto|dart|vue|svelte|graphql)$/i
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
type Entry = { stamp: string; names: string[]; uses: string[]; imports: string[]; requires?: string[]; signals: string[]; words: string[]; ast: boolean }
const cacheVersion = 3
type Mapping = { pattern: string; targets: string[] }
type Aliases = Map<string, Mapping[]>

// Map compiler paths only to files that passed the same ignore and scope
// checks as the rest of the graph. Never load an external or executable config.
function aliasRules(directory: string, raw: string): Mapping[] {
  const options = (parseJsoncLoose(raw) as {compilerOptions?:{paths?:unknown; baseUrl?:unknown}} | null)?.compilerOptions
  const paths = options?.paths
  const base = options?.baseUrl ?? '.'
  if (!paths || typeof paths !== 'object' || Array.isArray(paths) || typeof base !== 'string' || /[\\:*]|^\//.test(base)) return []
  const rules: Mapping[] = []
  for (const [pattern,list] of Object.entries(paths).slice(0,128)) {
    if (!pattern || pattern.length > 128 || pattern.split('*').length > 2 || !Array.isArray(list)) continue
    const targets: string[] = []
    for (const target of list.slice(0,16)) {
      if (typeof target !== 'string' || target.length > 240 || target.split('*').length > 2 || /[\\:]|^\//.test(target)) continue
      const path = posix.join(directory, base, target)
      if (path !== '..' && !path.startsWith('../')) targets.push(path)
    }
    if (targets.length) rules.push({pattern,targets})
  }
  return rules.sort((a,b) => {
    const weight = (m:Mapping) => m.pattern.includes('*') ? m.pattern.indexOf('*') : 999
    return weight(b)-weight(a)
  })
}

function mappedPaths(path:string, spec:string, aliases:Aliases): string[] | undefined {
  if (!aliases.size || spec.startsWith('.') || spec.startsWith('/') || spec.split('/').includes('..')) return
  let dir = posix.dirname(path)
  while (!aliases.has(dir) && dir !== '.') dir = posix.dirname(dir)
  for (const {pattern,targets} of aliases.get(dir) ?? []) {
    const star = pattern.indexOf('*')
    if (star < 0) {
      if (pattern === spec) return targets
      continue
    }
    const suffix = pattern.slice(star+1)
    if (spec.startsWith(pattern.slice(0,star)) && spec.endsWith(suffix) && spec.length >= star+suffix.length) {
      const segment = spec.slice(star, spec.length-suffix.length)
      return targets.map(target => target.replace('*', () => segment))
    }
  }
}
type Link = { path: string; via: string }
type PackageLink = { specifier:string; path:string; mode:'esm'|'cjs' }
type Graph = { files: Map<string, Entry>; dependencies: Map<string, Link[]>; consumers: Map<string, Link[]>; lookup: Lookup
  packages: Map<string,PackageLink[]> }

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

  find(files: Map<string, Entry>, keys: Set<string>, symbols: Set<string>, exact: string): Iterable<string> {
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

function validEntry(value: unknown): value is Entry {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false
  const row = value as Record<string, unknown>
  const limits = {names:60, uses:160, imports:1024, signals:32, words:100}
  return typeof row.stamp === 'string' && row.stamp.length <= 200 &&
    Object.entries(limits).every(([key,limit]) => {
      const values = row[key]
      return Array.isArray(values) && values.length <= limit && values.every(item => typeof item === 'string' && item.length <= 480)
    }) &&
    (row.requires === undefined || (Array.isArray(row.requires) && row.requires.length <= 1024 &&
      row.requires.every(item => typeof item === 'string' && item.length <= 128))) && typeof row.ast === 'boolean'
}

function persistedIndex(value: unknown, root: string): Map<string, Entry> | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null
  const row = value as Record<string, unknown>
  if (row.version !== cacheVersion || row.root !== root || !row.files || typeof row.files !== 'object' || Array.isArray(row.files)) return null
  const files = new Map<string, Entry>()
  for (const [path, entry] of Object.entries(row.files as Record<string, unknown>)) {
    if (files.size >= MAX_FILES) return null
    if (!path || path.length > 480 || path.startsWith('/') || path.includes('\\') || path.includes('..') || !validEntry(entry)) continue
    files.set(path, entry)
  }
  return files
}

export function parseScript(path: string, text: string) {
  const ts = /\.[cm]?tsx?$/i.test(path)
  return parse(text, { sourceType: 'unambiguous', plugins: [
    ...(ts ? ['typescript' as const] : []), ...(!ts || /x$/i.test(path) ? ['jsx' as const] : []), 'decorators-legacy'
  ], attachComment: false })
}

function extract(path: string, text: string, stamp: string): Entry {
  const names = new Set<string>(), uses = new Set<string>(), imports = new Set<string>(), signals = new Set<string>()
  const requires = new Set<string>()
  let ast = false
  if (js.test(path)) {
    try {
      const stack: unknown[] = [parseScript(path, text).program]
      while (stack.length) {
        const value = stack.pop()
        if (!value || typeof value !== 'object') continue
        if (Array.isArray(value)) { for (const item of value) stack.push(item); continue }
        const node = value as { type?: string; name?: string; id?: { name?: string }; source?: { value?: string }; key?: { name?: string }
          callee?: { type?:string; name?:string }; arguments?: {type:string; value?:string}[] }
        if (!node.type) continue
        if (node.type === 'Identifier' && node.name) uses.add(node.name)
        if (node.id?.name && /Declaration$|Declarator$/.test(node.type)) names.add(node.id.name)
        if (node.key?.name && /Method$/.test(node.type)) names.add(node.key.name)
        if (node.source?.value && /Import|Export/.test(node.type)) imports.add(node.source.value)
        if (node.type === 'CallExpression') {
          const first = node.arguments?.[0]
          if (first?.type === 'StringLiteral' && first.value) {
            if (node.callee?.type === 'Import') imports.add(first.value)
            if (node.callee?.type === 'Identifier' && node.callee.name === 'require') requires.add(first.value)
          }
        }
        for (const item of Object.values(node)) if (item && typeof item === 'object') stack.push(item)
      }
      ast = true
    } catch { /* Unfinished edits still get a lexical outline. */ }
  }
  if (!ast) {
    for (const m of text.matchAll(/\b(?:class|struct|interface|fn|def|enum|type|func|function|fun|model|const|record|trait|message|void|int|string|bool|double|float)\s+([A-Za-z_]\w*)/g)) names.add(m[1]!)
    for (const m of text.matchAll(/[A-Za-z_]\w{2,}/g)) uses.add(m[0])
    const local = sourceImports(path, text)
    if (local) for (const spec of local) imports.add(spec)
    else if (!js.test(path)) for (const m of text.matchAll(/(?:^|\n)\s*(?:from|import|using|use)\s+["<]?([\w./:-]+)/g)) imports.add(m[1]!)
  }
  // Only literal AST calls are evidence for JS. Comments, strings and dynamic
  // expressions must not schedule checks in a separate project.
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
  const specs = (values:Set<string>) => limit(values, 1024).filter(spec => !/[?#\s]|:\/\//.test(spec))
  return { stamp, names: defs, uses: limit(uses, 160), imports: specs(imports), ...(requires.size ? {requires:specs(requires)} : {}), signals: signalsList, ast,
    words: [...new Set(terms([path, ...defs, ...signalsList].join(' ')))].slice(0, 100) }
}

async function graph(files: Map<string, Entry>, signal: AbortSignal, aliases: Aliases, packages:WorkspacePackages, modules: Map<string,string>): Promise<Graph> {
  const local = new SourceLinks(files, modules)
  const lookup = new Lookup()
  const packageLinks = new Map<string,PackageLink[]>()
  const dependencies = new Map<string, Link[]>(), consumers = new Map<string, Link[]>()
  const defs = new Map<string, string | null>(), routes = new Map<string, string[]>(), stems = new Map<string, string | null>()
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
    const stem = path.slice(0, -extname(path).length)
    stems.set(stem, stems.has(stem) ? null : path)
  }
  for (const [path, entry] of files) {
    if (++i % 500 === 0) await setImmediate(undefined, { signal })
    const links = new Map<string, string>()
    const add = (to: string | undefined | null, via: string) => {
      if (to && to !== path && !links.has(to) && (via === 'import' || links.size < 60)) links.set(to, via)
    }
    const packageFiles = new Set<string>()
    const specs = entry.requires ? entry.imports.concat(entry.requires) : entry.imports
    for (const [index,spec] of specs.entries()) {
      if (!js.test(path)) {
        const hints = local.hints(path, spec)
        if (hints) {
          for (const hint of hints) add(hint, 'package ' + spec)
          continue
        }
        const resolved = local.resolve(path, spec)
        if (resolved !== undefined) {
          add(resolved, 'import')
          continue
        }
      }
      let mapped = js.test(path) ? mappedPaths(path, spec, aliases) : undefined
      const mode = index < entry.imports.length ? 'esm' : 'cjs'
      const entrypoint = js.test(path) && !spec.startsWith('.') && !mapped ? packages.resolve(path,spec,mode) : undefined
      if (entrypoint) {
        mapped = [entrypoint.file]
        packageFiles.add(entrypoint.manifest)
      }
      if (mapped) {
        for (const candidate of mapped) {
          const key = candidate.replace(/\.[cm]?jsx?$/, '')
          const to = files.has(candidate) ? candidate : stems.has(key) ? stems.get(key) : stems.get(key+'/index')
          if (to === null) break
          if (to && js.test(to)) {
            add(to,'import')
            if (entrypoint) {
              const rows = packageLinks.get(path) ?? []
              rows.push({specifier:spec,path:to,mode})
              packageLinks.set(path,rows)
            }
            break
          }
        }
        continue
      }
      if (path.endsWith('.py')) {
        const dots = spec.match(/^\.+/)?.[0].length ?? 0
        const module = spec.slice(dots).replaceAll('.', '/')
        if (!module || dots > path.split('/').length - 1) continue
        const base = dots ? posix.join(posix.dirname(path), '../'.repeat(dots - 1), module) : module
        const candidates = [base + '.py', base + '/__init__.py'].filter(p => files.has(p))
        if (candidates.length === 1) add(candidates[0], 'import')
        continue
      }
      const relative = spec.startsWith('.')
      const alias = spec.match(/^[@~]\/([\w./-]+)$/)
      if (alias && !alias[1]!.split('/').includes('..')) {
        const base = alias[1]!.replace(/\.[cm]?[jt]sx?$/, '')
        const hits = [base, 'src/' + base].flatMap(key => [stems.get(key), stems.get(key + '/index')]).filter(Boolean)
        if (hits.length === 1) add(hits[0], 'possible alias')
        continue
      }
      if (js.test(path) && !/^\.{1,2}\//.test(spec)) continue
      const stem = relative ? posix.join(posix.dirname(path), spec) : spec.replace(/\.|::/g, '/')
      if (files.has(stem)) {
        if (!js.test(path) || js.test(stem)) add(stem, 'import')
      }
      else {
        const key = stem.replace(/\.[cm]?jsx?$/, '')
        const candidate = stems.has(key) ? stems.get(key) : stems.get(key + '/index')
        if (candidate && (!js.test(path) || js.test(candidate))) add(candidate, 'import')
      }
    }
    for (const item of entry.signals) for (const other of routes.get(item) ?? []) add(other, item)
    // JS module-local variable names are not evidence of a dependency between
    // modules. Prefer actual imports and explicit network/schema signals.
    if (!entry.ast) for (const name of entry.uses) {
      if (name.length >= 4 && !generic.has(name.toLowerCase())) add(defs.get(name), 'possible use of ' + name)
    }
    dependencies.set(path, [...links].map(([other, via]) => ({ path: other, via })))
    // Keep the package boundary for changes to exports only. It isn't a
    // source file and must not crowd real dependency links out of the map.
    for (const manifest of packageFiles) links.set(manifest,'import')
    for (const [other, via] of links) {
      const list = consumers.get(other) ?? []
      if (via === 'import' && list.length < 2000) list.push({ path, via })
      else if (list.length < 200) list.push({ path, via })
      consumers.set(other, list)
    }
  }
  for (const list of consumers.values()) list.sort((a, b) => Number(b.via === 'import') - Number(a.via === 'import'))
  lookup.finish()
  return { files, dependencies, consumers, lookup, packages:packageLinks }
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

/** Only expose validated snapshots. The optional disk cache lives in the application profile. */
export class ProjectLens {
  #revision = 0
  #aliases = ''
  #domains: Domains = []
  #references = new Map<string,string[]>()
  // Retain only ranked paths, never the query text or mutable result objects.
  readonly #rankings = new Map<string, string[]>()
  #graph: Graph = { files: new Map(), dependencies: new Map(), consumers: new Map(), lookup: new Lookup(), packages:new Map() }
  #scanned = false
  constructor(readonly root: string, readonly cachePath?: string) {}

  async #hydrate(root: string): Promise<Map<string,Entry> | null> {
    if (!this.cachePath || this.#scanned) return null
    try {
      const info = await lstat(this.cachePath)
      if (!info.isFile() || info.nlink !== 1 || info.size > MAX_CACHE_BYTES) return null
      const raw = JSON.parse(await readFile(this.cachePath, 'utf8')) as unknown
      return persistedIndex(raw, root)
    } catch {
      return null
    }
  }

  async #persist(root: string, files: Map<string, Entry>, revision: number): Promise<void> {
    if (!this.cachePath) return
    const folder = dirname(this.cachePath)
    const temp = `${this.cachePath}.${randomUUID()}.tmp`
    try {
      // Bound serialization as well as the final file. A large graph still works in memory.
      const chunks = [JSON.stringify({version:cacheVersion,root}).slice(0,-1) + ',"files":{']
      let bytes = Buffer.byteLength(chunks[0]!) + 2
      for (const [path,entry] of files) {
        const chunk = (chunks.length === 1 ? '' : ',') + JSON.stringify(path) + ':' + JSON.stringify(entry)
        bytes += Buffer.byteLength(chunk)
        // Preserve a bounded warm start even when the full tree won't fit.
        // refresh() still walks and checks every file, including uncached ones.
        if (bytes > MAX_CACHE_BYTES) break
        chunks.push(chunk)
      }
      await mkdir(folder, { recursive: true, mode: 0o700 })
      await writeFile(temp, chunks.join('') + '}}', { encoding: 'utf8', mode: 0o600, flag: 'wx' })
      if (revision === this.#revision) await rename(temp, this.cachePath)
      else await unlink(temp)
    } catch {
      // A read-only workspace must still be fully usable in memory.
      try { await unlink(temp) } catch { /* best effort cleanup */ }
    }
  }

  async refresh(signal: AbortSignal): Promise<LensSummary> {
    signal.throwIfAborted()
    const revision = ++this.#revision
    const root = await realpath(this.root)
    const hydrated = await this.#hydrate(root)
    const previous = hydrated ?? this.#graph.files
    const domains = (await readProjectRules(root))?.domains ?? []
    const files = new Map<string, Entry>()
    const aliases: Aliases = new Map()
    const modules = new Map<string,string>()
    const manifests = new Map<string,ReturnType<typeof workspaceManifest>>()
    const references = new Map<string,string[]>()
    let manifestBytes = 0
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
      for (const file of entries) {
        if (!file.isFile() || file.name.startsWith('.') || (file.name !== 'go.mod' && !/\.(?:cs|vcx)proj$/iu.test(file.name))) continue
        const path = prefix + file.name
        if (rules.some(rule => rule.rule.ignores(path.slice(rule.prefix.length)))) continue
        try {
          const full = join(dir,file.name)
          const info = await lstat(full)
          if (references.size >= 1024 || info.size > 256_000 || manifestBytes + info.size > 8_000_000) { stats.limited = true; break }
          if (!info.isFile() || info.nlink !== 1 || await realpath(full) !== full) { stats.skipped++; continue }
          manifestBytes += info.size
          const contents = await readFile(full,'utf8')
          if (file.name === 'go.mod') {
            const name = /^module[ \t]+"?([\w./+-]{1,200})"?(?:\s|$)/m.exec(contents)?.[1]
            if (name && !name.split('/').includes('..')) modules.set(posix.dirname(path),name)
            continue
          }
          const targets = staticMsbuildReferences(contents)
          if (targets.length > 512) stats.limited = true
          references.set(path,targets.slice(0,512).map(target=>posix.join(prefix,target)))
        } catch { stats.skipped++ }
      }
      if (entries.some(e => e.name === 'package.json' && e.isFile()) &&
          !rules.some(r => r.rule.ignores((prefix + 'package.json').slice(r.prefix.length)))) {
        try {
          const full = join(dir,'package.json')
          const info = await lstat(full)
          if (manifests.size >= 1024 || info.size > 256_000 || manifestBytes + info.size > 8_000_000) stats.limited = true
          else if (info.isFile() && info.nlink === 1 && await realpath(full) === full) {
            manifestBytes += info.size
            manifests.set(posix.dirname(prefix+'package.json'),workspaceManifest(await readFile(full,'utf8')))
          } else stats.skipped++
        } catch { stats.skipped++ }
      }
      const config = ['tsconfig.json','jsconfig.json'].find(name => entries.some(e => e.name === name && e.isFile()) &&
        !rules.some(r => r.rule.ignores((prefix + name).slice(r.prefix.length))))
      if (config && aliases.size < 512) {
        const directory = posix.dirname(prefix + config)
        const full = join(dir,config)
        aliases.set(directory, [])
        try {
          const info = await lstat(full)
          if (info.isFile() && info.nlink === 1 && info.size <= 128_000 && await realpath(full) === full) {
            aliases.set(directory, aliasRules(directory,await readFile(full,'utf8')))
          }
        } catch { /* Missing or incomplete configuration leaves normal imports intact. */ }
      }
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
            let entry = previous.get(path)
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
    if (revision !== this.#revision) throw new Error('A newer project scan superseded this request.')
    const changed = stats.parsed > 0 || files.size !== previous.size
    const aliasKey = JSON.stringify([[...aliases],[...manifests],[...modules]])
    if (hydrated || changed || aliasKey !== this.#aliases) {
      const next = await graph(new Map([...files].sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0)), signal, aliases, new WorkspacePackages(manifests), modules)
      signal.throwIfAborted()
      if (revision !== this.#revision) throw new Error('A newer project scan superseded this request.')
      this.#graph = next
      this.#aliases = aliasKey
      this.#rankings.clear()
    }
    if (hydrated || changed || JSON.stringify(domains) !== JSON.stringify(this.#domains)) this.#rankings.clear()
    this.#domains = domains
    this.#references = references
    this.#scanned = true
    if (changed) await this.#persist(root, this.#graph.files, revision)
    signal.throwIfAborted()
    if (revision !== this.#revision) throw new Error('A newer project scan superseded this request.')
    return { ...stats, indexed: files.size }
  }

  impact(request: ImpactRequest) {
    return affectedProjects(request, this.#graph.consumers, this.#references)
  }

  query(text: string, path?: string) {
    const { files, consumers, dependencies, lookup } = this.#graph
    const rankedPaths = path ? (files.has(path) ? [path] : []) : this.#rank(text.slice(0,4096))
    const matches = rankedPaths.map(file => {
      const entry = files.get(file)!
      const direct = consumers.get(file) ?? []
      const local = path ? this.#graph.packages.get(file) : undefined
      const exact = local?.filter(row => row.specifier === text.trim()) ?? []
      const priority = new Set(exact.map(row => row.path))
      const links = dependencies.get(file) ?? []
      const ranked = priority.size ? [...links.filter(link=>priority.has(link.path)),...links.filter(link=>!priority.has(link.path))] : links
      const seen = new Set([file, ...direct.map(e => e.path)])
      const downstream: string[] = []
      outer: for (const consumer of direct.slice(0, 16)) for (const other of consumers.get(consumer.path) ?? []) {
        if (downstream.length >= 6) break outer
        if (!seen.has(other.path)) { downstream.push(other.path); seen.add(other.path) }
      }
      return { path: file, symbols: entry.names.slice(0, 14), signals: entry.signals.slice(0, 6),
        ...(local?.length ? {workspaceImports:(exact.length ? exact : local).slice(0,16),workspaceImportCount:local.length} : {}),
        related: ranked.slice(0, 6), impact: direct.slice(0, 8), downstream,
        traces: storageTrace(file, this.#graph), tests: impactedTests(file, consumers) }
    })
    return { files: files.size, modules: lookup.modules, matches }
  }

  #rank(text: string): string[] {
    if (!text.trim()) return []
    const key = createHash('sha256').update(text).digest('hex')
    const cached = this.#rankings.get(key)
    if (cached) return cached
    const {files,lookup} = this.#graph
    const keys = new Set(terms(text).slice(0, 40))
    const symbols = new Set(text.toLowerCase().match(/[a-z_]\w{2,}/g))
    const near = expand(keys)
    const queryWords = new Set(text.toLowerCase().split(/[^\p{L}\p{N}_-]+/u))
    const areas = this.#domains.filter(domain => domain.words.some(word => queryWords.has(word.toLowerCase()))).flatMap(domain => domain.paths.map(p => p.replace(/\/$/, '')))
    const hits: { path: string; score: number }[] = []
    const candidates = areas.length ? files.keys() :
      lookup.find(files, new Set([...keys, ...near]), symbols, text.trim().toLowerCase())
    for (const file of candidates) {
      const entry = files.get(file)!
      let score = 0, related = 0
      for (const word of entry.words) {
        if (keys.has(word)) score += 3
        else if (near.has(word)) related++
      }
      if (score && terms(basename(file)).some(term => keys.has(term))) score += 2
      score += Math.min(2, related)
      if (areas.some(prefix => file === prefix || file.startsWith(prefix + '/'))) score += 10
      if (entry.names.some(name => symbols.has(name.toLowerCase()))) score += 8
      if (score <= 0) continue
      // Keep only the six winners even when one token hits the entire index.
      let slot = hits.length
      while (slot && (hits[slot-1]!.score < score || (hits[slot-1]!.score === score && hits[slot-1]!.path > file))) slot--
      if (slot < 6) {
        hits.splice(slot,0,{path:file,score})
        if (hits.length > 6) hits.pop()
      }
    }
    const paths = hits.map(hit => hit.path)
    if (this.#rankings.size >= 128) this.#rankings.delete(this.#rankings.keys().next().value!)
    this.#rankings.set(key,paths)
    return paths
  }
}
