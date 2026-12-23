/** Explicit protocol/planning fixtures ONLY. No fixture is an official JDK/Gradle runtime acceptance. */
import { createHash } from 'node:crypto'
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { zipSync } from 'fflate'
import { afterEach, describe, expect, it } from 'vitest'
import { ANDROID_GRADLE_OFFLINE_ARGS, androidCompatibility, planAndroidGradleExecution, validateAndroidGradleWrapper, verifyAndroidGradleDistribution, type AndroidGradleInput } from './android-gradle'

const roots: string[] = []
const file = (path: string, contents: string | Uint8Array): void => { mkdirSync(dirname(path), { recursive: true }); writeFileSync(path, contents) }
const nativeHeader = (): Buffer => process.platform === 'win32' ? Buffer.from('MZ\0\0protocol-fixture') : process.platform === 'darwin' ? Buffer.from([0xcf, 0xfa, 0xed, 0xfe]) : Buffer.from([0x7f, 0x45, 0x4c, 0x46])
function fixture(options: { version?: string; agp?: string; jdk?: number; buildTools?: string } = {}) {
  const base = mkdtempSync(join(tmpdir(), 'sxclaw-gradle-planning-'))
  roots.push(base)
  const root = join(base, 'workspace'); const project = 'nested project'; const cwd = join(root, project)
  const version = options.version ?? '8.7'; const agp = options.agp ?? '8.6.1'
  file(join(cwd, 'settings.gradle.kts'), 'rootProject.name = "Protocol Fixture"\ninclude(":app", ":lib")')
  file(join(cwd, 'app/build.gradle.kts'), `plugins { id("com.android.application") version "${agp}" }\nandroid { compileSdk = 35 }`)
  file(join(cwd, 'lib/build.gradle.kts'), `plugins { id("com.android.library") version "${agp}" }\nandroid { compileSdk = 35 }`)
  const home = join(base, 'local installation', `gradle-${version}`)
  const files: Record<string, Uint8Array> = {}
  for (const name of ['bin/gradle', 'bin/gradle.bat', 'LICENSE', 'NOTICE', `lib/gradle-launcher-${version}.jar`, `lib/gradle-core-${version}.jar`, `lib/gradle-core-api-${version}.jar`, `lib/plugins/gradle-test-kit-${version}.jar`]) {
    const bytes = Buffer.from(`protocol fixture, not executable: ${name}`)
    files[`gradle-${version}/${name}`] = bytes
    file(join(home, name), bytes)
  }
  const zip = zipSync(files)
  const archive = join(dirname(home), `gradle-${version}-bin.zip`)
  file(archive, zip)
  const sha = createHash('sha256').update(zip).digest('hex')
  const properties = `distributionUrl=https\\://services.gradle.org/distributions/gradle-${version}-bin.zip\ndistributionSha256Sum=${sha}\ndistributionBase=GRADLE_USER_HOME\ndistributionPath=wrapper/dists\nzipStoreBase=GRADLE_USER_HOME\nzipStorePath=wrapper/dists\nvalidateDistributionUrl=true\n`
  file(join(cwd, 'gradle/wrapper/gradle-wrapper.properties'), properties)
  const jdkHome = join(base, 'jdk')
  file(join(jdkHome, 'release'), `JAVA_VERSION="${options.jdk ?? 17}.0.12"\nIMPLEMENTOR="Protocol fixture"`)
  file(join(jdkHome, 'bin', process.platform === 'win32' ? 'java.exe' : 'java'), nativeHeader())
  file(join(jdkHome, 'bin', process.platform === 'win32' ? 'javac.exe' : 'javac'), nativeHeader())
  const sdk = join(base, 'sdk')
  file(join(sdk, 'platforms/android-35/android.jar'), 'protocol platform fixture')
  for (const name of ['aapt2', 'aapt', 'zipalign']) file(join(sdk, 'build-tools', options.buildTools ?? '34.0.0', process.platform === 'win32' ? `${name}.exe` : name), nativeHeader())
  file(join(sdk, 'build-tools', options.buildTools ?? '34.0.0', 'lib/d8.jar'), 'protocol tools fixture')
  const input: AndroidGradleInput = { root, project, module: 'app', variant: 'debug', action: 'build', trusted: true, env: { JAVA_HOME: jdkHome, ANDROID_HOME: sdk, GRADLE_HOME: home, GRADLE_USER_HOME: join(base, 'gradle-user-home'), USERPROFILE: join(base, 'user'), HOME: join(base, 'user') } }
  return { base, root, cwd, home, archive, properties, jdkHome, sdk, files, input }
}
afterEach(() => { for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true }) })

