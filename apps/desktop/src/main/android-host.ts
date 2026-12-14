/**
 * Host capability diagnostics for the Virtual Android Phone (VAVD-010/011).
 *
 * Every field is a REAL measurement: `os` memory, `statfs` disk, CPU features,
 * Windows CIM facts, Linux `/dev/kvm` access, macOS `kern.hv_support`, the
 * installed graphics adapters and the emulator's own `-accel-check`. When a
 * probe cannot run, the field is `null` and an issue explains how to check it —
 * the manager never guesses "virtualization is on".
 *
 * Thresholds are product policy, not hardware facts: 4 GiB RAM and 8 GiB free
 * disk are the documented minimum/recommended values used to warn the user.
 */

import { accessSync, constants, existsSync, statfsSync } from 'node:fs'
import { cpus as osCpus, freemem, homedir, totalmem } from 'node:os'
import { dirname, isAbsolute, join } from 'node:path'
import type { ToolRunResult, ToolRunner } from './android-process'

export const MIN_HOST_RAM_BYTES = 4 * 1024 ** 3
export const LOW_AVAILABLE_RAM_BYTES = 2 * 1024 ** 3
export const RECOMMENDED_FREE_DISK_BYTES = 8 * 1024 ** 3

export type AndroidHypervisorBackend = 'whpx' | 'hyperv' | 'aehd' | 'haxm' | 'kvm' | 'hvf' | 'unknown' | 'none'

export interface AndroidHostReport {
  readonly platform: 'win32' | 'darwin' | 'linux' | 'other'
  readonly arch: string
  readonly cpuModel: string | null
  readonly cpuCount: number
  readonly memory: {
    readonly totalBytes: number
    readonly availableBytes: number
    readonly minimumBytes: number
    readonly sufficient: boolean
  }
  readonly disk: {
    readonly path: string | null
    readonly freeBytes: number | null
    readonly recommendedBytes: number
    readonly sufficient: boolean | null
  }
  readonly hypervisor: {
    readonly present: boolean | null
    readonly firmwareVirtualization: boolean | null
    readonly slat: boolean | null
    readonly backend: AndroidHypervisorBackend
    /** The emulator's own accel-check confirmed a usable backend. */
    readonly verified: boolean
    readonly detail: string
  }
  readonly graphics: {
    readonly adapters: readonly string[]
    readonly accelCheck: string | null
    readonly accelOk: boolean | null
  }
  readonly issues: readonly string[]
  readonly checkedAt: number
}

export interface WindowsHostFacts {
  readonly cpuModel: string | null
  readonly firmwareVirtualization: boolean | null
  readonly slat: boolean | null
  readonly vmm: boolean | null
  readonly hypervisorPresent: boolean | null
  readonly videoAdapters: readonly string[]
}

const bool = (value: unknown): boolean | null => {
  if (typeof value === 'boolean') return value
  if (typeof value === 'string') {
    if (/^true$/iu.test(value.trim())) return true
    if (/^false$/iu.test(value.trim())) return false
  }
  if (typeof value === 'number') return value !== 0
  return null
}

const str = (value: unknown): string | null => (typeof value === 'string' && value.trim().length > 0 ? value.trim() : null)

/** Parse the single-line JSON object produced by the Windows CIM probe. */
export function parseWindowsHostJson(text: string): WindowsHostFacts | null {
  const start = text.indexOf('{')
  const end = text.lastIndexOf('}')
  if (start < 0 || end <= start) return null
  let value: unknown
  try {
    value = JSON.parse(text.slice(start, end + 1))
  } catch {
    return null
  }
  if (typeof value !== 'object' || value === null) return null
  const row = Array.isArray(value) ? value[0] : value
  if (typeof row !== 'object' || row === null) return null
  const record = row as Record<string, unknown>
  const video = record.video
  const adapters = (Array.isArray(video) ? video : [video])
    .map((entry) => str(entry))
    .filter((entry): entry is string => entry !== null)
  return {
    cpuModel: str(record.cpu),
    firmwareVirtualization: bool(record.firmware),
    slat: bool(record.slat),
    vmm: bool(record.vmm),
    hypervisorPresent: bool(record.hypervisor),
    videoAdapters: [...new Set(adapters)]
  }
}

