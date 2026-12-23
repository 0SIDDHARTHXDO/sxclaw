/** Session X: passive planning only. Never invokes Gradle, Java, a wrapper or a downloader. */
import { createHash, randomUUID } from 'node:crypto'
import { mkdir, rename, rm, writeFile } from 'node:fs/promises'
import { ANDROID_SETUP_TUPLE, PORTABLE_TOOL_MANIFEST } from './project-setup-manifest'
import { createReadStream, existsSync, lstatSync, opendirSync, readFileSync, realpathSync, statSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, isAbsolute, join, parse, relative, resolve, sep } from 'node:path'
import { Unzip, UnzipInflate } from 'fflate'
import { discoverAndroidProjects, parseBuildToolsPin, readAndroidProject } from './android-project'
import { findAndroidSdkRoot, parseLocalPropertiesSdkDir, readJdkRelease } from './android-toolchain'
import { sanitiseEnv } from './process-utils'

export type AndroidGradleAction = 'build' | 'assemble' | 'test' | 'clean' | 'rebuild' | 'repackage' | 'lint' | 'bundle' | 'compose-preview'
export interface AndroidGradleBlocker { readonly code: string; readonly message: string }
export interface AndroidGradleIdentity {
  readonly projectId: string; readonly projectPath: string; readonly moduleId: string
  readonly modulePath: string; readonly gradlePath: string; readonly variant: string; readonly action: AndroidGradleAction
}
export interface AndroidGradlePlan {
  readonly ok: boolean; readonly ready: boolean; readonly argv: string[]; readonly cwd: string
  readonly env: Record<string, string>; readonly blockers: AndroidGradleBlocker[]; readonly notes: string[]
  readonly identity: AndroidGradleIdentity | null; readonly gradleVersion: string | null
  readonly agpVersion: string | null; readonly jdkMajor: number | null
  readonly distributionState: 'verified' | 'missing' | 'invalid'; readonly taskPreview: string
  /** Detect source/configuration changes while a managed action waits in the queue. */
  readonly metadataFingerprint: string
  readonly missingSdkPackages?: string[]
}
export interface AndroidGradleInput {
  readonly root: string; readonly project: string; readonly module: string; readonly variant: string
  readonly action: AndroidGradleAction; readonly env: NodeJS.ProcessEnv; readonly trusted: boolean
  readonly allowNetwork?: boolean
}

