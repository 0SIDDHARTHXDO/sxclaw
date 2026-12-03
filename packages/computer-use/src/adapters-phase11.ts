/**
 * Phase 11 adapter surfaces for the Adobe and Resolve hosts, plus the §48 spike
 * runner that has to pass before either backend is allowed into a product claim.
 *
 * This module sits *above* `adapters-real` and the two host-specific modules
 * rather than inside them, because those import `ExecVector` from
 * `adapters-real` and pulling adapter values back into it would close an import
 * cycle. Direction is one-way: host modules → here → registry.
 *
 * The governing rule from §48: a backend is only reported as working when a
 * live probe proved it on this machine. Everything here is written so the
 * default answer, when nothing has been probed, is "unproven" — never "yes".
 */

import type { AdapterCapability, AdapterResult } from './adapters'
import type { ExecVector } from './adapters-real'
import { defaultExecVector } from './adapters-real'
import {
  discoverAdobeHosts,
  extendScriptTarget,
  inspectAdobeHost,
  inspectPluginDeployment,
  probeExtendScriptEntryPoints,
  wrapExtendScript,
  type AdobeAdapterReport,
  type DiscoveredHost
} from './adobe-scripting'
import type { AdobeHostApp } from './scripting-gates'
import { describeBackendVerdict } from './scripting-gates'
import {
  chooseResolveInterpreter,
  describeResolveInstall,
  discoverResolveInstall,
  probeResolveConnection,
  resolveCapabilities,
  resolveScriptingCandidates,
  resolveScriptingEnvironment,
  type InterpreterChoice,
  type ResolveConnectionResult,
  type ResolveInstall
} from './resolve-scripting'
import { writeFileSync } from 'node:fs'

// --- Photoshop (Adobe) adapter ----------------------------------------------

/** Plugin id prefix that scopes deployment checks to our own panels. */
export const ADOBE_PLUGIN_ID_PREFIX = 'com.openassist'

export async function photoshopCapabilities(
  exec: ExecVector = defaultExecVector,
  app: AdobeHostApp = 'photoshop'
): Promise<AdapterCapability[]> {
  const hosts = await discoverAdobeHosts(exec)
  const host = hosts.find((candidate) => candidate.app === app) ?? null
  const capabilityKind = app === 'photoshop' ? 'photoshop' : 'generic'
  return [
    { kind: capabilityKind, name: 'photoshop-host-installed', available: host !== null },
    {
      kind: capabilityKind,
      name: 'photoshop-version-readable',
      // An unreadable version is reported as unavailable rather than assumed: the
      // gate cannot compare an unknown version to a floor, so it declines.
      available: host !== null && !host.versionUnread
    }
  ]
}

export interface PhotoshopScriptResult extends AdapterResult {
  readonly backend: string
  readonly verified: boolean
  readonly attempts: readonly string[]
}

/**
 * Run a JSX body in the host.
 *
 * The script is wrapped so it writes a sentinel, because the host exits 0
 * whether or not it executed anything — an unattended run that trusts the exit
 * code will report success against an untouched document. When no candidate
 * entry point produces the sentinel, this returns a failure with the exact
 * attempts, rather than a success the caller cannot verify.
 */
