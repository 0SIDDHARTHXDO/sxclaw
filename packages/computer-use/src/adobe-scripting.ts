/**
 * Adobe host discovery and scripting execution (Phase 11).
 *
 * The §48 register (A1, A3) is blunt about this area: the automation surface for
 * several Adobe apps could not be confirmed from primary sources, and the
 * Premiere UXP story is *reported* beta-only. So nothing here assumes an entry
 * point works. Discovery reads real evidence off the machine (executable
 * version resources, plugin directories, CEP debug state) and the ExtendScript
 * entry point is *probed* — a candidate argument vector is only accepted after a
 * script run through it actually writes the sentinel file it was told to write.
 *
 * A host that accepts the arguments and silently does nothing is the dangerous
 * case: the process exits 0, an unattended run reads success, and the document
 * was never touched. The sentinel check exists specifically to catch that.
 */

import { existsSync, readFileSync, readdirSync, rmSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { homedir } from 'node:os'
import type { ExecVector } from './adapters-real'
import type { AdobeHostApp, AdobeHostInfo, BackendVerdict } from './scripting-gates'
import { chooseScriptingBackend } from './scripting-gates'

/** Executable names per host, checked case-insensitively inside candidate dirs. */
const HOST_EXECUTABLES: Record<AdobeHostApp, readonly string[]> = {
  photoshop: ['Photoshop.exe'],
  'premiere-pro': ['Adobe Premiere Pro.exe'],
  'after-effects': ['AfterFX.exe'],
  illustrator: ['Illustrator.exe'],
  indesign: ['InDesign.exe']
}

/** Folder-name fragments that identify an install directory per host. */
const HOST_DIR_FRAGMENTS: Record<AdobeHostApp, readonly string[]> = {
  photoshop: ['Adobe Photoshop'],
  'premiere-pro': ['Adobe Premiere Pro'],
  'after-effects': ['Adobe After Effects'],
  illustrator: ['Adobe Illustrator'],
  indesign: ['Adobe InDesign']
}

export interface DiscoveredHost {
  readonly app: AdobeHostApp
  /** Numeric product version from the executable, e.g. `25.5.0`. */
  readonly version: string
  /** Marketing label from the executable, e.g. `Adobe Photoshop 2024`. */
  readonly productName: string
  readonly exePath: string
  /** Folder name the install was found under — kept for diagnostics. */
  readonly folderName: string
  /** True when the executable's own resources could not be read. */
  readonly versionUnread: boolean
}

function candidateAdobeRoots(): readonly string[] {
  const roots: string[] = []
  for (const base of ['ProgramFiles', 'ProgramFiles(x86)', 'ProgramW6432'] as const) {
    const value = process.env[base]
    if (value !== undefined && value.trim().length > 0) roots.push(join(value, 'Adobe'))
  }
  // Fallbacks when the environment is unusually bare.
  if (roots.length === 0) {
    roots.push('C:\\Program Files\\Adobe', 'C:\\Program Files (x86)\\Adobe')
  }
  return [...new Set(roots)]
}

/** Read a PE file's version resources via PowerShell. No shell string is built. */
async function readVersionInfo(
  exePath: string,
  exec: ExecVector
): Promise<{ productName: string; productVersion: string } | null> {
  const script = `$i = (Get-Item -LiteralPath '${exePath.replace(/'/g, "''")}').VersionInfo; ` +
    `[pscustomobject]@{ ProductName = $i.ProductName; ProductVersion = $i.ProductVersion } | ConvertTo-Json -Compress`
  const outcome = await exec('powershell', ['-NoProfile', '-NonInteractive', '-Command', script], { timeoutMs: 15_000 }).catch(() => null)
  if (outcome === null || outcome.code !== 0) return null
  try {
    const parsed = JSON.parse(outcome.stdout.trim()) as { ProductName?: unknown; ProductVersion?: unknown }
    const productName = typeof parsed.ProductName === 'string' ? parsed.ProductName : ''
    const productVersion = typeof parsed.ProductVersion === 'string' ? parsed.ProductVersion : ''
    if (productName.length === 0 && productVersion.length === 0) return null
    return { productName, productVersion }
  } catch {
    return null
  }
}

/**
 * Find installed Adobe hosts by scanning the Adobe program directories.
 *
 * Version evidence is taken from the executable, not guessed from the folder
 * name. Adobe's folder names carry a marketing year (`Adobe Photoshop 2024`)
 * while the scripting API keys off the numeric product version (`25.5.0`), and
 * those two schemes do not correspond — converting one to the other by rule
 * would put a wrong number into a gate decision. When the executable's resources
 * cannot be read, the host is returned with `versionUnread: true` and an empty
 * version, which the gate treats as unproven rather than pretending a version.
 */
export async function discoverAdobeHosts(exec: ExecVector): Promise<readonly DiscoveredHost[]> {
  const found: DiscoveredHost[] = []
  const seen = new Set<string>()

  for (const root of candidateAdobeRoots()) {
    if (!existsSync(root)) continue
    let entries: string[]
    try {
      entries = readdirSync(root)
    } catch {
      continue
    }
    for (const entry of entries) {
      const directory = join(root, entry)
      let isDirectory = false
      try {
        isDirectory = statSync(directory).isDirectory()
      } catch {
        continue
      }
      if (!isDirectory) continue

      for (const [app, fragments] of Object.entries(HOST_DIR_FRAGMENTS) as Array<[AdobeHostApp, readonly string[]]>) {
        if (!fragments.some((fragment) => entry.toLowerCase().startsWith(fragment.toLowerCase()))) continue
        for (const executable of HOST_EXECUTABLES[app]) {
          /**
           * Adobe does not agree with itself on where the executable lives.
           *
           * Photoshop and Illustrator put it at the version root; After Effects
           * puts it one level down in `Support Files`. Searching only the root
           * made a genuinely installed After Effects report as absent — found
           * by running the availability check against a real install rather
           * than trusting the layout.
           *
           * Both locations are tried, root first, so a host that has moved
           * between versions is still found without a table per version.
           */
          const candidates = [join(directory, executable), join(directory, 'Support Files', executable)]
          const exePath = candidates.find((candidate) => existsSync(candidate))
          if (exePath === undefined) continue
          const key = exePath.toLowerCase()
          if (seen.has(key)) continue
          seen.add(key)
          const info = await readVersionInfo(exePath, exec)
          found.push({
            app,
            version: info?.productVersion ?? '',
            productName: info?.productName ?? entry,
            exePath,
            folderName: entry,
            versionUnread: info === null
          })
        }
      }
    }
  }
  return found
}

// --- Extension/plugin deployment state ---------------------------------------

const UXP_EXTERNAL_PLUGINS = join(homedir(), 'AppData', 'Roaming', 'Adobe', 'UXP', 'Plugins', 'External')
const CEP_EXTENSIONS = join(homedir(), 'AppData', 'Roaming', 'Adobe', 'CEP', 'extensions')

/** Read the CEP debug registry key for a given CSXS generation. */
async function cepDebugEnabled(exec: ExecVector): Promise<boolean> {
  const outcome = await exec('reg', ['query', 'HKCU\\Software\\Adobe\\CSXS.11', '/v', 'PlayerDebugMode'], { timeoutMs: 8_000 }).catch(() => null)
  if (outcome === null || outcome.code !== 0) return false
  return /REG_SZ\s+1\b/u.test(outcome.stdout)
}

export interface PluginDeploymentState {
  /** A UXP plugin of ours exists in the external plugin folder. */
  readonly uxpDeployed: boolean
  /** Names of UXP plugin folders found (for diagnostics). */
  readonly uxpPluginIds: readonly string[]
  /** A CEP extension of ours is installed. */
  readonly cepInstalled: boolean
  readonly cepExtensionIds: readonly string[]
  readonly cepDebugOn: boolean
}

/**
 * Inspect where our panels are deployed. `pluginIdPrefix` scopes the check to
 * our own plugins so an unrelated third-party panel never counts as ours and
 * silently satisfies a capability check.
 */
export async function inspectPluginDeployment(
  pluginIdPrefix: string,
  exec: ExecVector
): Promise<PluginDeploymentState> {
  const listMatching = (directory: string): readonly string[] => {
    if (!existsSync(directory)) return []
    try {
      return readdirSync(directory).filter((entry) => entry.toLowerCase().startsWith(pluginIdPrefix.toLowerCase()))
    } catch {
      return []
    }
  }
  const uxpPluginIds = listMatching(UXP_EXTERNAL_PLUGINS)
  const cepExtensionIds = listMatching(CEP_EXTENSIONS)
  const cepDebugOn = await cepDebugEnabled(exec)
  return {
    uxpDeployed: uxpPluginIds.length > 0,
    uxpPluginIds,
    cepInstalled: cepExtensionIds.length > 0,
    cepExtensionIds,
    cepDebugOn
  }
}

// --- ExtendScript execution, sentinel-verified -------------------------------

export interface ExtendScriptProbeResult {
  /** Candidate vectors that produced the sentinel, in the order tried. */
  readonly working: readonly string[]
  /** Every candidate tried, with what actually happened. */
  readonly attempts: readonly { readonly label: string; readonly args: readonly string[]; readonly exitCode: number | null; readonly sentinelWritten: boolean; readonly detail: string }[]
  /** True only when at least one candidate was verified by the sentinel. */
  readonly anyVerified: boolean
}

/**
 * `#target` names the host that should claim the script. A script targeted at
 * Photoshop handed to Premiere does not error — it is simply not for that host,
 * so it does nothing and the sentinel never appears. The target therefore has to
 * follow the app, and getting it wrong produces exactly the silent-success case
 * the sentinel exists to catch.
 */
const EXTENDSCRIPT_TARGETS: Record<AdobeHostApp, string> = {
  photoshop: 'photoshop',
  'premiere-pro': 'premierepro',
  'after-effects': 'aftereffects',
  illustrator: 'illustrator',
  indesign: 'indesign'
}

export function extendScriptTarget(app: AdobeHostApp): string {
  return EXTENDSCRIPT_TARGETS[app]
}

/**
 * Wrap a JSX body so it proves it ran: the script writes a sentinel file and
 * exits the host. Without the sentinel a zero exit code means nothing, since
 * Photoshop returns 0 whether or not a script was executed.
 */
export function wrapExtendScript(body: string, sentinelPath: string, target: string = 'photoshop'): string {
  const escaped = sentinelPath.replace(/\\/g, '\\\\')
  return [
    `#target ${target}`,
    'try {',
    body,
    `  var __sentinel = new File("${escaped}");`,
    '  __sentinel.encoding = "UTF-8";',
    '  __sentinel.open("w");',
    '  __sentinel.write("ok:" + (new Date()).getTime());',
    '  __sentinel.close();',
    '} catch (e) {',
    '  var __err = new File("' + escaped + '.err");',
    '  __err.encoding = "UTF-8";',
    '  __err.open("w");',
    '  __err.write(String(e));',
    '  __err.close();',
    '}'
  ].join('\n')
}

/**
 * Probe which command-line argument vector actually runs a script in this host.
 *
 * §48 A1 asks for exactly this test rather than an assumption about the flag.
 * Each candidate gets a fresh sentinel; a candidate is only recorded as working
 * when the sentinel appears. The host is given a bounded window and then killed,
 * because a host that opens its UI and waits will otherwise hang an unattended
 * run forever.
 */
export async function probeExtendScriptEntryPoints(
  exePath: string,
  scriptPath: string,
  sentinelPath: string,
  exec: ExecVector,
  options: { readonly timeoutMs?: number } = {}
): Promise<ExtendScriptProbeResult> {
  const candidates: readonly { label: string; args: readonly string[] }[] = [
    { label: '-r <script>', args: ['-r', scriptPath] },
    { label: '-script <script>', args: ['-script', scriptPath] },
    { label: '<script>', args: [scriptPath] }
  ]
  const attempts: ExtendScriptProbeResult['attempts'][number][] = []
  const working: string[] = []
  const timeoutMs = options.timeoutMs ?? 120_000

  for (const candidate of candidates) {
    rmSync(sentinelPath, { force: true })
    const outcome = await exec(exePath, candidate.args, { timeoutMs }).catch((caught: unknown) => ({
      code: null,
      stdout: '',
      stderr: caught instanceof Error ? caught.message : 'launch failed'
    }))
    let sentinelWritten = false
    try {
      sentinelWritten = existsSync(sentinelPath) && readFileSync(sentinelPath, 'utf8').startsWith('ok:')
    } catch {
      sentinelWritten = false
    }
    if (sentinelWritten) working.push(candidate.label)
    attempts.push({
      label: candidate.label,
      args: candidate.args,
      exitCode: outcome.code,
      sentinelWritten,
      detail: sentinelWritten
        ? 'Script ran and wrote its sentinel.'
        : `No sentinel. exit=${outcome.code ?? 'none'} ${outcome.stderr.slice(0, 160)}`.trim()
    })
    if (sentinelWritten) break
  }

  return { working, attempts, anyVerified: working.length > 0 }
}

// --- Capability + verdict assembly -------------------------------------------

export interface AdobeAdapterReport {
  readonly app: AdobeHostApp
  readonly host: DiscoveredHost | null
  readonly deployment: PluginDeploymentState
  readonly verdict: BackendVerdict
  /** True when a live ExtendScript probe verified the CLI entry point. */
  readonly extendScriptVerified: boolean
  readonly probe: ExtendScriptProbeResult | null
}

/**
 * Assemble a full picture for one host: what is installed, where our panels sit,
 * which backend the gate picks, and — when ExtendScript is in play — whether the
 * command-line entry point was actually proven on this machine.
 *
 * `probe` is optional because probing launches the host. Callers that only want
 * a cheap status read pass nothing, and the resulting verdict honestly reports
 * ExtendScript as documented-but-unprobed rather than verified.
 */
export async function inspectAdobeHost(
  app: AdobeHostApp,
  exec: ExecVector,
  options: {
    readonly pluginIdPrefix: string
    readonly probeScriptPath?: string
    readonly probeSentinelPath?: string
    readonly hosts?: readonly DiscoveredHost[]
  }
): Promise<AdobeAdapterReport> {
  const hosts = options.hosts ?? (await discoverAdobeHosts(exec))
  const host = hosts.find((candidate) => candidate.app === app) ?? null
  const deployment = await inspectPluginDeployment(options.pluginIdPrefix, exec)

  let probe: ExtendScriptProbeResult | null = null
  if (
    host !== null &&
    options.probeScriptPath !== undefined &&
    options.probeSentinelPath !== undefined &&
    !host.versionUnread
  ) {
    probe = await probeExtendScriptEntryPoints(host.exePath, options.probeScriptPath, options.probeSentinelPath, exec)
  }

  const info: AdobeHostInfo = {
    app,
    version: host?.version ?? '',
    installed: host !== null,
    uxpPluginDeployed: deployment.uxpDeployed,
    cepEnabled: deployment.cepDebugOn,
    cepPanelInstalled: deployment.cepInstalled,
    ...(probe === null ? {} : { cliScriptProbed: probe.anyVerified })
  }

  return {
    app,
    host,
    deployment,
    verdict: chooseScriptingBackend(info),
    extendScriptVerified: probe?.anyVerified === true,
    probe
  }
}