/**
 * Fallback for a host where the CIM probe is unavailable: `systeminfo` prints
 * either "A hypervisor has been detected" or the four Hyper-V requirement lines.
 */
export function parseSysteminfoHypervisor(text: string): { present: boolean | null; requirements: readonly string[] } {
  const requirements: string[] = []
  for (const raw of text.split(/\r?\n/u)) {
    const line = raw.trim()
    if (line.length === 0) continue
    if (/hyper-v requirements/iu.test(line)) requirements.push(line)
    else if (/^\s*(vm monitor mode extensions|virtualization enabled in firmware|second level address translation|data execution prevention available)\s*:/iu.test(raw)) {
      requirements.push(line)
    } else if (/a hypervisor has been detected/iu.test(line)) {
      requirements.push(line)
    }
  }
  const joined = requirements.join('\n')
  if (/a hypervisor has been detected/iu.test(joined)) return { present: true, requirements }
  let present: boolean | null = null
  const firmware = /virtualization enabled in firmware\s*:\s*(yes|no)/iu.exec(joined)
  if (firmware?.[1] !== undefined) present = /yes/iu.test(firmware[1])
  return { present, requirements }
}

/** `WHPX(10.0.19045) is installed and usable.` / `KVM ... is not installed`. */
export function parseAccelCheck(text: string): { ok: boolean | null; detail: string } {
  const detail = text.trim()
  if (detail.length === 0) return { ok: null, detail: '' }
  if (/is (?:installed|configured) and (?:is )?usable/iu.test(detail)) return { ok: true, detail }
  if (/\bis not (?:installed|configured|usable|found)\b/iu.test(detail) || /\bnot supported\b/iu.test(detail) || /please install[^\n]*HAXM/iu.test(detail) || /\bno accelerator\b/iu.test(detail)) {
    return { ok: false, detail }
  }
  // A backend name or version is not evidence of usable hardware acceleration.
  return { ok: null, detail }
}

/** Classify the backend from the emulator's own message first, then host facts. */
export function deriveHypervisor(input: {
  readonly platform: AndroidHostReport['platform']
  readonly windows: WindowsHostFacts | null
  readonly systeminfo: { present: boolean | null } | null
  readonly kvm: { exists: boolean; accessible: boolean } | null
  readonly macHvSupport: boolean | null
  readonly accel: { ok: boolean | null; detail: string } | null
}): AndroidHostReport['hypervisor'] {
  const detail = input.accel?.detail ?? ''
  const named = (() => {
    if (/WHPX/iu.test(detail)) return 'whpx' as const
    if (/AEHD/iu.test(detail)) return 'aehd' as const
    if (/HAXM/iu.test(detail)) return 'haxm' as const
    if (/\bKVM\b/iu.test(detail)) return 'kvm' as const
    if (/\bHVF\b|Hypervisor\.framework/iu.test(detail)) return 'hvf' as const
    return null
  })()
  let present: boolean | null
  if (input.platform === 'linux') present = input.kvm === null ? null : input.kvm.accessible
  else if (input.platform === 'darwin') present = input.macHvSupport
  else present = input.windows?.hypervisorPresent ?? input.systeminfo?.present ?? null

  let backend: AndroidHypervisorBackend = named ?? 'unknown'
  if (named === null) {
    if (input.platform === 'linux') backend = input.kvm?.accessible === true ? 'kvm' : input.kvm?.exists === true ? 'kvm' : present === false ? 'none' : 'unknown'
    else if (input.platform === 'darwin') backend = input.macHvSupport === true ? 'hvf' : input.macHvSupport === false ? 'none' : 'unknown'
    else if (present === true) backend = 'hyperv'
    else if (present === false) backend = 'none'
  }
  if (input.accel?.ok === false && named === null) backend = present === true ? backend : 'none'

  const verified = input.accel?.ok === true
  // CIM reports Hyper-V presence, not whether AEHD/HAXM can accelerate an AVD.
  // Prefer the installed emulator's successful capability probe.
  if (verified) present = true
  const parts: string[] = []
  if (present === true) parts.push('A hypervisor is present')
  else if (present === false) parts.push('No hypervisor was detected')
  else parts.push('Hypervisor presence could not be determined')
  if (input.windows !== null) {
    if (input.windows.firmwareVirtualization === false) {
      parts.push('CPU firmware virtualization is reported false (common when Hyper-V owns the extensions; it is not proof the feature is broken)')
    }
    if (input.windows.slat === false) parts.push('Second-level address translation is reported false')
    if (input.windows.vmm === false) parts.push('VM monitor mode extensions are reported false')
  }
  if (input.platform === 'linux' && input.kvm !== null) {
    parts.push(input.kvm.accessible ? '/dev/kvm is accessible' : input.kvm.exists ? '/dev/kvm exists but is not writable by this user' : '/dev/kvm does not exist')
  }
  if (input.accel !== null) {
    parts.push(verified ? 'The SDK reports a usable accelerator' : input.accel.ok === false ? 'The SDK reports no usable accelerator' : 'The SDK did not give a usable verdict')
    if (!verified && detail) parts.push(detail.slice(0, 2_000).replace(/\.$/u, ''))
  } else {
    parts.push('the emulator binary is not installed, so -accel-check could not run')
  }
  return {
    present,
    firmwareVirtualization: input.windows?.firmwareVirtualization ?? null,
    slat: input.windows?.slat ?? null,
    backend,
    verified,
    detail: parts.join('; ') + '.'
  }
}