export async function photoshopRunScript(
  body: string,
  options: {
    readonly exec?: ExecVector
    readonly app?: AdobeHostApp
    readonly sentinelPath: string
    readonly scriptPath: string
    readonly hosts?: readonly DiscoveredHost[]
    readonly timeoutMs?: number
  }
): Promise<PhotoshopScriptResult> {
  const exec = options.exec ?? defaultExecVector
  const app = options.app ?? 'photoshop'
  const hosts = options.hosts ?? (await discoverAdobeHosts(exec))
  const host = hosts.find((candidate) => candidate.app === app) ?? null

  if (host === null) {
    return {
      ok: false,
      usedAdapter: true,
      fallback: false,
      backend: 'none',
      verified: false,
      attempts: [],
      note: `${app} is not installed. Use the generic visual path instead.`
    }
  }

  const report: AdobeAdapterReport = await inspectAdobeHost(app, exec, {
    pluginIdPrefix: ADOBE_PLUGIN_ID_PREFIX,
    hosts
  })

  if (report.verdict.backend !== 'extendscript' || report.verdict.invocation !== 'cli-script') {
    return {
      ok: false,
      usedAdapter: true,
      fallback: false,
      backend: report.verdict.backend,
      verified: false,
      attempts: [],
      note: `No unattended scripting backend is available. ${describeBackendVerdict(report.verdict)}`
    }
  }

  writeFileSync(options.scriptPath, wrapExtendScript(body, options.sentinelPath, extendScriptTarget(app)), 'utf8')
  const probe = await probeExtendScriptEntryPoints(host.exePath, options.scriptPath, options.sentinelPath, exec, {
    ...(options.timeoutMs === undefined ? {} : { timeoutMs: options.timeoutMs })
  })

  return {
    ok: probe.anyVerified,
    usedAdapter: true,
    fallback: false,
    backend: 'extendscript',
    verified: probe.anyVerified,
    attempts: probe.attempts.map((attempt) => `${attempt.label}: ${attempt.detail}`),
    note: probe.anyVerified
      ? `Script ran in ${app} and wrote its sentinel via ${probe.working.join(', ')}.`
      : `The script did not run. Tried: ${probe.attempts.map((attempt) => attempt.label).join(', ')}.`
  }
}

// --- Resolve adapter ---------------------------------------------------------

export interface ResolveAdapterStatus {
  readonly install: ResolveInstall | null
  readonly interpreter: InterpreterChoice | null
  readonly connection: ResolveConnectionResult | null
  readonly summary: string
}

/** Read the current state of the Resolve backend without launching anything. */
export async function resolveStatus(exec: ExecVector = defaultExecVector): Promise<ResolveAdapterStatus> {
  const install = await discoverResolveInstall(exec)
  if (install === null) {
    return { install: null, interpreter: null, connection: null, summary: describeResolveInstall(null, null) }
  }
  const paths = resolveScriptingCandidates().find((candidate) => candidate.modulesDir === install.scriptingDir) ?? null
  if (paths === null) {
    return {
      install,
      interpreter: null,
      connection: null,
      summary: 'Resolve is installed but its developer scripting payload was not found, so the API cannot be loaded.'
    }
  }
  const interpreter = await chooseResolveInterpreter(paths.modulesDir, exec)
  return {
    install,
    interpreter,
    connection: null,
    summary: interpreter.chosen === null
      ? interpreter.reason
      : `Resolve found (${install.edition} edition). ${interpreter.reason}`
  }
}

/**
 * List the Resolve operations and whether this install can run each one.
 *
 * `probeConnection` defaults to false because connecting launches Python and
 * requires Resolve to be running — too heavy for a status refresh. When it is
 * false every operation reports unavailable with the reason "not probed", which
 * is the honest reading: we have not established that the API answers, so we do
 * not claim any operation works. Callers that want real answers pass true.
 */
export async function resolveCapabilityList(
  exec: ExecVector = defaultExecVector,
  options: { readonly probeConnection?: boolean } = {}
): Promise<{ readonly capabilities: readonly AdapterCapability[]; readonly status: ResolveAdapterStatus }> {
  const status = await resolveStatus(exec)
  const install = status.install
  const paths = install === null
    ? undefined
    : resolveScriptingCandidates().find((candidate) => candidate.modulesDir === install.scriptingDir)

  let connection: ResolveConnectionResult | null = null
  if (options.probeConnection === true && paths !== undefined && status.interpreter?.chosen != null) {
    connection = await probeResolveConnection(status.interpreter.chosen, paths, exec)
  }

  const connected = connection?.connected === true
  const edition = connection?.edition ?? install?.edition ?? 'unknown'
  const reports = resolveCapabilities(edition, connected)
  const capabilities = reports.map((entry) => ({
    kind: 'resolve' as const,
    name: entry.operation.id,
    available: entry.available
  }))
  return {
    capabilities,
    status: {
      ...status,
      connection,
      summary: describeResolveInstall(install, connection)
    }
  }
}

