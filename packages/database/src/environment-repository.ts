/**
 * Environment repository (arreui E23) — the durable side of Part E.
 *
 * E23 lists the tables that make the environment layer survive a restart:
 * `platform_profile`, `toolchains`, `toolchain_probes`, `catalog_versions`,
 * `artifacts`, `install_jobs`, `project_requirements`, `env_plans`, `run_configs`,
 * `lsp_instances`/`dap_adapters`, `script_approvals`, `repairs` and the file-hash
 * manifests. This file is the only code that writes them.
 *
 * ## The one rule that shapes this file
 *
 * **ER1 — a toolchain is `healthy` only because a probe passed.** SQL cannot express
 * "this row's health is `healthy` only if the probe it names passed", so the rule is
 * enforced where the truth is written:
 *
 *   - `saveDiscoveredToolchain` is the only way a toolchain row comes into existence,
 *     and it accepts exactly one health state: `unverified`. A candidate that was
 *     found but not probed is `unverified` until a probe says otherwise.
 *   - `recordProbe` is the only way a health state other than `unverified` is
 *     written, and the only way `healthy` is written. It refuses a probe whose
 *     `passed` is false while claiming `healthy`, and it refuses a `healthy` claim
 *     for a probe row that does not exist.
 *
 * Everything else here is plain persistence, in the repo's existing style: a zod
 * schema validates on the way in, a row mapper validates on the way out, and a
 * corrupt row fails loudly rather than being quietly repaired into a plausible lie.
 *
 * ## What this repository deliberately does NOT do
 *
 * It executes nothing. A row records work that was done, or work that was planned;
 * the provisioner (E8) runs the work, the Probe Engine (E5.3) produces the evidence,
 * and this repository is where that evidence is filed. Sizes are stored as bytes,
 * never as percentages (ER6) — a percentage can only be invented when the total is
 * unknown.
 */

import type BetterSqlite3 from 'better-sqlite3'
import {
  envArtifactSchema,
  envCatalogSchema,
  envCatalogVersionRecordSchema,
  envHealthSummarySchema,
  envInstallJobSchema,
  envLanguageServiceSchema,
  envPlatformProfileSchema,
  envProbeRecordSchema,
  envProjectRequirementSchema,
  envRepairSchema,
  envRunConfigSchema,
  envScriptApprovalSchema,
  envStoredPlanSchema,
  envToolchainManifestSchema,
  envToolchainSchema,
  type EnvArtifact,
  type EnvCatalog,
  type EnvCatalogVersionRecord,
  type EnvHealthState,
  type EnvHealthSummary,
  type EnvInstallJob,
  type EnvLanguageService,
  type EnvPlatformProfile,
  type EnvProbeRecord,
  type EnvProjectRequirement,
  type EnvRepair,
  type EnvRunConfig,
  type EnvScriptApproval,
  type EnvStoredPlan,
  type EnvToolchain,
  type EnvToolchainManifest,
  type EnvToolchainSource,
  type EnvToolId
} from '@openassist/shared-contracts'

// ---------------------------------------------------------------------------
// Row shapes
// ---------------------------------------------------------------------------

interface PlatformProfileRow {
  readonly id: string
  readonly os: string
  readonly os_version: string
  readonly arch: string
  readonly emulated: number
  readonly libc: string | null
  readonly store_free_bytes: number | null
  readonly workspace_free_bytes: number | null
  readonly total_memory_bytes: number
  readonly available_memory_bytes: number
  readonly shells_json: string
  readonly proxy_json: string
  readonly ca_source: string | null
  readonly admin_capable: number
  readonly fingerprint: string
  readonly probed_at: number
  readonly notes_json: string
}

interface ToolchainRow {
  readonly id: string
  readonly tool: string
  readonly version: string | null
  readonly source: string
  readonly path: string
  readonly arch: string | null
  readonly fingerprint: string | null
  readonly health: string
  readonly last_probe_id: string | null
  readonly installed_by_job_id: string | null
  readonly note: string | null
  readonly updated_at: number
}

interface ToolchainProbeRow {
  readonly id: string
  readonly toolchain_id: string
  readonly commands_json: string
  readonly stdout_hash: string
  readonly exit_codes_json: string
  readonly passed: number
  readonly duration_ms: number
  readonly ts: number
  readonly version: string | null
  readonly notes_json: string
  readonly failure_code: string | null
}

interface CatalogVersionRow {
  readonly version: number
  readonly signature_ok: number
  readonly fetched_at: number
  readonly active: number
  readonly catalog_json: string | null
}

interface ArtifactRow {
  readonly id: string
  readonly url: string
  readonly size: number | null
  readonly sha256: string | null
  readonly verify_method: string | null
  readonly verify_result: string
  readonly publisher_sig_result: string | null
  readonly os_sig_result: string | null
  readonly stored_path: string | null
  readonly created_at: number
}

interface InstallJobRow {
  readonly id: string
  readonly kind: string
  readonly target: string
  readonly state: string
  readonly consent_decision_id: string | null
  readonly artifact_id: string | null
  readonly toolchain_id: string | null
  readonly trigger: string
  readonly started_at: number
  readonly ended_at: number | null
  readonly bytes: number
  readonly total_bytes: number | null
  readonly log_ref: string | null
  readonly error_json: string | null
  readonly failure_class: string | null
  readonly error_code: string | null
  readonly retry_of_job_id: string | null
}

interface ProjectRequirementRow {
  readonly id: string
  readonly workspace_id: string
  readonly root: string
  readonly ecosystem: string
  readonly runtime_constraint: string | null
  readonly constraint_source: string | null
  readonly pkg_manager: string | null
  readonly deps_state_json: string | null
  readonly analyzed_at: number
}

interface EnvPlanRow {
  readonly workspace_id: string
  readonly root: string
  readonly resolved_json: string
  readonly env_diff_json: string
  readonly computed_at: number
}

interface RunConfigRow {
  readonly id: string
  readonly workspace_id: string
  readonly name: string
  readonly kind: string
  readonly command: string
  readonly args_json: string
  readonly cwd: string | null
  readonly env_json: string
  readonly env_file: string | null
  readonly runtime_json: string
  readonly pre_launch: string | null
  readonly created_at: number
}

interface LanguageServiceRow {
  readonly id: string
  readonly language: string
  readonly toolchain_id: string | null
  readonly capabilities_json: string
  readonly state: string
  readonly crash_count: number
  readonly log_ref: string | null
  readonly updated_at: number
}

interface ScriptApprovalRow {
  readonly id: string
  readonly workspace_id: string
  readonly ecosystem: string
  readonly package: string
  readonly version: string
  readonly decision: string
  readonly decided_at: number
}

