/**
 * .NET SDK resolution and restore-state facts.
 *
 * This is deliberately a resolver, not a compiler. It reads the installed SDK
 * list printed by the selected `dotnet` host, the nearest safe global.json,
 * and the project's local restore artifacts. It never runs MSBuild, restores a
 * package, or contacts a feed. An ancestor global.json outside the workspace is
 * detected (metadata only) and refused, not silently ignored by the preflight.
 *
 * Selection rules: https://learn.microsoft.com/en-us/dotnet/core/tools/global-json
 * Pinned host implementation (exact_match_preferred / is_better_match / preview):
 * https://github.com/dotnet/runtime/blob/v9.0.7/src/native/corehost/fxr/sdk_resolver.cpp
 * Unsupported configuration is refused instead of approximated.
 */

import { closeSync, constants, fstatSync, lstatSync, openSync, readSync, realpathSync, type Stats } from 'node:fs'
import { dirname, isAbsolute, join, relative, resolve } from 'node:path'

export const DOTNET_ROLL_FORWARD = [
  'patch', 'feature', 'minor', 'major',
  'latestPatch', 'latestFeature', 'latestMinor', 'latestMajor',
  'disable'
] as const
export type DotnetRollForward = (typeof DOTNET_ROLL_FORWARD)[number]

export type DotnetSdkState =
  | 'sdk-ready'
  | 'runtime-only'
  | 'launcher-missing'
  | 'global-json-sdk-missing'
  | 'global-json-invalid'
  | 'sdk-version-invalid'

export interface DotnetSdkInstallation {
  readonly version: string
  readonly path: string
}

export interface DotnetGlobalJson {
  readonly file: string
  readonly version: string
  readonly rollForward: DotnetRollForward
  readonly allowPrerelease: boolean
}

export interface DotnetSdkResolution {
  readonly state: DotnetSdkState
  readonly reason: string
  readonly buildReady: boolean
  readonly runReady: boolean
  readonly launcherVersion: string | null
  readonly installedSdks: readonly DotnetSdkInstallation[]
  readonly selectedSdk: DotnetSdkInstallation | null
  readonly selectedBy: 'global-json' | 'latest-installed' | 'none'
  readonly requestedVersion: string | null
  readonly globalJson: DotnetGlobalJson | null
  readonly notes: readonly string[]
}

interface VersionParts {
  readonly raw: string
  readonly major: number
  readonly minor: number
  readonly patch: number
  readonly prerelease: string | null
}

