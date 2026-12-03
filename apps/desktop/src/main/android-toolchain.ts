/**
 * Android toolchain discovery (Master PRD AND-001..020 / VAVD prerequisites).
 *
 * Probes SDK layout and installed metadata without running Java, Kotlin or Gradle.
 * Gradle --version can execute init scripts; even wrapper --offline can download.
 * Only the separately validated SDK ADB version probe may execute here. Nothing
 * is installed, downloaded or accepted
 * on the user's behalf; a missing component is named with the action that fixes
 * it. The Virtual Android Phone milestone (VAVD-M1..M5) builds on this report.
 */

import { constants, fstatSync, lstatSync, openSync, opendirSync, closeSync, readSync, readFileSync, realpathSync, statSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, isAbsolute, join, parse, resolve, sep } from 'node:path'

export const ANDROID_DEFAULT_PLATFORM = 'android-35'
export const ANDROID_DEFAULT_BUILD_TOOLS = '34.0.0'

export interface AndroidCommandResult {
  readonly stdout: string
  readonly stderr: string
  readonly exitCode: number | null
}
export type AndroidCommandRunner = (file: string, args: readonly string[], timeoutMs: number) => Promise<AndroidCommandResult>

export interface AndroidSystemImage {
  readonly api: string
  readonly tag: string
  readonly abi: string
}

export interface AndroidSdkLayout {
  readonly root: string
  readonly platforms: readonly string[]
  readonly buildTools: readonly string[]
  readonly cmdlineTools: readonly string[]
  readonly adbPath: string | null
  readonly sdkmanagerPath: string | null
  readonly avdmanagerPath: string | null
  readonly emulatorPath: string | null
  readonly systemImages: readonly AndroidSystemImage[]
  /** File names under `<sdk>/licenses`; an indicator, never an acceptance. */
  readonly licenses: readonly string[]
}

export interface AndroidJdk {
  readonly javaPath: string | null
  readonly javacPath: string | null
  /** JDK home used to compose JAVA_HOME for Gradle when the user has not set it. */
  readonly home: string | null
  readonly version: string | null
  readonly major: number | null
  readonly ready: boolean
}

export interface AndroidToolchain {
  readonly jdk: AndroidJdk
  readonly sdk: AndroidSdkLayout | null
  readonly gradle: { readonly path: string | null; readonly version: string | null }
  readonly kotlin: { readonly path: string | null; readonly version: string | null }
  readonly adb: { readonly path: string | null; readonly version: string | null }
  readonly emulator: { readonly path: string | null; readonly avds: readonly string[] }
  readonly ready: {
    readonly jdk: boolean
    readonly sdk: boolean
    readonly adb: boolean
    readonly gradle: boolean
    /** Emulator binary + one system image + one AVD: the VAVD-M1/M2 prerequisites. */
    readonly virtualDevice: boolean
  }
  /** Exact, actionable gaps. Empty means every prerequisite was found. */
  readonly missing: readonly string[]
}

const METADATA_BYTES = 64 * 1024
const DIRECTORY_ENTRIES = 256

/** Local to toolchain discovery to avoid a planner → toolchain → planner cycle. */
const canonicalToolchainPath = (path: string, kind: 'file' | 'directory'): string | null => {
  try {
    if (!isAbsolute(path) || path.length > 1_000 || /[\x00-\x1f]/u.test(path)) return null
    const absolute = resolve(path)
    let current = parse(absolute).root
    for (const part of absolute.slice(current.length).split(sep).filter(Boolean)) {
      current = join(current, part)
      if (lstatSync(current).isSymbolicLink()) return null
    }
    const canonical = realpathSync(absolute)
    const fold = (value: string): string => process.platform === 'win32' ? value.toLowerCase() : value
    if (fold(canonical) !== fold(absolute)) return null
    const stat = statSync(canonical)
    return (kind === 'file' ? stat.isFile() : stat.isDirectory()) ? canonical : null
  } catch { return null }
}

