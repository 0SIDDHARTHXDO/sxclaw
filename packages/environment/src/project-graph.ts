/**
 * Project graph (Master PRD PRJ-008) — build-order relationships between detected
 * projects, derived from files the ecosystem already uses. Reads manifests only; never
 * executes build logic.
 *
 * Reference sources (a conservative, testable subset):
 *  - Node: a sibling workspace package named in `dependencies` / `devDependencies` /
 *    `peerDependencies` → the consumer depends on that package.
 *  - Rust: Cargo `path = "…"` dependencies (and workspace member paths) pointing at a
 *    detected sibling project.
 *  - Go: `require` of a sibling module path, and `replace … => ../dir`.
 *  - CMake (`c`/`cpp`): `add_subdirectory(dir)` → containment.
 *  - Maven (`java`): `<module>name</module>` → containment.
 *  - C#: `<ProjectReference Include="…csproj" />` → the referring project depends on it.
 *
 * Edges are directed: for `reference`, `from` must build after `to`. `contains` records
 * module/subdirectory ownership and does not affect build ordering. Cycles are reported
 * over reference edges (a project cannot depend on itself through a chain) and are never
 * "fixed" by guessing.
 */

import { existsSync, readFileSync, readdirSync, lstatSync } from 'node:fs'
import { dirname, join, normalize as normalizePath, resolve, sep } from 'node:path'
import type { ProjectDescriptor, ProjectKind } from './project-detection'

export type ProjectGraphEdgeKind = 'reference' | 'contains'

export interface ProjectGraphNode {
  readonly id: string
  readonly kind: ProjectKind
  readonly name: string
  readonly root: string
  /** Ids of the projects this one depends on (build order: these build first). */
  readonly references: readonly string[]
}

export interface ProjectGraphEdge {
  readonly from: string
  readonly to: string
  readonly kind: ProjectGraphEdgeKind
}

export interface ProjectGraph {
  readonly nodes: readonly ProjectGraphNode[]
  readonly edges: readonly ProjectGraphEdge[]
  /** Reference cycles, each as the ids in traversal order (first id repeated at the end). */
  readonly cycles: readonly (readonly string[])[]
  /** Projects that look runnable, best first. */
  readonly startups: readonly string[]
}

const MAX_TEXT_READ = 256 * 1024

const readText = (path: string): string => {
  try {
    const info = lstatSync(path)
    if (!info.isFile() || info.nlink !== 1 || info.size > MAX_TEXT_READ) return ''
    return readFileSync(path, 'utf8')
  } catch {
    return ''
  }
}

const idOf = (root: string): string => (root.length === 0 ? '.' : root.replace(/\\/gu, '/'))

const normalizeRelative = (value: string): string => {
  const cleaned = value.replace(/\\/gu, '/').replace(/^\.\//u, '').replace(/\/+$/u, '')
  return cleaned === '.' ? '' : cleaned
}

/** Map an absolute directory back to a project id, or null when it is not a project root. */
const projectIdAt = (projects: readonly { id: string; absolute: string; descriptor: ProjectDescriptor }[], absolute: string, kind?: ProjectKind): string | null => {
  const wanted = normalizePath(absolute)
  for (const project of projects) {
    if (normalizePath(project.absolute) === wanted && (kind === undefined || project.descriptor.kind === kind)) return project.id
  }
  return null
}

interface ProjectEntry {
  readonly id: string
  readonly absolute: string
  readonly descriptor: ProjectDescriptor
}

const readJson = (path: string): Record<string, unknown> | null => {
  const text = readText(path)
  if (text.length === 0) return null
  try {
    const parsed = JSON.parse(text) as unknown
    return typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : null
  } catch {
    return null
  }
}

const stringRecord = (value: unknown): Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value) ? (value as Record<string, unknown>) : {}

/** Node package name per project (for dependency resolution). */
const nodeNames = (entries: readonly ProjectEntry[]): Map<string, string> => {
  const names = new Map<string, string>()
  const ambiguous = new Set<string>()
  for (const entry of entries) {
    if (entry.descriptor.kind !== 'node') continue
    const manifest = readJson(join(entry.absolute, 'package.json'))
    const name = manifest?.['name']
    if (typeof name === 'string' && name.length > 0 && name.length <= 214) {
      if (names.has(name)) ambiguous.add(name)
      names.set(name, entry.id)
    }
  }
  for (const name of ambiguous) names.delete(name)
  return names
}