const SDK_LINE = /^\s*(\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?)\s*\[([^\]]+)\]\s*$/u
const VERSION = /^(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?$/u
const MAX_GLOBAL_JSON_BYTES = 128 * 1024
const MAX_PATH_SEGMENTS = 64
const posix = (value: string): string => value.replace(/\\/gu, '/')
const pathKey = (value: string): string => process.platform === 'win32' ? value.toLowerCase() : value
const within = (root: string, path: string): boolean => {
  const value = relative(root, path)
  return value !== '..' && !value.startsWith('../') && !value.startsWith('..\\') && !isAbsolute(value)
}
class UnsafeMetadataError extends Error {}
const refuse = (message: string): never => { throw new UnsafeMetadataError(message) }
const safeReason = (error: unknown): string => error instanceof UnsafeMetadataError ? error.message : 'Metadata could not be inspected safely.'
const absent = (error: unknown): boolean => (error as NodeJS.ErrnoException).code === 'ENOENT'

function metadataRoot(workspaceRoot: string): string {
  const root = resolve(workspaceRoot)
  if (root.length > 4096) return refuse('The workspace path exceeds the metadata lookup limit.')
  if (pathKey(realpathSync(root)) !== pathKey(root) || lstatSync(root).isSymbolicLink() || !lstatSync(root).isDirectory()) {
    return refuse('The workspace root is not a canonical directory; symbolic links/junctions are not followed.')
  }
  return root
}

function projectPath(project: string): string {
  if (posix(project).startsWith('/') || /^[A-Za-z]:/u.test(project)) return refuse('The project path is not workspace-relative.')
  const normalized = posix(project).replace(/^\.\//u, '').replace(/\/+$/u, '')
  const segments = normalized === '' ? [] : normalized.split('/')
  if (normalized.length > 1024 || segments.length > MAX_PATH_SEGMENTS ||
      /[\x00-\x1f\x7f<>:"|?*]/u.test(normalized) || normalized.startsWith('/') ||
      segments.some((part) => !part || part === '..' || part === '.' || /[. ]$/u.test(part) || /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/iu.test(part))) {
    return refuse('The project path is not a supported workspace-relative path.')
  }
  return normalized
}

interface CheckedMetadata { readonly absolute: string; readonly stat: Stats }
/** Check each parent even when the final file is missing. Never follow a link. */
function checkedMetadata(root: string, path: string, kind: 'file' | 'directory'): CheckedMetadata | null {
  const absolute = resolve(root, path)
  if (!within(root, absolute)) return refuse('Metadata is outside the workspace.')
  const segments = posix(relative(root, absolute)).split('/').filter(Boolean)
  if (segments.length > MAX_PATH_SEGMENTS + 2) return refuse('Metadata path depth exceeds the lookup limit.')
  let current = root
  let stat = lstatSync(root)
  if (stat.isSymbolicLink() || !stat.isDirectory() || pathKey(realpathSync(root)) !== pathKey(root)) {
    return refuse('The workspace root changed or is a symbolic link/junction.')
  }
  for (let index = 0; index < segments.length; index += 1) {
    current = join(current, segments[index]!)
    try { stat = lstatSync(current) } catch (error) {
      if (absent(error)) return null
      throw error
    }
    if (stat.isSymbolicLink()) return refuse('Metadata contains a symbolic link/junction; it was not followed.')
    if (pathKey(realpathSync(current)) !== pathKey(current) || !within(root, realpathSync(current))) {
      return refuse('Metadata no longer resolves to its canonical workspace path.')
    }
    if (index < segments.length - 1 && !stat.isDirectory()) return refuse('A metadata ancestor is not a directory.')
  }
  if (kind === 'file' ? !stat.isFile() : !stat.isDirectory()) return refuse(`Metadata is not a regular ${kind}.`)
  if (kind === 'file' && stat.nlink > 1) return refuse('Hard-linked metadata is not supported.')
  return { absolute: current, stat }
}
const sameFile = (left: Stats, right: Stats): boolean => left.dev === right.dev && left.ino === right.ino &&
  left.size === right.size && left.mtimeMs === right.mtimeMs && left.ctimeMs === right.ctimeMs && left.nlink === right.nlink

/** Fixed-size descriptor read; reject link/swap/growth races and never echo content. */
function readMetadata(root: string, path: string): string | null {
  const checked = checkedMetadata(root, path, 'file')
  if (checked === null) return null
  if (checked.stat.size > MAX_GLOBAL_JSON_BYTES) return refuse('Metadata exceeds the 128 KiB bounded-file limit.')
  let fd: number | undefined
  try {
    fd = openSync(checked.absolute, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0))
    const before = fstatSync(fd)
    const current = checkedMetadata(root, path, 'file')
    if (!before.isFile() || !sameFile(before, checked.stat) || current === null || !sameFile(current.stat, before)) {
      return refuse('Metadata changed while opening; it was not read.')
    }
    const bytes = Buffer.alloc(before.size)
    let offset = 0
    while (offset < bytes.length) {
      const count = readSync(fd, bytes, offset, bytes.length - offset, null)
      if (count === 0) break
      offset += count
    }
    const after = fstatSync(fd)
    const finalPath = checkedMetadata(root, path, 'file')
    if (offset !== bytes.length || !sameFile(before, after) || finalPath === null || !sameFile(before, finalPath.stat)) {
      return refuse('Metadata changed while reading; its contents were discarded.')
    }
    try { return new TextDecoder('utf-8', { fatal: true }).decode(bytes) } catch { return refuse('Metadata must be valid UTF-8 text.') }
  } finally {
    if (fd !== undefined) closeSync(fd)
  }
}

/** Above the boundary inspect names only, never read an external global.json. */
function refuseExternalGlobalJson(root: string): void {
  let directory = dirname(root)
  if (directory === root) return
  for (let depth = 0; depth < MAX_PATH_SEGMENTS; depth += 1) {
    try {
      lstatSync(join(directory, 'global.json'))
      return refuse('An ancestor global.json outside the workspace would affect dotnet SDK selection. Open the containing workspace or explicitly configure an in-workspace global.json; external contents were not read.')
    } catch (error) {
      if (!absent(error)) throw error
    }
    const parent = dirname(directory)
    if (parent === directory) return
    directory = parent
  }
  refuse('The ancestor global.json lookup exceeds its bounded depth; SDK selection is unresolved.')
}

export function parseSdkInstallations(text: string): DotnetSdkInstallation[] {
  const installations: DotnetSdkInstallation[] = []
  for (const line of text.split(/\r?\n/u)) {
    const match = SDK_LINE.exec(line)
    if (match?.[1] === undefined || match[2] === undefined) continue
    const version = match[1]
    const path = match[2].trim()
    if (path.length === 0 || path.length > 1_024) continue
    if (installations.some((entry) => entry.version === version && entry.path === path)) continue
    installations.push({ version, path })
  }
  return installations
}

export function parseDotnetVersion(value: string): VersionParts | null {
  if (value.length > 128) return null
  const match = VERSION.exec(value.trim())
  if (match === null) return null
  const major = Number(match[1])
  const minor = Number(match[2])
  const patch = Number(match[3])
  if (![major, minor, patch].every((part) => Number.isSafeInteger(part) && part >= 0 && part <= 0xffff_ffff) ||
      [match[1], match[2], match[3]].some((part) => part !== undefined && part.length > 1 && part.startsWith('0'))) return null
  const prerelease = match[4] ?? null
  if (prerelease !== null && prerelease.split('.').some((part) => !part || (/^\d+$/u.test(part) && part.length > 1 && part.startsWith('0')))) return null
  return { raw: match[0], major, minor, patch, prerelease }
}

const compareVersions = (left: VersionParts, right: VersionParts): number => {
  if (left.major !== right.major) return left.major - right.major
  if (left.minor !== right.minor) return left.minor - right.minor
  if (left.patch !== right.patch) return left.patch - right.patch
  if (left.prerelease === right.prerelease) return 0
  if (left.prerelease === null) return 1
  if (right.prerelease === null) return -1
  // SemVer identifiers use numeric/ASCII ordering, not locale collation.
  const a = left.prerelease.split('.')
  const b = right.prerelease.split('.')
  for (let index = 0; index < Math.max(a.length, b.length); index += 1) {
    const x = a[index]; const y = b[index]
    if (x === undefined) return -1
    if (y === undefined) return 1
    if (x === y) continue
    const numericX = /^\d+$/u.test(x); const numericY = /^\d+$/u.test(y)
    if (numericX && numericY && x.length !== y.length) return x.length - y.length
    if (numericX !== numericY) return numericX ? -1 : 1
    return x < y ? -1 : 1
  }
  return 0
}

const featureBand = (version: VersionParts): number => Math.floor(version.patch / 100) * 100

/** Strict, bounded subset. Unknown fields/duplicate keys are refused, not ignored. */
export function parseGlobalJson(text: string, file: string): { value: DotnetGlobalJson | null; error: string | null } {
  const error = (message: string) => ({ value: null, error: `${file} ${message}` })
  if (Buffer.byteLength(text, 'utf8') > MAX_GLOBAL_JSON_BYTES) return error('exceeds the 128 KiB bounded-file limit.')
  let raw: unknown
  try { raw = JSON.parse(text.replace(/^\uFEFF/u, '')) } catch { return error('is not valid JSON within the supported subset; comments and trailing commas are currently unsupported.') }
  // JSON.parse keeps the last duplicate property; hostfxr's parser can use the
  // first. Refuse ambiguity instead of reporting a selection the host won't use.
  const objects: Array<Set<string> | null> = []
  const tokens = /"(?:\\.|[^"\\])*"|[{}[\]]/gu
  for (const token of text.matchAll(tokens)) {
    const value = token[0]
    if (value === '{') objects.push(new Set())
    else if (value === '[') objects.push(null)
    else if (value === '}' || value === ']') objects.pop()
    else if (/^\s*:/u.test(text.slice(token.index + value.length))) {
      const keys = objects[objects.length - 1]
      const key = JSON.parse(value) as string
      if (keys?.has(key)) return error('contains duplicate properties, which are unsupported.')
      keys?.add(key)
    }
  }
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return error('is not a JSON object.')
  if (Object.keys(raw).some((key) => key !== 'sdk')) return error('contains unsupported top-level fields; only sdk is supported by this selection model.')
  const sdk = (raw as { sdk?: unknown }).sdk
  if (typeof sdk !== 'object' || sdk === null || Array.isArray(sdk)) return error('has no supported sdk object; versionless global.json selection is not implemented.')
  const record = sdk as Record<string, unknown>
  if (Object.keys(record).some((key) => !['version', 'rollForward', 'allowPrerelease'].includes(key))) {
    return error('contains unsupported sdk fields; only version, rollForward and allowPrerelease are supported (custom SDK paths are not resolved).')
  }
  const version = record['version']
  if (version === undefined || version === null) return error('uses versionless SDK selection, which is unsupported; no SDK is selected speculatively.')
  const parsedVersion = typeof version === 'string' ? parseDotnetVersion(version) : null
  if (typeof version !== 'string' || parsedVersion === null || version !== version.trim()) {
    return error('sdk.version is not a valid SDK version.')
  }
  const rawRoll = record['rollForward']
  const rollForward = rawRoll === undefined || rawRoll === null ? 'patch' :
    typeof rawRoll === 'string' ? DOTNET_ROLL_FORWARD.find((policy) => policy.toLowerCase() === rawRoll.toLowerCase()) : undefined
  if (rollForward === undefined) return error(`sdk.rollForward is not one of the supported values (${DOTNET_ROLL_FORWARD.join(', ')}).`)
  const rawPrerelease = record['allowPrerelease']
  if (rawPrerelease !== undefined && rawPrerelease !== null && typeof rawPrerelease !== 'boolean') return error('sdk.allowPrerelease must be a boolean.')
  return {
    // CLI defaults to true. hostfxr also overrides false when the request itself
    // is a preview (v9.0.7 sdk_resolver.cpp:174-177,349-352).
    value: { file: posix(file), version, rollForward, allowPrerelease: parsedVersion.prerelease !== null || rawPrerelease !== false },
    error: null
  }
}

