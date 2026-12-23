import { afterEach, expect, test, vi } from 'vitest'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, utimesSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { zipSync } from 'fflate'
import { AndroidBuildSession } from './android-build-session'
import { androidArtifactHash, androidArtifactIdentity, captureAndroidSourceFingerprint, parseApkBadging, type AndroidInspectedArtifact } from './android-artifact'
import { AndroidDeviceService } from './android-device'
import { confirmProjectRestore } from './project-restore-consent'
import type { AndroidGradlePlan } from './android-gradle'
const roots: string[] = []
afterEach(() => { for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true }) })
const root = () => {
  const value = mkdtempSync(join(tmpdir(), 'sxclaw-x-build-')); roots.push(value)
  mkdirSync(join(value, 'app', 'src', 'main'), { recursive: true })
  writeFileSync(join(value, 'settings.gradle'), "include ':app'\n")
  writeFileSync(join(value, 'app', 'build.gradle'), "plugins { id 'com.android.application' }\nandroid { namespace 'sample.app'; compileSdk 35; defaultConfig { applicationId 'sample.app'; minSdk 26 } }\n")
  writeFileSync(join(value, 'app', 'src', 'main', 'AndroidManifest.xml'), '<manifest package="sample.app"><application/></manifest>')
  writeFileSync(join(value, 'app', 'src', 'main', 'Main.kt'), 'class Main {}')
  return value
}
const ready = (cwd: string): AndroidGradlePlan => ({ ok: true, ready: true, argv: ['java', 'verified'], cwd, env: {}, blockers: [], notes: [], identity: null, gradleVersion: '8.9', agpVersion: '8.7.3', jdkMajor: 17, distributionState: 'verified', taskPreview: ':app:assembleDebug', metadataFingerprint: 'fixture' })
const request = { project: '', module: 'app', variant: 'debug' }
const completion = (state: 'passed' | 'failed' | 'stopped') => ({ run: { id: 'owned-run', taskId: 'android:build', label: 'Android', state, exitCode: state === 'passed' ? 0 : 1, startedAt: 1, durationMs: 10 }, output: 'real runner output' })