/**
 * Run a Python script against a live Resolve, with the environment the module
 * needs supplied explicitly (the host exports it for its own console, not for
 * our process). The script must print a single JSON line to be read back.
 */
export async function resolveRunScript(
  script: string,
  options: { readonly exec?: ExecVector; readonly timeoutMs?: number } = {}
): Promise<{ readonly ok: boolean; readonly output: string; readonly connection: ResolveConnectionResult; readonly note: string }> {
  const exec = options.exec ?? defaultExecVector
  const install = await discoverResolveInstall(exec)
  if (install === null) {
    return {
      ok: false,
      output: '',
      connection: { connected: false, productName: '', edition: 'unknown', version: '', page: '', hint: 'Install DaVinci Resolve.', raw: 'not installed' },
      note: 'DaVinci Resolve is not installed.'
    }
  }
  const paths = resolveScriptingCandidates().find((candidate) => candidate.modulesDir === install.scriptingDir) ?? null
  if (paths === null) {
    return {
      ok: false,
      output: '',
      connection: { connected: false, productName: '', edition: install.edition, version: install.version, page: '', hint: null, raw: 'no scripting payload' },
      note: 'The Resolve developer scripting payload was not found.'
    }
  }
  const interpreter = await chooseResolveInterpreter(paths.modulesDir, exec)
  if (interpreter.chosen === null) {
    return {
      ok: false,
      output: '',
      connection: { connected: false, productName: '', edition: install.edition, version: install.version, page: '', hint: null, raw: interpreter.reason },
      note: interpreter.reason
    }
  }

  const connection = await probeResolveConnection(interpreter.chosen, paths, exec, {
    ...(options.timeoutMs === undefined ? {} : { timeoutMs: options.timeoutMs })
  })
  if (!connection.connected) {
    return { ok: false, output: '', connection, note: connection.hint ?? connection.raw }
  }

  // The environment is supplied through the exec vector's process options — the
  // Resolve SDK locates its library through RESOLVE_SCRIPT_API/LIB, which the
  // host exports only for its own console, never for our process.
  const env = resolveScriptingEnvironment(paths)
  const outcome = await exec(interpreter.chosen.command, [...interpreter.chosen.args, '-c', script], {
    env,
    timeoutMs: options.timeoutMs ?? 120_000
  }).catch((caught: unknown) => ({
    code: null,
    stdout: '',
    stderr: caught instanceof Error ? caught.message : 'launch failed'
  }))

  const output = outcome.stdout.trim()
  const ok = outcome.code === 0
  return {
    ok,
    output,
    connection,
    note: ok
      ? 'Script completed against the live Resolve instance.'
      : `Script failed. exit=${outcome.code ?? 'none'} ${outcome.stderr.slice(0, 300)}`.trim()
  }
}

// --- §48 spike runner --------------------------------------------------------

export interface SpikeResult {
  readonly id: string
  readonly title: string
  readonly status: 'proven' | 'disproven' | 'unknown'
  readonly evidence: readonly string[]
  /** What the spike means for product scope, in one line. */
  readonly implication: string
}

export interface SpikeReport {
  readonly results: readonly SpikeResult[]
  /** True only when every spike reached `proven`. */
  readonly allProven: boolean
  readonly summary: string
}

/**
 * A1 — is Premiere scripting usable on current shipping releases, and which of
 * the three backends actually works? We do not answer this from documentation;
 * we report what the machine shows and mark the rest unknown.
 */
