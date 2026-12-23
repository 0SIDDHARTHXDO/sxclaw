/**
 * Virtual Android Phone manager facade (VAVD-M1..M4 wiring).
 *
 * Composes the host probe, AVD inventory/creation, owned emulator lifecycle and
 * Flutter discovery/run session behind one serialisable status payload. Main
 * owns this object; the renderer only sees typed snapshots over IPC.
 *
 * Every tool path comes from the real SDK layout and every executable from the
 * composed child environment. No download, licence acceptance or device creation
 * happens implicitly: create requires approval, delete requires confirmation,
 * and a device row is only ever a real registration/owned process.
 */

import { homedir } from 'node:os'
import { resolveExecutable } from '@openassist/computer-use'
import {
  AndroidAvdService,
  listRegisteredAvds,
  systemImageOptions,
  type AndroidAvd,
  type AndroidDeviceProfile,
  type AndroidSystemImage
} from './android-avd'
import { AndroidEmulatorService, type ManagedEmulator } from './android-emulator'
import { findJdk, type AndroidSdkLayout } from './android-toolchain'
import { measureFreeBytes, probeAndroidHost, resolveAvdRoot, type AndroidHostReport } from './android-host'
import { dirname } from 'node:path'
import { androidCommandLineEnvironment, envToolRunner, spawnTool } from './android-process'
import { FlutterDiscoveryService, FlutterRunService, type FlutterRunState, type FlutterStatus } from './flutter'

export interface AndroidVirtualTools {
  readonly avdmanager: boolean
  readonly emulator: boolean
  readonly adb: boolean
  readonly flutter: boolean
}

export interface AndroidVirtualStatus {
  readonly host: AndroidHostReport
  readonly avds: readonly AndroidAvd[]
  readonly profiles: readonly AndroidDeviceProfile[]
  readonly images: readonly AndroidSystemImage[]
  readonly emulators: readonly ManagedEmulator[]
  readonly disk: { readonly totalBytes: number; readonly freeBytes: number | null; readonly avdRoot: string }
  readonly tools: AndroidVirtualTools
  readonly warnings: readonly string[]
  readonly checkedAt: number
}

export interface AndroidVirtualManagerOptions {
  readonly getLayout: () => AndroidSdkLayout | null
  readonly getEnvironment: () => Record<string, string> | undefined
  readonly userHome?: string
  readonly hostArch?: string
  readonly onEmulatorEvent: (record: ManagedEmulator) => void
  readonly onFlutterEvent: (state: FlutterRunState) => void
  /** Test seam: a deterministic host report without running host commands. */
  readonly probeHost?: typeof probeAndroidHost
  readonly now?: () => number
}

const HOST_CACHE_MS = 20_000
const PROFILE_CACHE_MS = 60_000

export class AndroidVirtualManager {
  readonly #options: AndroidVirtualManagerOptions
  readonly #now: () => number
  #host: { key: string; at: number; report: AndroidHostReport } | null = null
  #profiles: { key: string; at: number; rows: AndroidDeviceProfile[] } | null = null
  readonly #mutations = new Set<string>()
  #avd: { key: string; service: AndroidAvdService } | null = null
  #emulator: { key: string; service: AndroidEmulatorService } | null = null
  #flutterDiscovery: { key: string; service: FlutterDiscoveryService } | null = null
  #flutterRun: { key: string; service: FlutterRunService } | null = null

  constructor(options: AndroidVirtualManagerOptions) {
    this.#options = options
    this.#now = options.now ?? (() => Date.now())
  }

