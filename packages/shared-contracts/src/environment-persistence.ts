/**
 * Environment persistence contracts (arreui E23).
 *
 * E23 is the PRD's table list for the environment layer:
 *
 *   | Table                  | Key fields                                        |
 *   | platform_profile       | os, version, arch, emulated, libc, shells[], ...   |
 *   | toolchains             | id, name, version, source, path, arch, fingerprint, |
 *   |                        | health, last_probe_id, installed_by_job_id?         |
 *   | toolchain_probes       | id, toolchain_id, commands[], stdout_hash,          |
 *   |                        | exit_codes[], passed, duration_ms, ts               |
 *   | catalog_versions       | version, signature_ok, fetched_at, active           |
 *   | artifacts              | id, url, size, sha256, verify_method, ...           |
 *   | install_jobs           | id, kind, target, state, consent_decision_id, ...   |
 *   | project_requirements   | workspace_id, root, ecosystem, runtime_constraint,  |
 *   |                        | constraint_source, pkg_manager, deps_state, ...     |
 *   | env_plans              | workspace_id, root, resolved_json, env_diff_json,   |
 *   |                        | computed_at                                        |
 *   | run_configs            | id, workspace_id, name, kind, command, args, cwd,   |
 *   |                        | env_json, env_file, runtime_json, pre_launch        |
 *   | lsp_instances/dap_...  | id, language, toolchain_id, capabilities_json, ...   |
 *   | script_approvals       | workspace_id, ecosystem, package, version, decision  |
 *   | repairs                | id, problem_code, plan_json, consent, result, ts    |
 *
 * These are the shapes the SQLite repository stores and the IPC layer returns.
 * Three rules apply to every one of them:
 *
 *  1. **A health state is a fact about a recorded probe.** `health` lives on the
 *     toolchain row but it is only ever written from a probe that passed
 *     (ER1). There is no API here that sets `healthy` directly.
 *  2. **Nothing in this file executes anything.** A row describes work that was
 *     done or planned; running it is the provisioner's job, with consent.
 *  3. **A missing measurement is null, never a guess.** A free-space reading
 *     that failed, a version that could not be parsed, an artifact with no
 *     checksum — all of them are null, and the UI says so.
 */

import { z } from 'zod'
import {
  envToolIdSchema,
  envVerifyMethodSchema
} from './environment'

// ---------------------------------------------------------------------------
// Catalog versions (E23 `catalog_versions`)
// ---------------------------------------------------------------------------

/**
 * One catalog version's metadata, without the catalog body. E4 requires that
 * the last three catalog versions stay available for rollback, so versions are
 * recorded rather than replaced.
 */
export const envCatalogVersionRecordSchema = z.object({
  version: z.number().int().nonnegative(),
  /** Whether the catalog's own signature verified. */
  signatureOk: z.boolean(),
  fetchedAt: z.number().int().nonnegative(),
  /** True for the version the app currently uses. At most one is active. */
  active: z.boolean()
}).strict()
export type EnvCatalogVersionRecord = z.infer<typeof envCatalogVersionRecordSchema>

// ---------------------------------------------------------------------------
// Artifacts (E23 `artifacts`)
// ---------------------------------------------------------------------------

/**
 * The verification outcome of one downloaded artifact.
 *
 * `manual-only` is a real state, not an error: E4 says an artifact with no
 * checksum or signature cannot be installed automatically, so it can only be
 * installed by the user by hand. The UI says exactly that.
 */
export const envArtifactVerifyResultSchema = z.enum([
  'pending',
  'verified',
  'failed',
  'manual-only'
])
export type EnvArtifactVerifyResult = z.infer<typeof envArtifactVerifyResultSchema>