const readLocalProperties = (workspace: string): string | null => {
  const root = canonicalToolchainPath(workspace, 'directory')
  if (root === null) return null
  const path = canonicalToolchainPath(join(root, 'local.properties'), 'file')
  if (path === null) return null
  let descriptor: number | undefined
  try {
    descriptor = openSync(path, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0))
    const before = fstatSync(descriptor)
    if (!before.isFile() || before.size > METADATA_BYTES) return null
    // A cap+1 buffer also bounds concurrent growth, unlike stat + readFileSync.
    const bytes = Buffer.alloc(METADATA_BYTES + 1)
    let count = 0
    while (count < bytes.length) {
      const read = readSync(descriptor, bytes, count, bytes.length - count, count)
      if (read === 0) break
      count += read
    }
    const after = fstatSync(descriptor)
    if (count > METADATA_BYTES || before.size !== after.size || before.mtimeMs !== after.mtimeMs || canonicalToolchainPath(path, 'file') === null) return null
    return bytes.toString('utf8', 0, count)
  } catch { return null } finally { if (descriptor !== undefined) closeSync(descriptor) }
}

const safeReaddir = (path: string): import('node:fs').Dirent[] => {
  let directory: import('node:fs').Dir | undefined
  try {
    const canonical = canonicalToolchainPath(path, 'directory')
    if (canonical === null) return []
    directory = opendirSync(canonical)
    const entries: import('node:fs').Dirent[] = []
    for (let count = 0; count < DIRECTORY_ENTRIES; count += 1) {
      const entry = directory.readSync()
      if (entry === null) break
      if (!entry.isSymbolicLink()) entries.push(entry)
    }
    return entries
  } catch { return [] } finally { directory?.closeSync() }
}

const executableIn = (directory: string, names: readonly string[]): string | null => {
  for (const name of names) {
    const candidate = canonicalToolchainPath(join(directory, name), 'file')
    if (candidate !== null) return candidate
  }
  return null
}

/** `java version "1.8.0_402"` or `openjdk version "21.0.2"` → 8 / 21. */
export function parseJavaVersion(text: string): { version: string; major: number } | null {
  const match = /version\s+"([^"]+)"/iu.exec(text)
  if (match?.[1] === undefined) return null
  const version = match[1]
  const parts = version.split(/[._+-]/u)
  const first = Number.parseInt(parts[0] ?? '', 10)
  if (!Number.isFinite(first)) return null
  const major = first === 1 ? Number.parseInt(parts[1] ?? '', 10) : first
  return Number.isFinite(major) ? { version, major } : null
}

/** `Gradle 8.7` → `8.7` (also inside the full version banner). */
export function parseGradleVersion(text: string): string | null {
  const match = /\bGradle\s+(\d+\.\d+(?:\.\d+)?)/iu.exec(text)
  return match?.[1] ?? null
}

/** `kotlinc-jvm 1.9.24 (JRE 21...)` → `1.9.24`. */
export function parseKotlinVersion(text: string): string | null {
  const match = /kotlinc[- ]jvm\s+(\d+\.\d+(?:\.\d+)?)/iu.exec(text)
    ?? /\bKotlin\s+(\d+\.\d+(?:\.\d+)?)/iu.exec(text)
    ?? /(\d+\.\d+\.\d+(?:-[A-Za-z0-9.]+)?)/u.exec(text)
  return match?.[1] ?? null
}

/** `Android Debug Bridge version 1.0.41` → `1.0.41`. */
export function parseAdbVersion(text: string): string | null {
  const match = /Android Debug Bridge version\s+(\d+(?:\.\d+)*)/iu.exec(text)
  return match?.[1] ?? null
}

/** `distributionUrl=https\://services.gradle.org/distributions/gradle-8.7-bin.zip` → `8.7`. */
export function parseGradleWrapperVersion(text: string): string | null {
  const match = /gradle-(\d+\.\d+(?:\.\d+)?)-(?:bin|all)\.zip/iu.exec(text)
  return match?.[1] ?? null
}

