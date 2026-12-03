/**
 * E18 auto-repair — the real, local half.
 *
 * This engine diagnoses SXCLAW-owned state and proposes diffs:
 *
 *  - a store toolchain's files against its recorded `install-manifest.json` hashes;
 *  - a store toolchain whose recorded executable is missing or outside the store
 *    layout (a broken registration);
 *  - a SXCLAW-generated shim whose target executable is gone.
 *
 * It can APPLY only fixes that touch SXCLAW-owned files and need no download. Today
 * that is the dead-shim cleanup: deleting a marker-owned shim whose target no longer
 * exists. A corrupt store file needs a provisioner to fetch the replacement, which
 * this build does not have, so the plan is diagnosed and recorded but applying it
 * returns a typed "download unavailable" refusal — never a fabricated success.
 *
 * The engine never diagnoses PATH shadowing, JAVA_HOME, system changes, project
 * dependencies or venvs: those need evidence and consent flows this build does not
 * own, and pretending to repair them would be worse than listing them as unsupported.
 */

import { createHash } from 'node:crypto'
import {
  createReadStream,
  existsSync,
  readFileSync,
  readdirSync,
  statSync,
  unlinkSync,
  type Dirent
} from 'node:fs'
import { isAbsolute, join, relative, resolve } from 'node:path'
import type {
  EnvRepair,
  EnvRepairApplyAllResult,
  EnvRepairApplyInput,
  EnvRepairCandidate,
  EnvRepairFile,
  EnvRepairHistory,
  EnvRepairOutcome,
  EnvRepairReport,
  EnvToolchain,
  EnvToolchainManifest
} from '@openassist/shared-contracts'
import { SHIM_MARKER } from './system-exposure'

/** The persistence side this engine needs. Nothing here executes a plan. */
export interface RepairEnvironmentStore {
  listToolchains(): readonly EnvToolchain[]
  manifestForToolchain(toolchainId: string): EnvToolchainManifest | undefined
  saveRepair(repair: EnvRepair): EnvRepair
  listRepairs(limit?: number): readonly EnvRepair[]
}

export interface RepairServiceOptions {
  readonly store: RepairEnvironmentStore
  /** The app's own store directory; null means managed state cannot be checked. */
  readonly storeRoot: string | null
  readonly platform?: NodeJS.Platform
  readonly now?: () => number
}

/** A typed refusal the IPC layer turns into an API error. */
export class RepairError extends Error {
  constructor(readonly code: string, message: string) {
    super(message)
    this.name = 'RepairError'
  }
}

const MAX_MANIFEST_FILES = 5_000
const MAX_REPORTED_FILES = 500
const MAX_SHIM_BYTES = 64 * 1024

const sha256 = (value: string): string => createHash('sha256').update(value).digest('hex')

/** Hash a file with a stream so a large runtime cannot be loaded into memory. */
const hashFile = async (path: string): Promise<string | null> => {
  return await new Promise((resolveHash) => {
    let settled = false
    const finish = (value: string | null): void => {
      if (settled) return
      settled = true
      resolveHash(value)
    }
    const stream = createReadStream(path)
    const hash = createHash('sha256')
    stream.on('data', (chunk) => hash.update(chunk))
    stream.on('error', () => finish(null))
    stream.on('end', () => finish(hash.digest('hex')))
  })
}

/**
 * The store directory a manifest describes, derived from the executable path and the
 * manifest's own tool/version/os/arch key. Null means the path is not inside the
 * layout, which is itself a broken registration rather than a corrupt file.
 */
export const storeToolchainRoot = (
  executablePath: string,
  manifest: Pick<EnvToolchainManifest, 'tool' | 'version' | 'os' | 'arch'>
): string | null => {
  const normalized = executablePath.replaceAll('\\', '/')
  const marker = `/${manifest.tool}/${manifest.version}-${manifest.os}-${manifest.arch}/`
  const index = normalized.toLowerCase().lastIndexOf(marker.toLowerCase())
  if (index === -1) return null
  return resolve(normalized.slice(0, index + marker.length - 1))
}

/** A path that stays inside `root`; a manifest entry can never escape the store. */
const confined = (root: string, relativePath: string): string | null => {
  const absolute = resolve(root, relativePath)
  const check = relative(root, absolute)
  if (check.length === 0 || check.startsWith('..') || isAbsolute(check)) return null
  return absolute
}