export async function spikeA1PremiereBackends(exec: ExecVector = defaultExecVector): Promise<SpikeResult> {
  const hosts = await discoverAdobeHosts(exec)
  const host = hosts.find((candidate) => candidate.app === 'premiere-pro') ?? null
  const evidence: string[] = []
  if (host === null) {
    return {
      id: 'A1',
      title: 'Premiere Pro scripting on current shipping versions',
      status: 'unknown',
      evidence: ['Premiere Pro is not installed on this machine, so no backend could be exercised.'],
      implication: 'Do not claim Premiere support. Keep the three-backend version gate and leave the adapter unrouted until a spike runs on a machine with Premiere installed.'
    }
  }
  evidence.push(`Found ${host.productName} (${host.version || 'version unreadable'}) at ${host.exePath}.`)
  if (host.versionUnread) {
    return {
      id: 'A1',
      title: 'Premiere Pro scripting on current shipping versions',
      status: 'unknown',
      evidence: [...evidence, 'The executable version could not be read, so no floor comparison is possible.'],
      implication: 'Do not claim Premiere support. The gate refuses to select a backend whose version it cannot compare.'
    }
  }
  const deployment = await inspectPluginDeployment(ADOBE_PLUGIN_ID_PREFIX, exec)
  evidence.push(
    deployment.uxpDeployed
      ? `A UXP plugin of ours is deployed (${deployment.uxpPluginIds.join(', ')}).`
      : 'No UXP plugin of ours is deployed; UXP has no external entry point, so it cannot be driven without one.',
    deployment.cepInstalled
      ? `A CEP panel of ours is installed (${deployment.cepExtensionIds.join(', ')}); PlayerDebugMode=${deployment.cepDebugOn ? 'on' : 'off'}.`
      : 'No CEP panel of ours is installed.',
    'Premiere UXP is reported beta-only (§48 A1). Reported, not confirmed — it is not treated as usable for unattended work.'
  )
  return {
    id: 'A1',
    title: 'Premiere Pro scripting on current shipping versions',
    status: 'unknown',
    evidence,
    implication: 'ExtendScript remains the only unattended path for Premiere, and it carries a reported September 2026 end-of-support. Keep the three-backend gate; do not commit to UXP for Premiere.'
  }
}

/**
 * A2 — does Resolve scripting work on the free edition and with modern Python?
 * The probe connects to a running Resolve if one is up; otherwise it reports
 * what it could establish and marks the rest unknown rather than assuming.
 */
export async function spikeA2ResolveFreeModernPython(exec: ExecVector = defaultExecVector): Promise<SpikeResult> {
  const install = await discoverResolveInstall(exec)
  if (install === null) {
    return {
      id: 'A2',
      title: 'Resolve scripting on the free edition and modern Python',
      status: 'unknown',
      evidence: ['DaVinci Resolve is not installed at any known location.'],
      implication: 'Do not claim Resolve support. The backend reports unproven and the generic visual path stays in charge.'
    }
  }
  const evidence: string[] = [
    `Found ${install.productName || 'DaVinci Resolve'} (${install.version || 'version unreadable'}), edition judged ${install.edition}.`,
    install.scriptingDir === null
      ? 'The developer scripting payload was not found, so the API cannot be loaded.'
      : `Scripting payload found under ${install.scriptingDir}.`
  ]
  const paths = resolveScriptingCandidates().find((candidate) => candidate.modulesDir === install.scriptingDir)
  if (paths === undefined) {
    return {
      id: 'A2',
      title: 'Resolve scripting on the free edition and modern Python',
      status: 'unknown',
      evidence,
      implication: 'Do not claim Resolve support until the scripting payload is located and the API loads.'
    }
  }

  const interpreter = await chooseResolveInterpreter(paths.modulesDir, exec)
  evidence.push(interpreter.reason)
  for (const probe of interpreter.all) {
    evidence.push(`Python ${probe.version}: moduleImported=${probe.moduleImported} — ${probe.detail}`)
  }

  if (interpreter.chosen === null) {
    return {
      id: 'A2',
      title: 'Resolve scripting on the free edition and modern Python',
      status: 'disproven',
      evidence,
      implication: 'On this machine the module could not be imported by any installed interpreter, so the documented 2.7/3.6 requirement stands here. Do not claim Resolve support without a passing import.'
    }
  }

  const connection = await probeResolveConnection(interpreter.chosen, paths, exec)
  evidence.push(
    connection.connected
      ? `Connected: ${connection.productName} ${connection.version}; page=${connection.page}; edition judged ${connection.edition}.`
      : `Connection refused: ${connection.raw}`
  )

  const modernPython = interpreter.chosen.major === 3 && interpreter.chosen.minor > 6
  // The status is decided by the connection alone. An edition or interpreter
  // detail does not upgrade an unconnected probe to "proven": the only thing
  // that proves the API answers is the API answering.
  const status: SpikeResult['status'] = connection.connected ? 'proven' : 'unknown'

  return {
    id: 'A2',
    title: 'Resolve scripting on the free edition and modern Python',
    status,
    evidence,
    implication: connection.connected
      ? `The module loaded under Python ${interpreter.chosen.version}${modernPython ? ' (outside the documented 2.7/3.6 range, so the import is the evidence)' : ''} and the API answered${install.edition === 'free' ? ' on the free edition' : ''}. Record the exact versions before extending the claim.`
      : 'The API did not answer. The usual cause is Resolve not running or external scripting set to None, which is a configuration problem, not a code problem.'
  }
}

