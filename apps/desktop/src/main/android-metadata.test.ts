import * as fs from 'node:fs'
import * as childProcess from 'node:child_process'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { androidProjectSchema } from '@openassist/shared-contracts'
import { ANDROID_MODEL_LIMITS as LIMIT, discoverAndroidProjects, parseAndroidManifest, parseGradleIncludes, parseGradleModel, readAndroidProject, summarizeAndroidProject } from './android-project'

vi.mock('node:child_process', async (original) => {
  const actual = await original<typeof import('node:child_process')>()
  return { ...actual, ...Object.fromEntries(['spawn', 'spawnSync', 'exec', 'execSync', 'execFile', 'execFileSync', 'fork'].map((name) => [name, vi.fn(() => { throw new Error(`Passive discovery attempted ${name}`) })])) }
})
vi.mock('node:fs', async (original) => {
  const actual = await original<typeof import('node:fs')>()
  return { ...actual, openSync: vi.fn(actual.openSync), readSync: vi.fn(actual.readSync), realpathSync: vi.fn(actual.realpathSync), opendirSync: vi.fn(actual.opendirSync), writeFileSync: vi.fn(actual.writeFileSync), mkdirSync: vi.fn(actual.mkdirSync) }
})
const roots: string[] = []
const root = (): string => { const path = fs.mkdtempSync(join(tmpdir(), 'sxclaw-android-metadata-')); roots.push(path); return path }
const file = (base: string, path: string, content = ''): string => { const absolute = join(base, path); fs.mkdirSync(dirname(absolute), { recursive: true }); fs.writeFileSync(absolute, content); return absolute }
const app = 'plugins { id("com.android.application") }\nandroid { namespace = "com.code.app"; compileSdk = 35; defaultConfig { applicationId = "com.installed.app"; minSdk = 24; targetSdk = 35 } }'
const manifest = '<manifest xmlns:android="http://schemas.android.com/apk/res/android"><application><activity android:name=".Main"><intent-filter><action android:name="android.intent.action.MAIN"/><category android:name="android.intent.category.LAUNCHER"/></intent-filter></activity></application></manifest>'
const project = (base: string, prefix = ''): void => {
  file(base, `${prefix}settings.gradle.kts`, 'rootProject.name = "Same name"\ninclude(":app", ":lib")')
  file(base, `${prefix}build.gradle.kts`, 'plugins { id("com.android.application") version "8.7.3" apply false; id("com.android.library") version "8.7.3" apply false }')
  file(base, `${prefix}app/build.gradle.kts`, app)
  file(base, `${prefix}app/src/main/AndroidManifest.xml`, manifest)
  file(base, `${prefix}lib/build.gradle`, "plugins { id 'com.android.library' }\nandroid { namespace 'com.lib' }")
}
afterEach(() => {
  for (const method of [childProcess.spawn, childProcess.spawnSync, childProcess.exec, childProcess.execSync, childProcess.execFile, childProcess.execFileSync, childProcess.fork]) expect(method).not.toHaveBeenCalled()
  vi.restoreAllMocks(); vi.resetAllMocks()
  for (const path of roots.splice(0).reverse()) fs.rmSync(path, { recursive: true, force: true })
})