  get avdRoot(): string {
    return resolveAvdRoot({ env: this.#environment(), userHome: this.#options.userHome ?? homedir() })
  }

  #environment(): Record<string, string> {
    const env: Record<string, string> = {}
    for (const [key, value] of Object.entries(this.#options.getEnvironment() ?? process.env)) {
      if (value !== undefined) env[key] = value
    }
    const layout = this.#options.getLayout()
    if (layout !== null && env.ANDROID_HOME === undefined && env.ANDROID_SDK_ROOT === undefined) env.ANDROID_HOME = layout.root
    if (env.JAVA_HOME === undefined) {
      const jdk = findJdk({
        env,
        userHome: this.#options.userHome ?? homedir(),
        resolve: (command) => resolveExecutable(command, { workspaceRoot: null, env })
      })
      if (jdk.home !== null) env.JAVA_HOME = jdk.home
    }
    return env
  }

  #resolve(command: string): string | null {
    return resolveExecutable(command, { workspaceRoot: null, env: this.#environment() })
  }

  /**
   * The service identity that actually defines an emulator/AVD context: the tool
   * paths, the SDK root and the AVD root. The composed child env is deliberately
   * NOT part of it — the composer legitimately recomposes while a workspace's
   * readiness settles (PATH/JAVA_HOME jitter), and keying on the whole env made
   * every status call after an emulator start fail with "another SDK/AVD
   * environment" even though the SDK the emulator runs under never changed.
   */
  #serviceIdentity(layout: AndroidSdkLayout | null): string {
    const env = this.#environment()
    return [
      layout?.emulatorPath ?? '',
      layout?.adbPath ?? '',
      layout?.avdmanagerPath ?? '',
      layout?.root ?? '',
      this.avdRoot,
      env.ANDROID_HOME ?? '',
      env.ANDROID_SDK_ROOT ?? ''
    ].join('|')
  }

  #avdService(): AndroidAvdService {
    const layout = this.#options.getLayout()
    const key = this.#serviceIdentity(layout)
    if (this.#avd === null || this.#avd.key !== key) {
      const avdRoot = this.avdRoot
      this.#avd = {
        key,
        service: new AndroidAvdService({
          avdmanagerPath: layout?.avdmanagerPath ?? null,
          sdkRoot: layout?.root ?? null,
          avdRoot,
          hostArch: this.#options.hostArch ?? process.arch,
          environment: androidCommandLineEnvironment(this.#environment()),
          freeBytes: () => measureFreeBytes(avdRoot),
          run: envToolRunner(() => this.#environment())
        })
      }
    }
    return this.#avd.service
  }

  #emulatorService(): AndroidEmulatorService {
    const layout = this.#options.getLayout()
    const key = this.#serviceIdentity(layout)
    if (this.#emulator !== null && this.#emulator.key !== key && this.#emulator.service.hasActive()) {
      // The context diff is part of the message on purpose: "another environment"
      // is only actionable when it names WHAT changed (an SDK switch vs a path
      // resolution jitter) — and it must never be a whole-env dump.
      throw new Error(`An emulator is active under another SDK/AVD environment (was "${this.#emulator.key}", now "${key}"). Stop it from its owning context before switching toolchains.`)
    }
    if (this.#emulator === null || (this.#emulator.key !== key && !this.#emulator.service.hasActive())) {
      if (this.#emulator !== null) void this.#emulator.service.shutdown()
      const avdRoot = this.avdRoot
      this.#emulator = {
        key,
        service: new AndroidEmulatorService({
          emulatorPath: layout?.emulatorPath ?? null,
          adbPath: layout?.adbPath ?? null,
          environment: this.#environment(),
          isAvdRegistered: async (name) => listRegisteredAvds(avdRoot).some((row) => row.name === name),
          run: envToolRunner(() => this.#environment()),
          onEvent: this.#options.onEmulatorEvent
        })
      }
    }
    return this.#emulator.service
  }

  #flutterDiscoveryService(): FlutterDiscoveryService {
    const flutterPath = this.#resolve('flutter')
    const key = `${flutterPath ?? ''}|${JSON.stringify(this.#environment())}`
    if (this.#flutterDiscovery === null || this.#flutterDiscovery.key !== key) {
      this.#flutterDiscovery = {
        key,
        service: new FlutterDiscoveryService({
          flutterPath,
          environment: this.#environment(),
          run: envToolRunner(() => this.#environment())
        })
      }
    }
    return this.#flutterDiscovery.service
  }

  #flutterRunService(): FlutterRunService {
    const flutterPath = this.#resolve('flutter')
    const key = `${flutterPath ?? ''}|${JSON.stringify(this.#environment())}`
    if (this.#flutterRun === null || this.#flutterRun.key !== key) {
      const phase = this.#flutterRun?.service.state()?.phase
      if (phase === 'starting' || phase === 'started' || phase === 'stopping') return this.#flutterRun!.service
      this.#flutterRun = {
        key,
        service: new FlutterRunService({
          flutterPath,
          environment: this.#environment(),
          onEvent: this.#options.onFlutterEvent
        })
      }
    }
    return this.#flutterRun.service
  }

  async host(): Promise<AndroidHostReport> {
    const layout = this.#options.getLayout()
    const environment = this.#environment()
    const avdRoot = this.avdRoot
    const key = JSON.stringify([layout, environment, avdRoot])
    if (this.#host !== null && this.#host.key === key && this.#now() - this.#host.at < HOST_CACHE_MS) return this.#host.report
    const report = await (this.#options.probeHost ?? probeAndroidHost)({
      environment,
      userHome: this.#options.userHome ?? homedir(),
      sdkRoot: layout?.root ?? null,
      avdRoot,
      emulatorPath: layout?.emulatorPath ?? null,
      run: async (file, args, timeoutMs) => await spawnTool(file,args,timeoutMs,environment,undefined,dirname(file))
    })
    this.#host = { key, at: this.#now(), report }
    return report
  }

  async status(): Promise<AndroidVirtualStatus> {
    const layout = this.#options.getLayout()
    const avdService = this.#avdService()
    const emulatorService = this.#emulatorService()
    const contextKey = JSON.stringify([layout, this.#environment(), this.avdRoot])
    const host = await this.host()
    const list = await avdService.list()
    let profiles: AndroidDeviceProfile[] = []
    const warnings: string[] = []
    if (list.warning !== null) warnings.push(list.warning)
    // VAVD-A1: name the exact official package ids that fix a missing toolchain.
    if (layout === null) {
      warnings.push('Android SDK not found: install cmdline-tools;latest, platform-tools and emulator, then a system image (for example system-images;android-35;google_apis;x86_64).')
    } else {
      if (layout.sdkmanagerPath === null || layout.avdmanagerPath === null) {
        warnings.push('Android command-line tools are missing: install the "cmdline-tools;latest" package (this also provides avdmanager).')
      }
      if (layout.adbPath === null) warnings.push('platform-tools (adb) is missing: install the "platform-tools" package.')
      if (layout.emulatorPath === null) warnings.push('The official emulator is missing: install the "emulator" package.')
      if (layout.systemImages.length === 0) {
        warnings.push('No system image is installed: install one (for example "system-images;android-35;google_apis;x86_64" for an x86_64 host) in SDK packages.')
      }
    }
    if (avdService.avdmanagerAvailable) {
      if (this.#profiles !== null && this.#profiles.key === contextKey && this.#now() - this.#profiles.at < PROFILE_CACHE_MS) {
        profiles = this.#profiles.rows
      } else {
        try {
          profiles = await avdService.deviceProfiles()
          this.#profiles = { key: contextKey, at: this.#now(), rows: profiles }
        } catch (error) {
          warnings.push(error instanceof Error ? error.message : 'Hardware profiles could not be listed.')
        }
      }
    } else {
      warnings.push('Android command-line tools (avdmanager) are missing; device profiles and creation are unavailable.')
    }
    const images = systemImageOptions({
      sdkRoot: layout?.root ?? null,
      installed: layout?.systemImages ?? [],
      // Pinned Pixel preset. sdkmanager resolves the current revision after approval.
      // Do not require a network catalog request just to inspect local AVDs.
      packageIds: ['system-images;android-35;google_apis_playstore;x86_64'],
      hostArch: this.#options.hostArch ?? process.arch
    })
    const emulators = emulatorService.list()
    const disk = avdService.diskUsage(list.avds)
    return {
      host,
      avds: list.avds,
      profiles,
      images,
      emulators,
      disk,
      tools: {
        avdmanager: layout?.avdmanagerPath !== null && layout?.avdmanagerPath !== undefined,
        emulator: layout?.emulatorPath !== null && layout?.emulatorPath !== undefined,
        adb: layout?.adbPath !== null && layout?.adbPath !== undefined,
        flutter: this.#resolve('flutter') !== null
      },
      warnings,
      checkedAt: this.#now()
    }
  }

  async #mutate<T>(name: string, action: () => Promise<T>): Promise<T> {
    const key = name.toLowerCase()
    if (this.#mutations.has(key)) throw new Error('An AVD operation is already pending for this device.')
    this.#mutations.add(key)
    try { return await action() } finally { this.#mutations.delete(key) }
  }

  async createAvd(input: {
    readonly name: string
    readonly imageId: string
    readonly deviceId: string
    readonly approved: boolean
  }): Promise<AndroidAvd> {
    return await this.#mutate(input.name, async () => await this.#avdService().create(input))
  }

  async deleteAvd(input: { readonly name: string; readonly confirmed: boolean }): Promise<{ name: string; removed: boolean }> {
    return await this.#mutate(input.name, async () => {
      const emulator = this.#emulatorService()
      return await this.#avdService().remove({ ...input, running: emulator.isRunning(input.name) })
    })
  }

  async emulatorStart(avd: string, embedded=false): Promise<ManagedEmulator> {
    return await this.#mutate(avd, async () => await this.#emulatorService().start(avd,embedded))
  }

  async stopOwnedEmulator(avd: string): Promise<{ stopped: boolean }> {
    return await this.#mutate(avd, async () => await this.#emulator?.service.stop(avd) ?? { stopped: false })
  }

  async emulatorStop(avd: string): Promise<{ stopped: boolean }> {
    return await this.#mutate(avd, async () => await this.#emulatorService().stop(avd))
  }

  async emulatorRestart(avd: string): Promise<ManagedEmulator> {
    return await this.#mutate(avd, async () => await this.#emulatorService().restart(avd))
  }

  async interact(input: import('@openassist/shared-contracts').AndroidInteractInput, verify: () => void, apks?:readonly string[]) {
    return this.#emulatorService().interact(input, verify, apks)
  }

  async screenshot(serial: string): Promise<{ base64: string; bytes: number; capturedAt: number }> {
    return await this.#emulatorService().screenshot(serial)
  }

  async flutterStatus(): Promise<FlutterStatus> {
    return await this.#flutterDiscoveryService().status()
  }

  async flutterRun(input: { readonly project: string; readonly target: string; readonly deviceId: string }): Promise<FlutterRunState> {
    return await this.#flutterRunService().start(input)
  }

  async flutterCommand(command: 'hot-reload' | 'hot-restart' | 'stop'): Promise<{ code: number; message: string }> {
    const service = this.#flutterRun?.service
    if (service === undefined) throw new Error('No Flutter run has been started.')
    if (command === 'hot-reload') return await service.hotReload()
    if (command === 'hot-restart') return await service.hotRestart()
    await service.stop()
    return { code: 0, message: 'stopped' }
  }

  flutterState(): FlutterRunState | null {
    return this.#flutterRun?.service.state() ?? null
  }

  /** Stop every owned process on app quit; never touches another app's emulator. */
  async shutdown(): Promise<void> {
    await Promise.allSettled([
      this.#emulator?.service.shutdown() ?? Promise.resolve(),
      this.#flutterRun?.service.shutdown() ?? Promise.resolve()
    ])
  }
}
