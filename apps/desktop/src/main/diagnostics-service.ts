/**
 * Performance & Storage diagnostics (capacity management).
 *
 * Reports REAL measurements only: Electron process metrics injected from main, a
 * bounded walk of the app's own storage areas (with an honest `truncated` flag when
 * the cap is hit), and the disposable download/work residue the app itself creates.
 *
 * Cleanup is deliberately narrow: downloaded artifact archives and stale
 * provision/extension WORK directories only. Installed toolchains, extensions, the
 * database, checkpoints, logs and the user's workspace are NEVER touched — those are
 * user data or the app's durable truth, not cache.
 */

import { readdir, rm, stat } from 'node:fs/promises'
import { join } from 'node:path'

const MAX_FILES_PER_AREA = 20_000
const MAX_DEPTH = 12

export interface ProcessMetricLike {
  readonly pid: number
  readonly type: string
  readonly cpuPercent: number
  readonly workingSetBytes: number
}

export interface StorageArea {
  readonly id: 'logs' | 'database' | 'toolchains' | 'artifacts' | 'extensions' | 'blobs' | 'cache' | 'workspace'
  readonly path: string
  readonly bytes: number
  readonly files: number
  /** True when the walk hit MAX_FILES_PER_AREA; sizes are then a lower bound. */
  readonly truncated: boolean
}

export interface DiagnosticsSnapshot {
  readonly generatedAt: number
  readonly memory: {
    readonly workingSetBytes: number
    readonly cpuPercent: number
    readonly processes: readonly ProcessMetricLike[]
  }
  readonly storage: readonly StorageArea[]
  readonly disposable: { readonly path: string; readonly bytes: number; readonly files: number }
  readonly activeTasks: number
}

export interface CleanupResult {
  readonly removedBytes: number
  readonly removedFiles: number
  readonly notes: readonly string[]
}

export interface DiagnosticsServiceDependencies {
  readonly userDataPath: string
  readonly storeRoot: string
  readonly extensionsRoot: string
  readonly workspaceRoot: () => string | null
  readonly metrics: () => readonly ProcessMetricLike[]
  readonly activeTasks: () => number
  readonly now?: () => number
}

interface WalkResult {
  readonly bytes: number
  readonly files: number
  readonly truncated: boolean
}

/** Bounded, symlink-safe size walk. Missing paths are honestly zero. */
export async function walkSize(root: string, budget = MAX_FILES_PER_AREA): Promise<WalkResult> {
  let bytes = 0
  let files = 0
  let truncated = false
  const visit = async (dir: string, depth: number): Promise<void> => {
    if (truncated || depth > MAX_DEPTH) return
    let entries
    try {
      entries = await readdir(dir, { withFileTypes: true })
    } catch {
      return
    }
    for (const entry of entries) {
      if (files >= budget) {
        truncated = true
        return
      }
      const path = join(dir, entry.name)
      if (entry.isSymbolicLink()) continue
      if (entry.isDirectory()) {
        await visit(path, depth + 1)
        continue
      }
      if (!entry.isFile()) continue
      try {
        const info = await stat(path)
        bytes += info.size
        files += 1
      } catch {
        // A file that vanished mid-walk is simply not counted.
      }
    }
  }
  await visit(root, 0)
  return { bytes, files, truncated }
}

const DISPOSABLE_STORE_DIRECTORIES = ['.provision-work-', '.install-']
const DISPOSABLE_EXTENSION_DIRECTORIES = ['.install-', '.download-']

export class DiagnosticsService {
  readonly #deps: DiagnosticsServiceDependencies

  constructor(dependencies: DiagnosticsServiceDependencies) {
    this.#deps = dependencies
  }

