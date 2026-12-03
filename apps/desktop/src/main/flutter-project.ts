/**
 * Passive Flutter/Dart pubspec and package-state metadata.
 *
 * This is file inspection, not `pub` resolution: package downloads, cache repair,
 * `pub get`, Flutter tooling and generated platform files are never started by
 * discovery. YAML/JSON/paths are untrusted, canonical and bounded; malformed or
 * partial metadata is reported rather than crashing discovery.
 */
import { lstatSync, readdirSync, readFileSync, realpathSync, statSync } from 'node:fs'
import { isAbsolute, join, relative, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseDocument } from 'yaml'
import type { FlutterProjectSummary } from '@openassist/shared-contracts'

export const FLUTTER_MODEL_LIMITS = Object.freeze({
  fileBytes: 512 * 1024, totalBytes: 2 * 1024 * 1024,
  entriesPerDirectory: 2_000, totalEntries: 12_000, totalFiles: 2_000,
  depth: 4, directoryDepth: 6, projects: 10,
  dependencies: 200, assets: 200, fonts: 100, lockedPackages: 2_000,
  packageConfigPackages: 500, sourceFiles: 500, includes: 16, notes: 32
})
const LIMIT = FLUTTER_MODEL_LIMITS
const SKIP_DIRS = new Set(['node_modules', '.git', '.dart_tool', 'build', '.gradle', '.idea', '.vs', '.sxclaw'])
const PLATFORMS = ['android', 'ios', 'linux', 'macos', 'web', 'windows'] as const
type PlatformName = typeof PLATFORMS[number]
export type FlutterProjectKind = FlutterProjectSummary['kind']
export type FlutterProjectState = FlutterProjectSummary['state']

