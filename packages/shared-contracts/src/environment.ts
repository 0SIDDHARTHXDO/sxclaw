/**
 * Environment contracts (arreui Part E).
 *
 * Part E is the PRD's environment layer: "let a new user go from installing SXCLAW to a
 * working project without leaving the app. It also makes sure SXCLAW never says 'Installed'
 * or 'Ready' unless it has actually checked."
 *
 * The three laws this file exists to enforce:
 *
 *  1. **ER1 — a status appears in the UI only after a probe has run and passed.** There is
 *     deliberately no `ready: boolean` field anywhere in these shapes. A candidate carries a
 *     `health` state, and the only state that means "works" is `healthy`, which is only
 *     reachable by a probe record with `passed: true`. `unverified` is a first-class,
 *     visible state — "found on PATH" is never dressed up as working.
 *  2. **ER6 — progress is real bytes, real file counts, or an indeterminate state.** The
 *     install-job shape carries `bytes`/`totalBytes` and a `phase`; there is no percentage
 *     field, because a percentage can only be invented.
 *  3. **ER4 — SXCLAW-managed runtimes reach processes by injecting environment variables
 *     per process, never by editing the global PATH.** `envPlanSchema` is therefore a
 *     per-process description with an explicit origin for every entry, and the only way a
 *     managed toolchain becomes visible to a child is through it.
 *
 * This is the ONE environment vocabulary shared by main (probe, discovery, composer) and
 * the renderer (Environment panel, status chips), so the two can never disagree about
 * what "healthy" means.
 */

import { z } from 'zod'

// ---------------------------------------------------------------------------
// Platform (E5.1)
// ---------------------------------------------------------------------------

/** The OS/arch pair a catalog artifact is built for. */
export const envPlatformSchema = z.enum([
  'win-x64',
  'win-arm64',
  'darwin-x64',
  'darwin-arm64',
  'linux-x64',
  'linux-arm64'
])
export type EnvPlatform = z.infer<typeof envPlatformSchema>

/** Where a shell came from. Shells are discovered, never installed by SXCLAW. */
export const envShellSchema = z.object({
  id: z.string().min(1).max(40),
  label: z.string().min(1).max(60),
  executable: z.string().min(1).max(1_024),
  /** True when the executable exists at `executable`. Never a claim that it works. */
  available: z.boolean(),
  /** Shown when the shell is unavailable, e.g. "Install WSL". Null when available. */
  note: z.string().max(200).nullable()
}).strict()
export type EnvShell = z.infer<typeof envShellSchema>

/**
 * The platform fingerprint (E5.1). `fingerprint` is the hash of the collected facts: it
 * changes when the machine's environment changes, which is what triggers a re-probe
 * (E5.4). `adminCapable` records whether software can be installed without elevation —
 * it is a fact about the host, never a permission the app assumes for itself.
 */
export const envPlatformProfileSchema = z.object({
  /**
   * The row id in `platform_profile` (E23). It is a persistence identity, not a
   * measured fact, so it is not part of the fingerprint. An empty string means
   * "the caller has no id": the repository then uses the fingerprint, which is
   * already a stable content hash and therefore a safe primary key.
   */
  id: z.string().max(128).default(''),
  os: z.enum(['win32', 'darwin', 'linux']),
  osVersion: z.string().min(1).max(120),
  arch: z.enum(['x64', 'arm64']),
  /** True when an x64 app runs on an ARM64 host (emulation), or vice versa. */
  emulated: z.boolean(),
  /** Linux libc family; null on other platforms. */
  libc: z.string().min(1).max(60).nullable(),
  /** Free bytes on the volume that holds the SXCLAW store; null when unknown. */
  storeFreeBytes: z.number().int().nonnegative().nullable(),
  /** Free bytes on the volume that holds the workspace; null when unknown. */
  workspaceFreeBytes: z.number().int().nonnegative().nullable(),
  totalMemoryBytes: z.number().int().nonnegative(),
  availableMemoryBytes: z.number().int().nonnegative(),
  shells: z.array(envShellSchema).max(16),
  /** Proxy environment variables that were found, with their values. */
  proxy: z.record(z.string(), z.string()).default({}),
  /** Where custom CA certificates were found: 'os-store', 'env', or null. */
  caSource: z.enum(['os-store', 'env']).nullable(),
  /** Whether software can be installed without elevation on this machine. */
  adminCapable: z.boolean(),
  /** Hash of the collected facts; a change triggers a re-probe (E5.4). */
  fingerprint: z.string().min(1).max(128),
  probedAt: z.number().int().nonnegative(),
  /**
   * Facts the probe could not establish, stated plainly ("the workspace volume's free
   * space could not be read"). A missing measurement is reported, never guessed.
   */
  notes: z.array(z.string().max(200)).max(16)
}).strict()
export type EnvPlatformProfile = z.infer<typeof envPlatformProfileSchema>

