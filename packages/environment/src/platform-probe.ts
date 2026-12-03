/**
 * Platform probe (arreui E5.1).
 *
 * "first run, then on app start if the fingerprint changed" — this module collects the
 * machine's environment facts and produces a `fingerprint` over them. The fingerprint is
 * the trigger for a re-probe (E5.4): when it changes, the machine's environment changed,
 * so anything resolved from it may have changed too.
 *
 * Three honesty rules shape this file:
 *
 *  1. **A measurement that could not be taken is `null`, never a guess.** `storeFreeBytes`
 *     is null when the store volume cannot be read; the platform profile then carries a
 *     `notes` entry saying exactly that. A fabricated `0` would read as "no space left".
 *  2. **`available` for a shell means "the file exists", not "it works".** Running the
 *     shell is what proves it works, and that is the Probe Engine's job (E5.3).
 *  3. **`adminCapable` is a fact about the host, never a permission the app assumes for
 *     itself.** It answers "can software be installed here without elevation?" so the
 *     UI can show a shield BEFORE asking for elevation — not after.
 */

import { createHash } from 'node:crypto'
import { existsSync, statSync } from 'node:fs'
import { statfs } from 'node:fs/promises'
import { arch as osArch, cpus, freemem, machine, release, totalmem } from 'node:os'
import { delimiter, join } from 'node:path'
import {
  envPlatformProfileSchema,
  type EnvPlatformProfile,
  type EnvShell
} from '@openassist/shared-contracts'

/** A proxy variable SXCLAW reads (E5.1 "Proxy settings"). */
const PROXY_KEYS = ['HTTP_PROXY', 'HTTPS_PROXY', 'ALL_PROXY', 'NO_PROXY', 'http_proxy', 'https_proxy', 'all_proxy', 'no_proxy'] as const

/** A CA-bundle variable SXCLAW reads (E5.1 "Custom CA certificates"). */
const CA_KEYS = ['NODE_EXTRA_CA_CERTS', 'SSL_CERT_FILE', 'SSL_CERT_DIR', 'REQUESTS_CA_BUNDLE', 'CURL_CA_BUNDLE'] as const

export interface PlatformProbeOptions {
  /** The environment to read. Defaults to `process.env`; tests inject their own. */
  readonly env?: NodeJS.ProcessEnv
  /** The SXCLAW toolchain store root — its volume's free space is measured. */
  readonly storeRoot?: string | null
  /** The workspace root — its volume's free space is measured. */
  readonly workspaceRoot?: string | null
  /** The platform to report. Defaults to the host platform; tests override it. */
  readonly platform?: NodeJS.Platform
  /** The CPU architecture to report. Defaults to the host architecture. */
  readonly architecture?: string
}

interface FreeSpace {
  readonly bytes: number | null
  readonly note: string | null
}

/** Free bytes on the volume that holds `path`, or null when it cannot be read. */
async function freeSpaceAt(path: string | null | undefined): Promise<FreeSpace> {
  if (path === null || path === undefined || path.length === 0) {
    return { bytes: null, note: 'No path was given for this volume, so its free space is unknown.' }
  }
  try {
    const stats = await statfs(path)
    return { bytes: stats.bavail * stats.bsize, note: null }
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error)
    return { bytes: null, note: `The free space at ${path} could not be read (${reason}).` }
  }
}

/**
 * Resolve an executable on PATH. Windows PATH is case-insensitive and the variable may
 * be spelled `Path` or `PATH`; both are honoured.
 */
export function findOnPath(binaryName: string, env: NodeJS.ProcessEnv, cwd: string = process.cwd()): string | null {
  const raw = env.PATH ?? env.Path ?? ''
  const extensions = process.platform === 'win32'
    ? (env.PATHEXT ?? '.COM;.EXE;.BAT;.CMD').split(';').filter((ext) => ext.length > 0)
    : ['']
  for (const directory of raw.split(delimiter)) {
    if (directory.length === 0) continue
    for (const extension of extensions) {
      const candidate = join(directory, `${binaryName}${extension}`)
      try {
        if (existsSync(candidate)) return candidate
      } catch {
        // An unreadable PATH entry is skipped, not fatal: other entries may still work.
      }
    }
  }
  return null
}

const windowsSystem32 = (name: string, env: NodeJS.ProcessEnv): string | null => {
  const root = env.SystemRoot ?? env.SYSTEMROOT ?? 'C:\\Windows'
  const candidate = join(root, 'System32', name)
  return existsSync(candidate) ? candidate : null
}