/** Versioned, conservative default tuples; newer/unknown combinations are UNRESOLVED, not certified. */
export const ANDROID_COMPATIBILITY_MATRIX = Object.freeze({
  revision: '2026-12-11',
  entries: [
    { agp: '7.4', gradle: '7.5', jdk: 11, maxJdk: 18, buildTools: '30.0.3', maxApi: 33, source: 'https://developer.android.com/build/releases/past-releases/agp-7-4-0-release-notes' },
    { agp: '8.2', gradle: '8.2', jdk: 17, maxJdk: 19, buildTools: '34.0.0', maxApi: 34, source: 'https://developer.android.com/build/releases/past-releases/agp-8-2-0-release-notes' },
    { agp: '8.3', gradle: '8.4', jdk: 17, maxJdk: 20, buildTools: '34.0.0', maxApi: 34, source: 'https://developer.android.com/build/releases/past-releases/agp-8-3-0-release-notes' },
    { agp: '8.4', gradle: '8.6', jdk: 17, maxJdk: 21, buildTools: '34.0.0', maxApi: 34, source: 'https://developer.android.com/build/releases/past-releases/agp-8-4-0-release-notes' },
    { agp: '8.5', gradle: '8.7', jdk: 17, maxJdk: 21, buildTools: '34.0.0', maxApi: 34, source: 'https://developer.android.com/build/releases/past-releases/agp-8-5-0-release-notes' },
    { agp: '8.6', gradle: '8.7', jdk: 17, maxJdk: 21, buildTools: '34.0.0', maxApi: 35, source: 'https://developer.android.com/build/releases/past-releases/agp-8-6-0-release-notes' },
    { agp: '8.7', gradle: '8.9', jdk: 17, maxJdk: 22, buildTools: '34.0.0', maxApi: 35, source: 'https://developer.android.com/build/releases/past-releases/agp-8-7-0-release-notes' },
    { agp: '8.8', gradle: '8.10.2', jdk: 17, maxJdk: 23, buildTools: '35.0.0', maxApi: 35, source: 'https://developer.android.com/build/releases/past-releases/agp-8-8-0-release-notes' },
    { agp: '8.9', gradle: '8.11.1', jdk: 17, maxJdk: 23, buildTools: '35.0.0', maxApi: 35, source: 'https://developer.android.com/build/releases/past-releases/agp-8-9-0-release-notes' },
    { agp: '8.10', gradle: '8.11.1', jdk: 17, maxJdk: 23, buildTools: '35.0.0', maxApi: 36, source: 'https://developer.android.com/build/releases/past-releases/agp-8-10-0-release-notes' },
    { agp: '8.11', gradle: '8.13', jdk: 17, maxJdk: 23, buildTools: '35.0.0', maxApi: 36, source: 'https://developer.android.com/build/releases/past-releases/agp-8-11-0-release-notes' },
    { agp: '8.12', gradle: '8.13', jdk: 17, maxJdk: 23, buildTools: '35.0.0', maxApi: 36, source: 'https://developer.android.com/build/releases/past-releases/agp-8-12-0-release-notes' },
    { agp: '8.13', gradle: '8.13', jdk: 17, maxJdk: 23, buildTools: '35.0.0', maxApi: 36, source: 'https://developer.android.com/build/releases/agp-8-13-0-release-notes' },
    { agp: '9.0', gradle: '9.1.0', jdk: 17, maxJdk: 25, buildTools: '36.0.0', maxApi: 36, source: 'https://developer.android.com/build/releases/agp-9-0-0-release-notes' },
    { agp: '9.1', gradle: '9.3.1', jdk: 17, maxJdk: 25, buildTools: '36.0.0', maxApi: 36, source: 'https://developer.android.com/build/releases/agp-9-1-0-release-notes' },
    { agp: '9.2', gradle: '9.4.1', jdk: 17, maxJdk: 26, buildTools: '36.0.0', maxApi: 37, source: 'https://developer.android.com/build/releases/agp-9-2-0-release-notes' }
  ],
  javaSource: 'https://docs.gradle.org/current/userguide/compatibility.html'
})
export function androidCompatibility(agp: string | null, gradle: string | null, jdk: number | null): {
  state: 'compatible' | 'incompatible' | 'unresolved'; message: string; buildTools: string | null; maxApi: number | null
} {
  const row = agp !== null && /^\d+\.\d+\.\d+$/u.test(agp)
    ? ANDROID_COMPATIBILITY_MATRIX.entries.find((entry) => agp.startsWith(`${entry.agp}.`)) : undefined
  if (!row) return { state: 'unresolved', message: 'AGP compatibility is unresolved; select a release covered by the versioned official matrix.', buildTools: null, maxApi: null }
  const facts = { buildTools: row.buildTools, maxApi: row.maxApi }
  // AGP declares a minimum Gradle; JVM execution support belongs to the selected Gradle.
  // Compare components numerically: 8.10.2 is newer than 8.9, unlike decimal numbers.
  const parts = gradle?.match(/^([789])\.(0|[1-9]\d?)(?:\.(0|[1-9]\d?))?$/u)
  const major = Number(parts?.[1])
  const minor = Number(parts?.[2])
  const patch = Number(parts?.[3] ?? 0)
  const [requiredMajor, requiredMinor, requiredPatch = 0] = row.gradle.split('.').map(Number)
  const covered = (major === 7 && minor === 5) || (major === 8 && minor >= 2 && minor <= 14) ||
    (major === 9 && minor >= 1 && minor <= 4)
  const supportedGradle = covered && major === requiredMajor &&
    (minor > requiredMinor! || (minor === requiredMinor && patch >= requiredPatch))
  const maxJdk = major === 7 ? 18 : major === 9 ? (minor >= 4 ? 26 : 25)
    : minor >= 14 ? 24 : minor >= 10 ? 23 : minor >= 8 ? 22 : minor >= 5 ? 21 : minor >= 3 ? 20 : 19
  if (jdk !== null && (jdk < row.jdk || (covered && jdk > maxJdk))) return { ...facts, state: 'incompatible', message: 'AGP ' + row.agp + ' with Gradle ' + (gradle ?? 'unknown') + ' requires JDK ' + row.jdk + '–' + (covered ? maxJdk : row.maxJdk) + '. Selected JDK is ' + jdk + '.' }
  if (!supportedGradle || jdk === null) return { ...facts, state: 'unresolved', message: `AGP ${row.agp} requires Gradle ${row.gradle} or later and JDK ${row.jdk} minimum. The selected Gradle/JVM combination is not covered by this matrix.` }
  return { ...facts, state: 'compatible', message: `AGP ${agp}, Gradle ${gradle}, JDK ${jdk} meet the documented version requirements (matrix ${ANDROID_COMPATIBILITY_MATRIX.revision}); project build acceptance is separate.` }
}

const fold = (value: string): string => process.platform === 'win32' ? value.toLowerCase() : value
const within = (root: string, path: string): boolean => {
  const rel = relative(root, path)
  return rel !== '..' && !rel.startsWith(`..${sep}`) && !isAbsolute(rel)
}
/** Reject links/junctions in EVERY ancestor (not merely the final path). No canonical escape. */
export function canonicalAndroidPath(path: string, kind: 'file' | 'directory', root?: string): string | null {
  try {
    if (!isAbsolute(path) || /[\x00-\x1f]/u.test(path)) return null
    const absolute = resolve(path)
    const base = parse(absolute).root
    let current = base
    for (const part of absolute.slice(base.length).split(sep).filter(Boolean)) {
      current = join(current, part)
      if (lstatSync(current).isSymbolicLink()) return null
    }
    const canonical = realpathSync(absolute)
    if (fold(canonical) !== fold(absolute) || (root !== undefined && !within(root, canonical))) return null
    const stat = statSync(canonical)
    return (kind === 'file' ? stat.isFile() : stat.isDirectory()) ? canonical : null
  } catch { return null }
}
function boundedText(path: string, root?: string): string | null {
  try {
    const safe = canonicalAndroidPath(path, 'file', root)
    if (safe === null || statSync(safe).size > 256 * 1024) return null
    return readFileSync(safe, 'utf8')
  } catch { return null }
}
/** Missing cache folders may be created by an explicit build, but never via linked ancestors. */
function safeNewDirectory(path: string): boolean {
  if (!isAbsolute(path)) return false
  let current = resolve(path)
  while (!existsSync(current)) {
    const parent = dirname(current)
    if (parent === current) return false
    current = parent
  }
  return canonicalAndroidPath(current, 'directory') !== null
}
function directoryEntries(path: string, max = 128): string[] {
  const safe = canonicalAndroidPath(path, 'directory')
  if (safe === null) return []
  const directory = opendirSync(safe)
  const names: string[] = []
  try {
    for (let entry = directory.readSync(); entry !== null; entry = directory.readSync()) {
      if (names.length >= max) throw new Error('Directory inspection limit exceeded.')
      names.push(entry.name)
    }
  } finally { directory.closeSync() }
  return names.sort()
}