test.each(['failed', 'stopped'] as const)('a %s build never inspects or returns a surviving old APK', async (state) => {
  const workspace = root(); const inspect = vi.fn()
  const session = new AndroidBuildSession({ root: () => workspace, trusted: () => true, environment: () => ({}), plan: async () => ready(workspace), tasks: { runAndroidToCompletion: async () => completion(state) }, inspect })
  const result = await session.build(request)
  expect(result.state).toBe(state); expect(result.apk).toBeNull(); expect(inspect).not.toHaveBeenCalled()
})
test('an expired Gradle build keeps its diagnostic output and explains the timeout', async () => {
  const workspace = root()
  const failed = completion('failed')
  const session = new AndroidBuildSession({
    root: () => workspace, trusted: () => true, environment: () => ({}), plan: async () => ready(workspace),
    tasks: { runAndroidToCompletion: async () => ({ ...failed, run: { ...failed.run, reason: 'timeout' } }) }
  })
  const result = await session.build(request)
  expect(result.output).toContain('real runner output')
  expect(result.output).toContain('Android build timed out')
  expect(result.apk).toBeNull()
})
test('blocked/untrusted plans create no managed task and cannot be cancelled into success', async () => {
  const workspace = root(); const run = vi.fn(async () => completion('passed'))
  const session = new AndroidBuildSession({ root: () => workspace, trusted: () => true, environment: () => ({}), plan: async () => ({ ...ready(workspace), ready: false, ok: false, blockers: [{ code: 'E-DISTRIBUTION', message: 'No local distribution' }] }), tasks: { runAndroidToCompletion: run } })
  await expect(session.build(request)).rejects.toMatchObject({ code: 'E-DISTRIBUTION' }); expect(run).not.toHaveBeenCalled()
  expect(session.cancel()).toBe(false)
})
test('Stop remains attached to the owned running task, preserves output and clears artifact evidence', async () => {
  const workspace = root()
  const run = vi.fn(async (_input, signal?: AbortSignal) => await new Promise<ReturnType<typeof completion>>((resolve) => signal?.addEventListener('abort', () => resolve(completion('stopped')), { once: true })))
  const session = new AndroidBuildSession({ root: () => workspace, trusted: () => true, environment: () => ({}), plan: async () => ready(workspace), tasks: { runAndroidToCompletion: run } })
  const pending = session.build(request)
  await vi.waitFor(() => expect(run).toHaveBeenCalledOnce())
  expect(session.cancel()).toBe(true)
  const result = await pending
  expect(result.state).toBe('stopped'); expect(result.apk).toBeNull()
})
test('workspace replacement rejects a late result and aborts only the old task', async () => {
  let workspace = root(); const next = root(); let resolveRun!: (value: ReturnType<typeof completion>) => void
  const run = vi.fn(async () => await new Promise<ReturnType<typeof completion>>((resolve) => { resolveRun = resolve }))
  const session = new AndroidBuildSession({ root: () => workspace, trusted: () => true, environment: () => ({}), plan: async () => ready(workspace), tasks: { runAndroidToCompletion: run } })
  const pending = session.build(request)
  await vi.waitFor(() => expect(run).toHaveBeenCalledOnce())
  workspace = next; session.workspaceChanged(); resolveRun(completion('passed'))
  await expect(pending).rejects.toMatchObject({ code: 'E-ANDROID-WORKSPACE' })
  await expect(session.launchTarget('emulator-5554', 'sample.app')).rejects.toThrow(/Install/u)
})
test('package identity only comes from official badging output and APK hash detects replacement', async () => {
  const workspace = root(); writeFileSync(join(workspace, 'a.apk'), 'PK\x03\x04first')
  const before = await androidArtifactHash(workspace, 'a.apk')
  writeFileSync(join(workspace, 'a.apk'), 'PK\x03\x04second')
  expect(await androidArtifactHash(workspace, 'a.apk')).not.toBe(before)
  expect(parseApkBadging("package: name='sample.app' versionCode='1'\nsdkVersion:'26'\nlaunchable-activity: name='sample.app.Main'\n")).toEqual({ packageName: 'sample.app', minSdk: 26, activity: 'sample.app.Main' })
  expect(parseApkBadging('my-signed.apk')).toBeNull()
})
test.each(['unauthorized', 'offline'] as const)('ADB refuses a selected %s device without any mutation', async (state) => {
  const run = vi.fn(async () => ({ stdout: `List of devices attached\nserial ${state}\n`, stderr: '', exitCode: 0 }))
  const service = new AndroidDeviceService({ adbPath: 'fixture-adb', run })
  await expect(service.requireOnline('serial')).rejects.toMatchObject({ code: 'E-ANDROID-DEVICE' })
  expect(run.mock.calls).toHaveLength(1)
})
test('emulator readiness requires boot and minimum API, not process existence', async () => {
  const outputs = ['emulator-5554 device', '0']; const run = vi.fn(async () => ({ stdout: outputs.shift() ?? '', stderr: '', exitCode: 0 }))
  await expect(new AndroidDeviceService({ adbPath: 'fixture-adb', run }).requireOnline('emulator-5554', 26)).rejects.toMatchObject({ code: 'E-ANDROID-BOOT' })
  expect(run).toHaveBeenCalledTimes(2)
})
test('restore denial and changed authorization prevent continuation', async () => {
  await expect(confirmProjectRestore({ project: 'App.csproj', current: () => 'owner', confirm: async () => false })).rejects.toThrow(/not approved/u)
  let owner: string | null = 'owner'
  await expect(confirmProjectRestore({ project: 'App.csproj', current: () => owner, confirm: async () => { owner = null; return true } })).rejects.toThrow(/changed/u)
})

function deferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>((done) => { resolve = done })
  return { promise, resolve }
}
const apkPath = 'app/build/outputs/apk/debug/app-debug.apk'
async function fixtureArtifact(workspace: string): Promise<AndroidInspectedArtifact> {
  mkdirSync(join(workspace, 'app/build/outputs/apk/debug'), { recursive: true })
  writeFileSync(join(workspace, apkPath), 'PK\x03\x04approved fixture APK')
  const value = await androidArtifactIdentity(workspace, apkPath)
  return { apk: { path: apkPath, bytes: value.bytes, unsigned: null, signature: 'unknown', packageName: 'sample.app', sha256: value.sha256, inspection: 'aapt-badging' }, fileIdentity: value.fileIdentity, activity: 'sample.app.Main', minSdk: 26 }
}
function fixtureSession(workspace: string, artifact: AndroidInspectedArtifact, options: Partial<ConstructorParameters<typeof AndroidBuildSession>[0]> = {}) {
  return new AndroidBuildSession({ root: () => workspace, trusted: () => true, environment: () => ({}), plan: async () => ready(workspace), tasks: { runAndroidToCompletion: async () => completion('passed') }, inspect: async () => artifact, ...options })
}
test('cancel during inspector discards its late artifact and returns stopped', async () => {
  const workspace = root(); const artifact = await fixtureArtifact(workspace)
  const entered = deferred<void>(); const pendingInspect = deferred<AndroidInspectedArtifact>()
  const session = fixtureSession(workspace, artifact, { inspect: async ({ signal }) => { expect(signal).toBeDefined(); entered.resolve(); return await pendingInspect.promise } })
  const pending = session.build(request); await entered.promise
  expect(session.cancel()).toBe(true); pendingInspect.resolve(artifact)
  expect(await pending).toMatchObject({ state: 'stopped', apk: null, exitCode: null })
  await expect(session.artifactForInstall(apkPath)).rejects.toMatchObject({ code: 'E-ANDROID-ARTIFACT' })
})
test('trust revocation during inspector cannot publish a receipt', async () => {
  const workspace = root(); const artifact = await fixtureArtifact(workspace); let trusted = true
  const entered = deferred<void>(); const pendingInspect = deferred<AndroidInspectedArtifact>()
  const session = fixtureSession(workspace, artifact, { trusted: () => trusted, inspect: async () => { entered.resolve(); return await pendingInspect.promise } })
  const pending = session.build(request); await entered.promise
  trusted = false; pendingInspect.resolve(artifact)
  await expect(pending).rejects.toMatchObject({ code: 'E-ANDROID-TRUST' })
})
test('workspace A→B→A while old inspector waits rejects result and retains mutation lock', async () => {
  const first = root(); let workspace = first; const second = root(); const artifact = await fixtureArtifact(first)
  const entered = deferred<void>(); const pendingInspect = deferred<AndroidInspectedArtifact>()
  const session = fixtureSession(first, artifact, { root: () => workspace, inspect: async () => { entered.resolve(); return await pendingInspect.promise } })
  const pending = session.build(request); await entered.promise
  workspace = second; session.workspaceChanged(); workspace = first; session.workspaceChanged()
  await expect(session.build(request)).rejects.toMatchObject({ code: 'E-ANDROID-BUSY' })
  pendingInspect.resolve(artifact)
  await expect(pending).rejects.toMatchObject({ code: 'E-ANDROID-WORKSPACE' })
})
test('owner generation detects A→B→A without an intervening session observation', async () => {
  const workspace = root(); let generation = 1; const artifact = await fixtureArtifact(workspace)
  const entered = deferred<void>(); const pendingInspect = deferred<AndroidInspectedArtifact>()
  const session = fixtureSession(workspace, artifact, { generation: () => generation, inspect: async () => { entered.resolve(); return await pendingInspect.promise } })
  const pending = session.build(request); await entered.promise; generation += 2; pendingInspect.resolve(artifact)
  await expect(pending).rejects.toMatchObject({ code: 'E-ANDROID-WORKSPACE' })
})
test.each(['build', 'inspection'] as const)('live source changes during %s never publish a receipt', async (stage) => {
  const workspace = root(); const artifact = await fixtureArtifact(workspace)
  const change = () => writeFileSync(join(workspace, 'app/src/main/Main.kt'), 'class Changed {}')
  const inspect = vi.fn(async () => { if (stage === 'inspection') change(); return artifact })
  const session = fixtureSession(workspace, artifact, { inspect, tasks: { runAndroidToCompletion: async () => { if (stage === 'build') change(); return completion('passed') } } })
  expect((await session.build(request)).apk).toBeNull()
  if (stage === 'build') expect(inspect).not.toHaveBeenCalled()
})
test.each(['test', 'clean'] as const)('%s never inspects application output', async (action) => {
  const workspace = root(); const inspect = vi.fn(); const session = fixtureSession(workspace, await fixtureArtifact(workspace), { inspect })
  expect((await session.build({ ...request, action })).apk).toBeNull(); expect(inspect).not.toHaveBeenCalled()
})
test('library assemble never calls APK inspector', async () => {
  const workspace = root(); writeFileSync(join(workspace, 'app/build.gradle'), "plugins { id 'com.android.library' }\n")
  const inspect = vi.fn(); const session = fixtureSession(workspace, await fixtureArtifact(workspace), { inspect })
  expect((await session.build(request)).apk).toBeNull(); expect(inspect).not.toHaveBeenCalled()
})
test('old UP-TO-DATE APK cannot be attributed to a newer completed task', async () => {
  const workspace = root(); const artifact = await fixtureArtifact(workspace)
  const session = fixtureSession(workspace, artifact, { tasks: { runAndroidToCompletion: async () => ({ ...completion('passed'), run: { ...completion('passed').run, startedAt: Date.now() + 1000 } }) } })
  expect((await session.build(request)).apk).toBeNull()
})
test('receipt replacement while hash is pending refuses old reference without clearing newer receipt', async () => {
  const workspace = root(); const artifact = await fixtureArtifact(workspace)
  const entered = deferred<void>(); const pendingHash = deferred<void>(); let pauseNext = false
  const session = fixtureSession(workspace, artifact, { artifactIdentity: async (...args) => {
    const value = await androidArtifactIdentity(...args)
    if (pauseNext) { pauseNext = false; entered.resolve(); await pendingHash.promise }
    return value
  } })
  await session.build(request); pauseNext = true
  const pending = session.artifactForInstall(apkPath); await entered.promise
  await session.build(request); pendingHash.resolve()
  await expect(pending).rejects.toMatchObject({ code: 'E-ANDROID-ARTIFACT' })
  expect((await session.artifactForInstall(apkPath)).apk.sha256).toBe(artifact.apk.sha256)
})
test.each(['source', 'configuration', 'apk'] as const)('%s modification invalidates receipt and installed launch target', async (kind) => {
  const workspace = root(); const artifact = await fixtureArtifact(workspace); const session = fixtureSession(workspace, artifact)
  await session.build(request); const deployment = await session.reserveDeployment(apkPath)
  session.installed('emulator-5554', deployment.artifact); deployment.release()
  const path = join(workspace, kind === 'source' ? 'app/src/main/Main.kt' : kind === 'configuration' ? 'settings.gradle' : apkPath)
  writeFileSync(path, kind === 'apk' ? 'PK\x03\x04replacement APK' : `${readFileSync(path, 'utf8')}\n// changed`)
  await expect(session.launchTarget('emulator-5554', 'sample.app')).rejects.toMatchObject({ code: 'E-ANDROID-ARTIFACT' })
  await expect(session.artifactForInstall(apkPath)).rejects.toMatchObject({ code: 'E-ANDROID-ARTIFACT' })
})
test('bounded fingerprint includes actual same-size source bytes despite restored mtime', async () => {
  const workspace = root(); const input = { ...request, root: workspace }; const path = join(workspace, 'app/src/main/Main.kt')
  const first = await captureAndroidSourceFingerprint(input)
  writeFileSync(path, 'class Next {}'); utimesSync(path, 1, 1)
  const second = await captureAndroidSourceFingerprint(input)
  expect(first.sha256).not.toBe(second.sha256); expect(first.files).toBeGreaterThanOrEqual(4)
  expect(first.scope).toBe('bounded-project-files-not-evaluated-gradle-graph')
})
test('reservation blocks concurrent builds and deploys until explicit idempotent release', async () => {
  const workspace = root(); const artifact = await fixtureArtifact(workspace); const session = fixtureSession(workspace, artifact)
  await session.build(request)
  const pending = session.reserveDeployment(apkPath)
  await expect(session.build(request)).rejects.toMatchObject({ code: 'E-ANDROID-BUSY' })
  await expect(session.reserveDeployment(apkPath)).rejects.toMatchObject({ code: 'E-ANDROID-BUSY' })
  const reservation = await pending; reservation.release(); reservation.release()
  await expect(reservation.assertCurrent()).rejects.toMatchObject({ code: 'E-ANDROID-ARTIFACT' })
  expect((await session.build(request)).apk).not.toBeNull()
})
test('private staging preserves approved bytes outside workspace and only inspected installed serial can launch', async () => {
  const workspace = root(); const artifact = await fixtureArtifact(workspace); const session = fixtureSession(workspace, artifact)
  await session.build(request); const reservation = await session.reserveDeployment(apkPath)
  const prepared = await session.prepareDeployment(reservation.artifact)
  try {
    expect(prepared.path.startsWith(workspace)).toBe(false)
    expect(readFileSync(prepared.path)).toEqual(readFileSync(join(workspace, apkPath)))
    await prepared.assertCurrent(); await reservation.assertCurrent()
    session.installed('emulator-5554', reservation.artifact)
    await expect(session.launchTarget('emulator-5556', 'sample.app')).rejects.toMatchObject({ code: 'E-ANDROID-INSTALL-REQUIRED' })
    expect(await session.launchTarget('emulator-5554', 'sample.app')).toEqual({ serial: 'emulator-5554', packageName: 'sample.app', activity: 'sample.app.Main' })
    writeFileSync(join(workspace, apkPath), 'PK\x03\x04changed original')
    expect(readFileSync(prepared.path).toString()).toBe('PK\x03\x04approved fixture APK')
    await expect(reservation.assertCurrent()).rejects.toMatchObject({ code: 'E-ANDROID-ARTIFACT' })
  } finally { await prepared.cleanup(); reservation.release() }
  await prepared.cleanup()
})
test('unknown launch activity is not guessed from source manifest', async () => {
  const workspace = root(); const artifact = { ...await fixtureArtifact(workspace), activity: null }; const session = fixtureSession(workspace, artifact)
  await session.build(request); const reservation = await session.reserveDeployment(apkPath)
  try {
    session.installed('emulator-5554', reservation.artifact)
    await expect(session.launchTarget('emulator-5554', 'sample.app')).rejects.toMatchObject({ code: 'E-ANDROID-LAUNCH-UNRESOLVED' })
  } finally { reservation.release() }
})
test('launch reservation retains exact installed target and prevents build/install until release', async () => {
  const workspace = root(); const session = fixtureSession(workspace, await fixtureArtifact(workspace))
  await session.build(request); const installation = await session.reserveDeployment(apkPath)
  session.installed('emulator-5554', installation.artifact); installation.release()
  const pending = session.reserveLaunch('emulator-5554', 'sample.app')
  await expect(session.build(request)).rejects.toMatchObject({ code: 'E-ANDROID-BUSY' })
  const launch = await pending
  try {
    expect(launch.target).toEqual({ serial: 'emulator-5554', packageName: 'sample.app', activity: 'sample.app.Main' })
    await launch.assertCurrent()
    await expect(session.reserveDeployment(apkPath)).rejects.toMatchObject({ code: 'E-ANDROID-BUSY' })
    session.workspaceChanged()
    await expect(launch.assertCurrent()).rejects.toMatchObject({ code: 'E-ANDROID-WORKSPACE' })
  } finally { launch.release() }
})
test.each(['source', 'apk'] as const)('%s changes while deployment APK hash waits invalidate the reservation', async (kind) => {
  const workspace = root(); const artifact = await fixtureArtifact(workspace)
  const entered = deferred<void>(); const paused = deferred<void>(); let pause = false
  const session = fixtureSession(workspace, artifact, { artifactIdentity: async (...args) => {
    const value = await androidArtifactIdentity(...args)
    if (pause) { pause = false; entered.resolve(); await paused.promise }
    return value
  } })
  await session.build(request); const reservation = await session.reserveDeployment(apkPath)
  try {
    pause = true; const pending = reservation.assertCurrent(); await entered.promise
    writeFileSync(join(workspace, kind === 'source' ? 'app/src/main/Main.kt' : apkPath), kind === 'source' ? 'class LiveChange {}' : 'PK\x03\x04changed during validation'); paused.resolve()
    await expect(pending).rejects.toMatchObject({ code: 'E-ANDROID-ARTIFACT' })
  } finally { reservation.release() }
})
test('released reservation cannot become current again after pending hash validation', async () => {
  const workspace = root(); const artifact = await fixtureArtifact(workspace)
  const entered = deferred<void>(); const paused = deferred<void>(); let pause = false
  const session = fixtureSession(workspace, artifact, { artifactIdentity: async (...args) => {
    const value = await androidArtifactIdentity(...args)
    if (pause) { pause = false; entered.resolve(); await paused.promise }
    return value
  } })
  await session.build(request); const reservation = await session.reserveDeployment(apkPath)
  pause = true; const pending = reservation.assertCurrent(); await entered.promise
  reservation.release(); paused.resolve()
  await expect(pending).rejects.toMatchObject({ code: 'E-ANDROID-ARTIFACT' })
})

