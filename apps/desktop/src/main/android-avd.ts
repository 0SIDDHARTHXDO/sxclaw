/**
 * Genuine AVD inventory and management (VAVD-001..006, A2/A4).
 *
 * AVDs are registered by `avdmanager` in the user's AVD home; this module reads
 * that registration from disk, parses the official CLI listings, and creates or
 * deletes devices ONLY through `avdmanager` (never by writing `.ini` files by
 * hand). A row exists because a real registration exists — there is no fake
 * device path in this file.
 *
 * System images come from the real SDK/repository listing, Pixel profiles from
 * `avdmanager list device`, and create/delete require explicit consent plus a
 * server-side re-validation of every id. Delete never touches the system image.
 */

import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { basename, join, relative } from 'node:path'
import { decodePropertiesValue } from './android-toolchain'
import { AndroidToolError, type EnvToolRunner } from './android-process'

export interface AndroidAvd {
  readonly name: string
  readonly path: string | null
  readonly target: string | null
  readonly basedOn: string | null
  readonly tag: string | null
  readonly abi: string | null
  readonly device: string | null
  /** Registered on disk (a real `<name>.ini` exists). */
  readonly registered: boolean
  /** Registered but its `.avd` directory is missing. */
  readonly broken: boolean
  readonly sizeBytes: number | null
}

export interface AndroidDeviceProfile {
  readonly id: string
  readonly name: string
  readonly oem: string | null
  readonly tag: string | null
  readonly pixel: boolean
}

export type AndroidImageKind = 'google_apis' | 'google_apis_playstore' | 'default' | 'other'
export type AndroidImageLicense = 'play' | 'sdk' | 'unknown'

export interface AndroidSystemImage {
  readonly id: string
  readonly api: string
  readonly tag: string
  readonly abi: string
  readonly kind: AndroidImageKind
  readonly installed: boolean
  readonly compatible: boolean
  readonly bytes: number | null
  readonly license: AndroidImageLicense
}

const IMAGE_ID = /^system-images;[A-Za-z0-9._-]+;[A-Za-z0-9._-]+;[A-Za-z0-9._-]+$/u
const AVD_NAME = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/u

export const isValidAvdName = (value: string): boolean => AVD_NAME.test(value)

/** `system-images;android-35;google_apis_playstore;x86_64` → parts, or null. */
export function parseSystemImageId(id: string): { api: string; tag: string; abi: string } | null {
  if (!IMAGE_ID.test(id)) return null
  const [, api, tag, abi] = id.split(';')
  if (api === undefined || tag === undefined || abi === undefined) return null
  return { api, tag, abi }
}

export function imageKind(tag: string): AndroidImageKind {
  if (/playstore/iu.test(tag)) return 'google_apis_playstore'
  if (/google_apis/iu.test(tag)) return 'google_apis'
  if (tag === 'default') return 'default'
  return 'other'
}

export function imageLicense(tag: string): AndroidImageLicense {
  const kind = imageKind(tag)
  if (kind === 'google_apis_playstore') return 'play'
  if (kind === 'google_apis' || kind === 'default') return 'sdk'
  return 'unknown'
}

/** x86_64 hosts run x86_64 images; ARM hosts run arm64-v8a. No emulated-ABI claim. */
export function imageCompatible(abi: string, hostArch: string): boolean {
  if (hostArch === 'x64' || hostArch === 'x86_64') return abi === 'x86_64'
  if (hostArch === 'arm64' || hostArch === 'aarch64') return abi === 'arm64-v8a'
  return false
}

/** Bounded recursive size of real AVD/image directories (no symlink following). */
export function directoryBytes(path: string, maxEntries = 20_000, maxDepth = 6): number | null {
  let total = 0
  let entries = 0
  const walk = (directory: string, depth: number): boolean => {
    let rows: import('node:fs').Dirent[]
    try {
      rows = readdirSync(directory, { withFileTypes: true })
    } catch {
      return false
    }
    for (const row of rows) {
      entries += 1
      if (entries > maxEntries) return false
      const child = join(directory, row.name)
      if (row.isSymbolicLink()) continue
      if (row.isDirectory()) {
        if (depth >= maxDepth || !walk(child, depth + 1)) return false
        continue
      }
      if (!row.isFile()) continue
      try {
        total += statSync(child).size
      } catch {
        // A vanished file is simply not counted.
      }
    }
    return true
  }
  if (!existsSync(path)) return null
  return walk(path, 0) ? total : null
}