export interface AndroidWrapperRepair {
  readonly projectRoot: string
  readonly previousSha256: string | null
  readonly content: string
}
/** This IDE executes a verified distribution directly: no generated JAR or wrapper
 *  script is needed, and repairing properties must never run `gradle wrapper`. */
export function planAndroidWrapperRepair(projectRoot: string): AndroidWrapperRepair {
  const root = canonicalAndroidPath(projectRoot, 'directory')
  if (root === null) throw new Error('Wrapper repair requires a canonical project root.')
  const path = join(root, 'gradle', 'wrapper', 'gradle-wrapper.properties')
  if (!safeNewDirectory(dirname(path))) throw new Error('Wrapper directory contains a link or unsafe ancestor.')
  const previous = boundedText(path, root)
  if (existsSync(path) && previous === null) throw new Error('Existing wrapper properties cannot be safely reviewed.')
  const previousWrapper = previous === null ? null : validateAndroidGradleWrapper(previous).wrapper
  if (previousWrapper !== null) return { projectRoot: root, previousSha256: createHash('sha256').update(previous!).digest('hex'), content: previous! }
  if (previous !== null && /distributionUrl\s*=/u.test(previous)) {
    const urlLine = /^\s*distributionUrl\s*=\s*(.+)$/mu.exec(previous)?.[1]?.replace(/\\:/gu, ':')
    const known = PORTABLE_TOOL_MANIFEST.find(entry => entry.tool === 'gradle' && entry.url === urlLine)
    if (!known) throw new Error('The existing Gradle distribution is not in the vetted manifest. Preserve it and review its exact publisher checksum; no version replacement was planned.')
    const existingChecksum = /^\s*distributionSha256Sum\s*=/mu.test(previous)
    const content = existingChecksum ? previous.replace(/^\s*distributionSha256Sum\s*=.*$/mu, `distributionSha256Sum=${known.sha256}`) : `${previous.trimEnd()}\ndistributionSha256Sum=${known.sha256}\n`
    if (validateAndroidGradleWrapper(content).wrapper === null) throw new Error('Custom wrapper properties require manual review; no unrelated property was overwritten.')
    return { projectRoot: root, previousSha256: createHash('sha256').update(previous).digest('hex'), content }
  }
  const distribution = PORTABLE_TOOL_MANIFEST.find((entry) => entry.id === `gradle-${ANDROID_SETUP_TUPLE.gradle}`)!
  return { projectRoot: root, previousSha256: previous === null ? null : createHash('sha256').update(previous).digest('hex'), content: [
    'distributionBase=GRADLE_USER_HOME', 'distributionPath=wrapper/dists',
    `distributionUrl=https\\://downloads.gradle.org/distributions/gradle-${ANDROID_SETUP_TUPLE.gradle}-bin.zip`,
    `distributionSha256Sum=${distribution.sha256}`, 'zipStoreBase=GRADLE_USER_HOME', 'zipStorePath=wrapper/dists', ''
  ].join('\n') }
}
export async function applyAndroidWrapperRepair(plan: AndroidWrapperRepair, assertApproved: () => Promise<void>, signal: AbortSignal): Promise<void> {
  await assertApproved(); signal.throwIfAborted()
  const current = planAndroidWrapperRepair(plan.projectRoot)
  if (current.previousSha256 !== plan.previousSha256 || current.content !== plan.content) throw new Error('Wrapper changed since review; approve a fresh repair plan.')
  if (plan.previousSha256 === createHash('sha256').update(plan.content).digest('hex')) return
  const path = join(plan.projectRoot, 'gradle', 'wrapper', 'gradle-wrapper.properties')
  await mkdir(dirname(path), { recursive: true })
  const stage = `${path}.setup-${randomUUID()}`
  const backup = `${path}.backup-${randomUUID()}`
  let backedUp = false
  let published = false
  try {
    await writeFile(stage, plan.content, { flag: 'wx' })
    await assertApproved(); signal.throwIfAborted()
    if (planAndroidWrapperRepair(plan.projectRoot).previousSha256 !== plan.previousSha256) throw new Error('Wrapper changed during repair; no overwrite performed.')
    if (plan.previousSha256 !== null) { await rename(path, backup); backedUp = true }
    await rename(stage, path); published = true
    await assertApproved(); signal.throwIfAborted()
    if (backedUp) await rm(backup)
  } catch (error) {
    if (published) await rm(path, { force: true })
    if (backedUp) await rename(backup, path)
    throw error
  } finally { await rm(stage, { force: true }) }
}

