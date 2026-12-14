import { mkdir, mkdtemp, readdir, rename, rm, stat } from 'node:fs/promises'
import { createHash, randomUUID } from 'node:crypto'
import { tmpdir } from 'node:os'
import { createReadStream, lstatSync, existsSync } from 'node:fs'
import { basename, dirname, isAbsolute, join, parse, resolve, sep } from 'node:path'
import { readJdkRelease } from './android-toolchain'
import { spawnTool } from './android-process'
import { installPythonProjectTool } from './python-project-tool'
import { PORTABLE_TOOL_MANIFEST, portableChecksum, type PortableToolManifestEntry } from './project-setup-manifest'
import type { ProjectSetupEntry } from '../../../../packages/shared-contracts/src/project-setup'
import { loadBundledManifest, type BundledRuntimesManifest } from './bundled-runtimes'
import {
  downloadArtifact,
  extractArchiveByMagic,
  fetchSidecarSha256,
  probeToolchain,
  sha256File,
  toolchainId,
  verifyArtifact,
  type ProbeToolchainResult
} from '@openassist/environment'
import { envToolIdSchema } from '@openassist/shared-contracts'
import type {
  EnvCatalog,
  EnvInstallJob,
  EnvToolchain
} from '@openassist/shared-contracts'
import type { EnvironmentRepository } from '@openassist/database'

/**
 * E8.1/E8.2 — the install-job queue and consent flow, backed by the real artifact
 * pipeline (`@openassist/environment`) and the E23 `install_jobs`/`artifacts`/
 * `toolchains` tables. One job runs at a time; every state transition is persisted
 * so a restart reconstructs the truth instead of a blank slate (E26.2 #3).
 *
 * Honest scope of this slice:
 * - The job installs an entry from the ACTIVE catalog only. With no trusted catalog
 *   (no pinned key/URL yet) the service refuses with `E-INSTALL-NO-CATALOG` — it
 *   never invents a source. The production catalog activates the moment E4 release
 *   configuration (pinned key + URL) lands; the flow is fully exercised offline by
 *   a signed-catalog fixture.
 * - The E8.5 after-install sequence is covered through `registering`/`probing`
 *   (artifact row + toolchain row + probe). Recomputing environment plans for open
 *   workspaces, restarting language servers, marking terminals and retrying the
 *   original operation are the remaining steps and are NOT claimed here.
 * - `verify.types` the pipeline cannot actually perform (`shasums+gpg`,
 *   `sha256-index`) are refused BEFORE any download — an unverifiable artifact
 *   cannot be auto-installed (E4 no bypass). `sha256-pinned` expects the catalog's
 *   `sums` field to BE the hex digest; `sha256-sidecar` treats it as the sidecar URL.
 */

export class ProvisioningError extends Error {
  readonly code:
    | 'E-INSTALL-NO-CATALOG'
    | 'E-INSTALL-UNKNOWN-TOOLCHAIN'
    | 'E-INSTALL-VERIFY-UNSUPPORTED'
    | 'E-INSTALL-BUSY'
    | 'E-INSTALL-JOB-UNKNOWN'
    | 'E-INSTALL-NOT-ACTIVE'

  constructor(code: ProvisioningError['code'], message: string) {
    super(message)
    this.name = 'ProvisioningError'
    this.code = code
  }
}

/** The data of the E8.2 consent sheet, passed to the UI callback. */
export interface ConsentSheet {
  readonly jobState: 'awaitingConsent'
  readonly toolchainId: string
  readonly label: string
  readonly what: string
  readonly source: string
  readonly verify: string
  readonly location: string
  readonly sizeBytes: number | null
  readonly freeBytes: number | null
  readonly systemNote: string
}

/** E8.5 step 9 / E25 `install.job.*`: the Run Ledger sink. Bounded payloads only —
 * job id, toolchain id, state, failure class. No URLs, no paths, no hashes. */
export interface ProvisioningLedgerSink {
  readonly beginRun: (input: { readonly runId: string; readonly taskTitle: string; readonly startedAt: number }) => void
  readonly appendEvent: (runId: string, type: string, payload: Record<string, unknown>, at: number) => void
}

export interface ProvisioningServiceDependencies {
  readonly environment: EnvironmentRepository
  readonly activeCatalog: () => EnvCatalog | null
  /** The E8.2 consent sheet. Resolves true only after the user approved THIS install. */
  readonly requestConsent: (sheet: ConsentSheet) => Promise<boolean>
  /**
   * Records the durable `runtime.install` permission decision for the consent (E25/E34).
   * Returns the decision id, or null when tracing is unavailable (tests); a trace
   * failure never rolls back a completed consent.
   */
  readonly recordConsent?: (input: { readonly approved: boolean; readonly target: string }) => string | null
  /** The SXCLAW store root; artifacts land under `<storeRoot>/artifacts`, toolchains under `<storeRoot>/toolchains`. */
  readonly storeRoot: string
  readonly now?: () => number
  readonly createId?: () => string
  /** Injectable probe; the default runs the real engine from `@openassist/environment`. */
  readonly probe?: (toolchain: EnvToolchain) => Promise<ProbeToolchainResult>
  /** Injectable free-space probe for the consent sheet; null when it cannot be measured. */
  readonly freeBytes?: () => number | null
  /** The Run Ledger sink (E25 install.job.* events). Absent = no ledger records. */
  readonly ledger?: ProvisioningLedgerSink
  /** E8.5 step 4: called after a job reaches `ready` so the environment state is
   *  recomposed (and broadcast) with the newly registered toolchain. Never throws
   *  into the job. */
  readonly onInstalled?: (toolchainId: string) => void
  /** BUNDLED hydration: records the installer-acceptance consent (decidedBy system,
   *  ruleId bundled-install) WITHOUT any dialog — the user approved bundled runtimes
   *  by running the installer. Returns the decision id or null. */
  readonly recordSystemConsent?: (input: { readonly target: string }) => string | null
}

const ACTIVE_JOB_STATES: readonly EnvInstallJob['state'][] = [
  'planned',
  'awaitingConsent',
  'downloading',
  'verifying',
  'extracting',
  'registering',
  'probing'
]

export class ProvisioningService {
  readonly #environment: EnvironmentRepository
  readonly #activeCatalog: () => EnvCatalog | null
  readonly #requestConsent: (sheet: ConsentSheet) => Promise<boolean>
  readonly #recordConsent: ((input: { readonly approved: boolean; readonly target: string }) => string | null) | undefined
  readonly #storeRoot: string
  readonly #now: () => number
  readonly #createId: () => string
  readonly #probe: (toolchain: EnvToolchain) => Promise<ProbeToolchainResult>
  readonly #freeBytes: () => number | null
  readonly #ledger: ProvisioningLedgerSink | undefined
  #onInstalled: ((toolchainId: string) => void) | undefined
  #recordSystemConsent: ((input: { readonly target: string }) => string | null) | undefined
  /** E8.1: jobs run on a queue in the backend — one at a time, in submission order. */
  #queue: Promise<void> = Promise.resolve()
  readonly #installs = new Map<string, { id: string; done: Promise<EnvInstallJob> }>()
  /** Bundled hydration is entry-point agnostic (startup + retry IPC): concurrent
   *  calls share one run so a retry button cannot create duplicate jobs. */
  #hydrationInFlight: Promise<EnvInstallJob[]> | null = null
  /** Per-job cancellation handles; aborting a download keeps its .partial file. */
  readonly #cancelHandles = new Map<string, AbortController>()
  /** Jobs the user cancelled: the running body must never overwrite that terminal. */
  readonly #cancelledJobs = new Set<string>()
  readonly #projectInstallLocks = new Set<string>()

  constructor(dependencies: ProvisioningServiceDependencies) {
    this.#environment = dependencies.environment
    this.#activeCatalog = dependencies.activeCatalog
    this.#requestConsent = dependencies.requestConsent
    this.#recordConsent = dependencies.recordConsent
    this.#storeRoot = dependencies.storeRoot
    this.#now = dependencies.now ?? (() => Date.now())
    this.#createId = dependencies.createId ?? (() => `${this.#now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`)
    this.#probe = dependencies.probe ?? (async (toolchain) => await probeToolchain(toolchain))
    this.#freeBytes = dependencies.freeBytes ?? (() => null)
    this.#ledger = dependencies.ledger
    this.#onInstalled = dependencies.onInstalled
    this.#recordSystemConsent = dependencies.recordSystemConsent
    this.#reconcileInterrupted()
  }