// ---------------------------------------------------------------------------
// Toolchains (E5.2 discovery, E23 persistence)
// ---------------------------------------------------------------------------

/**
 * Where a candidate was found. The order of this list IS the E5.2 discovery priority:
 * the store wins over a version manager, which wins over PATH, which wins over a
 * standard install location, which wins over a Windows registry entry.
 */
export const envToolchainSourceSchema = z.enum([
  'store',
  'version-manager',
  'path',
  'standard',
  'registry',
  'venv'
])
export type EnvToolchainSource = z.infer<typeof envToolchainSourceSchema>

/** The tool identity. `id` is the catalog key (node, python, git, go, rust, dotnet, jdk, php, ruby). */
export const envToolIdSchema = z.enum([
  'git',
  'node',
  'python',
  'jdk',
  'go',
  'rust',
  'dotnet',
  'c-compiler',
  'php',
  'ruby'
])
export type EnvToolId = z.infer<typeof envToolIdSchema>

/**
 * The eight canonical health states (E17). This is the whole vocabulary — there is no
 * ninth "ready" state, because `healthy` already means the probe passed.
 *
 *  healthy      — probe passed and the version satisfies every referencing requirement.
 *  missing      — required by a project or feature; no candidate found.
 *  outdated     — satisfies requirements but a newer patch exists, or below the recommended minimum.
 *  broken       — the executable exists but the probe fails (crash, missing libraries, corrupt file).
 *  incompatible — wrong version for the requirement, wrong architecture, or a JRE where a JDK is needed.
 *  misconfigured— a variable points at a nonexistent/wrong location, PATH shadowing, or missing Git identity.
 *  permission-denied — EACCES/EPERM running or reading the tool, or an OS privacy block.
 *  unverified   — found, not probed yet. (ER1: this is what "found on PATH" means.)
 */
export const envHealthStateSchema = z.enum([
  'healthy',
  'missing',
  'outdated',
  'broken',
  'incompatible',
  'misconfigured',
  'permission-denied',
  'unverified'
])
export type EnvHealthState = z.infer<typeof envHealthStateSchema>

/**
 * One discovered toolchain candidate. `version` is null when the discovery step could not
 * determine it (the probe is what determines it) — never a guess.
 */
export const envToolchainSchema = z.object({
  id: z.string().min(1).max(64),
  tool: envToolIdSchema,
  version: z.string().min(1).max(60).nullable(),
  source: envToolchainSourceSchema,
  /** Absolute path to the executable. */
  path: z.string().min(1).max(2_048),
  arch: z.enum(['x64', 'arm64']).nullable(),
  /** realpath + size + mtime of the executable, used to detect change (E5.4). */
  fingerprint: z.string().min(1).max(128).nullable(),
  health: envHealthStateSchema,
  /** The probe that produced the current health, or null when never probed. */
  lastProbeId: z.string().nullable(),
  /** The install job that placed this toolchain in the store, when SXCLAW installed it. */
  installedByJobId: z.string().nullable(),
  /** A non-fatal observation shown next to the health state (E5.3 "Needs identity"). */
  note: z.string().max(200).nullable()
}).strict()
export type EnvToolchain = z.infer<typeof envToolchainSchema>

// ---------------------------------------------------------------------------
// Probes (E5.3)
// ---------------------------------------------------------------------------

/** The outcome of one probe command. `exitCode` is null when the process was killed. */
export const envProbeCommandResultSchema = z.object({
  command: z.string().min(1).max(2_000),
  exitCode: z.number().int().nullable(),
  /** Hash of the command's output — the raw output is not persisted (E23 stores a hash). */
  stdoutHash: z.string().min(1).max(128),
  durationMs: z.number().int().nonnegative()
}).strict()
export type EnvProbeCommandResult = z.infer<typeof envProbeCommandResultSchema>

/**
 * One recorded probe (E5.3, E23 `toolchain_probes`). `passed` is the ONLY thing that
 * promotes a candidate to `healthy` — there is no path to `healthy` without it.
 */
export const envProbeRecordSchema = z.object({
  id: z.string().min(1).max(64),
  toolchainId: z.string().min(1).max(64),
  commands: z.array(envProbeCommandResultSchema).max(16),
  passed: z.boolean(),
  durationMs: z.number().int().nonnegative(),
  /** When the probe ran (epoch ms). */
  ts: z.number().int().nonnegative(),
  /** The version parsed out of the probe output; null when it could not be parsed. */
  version: z.string().max(60).nullable(),
  /**
   * Non-fatal observations, e.g. "Git has no user.name configured" (E5.3: a Git
   * without an identity is still Ready, with the note, and commits stay blocked).
   */
  notes: z.array(z.string().max(200)).max(16),
  /** The failure code when the probe did not pass; null when it did. */
  failureCode: z.string().max(80).nullable()
}).strict()
export type EnvProbeRecord = z.infer<typeof envProbeRecordSchema>

