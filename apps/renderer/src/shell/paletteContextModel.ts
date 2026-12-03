// §12.3 palette live-context derivation. Pure + DOM-free (node-testable): given what the shell honestly
// knows about the surface BEHIND the palette — whether the Computer is in a live custody session, whether a
// run is executing, and which screen the Stage is on — it picks the single PaletteContext searchPalette
// should boost by (the engine's contextMultiplier takes exactly one). No Date.now / Math.random here.
//
// Precedence is by urgency, not by screen: a live custody session (take-over / hand-back are the highest-
// stakes actions when the agent is at the controls) wins over a merely-executing run (pause / stop), which in
// turn wins over the passive screen signal. Only then does the screen decide: the Command screen's primary
// surface IS the Composer (→ 'composer-focused', boosting model/mode/context commands), and the collection
// screens present a list (→ 'list-focused', boosting task/file results). Everywhere else → null (no boost —
// contextMultiplier then returns 1, so ranking is untouched: an honest no-op, never a faked boost).
import type { PaletteContext } from '../palette/commandRegistry'
import type { ScreenId } from './routerModel'

/** What the shell knows about the surface behind the palette (all deterministic — no clock). */
export interface PaletteContextInput {
  /** The Stage's current screen (parseRoute(path).screen). */
  screen: ScreenId
  /** Live 'running' tasks in the ledger (taskRunCounts(...).running). */
  runningCount: number
  /** True while the Computer is in a live custody session (isCustodyEngaged(custody)). */
  custodyEngaged: boolean
}

/** The collection screens whose primary content is a list — 'list-focused' boosts task + file results. */
const LIST_SCREENS: ReadonlySet<ScreenId> = new Set<ScreenId>([
  'tasks', 'files', 'context', 'automations', 'skills', 'agents', 'models', 'workspaces',
])

/** Resolve the one §12.3 context to boost by, or null when the shell has no honest signal. */
export function derivePaletteContext(input: PaletteContextInput): PaletteContext | null {
  if (input.custodyEngaged) return 'run-custody'
  if (input.runningCount > 0) return 'run-live'
  if (input.screen === 'command') return 'composer-focused'
  if (LIST_SCREENS.has(input.screen)) return 'list-focused'
  return null
}
