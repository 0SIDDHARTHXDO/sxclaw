/**
 * Passive Android metadata, not Gradle/AGP evaluation. All filesystem access is
 * bounded and workspace-confined. Unsupported DSL remains explicitly unresolved.
 */
import { closeSync, constants, fstatSync, lstatSync, openSync, opendirSync, readSync, readdirSync, realpathSync, statSync, type Dirent, type Stats } from 'node:fs'
import { basename, isAbsolute, join, relative, resolve, sep } from 'node:path'
import { TextDecoder } from 'node:util'
import type { AndroidProjectSummary, AndroidSourceSet } from '@openassist/shared-contracts'

export interface AndroidGradleModel {
  readonly isAndroid: boolean
  readonly application: boolean
  readonly library: boolean
  readonly kotlin: boolean
  readonly namespace: string | null
  readonly applicationId: string | null
  readonly compileSdk: number | null
  readonly minSdk: number | null
  readonly targetSdk: number | null
  readonly agpVersion: string | null
  readonly buildTypes: readonly string[]
  readonly productFlavors: readonly string[]
  readonly flavorDimensions: readonly string[]
  /** Limited literal unflavoured targets, NOT evaluated AGP variants. */
  readonly variants: readonly string[]
  readonly variantCandidates: readonly string[]
  readonly variantState: 'static' | 'unresolved'
  readonly notes: readonly string[]
}
export interface AndroidManifestInfo { readonly packageName: string | null; readonly launcherActivity: string | null }
export interface AndroidModule {
  /** Project-relative directory; file and source-set paths are workspace-relative. */
  readonly path: string
  readonly id: string
  readonly gradlePath: string
  readonly type: 'application' | 'library' | 'unknown'
  readonly buildFile: string
  readonly sourceSets: readonly AndroidSourceSet[]
  readonly manifestFiles: readonly string[]
  readonly gradleFiles: readonly string[]
  readonly notes: readonly string[]
  readonly model: AndroidGradleModel
  readonly manifest: AndroidManifestInfo
}
export interface AndroidProject {
  readonly path: string
  readonly id: string
  readonly name: string
  readonly metadata: 'static'
  readonly notes: readonly string[]
  readonly gradleFiles: readonly string[]
  readonly modules: readonly AndroidModule[]
  readonly wrapper: { readonly present: boolean; readonly version: string | null }
}
export type AndroidApkFailure = 'E-ANDROID-INVALID' | 'E-ANDROID-NO-APK' | 'E-ANDROID-AMBIGUOUS'
export type AndroidApkResolution = { readonly ok: true; readonly apk: string; readonly bytes: number; readonly unsigned: boolean } | { readonly ok: false; readonly code: AndroidApkFailure; readonly message: string }