// ---------------------------------------------------------------------------
// Toolchain Catalog (E4)
// ---------------------------------------------------------------------------

/**
 * How a downloaded artifact is verified. E4's "No bypass" rule: an artifact with no
 * verification method cannot be installed automatically — it becomes a manual install.
 */
export const envVerifyMethodSchema = z.enum([
  'shasums+gpg',
  'sha256-sidecar',
  'sha256-index',
  'sha256-pinned'
])
export type EnvVerifyMethod = z.infer<typeof envVerifyMethodSchema>

/**
 * One catalog toolchain (E4). The catalog is the ONLY source of truth for what SXCLAW
 * may install and how a download is verified. `trustedHosts` is the allowlist E20
 * requires — only these hosts may serve a download.
 */
export const envCatalogToolchainSchema = z.object({
  /** The artifact-family id. For a single-platform document it IS the tool id
   *  (back-compat); a MULTI-platform document gives each platform its own entry, so
   *  `id` must be unique (`node-win-x64`) and `tool` names the runtime. */
  id: z.string().min(1).max(64),
  /** The runtime this entry installs; defaults to `id` when absent (legacy docs). */
  tool: envToolIdSchema.optional(),
  label: z.string().min(1).max(80),
  releaseIndex: z.string().min(1).max(2_048).nullable(),
  artifact: z.string().min(1).max(2_048),
  verify: z.object({
    type: envVerifyMethodSchema,
    sums: z.string().max(2_048).nullable(),
    sig: z.string().max(2_048).nullable(),
    keyring: z.string().max(300).nullable()
  }).strict().superRefine((verify, ctx) => {
    // E4 "No bypass": every verification method needs a checksum to compare against,
    // and the GPG method additionally needs a signature and the keyring to verify it.
    // Without them the artifact cannot be installed automatically — it stays a
    // manual install, and the UI says exactly that.
    if (verify.sums === null) {
      ctx.addIssue({
        code: 'custom',
        path: ['sums'],
        message: 'verification method requires a checksum'
      })
    }
    if (verify.type === 'shasums+gpg' && (verify.sig === null || verify.keyring === null)) {
      ctx.addIssue({
        code: 'custom',
        path: ['sig'],
        message: 'shasums+gpg requires a signature and a keyring'
      })
    }
  }),
  platforms: z.array(envPlatformSchema).max(8),
  trustedHosts: z.array(z.string().min(1).max(300)).max(8).min(1),
  /** Approximate download size in bytes, shown before an install is consented to. */
  sizeBytes: z.number().int().nonnegative().nullable(),
  license: z.string().min(1).max(200).nullable()
}).strict()
export type EnvCatalogToolchain = z.infer<typeof envCatalogToolchainSchema>

/** The signed catalog document (E4). `signatureOk` is the verification result. */
export const envCatalogSchema = z.object({
  catalogVersion: z.number().int().nonnegative(),
  signedBy: z.string().min(1).max(120),
  minAppVersion: z.string().min(1).max(40),
  signatureOk: z.boolean(),
  fetchedAt: z.number().int().nonnegative(),
  toolchains: z.array(envCatalogToolchainSchema).max(24),
  /** The E12 language registry, bundled with the catalog and versioned with it. */
  languageRegistry: z.record(z.string(), z.record(z.string(), z.unknown())).default({})
}).strict()
export type EnvCatalog = z.infer<typeof envCatalogSchema>

/**
 * The E4 wire envelope: a catalog document (which must NOT claim to be verified —
 * trust comes from the signature over the app's pinned key) plus its Ed25519
 * signature over the document's canonical JSON and the key that signed it.
 */
export const envSignedCatalogEnvelopeSchema = z.object({
  catalog: envCatalogSchema.extend({ signatureOk: z.literal(false) }).strict(),
  signature: z.string().min(1).max(4_096),
  algorithm: z.string().min(1).max(40),
  keyId: z.string().min(1).max(120)
}).strict()
export type EnvSignedCatalogEnvelope = z.infer<typeof envSignedCatalogEnvelopeSchema>

// ---------------------------------------------------------------------------
// Environment Plan / Env Composer (E2, E11)
// ---------------------------------------------------------------------------

/** Where one composed variable came from (E11: "Each entry is labeled with its origin"). */
export const envOriginSchema = z.enum([
  'project',
  'store',
  'venv',
  'system',
  'inherited',
  'composer'
])
export type EnvOrigin = z.infer<typeof envOriginSchema>