/** Java-properties escapes used by `local.properties` (sdk.dir=C\:\\Android\\Sdk). */
export function decodePropertiesValue(value: string): string {
  return value
    .replace(/\\u([0-9a-fA-F]{4})/gu, (_match, hex: string) => String.fromCharCode(Number.parseInt(hex, 16)))
    .replace(/\\([\\:=\s])/gu, '$1')
    .replace(/\\\\/gu, '\\')
    .trim()
}

export function parseLocalPropertiesSdkDir(text: string): string | null {
  const match = /^\s*sdk\.dir\s*=\s*(.+)$/imu.exec(text)
  return match?.[1] === undefined ? null : decodePropertiesValue(match[1])
}

/** Directory of installed AVDs under the user's Android home (`~/.android/avd`). */
export function listAvds(userHome: string): string[] {
  const root = join(userHome, '.android', 'avd')
  const names = new Set<string>()
  for (const entry of safeReaddir(root)) {
    if (entry.isFile() && entry.name.toLowerCase().endsWith('.ini')) {
      names.add(entry.name.slice(0, -4))
    } else if (entry.isDirectory() && entry.name.toLowerCase().endsWith('.avd')) {
      names.add(entry.name.slice(0, -4))
    }
  }
  return [...names].filter((name) => name.length > 0 && name.length <= 120).sort((left, right) => left.localeCompare(right)).slice(0, 100)
}

/** Candidate SDK roots, in priority order, with a reason for the first match. */
export function findAndroidSdkRoot(input: {
  readonly workspaceRoot: string | null
  readonly env: Record<string, string | undefined>
  readonly userHome: string
  /** Overridable so tests never depend on the host's real install locations. */
  readonly commonRoots?: readonly string[]
}): string | null {
  const candidates: string[] = []
  for (const key of ['ANDROID_HOME', 'ANDROID_SDK_ROOT']) {
    const value = input.env[key]
    if (typeof value === 'string' && value.trim().length > 0) candidates.push(value.trim())
  }
  if (input.workspaceRoot !== null) {
    const local = readLocalProperties(input.workspaceRoot)
    const sdkDir = local === null ? null : parseLocalPropertiesSdkDir(local)
    if (sdkDir !== null) candidates.push(sdkDir)
  }
  const localAppData = input.env.LOCALAPPDATA
  if (typeof localAppData === 'string' && localAppData.length > 0) candidates.push(join(localAppData, 'Android', 'Sdk'))
  candidates.push(...(input.commonRoots ?? [
    join(input.userHome, 'AppData', 'Local', 'Android', 'Sdk'),
    join(input.userHome, 'Android', 'Sdk'),
    join(input.userHome, 'Library', 'Android', 'sdk'),
    '/usr/local/lib/android/sdk',
    'C:\\Android\\Sdk',
    'C:\\Android'
  ]))
  for (const candidate of candidates.slice(0, 64)) {
    const canonical = canonicalToolchainPath(candidate, 'directory')
    if (canonical !== null && ['platform-tools', 'platforms', 'licenses', 'cmdline-tools'].some((part) => canonicalToolchainPath(join(canonical, part), 'directory') !== null)) return canonical
  }
  return null
}

