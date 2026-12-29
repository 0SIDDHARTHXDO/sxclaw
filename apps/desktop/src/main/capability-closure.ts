import { statSync } from 'node:fs'
import { opendir } from 'node:fs/promises'
import { delimiter, isAbsolute, join } from 'node:path'

/**
 * Runtime capability preflight used by diagnostics and release qualification.
 * The audit is deliberately conservative. It reports a tool as available only
 * when the exact executable or manifest evidence exists on this machine.
 */

export type ClosureState = 'ready' | 'partial' | 'blocked' | 'unmeasured'

export interface VsixCompatibilityInput {
  readonly contributes?: Record<string, unknown> | undefined
  readonly main?: string | null | undefined
  readonly browser?: string | null | undefined
  readonly engines?: Record<string, unknown> | undefined
  readonly extensionDependencies?: readonly string[] | undefined
  readonly extensionPack?: readonly string[] | undefined
  readonly enabledApiProposals?: readonly string[] | undefined
  readonly hasNativeModules?: boolean | undefined
  readonly hasWebview?: boolean | undefined
  readonly hasAuthentication?: boolean | undefined
}

export interface VsixCompatibilityReport {
  readonly state: ClosureState
  readonly supportedContributions: readonly string[]
  readonly unsupportedContributions: readonly string[]
  readonly runtimeRequired: boolean
  readonly nativeModuleRisk: boolean
  readonly webviewRequired: boolean
  readonly authenticationRequired: boolean
  readonly dependencyCount: number
  readonly notes: readonly string[]
}

const DECLARATIVE_CONTRIBUTIONS = new Set([
  'languages', 'snippets', 'themes', 'grammars', 'viewsContainers', 'views',
  'commands', 'menus', 'configuration', 'keybindings'
])

/** Classify a VSIX before install so unsupported APIs are visible up front. */
export function auditVsixCompatibility(input: VsixCompatibilityInput): VsixCompatibilityReport {
  const declared = Object.keys(input.contributes ?? {})
  const supportedContributions = declared.filter((key) => DECLARATIVE_CONTRIBUTIONS.has(key))
  const unsupportedContributions = declared.filter((key) => !DECLARATIVE_CONTRIBUTIONS.has(key))
  const runtimeRequired = typeof input.main === 'string' || typeof input.browser === 'string'
  const nativeModuleRisk = input.hasNativeModules === true
  const views = input.contributes?.['views']
  const webviewRequired = input.hasWebview === true || !!(views && typeof views === 'object' &&
    Object.values(views).some(group => Array.isArray(group) && group.some(item => item?.type === 'webview')))
  const authenticationRequired = input.hasAuthentication === true || !!input.contributes?.['authentication']
  const dependencyCount = new Set([...(input.extensionDependencies ?? []), ...(input.extensionPack ?? [])]).size
  const notes: string[] = []
  if (runtimeRequired) notes.push('This extension runs code. Review the publisher and workspace access before enabling it.')
  if (nativeModuleRisk) notes.push('Native Node modules require a matching Electron ABI and are not universal.')
  if (webviewRequired) notes.push('This extension declares a webview. Verify its UI after activation.')
  if (authenticationRequired) notes.push('Authentication requires a user-approved provider session.')
  if (input.enabledApiProposals?.length) notes.push(`Proposed APIs declared: ${input.enabledApiProposals.length}.`)
  if (dependencyCount) notes.push('Also review the required extensions and extension packs.')
  if (input.browser && !input.main) notes.push('This browser entry needs a web extension host.')
  const state: ClosureState = unsupportedContributions.length || notes.length ? 'partial'
    : declared.length ? 'ready' : 'unmeasured'
  return {
    state,
    supportedContributions,
    unsupportedContributions,
    runtimeRequired,
    nativeModuleRisk,
    webviewRequired,
    authenticationRequired,
    dependencyCount,
    notes
  }
}

export interface RemoteCapabilityReport {
  readonly ssh: boolean
  readonly wsl: boolean
  readonly docker: boolean
  readonly podman: boolean
  readonly devcontainerCli: boolean
  readonly state: ClosureState
}

const executableOnPath = (name: string, env: NodeJS.ProcessEnv): boolean => {
  const path = env.PATH ?? env.Path ?? ''
  const extensions = process.platform === 'win32' ? ['.exe', '.cmd', '.bat'] : ['']
  return path.split(delimiter).map(dir => dir.replace(/^"(.*)"$/u, '$1')).filter(isAbsolute)
    .some(directory => extensions.some(ext => {
      try {
        const file = statSync(join(directory, name + ext))
        return file.isFile() && (process.platform === 'win32' || (file.mode & 0o111) !== 0)
      } catch { return false }
    }))
}

