/** Successful-run evidence, not a full evaluated Gradle input graph or signing verification. */
import { apkContents } from './apk-contents'
import { kotlinCompilerOutput } from './watch-origin'
import { createHash } from 'node:crypto'
import { constants, lstatSync, type Stats } from 'node:fs'
import { chmod, mkdtemp, open, opendir, rm, type FileHandle } from 'node:fs/promises'
import { basename, dirname, isAbsolute, join, relative, sep } from 'node:path'
import { tmpdir } from 'node:os'
import type { AndroidBuildData } from '@openassist/shared-contracts'
import { canonicalAndroidPath } from './android-gradle'
import { readAndroidProject } from './android-project'
import { spawnTool, AndroidToolError } from './android-process'
import { isValidActivity, isValidPackageName } from './android-device'

export const ANDROID_ARTIFACT_LIMITS = Object.freeze({
  apkBytes: 512 * 1024 * 1024, metadataBytes: 256 * 1024, metadataFiles: 32,
  outputEntries: 1024, entriesPerDirectory: 256, outputDepth: 6,
  sourceFiles: 12_000, sourceEntries: 24_000, sourceBytes: 256 * 1024 * 1024,
  sourceFileBytes: 32 * 1024 * 1024, sourceDepth: 32
})
function fail(message: string): never { throw new AndroidToolError('E-ANDROID-ARTIFACT', message) }
const within = (root: string, path: string): boolean => {
  const value = relative(root, path)
  return value !== '..' && !value.startsWith(`..${sep}`) && !isAbsolute(value)
}
const posix = (path: string): string => path.split(sep).join('/')
function relativePath(path: string): string {
  const value = path.replace(/\\/gu, '/')
  if (value.length > 1000 || isAbsolute(value) || /[\x00-\x1f\x7f<>:"|?*]/u.test(value) || value.split('/').length > 64 || (value !== '' && value.split('/').some((part) => !part || part === '.' || part === '..' || /[. ]$/u.test(part) || /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/iu.test(part)))) fail('Invalid or escaping Android input path.')
  return value
}
function safePath(path: string, kind: 'file' | 'directory', root?: string): string {
  return canonicalAndroidPath(path, kind, root) ?? fail('Android input is missing, linked, noncanonical or outside its owner.')
}
const identity = (stat: Stats): string => JSON.stringify([stat.dev, stat.ino, stat.size, stat.mtimeMs, stat.ctimeMs, stat.birthtimeMs, stat.mode, stat.nlink])
const directoryIdentity = (stat: Stats): string => JSON.stringify([stat.dev, stat.ino, stat.birthtimeMs])
function checkAbort(signal?: AbortSignal): void { if (signal?.aborted) fail('Android artifact validation was cancelled.') }
async function checkedFile(path: string, root: string, limit: number): Promise<{ handle: FileHandle; stat: Stats; path: string }> {
  const safe = safePath(path, 'file', root)
  const before = lstatSync(safe)
  if (!before.isFile() || before.nlink !== 1 || before.size > limit) fail('Android file is linked or exceeds bounded inspection limits.')
  const handle = await open(safe, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0))
  try {
    const stat = await handle.stat()
    if (!stat.isFile() || identity(stat) !== identity(before) || safePath(path, 'file', root) !== safe) fail('Android file changed while opening its descriptor.')
    return { handle, stat, path: safe }
  } catch (error) { await handle.close(); throw error }
}
async function checkFile(file: Awaited<ReturnType<typeof checkedFile>>, root: string): Promise<void> {
  const after = await file.handle.stat()
  if (identity(after) !== identity(file.stat) || safePath(file.path, 'file', root) !== file.path || identity(lstatSync(file.path)) !== identity(file.stat)) fail('Android file changed during validation.')
}
async function readBounded(path: string, root: string, limit: number): Promise<{ bytes: Buffer; identity: string }> {
  const file = await checkedFile(path, root, limit)
  try {
    const bytes = Buffer.alloc(file.stat.size + 1)
    let offset = 0
    while (offset < bytes.length) {
      const read = await file.handle.read(bytes, offset, bytes.length - offset, offset)
      if (!read.bytesRead) break
      offset += read.bytesRead
    }
    await checkFile(file, root)
    if (offset !== file.stat.size) fail('Android metadata grew or was truncated while reading.')
    return { bytes: bytes.subarray(0, offset), identity: identity(file.stat) }
  } finally { await file.handle.close() }
}
async function digestFile(path: string, root: string, limit: number, options: { apk?: boolean; signal?: AbortSignal; copy?: FileHandle } = {}) {
  const file = await checkedFile(path, root, limit)
  try {
    if (options.apk && file.stat.size < 4) fail('APK is not a bounded ZIP archive.')
    const hash = createHash('sha256'); const buffer = Buffer.alloc(64 * 1024)
    let offset = 0
    while (true) {
      checkAbort(options.signal)
      const { bytesRead } = await file.handle.read(buffer, 0, Math.min(buffer.length, file.stat.size - offset + 1), offset)
      if (!bytesRead) break
      if (offset + bytesRead > file.stat.size || offset + bytesRead > limit) fail('Android file grew during descriptor validation.')
      const chunk = buffer.subarray(0, bytesRead)
      if (options.apk && offset === 0 && !chunk.subarray(0, 4).equals(Buffer.from([0x50, 0x4b, 0x03, 0x04]))) fail('APK does not have a ZIP local-file header.')
      hash.update(chunk)
      if (options.copy) {
        let written = 0
        while (written < bytesRead) {
          const result = await options.copy.write(chunk, written, bytesRead - written, offset + written)
          if (!result.bytesWritten) fail('Cannot complete the private deployment copy.')
          written += result.bytesWritten
        }
      }
      offset += bytesRead
    }
    await checkFile(file, root); checkAbort(options.signal)
    if (offset !== file.stat.size) fail('Android file was truncated during validation.')
    return { sha256: hash.digest('hex'), bytes: offset, mtimeMs: file.stat.mtimeMs, fileIdentity: identity(file.stat) }
  } finally { await file.handle.close() }
}
/** One bounded descriptor, with pre/open/post path and file-identity checks. */
export async function androidArtifactIdentity(root: string, path: string, signal?: AbortSignal) {
  const safeRoot = safePath(root, 'directory')
  return await digestFile(join(safeRoot, relativePath(path)), safeRoot, ANDROID_ARTIFACT_LIMITS.apkBytes, { apk: true, ...(signal ? { signal } : {}) })
}
export async function androidArtifactHash(root: string, path: string): Promise<string> {
  return (await androidArtifactIdentity(root, path)).sha256
}
/** Close later await windows without re-opening/re-hashing an already hashed file. */
export function assertAndroidArtifactFileIdentity(root: string, path: string, expected: string): void {
  const safeRoot = safePath(root, 'directory')
  if (identity(lstatSync(safePath(join(safeRoot, relativePath(path)), 'file', safeRoot))) !== expected) fail('APK file identity changed after hashing.')
}

async function entries(path: string, root: string, cap: number): Promise<string[]> {
  const safe = safePath(path, 'directory', root); const before = lstatSync(safe)
  const directory = await opendir(safe, { bufferSize: 16 }); const names: string[] = []
  try {
    while (true) {
      const entry = await directory.read()
      if (entry === null) break
      if (names.length >= cap) fail('Android directory exceeds bounded entry limits.')
      relativePath(entry.name); names.push(entry.name)
    }
    if (safePath(path, 'directory', root) !== safe || identity(lstatSync(safe)) !== identity(before)) fail('Android directory changed during enumeration.')
  } finally { await directory.close() }
  return names.sort()
}

export interface AndroidArtifactTarget { root: string; project: string; module: string; variant: string }
function projectPath(value: string): string {
  if (!value.startsWith('[')) return relativePath(value)
  let decoded: unknown
  try { decoded = JSON.parse(value) } catch { return fail('Invalid Android project identity.') }
  if (!Array.isArray(decoded) || decoded.length !== 2 || decoded[0] !== 'android-project' || typeof decoded[1] !== 'string') fail('Invalid Android project identity.')
  return relativePath(decoded[1])
}
function target(input: AndroidArtifactTarget) {
  const root = safePath(input.root, 'directory'); const path = projectPath(input.project)
  safePath(join(root, path), 'directory', root)
  const project = readAndroidProject(root, path)
  const module = project?.modules.find((value) => value.id === input.module || value.path === input.module)
  if (!project || !module || !/^[A-Za-z][A-Za-z0-9]{0,40}$/u.test(input.variant)) fail('Select a current, statically identified Android module and variant.')
  const moduleDirectory = safePath(join(root, path, relativePath(module.path)), 'directory', root)
  return { root, project, module, moduleDirectory }
}
export interface AndroidSourceFingerprint {
  readonly sha256: string; readonly files: number; readonly bytes: number
  readonly projectPath: string; readonly modulePath: string; readonly moduleType: 'application' | 'library' | 'unknown'
  readonly scope: 'bounded-project-files-not-evaluated-gradle-graph'
}
/**
 * Hash actual project/config/source bytes and file identities, not model strings.
 * Includes all files under the selected project, including declared module inputs,
 * wrapper/configuration, manifests, resources, custom in-tree sources and buildSrc.
 * Excludes .git/.gradle/.idea/node_modules/.sxclaw caches and each known module's
 * build output. External dependencies, generated outputs, environment-driven and
 * arbitrary evaluated Gradle inputs are NOT claimed as an evaluated input graph.
 * Exceeding bounds fails closed; there is no partial-success fingerprint.
 */
export async function captureAndroidSourceFingerprint(input: AndroidArtifactTarget, signal?: AbortSignal): Promise<AndroidSourceFingerprint> {
  const selected = target(input); const base = join(selected.root, selected.project.path)
  const excludedBuilds = new Set([join(base, 'build'), ...selected.project.modules.map((module) => join(base, module.path, 'build'))])
  const excludedNames = new Set(['.git', '.gradle', '.idea', 'node_modules', '.sxclaw'])
  let files = 0; let bytes = 0; let count = 0
  const observed: { path: string; kind: 'file' | 'directory'; identity: string }[] = []
  const hash = createHash('sha256').update(JSON.stringify([selected.project.path, selected.module.path, selected.module.type, input.variant]))
  const walk = async (path: string, depth: number): Promise<void> => {
    checkAbort(signal)
    if (depth > ANDROID_ARTIFACT_LIMITS.sourceDepth) fail('Android source depth exceeds the fingerprint limit.')
    const before = lstatSync(safePath(path, 'directory', selected.root))
    observed.push({ path, kind: 'directory', identity: identity(before) })
    // The daemon creates these folders even on a successful fallback compile.
    // Traverse them so real source/config edits and links remain detectable.
    const relativeDirectory = posix(relative(base, path))
    if (!['.kotlin', '.kotlin/sessions', '.kotlin/errors'].includes(relativeDirectory)) {
      hash.update(JSON.stringify([relativeDirectory, directoryIdentity(before)]))
    }
    const names = await entries(path, selected.root, ANDROID_ARTIFACT_LIMITS.sourceEntries)
    for (const name of names) {
      if (++count > ANDROID_ARTIFACT_LIMITS.sourceEntries) fail('Android source entry limit exceeded.')
      const child = join(path, name)
      if (excludedNames.has(name) || excludedBuilds.has(child)) continue
      const stat = lstatSync(child)
      if (stat.isSymbolicLink()) fail('Linked source/configuration cannot be fingerprinted.')
      if (stat.isFile() && kotlinCompilerOutput(relativeDirectory + '/' + name)) continue
      if (stat.isDirectory()) await walk(child, depth + 1)
      else {
        if (++files > ANDROID_ARTIFACT_LIMITS.sourceFiles || stat.size > ANDROID_ARTIFACT_LIMITS.sourceBytes - bytes) fail('Android source fingerprint exceeds file or byte limits.')
        const value = await digestFile(child, selected.root, ANDROID_ARTIFACT_LIMITS.sourceFileBytes, signal ? { signal } : {})
        bytes += value.bytes
        if (bytes > ANDROID_ARTIFACT_LIMITS.sourceBytes) fail('Android source byte limit exceeded.')
        observed.push({ path: child, kind: 'file', identity: value.fileIdentity })
        hash.update(JSON.stringify([posix(relative(base, child)), value.fileIdentity, value.sha256]))
      }
    }
    // Detect mutation within a snapshot, but do not include directory mtimes in
    // its digest: Gradle can legitimately create an excluded build/ directory.
    if (identity(lstatSync(safePath(path, 'directory', selected.root))) !== identity(before)) fail('Source directory changed during fingerprinting.')
  }
  await walk(base, 0)
  // Synchronous bounded final sweep closes the scan's await windows: an early
  // file/subtree cannot be changed while a later file is hashing unnoticed.
  checkAbort(signal)
  for (const entry of observed) if (identity(lstatSync(safePath(entry.path, entry.kind, selected.root))) !== entry.identity) fail('Android inputs changed during fingerprinting.')
  return Object.freeze({ sha256: hash.digest('hex'), files, bytes, projectPath: selected.project.path, modulePath: selected.module.path, moduleType: selected.module.type, scope: 'bounded-project-files-not-evaluated-gradle-graph' })
}

export function parseApkBadging(output: string): { packageName: string; activity: string | null; minSdk: number | null } | null {
  if (output.length > 512 * 1024 || /\x00/u.test(output)) return null
  const packages = [...output.matchAll(/^package:\s+name='([^']+)'/gmu)]
  const activities = [...output.matchAll(/^launchable-activity:\s+name='([^']+)'/gmu)]
  const sdks = [...output.matchAll(/^sdkVersion:'(\d+)'/gmu)]
  const packageName = packages[0]?.[1]; const activity = activities[0]?.[1] ?? null
  if (packages.length !== 1 || packageName === undefined || !isValidPackageName(packageName) || activities.length > 1 || (activity !== null && !isValidActivity(activity)) || sdks.length > 1) return null
  const minSdk = sdks[0]?.[1] === undefined ? null : Number(sdks[0][1])
  if (minSdk !== null && (!Number.isSafeInteger(minSdk) || minSdk < 1 || minSdk > 10_000)) return null
  return { packageName, activity, minSdk }
}
interface AgpOutput { variantName: string; applicationId: string; outputFile: string }
/** Only the supported AGP v3 single, unfiltered APK format; no filename guesses. */
export function parseAndroidOutputMetadata(text: string): AgpOutput | null {
  if (Buffer.byteLength(text) > ANDROID_ARTIFACT_LIMITS.metadataBytes) return null
  try {
    const data = JSON.parse(text) as Record<string, unknown>
    if (!data || data.version !== 3 || !data.artifactType || typeof data.artifactType !== 'object') return null
    const artifactType = data.artifactType as Record<string, unknown>
    if (artifactType.type !== 'APK' || artifactType.kind !== 'Directory' || typeof data.variantName !== 'string' || !/^[A-Za-z][A-Za-z0-9]{0,40}$/u.test(data.variantName) || typeof data.applicationId !== 'string' || !isValidPackageName(data.applicationId) || !Array.isArray(data.elements) || data.elements.length !== 1) return null
    const element = data.elements[0] as Record<string, unknown> | null
    if (!element || element.type !== 'SINGLE' || !Array.isArray(element.filters) || element.filters.length !== 0 || (element.attributes !== undefined && (!Array.isArray(element.attributes) || element.attributes.length !== 0)) || typeof element.outputFile !== 'string') return null
    const name = relativePath(element.outputFile)
    if (name !== basename(name) || !/^[A-Za-z0-9][A-Za-z0-9._ -]*\.apk$/u.test(name)) return null
    return { variantName: data.variantName, applicationId: data.applicationId, outputFile: name }
  } catch { return null }
}
async function discoverOutput(input: AndroidArtifactTarget) {
  const selected = target(input)
  if (selected.module.type !== 'application') fail('Only a successfully assembled application module can produce an APK receipt.')
  const base = safePath(join(selected.moduleDirectory, 'build', 'outputs', 'apk'), 'directory', selected.root)
  let count = 0; let metadataCount = 0
  const found: { path: string; metadataPath: string; metadataIdentity: string; applicationId: string }[] = []
  const walk = async (path: string, depth: number): Promise<void> => {
    if (depth > ANDROID_ARTIFACT_LIMITS.outputDepth) fail('APK output discovery depth exceeded.')
    for (const name of await entries(path, selected.root, ANDROID_ARTIFACT_LIMITS.entriesPerDirectory)) {
      if (++count > ANDROID_ARTIFACT_LIMITS.outputEntries) fail('APK output discovery entry limit exceeded.')
      const child = join(path, name); const stat = lstatSync(child)
      if (stat.isSymbolicLink()) fail('Linked APK output paths are refused.')
      if (stat.isDirectory()) await walk(child, depth + 1)
      else if (name === 'output-metadata.json') {
        if (++metadataCount > ANDROID_ARTIFACT_LIMITS.metadataFiles) fail('Too many AGP output descriptors.')
        const raw = await readBounded(child, selected.root, ANDROID_ARTIFACT_LIMITS.metadataBytes)
        const metadata = parseAndroidOutputMetadata(raw.bytes.toString('utf8'))
        if (metadata === null) fail('Malformed, split, or unsupported AGP APK output metadata.')
        if (metadata.variantName !== input.variant) continue
        found.push({ path: posix(relative(selected.root, safePath(join(path, metadata.outputFile), 'file', selected.root))), metadataPath: child, metadataIdentity: raw.identity + createHash('sha256').update(raw.bytes).digest('hex'), applicationId: metadata.applicationId })
      } else if (!stat.isFile()) fail('APK output tree contains a nonregular file.')
    }
  }
  await walk(base, 0)
  if (found.length !== 1) fail('A single unambiguous AGP APK output for the selected variant is required.')
  return found[0]!
}

async function externalAapt(root: string, env: Record<string, string>): Promise<string> {
  // Use the planner-selected installation only. Never execute PATH tools or
  // follow a workspace local.properties SDK independently of that plan.
  const selected = env.ANDROID_SDK_ROOT ?? env.ANDROID_HOME
  if (!selected) fail('No planner-selected external Android SDK for aapt inspection.')
  const sdk = safePath(selected, 'directory')
  if (within(root, sdk) || within(sdk, root)) fail('The inspection SDK must be external to the workspace.')
  if (env.ANDROID_HOME && safePath(env.ANDROID_HOME, 'directory') !== sdk) fail('Conflicting Android SDK selections.')
  const tools = safePath(join(sdk, 'build-tools'), 'directory', sdk)
  const versions = (await entries(tools, sdk, 128)).filter((name) => /^\d+\.\d+\.\d+$/u.test(name)).sort((a, b) => b.localeCompare(a, undefined, { numeric: true }))
  for (const version of versions) {
    const path = canonicalAndroidPath(join(tools, version, process.platform === 'win32' ? 'aapt.exe' : 'aapt'), 'file', sdk)
    if (!path) continue
    const properties = await readBounded(join(tools, version, 'source.properties'), sdk, 64 * 1024)
    if (!new RegExp(`^Pkg\\.Revision\\s*=\\s*${version.replace(/\./gu, '\\.')}\\s*$`, 'mu').test(properties.bytes.toString('utf8'))) fail('Build Tools package revision does not match its SDK directory.')
    const file = await checkedFile(path, sdk, 128 * 1024 * 1024)
    try {
      const magic = Buffer.alloc(4); await file.handle.read(magic, 0, 4, 0); await checkFile(file, sdk)
      const native = process.platform === 'win32' ? magic.subarray(0, 2).toString('ascii') === 'MZ' : process.platform === 'darwin' ? ['cffaedfe', 'feedfacf', 'cafebabe', 'bebafeca'].includes(magic.toString('hex')) : magic.toString('hex') === '7f454c46'
      if (!native) fail('SDK aapt must be a native executable, not a script or workspace shim.')
    } finally { await file.handle.close() }
    return path
  }
  return fail('Official SDK Build Tools aapt is unavailable; package identity is unknown.')
}
/** A bundle is a packaging result only. Never issue a device installation receipt for it. */
export async function inspectBuiltAndroidBundle(input: AndroidArtifactTarget & {
  startedAt: number; signal?: AbortSignal
}): Promise<AndroidBuildData['bundle']> {
  try {
    const { root, module, moduleDirectory } = target(input)
    if (module.type !== 'application' || !module.model.variants.includes(input.variant) ||
        !Number.isFinite(input.startedAt)) return
    const directory = safePath(join(moduleDirectory, 'build', 'outputs', 'bundle', input.variant), 'directory', root)
    const names = (await entries(directory, root, ANDROID_ARTIFACT_LIMITS.entriesPerDirectory))
      .filter(name => /\.aab$/iu.test(name))
    if (names.length !== 1 || !/^[\w][\w. -]*\.aab$/iu.test(names[0]!)) return
    const path = posix(relative(root, join(directory, names[0]!)))
    if (path.length > 1000) return
    const digest = await androidArtifactIdentity(root, path, input.signal)
    if (digest.mtimeMs < input.startedAt) return
    const file = await checkedFile(join(root, path), root, ANDROID_ARTIFACT_LIMITS.apkBytes)
    try {
      if (identity(file.stat) !== digest.fileIdentity) return
      const contents = await apkContents(file.handle, file.stat.size, 'aab')
      await checkFile(file, root)
      checkAbort(input.signal)
      if (contents) return {path, bytes:digest.bytes, sha256:digest.sha256, entries:contents.count}
    } finally { await file.handle.close() }
  } catch { return undefined }
}

export interface AndroidInspectedArtifact {
  readonly apk: NonNullable<AndroidBuildData['apk']>
  readonly activity: string | null
  readonly minSdk: number | null
  readonly fileIdentity: string
}
export async function inspectBuiltAndroidApk(input: AndroidArtifactTarget & {
  env: Record<string, string>; startedAt: number; signal?: AbortSignal
}, run: typeof spawnTool = spawnTool): Promise<AndroidInspectedArtifact | null> {
  try {
    checkAbort(input.signal)
    const output = await discoverOutput(input)
    const before = await androidArtifactIdentity(input.root, output.path, input.signal)
    // Conservative: an UP-TO-DATE artifact older than this completed task is not
    // attributed to it. No evaluated Gradle source digest exists to prove reuse.
    if (!Number.isFinite(input.startedAt) || before.mtimeMs < input.startedAt) return null
    const aapt = await externalAapt(input.root, input.env)
    const toolBefore = await digestFile(aapt, dirname(aapt), 128 * 1024 * 1024)
    checkAbort(input.signal)
    const inspected = await run(aapt, ['dump', 'badging', join(input.root, output.path)], 20_000, input.env, input.signal, dirname(aapt))
    checkAbort(input.signal)
    if (inspected.exitCode !== 0) return null
    const facts = parseApkBadging(inspected.stdout)
    let contents: NonNullable<AndroidBuildData['apk']>['contents']
    const apk = await checkedFile(join(input.root, output.path), input.root, ANDROID_ARTIFACT_LIMITS.apkBytes)
    try {
      contents = await apkContents(apk.handle, apk.stat.size).catch(() => undefined)
      await checkFile(apk, input.root)
    } finally { await apk.handle.close() }
    const after = await androidArtifactIdentity(input.root, output.path, input.signal)
    const toolAfter = await digestFile(aapt, dirname(aapt), 128 * 1024 * 1024)
    if (facts === null || facts.packageName !== output.applicationId || JSON.stringify(before) !== JSON.stringify(after) || JSON.stringify(toolBefore) !== JSON.stringify(toolAfter) || JSON.stringify(await discoverOutput(input)) !== JSON.stringify(output)) return null
    assertAndroidArtifactFileIdentity(input.root, output.path, before.fileIdentity)
    if (identity(lstatSync(safePath(aapt, 'file', dirname(aapt)))) !== toolBefore.fileIdentity) return null
    checkAbort(input.signal)
    return Object.freeze({
      // aapt badging does not verify signatures. null means UNKNOWN, not unsigned.
      apk: Object.freeze({ path: output.path, bytes: before.bytes, unsigned: null, signature: 'unknown' as const, sha256: before.sha256, packageName: facts.packageName, inspection: 'aapt-badging' as const, ...(contents ? {contents} : {}) }),
      activity: facts.activity, minSdk: facts.minSdk, fileIdentity: before.fileIdentity
    })
  } catch { return null }
}

export interface AndroidPreparedDeployment { readonly path: string; assertCurrent(): Promise<void>; cleanup(): Promise<void> }
/** Private, read-only exact-byte staging, never a workspace path handed to ADB. */
export async function prepareAndroidDeployment(root: string, artifact: AndroidInspectedArtifact): Promise<AndroidPreparedDeployment> {
  const safeRoot = safePath(root, 'directory'); const temporary = safePath(tmpdir(), 'directory')
  if (within(safeRoot, temporary)) fail('Private deployment staging must be outside the workspace.')
  const directory = await mkdtemp(join(temporary, 'sxclaw-apk-'))
  const owner = directoryIdentity(lstatSync(directory)); const path = join(directory, 'approved.apk')
  let cleaned = false
  const cleanup = async (): Promise<void> => {
    if (cleaned) return
    if (safePath(directory, 'directory', temporary) !== directory || directoryIdentity(lstatSync(directory)) !== owner) fail('Private deployment directory identity changed; refusing cleanup.')
    // Only this freshly-created directory is ever deleted.
    await rm(directory, { recursive: true, force: true }); cleaned = true
  }
  try {
    await chmod(directory, 0o700)
    const handle = await open(path, constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL, 0o600)
    let copied: Awaited<ReturnType<typeof digestFile>>
    try {
      copied = await digestFile(join(safeRoot, relativePath(artifact.apk.path)), safeRoot, ANDROID_ARTIFACT_LIMITS.apkBytes, { apk: true, copy: handle })
      await handle.sync()
    } finally { await handle.close() }
    if (copied.sha256 !== artifact.apk.sha256 || copied.bytes !== artifact.apk.bytes || copied.fileIdentity !== artifact.fileIdentity) fail('Approved APK changed before deployment staging completed.')
    await chmod(path, 0o400)
    const staged = await androidArtifactIdentity(directory, 'approved.apk')
    if (staged.sha256 !== artifact.apk.sha256 || staged.bytes !== artifact.apk.bytes) fail('Private deployment copy does not match the approved APK hash.')
    return Object.freeze({ path, cleanup, assertCurrent: async () => {
      if (cleaned || directoryIdentity(lstatSync(directory)) !== owner || JSON.stringify(await androidArtifactIdentity(directory, 'approved.apk')) !== JSON.stringify(staged)) fail('Private deployment copy was removed or changed.')
    } })
  } catch (error) { await cleanup(); throw error }
}