/** One downloaded artifact and what was proved about it (E23 `artifacts`). */
export const envArtifactSchema = z.object({
  id: z.string().min(1).max(64),
  url: z.string().min(1).max(2_048),
  /** Size in bytes; null while the download is still running or unknown. */
  size: z.number().int().nonnegative().nullable(),
  /** The publisher's checksum; null when the source publishes none. */
  sha256: z.string().max(128).nullable(),
  verifyMethod: envVerifyMethodSchema.nullable(),
  verifyResult: envArtifactVerifyResultSchema,
  /** The publisher signature check result, when one was performed. */
  publisherSigResult: z.string().max(120).nullable(),
  /** The OS code-signature check result (Windows Authenticode, macOS codesign). */
  osSigResult: z.string().max(120).nullable(),
  /** Where the verified artifact lives in the store; null until it is stored. */
  storedPath: z.string().max(2_048).nullable(),
  createdAt: z.number().int().nonnegative()
}).strict()
export type EnvArtifact = z.infer<typeof envArtifactSchema>

// ---------------------------------------------------------------------------
// Project requirements (E23 `project_requirements`)
// ---------------------------------------------------------------------------

/**
 * What the analyzer found out about a project's dependencies (E23
 * `project_requirements.deps_state`). Nothing here is installed or executed to
 * produce it — the analyzer only reads manifests and lockfiles.
 */
export const envDependencyStateSchema = z.object({
  /** Whether the dependency tree appears installed. */
  installed: z.boolean().default(false),
  /** Packages the lockfile requires that are not present. */
  missing: z.array(z.string().max(300)).max(200).default([]),
  /** Whether the installed tree disagrees with the lockfile. */
  stale: z.boolean().default(false),
  /** The lockfile that was read, if there is one. */
  lockfile: z.string().max(2_048).nullable(),
  /** The manifest that was read. */
  manifest: z.string().max(2_048).nullable()
}).strict()
export type EnvDependencyState = z.infer<typeof envDependencyStateSchema>

/**
 * One project's runtime requirement (E23 `project_requirements`).
 *
 * `constraintSource` carries WHERE the requirement came from, including the
 * file and line, so the UI can show "from .nvmrc" (E15) without guessing.
 */
export const envProjectRequirementSchema = z.object({
  id: z.string().min(1).max(64),
  workspaceId: z.string().min(1).max(120),
  root: z.string().min(1).max(2_048),
  /** The ecosystem, e.g. 'node', 'python', 'go'. */
  ecosystem: z.string().min(1).max(60),
  /** The constraint text, e.g. ">=3.12" or "20.11.x". */
  runtimeConstraint: z.string().max(200).nullable(),
  /** Where the constraint was read from, e.g. 'pyproject.toml:14'. */
  constraintSource: z.string().max(400).nullable(),
  /** The package manager the project uses, when it declares one. */
  pkgManager: z.string().max(60).nullable(),
  depsState: envDependencyStateSchema.nullable(),
  analyzedAt: z.number().int().nonnegative()
}).strict()
export type EnvProjectRequirement = z.infer<typeof envProjectRequirementSchema>

// ---------------------------------------------------------------------------
// Environment plans (E23 `env_plans`)
// ---------------------------------------------------------------------------

/**
 * A stored environment plan (E23 `env_plans`).
 *
 * The plan is a snapshot of what the composer resolved for a workspace at a
 * moment in time. It is persisted so a later run can be explained ("this run
 * used Node 22 because of .nvmrc") and so the E2 acceptance criterion — the
 * same workspace resolving the same Node/Python/Java path for the terminal,
 * the runner, LSP, DAP, the agent and Git — can be checked against a record
 * rather than against a memory.
 */
export const envStoredPlanSchema = z.object({
  workspaceId: z.string().min(1).max(120),
  root: z.string().min(1).max(2_048),
  /** tool → { toolchainId, reason } — why each tool resolved the way it did. */
  resolved: z.record(
    z.string(),
    z.object({
      toolchainId: z.string().min(1).max(64),
      reason: z.string().max(300)
    }).strict()
  ).default({}),
  /** The variables that differ from the inherited environment. */
  envDiff: z.record(z.string(), z.string().max(8_192)).default({}),
  computedAt: z.number().int().nonnegative()
}).strict()
export type EnvStoredPlan = z.infer<typeof envStoredPlanSchema>