interface RepairRow {
  readonly id: string
  readonly problem_code: string
  readonly plan_json: string
  readonly consent: string | null
  readonly result: string | null
  readonly ts: number
}

interface ToolchainManifestRow {
  readonly id: string
  readonly toolchain_id: string | null
  readonly tool: string
  readonly version: string
  readonly os: string
  readonly arch: string
  readonly files_json: string
  readonly created_at: number
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

const parseJsonColumn = (table: string, column: string, raw: string): unknown => {
  try {
    return JSON.parse(raw)
  } catch (error) {
    throw new Error(
      `Corrupt JSON in ${table}.${column}: ${(error as Error).message}. ` +
        'The row was written by a corrupted build and cannot be trusted.'
    )
  }
}

const parseJsonOrNull = (table: string, column: string, raw: string | null): unknown =>
  raw === null ? null : parseJsonColumn(table, column, raw)

/**
 * Discovery priority (E5.2), verbatim: the store wins over a version manager, which
 * wins over PATH, which wins over a standard install location, which wins over a
 * registry entry. Lower number = higher priority. A venv sits last because it is the
 * most specific of all: it is chosen for the project it belongs to, not globally.
 */
const SOURCE_PRIORITY: Readonly<Record<string, number>> = {
  store: 0,
  'version-manager': 1,
  path: 2,
  standard: 3,
  registry: 4,
  venv: 5
}

/**
 * The states that need a human (E17's "needs attention" phrasing). `healthy` needs
 * nothing, and `unverified` needs a probe rather than a person, so neither counts.
 */
const ATTENTION_STATES: readonly EnvHealthState[] = [
  'missing',
  'outdated',
  'broken',
  'incompatible',
  'misconfigured',
  'permission-denied'
]

// ---------------------------------------------------------------------------
// Row mappers — every read goes through a zod schema
// ---------------------------------------------------------------------------

const fromPlatformProfileRow = (row: PlatformProfileRow): EnvPlatformProfile =>
  envPlatformProfileSchema.parse({
    id: row.id,
    os: row.os,
    osVersion: row.os_version,
    arch: row.arch,
    emulated: row.emulated === 1,
    libc: row.libc,
    storeFreeBytes: row.store_free_bytes,
    workspaceFreeBytes: row.workspace_free_bytes,
    totalMemoryBytes: row.total_memory_bytes,
    availableMemoryBytes: row.available_memory_bytes,
    shells: parseJsonColumn('platform_profile', 'shells_json', row.shells_json),
    proxy: parseJsonColumn('platform_profile', 'proxy_json', row.proxy_json),
    caSource: row.ca_source,
    adminCapable: row.admin_capable === 1,
    fingerprint: row.fingerprint,
    probedAt: row.probed_at,
    notes: parseJsonColumn('platform_profile', 'notes_json', row.notes_json)
  })

const fromToolchainRow = (row: ToolchainRow): EnvToolchain =>
  envToolchainSchema.parse({
    id: row.id,
    tool: row.tool,
    version: row.version,
    source: row.source,
    path: row.path,
    arch: row.arch,
    fingerprint: row.fingerprint,
    health: row.health,
    lastProbeId: row.last_probe_id,
    installedByJobId: row.installed_by_job_id,
    note: row.note
  })

const fromProbeRow = (row: ToolchainProbeRow): EnvProbeRecord =>
  envProbeRecordSchema.parse({
    id: row.id,
    toolchainId: row.toolchain_id,
    commands: parseJsonColumn('toolchain_probes', 'commands_json', row.commands_json),
    passed: row.passed === 1,
    durationMs: row.duration_ms,
    ts: row.ts,
    version: row.version,
    notes: parseJsonColumn('toolchain_probes', 'notes_json', row.notes_json),
    failureCode: row.failure_code
  })

const fromCatalogVersionRow = (row: CatalogVersionRow): EnvCatalogVersionRecord =>
  envCatalogVersionRecordSchema.parse({
    version: row.version,
    signatureOk: row.signature_ok === 1,
    fetchedAt: row.fetched_at,
    active: row.active === 1
  })

const fromArtifactRow = (row: ArtifactRow): EnvArtifact =>
  envArtifactSchema.parse({
    id: row.id,
    url: row.url,
    size: row.size,
    sha256: row.sha256,
    verifyMethod: row.verify_method,
    verifyResult: row.verify_result,
    publisherSigResult: row.publisher_sig_result,
    osSigResult: row.os_sig_result,
    storedPath: row.stored_path,
    createdAt: row.created_at
  })

const fromInstallJobRow = (row: InstallJobRow): EnvInstallJob =>
  envInstallJobSchema.parse({
    id: row.id,
    kind: row.kind,
    target: row.target,
    state: row.state,
    consentDecisionId: row.consent_decision_id,
    artifactId: row.artifact_id,
    toolchainId: row.toolchain_id,
    trigger: row.trigger,
    bytes: row.bytes,
    totalBytes: row.total_bytes,
    startedAt: row.started_at,
    endedAt: row.ended_at,
    logRef: row.log_ref,
    failureClass: row.failure_class,
    errorCode: row.error_code,
    error: parseJsonOrNull('install_jobs', 'error_json', row.error_json),
    retryOfJobId: row.retry_of_job_id
  })

const fromProjectRequirementRow = (row: ProjectRequirementRow): EnvProjectRequirement =>
  envProjectRequirementSchema.parse({
    id: row.id,
    workspaceId: row.workspace_id,
    root: row.root,
    ecosystem: row.ecosystem,
    runtimeConstraint: row.runtime_constraint,
    constraintSource: row.constraint_source,
    pkgManager: row.pkg_manager,
    depsState: parseJsonOrNull('project_requirements', 'deps_state_json', row.deps_state_json),
    analyzedAt: row.analyzed_at
  })

const fromEnvPlanRow = (row: EnvPlanRow): EnvStoredPlan =>
  envStoredPlanSchema.parse({
    workspaceId: row.workspace_id,
    root: row.root,
    resolved: parseJsonColumn('env_plans', 'resolved_json', row.resolved_json),
    envDiff: parseJsonColumn('env_plans', 'env_diff_json', row.env_diff_json),
    computedAt: row.computed_at
  })

const fromRunConfigRow = (row: RunConfigRow): EnvRunConfig =>
  envRunConfigSchema.parse({
    id: row.id,
    workspaceId: row.workspace_id,
    name: row.name,
    kind: row.kind,
    command: row.command,
    args: parseJsonColumn('run_configs', 'args_json', row.args_json),
    cwd: row.cwd,
    env: parseJsonColumn('run_configs', 'env_json', row.env_json),
    envFile: row.env_file,
    runtime: parseJsonColumn('run_configs', 'runtime_json', row.runtime_json),
    preLaunch: row.pre_launch,
    createdAt: row.created_at
  })

const fromLanguageServiceRow = (row: LanguageServiceRow): EnvLanguageService =>
  envLanguageServiceSchema.parse({
    id: row.id,
    language: row.language,
    toolchainId: row.toolchain_id,
    capabilities: parseJsonColumn('lsp_instances', 'capabilities_json', row.capabilities_json),
    state: row.state,
    crashCount: row.crash_count,
    logRef: row.log_ref,
    updatedAt: row.updated_at
  })

const fromScriptApprovalRow = (row: ScriptApprovalRow): EnvScriptApproval =>
  envScriptApprovalSchema.parse({
    id: row.id,
    workspaceId: row.workspace_id,
    ecosystem: row.ecosystem,
    package: row.package,
    version: row.version,
    decision: row.decision,
    decidedAt: row.decided_at
  })

const fromRepairRow = (row: RepairRow): EnvRepair =>
  envRepairSchema.parse({
    id: row.id,
    problemCode: row.problem_code,
    plan: parseJsonColumn('repairs', 'plan_json', row.plan_json),
    consent: row.consent,
    result: row.result,
    ts: row.ts
  })

const fromManifestRow = (row: ToolchainManifestRow): EnvToolchainManifest =>
  envToolchainManifestSchema.parse({
    id: row.id,
    toolchainId: row.toolchain_id,
    tool: row.tool,
    version: row.version,
    os: row.os,
    arch: row.arch,
    files: parseJsonColumn('toolchain_manifests', 'files_json', row.files_json),
    createdAt: row.created_at
  })

// ---------------------------------------------------------------------------
// Inputs
// ---------------------------------------------------------------------------

/**
 * What a probe established. The health state and the probe record must agree:
 *
 *   - a passing probe may be `healthy` or `outdated` (it works; it may just be old)
 *   - a failing probe may be any failure state except `healthy` and `outdated`
 *
 * `recordProbe` enforces this pairing, so a caller cannot file "the probe passed"
 * next to "the tool is broken" and have the UI believe both.
 */
export interface RecordProbeInput {
  readonly record: EnvProbeRecord
  readonly health: EnvHealthState
  /** The version parsed from the probe output; null when it could not be parsed. */
  readonly version?: string | null
  /** A non-fatal observation shown next to the health state. */
  readonly note?: string | null
}

/** The fields of an install job that may change after the job is created. */
export interface InstallJobPatch {
  readonly state?: EnvInstallJob['state']
  readonly bytes?: number
  readonly totalBytes?: number | null
  readonly endedAt?: number | null
  readonly logRef?: string | null
  readonly failureClass?: EnvInstallJob['failureClass']
  readonly errorCode?: string | null
  readonly error?: EnvInstallJob['error']
  readonly artifactId?: string | null
  readonly toolchainId?: string | null
  readonly consentDecisionId?: string | null
}

/** Which table holds the language service row. */
export type LanguageServiceKind = 'lsp' | 'dap'

export interface ListToolchainsOptions {
  readonly tool?: EnvToolId
  readonly source?: EnvToolchainSource
}

/**
 * The health states a PASSING probe may report, and the states a FAILING probe may
 * report. The two sets are disjoint, and `healthy` appears only in the first — that
 * is ER1 expressed as data.
 */
const PASSING_HEALTH_STATES: readonly EnvHealthState[] = ['healthy', 'outdated']
const FAILING_HEALTH_STATES: readonly EnvHealthState[] = [
  'missing',
  'broken',
  'incompatible',
  'misconfigured',
  'permission-denied'
]

/**
 * Durable store for the environment layer (arreui E23).
 *
 * The class is the evidence chain of Part E:
 *
 *   discovery  ->  toolchains row (health = unverified)
 *   probe      ->  toolchain_probes row  ->  toolchains row (health = <what the probe proved>)
 *   install    ->  install_jobs row (+ artifacts, + catalog_versions)
 *   project    ->  project_requirements row, env_plans row, run_configs row
 *   editor     ->  lsp_instances / dap_adapters rows
 *   repair     ->  repairs row, toolchain_manifests row
 *
 * Every write validates; every read re-validates. A row that cannot be parsed is an
 * error, never a silently dropped field.
 */
export class EnvironmentRepository {
  constructor(private readonly db: BetterSqlite3.Database) {}

