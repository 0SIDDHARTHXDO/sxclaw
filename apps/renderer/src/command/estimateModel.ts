// Scope Meter model (PRD §13.6) + the pre-launch task estimate it renders (§9.3 estimate
// preview, §9.13 accessible text). Pure + DOM-free so it runs under the renderer's node
// vitest env. The Command Center's <ScopeMeter> and <EstimatePreview> read these; the
// numbers are produced by the mock runtime (dev/mock-runtime) until the real agent runtime
// returns estimates.

/** Capability classes the estimate can surface (§9.3: Files, Browser, Spreadsheet, Email, Terminal). */
export type CapabilityClass = 'files' | 'browser' | 'spreadsheet' | 'email' | 'terminal'

export const CAPABILITY_LABEL: Record<CapabilityClass, string> = {
  files: 'Files',
  browser: 'Browser',
  spreadsheet: 'Spreadsheet',
  email: 'Email',
  terminal: 'Terminal',
}

/** A task-size estimate returned before launch. */
export interface Estimate {
  /** Predicted number of steps (>= 1). */
  steps: number
  /** Time range in whole minutes (min <= max). */
  minMinutes: number
  maxMinutes: number
  /** The task is expected to drive the computer (custody). */
  usesComputer: boolean
  /** At least one approval is expected mid-run ("will ask you"). */
  willAsk: boolean
  /** Capability classes the task will likely touch, in display order (<=5 shown). */
  capabilities: CapabilityClass[]
}

/** The four size buckets (§13.6). */
export type ScopeBucket = 'quick' | 'short' | 'multi' | 'long'

export const SCOPE_TICK_COUNT = 16

/** Steps -> bucket (§13.6 Buckets row). */
export function bucketForSteps(steps: number): ScopeBucket {
  if (steps <= 2) return 'quick'
  if (steps <= 6) return 'short'
  if (steps <= 15) return 'multi'
  return 'long'
}
/** Lit tick count per bucket (§13.6): quick 3, short 6, multi 10, long 14. */
export function litTickCount(bucket: ScopeBucket): number {
  switch (bucket) {
    case 'quick':
      return 3
    case 'short':
      return 6
    case 'multi':
      return 10
    case 'long':
      return 14
  }
}

/** One tick's rendered role in the meter. */
export interface ScopeTick {
  index: number
  lit: boolean
  /** volt-500: the last lit tick when the task uses computer control (§13.6 Extra marks). */
  computer: boolean
}

export interface ScopeMeterModel {
  /** 16 base ticks (§13.6). */
  ticks: ScopeTick[]
  /** An amber-400 tick appended AFTER the lit ticks when an approval is expected. */
  askTick: boolean
  bucket: ScopeBucket
}

/** Resolve the 16-tick meter for an estimate (null -> all unlit). */
export function scopeMeterModel(estimate: Estimate | null): ScopeMeterModel {
  if (!estimate) {
    return {
      ticks: Array.from({ length: SCOPE_TICK_COUNT }, (_, index) => ({ index, lit: false, computer: false })),
      askTick: false,
      bucket: 'quick',
    }
  }
  const bucket = bucketForSteps(estimate.steps)
  const lit = litTickCount(bucket)
  const lastLit = lit - 1
  const ticks = Array.from({ length: SCOPE_TICK_COUNT }, (_, index) => ({
    index,
    lit: index < lit,
    computer: estimate.usesComputer && index === lastLit,
  }))
  return { ticks, askTick: estimate.willAsk, bucket }
}
/** The bucket's human word for the accessible text (§9.13). */
export function bucketWord(bucket: ScopeBucket): string {
  switch (bucket) {
    case 'quick':
      return 'quick'
    case 'short':
      return 'short'
    case 'multi':
      return 'multi-step'
    case 'long':
      return 'long'
  }
}

/** Full "5 to 15 minutes" / "under 1 minute" phrase for aria text. */
export function minutesPhrase(estimate: Estimate): string {
  if (estimate.maxMinutes < 1) return 'under 1 minute'
  if (estimate.minMinutes === estimate.maxMinutes) {
    return `${estimate.minMinutes} ${estimate.minMinutes === 1 ? 'minute' : 'minutes'}`
  }
  return `${estimate.minMinutes} to ${estimate.maxMinutes} minutes`
}

/** Compact "5 to 15 min" for the on-screen meter label (§13.6 Label). */
function minutesShort(estimate: Estimate): string {
  if (estimate.maxMinutes < 1) return 'under 1 min'
  if (estimate.minMinutes === estimate.maxMinutes) return `${estimate.minMinutes} min`
  return `${estimate.minMinutes} to ${estimate.maxMinutes} min`
}

/** English list join: "a", "a and b", "a, b, and c". */
export function listPhrase(items: string[]): string {
  if (items.length === 0) return ''
  if (items.length === 1) return items[0] ?? ''
  if (items.length === 2) return `${items[0]} and ${items[1]}`
  return `${items.slice(0, -1).join(', ')}, and ${items[items.length - 1]}`
}

/** "About 8 steps, 5 to 15 min" — the meter's trailing label (§13.6). */
export function scopeMeterLabel(estimate: Estimate): string {
  return `About ${estimate.steps} step${estimate.steps === 1 ? '' : 's'}, ${minutesShort(estimate)}`
}

/** "About 4 steps" — the estimate preview's step phrase (§9.3). */
export function estimateStepsPhrase(estimate: Estimate): string {
  return `About ${estimate.steps} step${estimate.steps === 1 ? '' : 's'}`
}

/** Up to 5 capability classes shown in the estimate preview (§9.3). */
export function estimatePreviewCapabilities(estimate: Estimate): CapabilityClass[] {
  return estimate.capabilities.slice(0, 5)
}
/** Full tooltip / aria-label (§13.6 Tooltip, §9.3). */
export function estimateAriaLabel(estimate: Estimate): string {
  const parts: string[] = [
    `Estimated from similar tasks: about ${estimate.steps} step${
      estimate.steps === 1 ? '' : 's'
    }, ${minutesPhrase(estimate)}.`,
  ]
  if (estimate.capabilities.length > 0) {
    parts.push(`Uses ${listPhrase(estimate.capabilities.map((c) => CAPABILITY_LABEL[c]))}.`)
  }
  if (estimate.willAsk) {
    parts.push(estimate.capabilities.includes('email') ? 'Will ask before sending email.' : 'Will ask before sensitive actions.')
  }
  return parts.join(' ')
}

/** "Estimated: multi-step, 5 to 15 minutes" — the Scope Meter's exposed text (§9.13). */
export function estimateSummaryText(estimate: Estimate): string {
  return `Estimated: ${bucketWord(bucketForSteps(estimate.steps))}, ${minutesPhrase(estimate)}`
}