// ---------------------------------------------------------------------------
// Run configurations (E23 `run_configs`, E14.1)
// ---------------------------------------------------------------------------

export const envRunConfigKindSchema = z.enum(['run', 'build', 'test', 'debug'])
export type EnvRunConfigKind = z.infer<typeof envRunConfigKindSchema>

/**
 * A saved run configuration (E14.1's schema).
 *
 * `args` is an array, never a shell string, so a saved configuration cannot
 * smuggle a shell operator past the command classifier.
 */
/**
 * E14.1 runtime-role pinning: a saved config can name the exact toolchain it runs
 * with, so it keeps using that runtime even when workspace defaults change. The
 * runner refuses a run whose pin no longer exists or no longer passes its probe —
 * a pin is a promise about what WILL run, never a hint.
 */
export const envRunConfigRuntimePinSchema = z.object({
  tool: envToolIdSchema,
  toolchainId: z.string().min(1).max(64)
}).strict()
export type EnvRunConfigRuntimePin = z.infer<typeof envRunConfigRuntimePinSchema>

/** The strict shape the service writes into `runtime`; legacy rows carry `{}`. */
export const envRunConfigRuntimeSchema = z.object({
  pins: z.array(envRunConfigRuntimePinSchema).max(10)
}).strict()
export type EnvRunConfigRuntime = z.infer<typeof envRunConfigRuntimeSchema>

export const envRunConfigSchema = z.object({
  id: z.string().min(1).max(64),
  workspaceId: z.string().min(1).max(120),
  name: z.string().min(1).max(200),
  kind: envRunConfigKindSchema,
  command: z.string().min(1).max(2_048),
  args: z.array(z.string().max(2_048)).max(64),
  /** May contain `${workspaceRoot}`; it is expanded by the runner, not here. */
  cwd: z.string().max(2_048).nullable(),
  env: z.record(z.string(), z.string().max(8_192)).default({}),
  envFile: z.string().max(2_048).nullable(),
  /**
   * The runtime roles the config needs, e.g. { node: 'from-project' }. There is
   * deliberately no default: a stored row must say what it was saved with, and
   * the draft schema leaves the server to supply it.
   */
  runtime: z.record(z.string(), z.unknown()),
  preLaunch: z.string().max(200).nullable(),
  createdAt: z.number().int().nonnegative()
}).strict()
export type EnvRunConfig = z.infer<typeof envRunConfigSchema>

/**
 * What a user explicitly saves, before the server assigns an id and workspace.
 *
 * `command` is one program and `args` an array — the same no-shell-string rule as the
 * stored row. Saving never happens from manifest detection alone: a detected task is
 * only a prefill the user confirms.
 */
export const envRunConfigDraftSchema = z.object({
  name: z.string().trim().min(1).max(200),
  kind: envRunConfigKindSchema,
  command: z.string().trim().min(1).max(2_048),
  args: z.array(z.string().max(2_048)).max(64).default([]),
  /** Workspace-relative or absolute; null means the workspace root. */
  cwd: z.string().max(2_048).nullable().default(null),
  env: z.record(z.string(), z.string().max(8_192)).default({}),
  envFile: z.string().max(2_048).nullable().default(null),
  /** E14.1: pin resolved runtime roles; the service validates each against real probes. */
  runtimePins: z.array(envRunConfigRuntimePinSchema).max(10).optional()
}).strict()
export type EnvRunConfigDraft = z.infer<typeof envRunConfigDraftSchema>

/** One list response, scoped by the main process to the active workspace. */
export const envRunConfigsSchema = z.object({
  configs: z.array(envRunConfigSchema).max(100)
}).strict()
export type EnvRunConfigs = z.infer<typeof envRunConfigsSchema>

export const envRunConfigIdInputSchema = z.object({
  id: z.string().min(1).max(64)
}).strict()
export type EnvRunConfigIdInput = z.infer<typeof envRunConfigIdInputSchema>