/** Scan an SDK root for the components the build/device flow actually consumes. */
export function scanAndroidSdk(root: string): AndroidSdkLayout {
  const directories = (path: string): string[] =>
    safeReaddir(path).filter((entry) => entry.isDirectory() && !entry.isSymbolicLink()).map((entry) => entry.name)

  const platforms = directories(join(root, 'platforms')).filter((name) => /^android-\d+$/u.test(name) && name.length <= 60).sort().slice(0, 60)
  const buildTools = directories(join(root, 'build-tools')).filter((name) => name.length <= 60).sort((left, right) => left.localeCompare(right, undefined, { numeric: true })).slice(0, 60)
  const cmdlineTools = directories(join(root, 'cmdline-tools')).filter((name) => name.length <= 60).sort((left, right) => (left === 'latest' ? -1 : right === 'latest' ? 1 : left.localeCompare(right))).slice(0, 20)
  const adbPath = executableIn(join(root, 'platform-tools'), ['adb.exe', 'adb'])
  let sdkmanagerPath: string | null = null
  let avdmanagerPath: string | null = null
  for (const version of cmdlineTools) {
    sdkmanagerPath ??= executableIn(join(root, 'cmdline-tools', version, 'bin'), ['sdkmanager.bat', 'sdkmanager'])
    avdmanagerPath ??= executableIn(join(root, 'cmdline-tools', version, 'bin'), ['avdmanager.bat', 'avdmanager'])
  }
  sdkmanagerPath ??= executableIn(join(root, 'tools', 'bin'), ['sdkmanager.bat', 'sdkmanager'])
  avdmanagerPath ??= executableIn(join(root, 'tools', 'bin'), ['avdmanager.bat', 'avdmanager'])
  const emulatorPath = executableIn(join(root, 'emulator'), ['emulator.exe', 'emulator'])
  const systemImages: AndroidSystemImage[] = []
  const imagesRoot = join(root, 'system-images')
  let imageDirectories = 0
  images: for (const api of directories(imagesRoot).filter((name) => name.length <= 40)) {
    for (const tag of directories(join(imagesRoot, api)).filter((name) => name.length <= 40)) {
      if (++imageDirectories > DIRECTORY_ENTRIES) break images
      for (const abi of directories(join(imagesRoot, api, tag)).filter((name) => name.length <= 40)) {
        if (systemImages.length >= 100) break images
        if (abi.startsWith('.')) continue
        systemImages.push({ api, tag, abi })
      }
    }
  }
  const licenses = safeReaddir(join(root, 'licenses')).filter((entry) => entry.isFile() && entry.name.length <= 120).map((entry) => entry.name).sort().slice(0, 40)
  return { root, platforms, buildTools, cmdlineTools, adbPath, sdkmanagerPath, avdmanagerPath, emulatorPath, systemImages, licenses }
}

/** Locate a JDK (a JRE without javac is reported as not ready). */
export function findJdk(input: {
  readonly env: Record<string, string | undefined>
  readonly userHome: string
  readonly resolve: (command: string) => string | null
  /** Overridable so tests never depend on the host's real install locations. */
  readonly roots?: readonly string[]
}): { javaPath: string | null; javacPath: string | null; home: string | null } {
  type Found = { javaPath: string | null; javacPath: string | null; home: string | null }
  const fromHome = (home: string): Found => ({
    javaPath: executableIn(join(home, 'bin'), ['java.exe', 'java']),
    javacPath: executableIn(join(home, 'bin'), ['javac.exe', 'javac']),
    home
  })
  let fallback: Found | null = null
  const consider = (found: Found): Found | null => {
    if (found.javaPath === null) return null
    if (found.javacPath !== null) return found
    fallback ??= found
    return null
  }
  const javaHome = input.env.JAVA_HOME
  if (typeof javaHome === 'string' && javaHome.trim().length > 0) {
    const found = consider(fromHome(javaHome.trim()))
    if (found !== null) return found
  }
  const pathJava = input.resolve('java')
  const pathJavac = input.resolve('javac')
  if (pathJava !== null && pathJavac !== null) {
    return { javaPath: pathJava, javacPath: pathJavac, home: dirname(dirname(pathJavac)) }
  }
  if (pathJava !== null) fallback ??= { javaPath: pathJava, javacPath: null, home: dirname(dirname(pathJava)) }

  const roots: string[] = input.roots === undefined
    ? [
        'C:\\Program Files\\Android\\Android Studio\\jbr',
        join(input.userHome, 'AppData', 'Local', 'Programs', 'Android Studio', 'jbr'),
        join(input.userHome, '.jdks')
      ]
    : [...input.roots]
  if (input.roots === undefined) {
    const parentCandidates = ['C:\\Program Files\\Java', 'C:\\Program Files\\Eclipse Adoptium', 'C:\\Program Files\\Microsoft\\jdk']
    for (const parent of parentCandidates) {
      for (const entry of safeReaddir(parent)) if (entry.isDirectory()) roots.push(join(parent, entry.name))
    }
    const jdks = join(input.userHome, '.jdks')
    for (const entry of safeReaddir(jdks)) if (entry.isDirectory()) roots.push(join(jdks, entry.name))
  }
  for (const root of roots) {
    const found = consider(fromHome(root))
    if (found !== null) return found
  }
  return fallback ?? { javaPath: null, javacPath: null, home: null }
}