describe('Session X official compatibility tuples (planning)', () => {
  it.each([['7.4.2', '7.5', 11, '30.0.3'], ['8.6.1', '8.7', 17, '34.0.0'], ['8.7.3', '8.9', 17, '34.0.0']] as const)('uses AGP %s requirements, not universal JDK 17', (agp, gradle, jdk, tools) => {
    expect(androidCompatibility(agp, gradle, jdk)).toMatchObject({ state: 'compatible', buildTools: tools })
    expect(androidCompatibility(agp, gradle, jdk - 1).state).toBe('incompatible')
  })
  it('covers AGP8.5 minimum Gradle and keeps the API34 limit explicit', async () => {
    expect(androidCompatibility('8.5.2', '8.9', 21)).toMatchObject({ state: 'compatible', maxApi: 34, buildTools: '34.0.0' })
    expect(androidCompatibility('8.5.2', '8.7', 22).state).toBe('incompatible')
    const actualTuple = fixture({ agp: '8.5.2', version: '8.9', jdk: 21 })
    const plan = await planAndroidGradleExecution(actualTuple.input)
    expect(plan.blockers).toContainEqual(expect.objectContaining({ code: 'E-ANDROID-SDK-UNRESOLVED', message: expect.stringContaining('officially supports compileSdk up to 34') }))
  })

  it('validates Compose screenshots only for configured modules and never updates references', async () => {
    const {cwd, input} = fixture()
    const preview = {...input, action:'compose-preview' as const}
    expect((await planAndroidGradleExecution(preview)).blockers.some(row => row.code === 'E-ANDROID-COMPOSE')).toBe(true)
    file(join(cwd, 'app/src/screenshotTest/kotlin/Order.kt'), '@PreviewTest')
    const plan = await planAndroidGradleExecution(preview)
    expect(plan.ok).toBe(true)
    expect(plan.argv.at(-1)).toBe(':app:validateDebugScreenshotTest')
    expect(plan.argv).toContain('--offline')
    expect((await planAndroidGradleExecution({...preview, trusted:false})).ok).toBe(false)
  })
  it('compares patch and multi-digit Gradle versions, SDK and JVM requirements', () => {
    expect(androidCompatibility('8.8.2','8.10.1',17).state).toBe('unresolved')
    expect(androidCompatibility('8.8.2','8.10.2',23).state).toBe('compatible')
    expect(androidCompatibility('8.10.0','8.9',17).state).toBe('unresolved')
    expect(androidCompatibility('8.12.2','8.13',24).state).toBe('incompatible')
    expect(androidCompatibility('9.2.0','9.4.1',17)).toMatchObject({state:'compatible', maxApi:37, buildTools:'36.0.0'})
  })
  it('refuses optimistic future, dynamic and unsupported JVM combinations', () => {
    expect(androidCompatibility('9.3.1', '9.3.1', 21).state).toBe('unresolved')
    expect(androidCompatibility('8.7.0-alpha01', '8.9', 17).state).toBe('unresolved')
    expect(androidCompatibility('8.7.3', '9.3.1', 17).state).toBe('unresolved')
    expect(androidCompatibility('7.4.2', '7.5', 21).state).toBe('incompatible')
  })
})

describe('wrapper validation without execution or downloads', () => {
  const sha = 'ab'.repeat(32)
  it.each(['http://services.gradle.org/distributions/gradle-8.7-bin.zip', 'https://evil.test/gradle-8.7-bin.zip', 'https://services.gradle.org.evil.test/distributions/gradle-8.7-bin.zip', 'https://user:pass@services.gradle.org/distributions/gradle-8.7-bin.zip', 'https://services.gradle.org/distributions/gradle-8.7-bin.zip?redirect=evil', 'file:///tmp/gradle-8.7-bin.zip', 'https://services.gradle.org/distributions/../gradle-8.7-bin.zip'])('refuses unsafe distribution URL %s', (url) => {
    expect(validateAndroidGradleWrapper(`distributionUrl=${url}\ndistributionSha256Sum=${sha}`).wrapper).toBeNull()
  })
  it('requires checksum and rejects duplicate/custom escape settings', () => {
    const valid = `distributionUrl=https\\://downloads.gradle.org/distributions/gradle-8.7-bin.zip\ndistributionSha256Sum=${sha}`
    expect(validateAndroidGradleWrapper(valid).wrapper?.version).toBe('8.7')
    for (const additional of ['\ndistributionUrl=https://evil.test', '\ndistributionPath=../../elsewhere', '\nzipStoreBase=PROJECT', '\nvalidateDistributionUrl=false', '\nunknownOption=true']) expect(validateAndroidGradleWrapper(valid + additional).wrapper).toBeNull()
    expect(validateAndroidGradleWrapper(valid.replace(`\ndistributionSha256Sum=${sha}`, '')).wrapper).toBeNull()
  })
})

