import { z } from 'zod'

/**
 * Phase 11 host-adapter contracts (Adobe UXP/CEP/ExtendScript, DaVinci Resolve).
 *
 * The shape of every schema here is governed by one rule carried over from the
 * §48 register: a probe that has not run must be representable, and it must not
 * be representable as success. So there is no `available: z.boolean()` anywhere
 * that defaults to true, no `connected: z.boolean().default(true)`, and the
 * spike status union has an explicit `'unknown'` arm rather than letting an
 * unproven item fall into a two-state proven/disproven field.
 */

// --- Shared evidence vocabulary ---------------------------------------------

export const evidenceConfidenceSchema = z.enum(['documented', 'reported', 'unknown'])
export type EvidenceConfidence = z.infer<typeof evidenceConfidenceSchema>

export const scriptingBackendSchema = z.enum(['uxp', 'cep', 'extendscript', 'none'])
export type ScriptingBackend = z.infer<typeof scriptingBackendSchema>

export const adobeHostAppSchema = z.enum(['photoshop', 'premiere-pro', 'after-effects', 'illustrator', 'indesign'])
export type AdobeHostApp = z.infer<typeof adobeHostAppSchema>

export const backendInvocationSchema = z.enum(['cli-script', 'host-panel', 'unavailable'])
export type BackendInvocation = z.infer<typeof backendInvocationSchema>

export const resolveEditionSchema = z.enum(['studio', 'free', 'unknown'])
export type ResolveEdition = z.infer<typeof resolveEditionSchema>

export const spikeStatusSchema = z.enum(['proven', 'disproven', 'unknown'])
export type SpikeStatus = z.infer<typeof spikeStatusSchema>

// --- Adobe ------------------------------------------------------------------

export const adobeHostSchema = z.object({
  app: adobeHostAppSchema,
  productName: z.string(),
  /** Empty when the executable's version resources could not be read. */
  version: z.string(),
  exePath: z.string(),
  folderName: z.string(),
  /**
   * True when the version could not be read. Carried into the UI so it can say
   * "version unknown" rather than rendering an empty string as a version.
   */
  versionUnread: z.boolean()
})
export type AdobeHost = z.infer<typeof adobeHostSchema>

export const backendOptionSchema = z.object({
  backend: scriptingBackendSchema,
  usable: z.boolean(),
  invocation: backendInvocationSchema,
  reason: z.string(),
  confidence: evidenceConfidenceSchema
})
export type BackendOption = z.infer<typeof backendOptionSchema>

export const backendVerdictSchema = z.object({
  app: adobeHostAppSchema,
  backend: scriptingBackendSchema,
  invocation: backendInvocationSchema,
  reason: z.string(),
  /** Whether this backend can run with no human at the machine. */
  unattended: z.boolean(),
  considered: z.array(backendOptionSchema),
  deprecationWarning: z.string().nullable()
})
export type BackendVerdict = z.infer<typeof backendVerdictSchema>

export const pluginDeploymentSchema = z.object({
  uxpDeployed: z.boolean(),
  uxpPluginIds: z.array(z.string()),
  cepInstalled: z.boolean(),
  cepExtensionIds: z.array(z.string()),
  cepDebugOn: z.boolean()
})
export type PluginDeployment = z.infer<typeof pluginDeploymentSchema>

export const adobeReportSchema = z.object({
  app: adobeHostAppSchema,
  host: adobeHostSchema.nullable(),
  deployment: pluginDeploymentSchema,
  verdict: backendVerdictSchema,
  /** True only when a live probe wrote the sentinel through a CLI entry point. */
  extendScriptVerified: z.boolean(),
  probeAttempts: z.array(z.object({
    label: z.string(),
    exitCode: z.number().nullable(),
    sentinelWritten: z.boolean(),
    detail: z.string()
  }))
})
export type AdobeReport = z.infer<typeof adobeReportSchema>