export interface AndroidGradleWrapper { readonly url: string; readonly version: string; readonly archiveName: string; readonly sha256: string }
export function validateAndroidGradleWrapper(text: string): { wrapper: AndroidGradleWrapper | null; blockers: AndroidGradleBlocker[] } {
  const fail = (message: string) => ({ wrapper: null, blockers: [{ code: 'E-ANDROID-GRADLE-WRAPPER', message }] })
  if (text.length > 64 * 1024 || /\u0000/u.test(text)) return fail('Wrapper properties exceed the supported bounds.')
  const properties = new Map<string, string>()
  for (const line of text.split(/\r?\n/u)) {
    if (/^\s*(?:[#!]|$)/u.test(line)) continue
    // Conservative Java-properties subset: duplicate keys and continuations are ambiguous.
    const match = /^\s*([A-Za-z][A-Za-z0-9]*)\s*=\s*(.*?)\s*$/u.exec(line)
    if (!match || properties.has(match[1]!) || /\\$/u.test(line)) return fail('Unsupported or duplicate wrapper property syntax.')
    properties.set(match[1]!, match[2]!.replace(/\\:/gu, ':'))
  }
  for (const [key, value] of properties) {
    const supported: Record<string, string | RegExp> = {
      distributionUrl: /^https:\/\//u, distributionSha256Sum: /^[0-9a-fA-F]{64}$/u,
      distributionBase: 'GRADLE_USER_HOME', distributionPath: 'wrapper/dists', zipStoreBase: 'GRADLE_USER_HOME', zipStorePath: 'wrapper/dists',
      networkTimeout: /^\d{1,8}$/u, validateDistributionUrl: 'true'
    }
    const expected = supported[key]
    if (expected === undefined || (typeof expected === 'string' ? value !== expected : !expected.test(value))) return fail(`Unsafe or unsupported wrapper property: ${key}.`)
  }
  const url = properties.get('distributionUrl') ?? ''
  const matched = /^https:\/\/(?:services|downloads)\.gradle\.org\/distributions\/(gradle-(\d+\.\d+(?:\.\d+)?)-(?:bin|all)\.zip)$/u.exec(url)
  if (!matched) return fail('Gradle distribution must use an exact official HTTPS services.gradle.org or downloads.gradle.org release URL (no credentials, query, fragment or redirect override).')
  const sha256 = properties.get('distributionSha256Sum')
  if (!sha256 || !/^[0-9a-fA-F]{64}$/u.test(sha256)) return fail('distributionSha256Sum is required; no wrapper bootstrap or checksum download is authorized.')
  return { wrapper: { url, archiveName: matched[1]!, version: matched[2]!, sha256: sha256.toLowerCase() }, blockers: [] }
}

const ARCHIVE_LIMIT = 768 * 1024 * 1024
const EXPANDED_LIMIT = 2 * 1024 * 1024 * 1024
async function digestFile(path: string, limit = ARCHIVE_LIMIT): Promise<string> {
  const hash = createHash('sha256')
  let bytes = 0
  for await (const chunk of createReadStream(path)) {
    bytes += chunk.length
    if (bytes > limit) throw new Error('Distribution exceeds bounded verification limits.')
    hash.update(chunk)
  }
  return hash.digest('hex')
}
type GradleFiles = ReadonlyMap<string, { readonly digest: string; readonly size: number }>
// Cache only immutable expected digests derived from a verified ZIP. Never
// cache a path, directory listing, trust decision or installation verdict.
const distributionIndexes = new Map<string, GradleFiles>()
async function distributionIndex(safeArchive: string, wrapper: AndroidGradleWrapper): Promise<GradleFiles> {
  const key = JSON.stringify([wrapper.version, wrapper.sha256])
  const cached = distributionIndexes.get(key)
  if (cached) return cached
  const expected = new Map<string, { digest: string; size: number }>()
  const seen = new Set<string>()
  let total = 0
  let archiveBytes = 0
  const archiveHash = createHash('sha256')
  const prefix = `gradle-${wrapper.version}/`
  const unzip = new Unzip((entry) => {
    if (!entry.name.startsWith(prefix)) throw new Error('Distribution archive has an unexpected root.')
    const name = entry.name.slice(prefix.length)
    if (!name || name.endsWith('/')) return
    if (seen.has(fold(name)) || seen.size >= 30_000 || name.split('/').some((part) => !/^[A-Za-z0-9_.@+ -]+$/u.test(part) || part === '.' || part === '..' || /[. ]$/u.test(part))) throw new Error('Distribution archive paths are unsafe, duplicated or excessive.')
    seen.add(fold(name))
    const hash = createHash('sha256')
    let size = 0
    entry.ondata = (error, data, final) => {
      if (error) throw error
      size += data.length
      total += data.length
      if (size > 128 * 1024 * 1024 || total > EXPANDED_LIMIT) throw new Error('Distribution expansion limit exceeded.')
      hash.update(data)
      if (final) expected.set(name, { digest: hash.digest('hex'), size })
    }
    entry.start()
  })
  unzip.register(UnzipInflate)
  for await (const chunk of createReadStream(safeArchive, { highWaterMark: 64 * 1024 })) {
    archiveBytes += chunk.length
    if (archiveBytes > ARCHIVE_LIMIT) throw new Error('Distribution changed or exceeds verification bounds.')
    archiveHash.update(chunk)
    unzip.push(chunk)
  }
  unzip.push(new Uint8Array(), true)
  if (archiveHash.digest('hex') !== wrapper.sha256) throw new Error('Distribution archive changed during verification.')
  if (expected.size !== seen.size) throw new Error('Distribution ZIP is incomplete.')
  for (const required of ['bin/gradle', 'bin/gradle.bat', 'LICENSE', 'NOTICE', `lib/gradle-launcher-${wrapper.version}.jar`, `lib/gradle-core-${wrapper.version}.jar`, `lib/gradle-core-api-${wrapper.version}.jar`]) {
    if (!expected.get(required)?.size) throw new Error(`Incomplete Gradle distribution: ${required}.`)
  }
  if (![...expected.keys()].some((name) => name.startsWith('lib/plugins/') && name.endsWith('.jar'))) throw new Error('Incomplete Gradle distribution: lib/plugins.')
  if (distributionIndexes.size >= 3) distributionIndexes.delete(distributionIndexes.keys().next().value!)
  distributionIndexes.set(key, expected)
  return expected
}

/** Rehash the retained archive and every extracted file even on a warm build. */
export async function verifyAndroidGradleDistribution(home: string, archive: string, wrapper: AndroidGradleWrapper): Promise<{ home: string; launcher: string }> {
  const safeHome = canonicalAndroidPath(home, 'directory')
  const safeArchive = canonicalAndroidPath(archive, 'file')
  if (safeHome === null || safeArchive === null) throw new Error('Distribution contains a link, junction, missing or noncanonical path.')
  if (statSync(safeArchive).size > ARCHIVE_LIMIT || await digestFile(safeArchive) !== wrapper.sha256) throw new Error('Retained Gradle distribution SHA-256 does not match the trusted wrapper checksum.')
  const expected = await distributionIndex(safeArchive, wrapper)
  // An extra jar or init script is as unsafe as an altered one.
  const actual = new Set<string>()
  let walkedEntries = 0
  const walk = (directory: string, depth: number): void => {
    if (depth > 32) throw new Error('Distribution depth limit exceeded.')
    for (const name of directoryEntries(directory, 30_000)) {
      if (++walkedEntries > 30_000) throw new Error('Distribution entry limit exceeded.')
      const path = join(directory, name)
      const info = lstatSync(path)
      if (info.isSymbolicLink()) throw new Error('Distribution links and junctions are refused.')
      if (info.isDirectory()) walk(path, depth + 1)
      else {
        const rel = relative(safeHome, path).split(sep).join('/')
        if (!expected.has(rel) || canonicalAndroidPath(path, 'file', safeHome) === null) throw new Error('Distribution contains unverified extra files.')
        actual.add(rel)
      }
      if (actual.size > 30_000) throw new Error('Distribution file limit exceeded.')
    }
  }
  walk(safeHome, 0)
  if (actual.size !== expected.size) throw new Error('Extracted Gradle distribution is incomplete.')
  const files = [...expected]
  for (let i = 0; i < files.length; i += 4) {
    await Promise.all(files.slice(i, i + 4).map(async ([name, entry]) => {
      const path = join(safeHome, ...name.split('/'))
      if (statSync(path).size !== entry.size || await digestFile(path, 128 * 1024 * 1024) !== entry.digest) throw new Error('Extracted Gradle distribution bytes do not match the retained verified archive.')
    }))
  }
  return { home: safeHome, launcher: join(safeHome, 'lib', `gradle-launcher-${wrapper.version}.jar`) }
}

export const ANDROID_GRADLE_OFFLINE_ARGS = Object.freeze(['--offline', '--no-daemon', '-Dorg.gradle.java.installations.auto-download=false', '-Pandroid.builder.sdkDownload=false'])
/** Caller owns trust, lifecycle, streaming and cancellation. Replan immediately before each managed launch. */
export async function planAndroidGradleExecution(input: AndroidGradleInput): Promise<AndroidGradlePlan> {
  const blockers: AndroidGradleBlocker[] = []
  const block = (code: string, message: string): void => { blockers.push({ code, message }) }
  const notes = ['Passive static planning only; no Gradle/JDK execution, dependency resolution, installation or license acceptance.', 'Offline flags prevent Gradle-managed downloads, not arbitrary network I/O in trusted build scripts. Local dependency completeness is only known after an explicitly requested build.']
  const env = sanitiseEnv(input.env)
  for (const key of ['JAVA_HOME', 'GRADLE_HOME', 'GRADLE_USER_HOME', 'ANDROID_HOME', 'ANDROID_SDK_ROOT', 'USERPROFILE', 'HOME']) {
    const aliases = Object.keys(env).filter((candidate) => candidate.toUpperCase() === key)
    if (aliases.length > 1 && new Set(aliases.map((candidate) => env[candidate])).size > 1) block('E-ANDROID-ENV', `Conflicting environment variable aliases for ${key}.`)
    const value = env[key] ?? (aliases[0] === undefined ? undefined : env[aliases[0]])
    for (const alias of aliases) if (alias !== key) delete env[alias]
    if (value !== undefined) env[key] = value
  }
  // Do not permit inherited JVM agents, flags or Gradle command-line injection.
  for (const key of Object.keys(env)) if (/^(?:JAVA_OPTS|GRADLE_OPTS|JAVA_TOOL_OPTIONS|JDK_JAVA_OPTIONS|_JAVA_OPTIONS|ORG_GRADLE_PROJECT_.*)$/iu.test(key)) delete env[key]
  let identity: AndroidGradleIdentity | null = null
  let gradleVersion: string | null = null
  let agpVersion: string | null = null
  let jdkMajor: number | null = null
  let distributionState: AndroidGradlePlan['distributionState'] = 'missing'
  let cwd = input.root
  let argv: string[] = []
  let taskPreview = ''
  const missingSdkPackages: string[] = []
  let metadataFingerprint = ''
  const result = (): AndroidGradlePlan => ({ ok: blockers.length === 0, ready: blockers.length === 0, argv: blockers.length === 0 ? argv : [], cwd, env, blockers, notes, identity, gradleVersion, agpVersion, jdkMajor, distributionState, taskPreview, metadataFingerprint,
    missingSdkPackages: blockers.some(b => ['E-ANDROID-SDK-CONFLICT','E-ANDROID-SDK-UNRESOLVED','E-ANDROID-BUILD-TOOLS-UNRESOLVED','E-ANDROID-PATH'].includes(b.code))
      ? [] : missingSdkPackages })
  if (input.trusted !== true) block('E-ANDROID-TRUST', 'Workspace trust is required before Android Gradle execution.')
  const root = canonicalAndroidPath(input.root, 'directory')
  if (root === null) { block('E-ANDROID-PATH', 'Workspace root is not a canonical directory without links/junctions.'); return result() }
  const path = input.project.startsWith('[')
    ? discoverAndroidProjects(root).find((candidate) => readAndroidProject(root, candidate)?.id === input.project) : input.project
  const project = path === undefined ? null : readAndroidProject(root, path)
  const module = project?.modules.find((candidate) => candidate.path === input.module || candidate.id === input.module)
  if (!project || !module) { block('E-ANDROID-TARGET', 'Select a currently detected Android project and module in this workspace.'); return result() }
  const safeCwd = canonicalAndroidPath(join(root, project.path), 'directory', root)
  if (safeCwd === null || canonicalAndroidPath(join(root, project.path, module.path), 'directory', safeCwd) === null) { block('E-ANDROID-PATH', 'Project/module directory escapes its canonical workspace or contains a link/junction.'); return result() }
  cwd = safeCwd
  identity = { projectId: project.id, projectPath: project.path, moduleId: module.id, modulePath: module.path, gradlePath: module.gradlePath, variant: input.variant, action: input.action }
  const validAction = ['build', 'assemble', 'test', 'clean', 'rebuild', 'repackage', 'lint', 'bundle', 'compose-preview'].includes(input.action)
  if (input.action === 'repackage' && module.type !== 'application') block('E-ANDROID-TASK', 'Select an application module to package an APK.')
  if (input.action === 'bundle' && module.type !== 'application') block('E-ANDROID-TASK', 'Select an Android application module to build an App Bundle.')
  if (!validAction || module.type === 'unknown' || !/^(?::[A-Za-z][A-Za-z0-9_-]*)*$|^:$/u.test(module.gradlePath)) block('E-ANDROID-TASK', 'Unsupported Android module or action; install/deploy and arbitrary tasks are not build actions.')
  if (!/^[A-Za-z][A-Za-z0-9]{0,40}$/u.test(input.variant) || module.model.variantState !== 'static' || !module.model.variants.includes(input.variant)) block('E-ANDROID-VARIANT', 'Variant is unresolved or not a supported static target of the selected module. Check the module and flavor declarations. Dynamic variants require evaluated AGP metadata.')
  const suffix = input.variant.charAt(0).toUpperCase() + input.variant.slice(1)
  const prefix = module.gradlePath === ':' ? ':' : `${module.gradlePath}:`
  if (input.action === 'compose-preview' && !canonicalAndroidPath(join(cwd, module.path, 'src/screenshotTest'), 'directory', cwd)) {
    block('E-ANDROID-COMPOSE', 'Set up Compose screenshot tests and add @PreviewTest functions to this module’s src/screenshotTest directory first.')
  }
  // Target only the application packaging task. Gradle still resolves the
  // variant's dependencies and runs all required compilation steps.
  const tasks = input.action === 'repackage' ? [prefix + 'package' + suffix, '--rerun', prefix + 'assemble' + suffix]
    : input.action === 'compose-preview' ? [prefix + 'validate' + suffix + 'ScreenshotTest']
    : (input.action === 'lint' || input.action === 'bundle') ? [prefix + input.action + suffix] : input.action === 'clean' ? [`${prefix}clean`] : input.action === 'test' ? [`${prefix}test${suffix}UnitTest`] : input.action === 'rebuild' ? [`${prefix}clean`, `${prefix}assemble${suffix}`] : [`${prefix}assemble${suffix}`]
  taskPreview = tasks.join(' ')
  const metadata = [...new Set([...project.gradleFiles, ...project.modules.flatMap((entry) => entry.gradleFiles), ...['local.properties', 'gradle/gradle-daemon-jvm.properties'].map((file) => join(project.path, file))])].sort()
  const fingerprint = createHash('sha256')
  for (const file of metadata) fingerprint.update(file).update('\0').update(boundedText(join(root, file), root) ?? '<absent-or-unsafe>').update('\0')
  metadataFingerprint = fingerprint.digest('hex')
  // Gradle daemon criteria may override JAVA_HOME and request another installation.
  if (existsSync(join(cwd, 'gradle/gradle-daemon-jvm.properties'))) block('E-ANDROID-JDK-UNRESOLVED', 'Project daemon JVM criteria require evaluated compatibility; implicit JVM selection is refused.')
  const properties = boundedText(join(cwd, 'gradle', 'wrapper', 'gradle-wrapper.properties'), cwd)
  const validation = properties === null ? { wrapper: null, blockers: [{ code: 'E-ANDROID-GRADLE-WRAPPER', message: 'Missing, oversized or unsafe gradle-wrapper.properties.' }] } : validateAndroidGradleWrapper(properties)
  blockers.push(...validation.blockers)
  const wrapper = validation.wrapper
  gradleVersion = wrapper?.version ?? null
  if (input.action === 'repackage' && !/^[89]\./u.test(gradleVersion ?? '')) {
    block('E-ANDROID-TASK', 'Use Rebuild for this Gradle version. Repackage requires a supported Gradle 8 or 9 distribution.')
  }
  agpVersion = module.model.agpVersion
  const javaHome = env.JAVA_HOME
  const jdk = javaHome ? readJdkRelease(javaHome) : null
  if (jdk === null) block('E-ANDROID-JDK', 'A canonical installed JDK with release metadata, native java and javac is required via JAVA_HOME. No PATH Java is executed.')
  else { jdkMajor = jdk.major; env.JAVA_HOME = jdk.home }
  const compatibility = androidCompatibility(agpVersion, gradleVersion, jdkMajor)
  if (compatibility.state !== 'compatible') block(compatibility.state === 'incompatible' ? 'E-ANDROID-COMPATIBILITY' : 'E-ANDROID-COMPATIBILITY-UNRESOLVED', compatibility.message)
  else notes.push(compatibility.message)
  const localPath = join(cwd, 'local.properties')
  const localProperties = boundedText(localPath, cwd)
  if (existsSync(localPath) && localProperties === null) block('E-ANDROID-PATH', 'local.properties is linked, unreadable or exceeds bounded metadata limits.')
  if (localProperties !== null) {
    const keys = new Set<string>()
    for (const line of localProperties.split(/\r?\n/u)) {
      if (/^\s*(?:[#!]|$)/u.test(line)) continue
      const property = /^\s*([A-Za-z0-9_.-]+)\s*=\s*(.*?)\s*$/u.exec(line)
      if (property === null || keys.has(property[1]!) || /\\$/u.test(line)) { block('E-ANDROID-SDK-UNRESOLVED', 'Ambiguous or unsupported local.properties syntax requires review before choosing the Gradle SDK.'); break }
      keys.add(property[1]!)
    }
  }
  const localSdk = localProperties === null ? null : parseLocalPropertiesSdkDir(localProperties)
  // Never let the older SDK finder read workspace metadata without bounds/confinement.
  const sdk = localSdk ?? findAndroidSdkRoot({ workspaceRoot: null, env, userHome: env.USERPROFILE ?? env.HOME ?? homedir() })
  const sdkRoot = sdk === null ? null : canonicalAndroidPath(sdk, 'directory')
  if (localSdk !== null && (sdkRoot === null || [env.ANDROID_HOME, env.ANDROID_SDK_ROOT].some((selected) => selected !== undefined && canonicalAndroidPath(selected, 'directory') !== sdkRoot))) block('E-ANDROID-SDK-CONFLICT', 'local.properties sdk.dir does not match the selected verified SDK; Gradle would use a different installation.')
  // Only use one complete literal statement. Do not evaluate Gradle code,
  // interpolate variables, or suggest an unrelated default for unknown pins.
  const buildText = boundedText(join(root, module.buildFile), root)
  let toolsVersion = compatibility.buildTools
  const literal = buildText === null ? null : parseBuildToolsPin(buildText)
  if (literal !== undefined) {
    const known = literal && ANDROID_COMPATIBILITY_MATRIX.entries.some(row => row.buildTools === literal)
    if (literal && known && toolsVersion && Number(literal.split('.')[0]) >= Number(toolsVersion.split('.')[0])) {
      toolsVersion = literal
      notes.push('Module requests Android Build Tools ' + literal + '.')
    } else {
      toolsVersion = null
      block('E-ANDROID-BUILD-TOOLS-UNRESOLVED', 'Check the buildToolsVersion declaration. Use one supported literal version at or above the plugin minimum, or review the evaluated Gradle configuration.')
    }
  }
  if (sdkRoot === null) block('E-ANDROID-SDK', 'A canonical Android SDK installation is required; no SDK package downloads or license acceptance are authorized.')
  else {
    env.ANDROID_HOME = sdkRoot; env.ANDROID_SDK_ROOT = sdkRoot
    const api = module.model.compileSdk
    if (api === null) block('E-ANDROID-SDK-UNRESOLVED', 'compileSdk is unresolved; review the Android project configuration.')
    else if (compatibility.maxApi !== null && api > compatibility.maxApi) block('E-ANDROID-SDK-UNRESOLVED', `AGP ${agpVersion} officially supports compileSdk up to ${compatibility.maxApi}, but this module requests ${api}. Review an AGP upgrade supporting API ${api}; SXCLAW will not silently lower the API or overwrite build files.`)
    else if (canonicalAndroidPath(join(sdkRoot, 'platforms', `android-${api}`, 'android.jar'), 'file', sdkRoot) === null) {
      block('E-ANDROID-PLATFORM', `Android platform android-${api} with android.jar is missing or unsafe.`)
      missingSdkPackages.push('platforms;android-' + api)
    }
    if (toolsVersion !== null) {
      const tools = join(sdkRoot, 'build-tools', toolsVersion)
      const required = process.platform === 'win32' ? ['aapt2.exe', 'aapt.exe', 'zipalign.exe', 'lib/d8.jar'] : ['aapt2', 'aapt', 'zipalign', 'lib/d8.jar']
      if (required.some((file) => canonicalAndroidPath(join(tools, file), 'file', sdkRoot) === null)) {
        block('E-ANDROID-BUILD-TOOLS', `Build Tools ${toolsVersion} are missing or incomplete. Select Review SDK repair to inspect build-tools;${toolsVersion} for the selected SDK.`)
        missingSdkPackages.push('build-tools;' + toolsVersion)
      }
    }
  }
  if (wrapper !== null) {
    const candidates: Array<{ home: string; archive: string }> = []
    if (env.GRADLE_HOME) candidates.push({ home: env.GRADLE_HOME, archive: join(dirname(env.GRADLE_HOME), wrapper.archiveName) })
    const userHome = env.GRADLE_USER_HOME ?? join(env.USERPROFILE ?? env.HOME ?? homedir(), '.gradle')
    env.GRADLE_USER_HOME = userHome
    if (!safeNewDirectory(userHome)) block('E-ANDROID-PATH', 'GRADLE_USER_HOME must have canonical local ancestors without links or junctions.')
    if (existsSync(join(cwd, '.gradle')) && canonicalAndroidPath(join(cwd, '.gradle'), 'directory', cwd) === null) block('E-ANDROID-PATH', 'Project Gradle cache is linked, noncanonical or outside the project.')
    for (const name of ['init.gradle', 'init.gradle.kts', 'init.d']) {
      if (existsSync(join(userHome, name))) block('E-ANDROID-GRADLE-INIT', 'Global Gradle init scripts require separate review; project trust does not authorize unrelated user-home init code.')
    }
    const cacheRoot = join(userHome, 'wrapper', 'dists', wrapper.archiveName.replace(/\.zip$/u, ''))
    try {
      for (const hash of directoryEntries(cacheRoot)) if (/^[A-Za-z0-9_-]+$/u.test(hash)) candidates.push({ home: join(cacheRoot, hash, `gradle-${wrapper.version}`), archive: join(cacheRoot, hash, wrapper.archiveName) })
      let verified: { home: string; launcher: string } | null = null
      let failure: string | null = null
      for (const candidate of candidates.slice(0, 129)) {
        if (!existsSync(candidate.home)) continue
        distributionState = 'invalid'
        try { verified = await verifyAndroidGradleDistribution(candidate.home, candidate.archive, wrapper); break } catch (error) { failure = error instanceof Error ? error.message : 'Distribution verification failed.' }
      }
      if (verified === null) block('E-ANDROID-GRADLE-DISTRIBUTION', failure ?? 'No verified exact local Gradle distribution exists. A cache/version directory or .zip.ok marker is not a runnable installation. Retain the original checksum-matching ZIP beside GRADLE_HOME or in wrapper/dists; separate provisioning authorization is required.')
      else {
        distributionState = 'verified'; env.GRADLE_HOME = verified.home
        notes.push('Distribution provenance: extracted bytes match the retained ZIP and the trusted workspace wrapper SHA-256. This is not official runtime acceptance.')
        if (jdk !== null) argv = [jdk.javaPath, '-cp', verified.launcher, 'org.gradle.launcher.GradleMain', ...ANDROID_GRADLE_OFFLINE_ARGS.filter(argument => argument !== '--offline' || input.allowNetwork !== true), `-Dorg.gradle.java.home=${jdk.home}`, ...tasks]
      }
    } catch (error) { distributionState = 'invalid'; block('E-ANDROID-GRADLE-DISTRIBUTION', error instanceof Error ? error.message : 'Local distribution inspection failed.') }
  }
  return result()
}