  // -------------------------------------------------------------------------
  // Platform profile (E5.1)
  // -------------------------------------------------------------------------

  /**
   * Store a platform probe result.
   *
   * The row is keyed by the profile's fingerprint, so re-probing the same machine
   * updates one row instead of accumulating duplicates, while a machine whose
   * environment actually changed gets its own row and the previous fingerprint stays
   * on record (that is what makes E5.4's "re-probe when the fingerprint changed"
   * answerable after a restart).
   */
  savePlatformProfile(profile: EnvPlatformProfile): EnvPlatformProfile {
    const parsed = envPlatformProfileSchema.parse(profile)
    const id = parsed.id.length > 0 ? parsed.id : parsed.fingerprint
    const existing = this.db
      .prepare<[string], PlatformProfileRow>('SELECT * FROM platform_profile WHERE fingerprint = ?')
      .get(parsed.fingerprint)

    if (existing === undefined) {
      this.db
        .prepare(
          `INSERT INTO platform_profile
             (id, os, os_version, arch, emulated, libc, store_free_bytes, workspace_free_bytes,
              total_memory_bytes, available_memory_bytes, shells_json, proxy_json, ca_source,
              admin_capable, fingerprint, probed_at, notes_json)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          id,
          parsed.os,
          parsed.osVersion,
          parsed.arch,
          parsed.emulated ? 1 : 0,
          parsed.libc,
          parsed.storeFreeBytes,
          parsed.workspaceFreeBytes,
          parsed.totalMemoryBytes,
          parsed.availableMemoryBytes,
          JSON.stringify(parsed.shells),
          JSON.stringify(parsed.proxy),
          parsed.caSource,
          parsed.adminCapable ? 1 : 0,
          parsed.fingerprint,
          parsed.probedAt,
          JSON.stringify(parsed.notes)
        )
    } else {
      this.db
        .prepare(
          `UPDATE platform_profile SET
             os = ?, os_version = ?, arch = ?, emulated = ?, libc = ?, store_free_bytes = ?,
             workspace_free_bytes = ?, total_memory_bytes = ?, available_memory_bytes = ?,
             shells_json = ?, proxy_json = ?, ca_source = ?, admin_capable = ?,
             probed_at = ?, notes_json = ?
           WHERE fingerprint = ?`
        )
        .run(
          parsed.os,
          parsed.osVersion,
          parsed.arch,
          parsed.emulated ? 1 : 0,
          parsed.libc,
          parsed.storeFreeBytes,
          parsed.workspaceFreeBytes,
          parsed.totalMemoryBytes,
          parsed.availableMemoryBytes,
          JSON.stringify(parsed.shells),
          JSON.stringify(parsed.proxy),
          parsed.caSource,
          parsed.adminCapable ? 1 : 0,
          parsed.probedAt,
          JSON.stringify(parsed.notes),
          parsed.fingerprint
        )
    }

    return this.getPlatformProfile(parsed.fingerprint) as EnvPlatformProfile
  }

  getPlatformProfile(fingerprint: string): EnvPlatformProfile | undefined {
    const row = this.db
      .prepare<[string], PlatformProfileRow>('SELECT * FROM platform_profile WHERE fingerprint = ?')
      .get(fingerprint)
    return row === undefined ? undefined : fromPlatformProfileRow(row)
  }

  /** The most recently probed platform profile, if any has been recorded. */
  currentPlatformProfile(): EnvPlatformProfile | undefined {
    const row = this.db
      .prepare<[], PlatformProfileRow>(
        'SELECT * FROM platform_profile ORDER BY probed_at DESC, rowid DESC LIMIT 1'
      )
      .get()
    return row === undefined ? undefined : fromPlatformProfileRow(row)
  }

  // -------------------------------------------------------------------------
  // Toolchains (E5.2 discovery)
  // -------------------------------------------------------------------------

  /**
   * Record a discovered candidate (E5.2).
   *
   * The candidate's health is forced to `unverified`: "found on PATH" is not "works",
   * and the probe is the only thing that can say otherwise (ER1). The version stays
   * null for the same reason — the probe parses it.
   *
   * A candidate that already exists keeps its probe-derived health and version, and
   * only its path-level facts (fingerprint, arch, note) are refreshed. Re-running
   * discovery must never demote a `healthy` toolchain back to `unverified` just
   * because the scanner saw the file again.
   */
  saveDiscoveredToolchain(candidate: EnvToolchain): EnvToolchain {
    const parsed = envToolchainSchema.parse({
      ...candidate,
      version: null,
      health: 'unverified'
    })

    const existing = this.db
      .prepare<[string], ToolchainRow>('SELECT * FROM toolchains WHERE id = ?')
      .get(parsed.id)

    if (existing === undefined) {
      this.db
        .prepare(
          `INSERT INTO toolchains
             (id, tool, version, source, path, arch, fingerprint, health, last_probe_id,
              installed_by_job_id, note, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, 'unverified', NULL, ?, ?, ?)`
        )
        .run(
          parsed.id,
          parsed.tool,
          null,
          parsed.source,
          parsed.path,
          parsed.arch,
          parsed.fingerprint,
          parsed.installedByJobId,
          parsed.note,
          Date.now()
        )
    } else {
      this.db
        .prepare(
          `UPDATE toolchains SET
             source = ?, arch = ?, fingerprint = ?, note = ?, updated_at = ?
           WHERE id = ?`
        )
        .run(parsed.source, parsed.arch, parsed.fingerprint, parsed.note, Date.now(), parsed.id)
    }

    return this.getToolchain(parsed.id) as EnvToolchain
  }

  /** Record several discovered candidates in one transaction. */
  saveDiscoveredToolchains(candidates: readonly EnvToolchain[]): EnvToolchain[] {
    const saved = this.db.transaction((list: readonly EnvToolchain[]) =>
      list.map((candidate) => this.saveDiscoveredToolchain(candidate))
    )
    return saved(candidates)
  }

  getToolchain(id: string): EnvToolchain | undefined {
    const row = this.db
      .prepare<[string], ToolchainRow>('SELECT * FROM toolchains WHERE id = ?')
      .get(id)
    return row === undefined ? undefined : fromToolchainRow(row)
  }

  listToolchains(options: ListToolchainsOptions = {}): EnvToolchain[] {
    // The order is explicit rather than whatever the index happens to return, so
    // two runs of the same scan list the candidates the same way.
    const rows =
      options.tool === undefined
        ? this.db
            .prepare<[], ToolchainRow>('SELECT * FROM toolchains ORDER BY tool, path')
            .all()
        : options.source === undefined
          ? this.db
              .prepare<[string], ToolchainRow>(
                'SELECT * FROM toolchains WHERE tool = ? ORDER BY path'
              )
              .all(options.tool)
          : this.db
              .prepare<[string, string], ToolchainRow>(
                'SELECT * FROM toolchains WHERE tool = ? AND source = ? ORDER BY path'
              )
              .all(options.tool, options.source)
    return rows.map(fromToolchainRow)
  }

  /**
   * The candidate the composer should use for a tool, in E5.2's priority order.
   *
   * Only candidates with a recorded probe are eligible: a toolchain that has never
   * been probed cannot be chosen for a run, because the app would be handing a
   * process an executable it has not verified. The caller can still ask for
   * `unverified` candidates explicitly through `listToolchains`.
   */
  preferredToolchain(tool: EnvToolId): EnvToolchain | undefined {
    const candidates = this.listToolchains({ tool }).filter(
      (candidate) => candidate.lastProbeId !== null && candidate.health !== 'missing'
    )
    if (candidates.length === 0) return undefined
    const best = [...candidates].sort((a, b) => {
      const bySource = (SOURCE_PRIORITY[a.source] ?? 99) - (SOURCE_PRIORITY[b.source] ?? 99)
      if (bySource !== 0) return bySource
      // Same source: prefer the one the probe proved healthy.
      if (a.health === 'healthy' && b.health !== 'healthy') return -1
      if (b.health === 'healthy' && a.health !== 'healthy') return 1
      return a.path.localeCompare(b.path)
    })[0]
    return best
  }

  // -------------------------------------------------------------------------
  // Probes (E5.3) — the only path to `healthy`
  // -------------------------------------------------------------------------

  /**
   * File a probe result and apply the health state it proved.
   *
   * This is the ONLY method in the codebase that can write `healthy`, and it refuses
   * to do so unless the probe it is filing actually passed. The checks are:
   *
   *   1. The toolchain the probe belongs to must exist. A probe against a candidate
   *      that was never recorded is a bug, not a fact.
   *   2. A `healthy` claim requires `record.passed === true`.
   *   3. A failing probe may not claim `healthy` or `outdated`.
   *   4. A passing probe may not claim a failure state.
   *
   * Rule 4 matters as much as rule 2: "the probe passed but the tool is broken" is
   * self-contradictory, and the UI would have to pick one of the two.
   */
  recordProbe(input: RecordProbeInput): EnvProbeRecord {
    const record = envProbeRecordSchema.parse(input.record)
    const toolchain = this.getToolchain(record.toolchainId)
    if (toolchain === undefined) {
      throw new Error(
        `Cannot record a probe for unknown toolchain ${record.toolchainId}. ` +
          'Record the candidate first so the probe has something to attach to.'
      )
    }

    if (record.passed && !PASSING_HEALTH_STATES.includes(input.health)) {
      throw new Error(
        `Probe ${record.id} passed but reported health "${input.health}". ` +
          'A passing probe may only be healthy or outdated.'
      )
    }
    if (!record.passed && !FAILING_HEALTH_STATES.includes(input.health)) {
      throw new Error(
        `Probe ${record.id} failed but reported health "${input.health}". ` +
          'A failing probe may not be healthy or outdated.'
      )
    }

    const version = input.version ?? record.version

    this.db.transaction(() => {
      this.db
        .prepare(
          `INSERT INTO toolchain_probes
             (id, toolchain_id, commands_json, stdout_hash, exit_codes_json, passed,
              duration_ms, ts, version, notes_json, failure_code)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          record.id,
          record.toolchainId,
          JSON.stringify(record.commands),
          record.commands[0]?.stdoutHash ?? '',
          JSON.stringify(record.commands.map((command) => command.exitCode)),
          record.passed ? 1 : 0,
          record.durationMs,
          record.ts,
          version,
          JSON.stringify(record.notes),
          record.failureCode
        )

      this.db
        .prepare(
          `UPDATE toolchains SET
             health = ?, version = ?, last_probe_id = ?, note = ?, updated_at = ?
           WHERE id = ?`
        )
        .run(
          input.health,
          version,
          record.id,
          input.note ?? (record.notes[0] ?? null),
          Date.now(),
          record.toolchainId
        )
    })()