/** One composed environment variable with its origin. */
export const envEntrySchema = z.object({
  key: z.string().min(1).max(120),
  value: z.string().max(8_192),
  origin: envOriginSchema,
  /** Human-readable justification, e.g. "from .nvmrc" (E15). */
  reason: z.string().max(300).nullable()
}).strict()
export type EnvEntry = z.infer<typeof envEntrySchema>

/** One PATH directory with its origin; PATH is composed in order (E11). */
export const envPathEntrySchema = z.object({
  directory: z.string().min(1).max(2_048),
  origin: envOriginSchema,
  reason: z.string().max(300).nullable()
}).strict()
export type EnvPathEntry = z.infer<typeof envPathEntrySchema>

/**
 * The resolved environment for ONE process (E11). The composer produces this; every
 * spawn path consumes it. `variables` and `path` are separate so the UI can show PATH
 * ordering without re-parsing a PATH string.
 */
export const envPlanSchema = z.object({
  /** The workspace root the plan was composed for; null for a global plan. */
  workspaceRoot: z.string().max(2_048).nullable(),
  variables: z.array(envEntrySchema).max(200),
  path: z.array(envPathEntrySchema).max(200),
  /** The toolchains this plan resolved to, with why (E15 "the reason for the resolution"). */
  resolved: z.array(z.object({
    tool: envToolIdSchema,
    toolchainId: z.string().min(1).max(64),
    version: z.string().max(60).nullable(),
    path: z.string().min(1).max(2_048),
    source: envToolchainSourceSchema,
    reason: z.string().max(300)
  }).strict()).max(24),
  computedAt: z.number().int().nonnegative()
}).strict()
export type EnvPlan = z.infer<typeof envPlanSchema>

// ---------------------------------------------------------------------------
// Same-environment verification (E2)
// ---------------------------------------------------------------------------

/**
 * Every process kind E2's main rule names: "terminals, runs, tests, language servers,
 * debuggers, the agent's exec tools, and Git". Tests use the run consumer (the task
 * runner runs build/test scripts), so the six entries below cover all seven words.
 */
export const ENV_SPAWN_CONSUMERS = ['terminal', 'run', 'git', 'lsp', 'dap', 'agent'] as const
export const envSpawnConsumerSchema = z.enum(ENV_SPAWN_CONSUMERS)
export type EnvSpawnConsumer = z.infer<typeof envSpawnConsumerSchema>

/**
 * Whether one consumer's spawn provider returned the current plan.
 *
 * `same` is byte equality against the environment the composed plan produces - not a
 * claim that a process has started. `unavailable` means the provider returned nothing,
 * and `different` means it returned a different environment (a stale or private env).
 */
export const envConsumerStatusSchema = z.enum(['same', 'different', 'unavailable'])
export type EnvConsumerStatus = z.infer<typeof envConsumerStatusSchema>

export const envPlanConsumerCheckSchema = z.object({
  consumer: envSpawnConsumerSchema,
  status: envConsumerStatusSchema,
  /** How many variables the consumer's environment carried; null when unavailable. */
  variables: z.number().int().nonnegative().nullable(),
  /** A plain-language observation (which PATH, how many dirs), never a claim of a spawn. */
  detail: z.string().max(400).nullable()
}).strict()
export type EnvPlanConsumerCheck = z.infer<typeof envPlanConsumerCheckSchema>

/**
 * The result of resolving one plan tool through a real PATH lookup with the plan env.
 *
 * `same` requires the observed executable to be the exact file the plan resolved (after
 * realpath/case normalization). `not-found` means the lookup ran but produced nothing;
 * `unverified` means the lookup itself could not run on this host.
 */
export const envPlanToolStatusSchema = z.enum(['same', 'different', 'not-found', 'unverified'])
export type EnvPlanToolStatus = z.infer<typeof envPlanToolStatusSchema>

export const envPlanToolCheckSchema = z.object({
  tool: envToolIdSchema,
  expectedPath: z.string().min(1).max(2_048),
  observedPath: z.string().min(1).max(2_048).nullable(),
  status: envPlanToolStatusSchema,
  detail: z.string().max(400).nullable()
}).strict()
export type EnvPlanToolCheck = z.infer<typeof envPlanToolCheckSchema>

/**
 * E2's acceptance record: the persisted plan plus what every consumer's real spawn
 * provider returns and what a real PATH lookup with that plan finds.
 *
 * This shape never says "all good" by itself: `consumers` can be `different`/`unavailable`
 * and `tools` can be empty when no runtime passed a probe. The renderer must show those
 * facts rather than a green summary.
 */
export const envPlanVerificationSchema = z.object({
  workspaceRoot: z.string().min(1).max(2_048),
  planId: z.string().min(1).max(64),
  computedAt: z.number().int().nonnegative(),
  /** When the `env_plans` row was written, or null when persistence failed. */
  persistedAt: z.number().int().nonnegative().nullable(),
  consumers: z.array(envPlanConsumerCheckSchema).max(8),
  tools: z.array(envPlanToolCheckSchema).max(24),
  notes: z.array(z.string().max(400)).max(12)
}).strict()
export type EnvPlanVerification = z.infer<typeof envPlanVerificationSchema>