  /**
   * Jobs found mid-flight after an app restart can never resume on their own (no
   * orphan download keeps running), so they are marked failed with the honest
   * `interrupted` class. `planned`/`awaitingConsent` jobs are marked failed too —
   * consent does not survive a restart (E8.6 lists interrupted jobs at next start).
   */
  #reconcileInterrupted(): void {
    for (const state of ACTIVE_JOB_STATES) {
      for (const job of this.#environment.listInstallJobs({ state, limit: 100 })) {
        try {
          this.#environment.updateInstallJob(job.id, {
            state: 'failed',
            endedAt: this.#now(),
            failureClass: 'interrupted',
            errorCode: 'E-INSTALL-INTERRUPTED',
            error: {
              code: 'E-INSTALL-INTERRUPTED',
              message: 'The app exited during this install. It was not completed and can be retried.'
            }
          })
        } catch {
          // A reconciliation failure must not prevent the service from starting;
          // the stuck row stays visible in the job list.
        }
      }
    }
  }

  /** Queues an install of one catalog toolchain. Resolves with the final job record. */
  /**
   * Queues an install and resolves with the FINAL job (the tests' entry point).
   * Everything a caller needs to refuse early — no catalog, unknown id, unsupported
   * verification — is checked before the promise, so it rejects without a job row.
   */
  async requestInstall(input: {
    readonly toolchainId: string
    readonly trigger: EnvInstallJob['trigger']
  }): Promise<EnvInstallJob> {
    const { done } = this.startInstall(input)
    return await done
  }

  /**
   * Queues an install and returns IMMEDIATELY with the persisted `planned` job plus a
   * promise for its final state. The IPC layer uses this so a multi-minute download
   * never blocks a renderer call; progress is read from `listJobs`.
   */
  startInstall(input: {
    readonly toolchainId: string
    readonly trigger: EnvInstallJob['trigger']
    /** Set when this job re-runs a failed/cancelled one (safe recovery). */
    readonly retryOfJobId?: string | null
  }): { readonly job: EnvInstallJob; readonly done: Promise<EnvInstallJob> } {
    const catalog = this.#activeCatalog()
    if (catalog === null) {
      throw new ProvisioningError('E-INSTALL-NO-CATALOG', 'No trusted toolchain catalog is configured, so nothing can be installed yet.')
    }
    const entry = catalog.toolchains.find((toolchain) => toolchain.id === input.toolchainId)
    if (entry === undefined) {
      throw new ProvisioningError('E-INSTALL-UNKNOWN-TOOLCHAIN', `The catalog does not offer a toolchain with id ${input.toolchainId}.`)
    }
    if (entry.verify.type === 'shasums+gpg' || entry.verify.type === 'sha256-index') {
      throw new ProvisioningError(
        'E-INSTALL-VERIFY-UNSUPPORTED',
        `The catalog entry ${entry.id} uses ${entry.verify.type} verification, which this build cannot perform; the artifact stays a manual install (E4 no bypass).`
      )
    }

    // Only identical requests share an approval. A changed catalog, a retry
    // or a different trigger must go through its own review.
    const key = JSON.stringify([entry, input.trigger, input.retryOfJobId ?? null])
    const active = this.#installs.get(key)
    if (active) {
      const current = this.#environment.getInstallJob(active.id)
      if (current && ACTIVE_JOB_STATES.includes(current.state)) {
        return { job: current, done: active.done }
      }
    }
    const now = this.#now()
    const job = this.#environment.createInstallJob({
      id: this.#createId(),
      kind: 'runtime',
      target: entry.id,
      state: 'planned',
      consentDecisionId: null,
      artifactId: null,
      toolchainId: null,
      trigger: input.trigger,
      bytes: 0,
      totalBytes: entry.sizeBytes,
      startedAt: now,
      endedAt: null,
      logRef: null,
      failureClass: null,
      errorCode: null,
      error: null,
      retryOfJobId: input.retryOfJobId ?? null
    })
    const run = this.#queue.then(() => this.#runJobBody(job.id, entry, input.trigger), () => this.#runJobBody(job.id, entry, input.trigger))
    this.#installs.set(key, { id: job.id, done: run })
    const release = () => {
      if (this.#installs.get(key)?.id === job.id) this.#installs.delete(key)
      this.#cancelledJobs.delete(job.id)
    }
    this.#queue = run.then(release, release)
    return { job, done: run }
  }

  /**
   * Cancel an ACTIVE install. The terminal state is persisted BEFORE the abort, and the
   * running body is forbidden from overwriting it; an aborted download keeps its
   * `.partial` file as resume material, and the job's archive directory is cleaned.
   */
  cancelInstall(jobId: string): EnvInstallJob {
    const job = this.#environment.getInstallJob(jobId)
    if (job === undefined) {
      throw new ProvisioningError('E-INSTALL-JOB-UNKNOWN', `Install job ${jobId} does not exist.`)
    }
    if (!ACTIVE_JOB_STATES.includes(job.state)) {
      throw new ProvisioningError('E-INSTALL-NOT-ACTIVE', 'That install already finished, so there is nothing to cancel.')
    }
    this.#cancelledJobs.add(jobId)
    const cancelled = this.#environment.updateInstallJob(jobId, {
      state: 'cancelled',
      endedAt: this.#now(),
      errorCode: 'E-INSTALL-CANCELLED',
      error: { code: 'E-INSTALL-CANCELLED', message: 'Cancelled by the user.' }
    }) ?? job
    this.#cancelHandles.get(jobId)?.abort()
    void rm(join(this.#storeRoot, 'artifacts', jobId), { recursive: true, force: true }).catch(() => undefined)
    this.#ledger?.appendEvent(`install-${jobId}`, 'run.stopped', { jobId, reason: 'cancelled' }, this.#now())
    return cancelled
  }

  /**
   * Retry a failed/cancelled install as a NEW job (the original row stays history).
   * Consent is requested again — a retry is not a standing grant. A DENIED job is not
   * retried here: denial is the user's decision, not a failure.
   */
  retryInstall(
    jobId: string,
    trigger: EnvInstallJob['trigger'] = 'user'
  ): { readonly job: EnvInstallJob; readonly done: Promise<EnvInstallJob> } {
    const original = this.#environment.getInstallJob(jobId)
    if (original === undefined) {
      throw new ProvisioningError('E-INSTALL-JOB-UNKNOWN', `Install job ${jobId} does not exist.`)
    }
    if (original.state !== 'failed' && original.state !== 'cancelled') {
      throw new ProvisioningError('E-INSTALL-NOT-ACTIVE', 'Only a failed or cancelled install can be retried.')
    }
    return this.startInstall({ toolchainId: original.target, trigger, retryOfJobId: original.id })
  }

  /**
   * Late binding for E8.5 step 4: the main process constructs this service before the
   * IPC scope where the state recompose/broadcast helpers live, so the notifier is
   * attached once they exist.
   */
  setInstalledNotifier(notify: (toolchainId: string) => void): void {
    this.#onInstalled = notify
  }


  /**
   * BUNDLED RUNTIME HYDRATION (shipping requirement): extracts the runtimes that
   * ship INSIDE the installer into the managed store, verifies each artifact against
   * the manifest's pinned SHA-256, registers it, probes it, and marks it ready —
   * with NO network access and NO catalog. The catalog remains the mechanism for
   * optional/future toolchains; this path exists so a fresh install works offline.
   *
   * Consent: running the installer IS the user's acceptance of bundled runtimes, so
   * no dialog is shown; the decision is still recorded durably (`decidedBy: system`,
   * `ruleId: bundled-install`) through the injected recorder. A retry is safe:
   * an already-healthy matching version is skipped, and a leftover partial directory
   * for the SAME version is removed before extraction (never another version's).
   */
  async hydrateBundledRuntimes(resourcesDir: string, signal: AbortSignal): Promise<EnvInstallJob[]> {
    const inFlight = this.#hydrationInFlight
    if (inFlight !== null) return await inFlight
    const run = this.#hydrateBundledRuntimesOnce(resourcesDir, signal).finally(() => {
      if (this.#hydrationInFlight === run) this.#hydrationInFlight = null
    })
    this.#hydrationInFlight = run
    return await run
  }

  async #hydrateBundledRuntimesOnce(resourcesDir: string, signal: AbortSignal): Promise<EnvInstallJob[]> {
    const loaded = loadBundledManifest(resourcesDir)
    if (loaded.manifest === null) return []
    const platform = `${process.platform === 'win32' ? 'win' : process.platform === 'darwin' ? 'darwin' : 'linux'}-${process.arch === 'arm64' ? 'arm64' : 'x64'}`
    const jobs: EnvInstallJob[] = []
    for (const entry of loaded.manifest.runtimes) {
      if (entry.platform !== platform) continue
      const result = await this.#hydrateBundledEntry(entry, join(resourcesDir, entry.artifact), signal)
      if (result !== null) jobs.push(result)
    }
    return jobs
  }

  async #hydrateBundledEntry(
    entry: BundledRuntimesManifest['runtimes'][number],
    artifactPath: string,
    signal: AbortSignal
  ): Promise<EnvInstallJob | null> {
    // Idempotent: a healthy/outdated toolchain of the SAME tool+version means the
    // installer already hydrated it (or the user installed it) — nothing to do.
    const existing = this.#environment
      .listToolchains()
      .find((toolchain) =>
        toolchain.source === 'store' &&
        toolchain.tool === entry.tool &&
        toolchain.version === entry.version &&
        (toolchain.health === 'healthy' || toolchain.health === 'outdated')
      )
    if (existing !== undefined) return null

    const now = this.#now()
    const job = this.#environment.createInstallJob({
      id: this.#createId(),
      kind: 'runtime',
      target: `${entry.tool}@${entry.version}`,
      state: 'planned',
      consentDecisionId: null,
      artifactId: null,
      toolchainId: null,
      trigger: 'setup',
      bytes: 0,
      totalBytes: entry.sizeBytes,
      startedAt: now,
      endedAt: null,
      logRef: null,
      failureClass: null,
      errorCode: null,
      error: null,
      retryOfJobId: null
    })
    const patch = async (update: Parameters<EnvironmentRepository['updateInstallJob']>[1]): Promise<void> => {
      this.#environment.updateInstallJob(job.id, update)
    }
    const ledgerRunId = `install-${job.id}`
    this.#ledger?.beginRun({ runId: ledgerRunId, taskTitle: `Prepare bundled ${entry.tool} ${entry.version}`, startedAt: now })

    try {
      const consentDecisionId = this.#recordSystemConsent?.({ target: `environment.bundled:${entry.tool}@${entry.version}` }) ?? null

      // --- verify the bundled artifact against the manifest's pinned hash ----------
      await patch({ state: 'verifying', consentDecisionId })
      const actual = await sha256File(artifactPath)
      if (actual.toLowerCase() !== entry.sha256.toLowerCase()) {
        // The installer's own content failed integrity: report it and change nothing.
        // The bundled file is READ-ONLY installer material — never delete it.
        await patch({
          state: 'failed',
          endedAt: this.#now(),
          failureClass: 'integrity',
          errorCode: 'E-BUNDLED-INTEGRITY',
          error: {
            code: 'E-BUNDLED-INTEGRITY',
            message: 'The bundled runtime did not match its manifest checksum. Reinstall SXCLAW or run the environment repair.',
            raw: `expected ${entry.sha256}, found ${actual}`
          }
        })
        this.#ledger?.appendEvent(ledgerRunId, 'run.failed', { jobId: job.id, reason: 'integrity' }, this.#now())
        return this.#environment.getInstallJob(job.id) as EnvInstallJob
      }

      // --- extract into the managed store (version-scoped directory only) --------
      await patch({ state: 'extracting' })
      const destinationDir = join(this.#storeRoot, 'toolchains', entry.tool, entry.version)
      // A leftover directory for THIS version is a previous failed attempt; another
      // version's directory is never touched.
      await rm(destinationDir, { recursive: true, force: true }).catch(() => undefined)
      const extraction = await extractArchiveByMagic(artifactPath, destinationDir)

      // --- register + probe (shared with the catalog path's steps 1–3) -----------
      await patch({ state: 'registering' })
      const executablePath = await findExecutable(destinationDir, entry.tool)
      const fingerprint = executablePath === null
        ? null
        : await stat(executablePath).then((s) => `${s.size}:${Math.round(s.mtimeMs)}`, () => null)
      const saved = this.#environment.saveDiscoveredToolchain({
        id: toolchainId(entry.tool, executablePath ?? destinationDir),
        tool: entry.tool,
        version: null,
        source: 'store',
        path: executablePath ?? destinationDir,
        arch: process.arch === 'arm64' ? 'arm64' : 'x64',
        fingerprint,
        health: 'unverified',
        lastProbeId: null,
        installedByJobId: job.id,
        note: extraction.notes.length > 0 ? extraction.notes.slice(0, 3).join('; ') : null
      })
      const artifact = this.#environment.saveArtifact({
        id: job.id,
        url: `bundled:${entry.artifact}`,
        size: entry.sizeBytes,
        sha256: actual.toLowerCase(),
        verifyMethod: 'sha256-pinned',
        verifyResult: 'verified',
        publisherSigResult: null,
        osSigResult: null,
        storedPath: artifactPath,
        createdAt: this.#now()
      })

      await patch({ state: 'probing', artifactId: artifact.id, toolchainId: saved.id })
      let probe = await this.#probe(saved)
      if (!signal.aborted && probe.health === 'broken' && /timed?\s*out|ETIMEDOUT|EBUSY/i.test(probe.note ?? '')) {
        probe = await this.#probe(saved)
      }
      this.#environment.recordProbe({
        record: probe.record,
        health: probe.health,
        version: probe.version,
        note: probe.note
      })

      if (signal.aborted) {
        await patch({
          state: 'cancelled',
          endedAt: this.#now(),
          errorCode: 'E-INSTALL-ABORTED',
          error: { code: 'E-INSTALL-ABORTED', message: 'Bundled runtime preparation was cancelled.' }
        })
        return this.#environment.getInstallJob(job.id) as EnvInstallJob
      }

      if (probe.health === 'healthy' || probe.health === 'outdated') {
        await patch({ state: 'ready', endedAt: this.#now() })
        this.#ledger?.appendEvent(ledgerRunId, 'run.completed', { jobId: job.id }, this.#now())
        try {
          this.#onInstalled?.(saved.id)
        } catch {
          // A refresh failure must not fail a completed hydration; the store rows exist.
        }
      } else {
        await patch({
          state: 'failed',
          endedAt: this.#now(),
          failureClass: 'probe',
          errorCode: 'E-INSTALL-PROBE',
          error: { code: 'E-INSTALL-PROBE', message: `The bundled runtime did not pass its probe (${probe.health}).`, ...(probe.note === null ? {} : { raw: probe.note }) }
        })
        this.#ledger?.appendEvent(ledgerRunId, 'run.failed', { jobId: job.id, reason: 'probe' }, this.#now())
      }
      return this.#environment.getInstallJob(job.id) as EnvInstallJob
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      try {
        await patch({
          state: 'failed',
          endedAt: this.#now(),
          failureClass: 'installer',
          errorCode: 'E-BUNDLED-FAILED',
          error: { code: 'E-BUNDLED-FAILED', message }
        })
      } catch {
        // never mask the original error
      }
      this.#ledger?.appendEvent(ledgerRunId, 'run.failed', { jobId: job.id, reason: 'installer' }, this.#now())
      return this.#environment.getInstallJob(job.id) as EnvInstallJob
    } finally {
      this.#cancelHandles.delete(job.id)
      this.#cancelledJobs.delete(job.id)
    }
  }

  /** Portable project setup shares the verified artifact pipeline, but never creates
   *  machine-global registrations or treats the hosted catalog's absence as a blocker. */
  async installProjectTool(input: ProjectToolInstallInput): Promise<ProjectToolInstallation> {
    const entry = PORTABLE_TOOL_MANIFEST.find((candidate) => candidate.id === input.manifestId)
    if (entry === undefined || entry.platform !== `${process.platform}-${process.arch}`) throw new Error('No vetted portable artifact for this tool and host.')
    await input.assertApproved()
    input.signal.throwIfAborted()
    const destination = projectToolDestination(this.#storeRoot, input.scopeKey, entry.id)
    const artifactKey = `artifact:${portableChecksum(entry)}`
    if (this.#projectInstallLocks.has(destination) || this.#projectInstallLocks.has(artifactKey)) throw new Error('This verified artifact is already being provisioned; retry after the active installation finishes.')
    this.#projectInstallLocks.add(destination)
    this.#projectInstallLocks.add(artifactKey)
    try { return await this.#installProjectToolLocked(input, entry, destination) }
    finally { this.#projectInstallLocks.delete(destination); this.#projectInstallLocks.delete(artifactKey) }
  }

  async #installProjectToolLocked(input: ProjectToolInstallInput, entry: PortableToolManifestEntry, destination: string): Promise<ProjectToolInstallation> {
    const temporary = await mkdtemp(join(tmpdir(), 'sxclaw-portable-'))
    // Downloaded bytes and probe working directories are separate, new directories.
    const archiveDir = join(this.#storeRoot, 'artifacts', 'portable', portableChecksum(entry).replace(':', '-'))
    const extracted = join(temporary, 'extracted')
    const scratch = join(temporary, 'scratch')
    const stage = `${destination}.stage-${randomUUID()}`
    const backup = `${destination}.backup-${randomUUID()}`
    let replaced = false
    let published = false
    assertUnlinkedStore(destination)
    assertUnlinkedStore(archiveDir)
    await Promise.all([mkdir(archiveDir, { recursive: true }), mkdir(scratch), mkdir(dirname(destination), { recursive: true })])
    const archive = join(archiveDir, entry.format === 'python-windows-installer' ? 'installer.exe' : 'artifact.zip')
    try {
      const { cp } = await import('node:fs/promises')
      const retained = join(destination, basename(new URL(entry.url).pathname))
      // No-extraction reuse after a restart: a published tree keeps its verified
      // archive beside it. A fresh approval plus a fresh archive verification and a
      // fresh native probe make the EXISTING tree ready — no download, no extract.
      // Anything failing falls through to the full path, which rebuilds it.
      if (entry.format === 'archive' && existsSync(retained)) {
        assertUnlinkedStore(retained)
        input.progress({ state: 'verifying', bytes: 0 })
        const prior = await verifyPortableArtifact(retained, entry, input.signal).catch(() => null)
        if (prior !== null && prior.verified) {
          input.signal.throwIfAborted()
          await input.assertApproved()
          try {
            input.progress({ state: 'probing' })
            const installation = await probePortableTool(entry, destination, input.environment ?? {}, scratch, input.signal)
            input.progress({ state: 'ready', message: null })
            return { ...installation, archive: retained }
          } catch {
            // The published tree failed its fresh probe; rebuild it below.
          }
        }
      }
      let reused = false
      if (existsSync(archive)) {
        assertUnlinkedStore(archive)
        input.progress({ state: 'verifying', bytes: 0 })
        reused = (await verifyPortableArtifact(archive, entry, input.signal)).verified
        if (!reused) await rm(archive)
      }
      if (!reused && existsSync(retained)) {
        assertUnlinkedStore(retained)
        input.progress({ state: 'verifying', bytes: 0 })
        const prior = await verifyPortableArtifact(retained, entry, input.signal)
        if (prior.verified) { await cp(retained, archive, { force: false }); reused = true }
      }
      if (!reused) {
        input.progress({ state: 'downloading', bytes: 0 })
        const url = entry.url
        let startedAt: number | undefined
        let initialBytes = 0
        await downloadArtifact({ url, destinationFile: archive, trustedHosts: entry.trustedHosts, expectedChecksum: portableChecksum(entry), maxBytes: entry.maxBytes, signal: input.signal,
          onProgress: (progress) => {
            const now = performance.now()
            if (startedAt === undefined) { startedAt = now; initialBytes = progress.bytesReceived }
            const elapsed = (now - startedAt) / 1000
            const bytesPerSecond = elapsed >= .25 ? (progress.bytesReceived - initialBytes) / elapsed : null
            const etaSeconds = bytesPerSecond && progress.totalBytes !== null ? Math.max(0, progress.totalBytes - progress.bytesReceived) / bytesPerSecond : null
            input.progress({ state: 'downloading', bytes: progress.bytesReceived, totalBytes: progress.totalBytes, bytesPerSecond, etaSeconds })
          } })
      }
      input.signal.throwIfAborted()
      await input.assertApproved()
      input.progress({ state: 'verifying' })
      const verification = await verifyPortableArtifact(archive, entry, input.signal)
      if (!verification.verified) throw new Error('Publisher checksum verification failed; no downloaded code was executed.')
      if (entry.format === 'python-windows-installer') {
        const python = await installPythonProjectTool({ archive, destination, entry, scratch, signal: input.signal, assertApproved: input.assertApproved })
        input.progress({ state: 'ready', message: null })
        return python
      }
      input.progress({ state: 'extracting' })
      await extractArchiveByMagic(archive, extracted)
      input.signal.throwIfAborted()
      // Copy across volumes safely via a same-parent stage; no mutation of an existing
      // version until the complete new tree has passed its native probe.
      await cp(extracted, stage, { recursive: true, errorOnExist: true, force: false })
      if (entry.tool === 'android-cmdline') {
        await mkdir(join(stage, 'sdk', 'cmdline-tools'), { recursive: true })
        await rename(join(stage, 'cmdline-tools'), join(stage, 'sdk', 'cmdline-tools', 'latest'))
      }
      if (entry.tool === 'rust') {
        // The dist archive nests one tree per component (rustc/, cargo/, rust-std/, …)
        // and the components share bin/ and lib/ directory names. A usable toolchain is
        // the MERGED prefix rustup produces, so overlay every component onto the stage
        // root recursively (file collisions are limited to rust-installer metadata,
        // which rustc/cargo do not read at run time).
        const components = (await readdir(stage, { withFileTypes: true })).filter((item) => item.isDirectory())
        for (const component of components) {
          const inner = join(stage, component.name)
          await cp(inner, stage, { recursive: true, force: true, errorOnExist: false })
          await rm(inner, { recursive: true, force: true })
        }
      }
      input.progress({ state: 'probing' })
      await input.assertApproved()
      const installation = await probePortableTool(entry, stage, input.environment ?? {}, scratch, input.signal)
      if (entry.tool === 'android-cmdline') {
        const committed = await publishAndroidCommandLineTools({ stage, destination, archive, entry, installation, assertApproved: input.assertApproved, signal: input.signal })
        input.progress({ state: 'ready', message: null })
        return committed
      }
      // The retained archive is the restart cache. Readiness still requires a fresh
      // approval, verification and probe; nothing is trusted from a marker file.
      input.signal.throwIfAborted()
      assertUnlinkedStore(destination)
      await input.assertApproved()
      try { await rename(destination, backup); replaced = true } catch (error) { if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error }
      await rename(stage, destination)
      published = true
      // Gradle preflight verifies the retained distribution, not an invented marker.
      const archiveName = basename(new URL(entry.url).pathname)
      await cp(archive, join(destination, archiveName), { force: false })
      input.signal.throwIfAborted()
      await input.assertApproved()
      const committed = { ...installation, home: installation.home.replace(stage, destination), executable: installation.executable.replace(stage, destination), archive: join(destination, archiveName) }
      await rm(backup, { recursive: true, force: true })
      input.progress({ state: 'ready', message: null })
      return committed
    } catch (error) {
      if (published) await rm(destination, { recursive: true, force: true })
      if (replaced) await rename(backup, destination)
      throw error
    } finally {
      // The JVM just exited; Windows can hold the tree for a beat (EBUSY). The
      // stage is app-owned scratch — retries are free and failures are swallowed.
      for (const path of [stage, temporary]) {
        for (let attempt = 0; attempt < 8; attempt += 1) {
          try { await rm(path, { recursive: true, force: true }); break } catch { await new Promise((resolve) => setTimeout(resolve, 250)) }
        }
      }
    }
  }

  listJobs(limit = 20): EnvInstallJob[] {
    return this.#environment.listInstallJobs({ limit })
  }

  getJob(id: string): EnvInstallJob | undefined {
    return this.#environment.getInstallJob(id)
  }

  async #runJobBody(jobId: string, entry: EnvCatalog['toolchains'][number], trigger: EnvInstallJob['trigger']): Promise<EnvInstallJob> {
    const job = this.#environment.getInstallJob(jobId)
    if (job === undefined) {
      throw new ProvisioningError('E-INSTALL-JOB-UNKNOWN', `Install job ${jobId} disappeared before it ran.`)
    }
    // A job cancelled before it reached the head of the queue has no
    // AbortController yet. Never ask for consent or start a transfer for it.
    if (job.state === 'cancelled') return job
    const now = this.#now()
    const ledgerRunId = `install-${job.id}`
    const controller = new AbortController()
    this.#cancelHandles.set(job.id, controller)
    this.#ledger?.beginRun({
      runId: ledgerRunId,
      taskTitle: `Install ${entry.label}`,
      startedAt: now
    })
    // One bounded event per DISTINCT persisted state, so a progress write inside a
    // state never duplicates it on the timeline.
    let lastLedgerState: EnvInstallJob['state'] | 'none' = 'none'
    const emitState = (state: EnvInstallJob['state'], failureClass: EnvInstallJob['failureClass']): void => {
      if (state === lastLedgerState) return
      lastLedgerState = state
      this.#ledger?.appendEvent(ledgerRunId, 'install.job.state', {
        jobId: job.id,
        toolchain: entry.id,
        state,
        ...(failureClass === null ? {} : { failureClass })
      }, this.#now())
    }
    emitState('planned', null)
    const patch = async (update: Parameters<EnvironmentRepository['updateInstallJob']>[1]): Promise<void> => {
      // A cancelled job is terminal: the running body must never resurrect it.
      if (this.#cancelledJobs.has(job.id) && update.state !== 'cancelled') return
      const next = this.#environment.updateInstallJob(job.id, update)
      if (next !== undefined) emitState(next.state, next.failureClass)
    }

    try {
      // --- E8.2 consent -------------------------------------------------------
      const destinationDir = join(this.#storeRoot, 'toolchains', entry.id, installDirName(entry.artifact))
      await patch({ state: 'awaitingConsent' })
      controller.signal.throwIfAborted()
      const approved = await this.#requestConsent({
        jobState: 'awaitingConsent',
        toolchainId: entry.id,
        label: entry.label,
        what: `${entry.label} (${entry.verify.type})`,
        source: entry.artifact,
        verify: entry.verify.type,
        location: destinationDir,
        sizeBytes: entry.sizeBytes,
        freeBytes: this.#freeBytes(),
        systemNote: 'No admin rights needed · PATH unchanged · Used only by SXCLAW processes'
      })
      controller.signal.throwIfAborted()
      const decisionId = this.#recordConsent?.({ approved, target: `environment.install:${entry.id}` }) ?? null
      if (!approved) {
        await patch({ state: 'denied', endedAt: this.#now(), consentDecisionId: decisionId })
        this.#ledger?.appendEvent(ledgerRunId, 'run.stopped', { reason: 'consent-denied' }, this.#now())
        return this.#environment.getInstallJob(job.id) as EnvInstallJob
      }
      controller.signal.throwIfAborted()

      // --- download (E8.4: real bytes only) -----------------------------------
      // The consent decision id rides onto the job here: install_jobs.consent_decision_id
      // has a real foreign key to permission_decisions, so the evidence chain
      // (job -> consent decision) is enforced by the database, not by discipline.
      const checksum = entry.verify.sums
      const expectedSha256 = entry.verify.type === 'sha256-pinned' && checksum !== null && /^[0-9a-fA-F]{64}$/.test(checksum)
        ? checksum
        : null
      const checksumUrl = expectedSha256 === null ? checksum : null
      const archiveDir = join(this.#storeRoot, 'artifacts', job.id)
      await mkdir(archiveDir, { recursive: true })
      const archivePath = join(archiveDir, basename(new URL(entry.artifact).pathname))
      await patch({ state: 'downloading', totalBytes: entry.sizeBytes, consentDecisionId: decisionId })
      const download = await downloadArtifact({
        url: entry.artifact,
        destinationFile: archivePath,
        trustedHosts: entry.trustedHosts,
        signal: controller.signal,
        onProgress: (progress) => {
          try {
            void patch({ bytes: progress.bytesReceived, totalBytes: progress.totalBytes })
          } catch {
            // A progress write must never abort a healthy download.
          }
        }
      })
      await patch({ bytes: download.bytes, totalBytes: download.totalBytes })
      controller.signal.throwIfAborted()

      // --- verify (E8.3) -------------------------------------------------------
      await patch({ state: 'verifying' })
      const resolvedExpected = expectedSha256 ?? (checksumUrl === null ? null : await sidecarSha256(checksumUrl))
      if (resolvedExpected === null) {
        await rm(archivePath, { force: true })
        await patch({
          state: 'failed',
          endedAt: this.#now(),
          failureClass: 'installer',
          errorCode: 'E-INSTALL-NO-CHECKSUM',
          error: { code: 'E-INSTALL-NO-CHECKSUM', message: 'No checksum could be resolved for this artifact, so it cannot be verified (E4 no bypass).' }
        })
        return this.#environment.getInstallJob(job.id) as EnvInstallJob
      }
      const verification = await verifyArtifact(archivePath, resolvedExpected)
      if (!verification.verified) {
        // E8.3: delete the file, keep a SHA + size record, never run it.
        await rm(archivePath, { force: true })
        await rm(archiveDir, { recursive: true, force: true })
        this.#environment.saveArtifact({
          id: job.id,
          url: entry.artifact,
          size: verification.bytes,
          sha256: verification.actualSha256,
          verifyMethod: entry.verify.type,
          verifyResult: 'failed',
          publisherSigResult: null,
          osSigResult: null,
          storedPath: null,
          createdAt: this.#now()
        })
        await patch({
          state: 'failed',
          endedAt: this.#now(),
          artifactId: job.id,
          failureClass: 'integrity',
          errorCode: 'E-INSTALL-INTEGRITY',
          error: {
            code: 'E-INSTALL-INTEGRITY',
            message: "Download didn't match the publisher's checksum. The file was deleted.",
            raw: `expected ${verification.expectedSha256}, found ${verification.actualSha256} (${verification.bytes} bytes)`
          }
        })
        this.#ledger?.appendEvent(ledgerRunId, 'run.failed', { jobId: job.id, reason: 'integrity' }, this.#now())
        return this.#environment.getInstallJob(job.id) as EnvInstallJob
      }

      controller.signal.throwIfAborted()
      // --- extract (atomic; magic-byte dispatch) -------------------------------
      await patch({ state: 'extracting' })
      let extraction
      try {
        extraction = await extractArchiveByMagic(archivePath, destinationDir)
      } catch (error) {
        await rm(archivePath, { force: true })
        await patch({
          state: 'failed',
          endedAt: this.#now(),
          failureClass: 'installer',
          errorCode: 'E-INSTALL-EXTRACT',
          error: { code: 'E-INSTALL-EXTRACT', message: error instanceof Error ? error.message : String(error) }
        })
        return this.#environment.getInstallJob(job.id) as EnvInstallJob
      }

      controller.signal.throwIfAborted()
      // --- register + probe (E8.5 steps 1–3) -----------------------------------
      await patch({ state: 'registering' })
      // Multi-platform catalogs give each platform its own entry id; `tool` names the
      // runtime (defaults to the id for legacy single-platform documents).
      const toolCandidate = entry.tool ?? entry.id
      const parsedTool = envToolIdSchema.safeParse(toolCandidate)
      if (!parsedTool.success) {
        throw new ProvisioningError(
          'E-INSTALL-UNKNOWN-TOOLCHAIN',
          `The catalog entry "${entry.id}" does not name a known runtime (${toolCandidate}).`
        )
      }
      const entryTool = parsedTool.data
      const executablePath = await findExecutable(destinationDir, entryTool)
      const fingerprint = executablePath === null
        ? null
        : await stat(executablePath).then((s) => `${s.size}:${Math.round(s.mtimeMs)}`, () => null)
      const saved = this.#environment.saveDiscoveredToolchain({
        id: toolchainId(entryTool, executablePath ?? destinationDir),
        tool: entryTool,
        version: null,
        source: 'store',
        path: executablePath ?? destinationDir,
        arch: process.arch === 'arm64' ? 'arm64' : 'x64',
        fingerprint,
        health: 'unverified',
        lastProbeId: null,
        installedByJobId: job.id,
        note: extraction.notes.length > 0 ? extraction.notes.slice(0, 3).join('; ') : null
      })
      const artifact = this.#environment.saveArtifact({
        id: job.id,
        url: entry.artifact,
        size: verification.bytes,
        sha256: verification.actualSha256,
        verifyMethod: entry.verify.type,
        verifyResult: 'verified',
        publisherSigResult: null,
        osSigResult: null,
        storedPath: archivePath,
        createdAt: this.#now()
      })

      await patch({ state: 'probing', artifactId: artifact.id, toolchainId: saved.id })
      const probe = await this.#probe(saved)
      this.#environment.recordProbe({
        record: probe.record,
        health: probe.health,
        version: probe.version,
        note: probe.note
      })

      if (probe.health === 'healthy' || probe.health === 'outdated') {
        await patch({ state: 'ready', endedAt: this.#now() })
        this.#ledger?.appendEvent(ledgerRunId, 'run.completed', { jobId: job.id }, this.#now())
        try {
          this.#onInstalled?.(saved.id)
        } catch {
          // A refresh failure must not fail a completed install; the store rows exist.
        }
      } else {
        await patch({
          state: 'failed',
          endedAt: this.#now(),
          failureClass: 'probe',
          errorCode: 'E-INSTALL-PROBE',
          error: { code: 'E-INSTALL-PROBE', message: `The install finished but the probe reported ${probe.health}.`, ...(probe.note === null ? {} : { raw: probe.note }) }
        })
        this.#ledger?.appendEvent(ledgerRunId, 'run.failed', { jobId: job.id, reason: 'probe' }, this.#now())
      }
      return this.#environment.getInstallJob(job.id) as EnvInstallJob
    } catch (error) {
      // A cancelled job is a terminal the user chose; never report it as a failure.
      if (this.#cancelledJobs.has(job.id) || controller.signal.aborted) {
        await rm(join(this.#storeRoot, 'artifacts', job.id), { recursive: true, force: true }).catch(() => undefined)
        return this.#environment.getInstallJob(job.id) as EnvInstallJob
      }
      const message = error instanceof Error ? error.message : String(error)
      const kind = typeof error === 'object' && error !== null && 'code' in error
        ? String((error as { code: unknown }).code)
        : ''
      const failureClass = kind === 'network' || kind === 'untrusted-host' ? 'network' : 'installer'
      try {
        await patch({
          state: 'failed',
          endedAt: this.#now(),
          failureClass,
          errorCode: 'E-INSTALL-FAILED',
          error: { code: 'E-INSTALL-FAILED', message }
        })
        this.#ledger?.appendEvent(`install-${job.id}`, 'run.failed', { reason: failureClass }, this.#now())
      } catch {
        // The repository enforces monotonic bytes; a failure during a progress race
        // must not hide the real error below.
      }
      return this.#environment.getInstallJob(job.id) as EnvInstallJob
    }
  }
}

/** Publish only cmdline-tools/latest; installed platforms, images, ADB and licences are not ours to replace. */
export async function publishAndroidCommandLineTools(input: {
  stage: string; destination: string; archive: string; entry: PortableToolManifestEntry; installation: ProjectToolInstallation
  assertApproved(): Promise<void>; signal: AbortSignal
}): Promise<ProjectToolInstallation> {
  const { cp } = await import('node:fs/promises')
  const target = join(input.destination, 'sdk', 'cmdline-tools', 'latest')
  const source = join(input.stage, 'sdk', 'cmdline-tools', 'latest')
  const backup = `${target}.backup-${randomUUID()}`
  let replaced = false
  let published = false
  assertUnlinkedStore(target)
  assertUnlinkedStore(source)
  await input.assertApproved()
  input.signal.throwIfAborted()
  await mkdir(dirname(target), { recursive: true })
  try {
    try { await rename(target, backup); replaced = true } catch (error) { if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error }
    await rename(source, target)
    published = true
    const retained = join(input.destination, basename(new URL(input.entry.url).pathname))
    assertUnlinkedStore(retained)
    if (!existsSync(retained)) await cp(input.archive, retained, { force: false, errorOnExist: true })
    input.signal.throwIfAborted()
    await input.assertApproved()
    const committed = { ...input.installation,
      home: input.installation.home.replace(input.stage, input.destination),
      executable: input.installation.executable.replace(input.stage, input.destination), archive: input.archive }
    await rm(backup, { recursive: true, force: true })
    return committed
  } catch (error) {
    if (published) await rm(target, { recursive: true, force: true })
    if (replaced) await rename(backup, target)
    throw error
  }
}

function assertUnlinkedStore(path: string): void {
  if (!isAbsolute(path)) throw new Error('Managed tool path must be absolute.')
  const absolute = resolve(path)
  let current = parse(absolute).root
  for (const component of absolute.slice(current.length).split(sep).filter(Boolean)) {
    current = join(current, component)
    if (existsSync(current) && lstatSync(current).isSymbolicLink()) throw new Error('Managed tool path contains a link or junction.')
  }
}

export interface ProjectToolInstallation {
  readonly tool: PortableToolManifestEntry['tool'] | 'ruby'
  readonly home: string
  readonly executable: string
  readonly version: string
  readonly archive?: string
}
export interface ProjectToolInstallInput {
  readonly manifestId: string
  readonly scopeKey: string
  readonly signal: AbortSignal
  readonly environment?: NodeJS.ProcessEnv
  /** Server-only live grant check. Never expose this operation directly over IPC. */
  readonly assertApproved: () => Promise<void>
  readonly progress: (patch: Partial<Pick<ProjectSetupEntry, 'state' | 'bytes' | 'message' | 'totalBytes' | 'bytesPerSecond' | 'etaSeconds'>>) => void
}
export const projectToolDestination = (storeRoot: string, scopeKey: string, id: string): string =>
  join(storeRoot, 'projects', createHash('sha256').update(scopeKey).digest('hex'), 'tools', id)

/** Resolve only reviewed HTTPS redirects. The pipeline then receives a direct URL;
 *  every redirect (including expiring GitHub release CDN URLs) is revalidated. */
export async function resolvePortableDownloadUrl(url: string, hosts: readonly string[], signal: AbortSignal): Promise<string> {
  for (let redirects = 0; redirects < 5; redirects += 1) {
    const parsed = new URL(url)
    if (parsed.protocol !== 'https:' || parsed.username || parsed.password || !hosts.includes(parsed.hostname) || (parsed.port && parsed.port !== '443')) throw new Error('Untrusted portable artifact redirect refused.')
    const response = await fetch(url, { method: 'HEAD', redirect: 'manual', signal })
    if (response.ok) return url
    if (response.status < 300 || response.status > 399 || !response.headers.get('location')) throw new Error(`Artifact source returned HTTP ${response.status}.`)
    url = new URL(response.headers.get('location')!, url).href
  }
  throw new Error('Too many artifact redirects.')
}

export async function probePortableTool(entry: Pick<PortableToolManifestEntry, 'tool' | 'version'>, root: string, environment: NodeJS.ProcessEnv, scratch: string, signal: AbortSignal): Promise<ProjectToolInstallation> {
  const directories = (await readdir(root, { withFileTypes: true })).filter((item) => item.isDirectory() && !item.isSymbolicLink())
  if (entry.tool.startsWith('netfx')) {
    const home = join(root, 'build')
    const folder = join(home, '.NETFramework', 'v' + entry.version)
    const executable = join(folder, 'mscorlib.dll')
    for (const file of [executable, join(folder, 'RedistList', 'FrameworkList.xml')]) {
      assertUnlinkedStore(file)
      if (!lstatSync(file).isFile()) throw new Error('The downloaded targeting pack is incomplete.')
    }
    return { tool: entry.tool, version: entry.version, home, executable }
  }
  const baseHome = entry.tool === 'android-cmdline' ? join(root, 'sdk') : entry.tool === 'dotnet' ? root : directories.length === 1 ? join(root, directories[0]!.name) : root
  const home = entry.tool === 'jdk' && process.platform === 'darwin' && existsSync(join(baseHome, 'Contents', 'Home')) ? join(baseHome, 'Contents', 'Home') : baseHome
  // Minimal process environment: never inherit NODE_OPTIONS, JAVA_TOOL_OPTIONS,
  // CLASSPATH, Python startup hooks or workspace PATH entries during a probe.
  const env: NodeJS.ProcessEnv = { SystemRoot: process.env.SystemRoot, WINDIR: process.env.WINDIR, TEMP: scratch, TMP: scratch, HOME: scratch, USERPROFILE: scratch,
    PATH: environment.PATH ?? '', JAVA_HOME: environment.JAVA_HOME, GRADLE_USER_HOME: join(scratch, 'gradle') }
  let executable: string
  let args: string[]
  if (entry.tool === 'jdk') {
    const metadata = readJdkRelease(home)
    if (metadata === null || metadata.version !== entry.version) throw new Error('JDK release metadata/native java+javac do not match the approved JDK.')
    for (const [file, pattern] of [[metadata.javaPath, /version "([^"]+)"/u], [metadata.javacPath, /javac\s+([^\s]+)/u]] as const) {
      const result = await spawnTool(file, ['-version'], 20_000, env, signal, scratch)
      if (result.exitCode !== 0 || pattern.exec(`${result.stdout}\n${result.stderr}`)?.[1] !== metadata.version) throw new Error('The approved JDK failed its native java/javac version probe.')
    }
    return { tool: entry.tool, home, executable: metadata.javaPath, version: metadata.version }
  }
  if (entry.tool === 'go') {
    const executable = join(home, 'bin', process.platform === 'win32' ? 'go.exe' : 'go')
    if (!existsSync(executable) || !existsSync(join(home, 'src', 'runtime', 'runtime.go'))) throw new Error('The Go archive is missing its compiler or standard library source.')
    const goEnv = { ...env, GOROOT: home, GOTOOLCHAIN: 'local', GOPROXY: 'off', GOSUMDB: 'off', GOCACHE: join(scratch, 'go-cache'), GOPATH: join(scratch, 'go-path') }
    const version = await spawnTool(executable, ['version'], 20_000, goEnv, signal, scratch)
    if (version.exitCode !== 0 || !version.stdout.trim().startsWith(`go version go${entry.version} `)) throw new Error('Go did not report the approved native version.')
    const fixture = join(scratch, 'main.go')
    await (await import('node:fs/promises')).writeFile(fixture, 'package main\nfunc main() {}\n', { flag: 'wx' })
    const compiled = await spawnTool(executable, ['build', '-o', join(scratch, process.platform === 'win32' ? 'probe.exe' : 'probe'), fixture], 60_000, goEnv, signal, scratch)
    if (compiled.exitCode !== 0) throw new Error('The Go compiler could not compile an isolated standard-library-free program.')
    return { tool: 'go', home, executable, version: entry.version }
  }
  if (entry.tool === 'node' || entry.tool === 'dotnet' || entry.tool === 'cmake') {
    return await probeNativeProjectTool(entry.tool, home, scratch, signal, entry.version)
  }
  else if (entry.tool === 'ktfmt') {
    executable = join(home, 'ktfmt.exe')
    args = ['--version']
  }
  else if (entry.tool === 'php') {
    executable = join(home, process.platform === 'win32' ? 'php.exe' : 'php')
    args = ['-v']
    if (!existsSync(executable)) throw new Error('The PHP archive is missing its native php executable.')
  }
  else if (entry.tool === 'cpp') {
    // A C++ row must actually compile AND run a tiny standard-library program before
    // it may be marked ready — a version banner alone proves nothing about linking.
    const compiler = join(home, 'bin', process.platform === 'win32' ? 'g++.exe' : 'g++')
    if (!existsSync(compiler)) throw new Error('The MinGW-w64 archive is missing its native g++ compiler.')
    const compileEnv = { ...env, PATH: `${join(home, 'bin')}${process.platform === 'win32' ? ';' : ':'}${env.PATH ?? ''}` }
    const version = await spawnTool(compiler, ['--version'], 30_000, compileEnv, signal, scratch, undefined, { windowsJob: true })
    if (version.exitCode !== 0 || !version.stdout.includes(entry.version)) throw new Error('The approved C++ compiler did not report its native version.')
    const fixture = join(scratch, 'probe.cpp')
    await (await import('node:fs/promises')).writeFile(fixture, '#include <iostream>\nint main() { std::cout << "probe-ok"; }\n', { flag: 'w' })
    const compiled = await spawnTool(compiler, ['-std=c++17', fixture, '-o', join(scratch, process.platform === 'win32' ? 'probe.exe' : 'probe')], 120_000, compileEnv, signal, scratch, undefined, { windowsJob: true })
    if (compiled.exitCode !== 0) throw new Error('The approved C++ compiler could not compile and link an iostream program.')
    const run = await spawnTool(join(scratch, process.platform === 'win32' ? 'probe.exe' : 'probe'), [], 30_000, compileEnv, signal, scratch, undefined, { windowsJob: true })
    if (run.exitCode !== 0 || run.stdout.trim() !== 'probe-ok') throw new Error('The compiled C++ probe program did not run correctly.')
    return { tool: entry.tool, home, executable: compiler, version: entry.version }
  }
  else if (entry.tool === 'rust') {
    // The dist archive merges into one prefix, so rustc/cargo/std live at <home>.
    const rustc = join(home, 'bin', process.platform === 'win32' ? 'rustc.exe' : 'rustc')
    const cargo = join(home, 'bin', process.platform === 'win32' ? 'cargo.exe' : 'cargo')
    if (!existsSync(rustc) || !existsSync(join(home, 'lib', 'rustlib'))) throw new Error('The Rust toolchain is missing rustc or its standard library.')
    const rustEnv = { ...env, CARGO_HOME: join(scratch, 'cargo-home'), RUSTUP_HOME: join(scratch, 'rustup-home') }
    const version = await spawnTool(rustc, ['--version'], 30_000, rustEnv, signal, scratch)
    if (version.exitCode !== 0 || !version.stdout.includes(entry.version)) throw new Error('The approved Rust toolchain did not report its native version.')
    const cargoVersion = await spawnTool(cargo, ['--version'], 30_000, rustEnv, signal, scratch)
    if (cargoVersion.exitCode !== 0 || !cargoVersion.stdout.startsWith('cargo ')) throw new Error('The approved Rust toolchain has no working cargo.')
    return { tool: entry.tool, home, executable: rustc, version: entry.version }
  }
  else if (entry.tool === 'flutter') {
    // The official stable zip carries a populated Dart SDK cache; the probe must run
    // fully offline (no artifact downloads are triggered or permitted here).
    const flutterScript = join(home, 'bin', process.platform === 'win32' ? 'flutter.bat' : 'flutter')
    const dart = join(home, 'bin', 'cache', 'dart-sdk', 'bin', process.platform === 'win32' ? 'dart.exe' : 'dart')
    if (!existsSync(flutterScript) || !existsSync(dart)) throw new Error('The Flutter archive is missing its launcher or its bundled Dart SDK cache.')
    const version = await spawnTool(dart, ['--version'], 60_000, env, signal, scratch)
    if (version.exitCode !== 0) throw new Error('The bundled Dart SDK of the approved Flutter archive did not run.')
    return { tool: entry.tool, home, executable: flutterScript, version: entry.version }
  }
  else if (entry.tool === 'android-cmdline') { executable = join(home, 'cmdline-tools', 'latest', 'bin', process.platform === 'win32' ? 'sdkmanager.bat' : 'sdkmanager'); args = ['--version'] }
  else if (entry.tool === 'gradle') {
    const jdk = env.JAVA_HOME ? readJdkRelease(env.JAVA_HOME) : null
    if (jdk === null) throw new Error('Gradle requires an approved, probed JDK.')
    executable = jdk.javaPath
    args = ['-cp', join(home, 'lib', `gradle-launcher-${entry.version}.jar`), 'org.gradle.launcher.GradleMain', '--version', '--offline', '--no-daemon']
  } else throw new Error(`No reviewed native probe is available for ${entry.tool}; no readiness claimed.`)
  // A version probe can fail TRANSIENTLY (a first-run JVM, antivirus scanning the
  // fresh tree, a file lock). One quiet retry after a short settle beats failing
  // the whole reviewed install for noise — and when it still fails, the tool's
  // real output rides in the message so the UI can explain what actually happened.
  const probeOnce = async (): Promise<{ exitCode: number | null; output: string }> => {
    const result = await spawnTool(executable, args, 120_000, env, signal, scratch)
    return { exitCode: result.exitCode, output: `${result.stdout}\n${result.stderr}`.trim() }
  }
  let probe = await probeOnce()
  if (probe.exitCode !== 0) {
    signal.throwIfAborted()
    await new Promise((resolve) => setTimeout(resolve, 3_000))
    signal.throwIfAborted()
    probe = await probeOnce()
  }
  const probePassed = probe.exitCode === 0 &&
    (entry.tool === 'android-cmdline'
      // sdkmanager --version prints its own tool version (e.g. "12.0"), never the
      // repository revision the manifest names — a standalone number is the pass.
      ? /^\s*\d+(?:\.\d+)*\s*$/mu.test(probe.output)
      : probe.output.includes(entry.version))
  if (!probePassed) throw new Error(`${entry.tool} did not pass its version probe (exit ${probe.exitCode === null ? 'none' : probe.exitCode}). Tool output: ${probe.output.slice(0, 600) || '(no output)'}`)
  return { tool: entry.tool, home, executable, version: entry.version }
}

/** Shared by approved local probes and staged publisher archives. No project code,
 * package restore, compiler install, workload download or machine PATH mutation. */
export async function probeNativeProjectTool(tool: 'node' | 'dotnet' | 'cmake', home: string, scratch: string, signal: AbortSignal, expectedVersion?: string, exactExecutable?: string): Promise<ProjectToolInstallation> {
  signal.throwIfAborted()
  const executable = exactExecutable ?? join(home, tool === 'cmake' || (tool === 'node' && process.platform !== 'win32') ? 'bin' : '', `${tool}${process.platform === 'win32' ? '.exe' : ''}`)
  const requireFile = (file: string): void => {
    assertUnlinkedStore(file)
    if (!lstatSync(file).isFile()) throw new Error(`The approved ${tool} requires a native executable and its supporting files.`)
  }
  requireFile(executable)
  const env: NodeJS.ProcessEnv = {
    SystemRoot: process.env.SystemRoot, WINDIR: process.env.WINDIR, PATH: dirname(executable),
    TEMP: scratch, TMP: scratch, HOME: scratch, USERPROFILE: scratch, APPDATA: scratch, LOCALAPPDATA: scratch,
    DOTNET_ROOT: home, DOTNET_ROOT_X64: home, DOTNET_CLI_HOME: scratch, DOTNET_MULTILEVEL_LOOKUP: '0',
    DOTNET_CLI_TELEMETRY_OPTOUT: '1', DOTNET_SKIP_FIRST_TIME_EXPERIENCE: '1', DOTNET_NOLOGO: '1',
    DOTNET_CLI_WORKLOAD_UPDATE_NOTIFY_DISABLE: 'true', DOTNET_GENERATE_ASPNET_CERTIFICATE: 'false',
    DOTNET_ADD_GLOBAL_TOOLS_TO_PATH: 'false', DOTNET_EnableDiagnostics: '0',
    NPM_CONFIG_USERCONFIG: join(scratch, 'no-user-npmrc'), NPM_CONFIG_GLOBALCONFIG: join(scratch, 'no-global-npmrc'),
    NPM_CONFIG_CACHE: join(scratch, 'npm-cache'), NPM_CONFIG_UPDATE_NOTIFIER: 'false', NPM_CONFIG_AUDIT: 'false'
  }
  const run = async (args: string[]): Promise<string> => {
    signal.throwIfAborted()
    const result = await spawnTool(executable, args, 30_000, env, signal, scratch)
    signal.throwIfAborted()
    if (result.exitCode !== 0) {
      const detail = (result.stderr.trim() || result.stdout.trim()).slice(0, 400)
      throw new Error(tool + ' ' + args.join(' ') + ' failed (exit ' + (result.exitCode ?? 'unknown') + '). ' + (detail || 'No tool output.'))
    }
    return result.stdout.trim()
  }
  const output = await run(['--version'])
  const version = (tool === 'node' ? /^v(\d+\.\d+\.\d+)$/u : tool === 'cmake' ? /^cmake version (\d+\.\d+\.\d+)(?:\r?\n|$)/u : /^(\d+\.\d+\.\d+)$/u).exec(output)?.[1]
  if (!version || (expectedVersion !== undefined && version !== expectedVersion)) throw new Error(`${tool} returned an unexpected native version.`)
  if (tool === 'node') {
    // Run npm's official CLI through the exact probed Node; never npm.cmd or a PATH shim.
    const cli = join(home, ...(process.platform === 'win32' ? [] : ['lib']), 'node_modules', 'npm', 'bin', 'npm-cli.js')
    requireFile(cli)
    if (!/^\d+\.\d+\.\d+$/u.test(await run([cli, '--version']))) throw new Error('Node was found, but its npm CLI did not pass verification.')
  } else if (tool === 'dotnet') {
    requireFile(join(home, 'sdk', version, 'dotnet.dll'))
    const sdks = await run(['--list-sdks'])
    const sdkRoot = resolve(home, 'sdk').toLowerCase()
    if (!sdks.split(/\r?\n/u).some((line) => {
      const match = /^(\d+\.\d+\.\d+) \[(.+)\]$/u.exec(line)
      return match?.[1] === version && resolve(match[2]!).toLowerCase() === sdkRoot
    })) throw new Error('The selected .NET host did not report an SDK in its own approved installation.')
  } else {
    const capabilities: unknown = JSON.parse(await run(['-E', 'capabilities']))
    if (!capabilities || typeof capabilities !== 'object' || !('version' in capabilities) ||
      (capabilities as { version?: { string?: unknown } }).version?.string !== version) throw new Error('CMake did not pass its native capabilities probe.')
  }
  return { tool, home, executable, version }
}

/** Verify the publisher's actual digest algorithm, with bounded, abortable reads. */
export async function verifyPortableArtifact(file: string, entry: Pick<PortableToolManifestEntry, 'sha256' | 'sha512' | 'maxBytes' | 'sizeBytes'>, signal: AbortSignal): Promise<{ verified: boolean }> {
  signal.throwIfAborted()
  const metadata = await stat(file)
  if (!metadata.isFile() || metadata.size > entry.maxBytes || (entry.sizeBytes !== null && metadata.size !== entry.sizeBytes)) return { verified: false }
  if ((entry.sha256 === undefined) === (entry.sha512 === undefined)) throw new Error('Exactly one publisher checksum is required.')
  const digest = createHash(entry.sha256 ? 'sha256' : 'sha512')
  let bytes = 0
  for await (const chunk of createReadStream(file, { signal })) {
    bytes += (chunk as Buffer).length
    if (bytes > entry.maxBytes) throw new Error('Portable artifact exceeded its reviewed size bound.')
    digest.update(chunk as Buffer)
  }
  signal.throwIfAborted()
  return { verified: bytes === metadata.size && digest.digest('hex') === (entry.sha256 ?? entry.sha512) }
}

/** `<version-or-stem>-<os>-<arch>` style directory name from the artifact URL. */
const installDirName = (artifactUrl: string): string => {
  try {
    const stem = basename(new URL(artifactUrl).pathname).replace(/\.(zip|tar\.gz|tgz)$/i, '')
    return stem.length > 0 ? stem : 'install'
  } catch {
    return 'install'
  }
}

/** Reads a sidecar checksum; failure means "none" (the caller refuses honestly). */
const sidecarSha256 = async (url: string): Promise<string | null> => fetchSidecarSha256(url)

/**
 * Finds the tool's executable inside the extracted layout. Only layouts the catalog
 * actually ships are understood (a `bin/` directory with the tool's name, `.exe` on
 * Windows); anything else registers the DESTINATION DIRECTORY as the toolchain path,
 * which the probe will honestly fail — never a guessed executable.
 */
const findExecutable = async (destinationDir: string, tool: string): Promise<string | null> => {
  const candidatesIn = (root: string): string[] => [
    join(root, 'bin', tool),
    join(root, 'bin', `${tool}.exe`),
    join(root, tool),
    join(root, `${tool}.exe`)
  ]
  const probe = async (root: string): Promise<string | null> => {
    for (const candidate of candidatesIn(root)) {
      try {
        if ((await stat(candidate)).isFile()) return candidate
      } catch {
        // try the next candidate
      }
    }
    return null
  }
  const direct = await probe(destinationDir)
  if (direct !== null) return direct
  // Vendor archives (the official Node zip/tar.gz, for example) extract into ONE
  // top-level directory (node-v24-win-x64/node.exe). When exactly one directory is
  // present and no other candidate matched, look inside it — never guessing between
  // several layouts.
  try {
    const entries = await readdir(destinationDir, { withFileTypes: true })
    const directories = entries.filter((entry) => entry.isDirectory())
    if (directories.length === 1 && directories[0] !== undefined) {
      return await probe(join(destinationDir, directories[0].name))
    }
  } catch {
    // unreadable destination: no executable claim
  }
  return null
}