    return record
  }

  getProbe(id: string): EnvProbeRecord | undefined {
    const row = this.db
      .prepare<[string], ToolchainProbeRow>('SELECT * FROM toolchain_probes WHERE id = ?')
      .get(id)
    return row === undefined ? undefined : fromProbeRow(row)
  }

  /** The probes for one toolchain, newest first. */
  listProbes(toolchainId: string, limit = 50): EnvProbeRecord[] {
    return this.db
      .prepare<[string, number], ToolchainProbeRow>(
        'SELECT * FROM toolchain_probes WHERE toolchain_id = ? ORDER BY ts DESC, rowid DESC LIMIT ?'
      )
      .all(toolchainId, limit)
      .map(fromProbeRow)
  }

  /**
   * The health summary shown in the Environment header (E17).
   *
   * `needsAttention` counts the states that need a human. `unverified` is not one of
   * them: it needs a probe, and the probe is the app's job, not the user's.
   */
  healthSummary(now = Date.now()): EnvHealthSummary {
    const toolchains = this.listToolchains()
    const counts: Record<string, number> = {}
    for (const toolchain of toolchains) {
      counts[toolchain.health] = (counts[toolchain.health] ?? 0) + 1
    }
    const needsAttention = toolchains.filter((toolchain) =>
      ATTENTION_STATES.includes(toolchain.health)
    ).length

    return envHealthSummarySchema.parse({
      counts,
      total: toolchains.length,
      needsAttention,
      computedAt: now
    })
  }