// ---------------------------------------------------------------------------
// Install jobs (E8)
// ---------------------------------------------------------------------------

/**
 * The E8.1 state machine, verbatim. `planned → awaitingConsent → downloading → verifying
 * → extracting → registering → probing → ready`, with the documented failure branches.
 * A job in `failed` carries the failure's integrity class so the UI can state whether the
 * artifact was deleted (integrity) or may be resumed (network/space/interrupted).
 */
export const envInstallStateSchema = z.enum([
  'planned',
  'awaitingConsent',
  'downloading',
  'verifying',
  'extracting',
  'registering',
  'probing',
  'ready',
  'cancelled',
  'denied',
  'failed'
])
export type EnvInstallState = z.infer<typeof envInstallStateSchema>

export const envInstallKindSchema = z.enum(['runtime', 'pkgmgr', 'lsp', 'dap', 'deps'])
export type EnvInstallKind = z.infer<typeof envInstallKindSchema>

export const envInstallTriggerSchema = z.enum(['user', 'run', 'agent', 'extension', 'setup'])
export type EnvInstallTrigger = z.infer<typeof envInstallTriggerSchema>

/**
 * What failed in an install job (E23 `install_jobs.error_json`).
 *
 * It names the failure in the same What/Why shape the rest of the app uses, so the
 * Downloads tab can show a real reason instead of a state name. `raw` is the
 * expandable detail — a stderr tail, an exit code — and never a substitute for the
 * message.
 */
export const envInstallErrorSchema = z.object({
  code: z.string().min(1).max(80),
  message: z.string().min(1).max(1_000),
  /** The raw cause — a stderr tail, an exit code — for the expandable detail view. */
  raw: z.string().max(4_000).optional()
}).strict()
export type EnvInstallError = z.infer<typeof envInstallErrorSchema>

/**
 * One install job (E8, E23 `install_jobs`). `bytes`/`totalBytes` are the honest progress
 * pair (ER6) — there is no percentage, because a percentage can only be invented.
 * `totalBytes` is null while the size is still unknown (an indeterminate state).
 */
export const envInstallJobSchema = z.object({
  id: z.string().min(1).max(64),
  kind: envInstallKindSchema,
  target: z.string().min(1).max(300),
  state: envInstallStateSchema,
  /** The permission decision that allowed this install, when there was one. */
  consentDecisionId: z.string().nullable(),
  /** The artifact this job downloads; null until one is attached. */
  artifactId: z.string().max(64).nullable().default(null),
  /** The toolchain this job registers; null until it does. */
  toolchainId: z.string().max(64).nullable().default(null),
  trigger: envInstallTriggerSchema,
  /** Real bytes downloaded so far. */
  bytes: z.number().int().nonnegative(),
  /** Total bytes, or null while unknown (indeterminate). */
  totalBytes: z.number().int().nonnegative().nullable(),
  startedAt: z.number().int().nonnegative(),
  endedAt: z.number().int().nonnegative().nullable(),
  /** A reference to the job log, not the log itself. */
  logRef: z.string().max(300).nullable(),
  /** The failure class when the job failed: integrity failures delete the file and never run it. */
  failureClass: z.enum(['network', 'space', 'integrity', 'installer', 'probe', 'interrupted']).nullable(),
  errorCode: z.string().max(80).nullable(),
  /** What failed, in What/Why form. Null while the job is running. */
  error: envInstallErrorSchema.nullable().default(null),
  retryOfJobId: z.string().nullable()
}).strict()
export type EnvInstallJob = z.infer<typeof envInstallJobSchema>

// ---------------------------------------------------------------------------
// Health summary (E17)
// ---------------------------------------------------------------------------

/**
 * The health summary shown in the Environment header (E17: "11 healthy · 1 needs
 * attention"). `counts` is keyed by the eight canonical states; a state with no members
 * is simply absent.
 */
export const envHealthSummarySchema = z.object({
  counts: z.partialRecord(envHealthStateSchema, z.number().int().nonnegative()),
  /** Total number of tracked candidates. */
  total: z.number().int().nonnegative(),
  /** The states that need a human, per E17's "needs attention" phrasing. */
  needsAttention: z.number().int().nonnegative(),
  computedAt: z.number().int().nonnegative()
}).strict()
export type EnvHealthSummary = z.infer<typeof envHealthSummarySchema>

// ---------------------------------------------------------------------------
// API surface
// ---------------------------------------------------------------------------