describe('local distribution provenance (non-runtime protocol fixtures)', () => {
  it('verifies every extracted byte and rejects changed jars and unexpected init scripts', async () => {
    const f = fixture()
    const wrapper = validateAndroidGradleWrapper(f.properties).wrapper!
    await expect(verifyAndroidGradleDistribution(f.home, f.archive, wrapper)).resolves.toMatchObject({ home: f.home })
    file(join(f.home, 'lib/gradle-core-8.7.jar'), 'altered')
    await expect(verifyAndroidGradleDistribution(f.home, f.archive, wrapper)).rejects.toThrow(/bytes/u)
    file(join(f.home, 'lib/gradle-core-8.7.jar'), f.files['gradle-8.7/lib/gradle-core-8.7.jar']!)
    file(join(f.home, 'init.d/unverified.gradle'), 'do not execute')
    await expect(verifyAndroidGradleDistribution(f.home, f.archive, wrapper)).rejects.toThrow(/extra files/u)
  })
  it('does not accept .zip.ok or caches/VERSION as provenance', async () => {
    const f = fixture()
    const missing = join(f.base, 'caches', '9.3.1')
    mkdirSync(missing, { recursive: true })
    file(join(f.home, '.zip.ok'), '')
    const plan = await planAndroidGradleExecution({ ...f.input, env: { ...f.input.env, GRADLE_HOME: missing } })
    expect(plan.ok).toBe(false)
    expect(plan.blockers.some((b) => b.code === 'E-ANDROID-GRADLE-DISTRIBUTION')).toBe(true)
    expect(plan.argv).toEqual([])
  })
  it('rejects distribution checksums, incomplete distributions, and ZIP traversal', async () => {
    const f = fixture()
    const wrapper = validateAndroidGradleWrapper(f.properties).wrapper!
    await expect(verifyAndroidGradleDistribution(f.home, f.archive, { ...wrapper, sha256: '00'.repeat(32) })).rejects.toThrow(/SHA-256/u)
    const invalid = zipSync({ 'gradle-8.7/../escape.jar': Buffer.from('never extract') })
    file(f.archive, invalid)
    await expect(verifyAndroidGradleDistribution(f.home, f.archive, { ...wrapper, sha256: createHash('sha256').update(invalid).digest('hex') })).rejects.toThrow(/unsafe/u)
    const incomplete = zipSync({ 'gradle-8.7/bin/gradle': Buffer.from('missing jars') })
    file(f.archive, incomplete)
    await expect(verifyAndroidGradleDistribution(f.home, f.archive, { ...wrapper, sha256: createHash('sha256').update(incomplete).digest('hex') })).rejects.toThrow(/Incomplete/u)
  })
  it('refuses junctions, including links to a directory still inside the workspace', async () => {
    const f = fixture()
    const alias = join(f.base, 'linked-installation')
    symlinkSync(f.home, alias, process.platform === 'win32' ? 'junction' : 'dir')
    const plan = await planAndroidGradleExecution({ ...f.input, env: { ...f.input.env, GRADLE_HOME: alias } })
    expect(plan.ok).toBe(false)
    expect(plan.distributionState).toBe('invalid')
    const workspaceAlias = join(f.base, 'linked-workspace')
    symlinkSync(f.root, workspaceAlias, process.platform === 'win32' ? 'junction' : 'dir')
    expect((await planAndroidGradleExecution({ ...f.input, root: workspaceAlias })).blockers[0]?.code).toBe('E-ANDROID-PATH')
  })
  it('can use retained verified wrapper cache without bootstrapping the wrapper', async () => {
    const f = fixture()
    const cache = join(f.base, 'gradle-user-home/wrapper/dists/gradle-8.7-bin/hashvalue')
    for (const [name, bytes] of Object.entries(f.files)) file(join(cache, name), bytes)
    // Retain the checksum-pinned archive; re-zipping changes ZIP timestamps.
    copyFileSync(f.archive, join(cache, 'gradle-8.7-bin.zip'))
    const plan = await planAndroidGradleExecution({ ...f.input, env: { ...f.input.env, GRADLE_HOME: undefined } })
    expect(plan.blockers).toEqual([])
    expect(plan.env.GRADLE_HOME).toBe(join(cache, 'gradle-8.7'))
    expect(plan.argv.join(' ')).not.toContain('gradlew')
  })
})

