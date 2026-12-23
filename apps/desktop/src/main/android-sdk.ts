/**
 * Android SDK package inventory and consent-gated installation (AND-004..006).
 *
 * Uses the OFFICIAL `sdkmanager` from the installed command-line tools:
 *  - listing is read-only;
 *  - installation requires a server-side PLAN and an explicit `approved: true`
 *    for that exact plan (the renderer cannot smuggle arbitrary packages);
 *  - the separate licence review replays only explicit, text-matched decisions.
 *    The install command has no interactive stdin.
 *  - one install at a time, cancellable, bounded output and a hard timeout.
 * SXCLAW never downloads a system image or toolchain on its own.
 */

import { randomUUID } from 'node:crypto'
import type { AndroidLicenseText } from './android-license-review'
import { AndroidToolError, outputTail, spawnTool, type ToolRunner, type ToolRunResult } from './android-process'

export interface AndroidSdkPackage {
  readonly path: string
  readonly version: string | null
  readonly description: string | null
  readonly installed: boolean
}

export interface AndroidSdkList {
  readonly installed: readonly AndroidSdkPackage[]
  readonly available: readonly AndroidSdkPackage[]
}

export interface AndroidSdkPlan {
  readonly id: string
  readonly packages: readonly string[]
  readonly commandPreview: string
  readonly licenseNote: string
  /** Real free space at the SDK/AVD location, when it could be measured. */
  readonly freeDiskBytes: number | null
  /** Real licence files found under `<sdk>/licenses`; never an acceptance claim. */
  readonly licenseFiles: readonly string[]
  /** sdkmanager does not expose package download sizes; this says so explicitly. */
  readonly sizeNote: string
  readonly createdAt: number
  readonly licenseReview?: readonly AndroidLicenseText[]
}

const MAX_PACKAGES = 10
const PLAN_TTL_MS = 5 * 60_000
const INSTALL_TIMEOUT_MS = 15 * 60_000
const MAX_LIST_ROWS = 500
const PACKAGE_ID = /^[A-Za-z0-9][A-Za-z0-9._-]*(?:;[A-Za-z0-9][A-Za-z0-9._-]*){0,4}$/u
// sdkmanager --licenses lists the whole catalogue, including previews, vendor
// add-ons and system images. Only narrow the review for stable core packages.
const STABLE_SDK_PACKAGE = /^(?:platform-tools|platforms;android-[1-9]\d*|build-tools;[1-9]\d*\.\d+\.\d+)$/u

const rows = (section: string[], installed: boolean): AndroidSdkPackage[] => {
  const packages: AndroidSdkPackage[] = []
  for (const raw of section) {
    const cells = raw.split('|').map((cell) => cell.trim())
    if (cells.length < 2) continue
    const path = cells[0] ?? ''
    if (path.length === 0 || path.length > 200) continue
    if (!/^[A-Za-z0-9][A-Za-z0-9._-]*(?:;[A-Za-z0-9][A-Za-z0-9._-]*){0,4}$/u.test(path)) continue
    packages.push({
      path,
      version: (cells[1] ?? '').length > 0 ? cells[1] as string : null,
      description: (cells[2] ?? '').length > 0 ? cells[2] as string : null,
      installed
    })
    if (packages.length >= MAX_LIST_ROWS) break
  }
  return packages
}

