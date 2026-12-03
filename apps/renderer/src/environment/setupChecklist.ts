/**
 * E6 first-run setup model — the machine checklist (Git required, Node/Python
 * recommended), derived ONLY from real probed toolchain rows.
 *
 * Honesty rules this module enforces:
 *  - a check can only pass through a toolchain whose health came from a PASSING probe
 *    (healthy or outdated); discovery alone is never a checkmark (ER1);
 *  - no candidates at all is "missing" — never an invented ✓ or a guessed version;
 *  - the checklist is check → status → guidance. This build has no auto-install step
 *    for these tools (managed runtimes are guided), so the surface must not promise one.
 */

import type { EnvToolchain } from '@openassist/shared-contracts'
import type { EnvToolId } from '@openassist/shared-contracts'

export interface SetupCheckRow {
  readonly tool: EnvToolId
  readonly present: boolean
  /** The best candidate's health word, or 'missing' when no candidate exists. */
  readonly health: 'healthy' | 'outdated' | 'missing' | 'unverified' | 'broken' | 'incompatible' | 'misconfigured' | 'permission-denied'
  readonly version: string | null
  readonly path: string | null
}

const HEALTH_RANK: Record<SetupCheckRow['health'], number> = {
  healthy: 6,
  outdated: 5,
  unverified: 4,
  misconfigured: 3,
  broken: 2,
  incompatible: 1,
  'permission-denied': 0,
  missing: -1
}

const bestCandidate = (toolchains: readonly EnvToolchain[], tool: EnvToolId): EnvToolchain | null => {
  let best: EnvToolchain | null = null
  for (const candidate of toolchains) {
    if (candidate.tool !== tool) continue
    if (best === null || HEALTH_RANK[candidate.health] > HEALTH_RANK[best.health]) best = candidate
  }
  return best
}

/** One row per required/recommended tool, in Git → Node → Python order. */
export function setupChecklistRows(toolchains: readonly EnvToolchain[]): readonly SetupCheckRow[] {
  const rows: SetupCheckRow[] = []
  for (const tool of ['git', 'node', 'python'] as const) {
    const best = bestCandidate(toolchains, tool)
    if (best === null) {
      rows.push({ tool, present: false, health: 'missing', version: null, path: null })
      continue
    }
    rows.push({
      tool,
      present: best.health === 'healthy' || best.health === 'outdated',
      health: best.health,
      version: best.version,
      path: best.path
    })
  }
  return rows
}

/** True when the first-run screen has something real to say (a tool is not proved). */
export function checklistNeedsAttention(rows: readonly SetupCheckRow[]): boolean {
  return rows.some((row) => !row.present)
}

/**
 * Whether the card should OPEN BY ITSELF: a tool is absent, or a real probe FAILS.
 * `unverified` means a probe is still running — auto-opening on it would nag every
 * launch before the background check finishes; the card opens on a real verdict.
 */
export function checklistRequiresSetup(rows: readonly SetupCheckRow[]): boolean {
  return rows.some(
    (row) => row.health === 'missing' || (!row.present && row.health !== 'unverified')
  )
}