/** Parse `avdmanager list avd` (the official CLI shape, tolerant of indentation). */
export function parseAvdmanagerListAvd(text: string): AndroidAvd[] {
  const rows: AndroidAvd[] = []
  let current: {
    name: string
    path: string | null
    target: string | null
    basedOn: string | null
    tag: string | null
    abi: string | null
    device: string | null
  } | null = null
  const flush = (): void => {
    if (current === null) return
    rows.push({
      ...current,
      registered: true,
      broken: current.path === null ? false : !existsSync(current.path),
      sizeBytes: current.path === null ? null : directoryBytes(current.path)
    })
    current = null
  }
  for (const raw of text.split(/\r?\n/u)) {
    const line = raw.trimEnd()
    if (line.trim().length === 0) continue
    const name = /^\s*Name:\s*(.+)$/u.exec(line)
    if (name?.[1] !== undefined) {
      flush()
      current = { name: name[1].trim(), path: null, target: null, basedOn: null, tag: null, abi: null, device: null }
      continue
    }
    if (current === null) continue
    const path = /^\s*Path:\s*(.+)$/u.exec(line)
    if (path?.[1] !== undefined) { current.path = path[1].trim(); continue }
    const target = /^\s*Target:\s*(.+)$/u.exec(line)
    if (target?.[1] !== undefined) { current.target = target[1].trim(); continue }
    const based = /^\s*Based on:\s*(.+)$/u.exec(line)
    if (based?.[1] !== undefined) {
      current.basedOn = based[1].trim()
      const pair = /Tag\/ABI:\s*([^/\s]+)\/(\S+)\s*$/u.exec(current.basedOn)
      if (pair?.[1] !== undefined) current.tag = pair[1]
      if (pair?.[2] !== undefined) current.abi = pair[2]
      continue
    }
    const device = /^\s*Device:\s*(.+)$/u.exec(line)
    if (device?.[1] !== undefined) {
      const value = device[1].trim()
      const id = /^([^(\s]+)\s*\(/u.exec(value)?.[1] ?? value
      current.device = id
    }
  }
  flush()
  return rows
}

/** Parse `avdmanager list device` (id/Name/OEM/Tag blocks). */
export function parseAvdmanagerListDevice(text: string): AndroidDeviceProfile[] {
  const profiles: AndroidDeviceProfile[] = []
  let current: { id: string; name: string; oem: string | null; tag: string | null } | null = null
  const flush = (): void => {
    if (current === null) return
    const pixel = /^pixel/iu.test(current.id) || /pixel/iu.test(current.name)
    profiles.push({ id: current.id, name: current.name, oem: current.oem, tag: current.tag, pixel })
    current = null
  }
  for (const raw of text.split(/\r?\n/u)) {
    const line = raw.trimEnd()
    const id = /^\s*id:\s*(?:\d+\s+or\s+)?"([^"]+)"/u.exec(line) ?? /^\s*id:\s*"([^"]+)"/u.exec(line)
    if (id?.[1] !== undefined) {
      flush()
      current = { id: id[1], name: id[1], oem: null, tag: null }
      continue
    }
    if (current === null) continue
    const name = /^\s*Name:\s*(.+)$/u.exec(line)
    if (name?.[1] !== undefined) { current.name = name[1].trim(); continue }
    const oem = /^\s*OEM\s*:\s*(.+)$/u.exec(line)
    if (oem?.[1] !== undefined) { current.oem = oem[1].trim(); continue }
    const tag = /^\s*Tag\s*:\s*(.+)$/u.exec(line)
    if (tag?.[1] !== undefined) current.tag = tag[1].trim()
  }
  flush()
  return profiles
}

/** Prefer real Pixel-class profiles, newest first; null when the CLI has none. */
export function choosePixelProfile(profiles: readonly AndroidDeviceProfile[]): AndroidDeviceProfile | null {
  const preferred = ['pixel_9', 'pixel_8', 'pixel_7', 'pixel_6', 'pixel_5', 'pixel_4', 'pixel_3a', 'pixel_2', 'pixel']
  for (const id of preferred) {
    const found = profiles.find((profile) => profile.id === id)
    if (found !== undefined) return found
  }
  return profiles.find((profile) => profile.pixel) ?? null
}

/** Build `system-images;...` options from installed layout + repository listing. */
export function systemImageOptions(input: {
  readonly sdkRoot: string | null
  readonly installed: readonly { api: string; tag: string; abi: string }[]
  readonly packageIds: readonly string[]
  readonly hostArch: string
}): AndroidSystemImage[] {
  const rows = new Map<string, AndroidSystemImage>()
  const add = (id: string, installed: boolean): void => {
    const parsed = parseSystemImageId(id)
    if (parsed === null || rows.has(id)) return
    const directory = input.sdkRoot === null
      ? null
      : join(input.sdkRoot, 'system-images', parsed.api, parsed.tag, parsed.abi)
    rows.set(id, {
      id,
      api: parsed.api,
      tag: parsed.tag,
      abi: parsed.abi,
      kind: imageKind(parsed.tag),
      installed,
      compatible: imageCompatible(parsed.abi, input.hostArch),
      bytes: directory === null ? null : directoryBytes(directory),
      license: imageLicense(parsed.tag)
    })
  }
  for (const image of input.installed) {
    add(`system-images;${image.api};${image.tag};${image.abi}`, true)
  }
  for (const id of input.packageIds) if (id.startsWith('system-images;')) add(id, false)
  return [...rows.values()].sort((left, right) => {
    if (left.installed !== right.installed) return left.installed ? -1 : 1
    if (left.compatible !== right.compatible) return left.compatible ? -1 : 1
    return right.api.localeCompare(left.api, undefined, { numeric: true }) || left.tag.localeCompare(right.tag) || left.abi.localeCompare(right.abi)
  })
}

interface RegisteredAvd {
  readonly name: string
  readonly path: string | null
  readonly target: string | null
  readonly tag: string | null
  readonly abi: string | null
  readonly device: string | null
}

const property = (text: string, key: string): string | null => {
  const escaped = key.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&')
  const match = new RegExp(`^\\s*${escaped}\\s*=\\s*(.+)$`, 'imu').exec(text)
  return match?.[1] === undefined ? null : decodePropertiesValue(match[1])
}

/** Real on-disk AVD registration: `<avdHome>/<name>.ini` plus `.avd/config.ini`. */
export function listRegisteredAvds(avdRoot: string): RegisteredAvd[] {
  let entries: import('node:fs').Dirent[]
  try {
    entries = readdirSync(avdRoot, { withFileTypes: true })
  } catch {
    return []
  }
  const rows: RegisteredAvd[] = []
  for (const entry of entries) {
    if (!entry.isFile() || !entry.name.toLowerCase().endsWith('.ini')) continue
    if (entry.name.toLowerCase().endsWith('.ini.bak')) continue
    const name = basename(entry.name, '.ini')
    if (!isValidAvdName(name)) continue
    let text = ''
    try {
      text = readFileSync(join(avdRoot, entry.name), 'utf8')
    } catch {
      continue
    }
    const path = property(text, 'path')
    const target = property(text, 'target')
    let config = ''
    try {
      // avdmanager -p can place device data on another drive. The registration
      // owns that location; a same-named default directory may be stale.
      config = readFileSync(join(path ?? join(avdRoot, `${name}.avd`), 'config.ini'), 'utf8')
    } catch {
      // A registration without config.ini is still a real (broken) row.
    }
    rows.push({
      name,
      path,
      target,
      tag: config.length === 0 ? null : property(config, 'tag.id'),
      abi: config.length === 0 ? null : property(config, 'abi.type'),
      device: config.length === 0 ? null : property(config, 'hw.device.name')
    })
  }
  return rows
}

export interface AndroidAvdServiceOptions {
  readonly avdmanagerPath: string | null
  readonly sdkRoot: string | null
  readonly avdRoot: string
  readonly hostArch: string
  readonly run: EnvToolRunner
  readonly environment: NodeJS.ProcessEnv
  readonly freeBytes: () => number | null
}

export interface AndroidAvdList {
  readonly avds: readonly AndroidAvd[]
  readonly toolAvailable: boolean
  /** The CLI failure text when it could not list, so the UI can explain it. */
  readonly warning: string | null
}

const MAX_CREATE_AVD = 32

export class AndroidAvdService {
  readonly #options: AndroidAvdServiceOptions

  constructor(options: AndroidAvdServiceOptions) {
    this.#options = options
  }

  get avdmanagerAvailable(): boolean {
    return this.#options.avdmanagerPath !== null
  }

  #requireAvdmanager(): string {
    if (this.#options.avdmanagerPath === null) {
      throw new AndroidToolError(
        'E-AVD-TOOL-MISSING',
        'Android command-line tools (avdmanager) are not installed. Install cmdline-tools and set ANDROID_HOME; SXCLAW never downloads them.'
      )
    }
    return this.#options.avdmanagerPath
  }

  async list(): Promise<AndroidAvdList> {
    const registered = listRegisteredAvds(this.#options.avdRoot)
    let cliRows: AndroidAvd[] = []
    let warning: string | null = null
    if (this.#options.avdmanagerPath !== null) {
      const result = await this.#options.run(this.#options.avdmanagerPath, ['list', 'avd'], 30_000, this.#options.environment)
      if (result.exitCode === 0) {
        cliRows = parseAvdmanagerListAvd(`${result.stdout}\n${result.stderr}`)
      } else {
        warning = `avdmanager list avd failed (${result.exitCode ?? 'no exit'}): ${(result.stderr || result.stdout).trim().slice(-1_200)}`
      }
    }
    const byName = new Map<string, AndroidAvd>()
    const diskByName = new Map(registered.map((row) => [row.name, row]))
    for (const row of cliRows) {
      const disk = diskByName.get(row.name)
      byName.set(row.name, {
        ...row,
        path: row.path ?? disk?.path ?? null,
        tag: row.tag ?? disk?.tag ?? null,
        abi: row.abi ?? disk?.abi ?? null,
        device: row.device ?? disk?.device ?? null
      })
    }
    for (const row of registered) {
      if (byName.has(row.name)) continue
      byName.set(row.name, {
        name: row.name,
        path: row.path,
        target: row.target,
        basedOn: null,
        tag: row.tag,
        abi: row.abi,
        device: row.device,
        registered: true,
        broken: row.path === null ? false : !existsSync(row.path),
        sizeBytes: row.path === null ? null : directoryBytes(row.path)
      })
    }
    return {
      avds: [...byName.values()].sort((left, right) => left.name.localeCompare(right.name)),
      toolAvailable: this.#options.avdmanagerPath !== null,
      warning
    }
  }

  async deviceProfiles(): Promise<AndroidDeviceProfile[]> {
    const result = await this.#options.run(this.#requireAvdmanager(), ['list', 'device'], 30_000, this.#options.environment)
    if (result.exitCode !== 0) {
      throw new AndroidToolError('E-AVD-PROFILES', `avdmanager list device failed (${result.exitCode ?? 'no exit'}). ${(result.stderr || result.stdout).trim().slice(-1_200)}`.trim())
    }
    return parseAvdmanagerListDevice(`${result.stdout}\n${result.stderr}`)
  }

  async images(packageIds: readonly string[], installedImages: readonly { api: string; tag: string; abi: string }[]): Promise<AndroidSystemImage[]> {
    return systemImageOptions({
      sdkRoot: this.#options.sdkRoot,
      installed: installedImages,
      packageIds,
      hostArch: this.#options.hostArch
    })
  }

  /**
   * Create one AVD through the official CLI. Every id is re-validated against
   * the live tool output; the caller's approval is checked here as well as in
   * the IPC schema, so no code path can create a device without consent.
   */
  async create(input: {
    readonly name: string
    readonly imageId: string
    readonly deviceId: string
    readonly approved: boolean
  }): Promise<AndroidAvd> {
    if (input.approved !== true) {
      throw new AndroidToolError('E-AVD-CONSENT', 'No AVD was created because the review was not explicitly approved.')
    }
    const sdkmanager = this.#requireAvdmanager()
    if (!isValidAvdName(input.name)) {
      throw new AndroidToolError('E-AVD-NAME', 'The AVD name must be 1–64 characters from A–Z, a–z, 0–9, dot, dash or underscore.')
    }
    const image = parseSystemImageId(input.imageId)
    if (image === null) throw new AndroidToolError('E-AVD-IMAGE', 'Select a real system image from the SDK repository.')
    const directory = this.#options.sdkRoot === null ? null : join(this.#options.sdkRoot, 'system-images', image.api, image.tag, image.abi)
    if (directory === null || !existsSync(directory)) {
      throw new AndroidToolError('E-AVD-IMAGE-MISSING', 'That system image is not installed. Install its exact package with the SDK manager first.')
    }
    const existing = await this.list()
    if (existing.avds.some((avd) => avd.name === input.name)) {
      throw new AndroidToolError('E-AVD-EXISTS', `An AVD named "${input.name}" is already registered. Choose another name.`)
    }
    const profiles = await this.deviceProfiles()
    if (!profiles.some((profile) => profile.id === input.deviceId)) {
      throw new AndroidToolError('E-AVD-PROFILE-MISSING', 'That hardware profile is not offered by this avdmanager. Refresh the device list and choose a real profile.')
    }
    const imageBytes = directoryBytes(directory) ?? 0
    const free = this.#options.freeBytes()
    if (free !== null && free < imageBytes + 2 * 1024 ** 3) {
      throw new AndroidToolError(
        'E-AVD-DISK',
        `Not enough free disk for the AVD: ${(free / 1024 ** 3).toFixed(1)} GiB free, and the installed image needs ${(imageBytes / 1024 ** 3).toFixed(1)} GiB plus data.`
      )
    }
    if (existing.avds.length >= MAX_CREATE_AVD) {
      throw new AndroidToolError('E-AVD-LIMIT', `This manager will not create more than ${MAX_CREATE_AVD} AVDs. Remove an unused one first.`)
    }
    const result = await this.#options.run(
      sdkmanager,
      ['create', 'avd', '-n', input.name, '-k', input.imageId, '-d', input.deviceId],
      180_000,
      this.#options.environment
    )
    if (result.exitCode !== 0) {
      const detail = (result.stderr || result.stdout).trim().slice(-1_500)
      throw new AndroidToolError(
        'E-AVD-CREATE',
        `avdmanager create avd failed (${result.exitCode ?? 'no exit'}). ${detail}${/licen[cs]e/iu.test(detail) ? '\nAccept the Android SDK licences with "sdkmanager --licenses" in a terminal, then retry.' : ''}`.trim()
      )
    }
    const after = await this.list()
    const created = after.avds.find((avd) => avd.name === input.name)
    if (created === undefined) {
      throw new AndroidToolError('E-AVD-NOT-REGISTERED', 'avdmanager reported success but the AVD is not registered on disk. It was not added to the device list.')
    }
    return created
  }

  /** Delete one registered AVD. Refuses a running device and never touches images. */
  async remove(input: {
    readonly name: string
    readonly confirmed: boolean
    readonly running: boolean
  }): Promise<{ name: string; removed: boolean }> {
    if (input.confirmed !== true) {
      throw new AndroidToolError('E-AVD-DELETE-CONSENT', 'The AVD was not deleted because deletion was not confirmed.')
    }
    if (input.running) {
      throw new AndroidToolError('E-AVD-RUNNING', 'Stop the emulator before deleting its AVD.')
    }
    if (!isValidAvdName(input.name)) throw new AndroidToolError('E-AVD-NAME', 'The AVD name is invalid.')
    const list = await this.list()
    if (!list.avds.some((avd) => avd.name === input.name)) {
      throw new AndroidToolError('E-AVD-UNKNOWN', `No AVD named "${input.name}" is registered.`)
    }
    const result = await this.#options.run(this.#requireAvdmanager(), ['delete', 'avd', '-n', input.name], 60_000, this.#options.environment)
    if (result.exitCode !== 0) {
      throw new AndroidToolError('E-AVD-DELETE', `avdmanager delete avd failed (${result.exitCode ?? 'no exit'}). ${(result.stderr || result.stdout).trim().slice(-1_200)}`.trim())
    }
    const after = await this.list()
    return { name: input.name, removed: !after.avds.some((avd) => avd.name === input.name) }
  }

  /** Real disk accounting for the AVD home; never includes the system image. */
  diskUsage(avds: readonly AndroidAvd[]): { totalBytes: number; freeBytes: number | null; avdRoot: string } {
    const totalBytes = avds.reduce((sum, avd) => sum + (avd.sizeBytes ?? 0), 0)
    return { totalBytes, freeBytes: this.#options.freeBytes(), avdRoot: this.#options.avdRoot }
  }
}

/** A workspace-relative view of an AVD directory for diagnostics only. */
export function avdRelativeTo(root: string, path: string): string {
  return relative(root, path).replaceAll('\\', '/')
}