export const envPlatformProfileResultSchema = z.discriminatedUnion('ok', [
  z.object({ ok: z.literal(true), data: envPlatformProfileSchema }).strict(),
  z.object({ ok: z.literal(false), error: z.object({ code: z.string().min(1), message: z.string().min(1) }).strict() }).strict()
])
export type EnvPlatformProfileResult = z.infer<typeof envPlatformProfileResultSchema>

export const envToolchainsResultSchema = z.discriminatedUnion('ok', [
  z.object({ ok: z.literal(true), data: z.object({
    toolchains: z.array(envToolchainSchema).max(200),
    probes: z.array(envProbeRecordSchema).max(200),
    summary: envHealthSummarySchema
  }).strict() }).strict(),
  z.object({ ok: z.literal(false), error: z.object({ code: z.string().min(1), message: z.string().min(1) }).strict() }).strict()
])
export type EnvToolchainsResult = z.infer<typeof envToolchainsResultSchema>

export const envPlanResultSchema = z.discriminatedUnion('ok', [
  z.object({ ok: z.literal(true), data: envPlanSchema }).strict(),
  z.object({ ok: z.literal(false), error: z.object({ code: z.string().min(1), message: z.string().min(1) }).strict() }).strict()
])
export type EnvPlanResult = z.infer<typeof envPlanResultSchema>

export const envCatalogResultSchema = z.discriminatedUnion('ok', [
  z.object({ ok: z.literal(true), data: envCatalogSchema }).strict(),
  z.object({ ok: z.literal(false), error: z.object({ code: z.string().min(1), message: z.string().min(1) }).strict() }).strict()
])
export type EnvCatalogResult = z.infer<typeof envCatalogResultSchema>

// ---------------------------------------------------------------------------
// Performance & storage diagnostics (capacity management)
// ---------------------------------------------------------------------------

export const systemProcessMetricSchema = z.object({
  pid: z.number().int().nonnegative(),
  type: z.string().min(1).max(40),
  cpuPercent: z.number().nonnegative(),
  workingSetBytes: z.number().int().nonnegative()
}).strict()

export const systemStorageAreaSchema = z.object({
  id: z.enum(['logs', 'database', 'toolchains', 'artifacts', 'extensions', 'blobs', 'cache', 'workspace']),
  path: z.string().max(4_096),
  bytes: z.number().int().nonnegative(),
  files: z.number().int().nonnegative(),
  /** True when the bounded walk hit its file cap; sizes are a lower bound. */
  truncated: z.boolean()
}).strict()

export const systemDiagnosticsSchema = z.object({
  tools: z.object({
    remote: z.array(z.string().max(64)).max(5),
    gpu: z.array(z.string().max(64)).max(3)
  }).strict().optional(),
  builds: z.array(z.object({
    key: z.string().max(128), count: z.number().int().positive(),
    medianMs: z.number().nonnegative().nullable(), cacheHitRate: z.number().min(0).max(1)
  }).strict()).max(40).optional(),
  generatedAt: z.number().int().nonnegative(),
  memory: z.object({
    workingSetBytes: z.number().int().nonnegative(),
    cpuPercent: z.number().nonnegative(),
    processes: z.array(systemProcessMetricSchema).max(64)
  }).strict(),
  storage: z.array(systemStorageAreaSchema).max(12),
  disposable: z.object({
    path: z.string().max(4_096),
    bytes: z.number().int().nonnegative(),
    files: z.number().int().nonnegative()
  }).strict(),
  activeTasks: z.number().int().nonnegative()
}).strict()
export type SystemDiagnostics = z.infer<typeof systemDiagnosticsSchema>

export const systemDiagnosticsResultSchema = z.discriminatedUnion('ok', [
  z.object({ ok: z.literal(true), data: systemDiagnosticsSchema }).strict(),
  z.object({ ok: z.literal(false), error: z.object({ code: z.string().min(1), message: z.string().min(1) }).strict() }).strict()
])
export type SystemDiagnosticsResult = z.infer<typeof systemDiagnosticsResultSchema>

export const systemCleanupResultSchema = z.discriminatedUnion('ok', [
  z.object({
    ok: z.literal(true),
    data: z.object({
      removedBytes: z.number().int().nonnegative(),
      removedFiles: z.number().int().nonnegative(),
      notes: z.array(z.string().max(300)).max(20)
    }).strict()
  }).strict(),
  z.object({ ok: z.literal(false), error: z.object({ code: z.string().min(1), message: z.string().min(1) }).strict() }).strict()
])
export type SystemCleanupResult = z.infer<typeof systemCleanupResultSchema>

/** Cancel/retry a catalog install job (safe recovery; not a new grant). */
export const envInstallJobIdInputSchema = z.object({
  jobId: z.string().min(1).max(64)
}).strict()
export type EnvInstallJobIdInput = z.infer<typeof envInstallJobIdInputSchema>