export const ANDROID_MODEL_LIMITS = Object.freeze({
  fileBytes: 512 * 1024, totalBytes: 4 * 1024 * 1024, tokens: 24_000,
  depth: 32, directoryDepth: 6, entriesPerDirectory: 2_000, totalEntries: 12_000,
  projects: 10, modules: 30, sourceSets: 32, filesPerGroup: 200, totalFiles: 2_000, notes: 32
})
const LIMIT = ANDROID_MODEL_LIMITS
const SKIP_DIRS = new Set(['node_modules', '.git', '.gradle', 'build', '.idea', '.vs', '.sxclaw', 'out', 'dist', 'bin', 'obj'])
const toPosix = (value: string): string => value.replace(/\\/gu, '/')
const fold = (value: string): string => process.platform === 'win32' ? value.toLowerCase() : value
const note = (notes: string[], message: string): void => {
  const text = message.replace(/[\x00-\x1f\x7f]/gu, ' ').slice(0, 600)
  if (notes.includes(text) || notes.length >= LIMIT.notes) return
  notes.push(notes.length === LIMIT.notes - 1 ? 'Additional metadata diagnostics omitted; discovery is partial.' : text)
}
const inside = (root: string, candidate: string): boolean => {
  const path = relative(root, candidate)
  return path !== '..' && !path.startsWith(`..${sep}`) && !isAbsolute(path)
}
function normalizeRelative(value: string): string | null {
  const normalized = toPosix(value)
  if (normalized === '') return ''
  if (normalized.length > 1_024 || normalized.startsWith('/') || /[\x00-\x1f\x7f<>:"|?*]/u.test(normalized)) return null
  if (normalized.split('/').some((part) => !part || part === '.' || part === '..' || /[. ]$/u.test(part) || /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/iu.test(part))) return null
  if (normalized.split('/').length > 64) return null
  return normalized
}
const absoluteFrom = (root: string, path: string): string => path ? join(root, ...path.split('/')) : root
const childPath = (base: string, name: string): string => base ? `${base}/${name}` : name
interface Scan {
  root: string; bytes: number; entries: number; files: number; notes: string[]
  texts: Map<string, string | null>; directories: Map<string, Dirent[]>
}
function scan(root: string): Scan | null {
  try {
    const canonical = realpathSync(resolve(root))
    return lstatSync(canonical).isDirectory() ? { root: canonical, bytes: 0, entries: 0, files: 0, notes: [], texts: new Map(), directories: new Map() } : null
  } catch { return null }
}
function checkedPath(ctx: Scan, path: string, kind: 'file' | 'directory'): { absolute: string; stat: Stats } | null {
  try {
    if (normalizeRelative(path) === null) { note(ctx.notes, 'Refused an invalid or escaping Android metadata path.'); return null }
    if (fold(realpathSync(ctx.root)) !== fold(ctx.root) || lstatSync(ctx.root).isSymbolicLink()) return null
    let absolute = ctx.root
    let stat = lstatSync(absolute)
    for (const part of path ? path.split('/') : []) {
      if (!stat.isDirectory()) return null
      absolute = join(absolute, part)
      stat = lstatSync(absolute)
      if (stat.isSymbolicLink()) { note(ctx.notes, `Skipped symbolic link/junction: ${path}.`); return null }
      const canonical = realpathSync(absolute)
      if (!inside(ctx.root, canonical)) { note(ctx.notes, `Refused metadata outside the workspace: ${path}.`); return null }
      absolute = canonical
    }
    if (kind === 'file' ? !stat.isFile() : !stat.isDirectory()) return null
    return { absolute, stat }
  } catch { return null }
}
function readText(ctx: Scan, path: string): string | null {
  const key = fold(path)
  if (ctx.texts.has(key)) return ctx.texts.get(key) ?? null
  let result: string | null = null
  let fd: number | undefined
  try {
    const checked = checkedPath(ctx, path, 'file')
    if (checked === null) return null
    if (checked.stat.size > LIMIT.fileBytes || checked.stat.size > LIMIT.totalBytes - ctx.bytes) {
      note(ctx.notes, `Android metadata byte limit reached at ${path}; discovery is partial.`); return null
    }
    fd = openSync(checked.absolute, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0))
    const before = fstatSync(fd)
    const current = checkedPath(ctx, path, 'file')
    if (!before.isFile() || before.dev !== checked.stat.dev || before.ino !== checked.stat.ino || before.size !== checked.stat.size || current === null || current.stat.dev !== before.dev || current.stat.ino !== before.ino) {
      note(ctx.notes, `Android metadata changed while opening: ${path}.`); return null
    }
    const bytes = Buffer.alloc(before.size)
    let offset = 0
    while (offset < bytes.length) {
      const count = readSync(fd, bytes, offset, bytes.length - offset, null)
      if (!count) break
      offset += count; ctx.bytes += count
    }
    const after = fstatSync(fd)
    const finalPath = checkedPath(ctx, path, 'file')
    if (offset !== bytes.length || after.size !== before.size || after.mtimeMs !== before.mtimeMs || finalPath === null || finalPath.stat.dev !== before.dev || finalPath.stat.ino !== before.ino) {
      note(ctx.notes, `Android metadata changed while reading: ${path}.`); return null
    }
    const encoding = bytes[0] === 0xff && bytes[1] === 0xfe ? 'utf-16le' : bytes[0] === 0xfe && bytes[1] === 0xff ? 'utf-16be' : 'utf-8'
    result = new TextDecoder(encoding, { fatal: true }).decode(bytes)
  } catch { note(ctx.notes, `Android metadata could not be read safely: ${path}.`) } finally {
    if (fd !== undefined) closeSync(fd)
    ctx.texts.set(key, result)
  }
  return result
}
function directoryEntries(ctx: Scan, path: string): Dirent[] {
  const key = fold(path)
  const cached = ctx.directories.get(key)
  if (cached !== undefined) return cached
  const rows: Dirent[] = []
  let directory: ReturnType<typeof opendirSync> | undefined
  try {
    const checked = checkedPath(ctx, path, 'directory')
    if (checked === null) return []
    directory = opendirSync(checked.absolute, { bufferSize: 32 })
    while (true) {
      if (rows.length >= LIMIT.entriesPerDirectory || ctx.entries >= LIMIT.totalEntries) { note(ctx.notes, `Android directory entry limit reached at ${path || '.'}; discovery is partial.`); break }
      const entry = directory.readSync()
      if (entry === null) break
      rows.push(entry); ctx.entries += 1
    }
  } catch { note(ctx.notes, `Android directory could not be inspected: ${path}.`) } finally { try { directory?.closeSync() } catch { /* nothing to retain */ } }
  rows.sort((a, b) => a.name.localeCompare(b.name))
  ctx.directories.set(key, rows)
  return rows
}

interface Token { value: string; kind: 'word' | 'string' | 'symbol'; literal: boolean; line: number; depth: number; end?: number }
interface Dsl { tokens: Token[]; notes: string[]; valid: boolean }
/** Linear lexer: comments and quoted braces cannot turn into executable declarations. */
function lex(text: string): Dsl {
  const tokens: Token[] = []; const notes: string[] = []; const braces: number[] = []
  if (Buffer.byteLength(text, 'utf8') > LIMIT.fileBytes) return { tokens, notes: ['Gradle text exceeds the metadata byte limit.'], valid: false }
  let i = 0; let line = 0; let valid = true
  while (i < text.length && tokens.length < LIMIT.tokens) {
    const char = text[i]!
    if (/\s/u.test(char)) { if (char === '\n') line += 1; i += 1; continue }
    if (text.startsWith('//', i)) { const end = text.indexOf('\n', i + 2); i = end < 0 ? text.length : end; continue }
    if (text.startsWith('/*', i)) {
      const end = text.indexOf('*/', i + 2)
      if (end < 0) { valid = false; break }
      for (; i < end + 2; i += 1) if (text[i] === '\n') line += 1
      continue
    }
    const startLine = line
    if (char === '"' || char === "'") {
      const triple = text.startsWith(char.repeat(3), i); const quote = triple ? char.repeat(3) : char
      i += quote.length; let value = ''; let literal = !triple; let closed = false
      while (i < text.length) {
        if (text.startsWith(quote, i)) { i += quote.length; closed = true; break }
        const next = text[i++]!
        if (next === '\n') line += 1
        if (next === '\\') { literal = false; if (i < text.length) value += text[i++]!; continue }
        if (next === '$') literal = false
        value += next
      }
      if (!closed) { valid = false; break }
      tokens.push({ value, kind: 'string', literal, line: startLine, depth: braces.length }); continue
    }
    const word = /^[A-Za-z0-9_]+/u.exec(text.slice(i))?.[0]
    if (word !== undefined) { tokens.push({ value: word, kind: 'word', literal: true, line, depth: braces.length }); i += word.length; continue }
    if (char === '}') {
      const open = braces.pop()
      if (open === undefined) { valid = false; break }
      tokens[open]!.end = tokens.length
    }
    tokens.push({ value: char, kind: 'symbol', literal: true, line, depth: braces.length }); i += 1
    if (char === '{') { braces.push(tokens.length - 1); if (braces.length > LIMIT.depth) { valid = false; break } }
  }
  if (braces.length || i < text.length) valid = false
  if (!valid) note(notes, 'Malformed, too deep or oversized Gradle syntax; metadata remains unresolved.')
  return { tokens, notes, valid }
}
const is = (token: Token | undefined, value: string): boolean => token?.value === value && token.kind !== 'string'
function block(tokens: Token[], name: string, depth = 0): Token[] | null {
  for (let i = 0; i < tokens.length - 1; i += 1) {
    if (tokens[i]!.depth === depth && is(tokens[i], name) && is(tokens[i + 1], '{')) {
      let end = i + 2
      while (end < tokens.length && !(is(tokens[end], '}') && tokens[end]!.depth === depth)) end += 1
      return end === tokens.length ? null : tokens.slice(i + 2, end)
    }
  }
  return null
}
// undefined = use the plugin default, null = unsafe to infer the package.
// Only accept a single statement directly inside the module's android block.
export function parseBuildToolsPin(source: string): string | null | undefined {
  if (!source.includes('buildToolsVersion')) return undefined
  const {valid, tokens} = lex(source)
  if (!valid) return null
  const pins = tokens.filter(token => is(token, 'buildToolsVersion'))
  if (!pins.length) return undefined
  const body = block(tokens, 'android')
  if (!body || pins.length !== 1 || pins[0]!.depth !== 1) return null
  const offset = body.indexOf(pins[0]!)
  if (offset < 0) return null
  const prior = body[offset-1]
  if (prior && !is(prior,';') && !is(prior,'}') && (prior.line === pins[0]!.line || is(prior,'.'))) return null
  const index = offset + (is(body[offset + 1], '=') ? 2 : 1)
  const value = body[index]
  if (value?.kind !== 'string' || !value.literal || !/^\d{2}\.\d{1,2}\.\d{1,2}$/u.test(value.value)) return null
  const next = body[index+1]
  if (next && !is(next,';') && (next.line === value.line || next.kind !== 'word')) return null
  return value.value
}

const identifier = (value: string): boolean => /^[A-Za-z][A-Za-z0-9]{0,39}$/u.test(value)
function childNames(tokens: Token[] | null, notes: string[]): string[] {
  if (tokens === null || !tokens.length) return []
  const depth = Math.min(...tokens.map((t) => t.depth)); const names: string[] = []
  for (let i = 0; i < tokens.length; i += 1) {
    const token = tokens[i]!
    if (token.depth !== depth || token.kind !== 'word') continue
    let name: string | undefined
    if (is(tokens[i + 1], '{')) name = token.value
    else if (['getByName', 'create', 'named'].includes(token.value) && is(tokens[i + 1], '(') && tokens[i + 2]?.kind === 'string' && tokens[i + 2]!.literal && is(tokens[i + 3], ')') && is(tokens[i + 4], '{')) name = tokens[i + 2]!.value
    if (name !== undefined && !['if', 'else', 'for', 'while', 'when', 'all', 'configureEach'].includes(name) && identifier(name)) {
      if (!names.includes(name) && names.length < 24) names.push(name)
    } else if (name !== undefined || ['create', 'getByName', 'named', 'all', 'configureEach'].includes(token.value)) note(notes, 'Dynamic or unsupported Gradle container declarations are unresolved.')
  }
  return names
}
function property(tokens: Token[], names: readonly string[], kind: 'string' | 'number', notes: string[]): string | number | null {
  if (!tokens.length) return null
  const depth = Math.min(...tokens.map((token) => token.depth)); const values: Array<string | number> = []
  for (let i = 0; i < tokens.length; i += 1) {
    const token = tokens[i]!
    if (token.depth !== depth || token.kind !== 'word' || !names.includes(token.value)) continue
    let j = i + 1
    if (is(tokens[j], '=')) j += 1
    const call = is(tokens[j], '('); if (call) j += 1
    const value = tokens[j]; j += 1
    const closing = !call || is(tokens[j++], ')')
    const next = tokens[j]
    const terminated = next === undefined || is(next, ';') || (next.line > (value?.line ?? token.line) && !['+', '.', '?', ':', '-', '*', '/'].includes(next.value))
    const literal = closing && terminated && value?.literal === true && (kind === 'string' ? value.kind === 'string' && /^[A-Za-z_][A-Za-z0-9_.]{0,254}$/u.test(value.value) : value.kind === 'word' && /^[0-9]{1,2}$/u.test(value.value) && Number(value.value) > 0)
    if (!literal) { note(notes, `${token.value} is dynamic or unsupported; its value is unresolved.`); return null }
    values.push(kind === 'number' ? Number(value.value) : value.value)
  }
  if (values.length > 1) { note(notes, `${names[0]} is declared more than once; its value is unresolved.`); return null }
  return values[0] ?? null
}
interface Plugin { id: string; applied: boolean; version: string | null }
function plugins(dsl: Dsl): Plugin[] {
  const rows: Plugin[] = []; const body = block(dsl.tokens, 'plugins') ?? []
  for (let i = 0; i < body.length; i += 1) {
    const token = body[i]!
    if (token.depth !== 1 || !is(token, 'id')) continue
    let j = i + 1; const call = is(body[j], '('); if (call) j += 1
    const id = body[j++]; if (id?.kind !== 'string' || !id.literal || (call && !is(body[j++], ')'))) continue
    let version: string | null = null
    if (is(body[j], 'version')) {
      j += 1; const versionCall = is(body[j], '('); if (versionCall) j += 1
      const value = body[j++]
      if (value?.kind === 'string' && value.literal && /^\d+\.\d+(?:\.\d+)?(?:-[A-Za-z0-9.-]+)?$/u.test(value.value) && value.value.length <= 80 && (!versionCall || is(body[j], ')'))) version = value.value
      if (versionCall) j += 1
      if (version === null || (body[j] !== undefined && !is(body[j], 'apply') && !is(body[j], ';') && body[j]!.line <= (value?.line ?? token.line))) { note(dsl.notes, 'Dynamic plugin version/application is unresolved.'); continue }
    }
    if (body[j] !== undefined && !is(body[j], 'apply') && !is(body[j], ';') && body[j]!.line <= token.line) { note(dsl.notes, 'Unsupported plugin declaration suffix is unresolved.'); continue }
    const applied = !(is(body[j], 'apply') && is(body[j + 1], 'false'))
    if (is(body[j], 'apply') && !is(body[j + 1], 'true') && !is(body[j + 1], 'false')) { note(dsl.notes, 'Dynamic plugin application is unresolved.'); continue }
    rows.push({ id: id.value, applied, version })
  }
  // Literal legacy Groovy plugin application, at the file's top level only.
  for (let i = 0; i < dsl.tokens.length - 3; i += 1) {
    if (dsl.tokens[i]!.depth === 0 && is(dsl.tokens[i], 'apply') && is(dsl.tokens[i + 1], 'plugin') && is(dsl.tokens[i + 2], ':')) {
      const id = dsl.tokens[i + 3]; if (id?.kind === 'string' && id.literal) rows.push({ id: id.value, applied: true, version: null })
    }
  }
  return rows
}
const capitalize = (value: string): string => value ? value[0]!.toUpperCase() + value.slice(1) : value
/** Fallback spellings for display. Actual flavor tasks require a complete literal matrix. */
export function androidVariants(buildTypes: readonly string[], flavors: readonly string[]): string[] {
  const types = [...new Set(['debug', 'release', ...buildTypes])].filter(identifier).slice(0, 24)
  const candidates = flavors.length ? flavors.slice(0, 24).flatMap((flavor) => types.map((type) => `${flavor}${capitalize(type)}`)) : types
  return [...new Set(candidates)].filter((candidate) => /^[A-Za-z][A-Za-z0-9]{0,79}$/u.test(candidate)).slice(0, 24)
}
// Only enumerate explicit dimension lists and unambiguous, literal flavor blocks.
// Never infer a dimension from declaration order, execute a script for discovery,
// or publish a partial Cartesian product when the metadata budget is exceeded.
function literalFlavorVariants(tokens: Token[], android: Token[], types: string[]): string[] | null {
  const dims = tokens.filter(t => is(t, 'flavorDimensions'))
  const containers = tokens.filter(t => is(t, 'productFlavors'))
  if (dims.length !== 1 || containers.length !== 1 || containers[0]!.depth !== 1) return null
  const declaration = dims[0]!
  if (declaration.depth !== 1 || !android.includes(declaration)) return null
  const names: string[] = []
  let i = android.indexOf(declaration) + 1
  if (is(android[i], '+') && is(android[i+1], '=')) i += 2
  const list = is(android[i], 'listOf')
  if (list) i++
  const parens = is(android[i], '(')
  if (list && !parens) return null
  if (parens) i++
  for (;;) {
    const t = android[i++]
    if (!t?.literal || t.kind !== 'string' || !identifier(t.value) || names.includes(t.value) || names.length >= 4) return null
    names.push(t.value)
    if (!is(android[i], ',')) break
    i++
  }
  if (parens && !is(android[i++], ')')) return null
  const next = android[i]
  if (next && !is(next, ';') && (next.line === android[i-1]!.line || next.kind !== 'word')) return null
  const body = block(android, 'productFlavors', 1)
  if (!body?.length) return null
  const byDimension = new Map(names.map(name => [name, [] as string[]]))
  const seen = new Set<string>()
  const builds = [...new Set(['debug','release',...types])]
  for (let k = 0; k < body.length;) {
    if (is(body[k], ';')) { k++; continue }
    const entry = body[k++]
    if (entry?.kind !== 'word' || entry.depth !== 2) return null
    let flavor = entry.value
    if (flavor === 'create') {
      if (!is(body[k++], '(')) return null
      const arg = body[k++]
      if (arg?.kind !== 'string' || !arg.literal || !is(body[k++], ')')) return null
      flavor = arg.value
    }
    if (!identifier(flavor) || !/^[a-z]/u.test(flavor) || seen.has(flavor) || builds.includes(flavor) ||
        !is(body[k++], '{') || seen.size >= 24) return null
    seen.add(flavor)
    const start = k
    while (k < body.length && !(body[k]!.depth === 2 && is(body[k], '}'))) k++
    if (k === body.length) return null
    const fields = body.slice(start, k++)
    if (fields.some(t => t.depth !== 3)) return null
    const name = property(fields, ['dimension'], 'string', [])
    const group = typeof name === 'string' ? byDimension.get(name) : undefined
    if (!group) return null
    group.push(flavor)
  }
  let prefixes = ['']
  for (const group of byDimension.values()) {
    if (!group.length || prefixes.length * group.length * builds.length > 24) return null
    prefixes = prefixes.flatMap(prefix => group.map(value => prefix ? prefix + capitalize(value) : value))
  }
  const variants = prefixes.flatMap(prefix => builds.map(type => prefix + capitalize(type)))
  return variants.every(identifier) && new Set(variants).size === variants.length ? variants : null
}

export function parseGradleModel(text: string): AndroidGradleModel {
  const dsl = lex(text); const declarations = plugins(dsl); const notes = [...dsl.notes]
  const application = declarations.some((p) => p.applied && p.id === 'com.android.application')
  const library = declarations.some((p) => p.applied && p.id === 'com.android.library')
  const kotlin = declarations.some((p) => p.applied && p.id === 'org.jetbrains.kotlin.android') || (block(dsl.tokens, 'plugins') ?? []).some((t, i, all) => is(t, 'kotlin') && is(all[i + 1], '(') && all[i + 2]?.kind === 'string' && all[i + 2]?.value === 'android')
  const android = block(dsl.tokens, 'android') ?? []
  const defaults = block(android, 'defaultConfig', 1) ?? []
  const buildTypes = childNames(block(android, 'buildTypes', 1), notes)
  const productFlavors = childNames(block(android, 'productFlavors', 1), notes)
  const flavorDimensions: string[] = []
  for (let i = 0; i < android.length; i += 1) {
    if (!is(android[i], 'flavorDimensions')) continue
    for (let j = i + 1; j < android.length && android[j]!.line === android[i]!.line && !is(android[j], ';'); j += 1) {
      const token = android[j]!
      if (token.kind === 'string' && token.literal && /^[A-Za-z][A-Za-z0-9_]{0,79}$/u.test(token.value) && !flavorDimensions.includes(token.value) && flavorDimensions.length < 16) flavorDimensions.push(token.value)
    }
  }
  const dynamic = dsl.tokens.some((token) => token.kind === 'word' && ['if', 'for', 'while', 'when', 'variantFilter', 'androidComponents', 'beforeVariants', 'afterEvaluate', 'apply', 'alias', 'configureEach', 'all', 'remove', 'removeAll', 'clear', 'register'].includes(token.value)) || dsl.tokens.filter((token, i, tokens) => token.depth === 0 && is(token, 'android') && is(tokens[i + 1], '{')).length > 1
  const flavors = productFlavors.length > 0 || android.some((token) => is(token, 'productFlavors') || is(token, 'flavorDimensions'))
  if (dynamic) note(notes, 'Dynamic/convention/plugin configuration is not evaluated; build variants remain unresolved.')
  const matrix = dsl.valid && flavors && !dynamic ? literalFlavorVariants(dsl.tokens, android, buildTypes) : null
  if (matrix) note(notes, 'Static targets follow the declared flavor dimension order. Gradle validates each requested task at build time.')
  else if (flavors) note(notes, 'Flavor combinations and dimension ordering require AGP evaluation; candidate names are not runnable variants.')
  if (dsl.tokens.some((token) => is(token, 'sourceSets'))) note(notes, 'Custom sourceSets are not evaluated. Listed roots are existing conventional folders, not resolved build inputs.')
  if (application && library) note(notes, 'Both application and library plugins are declared; module type and variants are unresolved.')
  const namespace = property(android, ['namespace'], 'string', notes) as string | null
  const applicationId = property(defaults, ['applicationId'], 'string', notes) as string | null
  const compileSdk = property(android, ['compileSdk', 'compileSdkVersion'], 'number', notes) as number | null
  const minSdk = property(defaults, ['minSdk', 'minSdkVersion'], 'number', notes) as number | null
  const targetSdk = property(defaults, ['targetSdk', 'targetSdkVersion'], 'number', notes) as number | null
  const overridden = (name: string): boolean => dsl.tokens.filter((token) => token.kind === 'word' && token.value === name).length > 1 || dsl.tokens.some((token) => token.kind === 'word' && token.value === `${name}Suffix`)
  if (overridden('applicationId')) note(notes, 'Application ID overrides/suffixes are present; the installed application ID requires variant/artifact evaluation.')
  const variantCandidates = matrix ?? androidVariants(buildTypes, productFlavors)
  const variantState = dsl.valid && (application !== library) && !dynamic && (!flavors || matrix !== null) && !notes.some((n) => /container/u.test(n)) ? 'static' : 'unresolved'
  const versions = [...new Set(declarations.filter((p) => p.applied && (p.id === 'com.android.application' || p.id === 'com.android.library')).map((p) => p.version).filter((v): v is string => v !== null))]
  note(notes, 'Static Gradle declarations only; dependencies, classpaths, manifests and variant graphs have not been evaluated.')
  return { isAndroid: application || library, application, library, kotlin, namespace: dsl.valid && !overridden('namespace') ? namespace : null, applicationId: dsl.valid && !overridden('applicationId') ? applicationId : null, compileSdk: dsl.valid && !overridden('compileSdk') ? compileSdk : null, minSdk: dsl.valid && !overridden('minSdk') ? minSdk : null, targetSdk: dsl.valid && !overridden('targetSdk') ? targetSdk : null, agpVersion: versions.length === 1 ? versions[0]! : null, buildTypes, productFlavors, flavorDimensions, variants: variantState === 'static' ? variantCandidates.filter(identifier) : [], variantCandidates, variantState, notes }
}

interface XmlNode { name: string; attrs: Record<string, string>; children: XmlNode[] }
function manifestTree(text: string): XmlNode | null {
  if (Buffer.byteLength(text, 'utf8') > LIMIT.fileBytes || /<!\s*(?:DOCTYPE|ENTITY)/iu.test(text)) return null
  const source = text.replace(/<!--[\s\S]*?-->/gu, '').replace(/^\uFEFF?\s*<\?xml[^?]*\?>/u, '')
  const stack: XmlNode[] = []; let root: XmlNode | null = null; let offset = 0; let nodes = 0
  const tags = /<[^>]*>/gu
  for (const match of source.matchAll(tags)) {
    if (source.slice(offset, match.index).trim()) return null
    offset = match.index + match[0].length
    const close = /^<\/([A-Za-z_][\w:.-]*)\s*>$/u.exec(match[0])
    if (close) { if (stack.pop()?.name !== close[1]) return null; continue }
    const open = /^<([A-Za-z_][\w:.-]*)([\s\S]*?)\/?\s*>$/u.exec(match[0])
    if (!open || ++nodes > 8_000 || stack.length >= LIMIT.depth) return null
    const attrs: Record<string, string> = Object.create(null) as Record<string, string>
    const raw = open[2]!; let consumed = 0
    const pattern = /\s+([A-Za-z_][\w:.-]*)\s*=\s*(["'])([^<>]*?)\2/gu
    for (const attr of raw.matchAll(pattern)) {
      if (raw.slice(consumed, attr.index).trim() || Object.hasOwn(attrs, attr[1]!) || Object.keys(attrs).length >= 32) return null
      consumed = attr.index + attr[0].length
      if (/&(?!amp;|lt;|gt;|quot;|apos;)/u.test(attr[3]!)) return null
      attrs[attr[1]!] = attr[3]!.replace(/&(amp|lt|gt|quot|apos);/gu, (_all, entity: string) => ({ amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" }[entity] ?? ''))
    }
    if (raw.slice(consumed).trim()) return null
    const node: XmlNode = { name: open[1]!, attrs, children: [] }
    if (!stack.length) { if (root !== null) return null; root = node } else stack[stack.length - 1]!.children.push(node)
    if (!/\/\s*>$/u.test(match[0])) stack.push(node)
  }
  return !stack.length && !source.slice(offset).trim() && root?.name === 'manifest' ? root : null
}
/** Safe declared launcher only; no merge, alias resolution, placeholders or XML entities. */
export function parseAndroidManifest(text: string, fallbackPackage: string | null = null): AndroidManifestInfo {
  const root = manifestTree(text)
  if (root === null) return { packageName: null, launcherActivity: null }
  const validPackage = (value: string | null | undefined): value is string => value !== null && value !== undefined && /^[A-Za-z_][\w]*(?:\.[A-Za-z_][\w]*)+$/u.test(value) && value.length <= 255
  const declared = root.attrs.package
  const packageName = declared === undefined ? validPackage(fallbackPackage) ? fallbackPackage : null : validPackage(declared) ? declared : null
  const applications = root.children.filter((node) => node.name === 'application')
  const enabled = (value: string | undefined): boolean => value === undefined || value === 'true'
  if (applications.length !== 1 || !enabled(applications[0]!.attrs['android:enabled'])) return { packageName, launcherActivity: null }
  const launchers: string[] = []
  const hasLauncherFilter = (node: XmlNode): boolean => node.children.some((filter) => filter.name === 'intent-filter' && filter.children.some((entry) => entry.name === 'action' && entry.attrs['android:name'] === 'android.intent.action.MAIN') && filter.children.some((entry) => entry.name === 'category' && entry.attrs['android:name'] === 'android.intent.category.LAUNCHER'))
  if (applications[0]!.children.some((node) => node.name === 'activity-alias' && hasLauncherFilter(node))) return { packageName, launcherActivity: null }
  for (const activity of applications[0]!.children) {
    if (activity.name !== 'activity' || !enabled(activity.attrs['android:enabled']) || !enabled(activity.attrs['android:exported'])) continue
    const launchable = hasLauncherFilter(activity)
    const name = activity.attrs['android:name']
    if (!launchable || !name || !/^\.?[A-Za-z_][\w]*(?:\.[A-Za-z_][\w]*)*$/u.test(name)) continue
    const resolved = name.startsWith('.') ? packageName === null ? null : `${packageName}${name}` : name.includes('.') ? name : packageName === null ? null : `${packageName}.${name}`
    if (resolved !== null && resolved.length <= 255) launchers.push(resolved)
  }
  return { packageName, launcherActivity: launchers.length === 1 ? launchers[0]! : null }
}
function includes(dsl: Dsl): string[] {
  if (!dsl.valid) return []
  const modules: string[] = []
  for (let i = 0; i < dsl.tokens.length; i += 1) {
    if (dsl.tokens[i]!.depth !== 0 || !is(dsl.tokens[i], 'include')) continue
    let j = i + 1; const call = is(dsl.tokens[j], '('); if (call) j += 1
    const declared: string[] = []; let valid = true
    while (j < dsl.tokens.length) {
      const value = dsl.tokens[j++]
      if (value?.kind !== 'string' || !value.literal || !/^:?[A-Za-z0-9_.:-]+$/u.test(value.value)) { valid = false; break }
      const module = value.value.replace(/^:/u, '')
      if (!module || module.length > 300 || normalizeRelative(module.replace(/:/gu, '/')) === null) note(dsl.notes, 'Refused an unsafe Gradle module include.')
      else if (!declared.includes(module)) {
        if (declared.length >= LIMIT.modules) note(dsl.notes, 'Android module limit reached; discovery is partial.')
        else declared.push(module)
      }
      if (!is(dsl.tokens[j], ',')) {
        const next = dsl.tokens[j]
        if (call ? !is(next, ')') : next !== undefined && !is(next, ';') && next.line <= value.line) valid = false
        break
      }
      j += 1
      if (call && is(dsl.tokens[j], ')')) break
    }
    if (!valid) { note(dsl.notes, 'Dynamic module includes are unresolved; that declaration was omitted.'); continue }
    for (const module of declared) if (!modules.includes(module)) {
      if (modules.length >= LIMIT.modules) { note(dsl.notes, 'Android module limit reached; discovery is partial.'); break }
      modules.push(module)
    }
  }
  return modules
}
export function parseGradleIncludes(text: string): string[] { return includes(lex(text)) }
export function parseRootProjectName(text: string): string | null {
  const dsl = lex(text)
  for (let i = 0; dsl.valid && i < dsl.tokens.length - 4; i += 1) {
    const t = dsl.tokens
    if (t[i]!.depth === 0 && is(t[i], 'rootProject') && is(t[i + 1], '.') && is(t[i + 2], 'name') && is(t[i + 3], '=') && t[i + 4]?.kind === 'string' && t[i + 4]!.literal && (t[i + 5] === undefined || is(t[i + 5], ';') || t[i + 5]!.line > t[i + 4]!.line)) return t[i + 4]!.value.slice(0, 200) || null
  }
  return null
}
export function parseGradleWrapperProperties(text: string): string | null {
  if (Buffer.byteLength(text, 'utf8') > LIMIT.fileBytes) return null
  return /^\s*distributionUrl\s*=\s*[^\r\n]*\/gradle-(\d+\.\d+(?:\.\d+)?)-(?:bin|all)\.zip\s*$/mu.exec(text)?.[1] ?? null
}
function sourceSets(ctx: Scan, modulePath: string, model: AndroidGradleModel): AndroidSourceSet[] {
  const sets: AndroidSourceSet[] = []
  const scanFiles = (root: string, accepts: (path: string) => boolean): string[] => {
    const files: string[] = []
    const walk = (path: string, depth: number): void => {
      if (depth > LIMIT.directoryDepth) { note(ctx.notes, `Source directory depth limit reached at ${path}.`); return }
      for (const entry of directoryEntries(ctx, path)) {
        if (files.length >= LIMIT.filesPerGroup || ctx.files >= LIMIT.totalFiles) { note(ctx.notes, 'Android source/file limit reached; discovery is partial.'); return }
        const child = childPath(path, entry.name)
        if (entry.isSymbolicLink()) { note(ctx.notes, `Skipped symbolic link/junction: ${child}.`); continue }
        if (entry.isDirectory() && !SKIP_DIRS.has(entry.name.toLowerCase())) walk(child, depth + 1)
        else if (entry.isFile() && accepts(entry.name) && checkedPath(ctx, child, 'file') !== null) { files.push(child); ctx.files += 1 }
      }
    }
    walk(root, 0); return files
  }
  const src = childPath(modulePath, 'src')
  for (const entry of directoryEntries(ctx, src)) {
    if (!entry.isDirectory() || entry.isSymbolicLink() || !/^[A-Za-z][A-Za-z0-9_]{0,79}$/u.test(entry.name)) continue
    if (sets.length >= LIMIT.sourceSets) { note(ctx.notes, 'Android source-set limit reached; discovery is partial.'); break }
    const base = childPath(src, entry.name)
    const root = (name: string): string[] => checkedPath(ctx, childPath(base, name), 'directory') === null ? [] : [childPath(base, name)]
    const javaRoots = root('java'); const kotlinRoots = root('kotlin'); const resourceRoots = root('res'); const assetRoots = root('assets')
    const manifests = checkedPath(ctx, childPath(base, 'AndroidManifest.xml'), 'file') === null ? [] : [childPath(base, 'AndroidManifest.xml')]
    const kind = entry.name === 'main' ? 'main' : /^androidTest/u.test(entry.name) ? 'android-test' : /^test/u.test(entry.name) ? 'unit-test' : ['debug', 'release', ...model.buildTypes, ...model.productFlavors, ...model.variantCandidates].includes(entry.name) ? 'variant' : 'unknown'
    if (!(javaRoots.length || kotlinRoots.length || resourceRoots.length || assetRoots.length || manifests.length)) continue
    sets.push({ name: entry.name, kind, javaRoots, kotlinRoots, resourceRoots, assetRoots, manifests, sourceFiles: [...javaRoots, ...kotlinRoots].flatMap((path) => scanFiles(path, (name) => /\.(?:java|kt|kts)$/u.test(name))).slice(0, LIMIT.filesPerGroup), resourceFiles: resourceRoots.flatMap((path) => scanFiles(path, () => true)), assetFiles: assetRoots.flatMap((path) => scanFiles(path, () => true)), readOnly: false })
  }
  // Only this conventional generated directory, if real; no build tree crawl or content read.
  const generated = childPath(modulePath, 'build/generated/source')
  if (sets.length < LIMIT.sourceSets && checkedPath(ctx, generated, 'directory') !== null) sets.push({ name: 'generated', kind: 'generated', javaRoots: [generated], kotlinRoots: [], resourceRoots: [], assetRoots: [], manifests: [], sourceFiles: scanFiles(generated, (name) => /\.(?:java|kt)$/u.test(name)), resourceFiles: [], assetFiles: [], readOnly: true })
  return sets
}
function moduleDirectory(dsl: Dsl, gradlePath: string): string | null {
  const fallback = gradlePath.replace(/^:/u, '').replace(/:/gu, '/')
  const t = dsl.tokens
  const mapped = new Set<number>()
  let result = fallback
  for (let i = 0; i < t.length - 6; i += 1) {
    if (!is(t[i], 'project') || !is(t[i + 1], '(') || t[i + 2]?.value !== gradlePath || !is(t[i + 3], ')') || !is(t[i + 4], '.') || !is(t[i + 5], 'projectDir')) continue
    if (t[i]!.depth !== 0 || !is(t[i + 6], '=') || !is(t[i + 7], 'file') || !is(t[i + 8], '(') || t[i + 9]?.kind !== 'string' || !t[i + 9]!.literal || !is(t[i + 10], ')') || (t[i + 11] !== undefined && !is(t[i + 11], ';') && t[i + 11]!.line <= t[i + 10]!.line)) { note(dsl.notes, `Module ${gradlePath} has a dynamic directory mapping and was omitted.`); return null }
    const value = normalizeRelative(t[i + 9]!.value)
    if (value === null || value.length > 300 || mapped.size > 0) { note(dsl.notes, `Module ${gradlePath} has an unsafe or duplicate directory mapping and was omitted.`); return null }
    mapped.add(i); result = value
  }
  return result
}
function readProject(ctx: Scan, projectPath: string): AndroidProject | null {
  if (normalizeRelative(projectPath) === null || projectPath.length > 500 || checkedPath(ctx, projectPath, 'directory') === null) return null
  const settingsFile = ['settings.gradle.kts', 'settings.gradle'].map((file) => childPath(projectPath, file)).find((file) => readText(ctx, file) !== null)
  if (settingsFile === undefined) return null
  const settingsText = readText(ctx, settingsFile)!
  const settings = lex(settingsText); const modulePaths = includes(settings)
  if (!settings.valid) return null
  const dynamicSettings = settings.tokens.some((token) => token.kind === 'word' && ['if', 'for', 'while', 'apply', 'includeBuild'].includes(token.value))
  if (dynamicSettings) note(settings.notes, 'Dynamic settings/included builds are not evaluated; module variants remain unresolved.')
  const rootBuildFile = ['build.gradle.kts', 'build.gradle'].map((file) => childPath(projectPath, file)).find((file) => readText(ctx, file) !== null)
  const rootDsl = lex(rootBuildFile === undefined ? '' : readText(ctx, rootBuildFile)!)
  const rootPlugins = plugins(rootDsl)
  const rootCustomizesModules = rootDsl.tokens.some((token) => token.kind === 'word' && ['subprojects', 'allprojects', 'afterEvaluate', 'apply'].includes(token.value) && !(token.value === 'apply' && token.depth === 1))
  const parsedModules: AndroidModule[] = []
  const seen = new Set<string>()
  for (const module of ['', ...modulePaths]) {
    if (parsedModules.length >= LIMIT.modules) { note(ctx.notes, 'Android module limit reached; discovery is partial.'); break }
    const gradlePath = module ? `:${module}` : ':'
    const path = moduleDirectory(settings, gradlePath)
    if (path === null || normalizeRelative(path) === null || seen.has(fold(path))) continue
    seen.add(fold(path))
    const directory = childPath(projectPath, path).replace(/\/$/u, '')
    const buildFile = ['build.gradle.kts', 'build.gradle'].map((file) => childPath(directory, file)).find((file) => readText(ctx, file) !== null)
    if (buildFile === undefined) continue
    let model = parseGradleModel(readText(ctx, buildFile)!)
    if (dynamicSettings || rootCustomizesModules) model = { ...model, variants: [], variantState: 'unresolved', notes: [...model.notes, 'Settings/root build logic can alter module configuration; variants are unresolved.'].slice(0, 32) }
    const manifestFile = childPath(directory, 'src/main/AndroidManifest.xml')
    const manifestText = readText(ctx, manifestFile)
    if (!model.isAndroid && (manifestText === null || manifestTree(manifestText) === null)) continue
    const versions = [...new Set(rootPlugins.filter((plugin) => plugin.id === (model.application ? 'com.android.application' : model.library ? 'com.android.library' : '')).map((plugin) => plugin.version).filter((v): v is string => v !== null))]
    if (model.agpVersion === null && versions.length === 1) model = { ...model, agpVersion: versions[0]! }
    const notes = [...model.notes]
    if (!model.isAndroid) note(notes, 'Android manifest exists, but an applied Android plugin was not resolved. Module type and build variants are unknown.')
    note(notes, 'Source sets are existing conventional folders; no source content, Gradle script, dependency or classpath was evaluated.')
    note(notes, 'Launch metadata is declared main-manifest information only; overlays, aliases and applicationId suffixes require artifact/model verification.')
    const sources = sourceSets(ctx, directory, model)
    const manifest = manifestText === null ? { packageName: model.namespace, launcherActivity: null } : parseAndroidManifest(manifestText, model.namespace)
    parsedModules.push({ path, id: JSON.stringify(['android-module', projectPath, gradlePath]), gradlePath, type: model.application !== model.library ? model.application ? 'application' : 'library' : 'unknown', buildFile, sourceSets: sources, manifestFiles: sources.flatMap((set) => set.manifests).slice(0, 32), gradleFiles: [buildFile, ...['gradle.properties'].map((file) => childPath(directory, file)).filter((file) => checkedPath(ctx, file, 'file') !== null)], notes, model, manifest })
  }
  for (const message of settings.notes) note(ctx.notes, message)
  if (!parsedModules.length) return null
  const wrapperFile = childPath(projectPath, 'gradle/wrapper/gradle-wrapper.properties')
  const wrapperText = readText(ctx, wrapperFile)
  const gradleFiles = [settingsFile, ...(rootBuildFile ? [rootBuildFile] : []), ...['gradle.properties', 'gradle/libs.versions.toml', 'gradle/wrapper/gradle-wrapper.properties'].map((file) => childPath(projectPath, file)).filter((file) => checkedPath(ctx, file, 'file') !== null)]
  const notes = [...ctx.notes]
  note(notes, 'Passive Android metadata only. Custom plugins, included builds and dynamic settings are not evaluated; this is not Gradle sync.')
  return { path: projectPath, id: JSON.stringify(['android-project', projectPath]), name: parseRootProjectName(settingsText) ?? (basename(projectPath || ctx.root).slice(0, 200) || 'Android'), metadata: 'static', notes, gradleFiles: [...new Set(gradleFiles)], modules: parsedModules, wrapper: { present: ['gradlew.bat', 'gradlew'].some((file) => checkedPath(ctx, childPath(projectPath, file), 'file') !== null), version: wrapperText === null ? null : parseGradleWrapperProperties(wrapperText) } }
}
export function readAndroidProject(root: string, projectPath: string): AndroidProject | null {
  const ctx = scan(root)
  return ctx === null ? null : readProject(ctx, projectPath)
}
export function discoverAndroidProjects(root: string, max = LIMIT.projects): string[] {
  const ctx = scan(root); if (ctx === null) return []
  const found: string[] = []; const limit = Math.max(0, Math.min(LIMIT.projects, Number.isFinite(max) ? Math.floor(max) : LIMIT.projects))
  const walk = (path: string, depth: number): void => {
    if (found.length >= limit || depth > 4 || ctx.entries >= LIMIT.totalEntries || ctx.bytes >= LIMIT.totalBytes) return
    const entries = directoryEntries(ctx, path)
    if (entries.some((entry) => entry.isFile() && ['settings.gradle', 'settings.gradle.kts'].includes(entry.name)) && readProject(ctx, path) !== null) found.push(path)
    for (const entry of entries) {
      if (found.length >= limit || ctx.entries >= LIMIT.totalEntries) return
      if (!entry.isDirectory() || entry.isSymbolicLink() || SKIP_DIRS.has(entry.name.toLowerCase()) || entry.name.startsWith('cmake-build-')) continue
      // directoryEntries checks every ancestor before opening the folder.
      if (depth >= 4 || ['.local', '.cache', '.venv', '.next', '.turbo'].includes(entry.name.toLowerCase())) continue
      walk(childPath(path, entry.name), depth + 1)
    }
  }
  walk('', 0); return found.sort((a, b) => a.localeCompare(b))
}
/** One mapper shared by Android status and the existing DevelopmentModel/Explorer. */
export function summarizeAndroidProject(project: AndroidProject): AndroidProjectSummary {
  return { path: project.path, id: project.id, name: project.name, metadata: 'static', notes: [...project.notes], gradleFiles: [...project.gradleFiles], wrapper: project.wrapper, modules: project.modules.map((module) => ({ path: module.path, id: module.id, gradlePath: module.gradlePath, type: module.type, buildFile: module.buildFile, agpVersion: module.model.agpVersion, sourceSets: module.sourceSets.map((set) => ({ ...set })), manifestFiles: [...module.manifestFiles], gradleFiles: [...module.gradleFiles], variantState: module.model.variantState, variantCandidates: [...module.model.variantCandidates], notes: [...module.notes], applicationId: module.model.applicationId, namespace: module.model.namespace, minSdk: module.model.minSdk, compileSdk: module.model.compileSdk, targetSdk: module.model.targetSdk, kotlin: module.model.kotlin, variants: [...module.model.variants], launcherActivity: module.manifest.launcherActivity })) }
}

/** Newest built APK for one variant; unsigned output is reported, not hidden. */
export function resolveAndroidApk(input: {
  readonly workspaceRoot: string
  readonly project: string
  readonly module: string
  readonly variant: string
}): AndroidApkResolution {
  const project = normalizeRelative(input.project)
  const module = normalizeRelative(input.module)
  const variant = input.variant.trim()
  if (project === null || module === null || !/^[A-Za-z][A-Za-z0-9]{0,40}$/u.test(variant)) {
    return { ok: false, code: 'E-ANDROID-INVALID', message: 'The project, module or variant is not a valid workspace-relative Android target.' }
  }
  const outputDirectory = join(absoluteFrom(input.workspaceRoot, project), ...module.split('/'), 'build', 'outputs', 'apk', variant)
  let entries: import('node:fs').Dirent[]
  try {
    entries = readdirSync(outputDirectory, { withFileTypes: true })
  } catch {
    return {
      ok: false,
      code: 'E-ANDROID-NO-APK',
      message: `No ${variant} APK exists at ${toPosix(relative(input.workspaceRoot, outputDirectory))}. Build the variant first.`
    }
  }
  const apks = entries
    .filter((entry) => entry.isFile() && entry.name.toLowerCase().endsWith('.apk') && !entry.isSymbolicLink() && !/androidTest/iu.test(entry.name))
    .map((entry) => {
      const absolute = join(outputDirectory, entry.name)
      return { absolute, name: entry.name, mtime: statSync(absolute).mtimeMs, bytes: statSync(absolute).size }
    })
    .sort((left, right) => right.mtime - left.mtime)
  if (apks.length === 0) {
    return { ok: false, code: 'E-ANDROID-NO-APK', message: `The ${variant} output folder exists but contains no APK.` }
  }
  const signed = apks.filter((entry) => !/-unsigned\.apk$/iu.test(entry.name))
  const chosen = signed[0] ?? apks[0]
  if (chosen === undefined) return { ok: false, code: 'E-ANDROID-NO-APK', message: 'No APK could be selected.' }
  return {
    ok: true,
    apk: toPosix(relative(input.workspaceRoot, chosen.absolute)),
    bytes: chosen.bytes,
    unsigned: /-unsigned\.apk$/iu.test(chosen.name)
  }
}
