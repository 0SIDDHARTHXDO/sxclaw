import { createHash } from 'node:crypto'
import { closeSync, constants, fstatSync, lstatSync, openSync, opendirSync, readSync, realpathSync, statSync, type BigIntStats } from 'node:fs'
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path'
import { TextDecoder } from 'node:util'
import type { DevelopmentPreferences } from '@openassist/shared-contracts'
import { cmakeBuildDirectory, readCmakeFileModel } from './cmake-file-api'

/** Fixed per-read budgets, including aggregates (not just per-command limits). */
export const COMPILATION_DATABASE_LIMITS = Object.freeze({
  maxBytes: 8 * 1024 * 1024,
  maxEntries: 5_000,
  maxPathBytes: 4_096,
  maxCommandBytes: 64 * 1024,
  maxArgumentBytes: 16 * 1024,
  maxArgumentsPerEntry: 2_048,
  maxEntryBytes: 128 * 1024,
  maxTotalArguments: 100_000,
  maxTotalStringBytes: 4 * 1024 * 1024,
  maxNotes: 16,
  maxAncestorDirectories: 64,
  maxMetadataDirectoryEntries: 256,
  maxMetadataReferenceReads: 128,
  maxMetadataBytes: 8 * 1024 * 1024,
  maxMetadataFileBytes: 4 * 1024 * 1024,
  maxManifestBytes: 512 * 1024
})

export type CompilationDatabaseErrorCode = 'E-COMPDB-MISSING' | 'E-COMPDB-PATH' | 'E-COMPDB-INVALID' | 'E-COMPDB-TOO-LARGE' | 'E-COMPDB-LIMIT' | 'E-COMPDB-STALE'
export class CompilationDatabaseError extends Error {
  constructor(readonly code: CompilationDatabaseErrorCode, message: string) { super(message); this.name = 'CompilationDatabaseError' }
}
export interface CompilationDatabaseEntry {
  /** Canonical workspace-relative path, using forward slashes. */
  file: string
  /** Canonical absolute working directory. */
  directory: string
  /** Exact argv, including empty arguments; never synthesized from command. */
  arguments: string[] | null
  /** Opaque original string. No POSIX or Windows command-line splitting. */
  command: string | null
  /** Only the recorded argv[0] (possibly a wrapper), NOT a verified compiler. */
  compiler: string | null
  /** Exact optional output field, not inferred from flags; need not exist. */
  output: string | null
}
export interface CompilationDatabaseRecord {
  /** Canonical workspace-relative database file. */
  path: string
  /** Canonical absolute directory containing that database. */
  directory: string
  /** SHA-256 of bytes, file identity, and resolved paths; reread to check freshness. */
  fingerprint: string
  entries: CompilationDatabaseEntry[]
  notes: string[]
  /** Only a validated prefix was retained; the remainder is NOT certified safe. */
  truncated: boolean
}
export type CompilationDatabasePreferences = Pick<DevelopmentPreferences, 'generator' | 'configuration'> & {
  /** Resolved CMake-preset build directory (workspace-relative); legacy path when absent. */
  readonly buildDirectory?: string
}
export type CppCompilationDatabaseStatus = 'ready' | 'missing' | 'invalid' | 'unsupported-generator' | 'no-matching-entry' | 'ambiguous'
export interface CppCompilationDatabaseChoice {
  status: CppCompilationDatabaseStatus
  /** Canonical workspace-relative CMake source directory; '' means root. */
  project: string | null
  /** Canonical absolute selected build directory, when known. */
  buildDirectory: string | null
  generator: string | null
  configuration: CompilationDatabasePreferences['configuration'] | null
  database: CompilationDatabaseRecord | null
  /** Non-null only for a ready, unique source-specific match. */
  entry: CompilationDatabaseEntry | null
  /** Binds database, project metadata, selected preferences, and requested source. */
  fingerprint: string | null
  notes: string[]
}

