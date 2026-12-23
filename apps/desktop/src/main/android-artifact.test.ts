import { afterEach, expect, test, vi } from 'vitest'
import { chmodSync, existsSync, mkdirSync, mkdtempSync, renameSync, rmSync, symlinkSync, truncateSync, utimesSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import {
  ANDROID_ARTIFACT_LIMITS, androidArtifactIdentity, captureAndroidSourceFingerprint, inspectBuiltAndroidApk,
  parseAndroidOutputMetadata, parseApkBadging, prepareAndroidDeployment
} from './android-artifact'
import type { spawnTool } from './android-process'

const owned: string[] = []
afterEach(() => { for (const directory of owned.splice(0)) rmSync(directory, { recursive: true, force: true }) })
function temporary(prefix = 'sxclaw-artifact-'): string { const path = mkdtempSync(join(tmpdir(), prefix)); owned.push(path); return path }
const metadata = (changes: Record<string, unknown> = {}) => ({
  version: 3, artifactType: { type: 'APK', kind: 'Directory' }, applicationId: 'sample.app', variantName: 'debug',
  elements: [{ type: 'SINGLE', filters: [], attributes: [], outputFile: 'app-debug.apk' }], ...changes
})
function fixture() {
  const root = temporary(); const sdk = temporary('sxclaw-sdk-fixture-')
  const output = join(root, 'app/build/outputs/apk/debug'); mkdirSync(output, { recursive: true })
  mkdirSync(join(root, 'app/src/main'), { recursive: true })
  writeFileSync(join(root, 'settings.gradle'), "include ':app'\n")
  writeFileSync(join(root, 'app/build.gradle'), "plugins { id 'com.android.application' }\nandroid { namespace 'sample.app'; compileSdk 35 }\n")
  writeFileSync(join(root, 'app/src/main/Main.kt'), 'class Main {}')
  const apk = join(output, 'app-debug.apk'); const descriptor = join(output, 'output-metadata.json')
  writeFileSync(apk, 'PK\x03\x04test fixture, not an Android acceptance APK')
  writeFileSync(descriptor, JSON.stringify(metadata()))
  const tools = join(sdk, 'build-tools', '35.0.0'); mkdirSync(tools, { recursive: true })
  // Native magic fixtures are NEVER executed. Every inspection test injects run.
  const aapt = join(tools, process.platform === 'win32' ? 'aapt.exe' : 'aapt')
  writeFileSync(aapt, process.platform === 'win32' ? Buffer.from('MZfixture') : process.platform === 'darwin' ? Buffer.from('cffaedfe00000000', 'hex') : Buffer.from('7f454c4600000000', 'hex'))
  writeFileSync(join(tools, 'source.properties'), 'Pkg.Revision=35.0.0\n')
  const input = { root, project: '', module: 'app', variant: 'debug', env: { ANDROID_SDK_ROOT: sdk, ANDROID_HOME: sdk }, startedAt: 1 }
  const run = vi.fn<typeof spawnTool>(async () => ({ stdout: "package: name='sample.app' versionCode='1'\nsdkVersion:'26'\nlaunchable-activity: name='sample.app.Main'\n", stderr: '', exitCode: 0 }))
  return { root, sdk, input, run, apk, descriptor, output, aapt }
}
test('first Kotlin build can create empty session folders without masking file edits', async () => {
  const { input, root } = fixture()
  const before = await captureAndroidSourceFingerprint(input)
  const sessions = join(root, '.kotlin', 'sessions')
  mkdirSync(sessions, { recursive: true })
  expect(await captureAndroidSourceFingerprint(input)).toEqual(before)
  writeFileSync(join(sessions, 'config.txt'), 'changed')
  expect((await captureAndroidSourceFingerprint(input)).sha256).not.toBe(before.sha256)
})
test('recovered Kotlin daemon failures preserve the APK but unrelated files invalidate it', async () => {
  const { input, root } = fixture()
  const before = await captureAndroidSourceFingerprint(input)
  const errors = join(root, '.kotlin', 'errors')
  mkdirSync(errors, { recursive: true })
  writeFileSync(join(errors, 'errors-1798021574924.log'), 'Compiler daemon restarted')
  expect(await captureAndroidSourceFingerprint(input)).toEqual(before)
  writeFileSync(join(errors, 'config.log'), 'custom build input')
  expect((await captureAndroidSourceFingerprint(input)).sha256).not.toBe(before.sha256)
})
test('strict AGP v3 SINGLE output metadata association is parsed without filename/signature inference', () => {
  expect(parseAndroidOutputMetadata(JSON.stringify(metadata()))).toEqual({ variantName: 'debug', applicationId: 'sample.app', outputFile: 'app-debug.apk' })
})
test.each([
  ['malformed JSON', '{'], ['null', 'null'], ['array', '[]'],
  ['wrong version', JSON.stringify(metadata({ version: 2 }))],
  ['wrong artifact type', JSON.stringify(metadata({ artifactType: { type: 'AAB', kind: 'Directory' } }))],
  ['missing variant', JSON.stringify(metadata({ variantName: null }))],
  ['invalid applicationId', JSON.stringify(metadata({ applicationId: 'sample/evil' }))],
  ['multiple outputs', JSON.stringify(metadata({ elements: [...metadata().elements, ...metadata().elements] }))],
  ['split', JSON.stringify(metadata({ elements: [{ type: 'ONE_OF_MANY', filters: [{ filterType: 'ABI', value: 'arm64-v8a' }], outputFile: 'app.apk' }] }))],
  ['traversal', JSON.stringify(metadata({ elements: [{ type: 'SINGLE', filters: [], outputFile: '../app.apk' }] }))],
  ['absolute name', JSON.stringify(metadata({ elements: [{ type: 'SINGLE', filters: [], outputFile: 'C:\\app.apk' }] }))],
  ['non APK', JSON.stringify(metadata({ elements: [{ type: 'SINGLE', filters: [], outputFile: 'app.zip' }] }))],
  ['missing filters', JSON.stringify(metadata({ elements: [{ type: 'SINGLE', outputFile: 'app.apk' }] }))],
  ['null element', JSON.stringify(metadata({ elements: [null] }))],
  ['oversized JSON', ' '.repeat(ANDROID_ARTIFACT_LIMITS.metadataBytes + 1)]
])('rejects %s AGP metadata', (_name, text) => { expect(parseAndroidOutputMetadata(text)).toBeNull() })
test('bounded canonical external aapt output is the only package/activity evidence; signing stays unknown', async () => {
  const { input, run, aapt } = fixture()
  const artifact = await inspectBuiltAndroidApk(input, run)
  expect(artifact).toMatchObject({ apk: { path: 'app/build/outputs/apk/debug/app-debug.apk', packageName: 'sample.app', unsigned: null, signature: 'unknown', inspection: 'aapt-badging' }, activity: 'sample.app.Main', minSdk: 26 })
  expect(run).toHaveBeenCalledOnce(); expect(run.mock.calls[0]?.[0]).toBe(aapt)
  expect(run.mock.calls[0]?.[1]).toEqual(['dump', 'badging', join(input.root, 'app/build/outputs/apk/debug/app-debug.apk')])
})
test.each(['variant', 'name', 'applicationId'] as const)('mismatched AGP %s never creates an artifact receipt', async (field) => {
  const { input, run, descriptor } = fixture()
  const changes = field === 'variant' ? { variantName: 'release' } : field === 'name' ? { elements: [{ type: 'SINGLE', filters: [], outputFile: 'missing.apk' }] } : { applicationId: 'other.app' }
  writeFileSync(descriptor, JSON.stringify(metadata(changes)))
  expect(await inspectBuiltAndroidApk(input, run)).toBeNull()
  if (field !== 'applicationId') expect(run).not.toHaveBeenCalled()
})
test.each(['apk', 'metadata', 'tool'] as const)('%s changes while tool is pending invalidate inspection', async (kind) => {
  const { input, run, apk, descriptor, aapt } = fixture()
  run.mockImplementation(async () => {
    if (kind === 'apk') writeFileSync(apk, 'PK\x03\x04changed test fixture')
    else if (kind === 'metadata') writeFileSync(descriptor, JSON.stringify(metadata({ applicationId: 'other.app' })))
    else writeFileSync(aapt, 'changed native fixture')
    return { stdout: "package: name='sample.app'\n", stderr: '', exitCode: 0 }
  })
  expect(await inspectBuiltAndroidApk(input, run)).toBeNull()
})
test('output file from before run.startedAt is rejected without executing inspector', async () => {
  const { input, run, apk } = fixture(); utimesSync(apk, 1, 1)
  expect(await inspectBuiltAndroidApk({ ...input, startedAt: 2000 }, run)).toBeNull(); expect(run).not.toHaveBeenCalled()
})
test('an over-limit metadata descriptor is refused before tool execution', async () => {
  const { input, run, descriptor } = fixture(); truncateSync(descriptor, ANDROID_ARTIFACT_LIMITS.metadataBytes + 1)
  expect(await inspectBuiltAndroidApk(input, run)).toBeNull(); expect(run).not.toHaveBeenCalled()
})
test('AGP metadata descriptor count is bounded even with many nonselected variants', async () => {
  const { input, run, output } = fixture()
  for (let i = 0; i <= ANDROID_ARTIFACT_LIMITS.metadataFiles; i++) {
    const directory = join(output, `v${i}`); mkdirSync(directory)
    writeFileSync(join(directory, 'output-metadata.json'), JSON.stringify(metadata({ variantName: `other${i}` })))
  }
  expect(await inspectBuiltAndroidApk(input, run)).toBeNull(); expect(run).not.toHaveBeenCalled()
})
test('opendir output enumeration fails closed at its entry bound', async () => {
  const { input, run, output } = fixture()
  for (let i = 0; i < ANDROID_ARTIFACT_LIMITS.entriesPerDirectory; i++) writeFileSync(join(output, `extra${i}.txt`), '')
  expect(await inspectBuiltAndroidApk(input, run)).toBeNull(); expect(run).not.toHaveBeenCalled()
})
test('multiple matching AGP descriptors do not choose newest APK', async () => {
  const { input, run, output } = fixture(); const directory = join(output, 'duplicate'); mkdirSync(directory)
  writeFileSync(join(directory, 'output-metadata.json'), JSON.stringify(metadata()))
  writeFileSync(join(directory, 'app-debug.apk'), 'PK\x03\x04other fixture')
  expect(await inspectBuiltAndroidApk(input, run)).toBeNull(); expect(run).not.toHaveBeenCalled()
})
test('canonical workspace SDK and script aapt are both refused', async () => {
  const { input, run, root, aapt } = fixture()
  expect(await inspectBuiltAndroidApk({ ...input, env: { ANDROID_SDK_ROOT: root, ANDROID_HOME: root } }, run)).toBeNull()
  writeFileSync(aapt, '#!/bin/sh\nexit 0')
  expect(await inspectBuiltAndroidApk(input, run)).toBeNull(); expect(run).not.toHaveBeenCalled()
})
test('linked APK output ancestor is refused without tool execution', async () => {
  const { input, run, output } = fixture(); const external = temporary(); renameSync(output, join(external, 'debug'))
  symlinkSync(join(external, 'debug'), output, process.platform === 'win32' ? 'junction' : 'dir')
  expect(await inspectBuiltAndroidApk(input, run)).toBeNull(); expect(run).not.toHaveBeenCalled()
})
test('linked SDK ancestor is refused without executing a workspace shim', async () => {
  const { input, run, sdk, root } = fixture(); const link = join(root, 'linked-sdk')
  symlinkSync(sdk, link, process.platform === 'win32' ? 'junction' : 'dir')
  expect(await inspectBuiltAndroidApk({ ...input, env: { ANDROID_SDK_ROOT: link, ANDROID_HOME: link } }, run)).toBeNull(); expect(run).not.toHaveBeenCalled()
})
test('linked source and over-bound source file fail closed instead of producing partial digests', async () => {
  const { input, root } = fixture(); const external = temporary(); const linked = join(root, 'app/src/external')
  symlinkSync(external, linked, process.platform === 'win32' ? 'junction' : 'dir')
  await expect(captureAndroidSourceFingerprint(input)).rejects.toMatchObject({ code: 'E-ANDROID-ARTIFACT' })
  // Keep the user-owned/reused filesystem untouched; this link is inside our own
  // newly created fixture directory. Rename it under excluded build output.
  renameSync(linked, join(root, 'app/build/linked-fixture'))
  const path = join(root, 'app/src/main/oversized.bin'); writeFileSync(path, ''); truncateSync(path, ANDROID_ARTIFACT_LIMITS.sourceFileBytes + 1)
  await expect(captureAndroidSourceFingerprint(input)).rejects.toMatchObject({ code: 'E-ANDROID-ARTIFACT' })
})
test('source depth bounds prevent partial fingerprint claims', async () => {
  const { input, root } = fixture(); mkdirSync(join(root, 'app/src', ...Array<string>(ANDROID_ARTIFACT_LIMITS.sourceDepth).fill('deep')), { recursive: true })
  await expect(captureAndroidSourceFingerprint(input)).rejects.toMatchObject({ code: 'E-ANDROID-ARTIFACT' })
})
test('same-byte file replacement changes real APK identity', async () => {
  const { input, apk } = fixture(); const path = 'app/build/outputs/apk/debug/app-debug.apk'
  const first = await androidArtifactIdentity(input.root, path)
  renameSync(apk, `${apk}.old`); writeFileSync(apk, 'PK\x03\x04test fixture, not an Android acceptance APK')
  const second = await androidArtifactIdentity(input.root, path)
  expect(first.sha256).toBe(second.sha256); expect(first.fileIdentity).not.toBe(second.fileIdentity)
})
test('private staging rejects changed originals and detects changed staged bytes', async () => {
  const { input, run, apk } = fixture(); const artifact = await inspectBuiltAndroidApk(input, run)
  expect(artifact).not.toBeNull()
  const prepared = await prepareAndroidDeployment(input.root, artifact!)
  try {
    chmodSync(prepared.path, 0o600); writeFileSync(prepared.path, 'PK\x03\x04changed staging fixture')
    await expect(prepared.assertCurrent()).rejects.toMatchObject({ code: 'E-ANDROID-ARTIFACT' })
  } finally { await prepared.cleanup() }
  expect(existsSync(prepared.path)).toBe(false)
  writeFileSync(apk, 'PK\x03\x04changed original')
  await expect(prepareAndroidDeployment(input.root, artifact!)).rejects.toMatchObject({ code: 'E-ANDROID-ARTIFACT' })
})
test('badging rejects duplicate identities and unsafe launcher names', () => {
  expect(parseApkBadging("package: name='sample.app'\npackage: name='other.app'\n")).toBeNull()
  expect(parseApkBadging("package: name='sample.app'\nlaunchable-activity: name='bad;command'\n")).toBeNull()
  expect(parseApkBadging("package: name='sample.app'\nsdkVersion:'9999999999999999999'\n")).toBeNull()
})