/** Metadata-only installation check; never execute a PATH-resolved Java shim during readiness. */
export function readJdkRelease(home: string): { home: string; javaPath: string; javacPath: string; version: string; major: number } | null {
  try {
    if (!isAbsolute(home)) return null
    const absolute = resolve(home)
    let current = parse(absolute).root
    for (const part of absolute.slice(current.length).split(sep).filter(Boolean)) {
      current = join(current, part)
      if (lstatSync(current).isSymbolicLink()) return null
    }
    const canonical = realpathSync(absolute)
    if ((process.platform === 'win32' ? canonical.toLowerCase() : canonical) !== (process.platform === 'win32' ? absolute.toLowerCase() : absolute)) return null
    const metadata = join(canonical, 'release')
    if (lstatSync(metadata).isSymbolicLink() || !statSync(metadata).isFile() || statSync(metadata).size > 64 * 1024) return null
    const matches = [...readFileSync(metadata, 'utf8').matchAll(/^JAVA_VERSION="([\d][\w.+-]*)"\s*$/gmu)]
    if (matches.length !== 1) return null
    const parsed = parseJavaVersion(`version "${matches[0]![1]}"`)
    if (parsed === null) return null
    const javaPath = join(canonical, 'bin', process.platform === 'win32' ? 'java.exe' : 'java')
    const javacPath = join(canonical, 'bin', process.platform === 'win32' ? 'javac.exe' : 'javac')
    if (lstatSync(join(canonical, 'bin')).isSymbolicLink()) return null
    for (const file of [javaPath, javacPath]) {
      if (lstatSync(file).isSymbolicLink() || !statSync(file).isFile() || statSync(file).size < 4) return null
      const fd = openSync(file, 'r')
      const header = Buffer.alloc(4)
      try { readSync(fd, header, 0, 4, 0) } finally { closeSync(fd) }
      const native = process.platform === 'win32' ? header.toString('ascii', 0, 2) === 'MZ'
        : process.platform === 'darwin' ? [0xfeedface, 0xfeedfacf, 0xcefaedfe, 0xcffaedfe, 0xcafebabe].includes(header.readUInt32BE())
          : header.equals(Buffer.from([0x7f, 0x45, 0x4c, 0x46]))
      if (!native) return null
    }
    return { home: canonical, javaPath, javacPath, ...parsed }
  } catch { return null }
}

const runSafely = async (run: AndroidCommandRunner, file: string, args: readonly string[], timeoutMs = 20_000): Promise<AndroidCommandResult> => {
  try {
    return await run(file, args, timeoutMs)
  } catch (error) {
    return { stdout: '', stderr: error instanceof Error ? error.message : 'probe failed', exitCode: null }
  }
}

/**
 * Probe the full Android toolchain. The runner and resolver are injected so the
 * parsers/layout logic are testable without a real SDK.
 */