export interface GlobalJsonLookup {
  readonly file: string | null
  readonly globalJson: DotnetGlobalJson | null
  readonly error: string | null
}

/**
 * .NET searches upward from the command's cwd. Read only safe workspace files;
 * if the host would reach an external ancestor config, refuse readiness instead.
 */
export function readGlobalJsonForProject(workspaceRoot: string, project: string): GlobalJsonLookup {
  let file: string | null = null
  try {
    const root = metadataRoot(workspaceRoot)
    const normalized = projectPath(project)
    const absolute = resolve(root, normalized)
    const isProject = normalized.toLowerCase().endsWith('.csproj')
    if (checkedMetadata(root, normalized, isProject ? 'file' : 'directory') === null) {
      return { file, globalJson: null, error: 'The project path does not exist; its SDK selection is unresolved.' }
    }
    let directory = isProject ? dirname(absolute) : absolute
    while (true) {
      const candidate = posix(relative(root, join(directory, 'global.json')))
      file = candidate
      const text = readMetadata(root, candidate)
      if (text !== null) {
        const parsed = parseGlobalJson(text, candidate)
        return { file: candidate, globalJson: parsed.value, error: parsed.error }
      }
      if (directory === root) break
      directory = dirname(directory)
    }
    file = null
    refuseExternalGlobalJson(root)
    return { file: null, globalJson: null, error: null }
  } catch (error) {
    return { file, globalJson: null, error: safeReason(error) }
  }
}

