/**
 * ADB device service (AND-014..020).
 *
 * Real `adb` commands only: devices, install, launch, logcat snapshot. The adb
 * path and runner are injected, every argument is validated, output is bounded
 * and every call has a timeout. Physical devices remain first-class: this does
 * not depend on an emulator.
 */

import { existsSync, statSync } from 'node:fs'
import { AndroidToolError, outputTail, type ToolRunner } from './android-process'

export type AndroidDeviceState = 'device' | 'offline' | 'unauthorized' | 'bootloader' | 'recovery' | 'sideload' | 'unknown'

export interface AndroidDevice {
  readonly serial: string
  readonly state: AndroidDeviceState
  readonly product: string | null
  readonly model: string | null
  readonly device: string | null
  readonly transportId: string | null
}

const DEVICE_STATES: ReadonlySet<AndroidDeviceState> = new Set(['device', 'offline', 'unauthorized', 'bootloader', 'recovery', 'sideload'])

/** `adb devices -l` output → devices; daemon noise and headers are ignored. */
export function parseAdbDevices(text: string): AndroidDevice[] {
  const devices: AndroidDevice[] = []
  for (const raw of text.split(/\r?\n/u)) {
    const line = raw.trim()
    if (line.length === 0) continue
    if (/^List of devices attached/iu.test(line)) continue
    if (/^\* daemon/iu.test(line)) continue
    if (/^(adb|error|warning):/iu.test(line)) continue
    const parts = line.split(/\s+/u)
    const serial = parts[0] ?? ''
    if (!/^[A-Za-z0-9._:-]{1,64}$/u.test(serial)) continue
    const rawState = (parts[1] ?? '').toLowerCase()
    // A row whose second field is not a real adb state is noise, not a device.
    if (!DEVICE_STATES.has(rawState as AndroidDeviceState)) continue
    const state = rawState as AndroidDeviceState
    let product: string | null = null
    let model: string | null = null
    let device: string | null = null
    let transportId: string | null = null
    for (const part of parts.slice(2)) {
      const separator = part.indexOf(':')
      if (separator <= 0) continue
      const key = part.slice(0, separator)
      const value = part.slice(separator + 1)
      if (key === 'product') product = value
      else if (key === 'model') model = value
      else if (key === 'device') device = value
      else if (key === 'transport_id') transportId = value
    }
    devices.push({ serial, state, product, model, device, transportId })
  }
  return devices
}

export const isValidSerial = (value: string): boolean => /^[A-Za-z0-9._:-]{1,64}$/u.test(value)
export const isValidPackageName = (value: string): boolean =>
  /^[A-Za-z][A-Za-z0-9_]*(\.[A-Za-z][A-Za-z0-9_]*)+$/u.test(value) && value.length <= 255
/** A launcher activity name (relative `.Main` or fully qualified). */
export const isValidActivity = (value: string): boolean =>
  /^\.?[A-Za-z0-9_$]+(\.[A-Za-z0-9_$]+)*$/u.test(value) && value.length <= 255

export interface AndroidDeviceServiceOptions {
  readonly adbPath: string | null
  readonly run: ToolRunner
  readonly now?: () => number
}

export class AndroidDeviceService {
  readonly #adbPath: string | null
  readonly #run: ToolRunner

  constructor(options: AndroidDeviceServiceOptions) {
    this.#adbPath = options.adbPath
    this.#run = options.run
  }

  get adbAvailable(): boolean {
    return this.#adbPath !== null
  }