describe('Android static metadata', () => {
  it('retains app/library identity, literal root AGP version, existing source sets and file coordinates', () => {
    const base = root(); project(base, 'mobile/')
    for (const path of ['main/java/Main.java', 'main/kotlin/Main.kt', 'main/res/values/strings.xml', 'main/assets/data.txt', 'test/kotlin/MainTest.kt', 'androidTest/java/DeviceTest.java', 'debug/res/values/strings.xml']) file(base, `mobile/app/src/${path}`, 'SOURCE_CONTENT_IS_NOT_READ')
    file(base, 'mobile/app/src/debug/AndroidManifest.xml', '<manifest/>')
    file(base, 'mobile/app/build/generated/source/buildConfig/debug/BuildConfig.java', 'GENERATED_NOT_READ')
    vi.mocked(fs.openSync).mockClear(); vi.mocked(fs.writeFileSync).mockClear(); vi.mocked(fs.mkdirSync).mockClear()
    const parsed = readAndroidProject(base, 'mobile')!
    const summary = summarizeAndroidProject(parsed)
    expect(androidProjectSchema.parse(summary)).toEqual(summary)
    expect(summary.modules.map((module) => module.type)).toEqual(['application', 'library'])
    const application = summary.modules[0]!
    expect(application).toMatchObject({ path: 'app', gradlePath: ':app', agpVersion: '8.7.3', buildFile: 'mobile/app/build.gradle.kts', namespace: 'com.code.app', applicationId: 'com.installed.app', launcherActivity: 'com.code.app.Main', variantState: 'static', variants: ['debug', 'release'] })
    expect(application.sourceSets.find((set) => set.kind === 'main')).toMatchObject({ javaRoots: ['mobile/app/src/main/java'], kotlinRoots: ['mobile/app/src/main/kotlin'], resourceRoots: ['mobile/app/src/main/res'], assetRoots: ['mobile/app/src/main/assets'], sourceFiles: ['mobile/app/src/main/java/Main.java', 'mobile/app/src/main/kotlin/Main.kt'] })
    expect(application.sourceSets.find((set) => set.kind === 'unit-test')?.sourceFiles).toEqual(['mobile/app/src/test/kotlin/MainTest.kt'])
    expect(application.sourceSets.find((set) => set.kind === 'android-test')?.sourceFiles).toEqual(['mobile/app/src/androidTest/java/DeviceTest.java'])
    expect(application.sourceSets.find((set) => set.kind === 'generated')).toMatchObject({ readOnly: true, sourceFiles: ['mobile/app/build/generated/source/buildConfig/debug/BuildConfig.java'] })
    expect(application.manifestFiles).toContain('mobile/app/src/debug/AndroidManifest.xml')
    expect(fs.writeFileSync).not.toHaveBeenCalled(); expect(fs.mkdirSync).not.toHaveBeenCalled()
    expect(vi.mocked(fs.openSync).mock.calls.map(([path]) => String(path))).not.toContainEqual(expect.stringMatching(/\.(?:java|kt|txt)$/u))
  })
  it('uses project-scoped identities for same-name modules and reads literal safe directory mappings', () => {
    const base = root(); project(base, 'one/'); project(base, 'two/')
    expect(readAndroidProject(base, 'one')!.modules[0]!.id).not.toBe(readAndroidProject(base, 'two')!.modules[0]!.id)
    file(base, 'settings.gradle.kts', 'include(\n ":feature:app",\n ":shared"\n)\nproject(":feature:app").projectDir = file("actual/app")')
    file(base, 'actual/app/build.gradle.kts', app)
    expect(readAndroidProject(base, '')?.modules[0]).toMatchObject({ path: 'actual/app', gradlePath: ':feature:app' })
  })
  it('does not mistake comments, strings or unapplied plugins for app modules', () => {
    for (const text of ['plugins { id("java") } // com.android.application', 'val message = "com.android.application"', 'plugins { id("com.android.application") version "8.7.3" apply false }', '/* plugins { id("com.android.application") } */']) expect(parseGradleModel(text).isAndroid).toBe(false)
    expect(parseGradleIncludes('// include(":ghost")\ninclude(\n ":app",\n ":lib"\n)')).toEqual(['app', 'lib'])
  })
  it('does not promote nested blocks into build types and reports dynamic/flavor targets as unresolved', () => {
    expect(parseGradleModel(`${app}\nandroid {}`).variantState).toBe('unresolved')
    const nested = parseGradleModel('plugins { id("com.android.application") }\nandroid { buildTypes { debug { ndk { abiFilters += "x86_64" } }; release {} } }')
    expect(nested.buildTypes).toEqual(['debug', 'release']); expect(nested.variants).not.toContain('ndk')
    for (const extra of ['productFlavors { create("free") { dimension = "tier" }; create("api24") { dimension = "api" } }', 'variantFilter { ignore = true }', 'if (flag) { buildTypes { create("hidden") {} } }']) {
      const model = parseGradleModel(`plugins { id("com.android.application") }\nandroid { ${extra} }`)
      expect(model.variantState).toBe('unresolved'); expect(model.variants).toEqual([])
    }
  })
  it('refuses literal prefixes of expressions and leaves aliases honest', () => {
    const model = parseGradleModel('plugins { id("com.android.application") }\nandroid { namespace = "${company}.app"; compileSdk = 35 + delta; defaultConfig { applicationId = "com.base" + suffix; minSdk = sdk.min } }')
    expect(model).toMatchObject({ namespace: null, compileSdk: null, applicationId: null, minSdk: null })
    expect(model.notes.join(' ')).toContain('unresolved')
    const base = root(); file(base, 'settings.gradle.kts', 'include(":app")'); file(base, 'app/build.gradle.kts', 'plugins { alias(libs.plugins.android.application) }'); file(base, 'app/src/main/AndroidManifest.xml', manifest)
    expect(readAndroidProject(base, '')?.modules[0]).toMatchObject({ type: 'unknown', model: { variants: [], variantState: 'unresolved' } })
  })
  it('does not return a static prefix for dynamic includes, directory mapping or application suffixes', () => {
    expect(parseGradleIncludes('include(":app" + suffix)')).toEqual([])
    expect(parseGradleIncludes('include(":app", computed)')).toEqual([])
    expect(parseGradleModel(`${app}\nandroid { defaultConfig { applicationIdSuffix = ".debug" } }`).applicationId).toBeNull()
    const base = root(); project(base)
    file(base, 'settings.gradle.kts', 'include(":app", ":lib")\nproject(":app").projectDir = file("app") + other')
    expect(readAndroidProject(base, '')?.modules.map((module) => module.path)).toEqual(['lib'])
    file(base, 'settings.gradle.kts', 'include(":app", ":lib")')
    file(base, 'build.gradle.kts', 'subprojects { afterEvaluate { println("custom") } }')
    expect(readAndroidProject(base, '')?.modules.every((module) => module.model.variantState === 'unresolved')).toBe(true)
  })
  it('supports a root application alongside included library modules', () => {
    const base = root(); file(base, 'settings.gradle', 'include ":lib"'); file(base, 'build.gradle', app); file(base, 'lib/build.gradle', "plugins { id 'com.android.library' }")
    expect(readAndroidProject(base, '')?.modules.map((module) => module.path)).toEqual(['', 'lib'])
  })
})

