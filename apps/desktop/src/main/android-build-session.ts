/** Window-owned Android build/deployment evidence over the existing managed runner. */
import { join } from 'node:path'
import { composeFrames } from './compose-frames'
import { createHash } from 'node:crypto'
import { lstatSync } from 'node:fs'
import type { AndroidBuildData, AndroidBuildInput } from '@openassist/shared-contracts'
import { CodeTaskService } from './code-task-service'
import { canonicalAndroidPath, planAndroidGradleExecution, type AndroidGradleInput, type AndroidGradlePlan } from './android-gradle'
import { AndroidToolError } from './android-process'
import { parseAndroidDiagnostics } from './android-diagnostics'
import { isValidPackageName, isValidSerial } from './android-device'
import {
  androidArtifactIdentity, assertAndroidArtifactFileIdentity, captureAndroidSourceFingerprint, inspectBuiltAndroidApk, inspectBuiltAndroidBundle, prepareAndroidDeployment,
  type AndroidArtifactTarget, type AndroidInspectedArtifact, type AndroidPreparedDeployment, type AndroidSourceFingerprint
} from './android-artifact'

interface Options {
  readonly root: () => string | null
  readonly trusted: () => boolean
  readonly environment: () => Record<string, string>
  readonly tasks: Pick<CodeTaskService, 'runAndroidToCompletion'>
  readonly plan?: (input: AndroidGradleInput) => Promise<AndroidGradlePlan>
  readonly inspect?: typeof inspectBuiltAndroidApk
  /** Dependency seam for deterministic descriptor/hash race tests. */
  readonly artifactIdentity?: typeof androidArtifactIdentity
  /** Optional owner's generation catches even a root A→B→A between observations. */
  readonly generation?: () => number
}
interface Context { root: string; generation: number; ownerGeneration: number | undefined; rootIdentity: string; environment: string }
interface Receipt { artifact: AndroidInspectedArtifact; source: AndroidSourceFingerprint; target: AndroidArtifactTarget; context: Context }
interface Deployment { receipt: Receipt; released: boolean; kind: 'install' | 'launch' }
export interface AndroidDeploymentReservation {
  readonly artifact: AndroidInspectedArtifact
  assertCurrent(): Promise<void>
  release(): void
}
const error = (code: string, message: string): never => { throw new AndroidToolError(code, message) }
const environmentDigest = (env: Record<string, string>): string => createHash('sha256').update(JSON.stringify(Object.keys(env).sort().map((key) => [key, env[key]]))).digest('hex')
function rootIdentity(root: string): string {
  const canonical = canonicalAndroidPath(root, 'directory')
  if (canonical === null) return error('E-ANDROID-WORKSPACE', 'Workspace is missing, linked or noncanonical.')
  const stat = lstatSync(canonical)
  return JSON.stringify([canonical, stat.dev, stat.ino, stat.birthtimeMs])
}
export class AndroidBuildSession {
  #root: string | null = null
  #generation = 0
  #active: { controller: AbortController; context: Context } | null = null
  #artifact: Receipt | null = null
  #deployment: Deployment | null = null
  #installation: { serial: string; packageName: string; activity: string | null; receipt: Receipt } | null = null
  #disposed = false
  constructor(readonly options: Options) {}
  /** Call on every owner workspace/trust change, not only when paths differ. */
  workspaceChanged(): void {
    this.#generation++
    this.#active?.controller.abort()
    this.#artifact = null
    this.#installation = null
    this.#root = this.options.root()
    // Do not release active deployment/build ownership while its caller awaits.
    // Its finally/release must finish before another mutation can begin.
  }
  #context(requireTrust = true): Context {
    const root = this.options.root()
    if (root !== this.#root) this.workspaceChanged()
    if (root === null || this.#disposed) return error('E-ANDROID-NO-WORKSPACE', 'Open an Android project in this window.')
    if (requireTrust && !this.options.trusted()) {
      this.#active?.controller.abort(); this.#artifact = null; this.#installation = null
      return error('E-ANDROID-TRUST', 'Trust this workspace before using Android build or deployment evidence.')
    }
    return { root, generation: this.#generation, ownerGeneration: this.options.generation?.(), rootIdentity: rootIdentity(root), environment: environmentDigest(this.options.environment()) }
  }
  #assertContext(context: Context): void {
    if (this.options.root() !== this.#root) this.workspaceChanged()
    if (this.#disposed || context.generation !== this.#generation || context.ownerGeneration !== this.options.generation?.() || context.root !== this.options.root() || context.rootIdentity !== rootIdentity(context.root)) return error('E-ANDROID-WORKSPACE', 'The Android result belongs to a closed, replaced or changed workspace; it was discarded.')
    if (!this.options.trusted()) {
      this.#active?.controller.abort(); this.#artifact = null; this.#installation = null
      return error('E-ANDROID-TRUST', 'Android workspace authorization changed; its evidence was discarded.')
    }
    if (context.environment !== environmentDigest(this.options.environment())) {
      this.#artifact = null; this.#installation = null
      return error('E-ANDROID-ENV-CHANGED', 'Android toolchain environment changed; build and inspect again.')
    }
  }
  async readiness(input: { project: string; module: string; variant: string }) {
    const context = this.#context(false)
    const plan = await (this.options.plan ?? planAndroidGradleExecution)({ root: context.root, ...input, action: 'assemble', env: this.options.environment(), trusted: this.options.trusted() })
    // A readiness query is allowed to truthfully report an untrusted blocker.
    const current = this.#context(false)
    if (JSON.stringify(context) !== JSON.stringify(current)) return error('E-ANDROID-WORKSPACE', 'Workspace changed while checking the Android build.')
    return {
      ready: plan.ready, missingSdkPackages: plan.missingSdkPackages ?? [], blockers: plan.blockers.map((entry) => `${entry.code}: ${entry.message}`.slice(0, 1600)).slice(0, 32),
      notes: plan.notes.map((note) => note.slice(0, 1600)).slice(0, 32), gradleVersion: plan.gradleVersion,
      agpVersion: plan.agpVersion, jdkMajor: plan.jdkMajor, distributionState: plan.distributionState,
      taskPreview: plan.taskPreview.slice(0, 2000) || null
    }
  }
  async build(input: AndroidBuildInput): Promise<AndroidBuildData> {
    const context = this.#context()
    if (this.#active !== null || this.#deployment !== null) return error('E-ANDROID-BUSY', 'An Android build or deployment transaction is already active in this window.')
    if (input.action === 'instrumented-test') return error('E-ANDROID-DEVICE-TEST', 'Instrumented tests require a verified app, device and runner; this integration does not yet execute them.')
    const action = input.action ?? 'assemble'
    const active = { context, controller: new AbortController() }
    this.#active = active; this.#artifact = null; this.#installation = null
    const target = { root: context.root, project: input.project, module: input.module, variant: input.variant }
    const assertActive = (): void => {
      this.#assertContext(context)
      if (this.#active !== active) error('E-ANDROID-WORKSPACE', 'The Android build owner changed.')
    }
    try {
      const env = { ...this.options.environment() }
      const plan = await (this.options.plan ?? planAndroidGradleExecution)({ ...target, action, env, trusted: true, ...(input.allowNetwork === undefined ? {} : { allowNetwork: input.allowNetwork }) })
      assertActive()
      if (!plan.ok) return error(plan.blockers[0]?.code ?? 'E-ANDROID-BLOCKED', plan.blockers.map((entry) => entry.message).join(' ').slice(0, 2000))
      if (active.controller.signal.aborted) return error('E-ANDROID-CANCELLED', 'Android build was cancelled before launch.')
      const source = await captureAndroidSourceFingerprint(target, active.controller.signal)
      assertActive()
      if (active.controller.signal.aborted) return error('E-ANDROID-CANCELLED', 'Android build was cancelled before launch.')
      const started = Date.now()
      const completed = await this.options.tasks.runAndroidToCompletion({ project: input.project, module: input.module, variant: input.variant, action, ...(input.allowNetwork === undefined ? {} : { allowNetwork: input.allowNetwork }) }, active.controller.signal)
      assertActive()
      let note = completed.run.reason === 'timeout'
        ? '\nAndroid build timed out. Review the Gradle output and available disk space. If dependencies are missing, check connectivity and retry Sync and build.'
        : ''
      let artifact: AndroidInspectedArtifact | null = null
      // Failed/stopped tasks NEVER inspect surviving output, even when an old APK exists.
      if (completed.run.state === 'passed' && completed.run.exitCode === 0 && !active.controller.signal.aborted && (action === 'assemble' || action === 'rebuild' || action === 'repackage') && source.moduleType === 'application') {
        try {
          const afterBuild = await captureAndroidSourceFingerprint(target, active.controller.signal)
          assertActive()
          if (afterBuild.sha256 !== source.sha256) error('E-ANDROID-SOURCE-CHANGED', 'Source/configuration changed during the build.')
          artifact = await (this.options.inspect ?? inspectBuiltAndroidApk)({ ...target, env: plan.env, startedAt: completed.run.startedAt, signal: active.controller.signal })
          assertActive()
          if (artifact !== null && !active.controller.signal.aborted) {
            const actual = await (this.options.artifactIdentity ?? androidArtifactIdentity)(context.root, artifact.apk.path, active.controller.signal)
            assertActive()
            if (actual.sha256 !== artifact.apk.sha256 || actual.fileIdentity !== artifact.fileIdentity || actual.bytes !== artifact.apk.bytes || actual.mtimeMs < completed.run.startedAt) artifact = null
          }
          const afterInspection = await captureAndroidSourceFingerprint(target, active.controller.signal)
          assertActive()
          if (afterInspection.sha256 !== source.sha256) artifact = null
          if (artifact !== null) assertAndroidArtifactFileIdentity(context.root, artifact.apk.path, artifact.fileIdentity)
        } catch { artifact = null }
        if (artifact === null) note = '\nAPK not deploy-ready: unchanged bounded source/config inputs, a fresh single AGP application output, and official aapt inspection are required. Old UP-TO-DATE APKs are conservatively refused because no evaluated Gradle source digest proves reuse. This fingerprint is not the full evaluated dependency graph.'
      }
      assertActive()
      if (active.controller.signal.aborted) artifact = null
      if (artifact !== null) {
        artifact = Object.freeze({ ...artifact, apk: Object.freeze({ ...artifact.apk }) })
        this.#artifact = { artifact, source, target, context }
      }
      let bundle: AndroidBuildData['bundle']
      if (action === 'bundle' && completed.run.state === 'passed' && completed.run.exitCode === 0 &&
          source.moduleType === 'application' && !active.controller.signal.aborted) {
        bundle = await inspectBuiltAndroidBundle({...target, startedAt:completed.run.startedAt, signal:active.controller.signal})
        if (bundle) {
          const current = await captureAndroidSourceFingerprint(target, active.controller.signal).catch(() => null)
          if (source.sha256 !== current?.sha256) bundle = undefined
        }
        assertActive()
        if (!bundle) note = '\nNo fresh single app bundle could be verified. Check the variant output directory, then clean and rebuild the bundle.'
      }
      let previews: AndroidBuildData['previews']
      if (action === 'compose-preview' && plan.identity && !active.controller.signal.aborted && completed.run.state !== 'stopped') {
        const cached = completed.run.state === 'passed' && completed.output.split(/\r?\n/u)
          .some(line => line.includes(plan.taskPreview + ' UP-TO-DATE') || line.includes(plan.taskPreview + ' FROM-CACHE'))
        const folder = join(plan.cwd, plan.identity.modulePath)
        previews = await composeFrames(context.root, folder, input.variant, started, cached).catch(() => [])
        assertActive()
        if (!previews.length) note += '\nNo current Compose image. Check the selected variant, screenshot test plugin, dependencies and @PreviewTest annotations.'
      }
      const output = (completed.output + note).slice(-200_000)
      return { ...(bundle && !active.controller.signal.aborted ? {bundle} : {}), ...(previews && !active.controller.signal.aborted ? {previews} : {}), taskRunId: completed.run.id, state: active.controller.signal.aborted ? 'stopped' : completed.run.state, durationMs: completed.run.durationMs ?? null, commandPreview: plan.taskPreview.slice(0, 2000), exitCode: active.controller.signal.aborted ? null : completed.run.exitCode, output, diagnostics: parseAndroidDiagnostics(output), apk: artifact?.apk ?? null }
    } finally { if (this.#active === active) this.#active = null }
  }
  cancel(): boolean {
    this.#context(false)
    if (this.#active === null) return false
    this.#active.controller.abort(); this.#artifact = null; this.#installation = null
    return true
  }
  #assertReceiptReference(receipt: Receipt): void {
    this.#assertContext(receipt.context)
    if (this.#artifact !== receipt || this.#artifact.artifact !== receipt.artifact) error('E-ANDROID-ARTIFACT', 'APK receipt changed while validation was pending; build and inspect again.')
  }
  async #assertReceipt(receipt: Receipt): Promise<void> {
    try {
      this.#assertReceiptReference(receipt)
      const before = await captureAndroidSourceFingerprint(receipt.target)
      this.#assertReceiptReference(receipt)
      const actual = await (this.options.artifactIdentity ?? androidArtifactIdentity)(receipt.context.root, receipt.artifact.apk.path)
      // Exact reference/context guard AFTER each await prevents receipt replacement
      // during hashing (including a root switch A→B→A).
      this.#assertReceiptReference(receipt)
      const after = await captureAndroidSourceFingerprint(receipt.target)
      this.#assertReceiptReference(receipt)
      assertAndroidArtifactFileIdentity(receipt.context.root, receipt.artifact.apk.path, actual.fileIdentity)
      if (before.sha256 !== receipt.source.sha256 || after.sha256 !== receipt.source.sha256 || actual.sha256 !== receipt.artifact.apk.sha256 || actual.fileIdentity !== receipt.artifact.fileIdentity || actual.bytes !== receipt.artifact.apk.bytes) error('E-ANDROID-ARTIFACT', 'Source/configuration or APK changed since the successful build; rebuild before deployment.')
    } catch (caught) {
      if (this.#artifact === receipt) { this.#artifact = null; this.#installation = null }
      throw caught
    }
  }
  /** Compatibility read-only check; callers mutating a device MUST use reservation. */
  async artifactForInstall(path: string): Promise<AndroidInspectedArtifact> {
    this.#context(); const receipt = this.#artifact
    if (receipt === null || receipt.artifact.apk.path !== path) return error('E-ANDROID-ARTIFACT', 'Build and inspect this APK successfully in this window before deployment.')
    await this.#assertReceipt(receipt)
    return receipt.artifact
  }
  /** Acquires ownership synchronously before its first await. Always release in finally. */
  async reserveDeployment(path: string): Promise<AndroidDeploymentReservation> {
    this.#context()
    if (this.#active !== null || this.#deployment !== null) return error('E-ANDROID-BUSY', 'An Android build or deployment transaction is already active in this window.')
    const receipt = this.#artifact
    if (receipt === null || receipt.artifact.apk.path !== path) return error('E-ANDROID-ARTIFACT', 'Build and inspect this APK successfully before deployment.')
    const deployment: Deployment = { receipt, released: false, kind: 'install' }; this.#deployment = deployment
    const release = (): void => { deployment.released = true; if (this.#deployment === deployment) this.#deployment = null }
    const assertCurrent = async (): Promise<void> => {
      const check = (): void => { if (deployment.released || this.#deployment !== deployment) error('E-ANDROID-ARTIFACT', 'Android deployment reservation has been released or replaced.') }
      check(); await this.#assertReceipt(receipt); check()
    }
    try { await assertCurrent(); return Object.freeze({ artifact: receipt.artifact, assertCurrent, release }) }
    catch (caught) { release(); throw caught }
  }
  async prepareDeployment(artifact: AndroidInspectedArtifact): Promise<AndroidPreparedDeployment> {
    const deployment = this.#deployment
    if (deployment === null || deployment.released || deployment.kind !== 'install' || deployment.receipt.artifact !== artifact) return error('E-ANDROID-ARTIFACT', 'Reserve this exact APK receipt before preparing deployment.')
    const check = async (): Promise<void> => {
      await this.#assertReceipt(deployment.receipt)
      if (this.#deployment !== deployment || deployment.released) error('E-ANDROID-ARTIFACT', 'Deployment reservation changed during staging.')
    }
    await check()
    const prepared = await prepareAndroidDeployment(deployment.receipt.context.root, artifact)
    try {
      await check(); await prepared.assertCurrent(); await check()
      return prepared
    } catch (caught) { await prepared.cleanup(); throw caught }
  }
  installed(serial: string, artifact: AndroidInspectedArtifact): void {
    this.#context()
    const deployment = this.#deployment
    if (!isValidSerial(serial) || deployment === null || deployment.released || deployment.kind !== 'install' || deployment.receipt.artifact !== artifact || !artifact.apk.packageName || !isValidPackageName(artifact.apk.packageName)) return error('E-ANDROID-ARTIFACT', 'The exact APK receipt and deployment reservation are required to record installation.')
    this.#assertReceiptReference(deployment.receipt)
    this.#installation = { serial, packageName: artifact.apk.packageName, activity: artifact.activity, receipt: deployment.receipt }
  }
  async launchTarget(serial: string, packageName: string): Promise<{ serial: string; packageName: string; activity: string | null }> {
    this.#context(); const installation = this.#installation
    if (installation === null || installation.serial !== serial || installation.packageName !== packageName) return error('E-ANDROID-INSTALL-REQUIRED', 'Install the verified APK on this selected device before launching; no package or device is substituted.')
    await this.#assertReceipt(installation.receipt)
    if (this.#installation !== installation) return error('E-ANDROID-INSTALL-REQUIRED', 'Installation receipt changed while preparing launch.')
    if (installation.activity === null) return error('E-ANDROID-LAUNCH-UNRESOLVED', 'The inspected APK has no verified launchable activity; no manifest or launcher guess is substituted.')
    return Object.freeze({ serial: installation.serial, packageName: installation.packageName, activity: installation.activity })
  }
  async reserveLaunch(serial: string, packageName: string): Promise<{
    readonly target: { readonly serial: string; readonly packageName: string; readonly activity: string | null }
    assertCurrent(): Promise<void>; release(): void
  }> {
    this.#context()
    const installation = this.#installation
    if (installation === null || installation.serial !== serial || installation.packageName !== packageName) return error('E-ANDROID-INSTALL-REQUIRED', 'Install the verified APK on this selected device before launching.')
    // reserveDeployment acquires the lock before its first await. Capture the
    // exact installation as well, not only package/serial which can be reused.
    const reservation = await this.reserveDeployment(installation.receipt.artifact.apk.path)
    const check = (): void => {
      this.#assertContext(installation.receipt.context)
      if (this.#installation !== installation || reservation.artifact !== installation.receipt.artifact) error('E-ANDROID-INSTALL-REQUIRED', 'Installation changed while reserving launch.')
      if (installation.activity === null) error('E-ANDROID-LAUNCH-UNRESOLVED', 'The APK has no inspected launch activity; no launcher guess is substituted.')
    }
    try {
      check()
      if (this.#deployment === null) error('E-ANDROID-ARTIFACT', 'Launch reservation was released.')
      else this.#deployment.kind = 'launch'
      return Object.freeze({
        target: Object.freeze({ serial: installation.serial, packageName: installation.packageName, activity: installation.activity }),
        assertCurrent: async () => { check(); await reservation.assertCurrent(); check() },
        release: reservation.release
      })
    } catch (caught) { reservation.release(); throw caught }
  }
  dispose(): void { this.#disposed = true; this.workspaceChanged() }
}