describe('typed Android Gradle planning (never launches a process)', () => {
  it('forces only packaging for the selected application and refuses an untrusted project', async () => {
    const f = fixture()
    const input = { ...f.input, action:'repackage' as const }
    const plan = await planAndroidGradleExecution(input)
    expect(plan.ready).toBe(true)
    expect(plan.argv.slice(-3)).toEqual([':app:packageDebug','--rerun',':app:assembleDebug'])
    expect(plan.argv).toContain('--offline')
    expect((await planAndroidGradleExecution({...input, trusted:false})).ok).toBe(false)
  })
  it.each([['build', [':app:assembleDebug']], ['assemble', [':app:assembleDebug']], ['lint', [':app:lintDebug']], ['bundle', [':app:bundleDebug']], ['test', [':app:testDebugUnitTest']], ['clean', [':app:clean']], ['rebuild', [':app:clean', ':app:assembleDebug']]] as const)('plans %s in exact project cwd', async (action, tasks) => {
    const f = fixture()
    const plan = await planAndroidGradleExecution({ ...f.input, action })
    expect(plan.blockers).toEqual([])
    expect(plan.ready).toBe(true)
    expect(plan.cwd).toBe(f.cwd)
    expect(plan.argv[0]).toBe(join(f.jdkHome, 'bin', process.platform === 'win32' ? 'java.exe' : 'java'))
    expect(plan.argv).toContain('org.gradle.launcher.GradleMain')
    expect(plan.argv).toEqual(expect.arrayContaining([...ANDROID_GRADLE_OFFLINE_ARGS]))
    expect(plan.argv.slice(-tasks.length)).toEqual(tasks)
    expect(plan.identity).toMatchObject({ projectPath: f.input.project, modulePath: 'app', gradlePath: ':app', variant: 'debug', action })
  })
  it('confines stable identities and independently scopes library and application targets', async () => {
    const f = fixture()
    const app = await planAndroidGradleExecution(f.input)
    const lib = await planAndroidGradleExecution({ ...f.input, module: 'lib', variant: 'release' })
    expect(lib.argv.at(-1)).toBe(':lib:assembleRelease')
    expect(lib.identity?.moduleId).not.toBe(app.identity?.moduleId)
    expect((await planAndroidGradleExecution({ ...f.input, project: app.identity!.projectId, module: app.identity!.moduleId })).argv).toEqual(app.argv)
    expect((await planAndroidGradleExecution({ ...f.input, project: '../escape' })).ok).toBe(false)
    expect((await planAndroidGradleExecution({ ...f.input, module: '../escape' })).ok).toBe(false)
  })
  it('refuses untrusted, unsupported variants and generic deployment actions', async () => {
    const f = fixture()
    for (const override of [{ trusted: false }, { variant: 'freeDebug' }, { action: 'installDebug' as never }, { variant: 'debug --refresh-dependencies' }]) {
      const plan = await planAndroidGradleExecution({ ...f.input, ...override })
      expect(plan.ok).toBe(false); expect(plan.argv).toEqual([])
    }
  })
  it('permits explicitly approved network resolution without enabling SDK or JDK auto-install', async () => {
    const f = fixture()
    const offline = await planAndroidGradleExecution(f.input)
    const online = await planAndroidGradleExecution({ ...f.input, allowNetwork: true })
    expect(offline.argv).toContain('--offline')
    expect(online.blockers).toEqual([])
    expect(online.argv).not.toContain('--offline')
    expect(online.argv).toContain('-Dorg.gradle.java.installations.auto-download=false')
    expect(online.argv).toContain('-Pandroid.builder.sdkDownload=false')
  })

  it('strips inherited Java/Gradle injection and does not mutate the caller environment', async () => {
    const f = fixture()
    const env = { ...f.input.env, JAVA_TOOL_OPTIONS: '-javaagent:untrusted.jar', GRADLE_OPTS: '-Dorg.gradle.java.installations.auto-download=true', OPENAI_API_KEY: 'secret' }
    const plan = await planAndroidGradleExecution({ ...f.input, env })
    expect(plan.ok).toBe(true)
    expect(plan.env.JAVA_TOOL_OPTIONS).toBeUndefined(); expect(plan.env.GRADLE_OPTS).toBeUndefined(); expect(plan.env.OPENAI_API_KEY).toBeUndefined()
    expect(env.JAVA_TOOL_OPTIONS).toContain('untrusted')
  })
  it('refuses linked Gradle user homes and unreviewed global init scripts without executing them', async () => {
    const f = fixture()
    const alias = join(f.base, 'linked-home')
    mkdirSync(join(f.base, 'other-home'))
    symlinkSync(join(f.base, 'other-home'), alias, process.platform === 'win32' ? 'junction' : 'dir')
    const linked = await planAndroidGradleExecution({ ...f.input, env: { ...f.input.env, GRADLE_USER_HOME: alias } })
    expect(linked.blockers.some((b) => b.code === 'E-ANDROID-PATH')).toBe(true)
    file(join(f.base, 'gradle-user-home/init.gradle'), 'throw new Error("must not run")')
    const initialized = await planAndroidGradleExecution(f.input)
    expect(initialized.blockers.some((b) => b.code === 'E-ANDROID-GRADLE-INIT')).toBe(true)
    expect(initialized.argv).toEqual([])
  })
  it('rejects conflicting Windows environment aliases rather than choosing a different JDK', async () => {
    const f = fixture()
    const plan = await planAndroidGradleExecution({ ...f.input, env: { ...f.input.env, java_home: join(f.base, 'wrong-jdk') } })
    expect(plan.blockers.some((b) => b.code === 'E-ANDROID-ENV')).toBe(true)
    expect(plan.argv).toEqual([])
  })
  it('refuses sdk.dir conflicts instead of validating one SDK and allowing Gradle to use another', async () => {
    const f = fixture()
    file(join(f.cwd, 'local.properties'), `sdk.dir=${join(f.base, 'different-sdk').replace(/\\/gu, '\\\\').replace(/:/gu, '\\:')}`)
    const plan = await planAndroidGradleExecution(f.input)
    expect(plan.blockers.some((b) => b.code === 'E-ANDROID-SDK-CONFLICT')).toBe(true)
    expect(plan.argv).toEqual([])
  })
  it('reports missing JDK, platform and build tools independently, never optimistic readiness', async () => {
    const f = fixture()
    const plan = await planAndroidGradleExecution({ ...f.input, env: { ...f.input.env, JAVA_HOME: join(f.base, 'missing') } })
    expect(plan.blockers.some((b) => b.code === 'E-ANDROID-JDK')).toBe(true)
    file(join(f.cwd, 'app/build.gradle.kts'), 'plugins { id("com.android.application") version "8.6.1" }\nandroid { compileSdk = 34 }')
    const platform = await planAndroidGradleExecution(f.input)
    expect(platform.blockers.some((b) => b.code === 'E-ANDROID-PLATFORM')).toBe(true)
    expect(platform.missingSdkPackages).toEqual(['platforms;android-34'])
    const absentTools = fixture({ buildTools: '35.0.0' })
    expect((await planAndroidGradleExecution(absentTools.input)).missingSdkPackages).toEqual(['build-tools;34.0.0'])
    expect((await planAndroidGradleExecution(absentTools.input)).blockers.some((b) => b.code === 'E-ANDROID-BUILD-TOOLS')).toBe(true)
  })
})