const toPosix = (value: string): string => value.replaceAll('\\', '/')

/** The target a generated shim launches, or null when the file is not one of ours. */
export const managedShimTarget = (content: string, platform: NodeJS.Platform): string | null => {
  if (!content.includes(SHIM_MARKER)) return null
  if (platform === 'win32') {
    const match = /^\s*"([^"\r\n]+)"\s+%\*\s*$/m.exec(content)
    return match?.[1] ?? null
  }
  const match = /^exec "((?:[^"\\]|\\.)*)" "\$@"\s*$/m.exec(content)
  return match === null ? null : (match[1] ?? '').replaceAll('\\"', '"').replaceAll('\\\\', '\\')
}

const planHashFor = (candidate: Omit<EnvRepairCandidate, 'id' | 'planHash'>): string => {
  const stable = {
    problem: candidate.problem,
    toolchainId: candidate.toolchainId,
    path: candidate.path,
    files: [...candidate.files].sort((left, right) => left.path.localeCompare(right.path)),
    notes: candidate.notes
  }
  return sha256(JSON.stringify(stable)).slice(0, 16)
}

const withIdentity = (candidate: Omit<EnvRepairCandidate, 'id' | 'planHash'>): EnvRepairCandidate => {
  const planHash = planHashFor(candidate)
  return { ...candidate, id: `repair:${planHash}`, planHash }
}

export class EnvironmentRepairService {
  readonly #options: RepairServiceOptions
  readonly #platform: NodeJS.Platform
  readonly #now: () => number

  constructor(options: RepairServiceOptions) {
    this.#options = options
    this.#platform = options.platform ?? process.platform
    this.#now = options.now ?? Date.now
  }

  /**
   * Scan and record the plans. The rows are `planned` with no consent: a plan is
   * evidence, not a decision. Re-scanning the same state updates the same rows.
   */
  async scan(): Promise<EnvRepairReport> {
    const report = await this.#diagnose()
    for (const candidate of report.candidates) {
      this.#options.store.saveRepair(this.#row(candidate, null, 'planned', report.scannedAt))
    }
    return report
  }

  /** Apply exactly the plan the report showed; a changed state fails before writing. */
  async apply(input: EnvRepairApplyInput): Promise<EnvRepairOutcome> {
    if (input.id.length === 0 || input.planHash.length === 0) {
      throw new RepairError('E-REPAIR-INPUT', 'Choose a repair from the list that was just scanned.')
    }
    const report = await this.#diagnose()
    const candidate = report.candidates.find((entry) => entry.id === input.id)
    if (candidate === undefined || candidate.planHash !== input.planHash) {
      throw new RepairError(
        'E-REPAIR-STALE',
        'The store changed after this plan was scanned. Scan again and review the new plan before repairing.'
      )
    }
    return await this.#applyCandidate(candidate)
  }

