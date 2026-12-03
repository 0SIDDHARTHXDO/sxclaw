/**
 * SDK & Toolchain Manager listing model (master prompt phase 1.2).
 *
 * Pure mapping from the SIGNED catalog's entries plus the machine's real toolchain
 * rows to one honest status per entry:
 *   installed   a healthy/outdated MANAGED (store) copy exists  → no download needed
 *   system      a healthy detected copy exists (PATH/standard/…) → reuse note, install optional
 *   available   nothing compatible is present                   → Install may run
 *   manual-only the entry's verification method cannot be performed by this build
 *   unsupported the entry does not target this platform
 *
 * It never invents a version (catalog entries carry no version field; the probed
 * toolchain's version is shown instead) and never marks an entry installed because a
 * DISCOVERY row exists — only a passing probe counts (ER1).
 */

import { envToolIdSchema, type EnvCatalog, type EnvToolId, type EnvToolchain } from '@openassist/shared-contracts'

export type SdkEntryState = 'installed' | 'system' | 'available' | 'manual-only' | 'unsupported'

type CatalogEntries = { readonly toolchains: EnvCatalog['toolchains'] }

export interface SdkEntryStatus {
  readonly entry: EnvCatalog['toolchains'][number]
  /** The runtime this entry installs, when the id/tool resolves to a known tool. */
  readonly tool: EnvToolId | null
  readonly state: SdkEntryState
  /** The managed store toolchain that satisfies the entry, if any. */
  readonly managed: EnvToolchain | null
  /** A healthy detected system copy for the same runtime, if any. */
  readonly system: EnvToolchain | null
}

const MANUAL_VERIFY = new Set(['shasums+gpg', 'sha256-index'])
const HEALTHY = new Set(['healthy', 'outdated'])

const bestHealthy = (rows: readonly EnvToolchain[], tool: EnvToolId, managed: boolean): EnvToolchain | null => {
  let best: EnvToolchain | null = null
  for (const row of rows) {
    if (row.tool !== tool || !HEALTHY.has(row.health)) continue
    if (managed ? row.source !== 'store' : row.source === 'store') continue
    // Prefer a probed version when several satisfy; otherwise first wins.
    if (best === null || (best.version === null && row.version !== null)) best = row
  }
  return best
}

/** The runtime id for an entry: explicit `tool`, else the legacy id==tool form. */
export function entryTool(entry: EnvCatalog['toolchains'][number]): EnvToolId | null {
  const explicit = entry.tool
  if (explicit !== undefined) return explicit
  const parsed = envToolIdSchema.safeParse(entry.id)
  return parsed.success ? parsed.data : null
}

export function sdkEntryStatuses(
  catalog: CatalogEntries | null,
  toolchains: readonly EnvToolchain[],
  platform: string
): readonly SdkEntryStatus[] {
  if (catalog === null) return []
  return catalog.toolchains.map((entry) => {
    const tool = entryTool(entry)
    const managed = tool === null ? null : bestHealthy(toolchains, tool, true)
    const system = tool === null ? null : bestHealthy(toolchains, tool, false)
    let state: SdkEntryState
    if (!(entry.platforms as readonly string[]).includes(platform)) state = 'unsupported'
    else if (MANUAL_VERIFY.has(entry.verify.type)) state = 'manual-only'
    else if (managed !== null) state = 'installed'
    else if (system !== null) state = 'system'
    else state = 'available'
    return { entry, tool, state, managed, system }
  })
}

/** A non-terminal job targeting this entry means its install is already in flight. */
export function entryInstalling(
  entryId: string,
  jobs: ReadonlyArray<{ readonly target: string; readonly state: string }>
): boolean {
  const terminal = new Set(['ready', 'failed', 'cancelled', 'denied'])
  return jobs.some((job) => job.target === entryId && !terminal.has(job.state))
}
