/**
 * ADB device service (AND-014..020).
 *
 * Real `adb` commands only: devices, install, launch, logcat snapshot. The adb
 * path and runner are injected, every argument is validated, output is bounded
 * and every call has a timeout. Physical devices remain first-class: this does
 * not depend on an emulator.
 */

import { discoverLegacyTests } from './android-legacy-tests'
import { androidTestClassSchema } from '@openassist/shared-contracts'
import { existsSync, statSync } from 'node:fs'
import { AndroidToolError, outputTail, type ToolRunner } from './android-process'

function matchingRunner(listing:string,pkg:string):string {
  const runners = listing.split('\n').flatMap(line => {
    const match = /^instrumentation:([A-Za-z0-9_.]+)\/([A-Za-z_][\w]*(?:\.[A-Za-z_]\w*)+)\s+\(target=([A-Za-z0-9_.]+)\)$/.exec(line.trim())
    return match && match[1] === pkg + '.test' && match[3] === pkg ? [match[1] + '/' + match[2]] : []
  })
  if (runners.length !== 1) throw new AndroidToolError('E-ANDROID-RUNNER', 'Install the matching androidTest APK (' + pkg + '.test) on this device with exactly one instrumentation runner targeting ' + pkg + '.')
  return runners[0]!
}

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

  async testPair(
    input: import('@openassist/shared-contracts').AndroidPairInput,
    verify: () => void,
    approve: (targets: readonly {serial:string;runner:string}[]) => Promise<boolean>
  ): Promise<import('@openassist/shared-contracts').AndroidPairReport[]> {
    const adb = this.#requireAdb()
    const {serial,comparison,packageName:pkg,testClass} = input
    if (!isValidPackageName(pkg) || serial===comparison || ![serial,comparison].every(id=>/^emulator-\d{4,5}$/u.test(id))
        || (testClass !== undefined && !androidTestClassSchema.safeParse(testClass).success))
      throw new AndroidToolError('E-ANDROID-DEVICE','Choose two different emulators and a valid debug app.')
    const check = async (device:string) => {
      verify()
      await this.requireOnline(device)
      verify()
      const info = await this.#run(adb,['-s',device,'shell','dumpsys','package',pkg],15_000)
      verify()
      if (info.exitCode!==0 || !info.stdout.includes('Package ['+pkg+']') || !/\b(?:flags|pkgFlags)=\[[^\]]*\bDEBUGGABLE\b/u.test(info.stdout))
        throw new AndroidToolError('E-ANDROID-DEBUGGABLE','Install this debug app on the selected emulator.')
      const result = await this.#run(adb,['-s',device,'shell','pm','list','instrumentation',pkg],15_000)
      verify()
      if (result.exitCode!==0) throw new AndroidToolError('E-ANDROID-RUNNER','Cannot list installed tests.')
      return matchingRunner(result.stdout,pkg)
    }
    const failure = (cause:unknown) => cause instanceof AndroidToolError ? cause.message.slice(0,1200) : 'Device check failed.'
    const targets = await Promise.all([serial,comparison].map(async device=>{
      try { return {serial:device,runner:await check(device)} }
      catch (error) { return {serial:device,reason:failure(error)} }
    }))
    verify()
    const ready = targets.flatMap(t=>t.runner ? [{serial:t.serial,runner:t.runner}] : [])
    if (ready.length && !await approve(ready)) throw new AndroidToolError('E-ANDROID-CANCEL','Device tests cancelled. Nothing was run.')
    verify()
    const reports = await Promise.all(targets.map(async target=>{
      const start = Date.now()
      const report = (passed:boolean, output:string) => ({
        serial:target.serial, passed, output:output.slice(0,6000), durationMs:Math.max(0,Date.now()-start)
      })
      if (!target.runner) return report(false,target.reason ?? 'No runner found.')
      try {
        if (await check(target.serial)!==target.runner)
          throw new AndroidToolError('E-ANDROID-RUNNER','The installed test runner changed. Review it again.')
        const output = await this.checkApp(target.serial,pkg,'instrumentation',async()=>verify(),async runner=>{
          if (runner !== target.runner) throw new AndroidToolError('E-ANDROID-RUNNER','Test runner changed.')
          return true
        },testClass)
        return report(true,output)
      } catch (error) { return report(false,failure(error)) }
    }))
    verify()
    return reports
  }

  async profile(request: import('@openassist/shared-contracts').AndroidProfileInput, verify: () => void) {
    const adb = this.#requireAdb()
    if (!isValidSerial(request.serial) || !isValidPackageName(request.packageName))
      throw new AndroidToolError('E-ANDROID-PACKAGE','Choose a debug package and an authorized device.')
    verify()
    await this.requireOnline(request.serial)
    const { sampleAndroidProcess } = await import('./android-profile')
    return sampleAndroidProcess(request,async (args,optional) => {
      verify()
      const result = await this.#run(adb,['-s',request.serial,'shell',...args],15_000)
      verify()
      if (result.exitCode === 0) return result.stdout.replace(/\r/g,'')
      if (optional) return ''
      throw new AndroidToolError('E-ANDROID-STATS','Could not measure this app. Check that the selected device is responsive.')
    })
  }

  async checkApp(
    serial: string, pkg: string, kind: 'performance' | 'instrumentation',
    assertCurrent: () => Promise<void>, approveRunner: (component: string) => Promise<boolean>,
    testClass?: string
  ): Promise<string> {
    if (testClass !== undefined && (kind !== 'instrumentation' || !androidTestClassSchema.safeParse(testClass).success)) {
      throw new AndroidToolError('E-ANDROID-TEST-CLASS', 'Enter a fully qualified test class such as com.example.checkout.CartTest.')
    }
    const adb = this.#requireAdb()
    this.#serial(serial)
    if (!isValidPackageName(pkg)) throw new AndroidToolError('E-ANDROID-PACKAGE', 'Invalid app identity.')
    const shell = async (args: string[], timeout = 20_000) => {
      await assertCurrent()
      const result = await this.#run(adb, ['-s', serial, 'shell', ...args], timeout)
      await assertCurrent()
      if (result.exitCode !== 0) throw new AndroidToolError('E-ANDROID-ADB',
        (result.exitCode === null ? 'Device check timed out or stopped. Check the device before retrying. ' : 'ADB check failed. ') + outputTail(result).slice(-500))
      return result.stdout.replace(/\r/g, '')
    }
    if (kind === 'performance') {
      const memory = await shell(['dumpsys','meminfo',pkg])
      const frames = await shell(['dumpsys','gfxinfo',pkg])
      const pss = /TOTAL PSS:\s*(\d+)/.exec(memory)?.[1] ?? /^\s*TOTAL\s+(\d+)/m.exec(memory)?.[1]
      const rss = /TOTAL RSS:\s*(\d+)/.exec(memory)?.[1]
      // gfxinfo can contain multiple process sections. Keep percentiles and counts
      // from one section and preserve older devices that omit some percentiles.
      const section = frames.split(/(?=^[ \t]*\*\* Graphics info for pid )/mu).find(part => /^[ \t]*Total frames rendered:/mu.test(part)) ?? ''
      const frameCount = /Total frames rendered:\s*(\d+)/.exec(section)?.[1]
      const jank = /Janky frames:\s*(\d+)/.exec(section)?.[1]
      const timings = Number(frameCount) > 0 ? Array.from(
        section.matchAll(/^\s*(50th|90th|95th|99th) percentile:\s*(\d+(?:\.\d+)?)ms\s*$/gmu),
        match => 'p' + match[1]!.slice(0, -2) + ' ' + match[2] + ' ms'
      ) : []

      if (!pss && !rss && !frameCount) throw new AndroidToolError('E-ANDROID-STATS', 'No process statistics. Launch the installed app, interact with it, then retry.')
      const mb = (kb?: string) => kb ? (Number(kb)/1024).toFixed(1) + ' MiB' : 'unavailable'
      return [pkg + ' on ' + serial, 'Memory  ·  PSS ' + mb(pss) + '  /  RSS ' + mb(rss),
        'Frames  ·  ' + (frameCount ?? 'unavailable') + ' rendered  /  ' + (jank ?? 'unavailable') + ' janky',
        ...(timings.length ? ['Frame time  ·  ' + timings.join('  /  ')] : []),
        'Snapshot of the first reported process. Frame counts are cumulative since reset.'].join('\n')
    }
    const discover = async () => {
      const listing = await shell(['pm','list','instrumentation',pkg])
      return matchingRunner(listing,pkg)
    }
    const component = await discover()
    if (!await approveRunner(component)) return 'Device tests cancelled. No runner was started.'
    await this.requireOnline(serial)
    if (component !== await discover()) throw new AndroidToolError('E-ANDROID-RUNNER', 'The device runner changed. Review the installed tests and retry.')
    let automatic:string[]=[]
    if(!testClass && component.endsWith('/android.test.InstrumentationTestRunner')){
      const listing=await shell(['pm','path',pkg+'.test'])
      automatic=await discoverLegacyTests(adb,serial,pkg,listing)
      await assertCurrent()
      if(listing!==await shell(['pm','path',pkg+'.test']) || component!==await discover())
        throw new AndroidToolError('E-ANDROID-RUNNER','The installed tests changed during discovery. Review them again.')
    }
    const selection=testClass ?? automatic.join(',')
    const result = await shell(['am','instrument','-w','-r',...(selection ? ['-e','class',selection] : []),component], 180_000)
    const passed = /^OK \(([1-9]\d*) tests?\)\s*$/m.exec(result)
    if (testClass?.includes('#') && passed && !/^OK \(1 test[s]?\)\s*$/u.test(passed[0].trim())) {
      throw new AndroidToolError('E-ANDROID-TESTS','The runner returned multiple tests for a single method. Check the method name and test runner filtering.')
    }
    if (!passed || !/^INSTRUMENTATION_CODE: -1\s*$/.test(result.slice(result.lastIndexOf('INSTRUMENTATION_CODE:'))) ||
        /FAILURES!!!|INSTRUMENTATION_(?:FAILED|ABORTED)|INSTRUMENTATION_STATUS_CODE: -[12]\b|Process crashed/i.test(result)) {
      throw new AndroidToolError('E-ANDROID-TESTS', (testClass ? 'Test class ' + testClass + ' failed or returned no complete result. ' :
        'Device tests failed or no complete result was returned. If discovery stalled, enter a single test class and check Logcat. ') + result.trim().slice(-900))
    }
    return 'Device tests completed on ' + serial + '  ·  ' + passed[0].trim() + '\n' + component + (testClass ? '\nTest class: ' + testClass : automatic.length ? '\nAuto-detected test classes: '+automatic.join(', ') : '')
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