const rustDependencyPaths = (entry: ProjectEntry, entries: readonly ProjectEntry[]): string[] => {
  const text = readText(join(entry.absolute, 'Cargo.toml'))
  if (text.length === 0) return []
  const ids: string[] = []
  // `path = "../core"` appears in both inline and table dependency forms.
  for (const match of text.matchAll(/path\s*=\s*"([^"]+)"/gu)) {
    const candidate = resolve(entry.absolute, match[1] ?? '')
    const id = projectIdAt(entries, candidate, entry.descriptor.kind)
    if (id !== null) ids.push(id)
  }
  // `[workspace] members = ["crates/a", ...]` is containment, not a dependency.
  return ids
}

const goModuleReferences = (entry: ProjectEntry, entries: readonly ProjectEntry[]): string[] => {
  const text = readText(join(entry.absolute, 'go.mod'))
  if (text.length === 0) return []
  const ids: string[] = []
  const byModule = new Map<string, string>()
  for (const other of entries) {
    if (other.descriptor.kind !== 'go') continue
    const moduleMatch = /^module\s+(\S+)/mu.exec(readText(join(other.absolute, 'go.mod')))
    if (moduleMatch !== null) byModule.set(moduleMatch[1] ?? '', other.id)
  }
  for (const match of text.matchAll(/^\s*(?:require\s+)?(\S+)\s+v\S+/gmu)) {
    const id = byModule.get(match[1] ?? '')
    // A module requiring itself is not an edge.
    if (id !== undefined && id !== entry.id) ids.push(id)
  }
  for (const match of text.matchAll(/^\s*replace\s+\S+\s*=>\s*(?:\.\/)?(\S+)/gmu)) {
    const id = projectIdAt(entries, resolve(entry.absolute, match[1] ?? ''), entry.descriptor.kind)
    if (id !== null && id !== entry.id) ids.push(id)
  }
  return ids
}

const cmakeContainment = (entry: ProjectEntry, entries: readonly ProjectEntry[]): string[] => {
  const text = readText(join(entry.absolute, 'CMakeLists.txt'))
  if (text.length === 0) return []
  const ids: string[] = []
  for (const match of text.matchAll(/add_subdirectory\s*\(\s*"?([^")\s]+)"?/gmu)) {
    const target = match[1] ?? ''
    if (target.includes('${')) continue
    const id = projectIdAt(entries, resolve(entry.absolute, target), entry.descriptor.kind)
    if (id !== null && id !== entry.id) ids.push(id)
  }
  return ids
}

const mavenContainment = (entry: ProjectEntry, entries: readonly ProjectEntry[]): string[] => {
  const text = readText(join(entry.absolute, 'pom.xml'))
  if (text.length === 0) return []
  const ids: string[] = []
  for (const match of text.matchAll(/<module>\s*([^<\s]+)\s*<\/module>/gu)) {
    const id = projectIdAt(entries, resolve(entry.absolute, match[1] ?? ''), entry.descriptor.kind)
    if (id !== null && id !== entry.id) ids.push(id)
  }
  return ids
}