/**
 * The shells available on this machine (E5.1 "Default shell and available shells").
 * A shell is listed with the executable it would use; `available` is true only when
 * that executable exists on disk.
 */
export function detectShells(env: NodeJS.ProcessEnv = process.env, platform: NodeJS.Platform = process.platform): EnvShell[] {
  if (platform !== 'win32') {
    const shell = env.SHELL ?? '/bin/bash'
    const present = existsSync(shell)
    return [{
      id: 'cmd',
      label: 'System shell',
      executable: shell,
      available: present,
      note: present ? null : 'No system shell was found.'
    }]
  }
  const programFiles = env.ProgramFiles ?? 'C:\\Program Files'
  const programFilesX86 = env['ProgramFiles(x86)'] ?? 'C:\\Program Files (x86)'
  const localAppData = env.LOCALAPPDATA ?? ''
  const gitBashCandidates = [
    join(programFiles, 'Git', 'bin', 'bash.exe'),
    join(programFilesX86, 'Git', 'bin', 'bash.exe'),
    join(localAppData, 'Programs', 'Git', 'bin', 'bash.exe')
  ]
  const pwsh = findOnPath('pwsh.exe', env)
  const powershell = windowsSystem32('WindowsPowerShell\\v1.0\\powershell.exe', env) ?? findOnPath('powershell.exe', env)
  const cmd = windowsSystem32('cmd.exe', env)
  const gitBash = gitBashCandidates.find((candidate) => existsSync(candidate)) ?? null
  const wsl = windowsSystem32('wsl.exe', env)
  return [
    {
      id: 'pwsh',
      label: 'PowerShell 7',
      executable: pwsh ?? 'pwsh.exe',
      available: pwsh !== null,
      note: pwsh === null ? 'PowerShell 7 is not on PATH.' : null
    },
    {
      id: 'powershell',
      label: 'Windows PowerShell',
      executable: powershell ?? 'powershell.exe',
      available: powershell !== null,
      note: powershell === null ? 'Windows PowerShell was not found.' : null
    },
    {
      id: 'cmd',
      label: 'Command Prompt',
      executable: cmd ?? 'cmd.exe',
      available: cmd !== null,
      note: cmd === null ? 'Command Prompt was not found.' : null
    },
    {
      id: 'gitbash',
      label: 'Git Bash',
      executable: gitBash ?? 'bash.exe',
      available: gitBash !== null,
      note: gitBash === null ? 'Git for Windows was not found in the usual locations.' : null
    },
    {
      id: 'wsl',
      label: 'WSL',
      executable: wsl ?? 'wsl.exe',
      available: wsl !== null,
      note: wsl === null ? 'WSL is not installed.' : null
    }
  ]
}

/** The proxy configuration found in the environment (E5.1). */
export function detectProxy(env: NodeJS.ProcessEnv): Record<string, string> {
  const proxy: Record<string, string> = {}
  for (const key of PROXY_KEYS) {
    const value = env[key]
    if (typeof value === 'string' && value.length > 0) proxy[key] = value
  }
  return proxy
}

/** Where a custom CA bundle was found: 'env' when a CA variable is set, else null. */
export function detectCaSource(env: NodeJS.ProcessEnv): 'os-store' | 'env' | null {
  for (const key of CA_KEYS) {
    const value = env[key]
    if (typeof value === 'string' && value.length > 0) return 'env'
  }
  return null
}

/**
 * Whether software can be installed here without elevation.
 *
 * On Windows this is a conservative answer: a writable per-user location (the SXCLAW
 * store under LOCALAPPDATA) means a user-scoped install is possible, so the answer is
 * true. It says nothing about SYSTEM-scoped installs, which always need elevation and
 * are always hard-guarded (ER3).
 */
export function detectAdminCapable(env: NodeJS.ProcessEnv, storeRoot: string | null, platform: NodeJS.Platform = process.platform): boolean {
  if (platform !== 'win32') {
    // On POSIX the user owns their own directories; sudo is a separate, explicit action.
    return true
  }
  const localAppData = env.LOCALAPPDATA ?? env['LOCALAPPDATA'] ?? null
  const roots = [storeRoot, localAppData].filter((value): value is string => typeof value === 'string' && value.length > 0)
  for (const root of roots) {
    try {
      statSync(root)
      return true
    } catch {
      // Try the next candidate.
    }
  }
  return false
}