/** `sdkmanager --list` output → installed/available package rows. */
export function parseSdkmanagerList(text: string): AndroidSdkList {
  const installedLines: string[] = []
  const availableLines: string[] = []
  let section: 'none' | 'installed' | 'available' = 'none'
  // sdkmanager 22.0 overwrites its progress bar with "\rInstalled packages:".
  // The same table then mixes CRLF and LF, even when stdout is piped.
  for (const raw of text.split(/\r\n?|\n/u)) {
    const line = raw.replace(/\u001b\[[0-9;]*[A-Za-z]/gu, '').trimEnd()
    if (/^Installed packages:/iu.test(line.trim())) { section = 'installed'; continue }
    if (/^Available Packages:/iu.test(line.trim())) { section = 'available'; continue }
    if (/^Available Updates:/iu.test(line.trim())) { section = 'none'; continue }
    if (section === 'none') continue
    const trimmed = line.trim()
    if (trimmed.length === 0) continue
    if (/^-+\s*\|/u.test(trimmed)) continue
    if (/^Path\s*\|/iu.test(trimmed)) continue
    if (!trimmed.includes('|')) continue
    if (section === 'installed') installedLines.push(trimmed)
    else availableLines.push(trimmed)
  }
  return { installed: rows(installedLines, true), available: rows(availableLines, false) }
}

/** Only a successful --list_installed stdout table can confirm an approved package. */
export function verifyInstalledSdkPackages(result: ToolRunResult, packages: readonly string[]): void {
  if (result.exitCode !== 0) {
    throw new AndroidToolError('E-ANDROID-SDK-VERIFY', `sdkmanager --list_installed failed (${result.exitCode ?? 'no exit'}). Recheck SDK state before building.`)
  }
  const installed = new Set(parseSdkmanagerList(result.stdout).installed.map(row => row.path))
  const missing = packages.filter(path => !installed.has(path))
  if (missing.length > 0) {
    throw new AndroidToolError('E-ANDROID-SDK-VERIFY', `sdkmanager did not report ${missing.join(', ')} as installed. Recheck SDK state before building.`)
  }
}

/** Validate/dedupe requested package ids; throws a typed refusal. */
export function validateSdkPackages(packages: readonly string[]): string[] {
  if (packages.length === 0) throw new AndroidToolError('E-ANDROID-SDK-PLAN', 'Choose at least one SDK package to install.')
  if (packages.length > MAX_PACKAGES) throw new AndroidToolError('E-ANDROID-SDK-PLAN', `Select at most ${MAX_PACKAGES} packages per install.`)
  const unique: string[] = []
  for (const value of packages) {
    const id = value.trim()
    if (!PACKAGE_ID.test(id)) {
      throw new AndroidToolError('E-ANDROID-SDK-PACKAGE', `"${value}" is not a valid Android SDK package id (for example platforms;android-35).`)
    }
    if (!unique.includes(id)) unique.push(id)
  }
  return unique
}

export interface AndroidSdkServiceOptions {
  readonly sdkmanagerPath: string | null
  readonly run: ToolRunner
  readonly installEnvironment?: NodeJS.ProcessEnv
  readonly installCwd?: string
  readonly install?: (file: string, args: readonly string[], timeoutMs: number, environment: NodeJS.ProcessEnv | undefined, signal: AbortSignal, cwd: string | undefined, onOutput?: (tail: string) => void) => Promise<{ stdout: string; stderr: string; exitCode: number | null }>
  readonly now?: () => number
  readonly createId?: () => string
  readonly freeBytes?: () => number | null
  readonly licenseFiles?: () => readonly string[]
  /** Server-derived workspace/user/window identity. Checked again before execution. */
  readonly scopeKey?: () => string
  /** Durable approval ledger + live trust check; absence is a refusal, not consent. */
  readonly authorizeInstall?: (plan: AndroidSdkPlan, acceptedLicenseIds?: readonly string[]) => Promise<string>
  readonly reviewLicenses?: (signal: AbortSignal, assertCurrent: () => void) => Promise<AndroidLicenseText[]>
  readonly acceptLicenses?: (licenses: readonly AndroidLicenseText[], signal: AbortSignal, assertCurrent: () => void, declined: readonly AndroidLicenseText[]) => Promise<void>
  readonly verifyInstalled?: (packages: readonly string[], signal: AbortSignal) => Promise<void>
  /** Exact package set required by this project. Never an implicit global catalog. */
  readonly allowedPackages?: readonly string[]
}

/** A bootstrap or Java selection can replace the SDK inside an open window.
 * Reviewed plans belong to the original toolchain. Never carry them over or
 * evict the manager used by an in-flight licence review or installation. */
export function getAndroidSdkService(
  cache: Map<string, { key: string; manager: AndroidSdkService }>,
  owner: string,
  key: string,
  options: AndroidSdkServiceOptions
): AndroidSdkService {
  const existing = cache.get(owner)
  if (existing?.key === key) return existing.manager
  if (existing?.manager.installing) {
    throw new AndroidToolError('E-ANDROID-SDK-CONTEXT', 'SDK configuration changed during a review or install. Wait for it to finish or cancel it before retrying.')
  }
  if (existing) {
    existing.manager.shutdown()
    cache.delete(owner)
  }
  if (cache.size >= 64) throw new AndroidToolError('E-ANDROID-SDK-LIMIT', 'Close an SDK project window before creating another SDK context.')
  const manager = new AndroidSdkService(options)
  if (options.sdkmanagerPath !== null) cache.set(owner, { key, manager })
  return manager
}

export class AndroidSdkService {
  readonly #options: AndroidSdkServiceOptions
  readonly #now: () => number
  readonly #createId: () => string
  readonly #plans = new Map<string, { plan: AndroidSdkPlan; scope: string; declined: readonly AndroidLicenseText[] }>()
  /** Live bounded output tail of the running install, polled by the renderer. */
  #active: { planId: string; controller: AbortController; tail: string; startedAt: number } | null = null
  private readonly pushTail = (part: string): void => {
    const active = this.#active
    if (active === null) return
    // Keep the LAST lines: progress bars repaint, so the head is stale noise.
    active.tail = (active.tail + part).slice(-8_000)
  }

  constructor(options: AndroidSdkServiceOptions) {
    this.#options = options
    this.#now = options.now ?? (() => Date.now())
    this.#createId = options.createId ?? (() => randomUUID())
  }

  get installing(): boolean {
    return this.#active !== null
  }

  #requireSdkmanager(): string {
    const path = this.#options.sdkmanagerPath
    if (path === null) {
      throw new AndroidToolError(
        'E-ANDROID-SDKMANAGER-MISSING',
        'Android SDK command-line tools are not installed. Review Project setup to bootstrap a verified portable SDK first; no tools are downloaded without approval.'
      )
    }
    return path
  }

  async listPackages(): Promise<AndroidSdkList> {
    const sdkmanager = this.#requireSdkmanager()
    const result = await this.#options.run(sdkmanager, ['--list'], 60_000)
    if (result.exitCode !== 0) {
      throw new AndroidToolError('E-ANDROID-SDK-LIST', `sdkmanager --list failed (${result.exitCode ?? 'no exit'}). ${outputTail(result)}`.trim())
    }
    return parseSdkmanagerList(`${result.stdout}\n${result.stderr}`)
  }

  /** Create a short-lived server-side plan; installation requires its id AND approval. */
  plan(packages: readonly string[]): AndroidSdkPlan {
    this.#requireSdkmanager()
    const normalized = validateSdkPackages(packages)
    if (this.#options.allowedPackages !== undefined && normalized.some((id) => !this.#options.allowedPackages!.includes(id))) throw new AndroidToolError('E-ANDROID-SDK-SCOPE', 'A package is outside the reviewed project requirements.')
    const plan: AndroidSdkPlan = {
      id: this.#createId(),
      packages: normalized,
      commandPreview: `sdkmanager --install ${normalized.join(' ')}`,
      licenseNote: 'Android SDK licences must already be accepted on this machine. SXCLAW never accepts licences for you; if a licence is pending, run "sdkmanager --licenses" in a terminal, then retry.',
      freeDiskBytes: this.#options.freeBytes?.() ?? null,
      licenseFiles: [...(this.#options.licenseFiles?.() ?? [])],
      sizeNote: normalized.some((id) => id.startsWith('system-images;'))
        ? 'sdkmanager does not report the download size for system images (often several GB). Free disk at the SDK/AVD location is shown; start the install only if that is enough.'
        : 'sdkmanager does not report package download sizes. Free disk at the SDK/AVD location is shown instead.',
      createdAt: this.#now()
    }
    this.#plans.set(plan.id, { plan, scope: this.#options.scopeKey?.() ?? '', declined: [] })
    for (const [id, candidate] of this.#plans) {
      if (this.#now() - candidate.plan.createdAt > PLAN_TTL_MS) this.#plans.delete(id)
    }
    return plan
  }

  /** Collect actual sdkmanager terms without accepting them; binds the exact text to this plan. */
  async reviewPlan(packages: readonly string[]): Promise<AndroidSdkPlan> {
    if (this.#active !== null && this.#options.reviewLicenses !== undefined) throw new AndroidToolError('E-ANDROID-SDK-BUSY', 'Another SDK operation is running.')
    const plan = this.plan(packages)
    if (this.#options.reviewLicenses === undefined) return plan
    const controller = new AbortController()
    const scope = this.#plans.get(plan.id)!.scope
    const assertCurrent = (): void => {
      controller.signal.throwIfAborted()
      if (!scope || this.#options.scopeKey?.() !== scope) throw new AndroidToolError('E-ANDROID-SDK-SCOPE', 'The project changed during licence review.')
    }
    this.#active = { planId: plan.id, controller, tail: '', startedAt: this.#now() }
    try {
      assertCurrent()
      const pending = await this.#options.reviewLicenses(controller.signal, assertCurrent)
      assertCurrent()
      if (pending.length > 40) throw new AndroidToolError('E-ANDROID-LICENSE-SIZE', 'Too many licence terms for one review.')
      const coreOnly = plan.packages.every(id => STABLE_SDK_PACKAGE.test(id))
      const licenseReview = coreOnly ? pending.filter(item => item.name === 'android-sdk-license') : pending
      const declined = coreOnly ? pending.filter(item => item.name !== 'android-sdk-license') : []
      const licenseNote = coreOnly
        ? 'Only the standard Android SDK agreement applies to this review. Other pending agreements will remain unaccepted. Installation approval is separate.'
        : 'These are the pending terms returned by sdkmanager. Each selected acceptance is matched to its exact text before sdkmanager records it. Installation approval is separate.'
      const reviewed = { ...plan, createdAt: this.#now(), licenseReview, licenseNote }
      this.#plans.set(plan.id, { plan: reviewed, scope, declined })
      return reviewed
    } catch (error) { this.#plans.delete(plan.id); throw error }
    finally { this.#active = null }
  }

  /** Install exactly one approved plan. The resolve value is the real SDK output. */
  async install(planId: string, approved: boolean, acceptedLicenseIds: readonly string[] = []): Promise<{ output: string; exitCode: number; packages: readonly string[] }> {
    if (approved !== true) {
      throw new AndroidToolError('E-ANDROID-SDK-CONSENT', 'No packages were installed because the plan was not explicitly approved.')
    }
    const sdkmanager = this.#requireSdkmanager()
    const stored = this.#plans.get(planId)
    if (stored === undefined || this.#now() - stored.plan.createdAt > PLAN_TTL_MS) {
      throw new AndroidToolError('E-ANDROID-SDK-PLAN', 'That install plan is unknown or expired. Review the package list again.')
    }
    const { plan } = stored
    if (this.#active !== null) {
      throw new AndroidToolError('E-ANDROID-SDK-BUSY', 'An Android SDK install is already running. Wait for it to finish or cancel it.')
    }
    const controller = new AbortController()
    this.#active = { planId, controller, tail: '', startedAt: this.#now() }
    const install = this.#options.install ?? spawnTool
    try {
      const authorize = this.#options.authorizeInstall
      const scope = this.#options.scopeKey?.()
      if (authorize === undefined || !scope || stored.scope !== scope) throw new AndroidToolError('E-ANDROID-SDK-SCOPE', 'A live project/window/user scope and durable package approval are required.')
      const licenses = plan.licenseReview ?? []
      if (acceptedLicenseIds.some(id => !licenses.some(license => license.id === id)) || licenses.some(license => !acceptedLicenseIds.includes(license.id))) throw new AndroidToolError('E-ANDROID-SDK-LICENSE', 'Review and explicitly accept every displayed pending licence before installation.')
      const decision = await authorize(plan, acceptedLicenseIds)
      if (!decision || this.#options.scopeKey?.() !== scope || controller.signal.aborted) throw new AndroidToolError('E-ANDROID-SDK-CONSENT', 'Package approval was not recorded or the project context changed.')
      const assertCurrent = (): void => {
        controller.signal.throwIfAborted()
        if (this.#options.scopeKey?.() !== scope) throw new AndroidToolError('E-ANDROID-SDK-SCOPE', 'The project changed during licence acceptance.')
      }
      if (licenses.length > 0) {
        if (this.#options.acceptLicenses === undefined) throw new AndroidToolError('E-ANDROID-SDK-LICENSE', 'This host cannot record the approved licences.')
        await this.#options.acceptLicenses(licenses, controller.signal, assertCurrent, stored.declined)
        assertCurrent()
      }
      const result = await install(sdkmanager, ['--install', ...plan.packages], INSTALL_TIMEOUT_MS,
        this.#options.installEnvironment, controller.signal, this.#options.installCwd, this.pushTail)
      if (controller.signal.aborted || this.#options.scopeKey?.() !== scope) {
        throw new AndroidToolError('E-ANDROID-SDK-CANCELLED', 'The Android SDK install was cancelled or its project ownership changed. Recheck package state before continuing.')
      }
      if (result.exitCode !== 0) {
        const detail = outputTail({ stdout: result.stdout, stderr: result.stderr, exitCode: result.exitCode })
        throw new AndroidToolError(
          'E-ANDROID-SDK-INSTALL',
          `sdkmanager --install failed (${result.exitCode ?? 'no exit'}). ${detail}${/licen[cs]e/iu.test(detail) ? '\nAccept the SDK licences with "sdkmanager --licenses" in a terminal, then retry.' : ''}`.trim()
        )
      }
      await this.#options.verifyInstalled?.(plan.packages, controller.signal)
      assertCurrent()
      return { output: result.stdout.slice(-16_000), exitCode: result.exitCode, packages: plan.packages }
    } finally {
      this.#active = null
      this.#plans.delete(planId)
    }
  }

  /** Live install state for progress polling: null when nothing is running. */
  installState(): { planId: string; packages: readonly string[]; tail: string; startedAt: number } | null {
    const active = this.#active
    if (active === null) return null
    const plan = this.#plans.get(active.planId)?.plan
    return { planId: active.planId, packages: plan?.packages ?? [], tail: active.tail, startedAt: active.startedAt }
  }

  /** Cancel the run whose plan matches; safe when nothing is running. */
  cancel(planId: string): boolean {
    if (this.#active === null || this.#active.planId !== planId) return false
    this.#active.controller.abort()
    return true
  }

  /** Abort any install on application shutdown so no sdkmanager child outlives the app. */
  shutdown(): void {
    this.#active?.controller.abort()
    this.#plans.clear()
  }
}