export const adobeReportsSchema = z.object({
  hosts: z.array(adobeHostSchema),
  reports: z.array(adobeReportSchema),
  /**
   * True when the host scan itself could not be completed. Distinct from "no
   * hosts found", which is a legitimate result the UI states plainly.
   */
  scanFailed: z.boolean(),
  scanError: z.string().nullable()
})
export type AdobeReports = z.infer<typeof adobeReportsSchema>

export const adobeProbeInputSchema = z.object({
  app: adobeHostAppSchema,
  /**
   * When false (the default) the host is not launched, so the verdict reports
   * ExtendScript as documented-but-unprobed. Launching a host to prove the entry
   * point is an explicit, separate action.
   */
  runCliProbe: z.boolean().default(false)
})
export type AdobeProbeInput = z.infer<typeof adobeProbeInputSchema>

// --- Resolve ----------------------------------------------------------------

export const resolveInstallSchema = z.object({
  exePath: z.string(),
  edition: resolveEditionSchema,
  version: z.string(),
  productName: z.string(),
  scriptingDir: z.string().nullable(),
  libraryPath: z.string().nullable()
})
export type ResolveInstall = z.infer<typeof resolveInstallSchema>

export const pythonInterpreterSchema = z.object({
  command: z.string(),
  args: z.array(z.string()),
  version: z.string(),
  major: z.number(),
  minor: z.number(),
  moduleImported: z.boolean(),
  detail: z.string()
})
export type PythonInterpreter = z.infer<typeof pythonInterpreterSchema>

export const resolveConnectionSchema = z.object({
  connected: z.boolean(),
  productName: z.string(),
  edition: resolveEditionSchema,
  version: z.string(),
  page: z.string(),
  hint: z.string().nullable(),
  raw: z.string()
})
export type ResolveConnection = z.infer<typeof resolveConnectionSchema>

export const resolveOperationSchema = z.object({
  id: z.string(),
  label: z.string(),
  studioOnly: z.boolean(),
  note: z.string()
})
export type ResolveOperation = z.infer<typeof resolveOperationSchema>

export const resolveStatusSchema = z.object({
  install: resolveInstallSchema.nullable(),
  interpreters: z.array(pythonInterpreterSchema),
  chosenInterpreter: pythonInterpreterSchema.nullable(),
  interpreterReason: z.string(),
  /** Null when the connection was not probed — never rendered as "offline". */
  connection: resolveConnectionSchema.nullable(),
  capabilities: z.array(z.object({
    operation: resolveOperationSchema,
    available: z.boolean(),
    reason: z.string()
  })),
  summary: z.string()
})
export type ResolveStatus = z.infer<typeof resolveStatusSchema>

export const resolveProbeInputSchema = z.object({
  /**
   * Connecting launches Python and requires Resolve to be running, so it is
   * opt-in. Without it, capabilities report "not probed" rather than "false".
   */
  probeConnection: z.boolean().default(false)
})
export type ResolveProbeInput = z.infer<typeof resolveProbeInputSchema>

export const resolveRunInputSchema = z.object({
  /**
   * Bounded so a script cannot be used to smuggle arbitrary length into the
   * main process. The body runs with the user's Resolve privileges, so it is
   * treated as a privileged action by the caller, not as inert data.
   */
  script: z.string().min(1).max(200_000)
})
export type ResolveRunInput = z.infer<typeof resolveRunInputSchema>

export const resolveRunResultDataSchema = z.object({
  ok: z.boolean(),
  output: z.string(),
  connection: resolveConnectionSchema,
  note: z.string()
})
export type ResolveRunResultData = z.infer<typeof resolveRunResultDataSchema>

// --- §48 spikes -------------------------------------------------------------

export const spikeResultSchema = z.object({
  id: z.string(),
  title: z.string(),
  status: spikeStatusSchema,
  evidence: z.array(z.string()),
  implication: z.string()
})
export type SpikeResult = z.infer<typeof spikeResultSchema>

export const spikeReportSchema = z.object({
  results: z.array(spikeResultSchema),
  allProven: z.boolean(),
  summary: z.string()
})
export type SpikeReport = z.infer<typeof spikeReportSchema>