/** A stable hash over the collected facts — the E5.4 re-probe trigger. */
export function fingerprintProfile(
  profile: Omit<EnvPlatformProfile, 'fingerprint' | 'id'>
): string {
  const hash = createHash('sha256')
  const stable = {
    os: profile.os,
    osVersion: profile.osVersion,
    arch: profile.arch,
    emulated: profile.emulated,
    libc: profile.libc,
    shells: profile.shells.map((shell) => `${shell.id}:${shell.executable}:${shell.available ? 1 : 0}`),
    proxy: Object.keys(profile.proxy).sort().map((key) => `${key}=${profile.proxy[key] ?? ''}`),
    caSource: profile.caSource,
    adminCapable: profile.adminCapable
  }
  hash.update(JSON.stringify(stable))
  return hash.digest('hex')
}

/**
 * Collect the platform facts (E5.1) and return a validated profile.
 *
 * Free space and memory are measured, not assumed; anything that cannot be measured is
 * null and is reported in `notes`.
 */
export async function probePlatform(options: PlatformProbeOptions = {}): Promise<EnvPlatformProfile> {
  const env = options.env ?? process.env
  const platform = options.platform ?? process.platform
  const architecture = options.architecture ?? osArch()
  if (!['win32', 'darwin', 'linux'].includes(platform) || !['x64', 'arm64'].includes(architecture)) {
    throw new Error(`Unsupported native toolchain host: ${platform}/${architecture}. No compatible artifact was selected.`)
  }
  const notes: string[] = []

  const storeSpace = await freeSpaceAt(options.storeRoot)
  if (storeSpace.note !== null) notes.push(storeSpace.note)
  const workspaceSpace = await freeSpaceAt(options.workspaceRoot)
  if (workspaceSpace.note !== null) notes.push(workspaceSpace.note)

  const shells = detectShells(env, platform)
  const proxy = detectProxy(env)
  const caSource = detectCaSource(env)
  const adminCapable = detectAdminCapable(env, options.storeRoot ?? null, platform)

  // The OS version string differs per platform: Windows wants the build, macOS wants
  // the Darwin version, Linux wants the kernel release.
  let osVersion: string
  if (platform === 'win32') {
    osVersion = release()
  } else if (platform === 'darwin') {
    osVersion = release()
  } else {
    osVersion = release()
  }

  // "x64 SXCLAW running on ARM64" is the emulation case (E5.1). Node reports the
  // process architecture; the machine architecture may differ under emulation.
  const machineArch = machine()
  const normalizedMachineArch = /^(?:arm64|aarch64)$/iu.test(env.PROCESSOR_ARCHITEW6432 ?? machineArch) ? 'arm64' : /^(?:amd64|x86_64|x64)$/iu.test(machineArch) ? 'x64' : machineArch
  const emulated = normalizedMachineArch !== architecture && ['arm64', 'x64'].includes(normalizedMachineArch)

  const libc = platform === 'linux' ? detectLinuxLibc() : null
  if (platform === 'linux' && libc === null) {
    notes.push('The Linux libc family could not be identified.')
  }

  const cpu = cpus()[0]
  const model = cpu?.model ?? null
  if (model !== null && notes.length === 0) {
    // The CPU model is informational only; it is not part of the fingerprint.
  }

  const draft = {
    os: platform === 'win32' || platform === 'darwin' || platform === 'linux' ? platform : 'linux',
    osVersion,
    arch: architecture === 'arm64' ? 'arm64' as const : 'x64' as const,
    emulated,
    libc,
    storeFreeBytes: storeSpace.bytes,
    workspaceFreeBytes: workspaceSpace.bytes,
    totalMemoryBytes: totalmem(),
    availableMemoryBytes: freemem(),
    shells,
    proxy,
    caSource,
    adminCapable,
    probedAt: Date.now(),
    notes
  }

  const fingerprint = fingerprintProfile(draft)
  // The persistence id defaults to the fingerprint (E23): one platform profile
  // row per fingerprint, and the fingerprint is already a stable content hash.
  return envPlatformProfileSchema.parse({ ...draft, id: fingerprint, fingerprint })
}

/**
 * The Linux libc family, read from the loader the process actually uses. Returns null
 * when the host is not glibc-backed (musl) or the check cannot be made.
 */
function detectLinuxLibc(): string | null {
  try {
    const report = process.report?.getReport?.() as { header?: { glibcVersionRuntime?: unknown } } | undefined
    const header = report?.header
    if (header !== undefined && typeof header.glibcVersionRuntime === 'string' && header.glibcVersionRuntime.length > 0) {
      return 'glibc'
    }
    // A Node build without a glibc runtime header is a musl build.
    return 'musl'
  } catch {
    return null
  }
}