function selectCandidate(
  installed: readonly DotnetSdkInstallation[],
  requested: VersionParts,
  rollForward: DotnetRollForward,
  allowPrerelease: boolean
): DotnetSdkInstallation | null {
  const candidates = installed
    .map((entry) => ({ entry, parts: parseDotnetVersion(entry.version) }))
    .filter((value): value is { entry: DotnetSdkInstallation; parts: VersionParts } => value.parts !== null)
    .filter((value) => allowPrerelease || value.parts.prerelease === null)
  const eligible = (value: { parts: VersionParts }): boolean => compareVersions(value.parts, requested) >= 0
  let matches: typeof candidates = []
  switch (rollForward) {
    case 'disable':
      matches = candidates.filter((value) => compareVersions(value.parts, requested) === 0)
      break
    case 'patch':
    case 'latestPatch':
      matches = candidates.filter((value) =>
        eligible(value) && value.parts.major === requested.major && value.parts.minor === requested.minor &&
        featureBand(value.parts) === featureBand(requested))
      break
    case 'feature':
    case 'latestFeature':
      matches = candidates.filter((value) =>
        eligible(value) && value.parts.major === requested.major && value.parts.minor === requested.minor)
      break
    case 'minor':
    case 'latestMinor':
      matches = candidates.filter((value) => eligible(value) && value.parts.major === requested.major)
      break
    case 'major':
    case 'latestMajor':
      matches = candidates.filter(eligible)
      break
  }
  // hostfxr exact_match_preferred(): patch differs from latestPatch even when
  // a newer patch is installed. Non-latest feature/minor/major prefer the lowest
  // eligible major/minor/feature band, then the highest patch within that band.
  if (rollForward === 'patch' || rollForward === 'disable') {
    const exact = candidates.find((value) => compareVersions(value.parts, requested) === 0)
    if (exact !== undefined) return exact.entry
  }
  matches.sort((left, right) => {
    if (!rollForward.startsWith('latest')) {
      const band = left.parts.major - right.parts.major || left.parts.minor - right.parts.minor ||
        featureBand(left.parts) - featureBand(right.parts)
      if (band !== 0) return band
    }
    return compareVersions(right.parts, left.parts)
  })
  return matches[0]?.entry ?? null
}