  #requireAdb(): string {
    if (this.#adbPath === null) {
      throw new AndroidToolError(
        'E-ANDROID-ADB-MISSING',
        'adb was not found. Install Android SDK platform-tools (sdkmanager "platform-tools") or put adb on PATH.'
      )
    }
    return this.#adbPath
  }

  #serial(value: string): string {
    if (!isValidSerial(value)) throw new AndroidToolError('E-ANDROID-SERIAL', 'The device serial is not a valid adb serial.')
    return value
  }

  async listDevices(): Promise<AndroidDevice[]> {
    const adb = this.#requireAdb()
    const result = await this.#run(adb, ['devices', '-l'], 20_000)
    if (result.exitCode !== 0) {
      throw new AndroidToolError('E-ANDROID-ADB', `adb devices failed (${result.exitCode ?? 'no exit'}). ${outputTail(result)}`.trim())
    }
    return parseAdbDevices(result.stdout)
  }

  async requireOnline(serial: string, minSdk: number | null = null): Promise<void> {
    const adb = this.#requireAdb()
    this.#serial(serial)
    const device = (await this.listDevices()).find((entry) => entry.serial === serial)
    if (device?.state !== 'device') throw new AndroidToolError('E-ANDROID-DEVICE', `Selected device is ${device?.state ?? 'disconnected'}; choose an online, authorized device explicitly.`)
    if (serial.startsWith('emulator-')) {
      const boot = await this.#run(adb, ['-s', serial, 'shell', 'getprop', 'sys.boot_completed'], 10_000)
      if (boot.exitCode !== 0 || boot.stdout.trim() !== '1') throw new AndroidToolError('E-ANDROID-BOOT', 'The emulator has not reported completed Android boot.')
    }
    if (minSdk !== null) {
      const api = await this.#run(adb, ['-s', serial, 'shell', 'getprop', 'ro.build.version.sdk'], 10_000)
      if (api.exitCode !== 0 || !/^\d+$/u.test(api.stdout.trim()) || Number(api.stdout.trim()) < minSdk) throw new AndroidToolError('E-ANDROID-DEVICE-API', 'The selected device API could not be verified as compatible with this APK.')
    }
  }

  async requirePackageAbsent(serial: string, packageName: string): Promise<void> {
    const adb = this.#requireAdb()
    this.#serial(serial)
    if (!isValidPackageName(packageName)) throw new AndroidToolError('E-ANDROID-PACKAGE', 'The inspected APK package name is invalid.')
    const result = await this.#run(adb, ['-s', serial, 'shell', 'pm', 'path', packageName], 20_000)
    if (/^package:/mu.test(result.stdout)) throw new AndroidToolError('E-ANDROID-PACKAGE-EXISTS', 'This package is already installed on the selected device. Replacement is not authorized; existing app data was preserved.')
    if (result.exitCode !== 0 || result.stdout.trim() || result.stderr.trim()) throw new AndroidToolError('E-ANDROID-PACKAGE-CHECK', 'Could not establish that the package is absent. Nothing was installed.')
  }

  async installApk(serial: string, apkAbsolute: string, packageName?: string): Promise<string> {
    const adb = this.#requireAdb()
    this.#serial(serial)
    if (!existsSync(apkAbsolute) || !statSync(apkAbsolute).isFile()) {
      throw new AndroidToolError('E-ANDROID-APK', 'The APK to install does not exist.')
    }
    if (packageName !== undefined) await this.requirePackageAbsent(serial, packageName)
    // Never replace an installed package implicitly, even if it appears after the preflight check.
    const result = await this.#run(adb, ['-s', serial, 'install', apkAbsolute], 180_000)
    const combined = `${result.stdout}\n${result.stderr}`
    if (result.exitCode !== 0 || /Failure\b/iu.test(combined)) {
      throw new AndroidToolError(
        'E-ANDROID-INSTALL',
        `adb install failed (${result.exitCode ?? 'no exit'}). ${outputTail(result)}`.trim()
      )
    }
    return result.stdout.slice(-8_000)
  }

  async launch(serial: string, packageName: string, activity: string | null): Promise<string> {
    const adb = this.#requireAdb()
    this.#serial(serial)
    if (!isValidPackageName(packageName)) {
      throw new AndroidToolError('E-ANDROID-PACKAGE', 'The application id is not a valid Android package name.')
    }
    const args = activity !== null && isValidActivity(activity)
      ? ['-s', serial, 'shell', 'am', 'start', '-n', `${packageName}/${activity}`]
      : ['-s', serial, 'shell', 'monkey', '-p', packageName, '-c', 'android.intent.category.LAUNCHER', '1']
    const result = await this.#run(adb, args, 30_000)
    const combined = `${result.stdout}\n${result.stderr}`
    if (result.exitCode !== 0 || /Error|Exception|No activities found/iu.test(combined)) {
      throw new AndroidToolError('E-ANDROID-LAUNCH', `The app could not be launched. ${outputTail(result)}`.trim())
    }
    return result.stdout.slice(-8_000)
  }

  /** Bounded logcat snapshot (`-d`), newest <lines> entries. */
  async logcat(serial: string, lines = 200): Promise<string> {
    const adb = this.#requireAdb()
    this.#serial(serial)
    const count = Math.min(5_000, Math.max(20, Math.trunc(Number.isFinite(lines) ? lines : 200)))
    const result = await this.#run(adb, ['-s', serial, 'logcat', '-d', '-t', String(count)], 30_000)
    if (result.exitCode !== 0) {
      throw new AndroidToolError('E-ANDROID-LOGCAT', `adb logcat failed (${result.exitCode ?? 'no exit'}). ${outputTail(result)}`.trim())
    }
    return result.stdout.slice(-200_000)
  }
}
