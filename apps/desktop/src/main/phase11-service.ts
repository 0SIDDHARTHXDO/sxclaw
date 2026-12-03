/**
 * Phase 11 host-adapter service: Adobe (UXP/CEP/ExtendScript) and DaVinci Resolve.
 *
 * This service is a thin, honest adapter between the library probes in
 * `@openassist/computer-use` and the IPC contracts. Two rules carry over from
 * §48 and are enforced here rather than in the UI, because the UI cannot be
 * trusted to remember them:
 *
 *  1. **A probe that has not run is reported as not-run.** `listHosts` does not
 *     launch anything, so its ExtendScript verdict says "documented, unprobed".
 *     Launching a host is a separate, explicit action (`probeAdobe`), because
 *     opening Photoshop on someone's desktop is a visible side effect.
 *
 *  2. **A failure to scan is not an empty scan.** If the Adobe directory scan
 *     throws, the result carries `scanFailed: true` with the message; it never
 *     degrades into "0 hosts found", which reads as "nothing installed".
 */

import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  ADOBE_PLUGIN_ID_PREFIX,
  defaultExecVector,
  discoverAdobeHosts,
  inspectAdobeHost,
  probeExtendScriptEntryPoints,
  resolveRunScript,
  resolveScriptingCandidates,
  chooseResolveInterpreter,
  discoverResolveInstall,
  probeResolveConnection,
  resolveCapabilities,
  runPhase11Spikes,
  type AdobeHostApp,
  type ExecVector
} from '@openassist/computer-use'
import type {
  AdobeProbeInput,
  AdobeReport,
  AdobeReports,
  ResolveProbeInput,
  ResolveRunInput,
  ResolveRunResultData,
  ResolveStatus,
  SpikeReport
} from '@openassist/shared-contracts'

/** Structured failure the IPC layer turns into an `ok: false` result. */
export class Phase11ServiceError extends Error {
  readonly code: string

  constructor(code: string, message: string) {
    super(message)
    this.name = 'Phase11ServiceError'
    this.code = code
  }
}

export interface Phase11ServiceOptions {
  /** Injected so tests and the app can supply a different exec vector. */
  readonly exec?: ExecVector
}

/** Hosts surfaced in the panel, in the order §48 lists them. */
const PANEL_APPS: readonly AdobeHostApp[] = [
  'photoshop',
  'premiere-pro',
  'after-effects',
  'illustrator',
  'indesign'
]

export class Phase11Service {
  readonly #exec: ExecVector

  constructor(options: Phase11ServiceOptions = {}) {
    this.#exec = options.exec ?? defaultExecVector
  }