  /**
   * E18 "Repair all": apply every automatic fix, then stop before the first plan that
   * needs consent. Only SXCLAW-owned state is automatic.
   */
  async applyAll(): Promise<EnvRepairApplyAllResult> {
    const report = await this.#diagnose()
    const automatic = report.candidates.filter((entry) => entry.automatic)
    const prompts = report.candidates.filter((entry) => !entry.automatic)
    const applied: EnvRepairOutcome[] = []
    const notes = [...report.notes]
    for (const candidate of automatic) {
      try {
        applied.push(await this.#applyCandidate(candidate))
      } catch (error) {
        // A real failure stops the batch; earlier successful fixes stay recorded.
        notes.push(
          `Repair stopped at ${candidate.problem}: ${error instanceof Error ? error.message : String(error)}`
        )
        return { applied, stoppedAt: candidate.id, notes }
      }
    }
    return { applied, stoppedAt: prompts[0]?.id ?? null, notes }
  }

  history(limit = 20): EnvRepairHistory {
    return {
      repairs: this.#options.store.listRepairs(limit).map((repair) => ({
        id: repair.id,
        problemCode: repair.problemCode,
        consent: repair.consent,
        result: repair.result,
        ts: repair.ts
      }))
    }
  }

  // -------------------------------------------------------------------------
  // Diagnosis
  // -------------------------------------------------------------------------

  async #diagnose(): Promise<EnvRepairReport> {
    const scannedAt = this.#now()
    const notes: string[] = []
    const candidates: EnvRepairCandidate[] = []
    const storeRoot = this.#options.storeRoot
    if (storeRoot === null) {
      notes.push('No SXCLAW store location is configured, so managed state cannot be checked.')
    } else if (!existsSync(storeRoot)) {
      notes.push('The SXCLAW store does not exist yet, so there are no managed files to verify.')
    }

    const storeToolchains = this.#options.store
      .listToolchains()
      .filter((toolchain) => toolchain.source === 'store')
    for (const toolchain of storeToolchains) {
      candidates.push(...(await this.#diagnoseToolchain(toolchain, notes)))
    }

    if (storeRoot !== null && existsSync(storeRoot)) {
      candidates.push(...this.#diagnoseShims(join(storeRoot, 'shims'), notes))
    }

    // Deterministic order: the UI and "Repair all" review the same list twice.
    candidates.sort((left, right) =>
      left.problem === right.problem
        ? left.id.localeCompare(right.id)
        : left.problem.localeCompare(right.problem)
    )
    const reportHash = sha256(
      candidates.map((candidate) => `${candidate.id}:${candidate.planHash}`).join('|')
    ).slice(0, 16)
    return { candidates, scannedAt, notes, reportHash }
  }

  async #diagnoseToolchain(toolchain: EnvToolchain, notes: string[]): Promise<EnvRepairCandidate[]> {
    const manifest = this.#options.store.manifestForToolchain(toolchain.id)
    if (manifest === undefined) {
      notes.push(
        `No install manifest is recorded for ${toolchain.tool} at ${toolchain.path}; its files cannot be verified against hashes.`
      )
      return []
    }
    const root = storeToolchainRoot(toolchain.path, manifest)
    if (root === null) {
      return [withIdentity({
        problem: 'store-registration-broken',
        automatic: false,
        needsDownload: true,
        toolchainId: toolchain.id,
        tool: toolchain.tool,
        version: toolchain.version,
        path: toolchain.path,
        files: [],
        notes: [
          `The recorded executable is not inside the store layout for ${manifest.tool} ${manifest.version}-${manifest.os}-${manifest.arch}.`,
          'A new install or a re-registration is required before this runtime can be verified.'
        ]
      })]
    }

    const files: EnvRepairFile[] = []
    const entries = Object.entries(manifest.files)
    let truncated = false
    for (const [relativePath, expected] of entries.slice(0, MAX_MANIFEST_FILES)) {
      const absolute = confined(root, relativePath)
      if (absolute === null) {
        notes.push(`Ignored a manifest path that escapes the store directory: ${relativePath}`)
        continue
      }
      if (!existsSync(absolute)) {
        files.push({
          path: toPosix(relativePath),
          issue: 'missing',
          expectedSha256: expected,
          actualSha256: null
        })
        continue
      }
      const actual = await hashFile(absolute)
      if (actual === null) {
        files.push({
          path: toPosix(relativePath),
          issue: 'unreadable',
          expectedSha256: expected,
          actualSha256: null
        })
      } else if (actual.toLowerCase() !== expected.toLowerCase()) {
        files.push({
          path: toPosix(relativePath),
          issue: 'hash-mismatch',
          expectedSha256: expected,
          actualSha256: actual
        })
      }
    }
    if (entries.length > MAX_MANIFEST_FILES) truncated = true

    // The executable is the one file a probe will run, so a missing one is a real
    // problem even when the manifest did not list it.
    if (!existsSync(toolchain.path)) {
      const relativeExecutable = toPosix(relative(root, toolchain.path))
      if (!files.some((file) => file.path === relativeExecutable)) {
        files.push({
          path: relativeExecutable,
          issue: 'missing',
          expectedSha256: null,
          actualSha256: null
        })
      }
    }

    if (files.length === 0) {
      if (entries.length === 0) {
        notes.push(
          `The install manifest for ${toolchain.tool} at ${toolchain.path} lists no files, so its integrity cannot be established.`
        )
      }
      return []
    }

    const reported = files.slice(0, MAX_REPORTED_FILES)
    const notesForCandidate = [
      `${files.length} file(s) differ from the install manifest.`,
      ...(truncated
        ? [`Only the first ${String(MAX_MANIFEST_FILES)} manifest entries were checked.`]
        : []),
      ...(files.length > reported.length
        ? [`Only the first ${String(MAX_REPORTED_FILES)} differing files are listed.`]
        : []),
      'Replacing these files needs a verified download, which this build cannot perform.'
    ]
    return [withIdentity({
      problem: 'store-file-corruption',
      automatic: false,
      needsDownload: true,
      toolchainId: toolchain.id,
      tool: toolchain.tool,
      version: toolchain.version,
      path: toolchain.path,
      files: reported,
      notes: notesForCandidate
    })]
  }

  #diagnoseShims(shimDirectory: string, notes: string[]): EnvRepairCandidate[] {
    if (!existsSync(shimDirectory)) return []
    let entries: Dirent[]
    try {
      entries = readdirSync(shimDirectory, { withFileTypes: true })
    } catch (error) {
      notes.push(
        `The shim directory could not be read: ${error instanceof Error ? error.message : String(error)}`
      )
      return []
    }
    const candidates: EnvRepairCandidate[] = []
    for (const entry of entries) {
      if (!entry.isFile()) continue
      if (this.#platform === 'win32' && !entry.name.endsWith('.cmd')) continue
      const path = join(shimDirectory, entry.name)
      let content: string
      try {
        if (statSync(path).size > MAX_SHIM_BYTES) continue
        content = readFileSync(path, 'utf8')
      } catch {
        continue
      }
      const target = managedShimTarget(content, this.#platform)
      if (target === null) continue // not marker-owned: never ours to delete
      if (existsSync(target)) continue
      candidates.push(withIdentity({
        problem: 'managed-shim-dead',
        automatic: true,
        needsDownload: false,
        toolchainId: null,
        tool: null,
        version: null,
        path,
        files: [],
        notes: [`Target no longer exists: ${target}`]
      }))
    }
    return candidates
  }

  // -------------------------------------------------------------------------
  // Apply
  // -------------------------------------------------------------------------

  async #applyCandidate(candidate: EnvRepairCandidate): Promise<EnvRepairOutcome> {
    if (candidate.problem === 'managed-shim-dead') return this.#removeDeadShim(candidate)
    // The remaining plans are genuine, but fixing them needs a verified download.
    this.#options.store.saveRepair(this.#row(candidate, 'granted', 'skipped', this.#now()))
    throw new RepairError(
      'E-REPAIR-DOWNLOAD-UNAVAILABLE',
      'This repair needs a verified download, and this build has no provisioner. The plan was recorded; nothing was changed.'
    )
  }

  #removeDeadShim(candidate: EnvRepairCandidate): EnvRepairOutcome {
    const path = candidate.path
    if (path === null) throw new RepairError('E-REPAIR-STALE', 'The shim plan no longer identifies a file.')
    let content: string
    try {
      content = readFileSync(path, 'utf8')
    } catch {
      throw new RepairError('E-REPAIR-STALE', 'The managed shim changed or disappeared after the scan.')
    }
    const target = managedShimTarget(content, this.#platform)
    if (target === null || existsSync(target)) {
      throw new RepairError(
        'E-REPAIR-STALE',
        'The managed shim is no longer dead or is no longer SXCLAW-owned. Scan again before repairing.'
      )
    }
    try {
      unlinkSync(path)
    } catch (error) {
      this.#options.store.saveRepair(this.#row(candidate, 'not-required', 'failed', this.#now()))
      throw new RepairError(
        'E-REPAIR-FAILED',
        `The dead shim could not be removed: ${error instanceof Error ? error.message : String(error)}`
      )
    }
    this.#options.store.saveRepair(this.#row(candidate, 'not-required', 'applied', this.#now()))
    return {
      id: candidate.id,
      problem: candidate.problem,
      outcome: 'applied',
      note: `Removed the managed shim at ${path}.`
    }
  }

  #row(
    candidate: EnvRepairCandidate,
    consent: EnvRepair['consent'],
    result: EnvRepair['result'],
    ts: number
  ): EnvRepair {
    return {
      id: candidate.id,
      problemCode: candidate.problem,
      plan: {
        candidate: {
          id: candidate.id,
          problem: candidate.problem,
          planHash: candidate.planHash,
          automatic: candidate.automatic,
          needsDownload: candidate.needsDownload,
          toolchainId: candidate.toolchainId,
          tool: candidate.tool,
          version: candidate.version,
          path: candidate.path,
          files: candidate.files,
          notes: candidate.notes
        }
      },
      consent,
      result,
      ts
    }
  }
}