const toPosix = (value: string): string => value.replace(/\\/gu, '/')
const fold = (value: string): string => process.platform === 'win32' ? value.toLowerCase() : value
const note = (notes: string[], message: string): void => {
  const text = message.replace(/[\x00-\x1f\x7f]/gu, ' ').slice(0, 600)
  if (notes.includes(text) || notes.length >= LIMIT.notes) return
  notes.push(notes.length === LIMIT.notes - 1 ? 'Additional Flutter metadata diagnostics omitted; discovery is partial.' : text)
}
const inside = (root: string, candidate: string): boolean => {
  const path = relative(root, candidate)
  return path !== '..' && !path.startsWith(`..${sep}`) && !isAbsolute(path)
}
export function normalizeRelativePath(value: string): string | null {
  const original = toPosix(value)
  if (original === '') return ''
  const trailingSlash = original.endsWith('/')
  const normalized = trailingSlash ? original.slice(0, -1) : original
  if (normalized === '' || normalized.length > 1_024 || normalized.startsWith('/')) return null
  if (/[\x00-\x1f\x7f<>:"|?*]/u.test(normalized)) return null
  const parts = normalized.split('/')
  if (parts.length > 64) return null
  for (const part of parts) {
    if (!part || part === '.' || part === '..' || /[. ]$/u.test(part)) return null
    if (/^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/iu.test(part)) return null
  }
  return trailingSlash ? `${normalized}/` : normalized
}
/** Reject a link/junction in every ancestor, not only the final entry. */
export function canonicalFlutterPath(path: string, kind: 'file' | 'directory', root?: string): string | null {
  try {
    if (!isAbsolute(path) || /[\x00-\x1f]/u.test(path)) return null
    const absolute = resolve(path)
    const base = absolute.slice(0, absolute.indexOf(sep) + 1)
    let current = base
    for (const part of absolute.slice(base.length).split(sep).filter(Boolean)) {
      current = join(current, part)
      if (lstatSync(current).isSymbolicLink()) return null
    }
    const canonical = realpathSync(absolute)
    if (fold(canonical) !== fold(absolute) || (root !== undefined && !inside(root, canonical))) return null
    const stat = statSync(canonical)
    return kind === 'file' ? stat.isFile() ? canonical : null : stat.isDirectory() ? canonical : null
  } catch { return null }
}
interface Context {
  readonly root: string
  readonly projectPath: string
  bytes: number; entries: number; files: number; partial: boolean
  readonly notes: string[]; readonly texts: Map<string, string | null>; readonly directories: Map<string, string[]>
}
function absoluteFrom(ctx: Context, path: string): string {
  return path === ''
    ? join(ctx.root, ...ctx.projectPath.split('/'))
    : join(ctx.root, ...ctx.projectPath.split('/'), ...path.split('/'))
}
function checkedPath(ctx: Context, path: string, kind: 'file' | 'directory'): string | null {
  const safe = normalizeRelativePath(path)
  if (safe === null) { note(ctx.notes, 'Refused an invalid or escaping Flutter metadata path.'); return null }
  const absolute = canonicalFlutterPath(absoluteFrom(ctx, safe), kind, ctx.root)
  if (absolute === null) { note(ctx.notes, `Refused linked or missing Flutter metadata: ${safe}.`); return null }
  return absolute
}
function readText(ctx: Context, path: string): string | null {
  const key = fold(path)
  if (ctx.texts.has(key)) return ctx.texts.get(key) ?? null
  let result: string | null = null
  try {
    const absolute = checkedPath(ctx, path, 'file')
    if (absolute === null) return null
    const stat = statSync(absolute)
    if (stat.size > LIMIT.fileBytes || ctx.bytes + stat.size > LIMIT.totalBytes) {
      note(ctx.notes, `Flutter metadata byte limit reached at ${path || '.'}; discovery is partial.`); ctx.partial = true; return null
    }
    const bytes = readFileSync(absolute)
    if (bytes.length !== stat.size) { note(ctx.notes, `Flutter metadata changed while reading ${path}.`); return null }
    ctx.bytes += bytes.length
    result = new TextDecoder('utf8', { fatal: false }).decode(bytes)
  } catch { note(ctx.notes, `Flutter metadata could not be read safely: ${path}.`) }
  ctx.texts.set(key, result)
  return result
}
function directoryEntries(ctx: Context, path: string): string[] {
  const key = fold(path)
  const cached = ctx.directories.get(key)
  if (cached !== undefined) return cached
  const rows: string[] = []
  try {
    const absolute = checkedPath(ctx, path, 'directory')
    if (absolute !== null) {
      for (const entry of readdirSync(absolute, { withFileTypes: true })) {
        if (rows.length >= LIMIT.entriesPerDirectory || ctx.entries >= LIMIT.totalEntries) {
          note(ctx.notes, `Flutter directory entry limit reached at ${path || '.'}; discovery is partial.`); ctx.partial = true; break
        }
        ctx.entries += 1
        if (entry.isSymbolicLink()) { note(ctx.notes, `Skipped Flutter symlink/junction: ${path ? `${path}/` : ''}${entry.name}.`); continue }
        rows.push(entry.name)
      }
    }
  } catch { note(ctx.notes, `Flutter directory could not be inspected: ${path}.`) }
  rows.sort((a, b) => a.localeCompare(b))
  ctx.directories.set(key, rows)
  return rows
}
function scanDartFiles(ctx: Context, path: string, depth: number, files: string[]): void {
  if (depth > LIMIT.directoryDepth || files.length >= LIMIT.sourceFiles || ctx.files >= LIMIT.totalFiles) return
  for (const name of directoryEntries(ctx, path)) {
    if (files.length >= LIMIT.sourceFiles || ctx.files >= LIMIT.totalFiles) return
    const child = path === '' ? name : `${path}/${name}`
    if (SKIP_DIRS.has(name.toLowerCase())) continue
    const absolute = checkedPath(ctx, child, name.includes('.') ? 'file' : 'directory')
    if (absolute === null) continue
    if (statSync(absolute).isDirectory()) { scanDartFiles(ctx, child, depth + 1, files); continue }
    ctx.files += 1
    if (name.toLowerCase().endsWith('.dart')) {
      if (files.length < LIMIT.sourceFiles) files.push(child)
      else { note(ctx.notes, 'Flutter source-file list limit reached; discovery is partial.'); ctx.partial = true }
    }
  }
}
const mapping = (value: unknown): Record<string, unknown> | null =>
  typeof value === 'object' && value !== null && !Array.isArray(value) ? value as Record<string, unknown> : null
const literal = (value: unknown): string | null =>
  typeof value === 'string' && value.length > 0 && value.length <= 500 && !/[\x00-\x1f\x7f]/u.test(value) ? value : null
const constraint = (value: unknown): string | null =>
  typeof value === 'string' && value.length > 0 && value.length <= 200 && !/[\x00-\x1f\x7f]/u.test(value) ? value : null
const unique = (values: readonly string[]): string[] => [...new Set(values)]
function safeYaml(ctx: Context, path: string, text: string): { valid: boolean; value: Record<string, unknown> | null } {
  try {
    const document = parseDocument(text, { strict: true, uniqueKeys: true, prettyErrors: false })
    if (document.errors.length > 0) {
      note(ctx.notes, `${path} is invalid YAML; only presence/path facts remain.`); return { valid: false, value: null }
    }
    const value = document.toJS({ maxAliasCount: 0 })
    const root = mapping(value)
    if (root === null) { note(ctx.notes, `${path} is not a YAML mapping.`); return { valid: false, value: null } }
    return { valid: true, value: root }
  } catch {
    note(ctx.notes, `${path} could not be parsed safely.`); return { valid: false, value: null }
  }
}
type DependencySource = 'sdk' | 'hosted' | 'path' | 'git' | 'unknown'
function dependencies(ctx: Context, scope: 'regular' | 'dev', value: unknown): FlutterProjectSummary['dependencies'] {
  const rows = mapping(value)
  if (rows === null) return []
  const result: FlutterProjectSummary['dependencies'] = []
  for (const [rawName, raw] of Object.entries(rows).sort(([a], [b]) => a.localeCompare(b))) {
    if (result.length >= LIMIT.dependencies) { note(ctx.notes, 'Flutter dependency list limit reached; discovery is partial.'); ctx.partial = true; break }
    const name = /^[A-Za-z0-9_]{1,64}(?:\.[A-Za-z0-9_]{1,64})*$/u.test(rawName) ? rawName : null
    if (name === null) { note(ctx.notes, 'Refused an invalid package name in pubspec.yaml.'); continue }
    let source: DependencySource = 'unknown'; let version: string | null = null; let path: string | null = null
    if (typeof raw === 'string') { source = 'hosted'; version = constraint(raw) }
    else if (typeof raw === 'boolean') source = raw ? 'sdk' : 'unknown'
    else if (mapping(raw) !== null) {
      const row = mapping(raw)!
      if (row.sdk !== undefined) { source = 'sdk'; version = constraint(row.sdk) }
      else if (row.path !== undefined) {
        source = 'path'
        const declared = literal(row.path)
        const normalized = declared === null ? null : normalizeRelativePath(declared)
        const canonical = normalized === null ? null : canonicalFlutterPath(absoluteFrom(ctx, normalized), 'directory', ctx.root)
        if (declared !== null && normalized !== null && canonical !== null) path = normalized
        else note(ctx.notes, `Dependency "${name}" has an unsafe, outside or linked path declaration; its value is not exposed.`)
      }
      else if (row.git !== undefined || row.url !== undefined) { source = 'git'; version = constraint(row.ref) }
      else if (row.hosted !== undefined) source = 'hosted'
      else source = 'unknown'
    }
    result.push({ name, scope, source, version, path, notes: [] })
  }
  return result
}
function pubspecMetadata(ctx: Context, value: Record<string, unknown>) {
  const flutter = mapping(value.flutter)
  const assets: string[] = []
  const fonts: string[] = []
  if (flutter !== null) {
    for (const raw of Array.isArray(flutter.assets) ? flutter.assets : []) {
      if (assets.length >= LIMIT.assets) { note(ctx.notes, 'Flutter asset declaration limit reached.'); ctx.partial = true; break }
      const safe = normalizeRelativePath(literal(raw) ?? '')
      if (safe === null) { note(ctx.notes, 'Refused an unsafe or invalid Flutter asset declaration.'); continue }
      assets.push(safe)
    }
    for (const raw of Array.isArray(flutter.fonts) ? flutter.fonts : []) {
      if (fonts.length >= LIMIT.fonts) { note(ctx.notes, 'Flutter font declaration limit reached.'); ctx.partial = true; break }
      const row = mapping(raw)
      if (row !== null && literal(row.family) !== null) fonts.push(literal(row.family)!)
    }
  }
  const plugin = flutter === null ? null : mapping(flutter.plugin)
  return { flutter, assets, fonts, plugin }
}
function platformDirectories(ctx: Context): PlatformName[] {
  return PLATFORMS.filter((platform) => canonicalFlutterPath(absoluteFrom(ctx, platform), 'directory', ctx.root) !== null)
}
function lockMetadata(ctx: Context, path: string, declared: FlutterProjectSummary['dependencies']): FlutterProjectSummary['lock'] {
  const text = readText(ctx, path)
  if (text === null) return { present: false, parsed: false, packages: 0, dartSdk: null, flutterSdk: null, notes: [] }
  const notes: string[] = []
  const parsed = safeYaml(ctx, path, text)
  if (!parsed.valid || parsed.value === null) {
    return { present: true, parsed: false, packages: 0, dartSdk: null, flutterSdk: null, notes: ['pubspec.lock could not be parsed safely.'] }
  }
  const packages = mapping(parsed.value.packages)
  const sdks = mapping(parsed.value.sdks)
  const count = packages === null ? 0 : Object.keys(packages).length
  if (count > LIMIT.lockedPackages) note(notes, `pubspec.lock has more than ${LIMIT.lockedPackages} packages; only the count is retained.`)
  const lockedNames = packages === null ? [] : Object.keys(packages).slice(0, LIMIT.lockedPackages)
  const missing = declared
    .filter((dependency) => !lockedNames.includes(dependency.name))
    .map((dependency) => dependency.name).slice(0, 100)
  if (missing.length > 0) note(notes, `${missing.length} declared package(s) have no pubspec.lock entry yet; resolution has not been started.`)
  return {
    present: true, parsed: true, packages: count,
    dartSdk: sdks === null ? null : constraint(sdks.dart),
    flutterSdk: sdks === null ? null : constraint(sdks.flutter),
    notes: [...notes, 'A lockfile is metadata only; it does not prove package files or cache content exist.']
  }
}
function packageConfigMetadata(ctx: Context, declared: FlutterProjectSummary['dependencies']): FlutterProjectSummary['packageConfig'] {
  const path = '.dart_tool/package_config.json'
  const text = readText(ctx, path)
  if (text === null) {
    return {
      present: false, parsed: false, version: null, packages: 0, missingPackages: [], unavailableRoots: 0,
      notes: ['No .dart_tool/package_config.json: Pub resolution has not completed or its output is missing.']
    }
  }
  let value: unknown
  try { value = JSON.parse(text) } catch {
    return { present: true, parsed: false, version: null, packages: 0, missingPackages: [], unavailableRoots: 0, notes: ['package_config.json is invalid JSON; it was not executed or repaired.'] }
  }
  const root = mapping(value)
  if (root === null) return { present: true, parsed: false, version: null, packages: 0, missingPackages: [], unavailableRoots: 0, notes: ['package_config.json is not a JSON object.'] }
  const version = typeof root.configVersion === 'number' && Number.isInteger(root.configVersion) && root.configVersion > 0 ? root.configVersion : null
  if (version !== 2 || !Array.isArray(root.packages)) {
    return { present: true, parsed: false, version, packages: 0, missingPackages: [], unavailableRoots: 0, notes: ['package_config.json requires configVersion 2 and a packages array. Run Pub get to regenerate it.'] }
  }
  const rows = root.packages
  const resolvedNames: string[] = []
  let unavailable = 0
  let inspected = 0
  for (const raw of rows) {
    if (inspected++ >= LIMIT.packageConfigPackages) {
      unavailable += 1
      note(ctx.notes, 'package_config.json package limit reached; only bounded roots were inspected.'); ctx.partial = true; break
    }
    const row = mapping(raw)
    if (row === null) { unavailable += 1; continue }
    const name = !/^[A-Za-z0-9_]{1,64}(?:\.[A-Za-z0-9_]{1,64})*$/u.test(String(row.name ?? '')) ? null : String(row.name)
    if (name === null || typeof row.rootUri !== 'string') { unavailable += 1; continue }
    let candidate: string | null = null
    let externalLocalRoot = false
    if (row.rootUri.startsWith('file://')) {
      try {
        const uri = new URL(row.rootUri)
        // Pub uses local file URIs for its cache and the Flutter SDK. Inspect
        // directory existence only; never read package contents or probe UNC.
        if (!uri.hostname && !uri.search && !uri.hash) {
          candidate = fileURLToPath(uri)
          externalLocalRoot = true
        }
      } catch { candidate = null }
    } else {
      // Package-config rootUri is deliberately allowed to begin `../`; canonical
      // containment against the workspace is the actual safety boundary.
      const relativeRoot = toPosix(row.rootUri)
      candidate = relativeRoot === '' || /^[a-z][a-z\d+.-]*:/iu.test(relativeRoot) || relativeRoot.startsWith('/')
        ? null : resolve(join(ctx.root, ...ctx.projectPath.split('/'), '.dart_tool'), ...relativeRoot.split('/'))
    }
    const canonical = candidate === null ? null : canonicalFlutterPath(candidate, 'directory', externalLocalRoot ? undefined : ctx.root)
    if (canonical === null) { unavailable += 1; continue }
    resolvedNames.push(name)
  }
  const missing = declared
    .filter((dependency) => dependency.source !== 'sdk' && !resolvedNames.includes(dependency.name))
    .map((dependency) => dependency.name).slice(0, 100)
  return {
    present: true, parsed: true,
    version,
    packages: resolvedNames.length, missingPackages: missing, unavailableRoots: unavailable,
    notes: ['Package roots were checked as bounded existing local directories, including SDK and Pub-cache file URIs. No external package contents were read; freshness and cache integrity were not verified.']
  }
}
function metadataFile(ctx: Context): FlutterProjectSummary['metadata'] {
  const text = readText(ctx, '.metadata')
  if (text === null) return { present: false, parsed: false, projectType: null, platforms: [], notes: [] }
  const parsed = safeYaml(ctx, '.metadata', text)
  if (!parsed.valid || parsed.value === null) return { present: true, parsed: false, projectType: null, platforms: [], notes: ['.metadata could not be parsed safely.'] }
  const platforms = Object.entries(parsed.value)
    .filter(([key, value]) => PLATFORMS.includes(key as PlatformName) && (value === true || value === 'true'))
    .map(([key]) => key as PlatformName)
  return { present: true, parsed: true, projectType: literal(parsed.value.project_type), platforms, notes: [] }
}
function analysisMetadata(ctx: Context): FlutterProjectSummary['analysisOptions'] {
  const text = readText(ctx, 'analysis_options.yaml')
  if (text === null) return { present: false, parsed: false, includes: [], notes: [] }
  const parsed = safeYaml(ctx, 'analysis_options.yaml', text)
  if (!parsed.valid || parsed.value === null) return { present: true, parsed: false, includes: [], notes: ['analysis_options.yaml could not be parsed safely.'] }
  const includes = Array.isArray(parsed.value.include)
    ? parsed.value.include.map((entry) => literal(entry)).filter((entry): entry is string => entry !== null).slice(0, LIMIT.includes)
    : typeof parsed.value.include === 'string' ? [parsed.value.include] : []
  return { present: true, parsed: true, includes, notes: ['Analysis options are read as metadata; no analyzer process or code evaluation was started.'] }
}
export function readFlutterProject(root: string, projectPath: string): FlutterProjectSummary | null {
  const safeProject = normalizeRelativePath(projectPath)
  if (safeProject === null || projectPath.length > 500) return null
  if (canonicalFlutterPath(root, 'directory') === null) return null
  if (canonicalFlutterPath(join(root, ...safeProject.split('/')), 'directory', root) === null) return null
  const ctx: Context = {
    root: realpathSync(root), projectPath: safeProject, bytes: 0, entries: 0, files: 0, partial: false,
    notes: [], texts: new Map(), directories: new Map()
  }
  const pubspecText = readText(ctx, 'pubspec.yaml')
  if (pubspecText === null) return null
  const parsed = safeYaml(ctx, 'pubspec.yaml', pubspecText)
  const name = parsed.valid && parsed.value !== null ? literal(parsed.value.name) : null
  const metadata = pubspecMetadata(ctx, parsed.value ?? {})
  const regular = parsed.valid ? dependencies(ctx, 'regular', parsed.value?.dependencies) : []
  const dev = parsed.valid ? dependencies(ctx, 'dev', parsed.value?.dev_dependencies) : []
  const allDependencies = [...regular, ...dev]
  const hasFlutterSdk = allDependencies.some((dependency) => dependency.source === 'sdk' && dependency.name === 'flutter')
  const executables = parsed.valid && mapping(parsed.value?.executables) !== null
    ? Object.keys(mapping(parsed.value!.executables)!).slice(0, 20)
    : []
  const entryCandidates: string[] = []
  if (canonicalFlutterPath(absoluteFrom(ctx, 'lib/main.dart'), 'file', ctx.root) !== null) entryCandidates.push('lib/main.dart')
  for (const executable of executables) {
    for (const candidate of [`bin/${executable}.dart`, `bin/${executable}`]) {
      if (entryCandidates.length >= 20) break
      if (canonicalFlutterPath(absoluteFrom(ctx, candidate), 'file', ctx.root) !== null && !entryCandidates.includes(candidate)) entryCandidates.push(candidate)
    }
  }
  let kind: FlutterProjectKind
  if (metadata.plugin !== null) kind = 'flutter-plugin'
  else if (hasFlutterSdk && canonicalFlutterPath(absoluteFrom(ctx, 'lib/main.dart'), 'file', ctx.root) !== null) kind = 'flutter-application'
  else if (hasFlutterSdk) kind = 'flutter-package'
  else if (executables.length > 0) kind = 'dart-console-package'
  else kind = 'dart-package'
  const dartFiles: string[] = []
  for (const sourceRoot of ['lib', 'test', 'integration_test']) {
    if (canonicalFlutterPath(absoluteFrom(ctx, sourceRoot), 'directory', ctx.root) !== null) scanDartFiles(ctx, sourceRoot, 0, dartFiles)
  }
  const lock = lockMetadata(ctx, 'pubspec.lock', allDependencies)
  const packageConfig = packageConfigMetadata(ctx, allDependencies)
  const analysis = analysisMetadata(ctx)
  const fileMetadata = metadataFile(ctx)
  const environmentMapping = parsed.valid ? mapping(parsed.value?.environment) : null
  const environment = {
    dart: environmentMapping === null ? null : constraint(environmentMapping.sdk),
    flutter: environmentMapping === null ? null : constraint(environmentMapping.flutter)
  }
  if (!parsed.valid) note(ctx.notes, 'Pubspec metadata remains invalid; dependency/runtime readiness is unresolved.')
  if (lock.present !== packageConfig.present) note(ctx.notes, 'Lockfile and package-config presence differ; package state is not considered resolved.')
  if (packageConfig.present && packageConfig.unavailableRoots > 0) note(ctx.notes, `${packageConfig.unavailableRoots} package root(s) were missing, unsafe or outside the workspace; they are not marked available.`)
  if (kind.startsWith('flutter') && environment.flutter === null) note(ctx.notes, 'Flutter constraint is not statically declared; SDK compatibility is unresolved.')
  return {
    path: safeProject,
    id: JSON.stringify(['flutter-project', safeProject]),
    name: name ?? (safeProject.split('/').at(-1) ?? 'Flutter'),
    version: parsed.valid ? literal(parsed.value?.version) : null,
    description: parsed.valid ? literal(parsed.value?.description) : null,
    kind, state: !parsed.valid ? 'invalid' : ctx.partial ? 'partial' : 'static',
    environment, dependencies: allDependencies, lock, packageConfig,
    assets: metadata.assets, fonts: metadata.fonts,
    pluginPlatforms: metadata.plugin === null ? [] : Object.keys(metadata.plugin.platforms ?? {}).filter((key) => /^[A-Za-z0-9_]{1,40}$/u.test(key)).slice(0, 20),
    platforms: platformDirectories(ctx),
    metadata: fileMetadata, analysisOptions: analysis,
    sourceRoots: ['lib', 'test', 'integration_test'].filter((candidate) => canonicalFlutterPath(absoluteFrom(ctx, candidate), 'directory', ctx.root) !== null) as FlutterProjectSummary['sourceRoots'],
    entryCandidates: unique(entryCandidates).slice(0, 20),
    dartFiles: unique(dartFiles).slice(0, LIMIT.sourceFiles),
    notes: [...ctx.notes, 'Passive pubspec/package metadata only. Pub get, Flutter tooling and generated platform configuration were not run.'].slice(0, LIMIT.notes)
  }
}
export function discoverFlutterProjects(root: string, max = LIMIT.projects): string[] {
  const found: string[] = []
  const limit = Math.max(0, Math.min(LIMIT.projects, Number.isFinite(max) ? Math.floor(max) : LIMIT.projects))
  const state = { bytes: 0, entries: 0, files: 0, partial: false }
  const notes: string[] = []
  const texts = new Map<string, string | null>(); const directories = new Map<string, string[]>()
  const walk = (path: string, depth: number): void => {
    if (found.length >= limit || depth > LIMIT.depth || state.entries >= LIMIT.totalEntries || state.bytes >= LIMIT.totalBytes) return
    const context: Context = {
      root: realpathSync(root), projectPath: path, bytes: state.bytes, entries: state.entries, files: state.files,
      partial: state.partial, notes, texts, directories
    }
    const manifest = readText(context, 'pubspec.yaml')
    const project = readFlutterProject(root, path)
    if (manifest !== null && project !== null) found.push(path)
    for (const name of directoryEntries(context, path)) {
      if (found.length >= limit || state.entries >= LIMIT.totalEntries) return
      const child = path === '' ? name : `${path}/${name}`
      if (SKIP_DIRS.has(name.toLowerCase())) continue
      if (canonicalFlutterPath(join(root, ...child.split('/')), 'directory', root) !== null) walk(child, depth + 1)
    }
    state.bytes = context.bytes; state.entries = context.entries; state.files = context.files; state.partial = context.partial
  }
  try { walk('', 0) } catch { /* an unreadable root yields no projects rather than an error. */ }
  return found.sort((a, b) => a.localeCompare(b))
}