/** Only literal project references. Never evaluate MSBuild expressions. */
export function staticMsbuildReferences(source: string): string[] {
  const references = new Set<string>()
  const text = source.replace(/<!--[\s\S]*?-->|<!\[CDATA\[[\s\S]*?\]\]>/gu, '')
  for (const match of text.matchAll(/<ProjectReference\b[^<>]*?\sInclude\s*=\s*(['"])([^'"<>]+)\1/giu)) {
    const target = (match[2] ?? '').replace(/\\/gu, '/')
    if (/[$%*?;:\0]|^\//u.test(target) || !/\.(?:cs|vcx)proj$/iu.test(target)) continue
    references.add(target)
  }
  return [...references]
}

const msbuildReferences = (entry: ProjectEntry, entries: readonly ProjectEntry[]): string[] => {
  let files: string[] = []
  try {
    const suffix = entry.descriptor.kind === 'csharp' ? '.csproj' : '.vcxproj'
    files = readdirSync(entry.absolute).filter((name) => name.toLowerCase().endsWith(suffix))
  } catch {
    return []
  }
  const ids: string[] = []
  for (const file of files) {
    for (const target of staticMsbuildReferences(readText(join(entry.absolute, file)))) {
      const kind = /\.vcxproj$/iu.test(target) ? 'cpp' : 'csharp'
      const id = projectIdAt(entries, dirname(resolve(entry.absolute, target)), kind)
      if (id !== null && id !== entry.id) ids.push(id)
    }
  }
  return ids
}

// Static Gradle project dependencies. A custom projectDir or dynamically
// computed module address needs Gradle evaluation, never guess its location.
const gradleReferences = (entry: ProjectEntry, entries: readonly ProjectEntry[], root: string): string[] => {
  const text = ['build.gradle.kts','build.gradle'].map(file => readText(join(entry.absolute,file)))
    .join('\n').replace(/\/\*[\s\S]*?\*\/|\/\/[^\r\n]*/gu,'')
  if (!text.includes('project')) return []
  let base = resolve(entry.absolute)
  const boundary = resolve(root)
  while (base !== boundary && base.startsWith(boundary + sep)) {
    if (existsSync(join(base,'settings.gradle.kts')) || existsSync(join(base,'settings.gradle'))) break
    base = dirname(base)
  }
  if (base !== boundary && !base.startsWith(boundary + sep)) return []
  const settings = ['settings.gradle.kts','settings.gradle'].map(file => readText(join(base,file))).join('\n')
  if (!settings.trim() || /\.projectDir\b/u.test(settings)) return []
  const ids: string[] = []
  for (const match of text.matchAll(/^\s*(?:api|implementation|compileOnly|runtimeOnly|[a-z]\w*Implementation)\s*\(?\s*project\s*\(\s*(?:path\s*[:=]\s*)?(['"])(:[\w.-]+(?::[\w.-]+)*)\1\s*\)/gmu)) {
    const parts = match[2]!.slice(1).split(':')
    if (parts.some(part => part === '.' || part === '..')) continue
    const target = resolve(base,...parts)
    const id = projectIdAt(entries,target,'android') ?? projectIdAt(entries,target,'java')
    if (id && id !== entry.id) ids.push(id)
  }
  return ids
}

const nodeReferences = (entry: ProjectEntry, names: ReadonlyMap<string, string>): string[] => {
  const manifest = readJson(join(entry.absolute, 'package.json'))
  if (manifest === null) return []
  const ids: string[] = []
  for (const field of ['dependencies', 'devDependencies', 'peerDependencies']) {
    for (const dependency of Object.keys(stringRecord(manifest[field]))) {
      const id = names.get(dependency)
      if (id !== undefined && id !== entry.id) ids.push(id)
    }
  }
  return ids
}

/** A runnable entry point, used only to suggest a startup project. */
const looksRunnable = (entry: ProjectEntry): boolean => {
  const exists = (relative: string): boolean => existsSync(join(entry.absolute, ...relative.split('/')))
  switch (entry.descriptor.kind) {
    case 'node': {
      const manifest = readJson(join(entry.absolute, 'package.json'))
      const scripts = stringRecord(manifest?.['scripts'])
      return typeof scripts['start'] === 'string' || typeof scripts['dev'] === 'string' || exists('src/index.js') || exists('src/index.ts')
    }
    case 'python':
      return exists('main.py') || exists('__main__.py') || exists('src/__main__.py') || exists('app.py')
    case 'rust':
      return exists('src/main.rs')
    case 'go':
      return exists('main.go') || exists('cmd/app/main.go')
    case 'csharp':
      return exists('Program.cs') || exists('src/App/Program.cs')
    case 'cpp':
    case 'c':
      return exists('src/main.cpp') || exists('src/main.c') || exists('main.cpp') || exists('main.c')
    default:
      return false
  }
}

const collectReferences = (entry: ProjectEntry, entries: readonly ProjectEntry[], names: ReadonlyMap<string, string>, root:string): string[] => {
  const found = new Set<string>(entry.descriptor.kind === 'node' ? nodeReferences(entry, names) : [])
  if (entry.descriptor.kind === 'rust') for (const id of rustDependencyPaths(entry, entries)) found.add(id)
  if (entry.descriptor.kind === 'go') for (const id of goModuleReferences(entry, entries)) found.add(id)
  if (entry.descriptor.kind === 'csharp' || entry.descriptor.kind === 'cpp') {
    for (const id of msbuildReferences(entry, entries)) found.add(id)
  }
  if (entry.descriptor.kind === 'android' || entry.descriptor.kind === 'java') {
    for (const id of gradleReferences(entry, entries, root)) found.add(id)
  }
  return [...found].sort()
}

/** Depth-first cycle detection over reference edges; each cycle starts at its smallest id. */
const findCycles = (nodes: readonly ProjectGraphNode[], edges: readonly ProjectGraphEdge[]): string[][] => {
  const adjacency = new Map<string, string[]>()
  for (const node of nodes) adjacency.set(node.id, [])
  for (const edge of edges) {
    if (edge.kind !== 'reference') continue
    adjacency.get(edge.from)?.push(edge.to)
  }
  const cycles: string[][] = []
  const state = new Map<string, 'visiting' | 'done'>()
  const stack: string[] = []
  const visit = (id: string): void => {
    if (state.get(id) === 'done') return
    state.set(id, 'visiting')
    stack.push(id)
    for (const next of adjacency.get(id) ?? []) {
      if (state.get(next) === 'visiting') {
        const start = stack.indexOf(next)
        if (start >= 0) {
          const cycle = stack.slice(start)
          // Canonical rotation so the same cycle is reported once.
          const smallest = cycle.reduce((best, current, index) => (current < cycle[best]! ? index : best), 0)
          const rotated = [...cycle.slice(smallest), ...cycle.slice(0, smallest)]
          const key = rotated.join('>')
          if (!cycles.some((existing) => existing.join('>') === key)) cycles.push([...rotated, rotated[0]!])
        }
      } else if (state.get(next) !== 'done') {
        visit(next)
      }
    }
    stack.pop()
    state.set(id, 'done')
  }
  for (const node of [...nodes].sort((left, right) => left.id.localeCompare(right.id))) visit(node.id)
  return cycles
}

export function buildProjectGraph(root: string, projects: readonly ProjectDescriptor[]): ProjectGraph {
  const rootCounts = new Map<string, number>()
  for (const project of projects) { const path = normalizeRelative(project.root); rootCounts.set(path, (rootCounts.get(path) ?? 0) + 1) }
  const entries: ProjectEntry[] = projects.map((descriptor) => {
    const relative = normalizeRelative(descriptor.root)
    return {
      id: (rootCounts.get(relative) ?? 0) > 1 ? `${idOf(relative)}#${descriptor.kind}` : idOf(relative),
      absolute: relative.length === 0 ? root : join(root, ...relative.split('/')),
      descriptor
    }
  })
  const names = nodeNames(entries)
  const referencesById = new Map<string, string[]>()
  const edges: ProjectGraphEdge[] = []
  for (const entry of entries) {
    const references = collectReferences(entry, entries, names, root)
    referencesById.set(entry.id, references)
    for (const target of references) edges.push({ from: entry.id, to: target, kind: 'reference' })
  }
  for (const entry of entries) {
    const contained = entry.descriptor.kind === 'c' || entry.descriptor.kind === 'cpp'
      ? cmakeContainment(entry, entries)
      : entry.descriptor.kind === 'java'
        ? mavenContainment(entry, entries)
        : []
    for (const target of contained) edges.push({ from: entry.id, to: target, kind: 'contains' })
  }
  // Deterministic edge order makes the contract easy to test and to display.
  edges.sort((left, right) => `${left.from}|${left.kind}|${left.to}`.localeCompare(`${right.from}|${right.kind}|${right.to}`))
  const nodes: ProjectGraphNode[] = entries.map((entry) => ({
    id: entry.id,
    kind: entry.descriptor.kind,
    name: entry.descriptor.name,
    root: normalizeRelative(entry.descriptor.root),
    references: referencesById.get(entry.id) ?? []
  })).sort((left, right) => left.id.localeCompare(right.id))
  const cycles = findCycles(nodes, edges)
  const runnable = entries.filter((entry) => entry.descriptor.capabilities.run)
  const withEntryPoint = runnable.filter((entry) => looksRunnable(entry)).map((entry) => entry.id)
  // Prefer real entry points; a library-only workspace still offers its run-capable roots.
  const startups = withEntryPoint.length > 0 ? withEntryPoint : runnable.map((entry) => entry.id)
  return { nodes, edges, cycles, startups }
}