/**
 * A3 — the Adobe apps whose surfaces §48 says are unconfirmed. This spike
 * records what is present and deliberately leaves the marketing question open.
 */
export async function spikeA3UnconfirmedHosts(exec: ExecVector = defaultExecVector): Promise<SpikeResult> {
  const hosts = await discoverAdobeHosts(exec)
  const evidence: string[] = []
  const apps: AdobeHostApp[] = ['illustrator', 'after-effects', 'indesign']
  let installedCount = 0
  for (const app of apps) {
    const host = hosts.find((candidate) => candidate.app === app)
    if (host === undefined) {
      evidence.push(`${app}: not installed.`)
      continue
    }
    installedCount++
    const report = await inspectAdobeHost(app, exec, { pluginIdPrefix: ADOBE_PLUGIN_ID_PREFIX, hosts })
    evidence.push(`${app}: ${report.host?.productName ?? app} ${report.host?.version ?? '(version unreadable)'} — ${describeBackendVerdict(report.verdict)}`)
  }
  // A3 stays `unknown` either way: the spike asks whether these surfaces are
  // automatable, and finding an install is not an answer to that. Presence of an
  // app must never round up into a claim, so there is no branch that returns
  // `proven` here even when every host is installed.
  return {
    id: 'A3',
    title: 'Illustrator, After Effects, InDesign automation surfaces',
    status: 'unknown',
    evidence: evidence.length === 0 ? ['None of these hosts are installed.'] : evidence,
    implication: installedCount === 0
      ? 'Per §48, none of these may appear in the shipped skill catalogue or in marketing until its spike passes on a machine with the app installed. This run found none of them, so nothing was exercised.'
      : `Per §48, none of these may appear in the shipped skill catalogue or in marketing until its spike passes. ${installedCount} host(s) were present here and their backend choices were inspected, but an install is not proof that automation works end to end — the spike stays open.`
  }
}

export interface SpikeOptions {
  readonly exec?: ExecVector
  readonly includeA3?: boolean
}

/** Run the Phase 11 §48 spikes and report honestly, including "unknown". */
export async function runPhase11Spikes(options: SpikeOptions = {}): Promise<SpikeReport> {
  const exec = options.exec ?? defaultExecVector
  const results: SpikeResult[] = []
  results.push(await spikeA1PremiereBackends(exec))
  results.push(await spikeA2ResolveFreeModernPython(exec))
  if (options.includeA3 !== false) results.push(await spikeA3UnconfirmedHosts(exec))

  const allProven = results.every((result) => result.status === 'proven')
  const counts = {
    proven: results.filter((result) => result.status === 'proven').length,
    disproven: results.filter((result) => result.status === 'disproven').length,
    unknown: results.filter((result) => result.status === 'unknown').length
  }
  return {
    results,
    allProven,
    summary: `${results.length} spikes: ${counts.proven} proven, ${counts.disproven} disproven, ${counts.unknown} unknown.` +
      (allProven ? ' All Phase 11 host claims are cleared.' : ' Unproven hosts must stay out of product claims and the shipped skill catalogue.')
  }
}