  // -------------------------------------------------------------------------
  // Catalog versions (E4)
  // -------------------------------------------------------------------------

  /**
   * File a catalog version (E4).
   *
   * E4 requires the last three versions to stay available so a bad refresh can be
   * rolled back, so a catalog is recorded, never overwritten in place. Activating a
   * catalog clears the previous `active` flag — the table has a partial unique index
   * on `active = 1`, so two active catalogs would be a constraint violation, and the
   * transaction makes the swap atomic.
   */
  saveCatalog(catalog: EnvCatalog): EnvCatalogVersionRecord {
    const parsed = envCatalogSchema.parse(catalog)
    const fetchedAt = parsed.fetchedAt
    const activate = parsed.signatureOk

    const record = this.db.transaction((): EnvCatalogVersionRecord => {
      this.db
        .prepare(
          `INSERT INTO catalog_versions (version, signature_ok, fetched_at, active, catalog_json)
           VALUES (?, ?, ?, 0, ?)
           ON CONFLICT(version) DO UPDATE SET
             signature_ok = excluded.signature_ok,
             fetched_at = excluded.fetched_at,
             catalog_json = excluded.catalog_json`
        )
        .run(
          parsed.catalogVersion,
          parsed.signatureOk ? 1 : 0,
          fetchedAt,
          JSON.stringify(parsed)
        )

      if (activate) {
        this.db.prepare('UPDATE catalog_versions SET active = 0 WHERE active = 1').run()
        this.db
          .prepare('UPDATE catalog_versions SET active = 1 WHERE version = ?')
          .run(parsed.catalogVersion)
      }

      const row = this.db
        .prepare<[number], CatalogVersionRow>('SELECT * FROM catalog_versions WHERE version = ?')
        .get(parsed.catalogVersion)
      if (row === undefined) throw new Error('Catalog version row vanished during the save.')
      return fromCatalogVersionRow(row)
    })()

    return record
  }

  listCatalogVersions(limit = 10): EnvCatalogVersionRecord[] {
    return this.db
      .prepare<[number], CatalogVersionRow>(
        'SELECT * FROM catalog_versions ORDER BY version DESC LIMIT ?'
      )
      .all(limit)
      .map(fromCatalogVersionRow)
  }

  /** The active catalog document, or null when none has been activated. */
  activeCatalog(): EnvCatalog | null {
    const row = this.db
      .prepare<[], CatalogVersionRow>(
        'SELECT * FROM catalog_versions WHERE active = 1 ORDER BY version DESC LIMIT 1'
      )
      .get()
    if (row === undefined || row.catalog_json === null) return null
    return envCatalogSchema.parse(parseJsonColumn('catalog_versions', 'catalog_json', row.catalog_json))
  }

  /** The most recent catalog document, whatever its signature state. */
  latestCatalog(): EnvCatalog | null {
    const row = this.db
      .prepare<[], CatalogVersionRow>(
        'SELECT * FROM catalog_versions WHERE catalog_json IS NOT NULL ORDER BY fetched_at DESC, version DESC LIMIT 1'
      )
      .get()
    if (row === undefined || row.catalog_json === null) return null
    return envCatalogSchema.parse(parseJsonColumn('catalog_versions', 'catalog_json', row.catalog_json))
  }

  // -------------------------------------------------------------------------
  // Artifacts (E4/E8.3)
  // -------------------------------------------------------------------------