  async snapshot(): Promise<DiagnosticsSnapshot> {
    const { userDataPath, storeRoot, extensionsRoot } = this.#deps
    const workspaceRoot = this.#deps.workspaceRoot()
    const [logs, database, toolchains, artifacts, extensions, blobs, cache, workspace] = await Promise.all([
      walkSize(join(userDataPath, 'logs')),
      walkSize(join(userDataPath, 'db')),
      walkSize(join(storeRoot, 'toolchains')),
      walkSize(join(storeRoot, 'artifacts')),
      walkSize(extensionsRoot),
      walkSize(join(userDataPath, 'blobs')),
      walkSize(join(userDataPath, 'Cache')),
      workspaceRoot === null ? Promise.resolve({ bytes: 0, files: 0, truncated: false }) : walkSize(workspaceRoot)
    ])
    const area = (id: StorageArea['id'], path: string, result: WalkResult): StorageArea => ({
      id,
      path,
      bytes: result.bytes,
      files: result.files,
      truncated: result.truncated
    })
    const disposable = await this.#disposableUsage()
    const metrics = this.#deps.metrics()
    return {
      generatedAt: (this.#deps.now ?? (() => Date.now()))(),
      memory: {
        workingSetBytes: metrics.reduce((sum, metric) => sum + metric.workingSetBytes, 0),
        cpuPercent: metrics.reduce((sum, metric) => sum + metric.cpuPercent, 0),
        processes: metrics
      },
      storage: [
        area('logs', join(userDataPath, 'logs'), logs),
        area('database', join(userDataPath, 'db'), database),
        area('toolchains', join(storeRoot, 'toolchains'), toolchains),
        area('artifacts', join(storeRoot, 'artifacts'), artifacts),
        area('extensions', extensionsRoot, extensions),
        area('blobs', join(userDataPath, 'blobs'), blobs),
        area('cache', join(userDataPath, 'Cache'), cache),
        area('workspace', workspaceRoot ?? '', workspace)
      ],
      disposable,
      activeTasks: this.#deps.activeTasks()
    }
  }

  async #disposableUsage(): Promise<DiagnosticsSnapshot['disposable']> {
    const artifactsPath = join(this.#deps.storeRoot, 'artifacts')
    const [artifacts, stale] = await Promise.all([
      walkSize(artifactsPath),
      this.#staleWorkDirectories()
    ])
    return {
      path: artifactsPath,
      bytes: artifacts.bytes + stale.bytes,
      files: artifacts.files + stale.files
    }
  }

  async #staleWorkDirectories(): Promise<WalkResult> {
    let bytes = 0
    let files = 0
    const scan = async (root: string, prefixes: readonly string[]): Promise<void> => {
      let entries
      try {
        entries = await readdir(root, { withFileTypes: true })
      } catch {
        return
      }
      for (const entry of entries) {
        if (!entry.isDirectory()) continue
        if (!prefixes.some((prefix) => entry.name.startsWith(prefix))) continue
        const measured = await walkSize(join(root, entry.name))
        bytes += measured.bytes
        files += measured.files
      }
    }
    await scan(this.#deps.storeRoot, DISPOSABLE_STORE_DIRECTORIES)
    await scan(this.#deps.extensionsRoot, DISPOSABLE_EXTENSION_DIRECTORIES)
    return { bytes, files, truncated: false }
  }

  /**
   * Delete ONLY the app's disposable residue. Returns what was freed and states what
   * was deliberately kept, so a user can trust the scope.
   */
  async cleanupDisposable(): Promise<CleanupResult> {
    const before = await this.#disposableUsage()
    const notes: string[] = []
    const removeChildren = async (root: string): Promise<void> => {
      let entries
      try {
        entries = await readdir(root)
      } catch {
        return
      }
      for (const entry of entries) {
        await rm(join(root, entry), { recursive: true, force: true }).catch(() => undefined)
      }
    }
    const removeStale = async (root: string, prefixes: readonly string[]): Promise<void> => {
      let entries
      try {
        entries = await readdir(root, { withFileTypes: true })
      } catch {
        return
      }
      for (const entry of entries) {
        if (!entry.isDirectory()) continue
        if (!prefixes.some((prefix) => entry.name.startsWith(prefix))) continue
        await rm(join(root, entry.name), { recursive: true, force: true }).catch(() => undefined)
      }
    }

    // 1. Downloaded archives (verified copies live on in the installed toolchains).
    await removeChildren(join(this.#deps.storeRoot, 'artifacts'))
    // 2. Stale installer work directories (temp extract/install areas).
    await removeStale(this.#deps.storeRoot, DISPOSABLE_STORE_DIRECTORIES)
    await removeStale(this.#deps.extensionsRoot, DISPOSABLE_EXTENSION_DIRECTORIES)
    notes.push('kept: installed toolchains, extensions, database, checkpoints, logs and the workspace')

    const after = await this.#disposableUsage()
    return {
      removedBytes: Math.max(0, before.bytes - after.bytes),
      removedFiles: Math.max(0, before.files - after.files),
      notes
    }
  }
}