export interface HostProbeInput {
  readonly platform: NodeJS.Platform
  readonly arch: string
  readonly cpuModel: string | null
  readonly cpuCount: number
  readonly totalBytes: number
  readonly availableBytes: number
  readonly diskPath: string | null
  readonly freeBytes: number | null
  readonly windows: WindowsHostFacts | null
  readonly systeminfo: { present: boolean | null; requirements: readonly string[] } | null
  readonly kvm: { exists: boolean; accessible: boolean } | null
  readonly macHvSupport: boolean | null
  readonly accel: { ok: boolean | null; detail: string } | null
  readonly now: number
}

/** Pure evaluation of already-probed facts; every issue names the measured value. */
export function evaluateAndroidHost(input: HostProbeInput): AndroidHostReport {
  const platform: AndroidHostReport['platform'] =
    input.platform === 'win32' || input.platform === 'darwin' || input.platform === 'linux' ? input.platform : 'other'
  const hypervisor = deriveHypervisor({
    platform,
    windows: input.windows,
    systeminfo: input.systeminfo,
    kvm: input.kvm,
    macHvSupport: input.macHvSupport,
    accel: input.accel
  })
  const issues: string[] = []
  if (input.accel?.ok === null) {
    issues.push(`Emulator check: ${hypervisor.detail} Resolve the emulator check failure and refresh before starting a virtual device. A failed check does not establish whether hardware acceleration is available.`)
  } else if (!hypervisor.verified && hypervisor.present === false) {
    issues.push(`Hypervisor: ${hypervisor.detail} Install/enable Windows Hypervisor Platform (WHPX) or AEHD, and enable VT-x/AMD-V in firmware.`)
  } else if (!hypervisor.verified) {
    issues.push(`Hardware acceleration: ${hypervisor.detail} Run "emulator -accel-check" from the SDK emulator directory for the authoritative answer.`)
  }
  if (input.totalBytes < MIN_HOST_RAM_BYTES) {
    issues.push(`RAM: ${(input.totalBytes / 1024 ** 3).toFixed(1)} GiB total; the emulator needs at least 4 GiB on the host.`)
  } else if (input.availableBytes < LOW_AVAILABLE_RAM_BYTES) {
    issues.push(`RAM: only ${(input.availableBytes / 1024 ** 3).toFixed(1)} GiB is currently available of ${(input.totalBytes / 1024 ** 3).toFixed(1)} GiB; close other applications before starting the emulator.`)
  }
  if (input.diskPath === null || input.freeBytes === null) {
    issues.push('Disk: free space could not be measured for the SDK/AVD location.')
  } else if (input.freeBytes < RECOMMENDED_FREE_DISK_BYTES) {
    issues.push(`Disk: ${(input.freeBytes / 1024 ** 3).toFixed(1)} GiB free at ${input.diskPath}; at least 8 GiB is recommended for a system image plus AVD data.`)
  }
  if (input.windows !== null && input.windows.videoAdapters.length === 0) {
    issues.push('GPU: Windows did not report a video adapter; the emulator may fall back to software rendering.')
  }
  return {
    platform,
    arch: input.arch,
    cpuModel: input.cpuModel,
    cpuCount: input.cpuCount,
    memory: {
      totalBytes: input.totalBytes,
      availableBytes: input.availableBytes,
      minimumBytes: MIN_HOST_RAM_BYTES,
      sufficient: input.totalBytes >= MIN_HOST_RAM_BYTES
    },
    disk: {
      path: input.diskPath,
      freeBytes: input.freeBytes,
      recommendedBytes: RECOMMENDED_FREE_DISK_BYTES,
      sufficient: input.freeBytes === null ? null : input.freeBytes >= RECOMMENDED_FREE_DISK_BYTES
    },
    hypervisor,
    graphics: {
      adapters: input.windows?.videoAdapters ?? [],
      accelCheck: input.accel?.detail ?? null,
      accelOk: input.accel?.ok ?? null
    },
    issues,
    checkedAt: input.now
  }
}