  /**
   * Record a downloaded artifact and what was proved about it (E8.3).
   *
   * `verifyResult` is the honest state: `verified`, `failed`, `manual-only` (the
   * publisher published no checksum, so it can only be installed by hand) or
   * `pending` (the download has not been verified yet). A failed verification is
   * recorded as such — E8.3 requires the file to be deleted and never run, and this
   * row is the evidence that the file was rejected.
   */
  saveArtifact(artifact: EnvArtifact): EnvArtifact {
    const parsed = envArtifactSchema.parse(artifact)
    this.db
      .prepare(
        `INSERT INTO artifacts
           (id, url, size, sha256, verify_method, verify_result, publisher_sig_result,
            os_sig_result, stored_path, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET
           url = excluded.url,
           size = excluded.size,
           sha256 = excluded.sha256,
           verify_method = excluded.verify_method,
           verify_result = excluded.verify_result,
           publisher_sig_result = excluded.publisher_sig_result,
           os_sig_result = excluded.os_sig_result,
           stored_path = excluded.stored_path`
      )
      .run(
        parsed.id,
        parsed.url,
        parsed.size,
        parsed.sha256,
        parsed.verifyMethod,
        parsed.verifyResult,
        parsed.publisherSigResult,
        parsed.osSigResult,
        parsed.storedPath,
        parsed.createdAt
      )
    return parsed
  }

  getArtifact(id: string): EnvArtifact | undefined {
    const row = this.db
      .prepare<[string], ArtifactRow>('SELECT * FROM artifacts WHERE id = ?')
      .get(id)
    return row === undefined ? undefined : fromArtifactRow(row)
  }

  listArtifacts(limit = 50): EnvArtifact[] {
    return this.db
      .prepare<[number], ArtifactRow>('SELECT * FROM artifacts ORDER BY created_at DESC, rowid DESC LIMIT ?')
      .all(limit)
      .map(fromArtifactRow)
  }

  // -------------------------------------------------------------------------
  // Install jobs (E8)
  // -------------------------------------------------------------------------