describe('Android canonical confinement and budgets', () => {
  it('rejects unsafe included paths and mappings before any outside metadata read', () => {
    const base = root(); const outside = root(); project(base)
    file(base, 'settings.gradle.kts', `include(":..:external", ":app", ":nul")\nproject(":app").projectDir = file("../external")`)
    vi.mocked(fs.openSync).mockClear()
    expect(readAndroidProject(base, '')).toBeNull()
    expect(parseGradleIncludes('include(":..:external", ":safe", ":C::escape", ":nul")')).toEqual(['safe'])
    expect(vi.mocked(fs.openSync).mock.calls.every(([path]) => String(path).startsWith(base))).toBe(true)
    expect(readAndroidProject(base, outside)).toBeNull()
  })
  it('refuses module/source junctions and canonical escapes even for regular-looking entries', async () => {
    const base = root(); const outside = root(); project(base)
    file(outside, 'build.gradle.kts', app)
    fs.symlinkSync(outside, join(base, 'linked'), process.platform === 'win32' ? 'junction' : 'dir')
    file(base, 'settings.gradle.kts', 'include(":app", ":linked")')
    fs.symlinkSync(outside, join(base, 'app/src/main/java'), process.platform === 'win32' ? 'junction' : 'dir')
    expect(readAndroidProject(base, '')?.modules.map((module) => module.path)).toEqual(['app'])
    expect(readAndroidProject(base, '')?.modules[0]?.sourceSets[0]?.javaRoots).toEqual([])
    const original = (await vi.importActual<typeof import('node:fs')>('node:fs')).realpathSync
    vi.mocked(fs.realpathSync).mockImplementation(((path: fs.PathLike) => String(path).endsWith('build.gradle.kts') ? join(outside, 'build.gradle.kts') : original(path)) as typeof fs.realpathSync)
    expect(readAndroidProject(base, '')).toBeNull()
  })
  it('refuses oversized metadata and malformed/deep DSL without opening full contents', () => {
    const base = root(); project(base)
    file(base, 'app/build.gradle.kts', ' '.repeat(LIMIT.fileBytes + 1))
    vi.mocked(fs.openSync).mockClear()
    expect(readAndroidProject(base, '')?.modules.map((module) => module.path)).toEqual(['lib'])
    expect(vi.mocked(fs.openSync).mock.calls.map(([path]) => String(path))).not.toContain(join(base, 'app/build.gradle.kts'))
    expect(parseGradleModel(`${app}${'{'.repeat(LIMIT.depth + 1)}`).variantState).toBe('unresolved')
    expect(parseGradleModel(' '.repeat(LIMIT.fileBytes + 1)).notes.join(' ')).toContain('limit')
  })
  it('streams and caps directory entries rather than reading an unbounded directory', async () => {
    const base = root(); project(base)
    const real = (await vi.importActual<typeof import('node:fs')>('node:fs')).opendirSync
    let reads = 0
    vi.mocked(fs.opendirSync).mockImplementation(((path: fs.PathLike, options?: fs.OpenDirOptions) => String(path) === base ? { readSync: () => { reads += 1; return { name: `junk${reads}`, isFile: () => true, isDirectory: () => false, isSymbolicLink: () => false } }, closeSync: () => undefined } : real(path, options)) as typeof fs.opendirSync)
    expect(discoverAndroidProjects(base)).toEqual([])
    expect(reads).toBe(LIMIT.entriesPerDirectory)
  })
  it('caps cumulative manifest bytes across modules', () => {
    const base = root()
    file(base, 'settings.gradle.kts', `include(${Array.from({ length: 12 }, (_, i) => `":m${i}"`).join(',')})`)
    for (let i = 0; i < 12; i += 1) file(base, `m${i}/build.gradle.kts`, `${app}\n/*${'x'.repeat(450_000)}*/`)
    vi.mocked(fs.readSync).mockClear()
    const parsed = readAndroidProject(base, '')!
    expect(parsed.modules.length).toBeLessThan(12)
    expect(parsed.notes.join(' ')).toContain('byte limit')
    const readBytes = vi.mocked(fs.readSync).mock.results.reduce((sum, result) => sum + (result.type === 'return' && typeof result.value === 'number' ? result.value : 0), 0)
    expect(readBytes).toBeLessThanOrEqual(LIMIT.totalBytes)
  })
  it('refuses content when the opened file changed and never reads the replacement', async () => {
    const base = root(); project(base)
    const actual = await vi.importActual<typeof import('node:fs')>('node:fs')
    const original = actual.openSync
    vi.mocked(fs.openSync).mockImplementation(((path: fs.PathLike, flags: string | number, mode?: fs.Mode) => {
      if (String(path) === join(base, 'app/build.gradle.kts')) fs.writeFileSync(path, `${app} // changed`)
      return original(path, flags, mode)
    }) as typeof fs.openSync)
    const parsed = readAndroidProject(base, '')!
    expect(parsed.modules.map((module) => module.path)).toEqual(['lib'])
    expect(parsed.notes.join(' ')).toContain('changed while opening')
  })
  it('caps module lists and reports omitted metadata', () => {
    const base = root()
    file(base, 'settings.gradle.kts', `include(${Array.from({ length: 34 }, (_, i) => `":m${i}"`).join(',')})`)
    for (let i = 0; i < 34; i += 1) file(base, `m${i}/build.gradle.kts`, app)
    const parsed = readAndroidProject(base, '')!
    expect(parsed.modules).toHaveLength(LIMIT.modules)
    expect(parsed.notes.join(' ')).toContain('module limit')
    expect(androidProjectSchema.safeParse(summarizeAndroidProject(parsed)).success).toBe(true)
  })
})