export async function probeAndroidToolchain(input: {
  readonly workspaceRoot: string | null
  readonly env: Record<string, string | undefined>
  readonly userHome?: string
  readonly resolve: (command: string) => string | null
  readonly run: AndroidCommandRunner
  /** Test seams: never depend on the host's real install locations. */
  readonly sdkRoots?: readonly string[]
  readonly jdkRoots?: readonly string[]
}): Promise<AndroidToolchain> {
  const userHome = input.userHome ?? homedir()
  const jdkPaths = findJdk({ env: input.env, userHome, resolve: input.resolve, ...(input.jdkRoots === undefined ? {} : { roots: input.jdkRoots }) })
  const selectedJdk = jdkPaths.home === null ? null : readJdkRelease(jdkPaths.home)
  const jdk: AndroidJdk = selectedJdk === null
    ? { javaPath: null, javacPath: null, home: null, version: null, major: null, ready: false }
    : { ...selectedJdk, ready: true }

  const sdkRoot = findAndroidSdkRoot({ workspaceRoot: input.workspaceRoot, env: input.env, userHome, ...(input.sdkRoots === undefined ? {} : { commonRoots: input.sdkRoots }) })
  const sdk = sdkRoot === null ? null : scanAndroidSdk(sdkRoot)
  const adbPath = sdk?.adbPath ?? input.resolve('adb')
  let adbVersion: string | null = null
  if (adbPath !== null) {
    const result = await runSafely(input.run, adbPath, ['version'])
    adbVersion = parseAdbVersion(`${result.stdout}\n${result.stderr}`)
  }

  // Discovery is not permission to execute Gradle, Kotlin launchers or workspace-bin scripts.
  // Per-project wrapper/distribution readiness is assessed by planAndroidGradleExecution.
  const gradlePath: string | null = null
  const gradleVersion: string | null = null
  const kotlinPath: string | null = null
  const kotlinVersion: string | null = null

  const avds = listAvds(userHome)
  const emulatorPath = sdk?.emulatorPath ?? null
  // A build needs a platform and build-tools. sdkmanager is a MANAGEMENT gap and is
  // reported separately, so an SDK installed without cmdline-tools is not called missing.
  const sdkReady = sdk !== null && sdk.platforms.length > 0 && sdk.buildTools.length > 0
  const virtualDevice = emulatorPath !== null && (sdk?.systemImages.length ?? 0) > 0 && avds.length > 0

  const missing: string[] = []
  if (!jdk.ready) {
    missing.push('JDK: select an installed JDK with readable release metadata and native java/javac. Required Java version depends on AGP (7.4: JDK 11; 8.6/8.7: JDK 17).')
  }
  if (sdk === null) {
    missing.push('Android SDK: review Project setup to bootstrap official command-line tools into this project\'s managed SDK. No download occurs without approval.')
  } else {
    if (sdk.platforms.length === 0) missing.push(`Android SDK: no platform installed (for example platforms;${ANDROID_DEFAULT_PLATFORM}).`)
    if (sdk.buildTools.length === 0) missing.push(`Android SDK: no build-tools installed (for example build-tools;${ANDROID_DEFAULT_BUILD_TOOLS}).`)
    if (sdk.sdkmanagerPath === null) missing.push('Android SDK: cmdline-tools (sdkmanager) missing; the Android panel cannot list or install packages.')
    if (sdk.adbPath === null) missing.push('Android SDK: platform-tools (adb) missing; devices cannot be discovered.')
  }
  if (gradlePath === null) {
    missing.push('Gradle: project-specific distribution verification is required. A wrapper or PATH command does not prove readiness; no Gradle command is run during status discovery.')
  }
  if (emulatorPath === null) {
    missing.push('Virtual Android Phone (VAVD-M1): the SDK emulator package is not installed.')
  } else if ((sdk?.systemImages.length ?? 0) === 0) {
    missing.push('Virtual Android Phone (VAVD-M2): no system image is installed (Google APIs or Google Play, per availability/licence).')
  } else if (avds.length === 0) {
    missing.push('Virtual Android Phone (VAVD-M2): no AVD exists yet; create a Pixel-style device when the VAVD manager lands.')
  }

  return {
    jdk,
    sdk,
    gradle: { path: gradlePath, version: gradleVersion },
    kotlin: { path: kotlinPath, version: kotlinVersion },
    adb: { path: adbPath, version: adbVersion },
    emulator: { path: emulatorPath, avds },
    ready: { jdk: jdk.ready, sdk: sdkReady, adb: adbPath !== null, gradle: gradlePath !== null, virtualDevice },
    missing
  }
}