export interface AndroidHostProbeOptions {
  readonly platform?: NodeJS.Platform
  readonly arch?: string
  readonly environment: NodeJS.ProcessEnv
  readonly userHome?: string
  readonly sdkRoot: string | null
  readonly avdRoot: string | null
  readonly emulatorPath: string | null
  readonly run: ToolRunner
  readonly now?: () => number
  /** Test seams so Linux/macOS branches and disk values are deterministic. */
  readonly access?: (path: string) => boolean
  readonly exists?: (path: string) => boolean
  readonly freeBytes?: (path: string) => number | null
  readonly cpus?: readonly { model: string }[]
  readonly memory?: { totalBytes: number; availableBytes: number }
}

const freeBytesAt = (path: string): number | null => {
  try {
    const stats = statfsSync(path)
    return stats.bsize * stats.bavail
  } catch {
    return null
  }
}

/** Free bytes at a real path, exposed for AVD disk accounting. */
export const measureFreeBytes = (path: string): number | null => freeBytesAt(path)

const firstExisting = (candidates: readonly (string | null)[], exists: (path: string) => boolean): string | null => {
  for (const candidate of candidates) if (candidate !== null && exists(candidate)) return candidate
  return null
}

/**
 * Probe the real host. Windows uses one CIM/PowerShell call (JSON) and falls
 * back to `systeminfo`; Linux reads `/proc/cpuinfo` and `/dev/kvm`; macOS asks
 * `sysctl kern.hv_support`. Graphics and acceleration are separate facts.
 */