// ---------------------------------------------------------------------------
// Language servers and debug adapters (E23 `lsp_instances` / `dap_adapters`)
// ---------------------------------------------------------------------------

export const envLanguageServiceStateSchema = z.enum([
  'stopped',
  'starting',
  'indexing',
  'ready',
  'error',
  'disabled'
])
export type EnvLanguageServiceState = z.infer<typeof envLanguageServiceStateSchema>

/**
 * The state of a language server or debug adapter (E13).
 *
 * `capabilities` is what the server ADVERTISED after its initialize
 * handshake — the source of truth for which features are enabled, never what
 * SXCLAW assumed. A server that never initialized has empty capabilities and
 * therefore no features.
 */
export const envLanguageServiceSchema = z.object({
  id: z.string().min(1).max(64),
  /** The language id, e.g. 'typescript'. */
  language: z.string().min(1).max(60),
  /** The toolchain the binary came from; null when it is not from a tracked one. */
  toolchainId: z.string().max(64).nullable(),
  capabilities: z.record(z.string(), z.unknown()).default({}),
  state: envLanguageServiceStateSchema,
  crashCount: z.number().int().nonnegative().default(0),
  logRef: z.string().max(300).nullable(),
  updatedAt: z.number().int().nonnegative()
}).strict()
export type EnvLanguageService = z.infer<typeof envLanguageServiceSchema>

// ---------------------------------------------------------------------------
// Script approvals (E23 `script_approvals`)
// ---------------------------------------------------------------------------

/**
 * One install-script decision for a project (E10).
 * An untrusted workspace never auto-runs a lifecycle script; a decision here
 * records what the user chose for a specific package and version.
 */
export const envScriptApprovalSchema = z.object({
  id: z.string().min(1).max(64),
  workspaceId: z.string().min(1).max(120),
  ecosystem: z.string().min(1).max(60),
  package: z.string().min(1).max(300),
  version: z.string().max(120),
  decision: z.enum(['approved', 'denied', 'blocked']),
  decidedAt: z.number().int().nonnegative()
}).strict()
export type EnvScriptApproval = z.infer<typeof envScriptApprovalSchema>

// ---------------------------------------------------------------------------
// Repairs (E23 `repairs`)
// ---------------------------------------------------------------------------

/**
 * One repair plan and its outcome (E18).
 * A repair runs only with consent, unless it touches SXCLAW-owned state and
 * policy allows it — hence the explicit `consent` value.
 */
export const envRepairSchema = z.object({
  id: z.string().min(1).max(64),
  problemCode: z.string().min(1).max(120),
  /** The plan, as data. Nothing is executed from this repository. */
  plan: z.record(z.string(), z.unknown()).default({}),
  consent: z.enum(['auto', 'granted', 'denied', 'not-required']).nullable(),
  result: z.enum(['planned', 'applied', 'failed', 'skipped']).nullable(),
  ts: z.number().int().nonnegative()
}).strict()
export type EnvRepair = z.infer<typeof envRepairSchema>

// ---------------------------------------------------------------------------
// Store manifests (E23 "file-hash manifests")
// ---------------------------------------------------------------------------

/**
 * The install manifest of a store toolchain. It is the evidence E18's repair
 * uses: a file that no longer matches its recorded hash is a corrupt store
 * install, and the repair re-downloads only that file.
 */
export const envToolchainManifestSchema = z.object({
  id: z.string().min(1).max(64),
  toolchainId: z.string().max(64).nullable(),
  tool: envToolIdSchema,
  version: z.string().min(1).max(60),
  os: z.string().min(1).max(40),
  arch: z.string().min(1).max(40),
  /** Relative path → sha256 of the file's contents. */
  files: z.record(z.string(), z.string().max(128)).default({}),
  createdAt: z.number().int().nonnegative()
}).strict()
export type EnvToolchainManifest = z.infer<typeof envToolchainManifestSchema>