export const envInstallJobsResultSchema = z.discriminatedUnion('ok', [
  z.object({ ok: z.literal(true), data: z.object({ jobs: z.array(envInstallJobSchema).max(100) }).strict() }).strict(),
  z.object({ ok: z.literal(false), error: z.object({ code: z.string().min(1), message: z.string().min(1) }).strict() }).strict()
])
export type EnvInstallJobsResult = z.infer<typeof envInstallJobsResultSchema>

export const envRecheckInputSchema = z.object({
  /** Restrict the re-check to these tools; empty/absent means every tracked tool. */
  tools: z.array(envToolIdSchema).max(16).optional()
}).strict()
export type EnvRecheckInput = z.infer<typeof envRecheckInputSchema>

export const envComposeInputSchema = z.object({
  /** Workspace root to compose for; null composes the global environment. */
  workspaceRoot: z.string().max(2_048).nullable().default(null)
}).strict()
export type EnvComposeInput = z.infer<typeof envComposeInputSchema>

// ---------------------------------------------------------------------------
// Project version pinning (E15 "Pin for this project")
// ---------------------------------------------------------------------------

/**
 * The runtimes whose version can be pinned in a project-owned version file.
 *
 * This is deliberately narrower than `envToolIdSchema`: a pin is a WRITE into the
 * user's repository, so it is offered only where the ecosystem has a real version
 * file this build can render without rewriting a manifest. Go (`go.mod`), the JDK
 * (`pom.xml`/build scripts) and PHP (`composer.json`) pin inside a manifest, which
 * needs its own consented manifest editor rather than a "version file" write.
 */
export const ENV_PIN_TOOLS = ['node', 'python', 'rust', 'dotnet', 'ruby'] as const
export const envPinToolSchema = z.enum(ENV_PIN_TOOLS)
export type EnvPinTool = z.infer<typeof envPinToolSchema>

/** The exact, already-probed version to pin. Arbitrary strings are rejected later. */
export const envPinPreviewInputSchema = z.object({
  tool: envPinToolSchema,
  version: z.string().min(1).max(60)
}).strict()
export type EnvPinPreviewInput = z.infer<typeof envPinPreviewInputSchema>

/**
 * The exact write E15's confirmation shows before anything happens.
 *
 * `currentContent` is the real file text (null when the file is absent) and
 * `nextContent` is the complete text that will be written. The confirmation renders
 * both, so the user sees the whole change - never a summary that hides an overwrite.
 */
export const envPinFilePlanSchema = z.object({
  tool: envPinToolSchema,
  version: z.string().min(1).max(60),
  /** Workspace-relative path, e.g. ".nvmrc". */
  file: z.string().min(1).max(120),
  /** The absolute path that will be written, for the confirmation to show. */
  absolutePath: z.string().min(1).max(2_048),
  /** The existing text, or null when the file does not exist yet. */
  currentContent: z.string().max(8_192).nullable(),
  /** The complete text that will be written. */
  nextContent: z.string().min(1).max(8_192),
  /** False when the file already contains exactly this pin (nothing to write). */
  changed: z.boolean(),
  /** Why this file is the project's version file, stated plainly. */
  reason: z.string().min(1).max(500)
}).strict()
export type EnvPinFilePlan = z.infer<typeof envPinFilePlanSchema>

/**
 * The confirmation's proof. `expectedCurrentContent`/`expectedNextContent` are the
 * bytes the user actually saw; the writer re-reads the file and refuses if either no
 * longer matches, so a change made in another editor can never be overwritten.
 */
export const envPinApplyInputSchema = envPinPreviewInputSchema.extend({
  file: z.string().min(1).max(120),
  expectedCurrentContent: z.string().max(8_192).nullable(),
  expectedNextContent: z.string().min(1).max(8_192)
}).strict()
export type EnvPinApplyInput = z.infer<typeof envPinApplyInputSchema>

export const envPinPreviewResultSchema = z.discriminatedUnion('ok', [
  z.object({ ok: z.literal(true), data: envPinFilePlanSchema }).strict(),
  z.object({
    ok: z.literal(false),
    error: z.object({ code: z.string().min(1).max(80), message: z.string().min(1).max(1_000) }).strict()
  }).strict()
])
export type EnvPinPreviewResult = z.infer<typeof envPinPreviewResultSchema>

// ---------------------------------------------------------------------------
// Default runtime per tool (E16 "Set default")
// ---------------------------------------------------------------------------

/**
 * The settings key the per-tool default runtime choice is persisted under.
 *
 * E16 offers "Set default" on a runtime row. It is a USER preference, not a probe
 * result: it names one already-probed toolchain id that the composer should prefer
 * for that tool. It never makes an unverified candidate usable (ER1) and never
 * overrides a project requirement - it is a tie-breaker among the candidates that
 * already satisfy the project. Keeping it in `settings` (not a new table) reuses
 * SXCLAW's single persistence mechanism.
 */