export async function probeAndroidHost(options: AndroidHostProbeOptions): Promise<AndroidHostReport> {
  const platform = options.platform ?? process.platform
  const userHome = options.userHome ?? homedir()
  const now = (options.now ?? (() => Date.now()))()
  const totals = options.memory ?? { totalBytes: totalmem(), availableBytes: freemem() }
  const cpus = options.cpus ?? osCpus()
  const access = options.access ?? ((path: string): boolean => {
    try {
      accessSync(path, constants.R_OK | constants.W_OK)
      return true
    } catch {
      return false
    }
  })
  const diskPath = firstExisting([options.avdRoot, options.sdkRoot, userHome], options.exists ?? existsSync)
  const freeBytes = options.freeBytes ?? freeBytesAt

  let windows: WindowsHostFacts | null = null
  let systeminfo: { present: boolean | null; requirements: readonly string[] } | null = null
  if (platform === 'win32') {
    const script = [
      '$ErrorActionPreference="Stop"',
      '$p=Get-CimInstance Win32_Processor | Select-Object -First 1',
      '$s=Get-CimInstance Win32_ComputerSystem',
      '$v=@(Get-CimInstance Win32_VideoController | Select-Object -ExpandProperty Name)',
      '[pscustomobject]@{cpu=$p.Name;firmware=$p.VirtualizationFirmwareEnabled;slat=$p.SecondLevelAddressTranslationExtensions;vmm=$p.VMMonitorModeExtensions;hypervisor=$s.HypervisorPresent;video=$v} | ConvertTo-Json -Compress'
    ].join('; ')
    const result: ToolRunResult = await options.run(
      options.environment.SystemRoot === undefined
        ? 'powershell.exe'
        : join(options.environment.SystemRoot, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe'),
      ['-NoProfile', '-NonInteractive', '-Command', script],
      20_000
    )
    if (result.exitCode === 0) windows = parseWindowsHostJson(`${result.stdout}\n${result.stderr}`)
    if (windows === null) {
      const info = await options.run(
        options.environment.SystemRoot === undefined ? 'systeminfo.exe' : join(options.environment.SystemRoot, 'System32', 'systeminfo.exe'),
        [],
        45_000
      )
      systeminfo = parseSysteminfoHypervisor(`${info.stdout}\n${info.stderr}`)
    }
  }

  let kvm: { exists: boolean; accessible: boolean } | null = null
  if (platform === 'linux') {
    kvm = { exists: existsSync('/dev/kvm') || access('/dev/kvm'), accessible: access('/dev/kvm') }
  }

  let macHvSupport: boolean | null = null
  if (platform === 'darwin') {
    const result = await options.run('sysctl', ['-n', 'kern.hv_support'], 10_000)
    if (result.exitCode === 0) {
      const value = result.stdout.trim()
      macHvSupport = value === '1' ? true : value === '0' ? false : null
    }
  }

  let accel: { ok: boolean | null; detail: string } | null = null
  if (options.emulatorPath !== null) {
    const result = await options.run(options.emulatorPath, ['-accel-check'], 30_000)
    accel = parseAccelCheck(`${result.stdout}\n${result.stderr}`)
    if (result.exitCode !== 0) {
      const exit = result.exitCode === null ? 'timed out or was cancelled' : `exited with code ${result.exitCode}${platform === 'win32' ? ` (0x${(result.exitCode >>> 0).toString(16).toUpperCase().padStart(8, '0')})` : ''}`
      // Even a success-looking line cannot establish readiness after a failed probe.
      accel = { ok: null, detail: `The emulator acceleration check ${exit}.${accel.detail ? ` ${accel.detail}` : ''}` }
      // Some Windows SDKs cannot start the Qt launcher. Its sibling diagnostic
      // executable queries the same hypervisor without loading the graphics UI.
      if (platform === 'win32' && result.exitCode !== null && isAbsolute(options.emulatorPath)) {
        const diagnostic = join(dirname(options.emulatorPath), 'emulator-check.exe')
        if ((options.exists ?? existsSync)(diagnostic)) {
          const fallback = await options.run(diagnostic, ['accel'], 30_000)
          if (fallback.exitCode === 0) {
            const checked = parseAccelCheck(`${fallback.stdout}\n${fallback.stderr}`)
            if (checked.ok === true) {
              const launcher = await options.run(options.emulatorPath, ['-version'], 15_000)
              accel = launcher.exitCode === 0 ? checked : {
                ok: null,
                detail: 'The SDK diagnostic verified hardware acceleration, but the emulator launcher failed its version check (exit ' + String(launcher.exitCode) + '). Check the selected SDK, ANDROID_HOME and local.properties. Repair the Android Emulator package if the paths are correct. Launcher: ' + options.emulatorPath + '.'
              }
            } else if (checked.ok === false) accel = checked
          }
        }
      }
    }
  }

  return evaluateAndroidHost({
    platform,
    arch: options.arch ?? process.arch,
    cpuModel: cpus[0]?.model ?? null,
    cpuCount: cpus.length,
    totalBytes: totals.totalBytes,
    availableBytes: totals.availableBytes,
    diskPath,
    freeBytes: diskPath === null ? null : freeBytes(diskPath),
    windows,
    systeminfo,
    kvm,
    macHvSupport,
    accel,
    now
  })
}

/** AVD home resolution: ANDROID_AVD_HOME, ANDROID_USER_HOME/avd, else ~/.android/avd. */
export function resolveAvdRoot(input: {
  readonly env: NodeJS.ProcessEnv
  readonly userHome?: string
}): string {
  const explicit = input.env.ANDROID_AVD_HOME
  if (typeof explicit === 'string' && explicit.trim().length > 0) return explicit.trim()
  const userRoot = input.env.ANDROID_USER_HOME
  if (typeof userRoot === 'string' && userRoot.trim().length > 0) return join(userRoot.trim(), 'avd')
  return join(input.userHome ?? homedir(), '.android', 'avd')
}