export interface DotnetSdkInput {
  readonly workspaceRoot: string
  /** Workspace-relative .csproj path, or '' for the workspace root. */
  readonly project: string
  readonly launcherVersion: string | null
  readonly installedSdks: readonly DotnetSdkInstallation[]
  readonly runtimeCount: number
  readonly dotnetPath: string | null
}

export function resolveDotnetSdk(input: DotnetSdkInput): DotnetSdkResolution {
  const base = {
    launcherVersion: input.launcherVersion,
    installedSdks: input.installedSdks,
    selectedSdk: null,
    selectedBy: 'none' as const,
    requestedVersion: null,
    globalJson: null,
    notes: [] as string[]
  }
  if (input.dotnetPath === null) {
    return {
      ...base,
      state: 'launcher-missing',
      reason: 'No dotnet host was found in the composed PATH. Select an existing .NET installation in Environment; nothing is downloaded.',
      buildReady: false,
      runReady: false
    }
  }
  const lookup = readGlobalJsonForProject(input.workspaceRoot, input.project)
  if (lookup.error !== null) {
    return {
      ...base,
      state: 'global-json-invalid',
      reason: lookup.error,
      buildReady: false,
      runReady: input.runtimeCount > 0,
      requestedVersion: null,
      globalJson: null,
      notes: lookup.file === null ? [] : [`global.json: ${lookup.file}`]
    }
  }
  if (input.installedSdks.length === 0) {
    return {
      ...base,
      state: 'runtime-only',
      reason: input.runtimeCount > 0
        ? `The .NET host/runtime${input.launcherVersion === null ? '' : ` ${input.launcherVersion}`} is installed, but no SDK was reported by --list-sdks. Runtime-only installations cannot compile projects.`
        : 'The dotnet host is present, but no SDK or runtime was reported. Install a compatible .NET SDK before building.',
      buildReady: false,
      runReady: input.runtimeCount > 0,
      globalJson: lookup.globalJson,
      requestedVersion: lookup.globalJson?.version ?? null
    }
  }
  let selected: DotnetSdkInstallation | null
  let selectedBy: 'global-json' | 'latest-installed'
  let requested: string | null = null
  if (lookup.globalJson !== null) {
    const parsed = parseDotnetVersion(lookup.globalJson.version)
    if (parsed === null) {
      return {
        ...base,
        state: 'sdk-version-invalid',
        reason: `global.json requests "${lookup.globalJson.version}", which is not a valid SDK version.`,
        buildReady: false,
        runReady: input.runtimeCount > 0,
        globalJson: lookup.globalJson,
        requestedVersion: lookup.globalJson.version
      }
    }
    requested = lookup.globalJson.version
    selected = selectCandidate(input.installedSdks, parsed, lookup.globalJson.rollForward, lookup.globalJson.allowPrerelease)
    selectedBy = 'global-json'
    if (selected === null) {
      return {
        ...base,
        state: 'global-json-sdk-missing',
        reason: `global.json requests SDK ${lookup.globalJson.version} with rollForward=${lookup.globalJson.rollForward}${lookup.globalJson.allowPrerelease ? ' (prerelease allowed)' : ''}, but no matching SDK is installed. SXCLAW does not override the project's SDK constraint.`,
        buildReady: false,
        runReady: input.runtimeCount > 0,
        globalJson: lookup.globalJson,
        requestedVersion: requested,
        notes: [input.installedSdks.map((entry) => entry.version).join(', ')]
      }
    }
  } else {
    const sorted = [...input.installedSdks]
      .map((entry) => ({ entry, parts: parseDotnetVersion(entry.version) }))
      .filter((value): value is { entry: DotnetSdkInstallation; parts: VersionParts } => value.parts !== null)
      .sort((left, right) => compareVersions(right.parts, left.parts))
    selected = sorted[0]?.entry ?? null
    selectedBy = 'latest-installed'
    if (selected === null) {
      return {
        ...base,
        state: 'sdk-version-invalid',
        reason: 'The installed SDK list contains no valid version.',
        buildReady: false,
        runReady: input.runtimeCount > 0
      }
    }
  }
  return {
    ...base,
    state: 'sdk-ready',
    reason: `SDK ${selected.version} is selected${lookup.globalJson === null ? ' as the latest installed SDK' : ` by ${lookup.globalJson.file} (${lookup.globalJson.rollForward})`}.`,
    buildReady: true,
    runReady: input.runtimeCount > 0,
    selectedSdk: selected,
    selectedBy,
    requestedVersion: requested,
    globalJson: lookup.globalJson
  }
}