describe('Declared Android manifest launcher', () => {
  it('requires a single real intent filter, known namespace for relative names and unambiguous activity', () => {
    expect(parseAndroidManifest(manifest, 'com.code.app')).toEqual({ packageName: 'com.code.app', launcherActivity: 'com.code.app.Main' })
    expect(parseAndroidManifest(manifest).launcherActivity).toBeNull()
    expect(parseAndroidManifest(manifest.replace('<category ', '</intent-filter><intent-filter><category '), 'com.code.app').launcherActivity).toBeNull()
    expect(parseAndroidManifest(manifest.replace('android:name=".Main"', 'android:name=".Main" android:enabled="false"'), 'com.code.app').launcherActivity).toBeNull()
    expect(parseAndroidManifest(manifest.replace('android:name=".Main"', 'android:name="${applicationId}.Main"'), 'com.code.app').launcherActivity).toBeNull()
  })
  it('refuses DTDs, external entities and malformed XML without resolving them', () => {
    for (const text of [`<!DOCTYPE manifest [<!ENTITY x SYSTEM "file:///secret">]>${manifest}`, manifest.replace('</application>', '</wrong>'), manifest.replace('android:name=".Main"', 'android:name="&external;"')]) expect(parseAndroidManifest(text, 'com.code.app')).toEqual({ packageName: null, launcherActivity: null })
  })
})
