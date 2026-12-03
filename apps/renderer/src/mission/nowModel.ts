// Now tab (Inspector) model (PRD §10.7). Pure + DOM-free (renderer node vitest env). Projects the
// runtime store into the Now tab's four sections: Current step (title + full rationale), Access
// Ledger (grouped by kind; "Data sent off-device" always present because its emptiness is
// information), Next (next step's title + why + "Then N more steps"), and Run facts (model, mode,
// agent profile, started at, cost). The grouping itself lives in runsStore (accessLedger); this
// module orders/labels the groups and derives the current/next steps and run facts so the NowTab
// component stays a thin projection. The residency→glyph mapping reuses the Action Row one.
import type {
  AccessLedger, LedgerItem, Mode, Residency, RunState, RunStore, StepState,
} from '../runtime'
import { getStep, isRunTerminal } from '../runtime'
import { formatBytes } from '../components/format-bytes'

/** Steps that are settled (no longer upcoming) — used to find the current/next unsettled step. */
const SETTLED: ReadonlySet<StepState['status']> = new Set(['done', 'skipped', 'failed'])

/** The step the run is on now (§10.7.1): the active step, else the first unsettled step. A terminal
 *  run has no "current" step — the Now tab yields to the Completion Summary there. */
export function currentStep(store: RunStore, run: RunState): StepState | undefined {
  if (isRunTerminal(run)) return undefined
  if (run.activeStepId) {
    const s = getStep(store, run.activeStepId)
    if (s) return s
  }
  for (const id of run.stepIds) {
    const s = getStep(store, id)
    if (s && !SETTLED.has(s.status)) return s
  }
  return undefined
}

/** The next upcoming step after the current one (§10.7.3). None on a terminal run or a last step. */
export function nextStep(store: RunStore, run: RunState): StepState | undefined {
  if (isRunTerminal(run)) return undefined
  const cur = currentStep(store, run)
  const from = cur ? run.stepIds.indexOf(cur.stepId) : -1
  for (let i = from + 1; i < run.stepIds.length; i += 1) {
    const s = getStep(store, run.stepIds[i]!)
    if (s) return s
  }
  return undefined
}

/** Steps still upcoming AFTER the next one — the "Then 2 more steps" line (§10.7.3). */
export function thenMoreCount(store: RunStore, run: RunState): number {
  const nxt = nextStep(store, run)
  if (!nxt) return 0
  const i = run.stepIds.indexOf(nxt.stepId)
  return Math.max(0, run.stepIds.length - (i + 1))
}

/** "Then 2 more steps" / "Then 1 more step" / null when the next step is the last one (§10.7.3). */
export function thenMoreText(n: number): string | null {
  if (n <= 0) return null
  return `Then ${n} more step${n === 1 ? '' : 's'}`
}

export type LedgerStripe = 'volt' | 'iris'

export interface LedgerGroupSpec {
  key: keyof AccessLedger
  label: string
  stripe?: LedgerStripe
  alwaysShow?: boolean
  emptyText?: string
}

/** Group order + labels for the Access Ledger (§10.7.2). Written rows carry a 2 px volt stripe,
 *  sent rows a 2 px iris stripe; "Data sent off-device" always appears (its emptiness is info). */
export const LEDGER_GROUP_SPECS: readonly LedgerGroupSpec[] = [
  { key: 'filesRead', label: 'Files read' },
  { key: 'filesWritten', label: 'Files written', stripe: 'volt' },
  { key: 'appsControlled', label: 'Apps controlled' },
  { key: 'sitesVisited', label: 'Sites visited' },
  { key: 'dataSentOffDevice', label: 'Data sent off-device', stripe: 'iris', alwaysShow: true, emptyText: 'Nothing has left this device' },
]

export interface LedgerGroup {
  key: keyof AccessLedger
  label: string
  stripe: LedgerStripe | undefined
  items: readonly LedgerItem[]
  count: number
  empty: boolean
  emptyText: string | undefined
}

/** Build the display groups (§10.7.2): a group appears when it has items OR is always-shown. */
export function ledgerGroups(ledger: AccessLedger): LedgerGroup[] {
  const out: LedgerGroup[] = []
  for (const spec of LEDGER_GROUP_SPECS) {
    const items = ledger[spec.key]
    if (items.length === 0 && !spec.alwaysShow) continue
    out.push({
      key: spec.key, label: spec.label, stripe: spec.stripe, items,
      count: items.length, empty: items.length === 0, emptyText: spec.emptyText,
    })
  }
  return out
}

const RESIDENCY_WORD: Record<Residency, string> = { local: 'On-device', lan: 'Local network', cloud: 'Cloud' }

/** Plain-text residency word for a ledger row's glyph label (§10.7.2 / accessibility rule 15). */
export const residencyWord = (r: Residency): string => RESIDENCY_WORD[r]

const MODE_WORD: Record<Mode, string> = { ask: 'Ask', plan: 'Plan', act: 'Act', autopilot: 'Autopilot' }

/** Run mode as a word for Run facts (§10.7.4); mirrors the Run Header's mode word. */
export const modeWord = (mode: Mode): string => MODE_WORD[mode]

export interface RunFacts {
  modeWord: string
  modelLabel: string
  profileLabel: string
  startedAtMs: number
  local: boolean
  costText: string
}

/** Run facts (§10.7.4): model, mode, agent profile, started at, cost. Local runs (no egress) show
 *  "On-device, no cost"; otherwise the bytes that left the device (we track egress, not tokens).
 *  `modelLabel` / `profileLabel` are resolved by the parent (ids alone are opaque); each falls back
 *  to the run's id, then an em dash. The component formats `startedAtMs` to a clock time. */
export function runFacts(run: RunState, modelLabel?: string, profileLabel?: string): RunFacts {
  const local = run.egressBytes <= 0
  return {
    modeWord: MODE_WORD[run.mode],
    modelLabel: modelLabel ?? (run.modelId || '—'),
    profileLabel: profileLabel ?? (run.profileId || '—'),
    startedAtMs: run.startedAtMs,
    local,
    costText: local ? 'On-device, no cost' : `${formatBytes(run.egressBytes)} sent off-device`,
  }
}