export interface DotnetRestoreState {
  readonly assetsPresent: boolean
  readonly assetsPath: string | null
  readonly lockFilePresent: boolean
  readonly workspaceNugetConfig: string | null
  readonly localSourceCount: number
  readonly remoteSourceCount: number
  readonly state: 'assets-present' | 'restore-required'
  readonly notes: readonly string[]
}

/** Count only literal packageSources entries, never credential/config <add> tags. */
function nugetSourceCounts(text: string): { local: number; remote: number } {
  if (/<!DOCTYPE|<!ENTITY/iu.test(text)) return refuse('NuGet.config DTD/entity declarations are unsupported; sources were not counted.')
  const clean = text.replace(/<!--[\s\S]*?-->/gu, '')
  const sources = new Map<string, 'local' | 'remote'>()
  for (const section of clean.matchAll(/<packageSources\s*>([\s\S]*?)<\/packageSources\s*>/gu)) {
    const body = section[1] ?? ''
    const entries = /<(add|remove|clear)\b((?:[^<>"']|"[^"]*"|'[^']*')*)\/\s*>/gu
    let offset = 0
    for (const entry of body.matchAll(entries)) {
      if (body.slice(offset, entry.index).trim()) return refuse('NuGet.config has unsupported packageSources syntax; sources were not counted.')
      offset = entry.index + entry[0].length
      const attributes = new Map<string, string>()
      const raw = entry[2] ?? ''
      const attribute = /([A-Za-z_][A-Za-z0-9_.:-]*)\s*=\s*(?:"([^"]*)"|'([^']*)')/gu
      let end = 0
      for (const match of raw.matchAll(attribute)) {
        if (raw.slice(end, match.index).trim() || attributes.has(match[1]!)) return refuse('NuGet.config has unsupported source attributes; sources were not counted.')
        end = match.index + match[0].length
        attributes.set(match[1]!, (match[2] ?? match[3] ?? '').replace(/&(amp|lt|gt|quot|apos);/gu, (_all, entity: string) => ({ amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" })[entity]!))
      }
      if (raw.slice(end).trim()) return refuse('NuGet.config has unsupported source attributes; sources were not counted.')
      if (entry[1] === 'clear') { sources.clear(); continue }
      const key = attributes.get('key')
      if (!key) return refuse('NuGet.config has a source without a literal key; sources were not counted.')
      if (entry[1] === 'remove') { sources.delete(key); continue }
      const value = attributes.get('value')
      if (!value || /&#|%[^%]+%|\$\(/u.test(value)) return refuse('NuGet.config has unsupported source expressions; sources were not counted.')
      sources.set(key, /^https?:\/\//iu.test(value) ? 'remote' : 'local')
    }
    if (body.slice(offset).trim()) return refuse('NuGet.config has unsupported packageSources syntax; sources were not counted.')
  }
  return { local: [...sources.values()].filter((value) => value === 'local').length, remote: [...sources.values()].filter((value) => value === 'remote').length }
}

/** Bounded local restore facts. Feed URLs, source names and credentials never leave this function. */
export function readDotnetRestoreState(workspaceRoot: string, project: string, packageCount = 0): DotnetRestoreState {
  const notes: string[] = []
  const empty: DotnetRestoreState = {
    assetsPresent: false, assetsPath: null, lockFilePresent: false, workspaceNugetConfig: null,
    localSourceCount: 0, remoteSourceCount: 0, state: 'restore-required', notes
  }
  try {
    const root = metadataRoot(workspaceRoot)
    const normalized = projectPath(project)
    if (!normalized.toLowerCase().endsWith('.csproj') || checkedMetadata(root, normalized, 'file') === null) {
      return { ...empty, notes: ['A safe existing workspace-relative .csproj is required for restore metadata.'] }
    }
    const directory = dirname(normalized)
    const assets = posix(join(directory, 'obj', 'project.assets.json'))
    const lockFile = posix(join(directory, 'packages.lock.json'))
    const config = posix(join(directory, 'NuGet.config'))
    const present = (path: string): boolean => {
      try { return checkedMetadata(root, path, 'file') !== null } catch (error) { notes.push(safeReason(error)); return false }
    }
    const assetsPresent = present(assets)
    const lockFilePresent = present(lockFile)
    let workspaceNugetConfig: string | null = null
    let counts = { local: 0, remote: 0 }
    try {
      const text = readMetadata(root, config)
      if (text !== null) {
        workspaceNugetConfig = config
        counts = nugetSourceCounts(text)
      }
    } catch (error) { notes.push(`NuGet.config: ${safeReason(error)}`) }
    notes.push('Only project-local NuGet.config packageSources are counted; ancestor/user/global feeds are not evaluated. Restore may use other sources.')
    if (packageCount > 0 && !assetsPresent) notes.push(`${packageCount} declared package reference${packageCount === 1 ? '' : 's'} require restore assets.`)
    if (!assetsPresent) notes.push('No safe regular obj/project.assets.json exists. Build/test are refused until an explicit restore creates it.')
    if (counts.remote > 0) notes.push(`${counts.remote} project-local NuGet source${counts.remote === 1 ? '' : 's'} may require network access; no restore is started automatically.`)
    return {
      assetsPresent, assetsPath: assetsPresent ? assets : null, lockFilePresent, workspaceNugetConfig,
      localSourceCount: counts.local, remoteSourceCount: counts.remote,
      state: assetsPresent ? 'assets-present' : 'restore-required', notes
    }
  } catch (error) { return { ...empty, notes: [safeReason(error)] } }
}