  /**
   * Open an install job (E8.1).
   *
   * A job starts in `planned`. It only reaches `awaitingConsent` when a permission
   * decision exists, and the decision id is stored so the Ledger and this row point
   * at the same consent record.
   *
   * The `consent_decision_id` foreign key points at the existing `permission_decisions`
   * table, so the audit trail is real: the row that authorised the install can be
   * read back. That table's `category` CHECK currently allows only the eight
   * categories from Part A, so an install's consent is recorded under
   * `system_change` until E25's `runtime.install` / `package.install` categories are
   * added — a known, recorded limitation, not a silent one.
   */
  createInstallJob(job: EnvInstallJob): EnvInstallJob {
    const parsed = envInstallJobSchema.parse(job)
    this.db
      .prepare(
        `INSERT INTO install_jobs
           (id, kind, target, state, consent_decision_id, artifact_id, toolchain_id, trigger,
            started_at, ended_at, bytes, total_bytes, log_ref, error_json, failure_class,
            error_code, retry_of_job_id)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        parsed.id,
        parsed.kind,
        parsed.target,
        parsed.state,
        parsed.consentDecisionId,
        parsed.artifactId,
        parsed.toolchainId,
        parsed.trigger,
        parsed.startedAt,
        parsed.endedAt,
        parsed.bytes,
        parsed.totalBytes,
        parsed.logRef,
        parsed.error === null ? null : JSON.stringify(parsed.error),
        parsed.failureClass,
        parsed.errorCode,
        parsed.retryOfJobId
      )
    return parsed
  }

  getInstallJob(id: string): EnvInstallJob | undefined {
    const row = this.db
      .prepare<[string], InstallJobRow>('SELECT * FROM install_jobs WHERE id = ?')
      .get(id)
    return row === undefined ? undefined : fromInstallJobRow(row)
  }

  listInstallJobs(options: { readonly state?: EnvInstallJob['state']; readonly limit?: number } = {}): EnvInstallJob[] {
    const limit = options.limit ?? 50
    const rows =
      options.state === undefined
        ? this.db
            .prepare<[number], InstallJobRow>(
              'SELECT * FROM install_jobs ORDER BY started_at DESC, rowid DESC LIMIT ?'
            )
            .all(limit)
        : this.db
            .prepare<[string, number], InstallJobRow>(
              'SELECT * FROM install_jobs WHERE state = ? ORDER BY started_at DESC, rowid DESC LIMIT ?'
            )
            .all(options.state, limit)
    return rows.map(fromInstallJobRow)
  }

  /**
   * Update a job's progress.
   *
   * `bytes` only ever grows: a smaller value would mean the byte count was
   * fabricated, and ER6 says progress is real bytes. A job that was never started
   * cannot gain bytes either.
   */
  updateInstallJob(id: string, patch: InstallJobPatch): EnvInstallJob | undefined {
    const existing = this.getInstallJob(id)
    if (existing === undefined) return undefined

    const next = envInstallJobSchema.parse({
      ...existing,
      ...patch
    })

    if (next.bytes < existing.bytes) {
      throw new Error(
        `Install job ${id} cannot go backwards from ${existing.bytes} bytes to ${next.bytes}.`
      )
    }
    // A job that has not started cannot have downloaded anything. `planned` and
    // `awaitingConsent` are the two states that mean "nothing has been fetched
    // yet", so a byte count in either of them would be a fabricated progress.
    if (next.bytes > 0 && (next.state === 'planned' || next.state === 'awaitingConsent')) {
      throw new Error(
        `Install job ${id} reported ${next.bytes} bytes while it was still "${next.state}".`
      )
    }

    this.db
      .prepare(
        `UPDATE install_jobs SET
           state = ?, artifact_id = ?, toolchain_id = ?, consent_decision_id = ?, bytes = ?,
           total_bytes = ?, ended_at = ?, log_ref = ?, error_json = ?, failure_class = ?,
           error_code = ?
         WHERE id = ?`
      )
      .run(
        next.state,
        next.artifactId,
        next.toolchainId,
        next.consentDecisionId,
        next.bytes,
        next.totalBytes,
        next.endedAt,
        next.logRef,
        next.error === null ? null : JSON.stringify(next.error),
        next.failureClass,
        next.errorCode,
        id
      )
    return next
  }

  // -------------------------------------------------------------------------
  // Project requirements, plans and run configurations (E7, E11, E14.1)
  // -------------------------------------------------------------------------

  /**
   * Record what the analyzer found out about a project (E7).
   *
   * The row is unique per (workspace, root, ecosystem), so re-analyzing a project
   * updates the row instead of accumulating one per run — and the `constraint_source`
   * column keeps the file and line the requirement was read from, so the UI can say
   * "from .nvmrc" without guessing (E15).
   */
  saveProjectRequirement(requirement: EnvProjectRequirement): EnvProjectRequirement {
    const parsed = envProjectRequirementSchema.parse(requirement)
    this.db
      .prepare(
        `INSERT INTO project_requirements
           (id, workspace_id, root, ecosystem, runtime_constraint, constraint_source,
            pkg_manager, deps_state_json, analyzed_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(workspace_id, root, ecosystem) DO UPDATE SET
           runtime_constraint = excluded.runtime_constraint,
           constraint_source = excluded.constraint_source,
           pkg_manager = excluded.pkg_manager,
           deps_state_json = excluded.deps_state_json,
           analyzed_at = excluded.analyzed_at`
      )
      .run(
        parsed.id,
        parsed.workspaceId,
        parsed.root,
        parsed.ecosystem,
        parsed.runtimeConstraint,
        parsed.constraintSource,
        parsed.pkgManager,
        parsed.depsState === null ? null : JSON.stringify(parsed.depsState),
        parsed.analyzedAt
      )
    return parsed
  }

  listProjectRequirements(workspaceId?: string): EnvProjectRequirement[] {
    const rows =
      workspaceId === undefined
        ? this.db
            .prepare<[], ProjectRequirementRow>(
              'SELECT * FROM project_requirements ORDER BY workspace_id, root, ecosystem'
            )
            .all()
        : this.db
            .prepare<[string], ProjectRequirementRow>(
              'SELECT * FROM project_requirements WHERE workspace_id = ? ORDER BY root, ecosystem'
            )
            .all(workspaceId)
    return rows.map(fromProjectRequirementRow)
  }

  /**
   * Store the composed environment for a workspace (E11).
   *
   * The stored plan is the evidence behind E26.2's acceptance criterion 7 — that the
   * terminal, the runner, the language server and the agent's exec all resolve the
   * same toolchain. The plan is a snapshot of one moment, so re-composing replaces
   * the row rather than appending to it.
   */
  saveEnvPlan(plan: EnvStoredPlan): EnvStoredPlan {
    const parsed = envStoredPlanSchema.parse(plan)
    this.db
      .prepare(
        `INSERT INTO env_plans (workspace_id, root, resolved_json, env_diff_json, computed_at)
         VALUES (?, ?, ?, ?, ?)
         ON CONFLICT(workspace_id, root) DO UPDATE SET
           resolved_json = excluded.resolved_json,
           env_diff_json = excluded.env_diff_json,
           computed_at = excluded.computed_at`
      )
      .run(
        parsed.workspaceId,
        parsed.root,
        JSON.stringify(parsed.resolved),
        JSON.stringify(parsed.envDiff),
        parsed.computedAt
      )
    return parsed
  }

  getEnvPlan(workspaceId: string, root: string): EnvStoredPlan | undefined {
    const row = this.db
      .prepare<[string, string], EnvPlanRow>('SELECT * FROM env_plans WHERE workspace_id = ? AND root = ?')
      .get(workspaceId, root)
    return row === undefined ? undefined : fromEnvPlanRow(row)
  }

  /**
   * Save a run configuration (E14.1).
   *
   * `args` is an array, never a shell string, so a saved configuration cannot
   * smuggle a shell operator past the command classifier.
   */
  saveRunConfig(config: EnvRunConfig): EnvRunConfig {
    const parsed = envRunConfigSchema.parse(config)
    this.db
      .prepare(
        `INSERT INTO run_configs
           (id, workspace_id, name, kind, command, args_json, cwd, env_json, env_file,
            runtime_json, pre_launch, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET
           name = excluded.name,
           kind = excluded.kind,
           command = excluded.command,
           args_json = excluded.args_json,
           cwd = excluded.cwd,
           env_json = excluded.env_json,
           env_file = excluded.env_file,
           runtime_json = excluded.runtime_json,
           pre_launch = excluded.pre_launch`
      )
      .run(
        parsed.id,
        parsed.workspaceId,
        parsed.name,
        parsed.kind,
        parsed.command,
        JSON.stringify(parsed.args),
        parsed.cwd,
        JSON.stringify(parsed.env),
        parsed.envFile,
        JSON.stringify(parsed.runtime),
        parsed.preLaunch,
        parsed.createdAt
      )
    return parsed
  }

  getRunConfig(id: string): EnvRunConfig | undefined {
    const row = this.db
      .prepare<[string], RunConfigRow>('SELECT * FROM run_configs WHERE id = ?')
      .get(id)
    return row === undefined ? undefined : fromRunConfigRow(row)
  }

  listRunConfigs(workspaceId?: string): EnvRunConfig[] {
    const rows =
      workspaceId === undefined
        ? this.db.prepare<[], RunConfigRow>('SELECT * FROM run_configs ORDER BY workspace_id, name').all()
        : this.db
            .prepare<[string], RunConfigRow>(
              'SELECT * FROM run_configs WHERE workspace_id = ? ORDER BY name'
            )
            .all(workspaceId)
    return rows.map(fromRunConfigRow)
  }

  deleteRunConfig(id: string): boolean {
    return this.db.prepare('DELETE FROM run_configs WHERE id = ?').run(id).changes > 0
  }

  // -------------------------------------------------------------------------
  // Language services (E13)
  // -------------------------------------------------------------------------

  /**
   * Record a language server or debug adapter (E13).
   *
   * `capabilities` is what the server ADVERTISED after its `initialize` handshake,
   * never what SXCLAW assumed. A server that never initialized has empty
   * capabilities and therefore offers no features.
   */
  saveLanguageService(kind: LanguageServiceKind, service: EnvLanguageService): EnvLanguageService {
    const parsed = envLanguageServiceSchema.parse(service)
    const table = kind === 'lsp' ? 'lsp_instances' : 'dap_adapters'
    this.db
      .prepare(
        `INSERT INTO ${table}
           (id, language, toolchain_id, capabilities_json, state, crash_count, log_ref, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(language) DO UPDATE SET
           toolchain_id = excluded.toolchain_id,
           capabilities_json = excluded.capabilities_json,
           state = excluded.state,
           crash_count = excluded.crash_count,
           log_ref = excluded.log_ref,
           updated_at = excluded.updated_at`
      )
      .run(
        parsed.id,
        parsed.language,
        parsed.toolchainId,
        JSON.stringify(parsed.capabilities),
        parsed.state,
        parsed.crashCount,
        parsed.logRef,
        parsed.updatedAt
      )
    return parsed
  }

  getLanguageService(kind: LanguageServiceKind, language: string): EnvLanguageService | undefined {
    const table = kind === 'lsp' ? 'lsp_instances' : 'dap_adapters'
    const row = this.db
      .prepare<[string], LanguageServiceRow>(`SELECT * FROM ${table} WHERE language = ?`)
      .get(language)
    return row === undefined ? undefined : fromLanguageServiceRow(row)
  }

  listLanguageServices(kind: LanguageServiceKind): EnvLanguageService[] {
    const table = kind === 'lsp' ? 'lsp_instances' : 'dap_adapters'
    return this.db
      .prepare<[], LanguageServiceRow>(`SELECT * FROM ${table} ORDER BY language`)
      .all()
      .map(fromLanguageServiceRow)
  }

  /**
   * Count a language server crash (E13).
   *
   * A server that has crashed several times is stopped rather than restarted
   * forever; the count is the evidence for that decision, so it is stored rather
   * than kept in memory.
   */
  recordLanguageServiceCrash(kind: LanguageServiceKind, language: string, now = Date.now()): EnvLanguageService | undefined {
    const existing = this.getLanguageService(kind, language)
    if (existing === undefined) return undefined
    const crashed: EnvLanguageService = envLanguageServiceSchema.parse({
      ...existing,
      state: 'error',
      crashCount: existing.crashCount + 1,
      updatedAt: now
    })
    return this.saveLanguageService(kind, crashed)
  }

  // -------------------------------------------------------------------------
  // Script approvals (E10)
  // -------------------------------------------------------------------------

  /**
   * Record an install-script decision (E10).
   *
   * An untrusted workspace never auto-runs a lifecycle script. The decision is
   * scoped to a workspace, an ecosystem, a package AND a version — so approving one
   * version of a package never approves another version of it.
   */
  saveScriptApproval(approval: EnvScriptApproval): EnvScriptApproval {
    const parsed = envScriptApprovalSchema.parse(approval)
    this.db
      .prepare(
        `INSERT INTO script_approvals
           (id, workspace_id, ecosystem, package, version, decision, decided_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(workspace_id, ecosystem, package, version) DO UPDATE SET
           decision = excluded.decision,
           decided_at = excluded.decided_at`
      )
      .run(
        parsed.id,
        parsed.workspaceId,
        parsed.ecosystem,
        parsed.package,
        parsed.version,
        parsed.decision,
        parsed.decidedAt
      )
    return parsed
  }

  getScriptApproval(
    workspaceId: string,
    ecosystem: string,
    packageName: string,
    version: string
  ): EnvScriptApproval | undefined {
    const row = this.db
      .prepare<[string, string, string, string], ScriptApprovalRow>(
        `SELECT * FROM script_approvals
         WHERE workspace_id = ? AND ecosystem = ? AND package = ? AND version = ?`
      )
      .get(workspaceId, ecosystem, packageName, version)
    return row === undefined ? undefined : fromScriptApprovalRow(row)
  }

  listScriptApprovals(workspaceId?: string): EnvScriptApproval[] {
    const rows =
      workspaceId === undefined
        ? this.db
            .prepare<[], ScriptApprovalRow>('SELECT * FROM script_approvals ORDER BY decided_at DESC')
            .all()
        : this.db
            .prepare<[string], ScriptApprovalRow>(
              'SELECT * FROM script_approvals WHERE workspace_id = ? ORDER BY decided_at DESC'
            )
            .all(workspaceId)
    return rows.map(fromScriptApprovalRow)
  }

  // -------------------------------------------------------------------------
  // Repairs and manifests (E18)
  // -------------------------------------------------------------------------

  /**
   * Record a repair plan and its outcome (E18).
   *
   * A repair runs only with consent, unless it touches SXCLAW-owned state and
   * policy allows it — hence the explicit `consent` value on the row. The plan is
   * stored as data; nothing here executes it.
   */
  saveRepair(repair: EnvRepair): EnvRepair {
    const parsed = envRepairSchema.parse(repair)
    this.db
      .prepare(
        `INSERT INTO repairs (id, problem_code, plan_json, consent, result, ts)
         VALUES (?, ?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET
           plan_json = excluded.plan_json,
           consent = excluded.consent,
           result = excluded.result,
           ts = excluded.ts`
      )
      .run(
        parsed.id,
        parsed.problemCode,
        JSON.stringify(parsed.plan),
        parsed.consent,
        parsed.result,
        parsed.ts
      )
    return parsed
  }

  listRepairs(limit = 50): EnvRepair[] {
    return this.db
      .prepare<[number], RepairRow>('SELECT * FROM repairs ORDER BY ts DESC, rowid DESC LIMIT ?')
      .all(limit)
      .map(fromRepairRow)
  }

  /**
   * Store the file-hash manifest of an installed toolchain (E23).
   *
   * This is the evidence E18's repair uses: a file whose hash no longer matches the
   * manifest is a corrupt store install, and the repair re-downloads only that file
   * instead of the whole toolchain.
   */
  saveToolchainManifest(manifest: EnvToolchainManifest): EnvToolchainManifest {
    const parsed = envToolchainManifestSchema.parse(manifest)
    this.db
      .prepare(
        `INSERT INTO toolchain_manifests
           (id, toolchain_id, tool, version, os, arch, files_json, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET
           toolchain_id = excluded.toolchain_id,
           files_json = excluded.files_json,
           created_at = excluded.created_at`
      )
      .run(
        parsed.id,
        parsed.toolchainId,
        parsed.tool,
        parsed.version,
        parsed.os,
        parsed.arch,
        JSON.stringify(parsed.files),
        parsed.createdAt
      )
    return parsed
  }

  getToolchainManifest(id: string): EnvToolchainManifest | undefined {
    const row = this.db
      .prepare<[string], ToolchainManifestRow>('SELECT * FROM toolchain_manifests WHERE id = ?')
      .get(id)
    return row === undefined ? undefined : fromManifestRow(row)
  }

  /** The manifest for a toolchain, if one was filed when it was installed. */
  manifestForToolchain(toolchainId: string): EnvToolchainManifest | undefined {
    const row = this.db
      .prepare<[string], ToolchainManifestRow>(
        'SELECT * FROM toolchain_manifests WHERE toolchain_id = ? ORDER BY created_at DESC LIMIT 1'
      )
      .get(toolchainId)
    return row === undefined ? undefined : fromManifestRow(row)
  }

  // -------------------------------------------------------------------------
  // Integrity
  // -------------------------------------------------------------------------

  /**
   * Run SQLite's own foreign-key check over the environment tables.
   *
   * The audit trail of Part E is a set of foreign keys: a probe points at a
   * toolchain, an install job points at its consent decision and its artifact, a
   * manifest points at the toolchain it describes. This is the check that says the
   * chain is intact. An empty result is the only passing result.
   */
  foreignKeyViolations(): readonly { readonly table: string; readonly rowid: number; readonly parent: string; readonly fkid: number }[] {
    return this.db
      .prepare<[], { readonly table: string; readonly rowid: number; readonly parent: string; readonly fkid: number }>(
        'PRAGMA foreign_key_check'
      )
      .all()
  }
}