/** Detect remote backends without spawning shells or changing the host. */
export function inspectRemoteCapabilities(env: NodeJS.ProcessEnv = process.env): RemoteCapabilityReport {
  const ssh = executableOnPath('ssh', env)
  const wsl = process.platform === 'win32' && executableOnPath('wsl', env)
  const docker = executableOnPath('docker', env)
  const podman = executableOnPath('podman', env)
  const devcontainerCli = executableOnPath('devcontainer', env)
  const count = [ssh, wsl, docker, podman].filter(Boolean).length
  return {
    ssh, wsl, docker, podman, devcontainerCli,
    state: count > 0 ? 'partial' : 'blocked'
  }
}

export interface ProfilerReport {
  readonly renderDoc: boolean
  readonly nsight: boolean
  readonly pix: boolean
  readonly gpuTrace: boolean
  readonly state: ClosureState
}

/** Discover optional GPU profilers. Capture parsing remains available without them. */
export function inspectProfilers(env: NodeJS.ProcessEnv = process.env): ProfilerReport {
  const renderDoc = executableOnPath('renderdoccmd', env) || executableOnPath('qrenderdoc', env)
  const nsight = executableOnPath('nsys', env) || executableOnPath('nsight-systems', env)
  const pix = executableOnPath('pix', env)
  const gpuTrace = renderDoc || nsight || pix
  return { renderDoc, nsight, pix, gpuTrace, state: gpuTrace ? 'partial' : 'unmeasured' }
}

export interface BuildTimingSample { readonly key: string; readonly durationMs: number; readonly cacheHit: boolean; readonly at: number }

/** Bounded build-performance ledger for cold/incremental comparisons. */
export class BuildPerformanceLedger {
  readonly #samples: BuildTimingSample[] = []
  readonly #maxSamples: number
  constructor(maxSamples = 200) { this.#maxSamples = Number.isFinite(maxSamples) ? Math.max(10, Math.min(2_000, Math.trunc(maxSamples))) : 200 }
  add(sample: Omit<BuildTimingSample, 'at'> & { readonly at?: number }): void {
    if (!Number.isFinite(sample.durationMs) || sample.durationMs < 0) return
    this.#samples.push({ ...sample, at: sample.at ?? Date.now() })
    if (this.#samples.length > this.#maxSamples) this.#samples.splice(0, this.#samples.length - this.#maxSamples)
  }
  summaries() {
    return [...new Set(this.#samples.map(sample => sample.key))].sort().slice(0, 40)
      .map(key => ({key, ...this.summary(key)}))
  }
  samples(): readonly BuildTimingSample[] { return this.#samples.slice() }
  summary(key: string): { count: number; medianMs: number | null; cacheHitRate: number } {
    const rows = this.#samples.filter((sample) => sample.key === key)
    if (rows.length === 0) return { count: 0, medianMs: null, cacheHitRate: 0 }
    const sorted = rows.map((sample) => sample.durationMs).sort((a, b) => a - b)
    const middle = Math.floor(sorted.length / 2)
    const medianMs = sorted.length % 2 === 1 ? sorted[middle]! : (sorted[middle - 1]! + sorted[middle]!) / 2
    return { count: rows.length, medianMs, cacheHitRate: rows.filter((sample) => sample.cacheHit).length / rows.length }
  }
}


// Stop at a fixed entry count even for deeply nested node_modules. Never follow links.
export async function nativeAddonScan(root: string, limit = 6000): Promise<'found'|'absent'|'incomplete'> {
  const pending = [root]
  try {
    while (pending.length) {
      const directory = await opendir(pending.pop()!)
      for await (const item of directory) {
        if (--limit < 0 || item.isSymbolicLink()) return 'incomplete'
        if (item.isFile() && /[.]node$/i.test(item.name)) return 'found'
        if (item.isDirectory()) pending.push(join(directory.path, item.name))
      }
    }
    return 'absent'
  } catch { return 'incomplete' }
}

export function toolInventory(env: NodeJS.ProcessEnv = process.env) {
  const remote = inspectRemoteCapabilities(env)
  const gpu = inspectProfilers(env)
  return {
    remote: [remote.ssh && 'SSH', remote.wsl && 'WSL', remote.docker && 'Docker', remote.podman && 'Podman',
      remote.devcontainerCli && 'Dev Containers CLI'].filter((item): item is string => Boolean(item)),
    gpu: [gpu.renderDoc && 'RenderDoc', gpu.nsight && 'Nsight Systems', gpu.pix && 'PIX']
      .filter((item): item is string => Boolean(item))
  }
}
