/**
 * DaVinci Resolve scripting backend (Phase 11, CIDE §48 A2).
 *
 * A2 is a warning, not a spec: Blackmagic's documentation describes the scripting
 * API for **Resolve Studio** and cites **Python 2.7 / 3.6**. Two things therefore
 * cannot be assumed at runtime, and this module refuses to assume either:
 *
 *   1. That the *free* edition exposes the API. It may not, and a licence check
 *      is not something we can read from the outside. We ask the API itself.
 *   2. That a *modern* Python (3.12 on a current install) can load the module.
 *      `DaVinciResolveScript.py` is written against the older embedding ABI, so
 *      each interpreter is preflighted by actually importing the module.
 *
 * Resolve's scripting API also requires the user to have enabled external
 * scripting in the app's preferences. When it is off, `scriptapp("Resolve")`
 * returns None and every later call raises — which reads as "no projects" if you
 * are careless. Connection is therefore probed once, up front, and its absence
 * is reported as a configuration problem with the exact UI path to fix it.
 */

import { existsSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'
import type { ExecVector } from './adapters-real'

export type ResolveEdition = 'studio' | 'free' | 'unknown'

export interface ResolveInstall {
  readonly exePath: string
  readonly edition: ResolveEdition
  /** Numeric product version when readable, else empty string. */
  readonly version: string
  readonly productName: string
  readonly scriptingDir: string | null
  readonly libraryPath: string | null
}

export interface ResolvePaths {
  readonly scriptingDir: string
  readonly modulesDir: string
  readonly libraryPath: string
}

/**
 * Platform-specific locations for Resolve's developer scripting payload.
 * Windows puts it under `ProgramData`, which is why a per-user scan never
 * finds it — the earlier assumption that it lived beside the executable was
 * wrong, and a probe is the only honest way to settle it.
 */
export function resolveScriptingCandidates(): readonly ResolvePaths[] {
  const candidates: ResolvePaths[] = []
  const programData = process.env.ProgramData ?? 'C:\\ProgramData'
  candidates.push({
    scriptingDir: join(programData, 'Blackmagic Design', 'DaVinci Resolve', 'Support', 'Developer', 'Scripting'),
    modulesDir: join(programData, 'Blackmagic Design', 'DaVinci Resolve', 'Support', 'Developer', 'Scripting', 'Modules'),
    libraryPath: join(programData, 'Blackmagic Design', 'DaVinci Resolve', 'Support', 'Developer', 'Scripting', 'libs', 'fusionscript.dll')
  })
  candidates.push({
    scriptingDir: '/Library/Application Support/Blackmagic Design/DaVinci Resolve/Developer/Scripting',
    modulesDir: '/Library/Application Support/Blackmagic Design/DaVinci Resolve/Developer/Scripting/Modules',
    libraryPath: '/Library/Application Support/Blackmagic Design/DaVinci Resolve/Developer/Scripting/Lib/libfusionscript.dylib'
  })
  candidates.push({
    scriptingDir: '/opt/resolve/Developer/Scripting',
    modulesDir: '/opt/resolve/Developer/Scripting/Modules',
    libraryPath: '/opt/resolve/libs/libfusionscript.so'
  })
  return candidates
}

const RESOLVE_EXE_CANDIDATES: readonly string[] = [
  'C:\\Program Files\\Blackmagic Design\\DaVinci Resolve\\Resolve.exe',
  '/Applications/DaVinci Resolve/DaVinci Resolve.app/Contents/MacOS/Resolve',
  '/opt/resolve/bin/resolve'
]

async function readVersionInfo(
  exePath: string,
  exec: ExecVector
): Promise<{ productName: string; productVersion: string } | null> {
  // Version resources are a Windows concept; other platforms report nothing here
  // and fall through to the API probe, which is the stronger evidence anyway.
  if (process.platform !== 'win32') return null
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
 * The free build's product name is exactly "DaVinci Resolve"; the paid build
 * says "DaVinci Resolve Studio". The distinction matters because a number of
 * operations are Studio-only, so the edition is carried through to capability
 * checks instead of being flattened into a boolean "available".
 */
export function parseResolveEdition(productName: string): ResolveEdition {
  const lowered = productName.toLowerCase()
  if (lowered.includes('studio')) return 'studio'
  if (lowered.includes('davinci resolve')) return 'free'
  return 'unknown'
}

export async function discoverResolveInstall(exec: ExecVector, extraCandidates: readonly string[] = []): Promise<ResolveInstall | null> {
  const all = [...extraCandidates, ...RESOLVE_EXE_CANDIDATES]
  for (const exePath of all) {
    if (!existsSync(exePath)) continue
    const info = await readVersionInfo(exePath, exec)
    const productName = info?.productName ?? ''
    const scripting = resolveScriptingCandidates().find((candidate) => existsSync(candidate.modulesDir)) ?? null
    return {
      exePath,
      // An unreadable product name is `unknown`, never silently `free`: the two
      // editions differ in which operations work, and guessing "free" would
      // under-report Studio features while guessing "studio" would over-promise.
      edition: parseResolveEdition(productName),
      version: info?.productVersion ?? '',
      productName,
      scriptingDir: scripting?.scriptingDir ?? null,
      libraryPath: scripting === null ? null : existsSync(scripting.libraryPath) ? scripting.libraryPath : null
    }
  }
  return null
}

// --- Python interpreter discovery --------------------------------------------

export interface PythonInterpreter {
  readonly command: string
  readonly args: readonly string[]
  readonly version: string
  readonly major: number
  readonly minor: number
  /** The module imported cleanly under this interpreter. */
  readonly moduleImported: boolean
  readonly detail: string
}

/**
 * Interpreters to try, newest launcher first. `py -3` is the Windows launcher and
 * resolves to the newest 3.x installed, which is what a current machine has.
 */
const PYTHON_CANDIDATES: readonly { command: string; args: readonly string[] }[] = [
  { command: 'py', args: ['-3'] },
  { command: 'python3', args: [] },
  { command: 'python', args: [] }
]

interface PythonProbePayload {
  readonly version?: unknown
  readonly imported?: unknown
  readonly detail?: unknown
}

/**
 * Preflight one interpreter: report its version and whether
 * `DaVinciResolveScript` imports when the Resolve module path is on `sys.path`.
 *
 * Resolve's docs cite Python 2.7/3.6, so a 3.12 install is *unverified* territory
 * (§48 A2). Importing is the only way to know, and the module's `__file__` is
 * reported so we can prove which copy was loaded rather than trusting name luck.
 */
export async function preflightPython(
  interpreter: { command: string; args: readonly string[] },
  modulesDir: string | null,
  exec: ExecVector
): Promise<PythonInterpreter> {
  const pathSetup = modulesDir === null ? '' : `sys.path.insert(0, r'''${modulesDir}''');`
  const program = [
    'import sys, json',
    'info = {"version": sys.version.split()[0], "imported": False, "detail": ""}',
    'try:',
    `    ${pathSetup}`,
    '    import DaVinciResolveScript as dvr',
    '    info["imported"] = True',
    '    info["detail"] = getattr(dvr, "__file__", "no __file__")',
    'except Exception as exc:',
    '    info["detail"] = type(exc).__name__ + ": " + str(exc)',
    'print(json.dumps(info))'
  ].join('\n')

  const outcome = await exec(interpreter.command, [...interpreter.args, '-c', program], { timeoutMs: 30_000 }).catch((caught: unknown) => ({
    code: null,
    stdout: '',
    stderr: caught instanceof Error ? caught.message : 'launch failed'
  }))

  let payload: PythonProbePayload = {}
  try {
    const lastLine = outcome.stdout.trim().split('\n').pop() ?? ''
    payload = JSON.parse(lastLine) as PythonProbePayload
  } catch {
    payload = {}
  }

  const rawVersion = typeof payload.version === 'string' ? payload.version : ''
  const parts = rawVersion.split('.').map((part) => Number.parseInt(part, 10))
  const major = Number.isFinite(parts[0]) ? (parts[0] as number) : 0
  const minor = Number.isFinite(parts[1]) ? (parts[1] as number) : 0
  const imported = payload.imported === true

  return {
    command: interpreter.command,
    args: interpreter.args,
    version: rawVersion,
    major,
    minor,
    moduleImported: imported,
    detail: typeof payload.detail === 'string'
      ? payload.detail
      : `Interpreter did not respond. exit=${outcome.code ?? 'none'} ${outcome.stderr.slice(0, 160)}`.trim()
  }
}

export interface InterpreterChoice {
  readonly chosen: PythonInterpreter | null
  readonly all: readonly PythonInterpreter[]
  readonly reason: string
  /** The module path docs cite; when the chosen Python is outside it, say so. */
  readonly citedPythonRange: string
}

/**
 * Pick an interpreter that can actually load the module.
 *
 * The documented range is 2.7/3.6, but those are not installed on a current
 * machine, so the practical candidates are modern 3.x. We prefer an interpreter
 * that imported the module successfully and say plainly when that interpreter is
 * outside the documented range — the import proves it works; the docs merely
 * failed to predict it.
 */
export async function chooseResolveInterpreter(
  modulesDir: string | null,
  exec: ExecVector,
  candidates: readonly { command: string; args: readonly string[] }[] = PYTHON_CANDIDATES
): Promise<InterpreterChoice> {
  const probes: PythonInterpreter[] = []
  for (const candidate of candidates) {
    const probe = await preflightPython(candidate, modulesDir, exec)
    // An interpreter that is not installed reports version 0.0 — skip those
    // rather than letting them pollute the ranking.
    if (probe.version.length === 0) continue
    probes.push(probe)
    if (probe.moduleImported) {
      const outsideDocs = !(probe.major === 2 && probe.minor === 7) && !(probe.major === 3 && probe.minor <= 6)
      return {
        chosen: probe,
        all: probes,
        reason: outsideDocs
          ? `Python ${probe.version} imported DaVinciResolveScript from ${probe.detail}. This is outside the documented 2.7/3.6 range, so the import itself — not the documentation — is the evidence.`
          : `Python ${probe.version} imported DaVinciResolveScript from ${probe.detail}.`,
        citedPythonRange: '2.7 or 3.6 (as documented by Blackmagic)'
      }
    }
  }

  const installed = probes.filter((probe) => probe.version.length > 0)
  return {
    chosen: null,
    all: probes,
    reason: installed.length === 0
      ? 'No Python 3 interpreter was found on PATH.'
      : `No interpreter could import DaVinciResolveScript. ${installed.map((probe) => `${probe.version}: ${probe.detail}`).join(' | ')}`,
    citedPythonRange: '2.7 or 3.6 (as documented by Blackmagic)'
  }
}

// --- Environment for the module ----------------------------------------------

/**
 * Resolve's module is located by two environment variables the host normally
 * exports for its own console. When we launch Python ourselves they are absent,
 * so they must be supplied or the import fails in a way that looks like a
 * missing install.
 */
export function resolveScriptingEnvironment(paths: ResolvePaths, base: NodeJS.ProcessEnv = process.env): Record<string, string> {
  const existing = base.PYTHONPATH ?? ''
  const pythonPath = existing.length === 0 ? paths.modulesDir : `${paths.modulesDir}${process.platform === 'win32' ? ';' : ':'}${existing}`
  return {
    RESOLVE_SCRIPT_API: paths.scriptingDir,
    RESOLVE_SCRIPT_LIB: paths.libraryPath,
    PYTHONPATH: pythonPath
  }
}

// --- Live connection probe ---------------------------------------------------

export interface ResolveConnectionResult {
  readonly connected: boolean
  readonly productName: string
  readonly edition: ResolveEdition
  readonly version: string
  readonly page: string
  /** Actionable instruction when the connection is refused. */
  readonly hint: string | null
  readonly raw: string
}

/**
 * Connect to a *running* Resolve and ask it who it is.
 *
 * This is the probe A2 asks for: it establishes, on this machine, whether the
 * installed edition exposes the API to the installed Python. When it fails the
 * hint names the exact preference that must be changed, because the failure is
 * almost always "external scripting is set to None" rather than anything about
 * our code.
 */
export async function probeResolveConnection(
  interpreter: { command: string; args: readonly string[] },
  paths: ResolvePaths,
  exec: ExecVector,
  options: { readonly timeoutMs?: number } = {}
): Promise<ResolveConnectionResult> {
  const program = [
    'import sys, json',
    `sys.path.insert(0, r'''${paths.modulesDir}''')`,
    'out = {"connected": False, "productName": "", "version": "", "page": "", "raw": ""}',
    'try:',
    '    import DaVinciResolveScript as dvr',
    '    resolve = dvr.scriptapp("Resolve")',
    '    if resolve is None:',
    '        out["raw"] = "scriptapp returned None"',
    '    else:',
    '        out["connected"] = True',
    '        out["productName"] = str(resolve.GetProductName())',
    '        out["version"] = str(resolve.GetVersionString())',
    '        pm = resolve.GetProjectManager()',
    '        out["page"] = str(resolve.GetCurrentPage()) if pm is not None else "no project manager"',
    'except Exception as exc:',
    '    out["raw"] = type(exc).__name__ + ": " + str(exc)',
    'print(json.dumps(out))'
  ].join('\n')

  const outcome = await exec(interpreter.command, [...interpreter.args, '-c', program], {
    timeoutMs: options.timeoutMs ?? 60_000
  }).catch((caught: unknown) => ({
    code: null,
    stdout: '',
    stderr: caught instanceof Error ? caught.message : 'launch failed'
  }))

  let parsed: { connected?: unknown; productName?: unknown; version?: unknown; page?: unknown; raw?: unknown } = {}
  try {
    const lastLine = outcome.stdout.trim().split('\n').pop() ?? ''
    parsed = JSON.parse(lastLine) as typeof parsed
  } catch {
    parsed = {}
  }

  const productName = typeof parsed.productName === 'string' ? parsed.productName : ''
  const connected = parsed.connected === true
  return {
    connected,
    productName,
    edition: parseResolveEdition(productName),
    version: typeof parsed.version === 'string' ? parsed.version : '',
    page: typeof parsed.page === 'string' ? parsed.page : '',
    hint: connected
      ? null
      : 'Resolve is not accepting scripts. In Resolve, open Preferences → System → General and set "External scripting using" to Local, then restart Resolve. The application must also be running.',
    raw: typeof parsed.raw === 'string' && parsed.raw.length > 0
      ? parsed.raw
      : `exit=${outcome.code ?? 'none'} ${outcome.stderr.slice(0, 200)}`.trim()
  }
}

// --- Capabilities ------------------------------------------------------------

export interface ResolveOperation {
  readonly id: string
  readonly label: string
  readonly studioOnly: boolean
  readonly note: string
}

/**
 * Curated operation set. `studioOnly` is carried as data so a free-edition
 * install reports the operation as unsupported-with-a-reason instead of calling
 * it and surfacing whatever opaque failure the API returns.
 */
export const RESOLVE_OPERATIONS: readonly ResolveOperation[] = [
  { id: 'project.list', label: 'List projects', studioOnly: false, note: 'ProjectManager.GetProjectListInCurrentFolder()' },
  { id: 'project.open', label: 'Open project', studioOnly: false, note: 'ProjectManager.LoadProject(name)' },
  { id: 'project.create', label: 'Create project', studioOnly: false, note: 'ProjectManager.CreateProject(name)' },
  { id: 'media.import', label: 'Import media', studioOnly: false, note: 'MediaPool.ImportMedia(paths)' },
  { id: 'media.append', label: 'Append to timeline', studioOnly: false, note: 'MediaPool.AppendToTimeline(clips)' },
  { id: 'timeline.info', label: 'Read timeline info', studioOnly: false, note: 'Timeline.GetName / GetStartFrame / GetEndFrame' },
  { id: 'timeline.render', label: 'Add and start render job', studioOnly: false, note: 'Project.AddRenderJob() then StartRendering()' },
  { id: 'timeline.subtitles', label: 'Create subtitles from audio', studioOnly: true, note: 'Timeline.CreateSubtitlesFromAudio() is a Studio feature.' },
  { id: 'fusion.comp', label: 'Fusion composition access', studioOnly: true, note: 'TimelineItem.GetFusionCompByIndex() requires Studio.' },
  { id: 'collab.multiUser', label: 'Multi-user collaboration', studioOnly: true, note: 'ProjectManager collaboration APIs require Studio.' }
]

export interface ResolveCapabilityReport {
  readonly operation: ResolveOperation
  readonly available: boolean
  readonly reason: string
}

/**
 * Decide which operations this install can run.
 *
 * A free-edition install or an 'unknown' edition does **not** get Studio-only
 * operations marked available: `unknown` must never round up to "works", because
 * the resulting failure would appear at render time as a corrupt deliverable
 * rather than at the capability check.
 */
export function resolveCapabilities(
  edition: ResolveEdition,
  connected: boolean,
  operations: readonly ResolveOperation[] = RESOLVE_OPERATIONS
): readonly ResolveCapabilityReport[] {
  return operations.map((operation) => {
    if (!connected) {
      return { operation, available: false, reason: 'Not connected to a running Resolve instance.' }
    }
    if (operation.studioOnly && edition !== 'studio') {
      return {
        operation,
        available: false,
        reason: edition === 'free'
          ? `Requires DaVinci Resolve Studio; this install is the free edition. ${operation.note}`
          : `Requires DaVinci Resolve Studio, but this install's edition could not be determined. ${operation.note}`
      }
    }
    return { operation, available: true, reason: operation.note }
  })
}

/** One-line summary; never claims more than the probe established. */
export function describeResolveInstall(install: ResolveInstall | null, connection: ResolveConnectionResult | null): string {
  if (install === null) return 'DaVinci Resolve is not installed at any known location.'
  const edition = install.edition === 'unknown' ? 'edition unknown' : `${install.edition} edition`
  if (connection === null) return `Resolve found (${edition}, ${install.version || 'version unknown'}) but the scripting API was not probed.`
  if (!connection.connected) return `Resolve found (${edition}) but is not accepting scripts: ${connection.raw}`
  return `Resolve connected: ${connection.productName || 'unnamed build'} ${connection.version}, on the ${connection.page || 'unknown'} page.`
}

/** Directory listing helper used by the diagnostics path. */
export function listScriptingModules(paths: ResolvePaths): readonly string[] {
  if (!existsSync(paths.modulesDir)) return []
  try {
    if (!statSync(paths.modulesDir).isDirectory()) return []
    return readdirSync(paths.modulesDir)
  } catch {
    return []
  }
}