test('only fresh, unique application bundles with base metadata get a packaging result', async () => {
  const workspace = root()
  const output = join(workspace, 'app/build/outputs/bundle/debug')
  mkdirSync(output, {recursive:true})
  const bundle = join(output, 'demo.aab')
  const content = zipSync({
    'BundleConfig.pb': Uint8Array.of(1),
    'base/manifest/AndroidManifest.xml': Uint8Array.of(2)
  })
  let state: 'passed' | 'failed' | 'stopped' = 'passed'
  const session = new AndroidBuildSession({
    root: () => workspace, trusted: () => true, environment: () => ({}),
    plan: async () => ready(workspace),
    tasks: {runAndroidToCompletion: async () => completion(state)}
  })
  const build = () => session.build({...request, action:'bundle'})
  writeFileSync(bundle, content)
  const result = await build()
  expect(result.bundle).toMatchObject({path:'app/build/outputs/bundle/debug/demo.aab', entries:2, bytes:content.length})
  expect(result.bundle?.sha256).toBe(await androidArtifactHash(workspace, 'app/build/outputs/bundle/debug/demo.aab'))
  expect(result.apk).toBeNull()
  state = 'failed'
  expect((await build()).bundle).toBeUndefined()
  state = 'stopped'
  expect((await build()).bundle).toBeUndefined()
  state = 'passed'
  utimesSync(bundle, new Date(0), new Date(0))
  expect((await build()).bundle).toBeUndefined()
  writeFileSync(bundle, zipSync({'BundleConfig.pb':Uint8Array.of(1)}))
  expect((await build()).bundle).toBeUndefined()
  writeFileSync(bundle, content)
  writeFileSync(join(output,'ambiguous.aab'),content)
  expect((await build()).bundle).toBeUndefined()
})