export const ENV_DEFAULT_RUNTIMES_SETTING_KEY = 'environment.default-runtimes'

export const envDefaultRuntimeSchema = z.object({
  tool: envToolIdSchema,
  /** The toolchain row id the user chose, e.g. `node-abc123`. */
  toolchainId: z.string().min(1).max(64)
}).strict()
export type EnvDefaultRuntime = z.infer<typeof envDefaultRuntimeSchema>

/** The stored shape: one entry per tool, bounded to the ten known tools. */
export const envDefaultRuntimesSchema = z.object({
  version: z.literal(1),
  defaults: z.array(envDefaultRuntimeSchema).max(16)
}).strict()
export type EnvDefaultRuntimes = z.infer<typeof envDefaultRuntimesSchema>

/**
 * A "Set default" / "Clear default" request. `toolchainId: null` clears the
 * preference for `tool`; a non-null id must name a toolchain row of that same tool.
 */
export const envDefaultRuntimeInputSchema = z.object({
  tool: envToolIdSchema,
  toolchainId: z.string().min(1).max(64).nullable()
}).strict()
export type EnvDefaultRuntimeInput = z.infer<typeof envDefaultRuntimeInputSchema>

// ---------------------------------------------------------------------------
// System exposure (E11)
// ---------------------------------------------------------------------------

/**
 * Opt-in exposure of store-managed tools to other terminals.
 *
 * The only permitted change is ONE shim directory on the USER scope (HKCU Path on
 * Windows, a marked block in the user's login profile elsewhere). The system scope is
 * never read or written, and every apply is bound to the before/after text the user
 * actually saw.
 */
export const envExposureActionSchema = z.enum(['enable', 'disable'])
export type EnvExposureAction = z.infer<typeof envExposureActionSchema>

export const envExposureTargetSchema = z.object({
  kind: z.enum(['registry', 'profile']),
  /** Human-readable, e.g. "User PATH (HKCU\\Environment)" or "~/.profile". */
  label: z.string().min(1).max(200),
  /** The exact registry value or profile file that changes. */
  path: z.string().min(1).max(2_048),
  exists: z.boolean()
}).strict()
export type EnvExposureTarget = z.infer<typeof envExposureTargetSchema>

export const envExposurePreviewSchema = z.object({
  action: envExposureActionSchema,
  target: envExposureTargetSchema,
  shimDirectory: z.string().min(1).max(2_048),
  /** The commands created in the shim directory, e.g. ["node", "python"]. */
  commands: z.array(z.string().min(1).max(120)).max(64),
  before: z.string().max(32_768).nullable(),
  after: z.string().max(32_768),
  /** False when the target already has exactly this state. */
  changed: z.boolean(),
  /** Facts the confirmation must disclose (restart needed, skipped tools, ...). */
  note: z.string().max(1_000).nullable()
}).strict()
export type EnvExposurePreview = z.infer<typeof envExposurePreviewSchema>

export const envExposureStatusSchema = z.object({
  supported: z.boolean(),
  reason: z.string().max(600).nullable(),
  enabled: z.boolean(),
  target: envExposureTargetSchema.nullable(),
  shimDirectory: z.string().max(2_048).nullable(),
  commands: z.array(z.string().min(1).max(120)).max(64)
}).strict()
export type EnvExposureStatus = z.infer<typeof envExposureStatusSchema>

export const envExposurePreviewResultSchema = z.discriminatedUnion('ok', [
  z.object({ ok: z.literal(true), data: envExposurePreviewSchema }).strict(),
  z.object({
    ok: z.literal(false),
    error: z.object({ code: z.string().min(1).max(80), message: z.string().min(1).max(1_000) }).strict()
  }).strict()
])
export type EnvExposurePreviewResult = z.infer<typeof envExposurePreviewResultSchema>

export const envExposureApplyInputSchema = z.object({
  action: envExposureActionSchema,
  targetPath: z.string().min(1).max(2_048),
  expectedBefore: z.string().max(32_768).nullable(),
  expectedAfter: z.string().max(32_768),
  expectedCommands: z.array(z.string().min(1).max(120)).max(64)
}).strict()
export type EnvExposureApplyInput = z.infer<typeof envExposureApplyInputSchema>

export const envExposureApplyResultSchema = z.discriminatedUnion('ok', [
  z.object({ ok: z.literal(true), data: envExposureStatusSchema }).strict(),
  z.object({
    ok: z.literal(false),
    error: z.object({ code: z.string().min(1).max(80), message: z.string().min(1).max(1_000) }).strict()
  }).strict()
])
export type EnvExposureApplyResult = z.infer<typeof envExposureApplyResultSchema>
