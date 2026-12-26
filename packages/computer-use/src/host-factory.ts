/**
 * Platform host selection (Phase 16).
 *
 * The orchestrator must not know which accessibility API it is driving. It
 * takes a `DesktopHost`; this module decides which one that is.
 *
 * Every branch returns a REAL host. There is no "not implemented" stub that
 * silently accepts calls: an unsupported platform gets a host whose constructor
 * records why it cannot run, so the first action fails with one explicit,
 * structured message instead of a mysterious no-op. A no-op that looks like
 * success is the one outcome the safety model cannot tolerate.
 */

import type { DesktopHost } from './types'
import { MacDesktopHost } from './macos-host'
import { LinuxDesktopHost } from './linux-host'
import { PowerShellDesktopHost } from './windows-host'

/** Platforms a Computer Use host exists for. */
export type HostPlatform = 'win32' | 'darwin' | 'linux'

export interface HostSelection {
  readonly host: DesktopHost
  readonly platform: HostPlatform | 'unsupported'
  /** Null when a working adapter exists for this platform. */
  readonly unsupportedReason: string | null
}

/**
 * Build the desktop host for the current (or a requested) platform.
 *
 * `platform` is injectable purely so the selection logic is testable off the
 * target machine; the product always calls it with the default.
 */
export function createDesktopHost(platform: NodeJS.Platform = process.platform, perimeter?: () => number | undefined): HostSelection {
  switch (platform) {
    case 'win32':
      return { host: new PowerShellDesktopHost(perimeter), platform: 'win32', unsupportedReason: null }
    case 'darwin':
      // Constructing the macOS host on a Mac yields a working host; elsewhere
      // it carries its own refusal. Either way the caller gets a DesktopHost.
      return process.platform === 'darwin'
        ? { host: new MacDesktopHost(), platform: 'darwin', unsupportedReason: null }
        : { host: new MacDesktopHost(), platform: 'unsupported', unsupportedReason: `macOS AXUIElement requires darwin; running on ${process.platform}.` }
    case 'linux':
      return process.platform === 'linux'
        ? { host: new LinuxDesktopHost(), platform: 'linux', unsupportedReason: null }
        : { host: new LinuxDesktopHost(), platform: 'unsupported', unsupportedReason: `Linux AT-SPI requires linux; running on ${process.platform}.` }
    default:
      // An unknown platform must never fall through to "assume Windows": the
      // Windows host would spawn PowerShell and fail in a confusing way, or on
      // a future platform could accidentally succeed with the wrong API.
      return {
        host: new UnsupportedDesktopHost(platform),
        platform: 'unsupported',
        unsupportedReason: `No Computer Use host exists for platform "${platform}".`
      }
  }
}

/**
 * A host that refuses every call with the same explicit reason.
 *
 * Preferred over returning null, because every `DesktopHost` method would then
 * need a null check at each call site and a missed check means a crash deep in
 * the loop. One refusal message at the boundary is honest and safe.
 */
class UnsupportedDesktopHost implements DesktopHost {
  readonly #reason: string

  constructor(platform: string) {
    this.#reason = `Computer Use is unavailable on platform "${platform}".`
  }

  #deny(): never {
    throw new Error(this.#reason)
  }

  async capturePrimary(): Promise<never> {
    this.#deny()
  }

  async listWindows(): Promise<never> {
    this.#deny()
  }

  async windowFromPoint(): Promise<never> {
    this.#deny()
  }

  async findElements(): Promise<never> {
    this.#deny()
  }

  async invokeElement(): Promise<never> {
    this.#deny()
  }

  async focusWindow(): Promise<never> {
    this.#deny()
  }

  async openApplication(): Promise<never> {
    this.#deny()
  }

  async listProcesses(): Promise<never> {
    this.#deny()
  }

  async move(): Promise<never> {
    this.#deny()
  }

  async leftClick(): Promise<never> {
    this.#deny()
  }

  async rightClick(): Promise<never> {
    this.#deny()
  }

  async middleClick(): Promise<never> {
    this.#deny()
  }

  async drag(): Promise<never> {
    this.#deny()
  }

  async scroll(): Promise<never> {
    this.#deny()
  }

  async typeText(): Promise<never> {
    this.#deny()
  }

  async key(): Promise<never> {
    this.#deny()
  }

  async releaseHeld(): Promise<never> {
    this.#deny()
  }

  async clipboardRead(): Promise<never> {
    this.#deny()
  }

  async clipboardWrite(): Promise<never> {
    this.#deny()
  }

  async fileExists(): Promise<never> {
    this.#deny()
  }

  async readFileHead(): Promise<never> {
    this.#deny()
  }

  async readText(): Promise<never> {
    this.#deny()
  }

  async focusedElement(): Promise<never> {
    this.#deny()
  }

  async isWorkstationLocked(): Promise<never> {
    this.#deny()
  }

  async emergencyStop(): Promise<never> {
    this.#deny()
  }

  /**
   * Teardown is the one call that must NOT throw.
   *
   * It runs during shutdown, where an exception would abort the rest of the
   * cleanup sequence. There is no child process to release here, so it is a
   * no-op rather than a refusal.
   */
  async dispose(): Promise<void> {
    // Nothing to release on an unsupported platform.
  }
}