it('checks a supported literal Build Tools pin, including its exact repair package', async () => {
  const {cwd,input}=fixture({version:'8.9',agp:'8.7.3'})
  const script=join(cwd,'app/build.gradle.kts')
  const pin=(line:string)=>file(script,`plugins { id("com.android.application") version "8.7.3" }
android {
    compileSdk = 35
    ${line}
}`)
  pin('/* buildToolsVersion = "35.0.0" */')
  expect((await planAndroidGradleExecution(input)).missingSdkPackages).toEqual([])
  pin('buildToolsVersion = "34.0.0"')
  expect((await planAndroidGradleExecution(input)).blockers.filter(b=>b.code.includes('BUILD-TOOLS'))).toEqual([])
  pin('buildToolsVersion = "35.0.0"')
  expect((await planAndroidGradleExecution(input)).missingSdkPackages).toEqual(['build-tools;35.0.0'])
  for(const bad of ['some.buildToolsVersion = "35.0.0"', 'buildToolsVersion = tools', 'buildToolsVersion = "30.0.3"', 'buildToolsVersion = "34.0.0" + suffix','buildToolsVersion = "35.0.0"\n    buildToolsVersion = "34.0.0"']){
    pin(bad)
    const plan=await planAndroidGradleExecution(input)
    expect(plan.blockers.some(b=>b.code==='E-ANDROID-BUILD-TOOLS-UNRESOLVED')).toBe(true)
    expect(plan.missingSdkPackages).toEqual([])
  }
})