const limits = COMPILATION_DATABASE_LIMITS
function fail(code: CompilationDatabaseErrorCode, message: string): never { throw new CompilationDatabaseError(code, message) }
const record = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value)
const posix = (value: string): string => value.split(sep).join('/')
const key = (value: string): string => process.platform === 'win32' ? value.toLowerCase() : value
const samePath = (a: string, b: string): boolean => key(a) === key(b)
const within = (root: string, path: string): boolean => {
  const rel = relative(root, path)
  return !isAbsolute(rel) && rel !== '..' && !rel.startsWith(`..${sep}`)
}
const byteLength = (value: string): number => Buffer.byteLength(value, 'utf8')
const notesOf = (notes: readonly string[]): string[] => [...new Set(notes.map((note) => note.replace(/[\u0000-\u001f\u007f-\u009f]/gu, ' ').slice(0, 512)))].slice(0, limits.maxNotes)
const pathControls = /[\u0000-\u001f\u007f-\u009f]/u
// Tabs and shell metacharacters are metadata, not execution authorization. NUL,
// line breaks, and other control characters are outside this reader's subset.
const commandControls = /[\u0000-\u0008\u000a-\u001f\u007f-\u009f]/u
function pathText(value: unknown, label: string): asserts value is string {
  if (typeof value !== 'string' || value.trim().length === 0 || byteLength(value) > limits.maxPathBytes || pathControls.test(value)) fail('E-COMPDB-PATH', `${label} is not a bounded, safe path.`)
  if (/^(?:[\\/]{2}[?.][\\/]|\\\?\?\\)/u.test(value) || (process.platform !== 'win32' && value.includes('\\')) || (/^[A-Za-z]:/u.test(value) && (process.platform !== 'win32' || !/^[A-Za-z]:[\\/]/u.test(value)))) fail('E-COMPDB-PATH', `${label} uses a device namespace or a drive-relative/foreign path.`)
  if (process.platform === 'win32') {
    if (/^[\\/]/u.test(value) && !/^[\\/]{2}[^\\/]+[\\/][^\\/]+/u.test(value)) fail('E-COMPDB-PATH', `${label} is relative to an implicit Windows drive.`)
    const withoutDrive = value.replace(/^[A-Za-z]:/u, '')
    for (const part of withoutDrive.split(/[\\/]/u)) {
      if (part === '' || part === '.' || part === '..') continue
      if (/[<>:"|?*]/u.test(part) || /[. ]$/u.test(part) || /^(?:con|prn|aux|nul|conin\$|conout\$|com[1-9¹²³]|lpt[1-9¹²³])(?:\.|$)/iu.test(part)) fail('E-COMPDB-PATH', `${label} contains a Windows device, alternate stream, or ambiguous component.`)
    }
  }
}
function optionalStat(path: string): BigIntStats | undefined {
  try { return lstatSync(path, { bigint: true, throwIfNoEntry: false }) }
  catch { return fail('E-COMPDB-PATH', 'A workspace path could not be inspected safely.') }
}
function workspaceDirectory(root: string): string {
  pathText(root, 'Workspace root')
  if (!isAbsolute(root)) fail('E-COMPDB-PATH', 'Workspace root must be absolute.')
  try {
    const canonical = realpathSync.native(root)
    pathText(canonical, 'Canonical workspace root')
    if (!statSync(canonical).isDirectory()) fail('E-COMPDB-PATH', 'Workspace root is not a directory.')
    return canonical
  } catch (error) {
    if (error instanceof CompilationDatabaseError) throw error
    return fail('E-COMPDB-PATH', 'Workspace root is missing or unreadable.')
  }
}
/** Missing outputs/build directories are checked through their nearest existing
 * ancestor. lstat, rather than existsSync, prevents dangling links looking absent. */
function confinedPath(root: string, base: string, value: unknown, kind: 'file' | 'directory', label: string, allowMissing = false, missingCode: CompilationDatabaseErrorCode = 'E-COMPDB-PATH'): string {
  pathText(value, label)
  const absolute = resolve(base, value)
  if (!within(root, absolute)) fail('E-COMPDB-PATH', `${label} leaves the workspace lexically.`)
  let existing = absolute
  for (let depth = 0; depth <= 128; depth++) {
    const info = optionalStat(existing)
    if (info !== undefined) {
      let canonical: string; let target: BigIntStats
      try { canonical = realpathSync.native(existing); target = statSync(canonical, { bigint: true }) }
      catch { return fail('E-COMPDB-PATH', `${label} has a dangling link or is unreadable.`) }
      pathText(canonical, label)
      if (!within(root, canonical)) fail('E-COMPDB-PATH', `${label} resolves outside the workspace through a symlink or junction.`)
      if (existing === absolute) {
        if (kind === 'file' ? !target.isFile() : !target.isDirectory()) fail('E-COMPDB-INVALID', `${label} is not a regular ${kind}.`)
        return canonical
      }
      if (!target.isDirectory()) fail('E-COMPDB-PATH', `${label} has a non-directory ancestor.`)
      const missing = resolve(canonical, relative(existing, absolute))
      pathText(missing, label)
      if (!within(root, missing)) fail('E-COMPDB-PATH', `${label} leaves the workspace through an ancestor.`)
      return missing
    }
    if (!allowMissing) fail(missingCode, `${label} does not exist.`)
    const parent = dirname(existing)
    if (parent === existing || !within(root, parent)) break
    existing = parent
  }
  return fail('E-COMPDB-LIMIT', `${label} exceeds the missing-path ancestor budget.`)
}

interface FileSnapshot { path: string; requestedPath: string; bytes: Buffer; identity: string; fingerprint: string }
const identity = (info: BigIntStats): string => [info.dev, info.ino, info.size, info.mtimeNs, info.ctimeNs].join(':')
function assertCurrent(root: string, snapshot: FileSnapshot): void {
  try {
    const current = confinedPath(root, root, snapshot.requestedPath, 'file', 'Previously read metadata')
    if (!samePath(current, snapshot.path) || identity(statSync(current, { bigint: true })) !== snapshot.identity) fail('E-COMPDB-STALE', 'Metadata changed while it was being read; reread before using it.')
  } catch (error) {
    if (error instanceof CompilationDatabaseError && error.code === 'E-COMPDB-STALE') throw error
    fail('E-COMPDB-STALE', 'Metadata disappeared or changed its path while it was being read.')
  }
}
/** Descriptor-sized reads cannot grow past the byte cap, even during a rewrite.
 * No readFileSync on an unbounded file, writes, tool probes, or child processes. */
function readSnapshot(root: string, value: string, maxBytes: number, label: string): FileSnapshot {
  const path = confinedPath(root, root, value, 'file', label, false, 'E-COMPDB-MISSING')
  const beforeOpen = statSync(path, { bigint: true })
  if (beforeOpen.size > BigInt(maxBytes)) fail('E-COMPDB-TOO-LARGE', `${label} exceeds its byte budget (${maxBytes}).`)
  let descriptor: number | undefined
  try {
    const flags = constants.O_RDONLY | (process.platform === 'win32' ? 0 : constants.O_NOFOLLOW | constants.O_NONBLOCK)
    descriptor = openSync(path, flags)
    const before = fstatSync(descriptor, { bigint: true })
    if (!before.isFile()) fail('E-COMPDB-INVALID', `${label} is not a regular file.`)
    if (before.size > BigInt(maxBytes)) fail('E-COMPDB-TOO-LARGE', `${label} exceeds its byte budget (${maxBytes}).`)
    if (identity(before) !== identity(beforeOpen)) fail('E-COMPDB-STALE', `${label} changed before it could be read.`)
    const buffer = Buffer.alloc(Number(before.size) + 1)
    let length = 0
    while (length < buffer.length) {
      const count = readSync(descriptor, buffer, length, buffer.length - length, length)
      if (count === 0) break
      length += count
    }
    if (length !== Number(before.size) || identity(before) !== identity(fstatSync(descriptor, { bigint: true }))) fail('E-COMPDB-STALE', `${label} changed during the bounded read.`)
    const bytes = buffer.subarray(0, length)
    const stamp = identity(before)
    const fingerprint = createHash('sha256').update(JSON.stringify(['compdb-file-v1', key(path), stamp])).update(bytes).digest('hex')
    const snapshot = { path, requestedPath: resolve(root, value), bytes, identity: stamp, fingerprint }
    assertCurrent(root, snapshot)
    return snapshot
  } catch (error) {
    if (error instanceof CompilationDatabaseError) throw error
    return fail('E-COMPDB-INVALID', `${label} could not be read as a bounded regular file.`)
  } finally { if (descriptor !== undefined) closeSync(descriptor) }
}
function utf8(bytes: Buffer, label: string): string {
  try { return new TextDecoder('utf-8', { fatal: true }).decode(bytes) }
  catch { return fail('E-COMPDB-INVALID', `${label} is not valid UTF-8.`) }
}
function commandText(value: unknown, maxBytes: number, label: string, allowEmpty = false): asserts value is string {
  if (typeof value !== 'string' || (!allowEmpty && value.trim().length === 0) || byteLength(value) > maxBytes || commandControls.test(value)) fail('E-COMPDB-INVALID', `${label} is not bounded command/argument text.`)
}

/** Passive syntax/metadata reader, NOT clangd acceptance or permission to execute.
 * Fatal document/inspected-entry errors throw. Entry/aggregate caps instead return
 * an explicit prefix with truncated=true. Consumers MUST NOT certify uniqueness
 * from a prefix. Relative file/output paths use the entry's absolute directory.
 * Existing files/directories must stay in the workspace; outputs may be absent.
 * Reparse points are checked before/after reads; this is not an OS-level sandbox
 * against a concurrently hostile filesystem. Every invocation reads fresh bytes. */
export function readCompilationDatabase(workspaceRoot: string, databasePath: string): CompilationDatabaseRecord {
  const root = workspaceDirectory(workspaceRoot)
  const snapshot = readSnapshot(root, databasePath, limits.maxBytes, 'Compilation database')
  let values: unknown
  try { values = JSON.parse(utf8(snapshot.bytes, 'Compilation database')) }
  catch (error) {
    if (error instanceof CompilationDatabaseError) throw error
    return fail('E-COMPDB-INVALID', 'Compilation database is malformed JSON.')
  }
  if (!Array.isArray(values)) fail('E-COMPDB-INVALID', 'Compilation database must be a JSON array.')
  const entries: CompilationDatabaseEntry[] = []; const notes: string[] = []
  let truncated = false; let totalStrings = 0; let totalArguments = 0
  const hash = createHash('sha256').update(JSON.stringify(['compdb-v1', key(root), snapshot.fingerprint]))
  // Cache only within this read, then recheck each unique path. This keeps common
  // working directories/duplicate source rows from multiplying filesystem work.
  const paths = new Map<string, { base: string; raw: string; kind: 'file' | 'directory'; missing: boolean; canonical: string }>()
  const entryPath = (base: string, raw: unknown, kind: 'file' | 'directory', label: string, missing = false): string => {
    pathText(raw, label)
    const cacheKey = JSON.stringify([base, raw, kind, missing])
    const cached = paths.get(cacheKey)
    if (cached !== undefined) return cached.canonical
    const canonical = confinedPath(root, base, raw, kind, label, missing)
    paths.set(cacheKey, { base, raw, kind, missing, canonical })
    return canonical
  }
  for (let index = 0; index < Math.min(values.length, limits.maxEntries); index++) {
    const value: unknown = values[index]; const label = `Compilation entry ${index + 1}`
    if (!record(value)) fail('E-COMPDB-INVALID', `${label} must be an object.`)
    pathText(value.directory, `${label} directory`)
    if (!isAbsolute(value.directory)) fail('E-COMPDB-PATH', `${label} directory must be absolute; no working directory is guessed.`)
    const directory = entryPath(root, value.directory, 'directory', `${label} directory`)
    const file = posix(relative(root, entryPath(directory, value.file, 'file', `${label} source`)))
    let argv: string[] | null = null; let command: string | null = null; let output: string | null = null; let outputPath: string | null = null
    if (Object.hasOwn(value, 'arguments')) {
      if (!Array.isArray(value.arguments) || value.arguments.length === 0 || value.arguments.length > limits.maxArgumentsPerEntry) fail('E-COMPDB-INVALID', `${label} arguments must be a nonempty, bounded array.`)
      argv = []
      for (const argument of value.arguments) {
        commandText(argument, limits.maxArgumentBytes, `${label} argument`, argv.length > 0)
        argv.push(argument)
      }
    }
    if (Object.hasOwn(value, 'command')) { commandText(value.command, limits.maxCommandBytes, `${label} command`); command = value.command }
    if (argv === null && command === null) fail('E-COMPDB-INVALID', `${label} has neither arguments nor command.`)
    if (Object.hasOwn(value, 'output')) {
      pathText(value.output, `${label} output`)
      output = value.output
      outputPath = entryPath(directory, output, 'file', `${label} output`, true)
    }
    const compiler = argv?.[0] ?? null
    const stringBytes = [file, directory, command, compiler, output, ...(argv ?? [])].reduce<number>((sum, item) => sum + (item === null ? 0 : byteLength(item)), 0)
    if (stringBytes > limits.maxEntryBytes) fail('E-COMPDB-INVALID', `${label} exceeds the total per-entry string budget.`)
    if (totalArguments + (argv?.length ?? 0) > limits.maxTotalArguments || totalStrings + stringBytes > limits.maxTotalStringBytes) {
      truncated = true
      notes.push(`Aggregate retention budget reached (${limits.maxTotalArguments} arguments / ${limits.maxTotalStringBytes} string bytes). Remaining entries are not validated; this prefix cannot establish a unique command.`)
      break
    }
    totalArguments += argv?.length ?? 0; totalStrings += stringBytes
    entries.push({ file, directory, arguments: argv, command, compiler, output })
    hash.update(JSON.stringify([file, key(directory), outputPath === null ? null : key(outputPath)]))
  }
  if (values.length > limits.maxEntries) {
    truncated = true
    notes.push(`Entry limit ${limits.maxEntries} reached (${values.length} records in the file). Unretained entries are not validated; this prefix cannot establish a unique command.`)
  }
  if (entries.some((entry) => entry.command !== null)) notes.push('Command strings are preserved verbatim without splitting, execution, or compiler inference; arguments[0], when present, is only recorded metadata.')
  for (const path of paths.values()) {
    try {
      if (!samePath(path.canonical, confinedPath(root, path.base, path.raw, path.kind, 'Entry path recheck', path.missing))) fail('E-COMPDB-STALE', 'An entry path changed while the database was being read.')
    } catch { fail('E-COMPDB-STALE', 'An entry path changed or disappeared while the database was being read.') }
  }
  assertCurrent(root, snapshot)
  return { path: posix(relative(root, snapshot.path)), directory: dirname(snapshot.path), fingerprint: hash.digest('hex'), entries, notes: notesOf(notes), truncated }
}

function unsafeSemanticInput(entry: CompilationDatabaseEntry): string | null {
  const values = [...(entry.arguments ?? []), ...(entry.command === null ? [] : [entry.command])]
  // This is deliberately a conservative deny scan, NOT a shell/Windows argv
  // parser. False positives (e.g. '@' in a macro) remain invalid, never rewritten.
  // Strip quoting/escaping only in the scan to catch split/escaped flag spelling.
  const unsafeFlag = /(?:^|\s|\/clang:)--?(?:f(?:plugin|pass-plugin|module-file|module-map-file|prebuilt-module-path|modules-cache-path|modules-user-build-path)|(?:i?vfs(?:overlay|statcache))|load|plugin|add-plugin|xclang|xpreprocessor|wrapper|specs|config|include-pch|include-pth|cc1)/iu
  for (const value of values) {
    if (value.includes('@')) return 'Response-file/@ syntax is not accepted for semantic-server consumption; indirect arguments are not inspected.'
    const scan = value.replace(/["'\\]/gu, '')
    if (unsafeFlag.test(scan) || /(?:^|\s)\/(?:analyze:plugin|analyze:ruleset|reference|headerunit|ifcsearchdir)(?::|\s|$)/iu.test(scan)) return 'Plugin-loading, compiler configuration, VFS overlay, or indirect compiler-input flags are not accepted for semantic-server consumption.'
  }
  if (entry.command !== null && /[&|;<>`$%^]/u.test(entry.command)) return 'Shell operators/expansion in a command-only string are not accepted by the conservative semantic-input scan; no shell parsing is attempted.'
  return null
}

const emptyChoice = (): CppCompilationDatabaseChoice => ({ status: 'missing', project: null, buildDirectory: null, generator: null, configuration: null, database: null, entry: null, fingerprint: null, notes: [] })
const problemNote = (error: unknown): string => error instanceof Error ? `${'code' in error && typeof error.code === 'string' ? error.code + ': ' : ''}${error.message}` : 'CMake compilation metadata could not be validated.'
function validatePreferences(preferences: CompilationDatabasePreferences): void {
  if (!record(preferences) || !['auto', 'Ninja', 'Ninja Multi-Config', 'Visual Studio 17 2022'].includes(preferences.generator) || !['Debug', 'Release'].includes(preferences.configuration)) fail('E-COMPDB-INVALID', 'CMake generator/configuration preferences are invalid.')
}
function cacheValue(cache: string, name: string, type: string): string | null {
  const matches = cache.matchAll(new RegExp(`^${name}:${type}=([^\\r\\n]*)`, 'gmu'))
  const first = matches.next()
  if (first.done) return null
  if (!matches.next().done) fail('E-COMPDB-INVALID', 'CMake cache repeats an ownership/configuration field.')
  return first.value[1]?.trim() ?? null
}
const supportedGenerator = (generator: string): boolean => ['Ninja', 'Ninja Multi-Config', 'Unix Makefiles', 'NMake Makefiles', 'NMake Makefiles JOM', 'MinGW Makefiles', 'MSYS Makefiles', 'Borland Makefiles', 'Watcom WMake'].includes(generator)

/** Preflight the existing File API's aggregate input, rather than trusting its
 * per-file cap alone. No directory walk outside the one selected build. */
function boundedReplies(root: string, build: string, snapshots: FileSnapshot[]): { directory: string; identity: string } | null {
  const reply = confinedPath(root, build, '.cmake/api/v1/reply', 'directory', 'CMake reply directory', true)
  if (!within(build, reply)) fail('E-COMPDB-PATH', 'CMake replies belong to a different build directory.')
  if (optionalStat(reply) === undefined) return null
  const stamp = identity(statSync(reply, { bigint: true }))
  let totalBytes = snapshots.reduce((sum, snapshot) => sum + snapshot.bytes.length, 0); let count = 0
  const replyFiles = new Map<string, FileSnapshot>()
  const indexes: string[] = []
  const directory = opendirSync(reply)
  try {
    for (let item = directory.readSync(); item !== null; item = directory.readSync()) {
      if (++count > limits.maxMetadataDirectoryEntries) fail('E-COMPDB-LIMIT', 'CMake reply directory exceeds the aggregate entry budget.')
      if (!item.name.endsWith('.json')) continue
      const requested = join(reply, item.name)
      const path = confinedPath(root, reply, item.name, 'file', 'CMake reply file')
      if (!within(build, path)) fail('E-COMPDB-PATH', 'A CMake reply resolves to a different build directory.')
      const snapshot = readSnapshot(root, requested, Math.min(limits.maxMetadataFileBytes, limits.maxMetadataBytes - totalBytes), 'CMake reply file')
      totalBytes += snapshot.bytes.length; snapshots.push(snapshot); replyFiles.set(item.name, snapshot)
      if (/^index-[A-Za-z0-9_.-]+\.json$/u.test(item.name)) indexes.push(item.name)
    }
  } finally { directory.closeSync() }
  // The existing File API can reference one large reply many times. Bound the
  // projected reference fan-out too, not merely the sum of unique file sizes.
  let referenceBytes = snapshots[1]!.bytes.length; let referenceReads = 0
  const parsed = new Map<string, Record<string, unknown>>()
  const reference = (name: unknown): Record<string, unknown> => {
    if (typeof name !== 'string' || name.length > 200 || !/^[A-Za-z0-9_.-]+\.json$/u.test(name)) fail('E-COMPDB-INVALID', 'CMake reply contains an unsafe JSON file reference.')
    const snapshot = replyFiles.get(name)
    if (snapshot === undefined) fail('E-COMPDB-INVALID', 'CMake reply references a missing or uninspected JSON file.')
    referenceBytes += snapshot.bytes.length; referenceReads++
    if (referenceBytes > limits.maxMetadataBytes || referenceReads > limits.maxMetadataReferenceReads) fail('E-COMPDB-LIMIT', 'CMake File API reference fan-out exceeds its aggregate read budget.')
    const cached = parsed.get(name)
    if (cached !== undefined) return cached
    let value: unknown
    try { value = JSON.parse(utf8(snapshot.bytes, 'CMake reply')) } catch { return fail('E-COMPDB-INVALID', 'CMake reply is not valid JSON/UTF-8.') }
    if (!record(value)) fail('E-COMPDB-INVALID', 'CMake reply is not a JSON object.')
    parsed.set(name, value)
    return value
  }
  const newest = indexes.sort().at(-1)
  if (newest !== undefined) {
    const index = reference(newest)
    const objects = Array.isArray(index.objects) ? index.objects.filter(record) : []
    const code = objects.find((item) => item.kind === 'codemodel' && record(item.version) && item.version.major === 2)
    if (code !== undefined) {
      const model = reference(code.jsonFile)
      for (const configuration of (Array.isArray(model.configurations) ? model.configurations.filter(record) : []).slice(0, 16)) {
        for (const target of (Array.isArray(configuration.targets) ? configuration.targets.filter(record) : []).slice(0, 100)) reference(target.jsonFile)
      }
    }
  }
  return { directory: reply, identity: stamp }
}

/** Explicit known-owner lookup. Only cmakeBuildDirectory(project,prefs) is used;
 * never root compile_commands.json, sibling configurations, or a PATH compiler.
 * With no sourceFile, ready describes a complete database, not source uniqueness.
 * Multi-config databases with several active configurations are ambiguous: the
 * standard format has no configuration field, and we do not infer one from flags.
 * ready also requires the conservative semantic-input scan; the consumer must
 * still disable clangd config (--enable-config=false) and omit --query-driver.
 * Fingerprints/mtime detect changes, not complete CMake dependency freshness. */
export function compilerDbForCmake(workspaceRoot: string, project: string, preferences: CompilationDatabasePreferences, sourceFile?: string): CppCompilationDatabaseChoice {
  const result = emptyChoice()
  const finish = (status: CppCompilationDatabaseStatus, note: string): CppCompilationDatabaseChoice => ({ ...result, status, notes: notesOf([note, ...result.notes]) })
  try {
    validatePreferences(preferences)
    result.configuration = preferences.configuration
    const root = workspaceDirectory(workspaceRoot)
    const source = confinedPath(root, root, project || '.', 'directory', 'CMake project')
    result.project = posix(relative(root, source))
    const requestedSource = sourceFile === undefined ? null : posix(relative(root, confinedPath(root, root, sourceFile, 'file', 'Requested source')))
    const manifest = readSnapshot(root, join(source, 'CMakeLists.txt'), limits.maxManifestBytes, 'CMake project manifest')
    result.buildDirectory = confinedPath(root, root, preferences.buildDirectory ?? cmakeBuildDirectory(result.project, preferences), 'directory', 'Selected CMake build directory', true)
    if (preferences.generator.startsWith('Visual Studio')) {
      result.generator = preferences.generator
      return finish('unsupported-generator', 'Visual Studio generators do not export compile_commands.json. Select and explicitly configure a supported Ninja/Makefiles build; no command is synthesized.')
    }
    const build = result.buildDirectory
    const cache = readSnapshot(root, join(build, 'CMakeCache.txt'), limits.maxMetadataFileBytes, 'Selected CMake cache')
    if (!within(build, cache.path)) fail('E-COMPDB-PATH', 'CMake cache belongs to a different build directory.')
    const cacheText = utf8(cache.bytes, 'CMake cache')
    const generator = cacheValue(cacheText, 'CMAKE_GENERATOR', 'INTERNAL')
    result.generator = generator
    if (generator === null || generator.length > 120 || pathControls.test(generator)) fail('E-COMPDB-INVALID', 'CMake cache does not establish a bounded generator identity.')
    if (!supportedGenerator(generator)) return finish('unsupported-generator', `${generator.startsWith('Visual Studio') ? 'Visual Studio' : 'This'} generator does not support compilation database selection; existing command files are not treated as evidence for another generator.`)
    if (preferences.generator !== 'auto' && generator !== preferences.generator) fail('E-COMPDB-INVALID', 'CMake cache generator differs from the selected preferences; no other build directory is inherited.')
    const home = cacheValue(cacheText, 'CMAKE_HOME_DIRECTORY', 'INTERNAL')
    if (home === null || !isAbsolute(home) || !samePath(source, confinedPath(root, root, home, 'directory', 'CMake cache source'))) fail('E-COMPDB-INVALID', 'CMake cache does not prove ownership by this source project.')
    const types = cacheValue(cacheText, 'CMAKE_CONFIGURATION_TYPES', 'STRING')
    const buildType = cacheValue(cacheText, 'CMAKE_BUILD_TYPE', 'STRING')
    if (types !== null && types.length > 512) fail('E-COMPDB-INVALID', 'CMake configuration list is oversized.')
    const configurations = types ? types.split(';') : []
    if (generator === 'Ninja Multi-Config') {
      if (configurations.length === 0 || configurations.length > 16 || !configurations.includes(preferences.configuration)) fail('E-COMPDB-INVALID', 'The selected configuration is not established by this multi-config CMake cache.')
    } else if (buildType !== preferences.configuration || configurations.length > 0) fail('E-COMPDB-INVALID', 'The single-config CMake cache does not match the selected configuration. Configure that selection; a different database will not be inherited.')
    const snapshots = [manifest, cache]
    const reply = boundedReplies(root, build, snapshots)
    const model = readCmakeFileModel(root, result.project, preferences, preferences.buildDirectory)
    if (!model.configured || !samePath(model.source, source) || model.generator !== generator || !samePath(confinedPath(root, root, model.buildDirectory, 'directory', 'File API build directory'), build)) fail('E-COMPDB-STALE', 'CMake model changed or does not identify the selected source/build.')
    result.notes.push(...model.notes)
    const databasePath = confinedPath(root, build, 'compile_commands.json', 'file', 'Selected compilation database', false, 'E-COMPDB-MISSING')
    if (!samePath(dirname(databasePath), build)) fail('E-COMPDB-PATH', 'Compilation database resolves into a different build/configuration directory.')
    if (model.compileCommands === null || !samePath(resolve(root, model.compileCommands), databasePath)) fail('E-COMPDB-STALE', 'File API compilation database identity changed during selection.')
    const databaseStamp = identity(statSync(databasePath, { bigint: true }))
    const database = readCompilationDatabase(root, databasePath)
    result.database = database; result.notes.push(...database.notes)
    if (database.truncated) return finish('invalid', 'Compilation database is partial/truncated; a unique matching command cannot be certified.')
    for (const entry of database.entries) {
      const unsafe = unsafeSemanticInput(entry)
      if (unsafe !== null) fail('E-COMPDB-INVALID', unsafe)
      if (!within(build, entry.directory)) fail('E-COMPDB-PATH', 'A compilation entry uses a working directory from another build/configuration.')
      if (entry.output !== null && !within(build, confinedPath(root, entry.directory, entry.output, 'file', 'Compilation output', true))) fail('E-COMPDB-PATH', 'A compilation output belongs to another build/configuration.')
    }
    for (const snapshot of snapshots) assertCurrent(root, snapshot)
    if (identity(statSync(databasePath, { bigint: true })) !== databaseStamp || !samePath(confinedPath(root, build, 'compile_commands.json', 'file', 'Selected database recheck'), databasePath)) fail('E-COMPDB-STALE', 'Compilation database changed while its owning CMake model was being selected.')
    if (reply !== null && identity(statSync(reply.directory, { bigint: true })) !== reply.identity) fail('E-COMPDB-STALE', 'CMake reply directory changed during selection.')
    result.fingerprint = createHash('sha256').update(JSON.stringify(['cmake-compdb-selection-v1', key(root), result.project, key(build), preferences.generator, preferences.configuration, requestedSource, snapshots.map((snapshot) => [key(snapshot.path), snapshot.fingerprint]).sort(([a], [b]) => a!.localeCompare(b!)), database.fingerprint])).digest('hex')
    const matches = requestedSource === null ? [] : database.entries.filter((entry) => key(entry.file) === key(requestedSource))
    if (requestedSource !== null && matches.length === 0) return finish('no-matching-entry', 'The selected database has no exact entry for this existing workspace source. No header inference or fallback command is invented.')
    const regeneratedAfter = statSync(databasePath, { bigint: true }).mtimeNs
    if ([manifest, cache].some((snapshot) => statSync(snapshot.path, { bigint: true }).mtimeNs > regeneratedAfter)) fail('E-COMPDB-STALE', 'CMake project/cache metadata is newer than compile_commands.json; explicitly regenerate the selected database before using it.')
    if (configurations.length > 1) return finish('ambiguous', 'This Ninja Multi-Config database has several active configurations; command strings/flags are not parsed to guess which configuration owns an entry.')
    if (matches.length > 1) return finish('ambiguous', 'Several compilation entries match this source; no target, output, or command is chosen arbitrarily.')
    result.entry = matches[0] ?? null
    return finish('ready', requestedSource === null ? 'Complete passive compilation metadata; source-entry uniqueness was not requested. Compiler/clangd acceptance remains unverified.' : 'One exact owning compilation entry; passive metadata only, not compiler/clangd acceptance.')
  } catch (error) {
    return finish(error instanceof CompilationDatabaseError && error.code === 'E-COMPDB-MISSING' ? 'missing' : 'invalid', problemNote(error))
  }
}

/** Bounded nearest-manifest policy: stop at the first CMakeLists.txt, even if its
 * selected build is missing/invalid. A parent database is never silently inherited.
 * Shared sources/add_subdirectory projects needing a different known owner should
 * use compilerDbForCmake explicitly. No recursive project discovery is performed. */
export function chooseCppCompilationDatabase(workspaceRoot: string, sourceFile: string, options: { projectPreferences: (project: string) => CompilationDatabasePreferences }): CppCompilationDatabaseChoice {
  try {
    const root = workspaceDirectory(workspaceRoot)
    const source = confinedPath(root, root, sourceFile, 'file', 'Requested source')
    let directory = dirname(source)
    for (let depth = 0; depth < limits.maxAncestorDirectories; depth++) {
      if (optionalStat(join(directory, 'CMakeLists.txt')) !== undefined) {
        const project = posix(relative(root, directory))
        return compilerDbForCmake(root, project, options.projectPreferences(project), source)
      }
      if (samePath(directory, root)) return { ...emptyChoice(), notes: ['No ancestor CMake project exists within this workspace; root or unrelated compilation databases are not inherited.'] }
      directory = dirname(directory)
    }
    return { ...emptyChoice(), status: 'invalid', notes: ['Nearest CMake project search exceeded its ancestor budget; ownership is unknown.'] }
  } catch (error) { return { ...emptyChoice(), status: 'invalid', notes: notesOf([problemNote(error)]) } }
}