  /**
   * List Adobe hosts and where each one's automation stands.
   *
   * `runCliProbe` is false by default: proving the ExtendScript entry point means
   * launching the app, which is a visible action on the user's desktop. Without
   * it the verdict reports ExtendScript as documented-but-unprobed, which is the
   * truthful state and is rendered as such rather than as a failure.
   */
  async listHosts(options: { readonly app?: AdobeHostApp; readonly runCliProbe?: boolean } = {}): Promise<AdobeReports> {
    let hosts
    try {
      hosts = await discoverAdobeHosts(this.#exec)
    } catch (error) {
      return {
        hosts: [],
        reports: [],
        scanFailed: true,
        scanError: error instanceof Error ? error.message : 'The Adobe install scan failed.'
      }
    }

    const apps = options.app === undefined ? PANEL_APPS : [options.app]
    const reports: AdobeReport[] = []

    for (const app of apps) {
      const host = hosts.find((candidate) => candidate.app === app) ?? null
      if (host === null) {
        // Not installed: still produce a report so the panel can show the row
        // with an explicit "not installed" state instead of omitting it, which
        // would make a missing app indistinguishable from a scan that missed it.
        const inspection = await inspectAdobeHost(app, this.#exec, {
          pluginIdPrefix: ADOBE_PLUGIN_ID_PREFIX,
          hosts
        })
        reports.push(this.#toReport(inspection))
        continue
      }

      const inspection = await inspectAdobeHost(app, this.#exec, {
        pluginIdPrefix: ADOBE_PLUGIN_ID_PREFIX,
        hosts
      })

      if (options.runCliProbe !== true) {
        reports.push(this.#toReport(inspection))
        continue
      }

      // The probe needs a scratch script and a sentinel. Both live in a temp
      // directory that is removed afterwards, so a probe cannot leave files
      // behind in the user's project or home directory.
      const scratch = mkdtempSync(join(tmpdir(), 'openassist-jsx-'))
      try {
        const scriptPath = join(scratch, 'probe.jsx')
        const sentinelPath = join(scratch, 'probe.sentinel')
        const probe = await probeExtendScriptEntryPoints(host.exePath, scriptPath, sentinelPath, this.#exec)
        reports.push({
          ...this.#toReport(inspection),
          extendScriptVerified: probe.anyVerified,
          probeAttempts: probe.attempts.map((attempt) => ({
            label: attempt.label,
            exitCode: attempt.exitCode,
            sentinelWritten: attempt.sentinelWritten,
            detail: attempt.detail
          }))
        })
      } finally {
        rmSync(scratch, { force: true, recursive: true })
      }
    }

    // The contract carries a mutable array; the discovery function returns a
    // readonly one, so it is copied rather than cast — a cast would hide a real
    // shape change if the two ever diverge.
    return { hosts: [...hosts], reports, scanFailed: false, scanError: null }
  }

  #toReport(inspection: Awaited<ReturnType<typeof inspectAdobeHost>>): AdobeReport {
    return {
      app: inspection.app,
      host: inspection.host === null
        ? null
        : {
            app: inspection.host.app,
            productName: inspection.host.productName,
            version: inspection.host.version,
            exePath: inspection.host.exePath,
            folderName: inspection.host.folderName,
            versionUnread: inspection.host.versionUnread
          },
      deployment: {
        uxpDeployed: inspection.deployment.uxpDeployed,
        uxpPluginIds: [...inspection.deployment.uxpPluginIds],
        cepInstalled: inspection.deployment.cepInstalled,
        cepExtensionIds: [...inspection.deployment.cepExtensionIds],
        cepDebugOn: inspection.deployment.cepDebugOn
      },
      verdict: {
        app: inspection.verdict.app,
        backend: inspection.verdict.backend,
        invocation: inspection.verdict.invocation,
        reason: inspection.verdict.reason,
        unattended: inspection.verdict.unattended,
        considered: inspection.verdict.considered.map((option) => ({
          backend: option.backend,
          usable: option.usable,
          invocation: option.invocation,
          reason: option.reason,
          confidence: option.confidence
        })),
        deprecationWarning: inspection.verdict.deprecationWarning
      },
      extendScriptVerified: inspection.extendScriptVerified,
      probeAttempts: inspection.probe === null
        ? []
        : inspection.probe.attempts.map((attempt) => ({
            label: attempt.label,
            exitCode: attempt.exitCode,
            sentinelWritten: attempt.sentinelWritten,
            detail: attempt.detail
          }))
    }
  }

  async resolveStatus(input: ResolveProbeInput): Promise<ResolveStatus> {
    const install = await discoverResolveInstall(this.#exec)
    if (install === null) {
      return {
        install: null,
        interpreters: [],
        chosenInterpreter: null,
        interpreterReason: 'DaVinci Resolve is not installed at any known location.',
        connection: null,
        capabilities: resolveCapabilities('unknown', false).map((entry) => ({
          operation: entry.operation,
          available: entry.available,
          reason: entry.reason
        })),
        summary: 'DaVinci Resolve is not installed at any known location.'
      }
    }

    const paths = resolveScriptingCandidates().find((candidate) => candidate.modulesDir === install.scriptingDir) ?? null
    if (paths === null) {
      return {
        install,
        interpreters: [],
        chosenInterpreter: null,
        interpreterReason: 'The developer scripting payload was not found beside the install.',
        connection: null,
        capabilities: resolveCapabilities('unknown', false).map((entry) => ({
          operation: entry.operation,
          available: entry.available,
          reason: entry.reason
        })),
        summary: 'Resolve is installed but its developer scripting payload was not found, so the API cannot be loaded.'
      }
    }

    const choice = await chooseResolveInterpreter(paths.modulesDir, this.#exec)
    const connection = input.probeConnection && choice.chosen !== null
      ? await probeResolveConnection(choice.chosen, paths, this.#exec)
      : null

    const edition = connection?.edition ?? install.edition
    const connected = connection?.connected === true

    return {
      install,
      interpreters: choice.all.map((probe) => ({
        command: probe.command,
        args: [...probe.args],
        version: probe.version,
        major: probe.major,
        minor: probe.minor,
        moduleImported: probe.moduleImported,
        detail: probe.detail
      })),
      chosenInterpreter: choice.chosen === null
        ? null
        : {
            command: choice.chosen.command,
            args: [...choice.chosen.args],
            version: choice.chosen.version,
            major: choice.chosen.major,
            minor: choice.chosen.minor,
            moduleImported: choice.chosen.moduleImported,
            detail: choice.chosen.detail
          },
      interpreterReason: choice.reason,
      connection: connection === null
        ? null
        : {
            connected: connection.connected,
            productName: connection.productName,
            edition: connection.edition,
            version: connection.version,
            page: connection.page,
            hint: connection.hint,
            raw: connection.raw
          },
      // Capabilities are only marked available when the connection was actually
      // probed. Without a probe every operation reports "not probed" rather than
      // a bare false, which would read as "this install cannot do it".
      capabilities: connection === null
        ? resolveCapabilities(edition, false).map((entry) => ({
            operation: entry.operation,
            available: false,
            reason: 'The connection was not probed, so this has not been established either way.'
          }))
        : resolveCapabilities(edition, connected).map((entry) => ({
            operation: entry.operation,
            available: entry.available,
            reason: entry.reason
          })),
      summary: connection === null
        ? `Resolve found (${install.edition} edition, ${install.version || 'version unknown'}). ${choice.reason} The connection was not probed.`
        : connection.connected
          ? `Resolve connected: ${connection.productName || 'unnamed build'} ${connection.version}, on the ${connection.page || 'unknown'} page.`
          : `Resolve is not accepting scripts: ${connection.raw}`
    }
  }

  /**
   * Run a Python script against a live Resolve.
   *
   * This executes code with the user's Resolve privileges, so it is treated as a
   * privileged action rather than as inert data: the script body is length-capped
   * by the contract, the environment needed by the SDK is supplied explicitly,
   * and the connection is verified before the script is handed over so a failure
   * is reported as "not connected" rather than as a script error.
   */
  async resolveRun(input: ResolveRunInput): Promise<ResolveRunResultData> {
    const result = await resolveRunScript(input.script, { exec: this.#exec })
    return {
      ok: result.ok,
      output: result.output,
      connection: {
        connected: result.connection.connected,
        productName: result.connection.productName,
        edition: result.connection.edition,
        version: result.connection.version,
        page: result.connection.page,
        hint: result.connection.hint,
        raw: result.connection.raw
      },
      note: result.note
    }
  }

  /** The §48 spike report. Never claims a host is cleared unless it was proven. */
  async runSpikes(): Promise<SpikeReport> {
    const report = await runPhase11Spikes({ exec: this.#exec })
    return {
      results: report.results.map((result) => ({
        id: result.id,
        title: result.title,
        status: result.status,
        evidence: [...result.evidence],
        implication: result.implication
      })),
      allProven: report.allProven,
      summary: report.summary
    }
  }
}
