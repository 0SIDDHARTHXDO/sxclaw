// Performance-budget registry (PRD §7.9; M10 done-when "Performance budgets (7.9)").
// A single typed source of truth for every §7.9 number, plus a pure checker, so perf
// tests and the frame monitor reference one place instead of re-hardcoding thresholds,
// and the §17 acceptance criteria (AC-11 all budgets, AC-12 stress fps, AC-16 hotkey +
// palette open) can assert against it. DOM-free + deterministic. Measuring a live value
// against a budget is the DOM/harness layer's job; this module only holds the limits and
// says whether a measurement is within one.

/** A budget is a one-sided limit: a max the value must stay under, or a min it must stay above. */
export type BudgetDirection = 'max' | 'min'
export type BudgetUnit = 'ms' | 'fps' | 'MB' | 'percent'

export interface PerfBudget {
  id: string
  /** Human label from the §7.9 table. */
  label: string
  /** The limit value in `unit`. */
  limit: number
  unit: BudgetUnit
  /** 'max': value must be <= limit. 'min': value must be >= limit. */
  direction: BudgetDirection
  /** PRD reference and any acceptance-criteria id this backs. */
  ref: string
}

// §7.9 table, one constant per row (conditional rows split by condition).
export const COLD_START_TIER_A_MS = 1800
export const COLD_START_TIER_C_MS = 3000
export const HOTKEY_TO_COMPOSER_MS = 120
export const KEYSTROKE_PAINT_P95_MS = 16
export const ROUTE_CHANGE_MS = 150
export const PALETTE_OPEN_P95_MS = 80
export const PALETTE_KEYSTROKE_10K_MS = 30
export const LIVE_RUN_MIN_FPS_TIER_A = 55
export const RENDERER_MEM_IDLE_MB = 250
export const RENDERER_MEM_1K_RUN_MB = 450
export const IDLE_CPU_MAX_PERCENT = 0.5
export const INITIAL_JS_GZIP_MB = 4

export const PERF_BUDGETS = {
  coldStartTierA: { id: 'coldStartTierA', label: 'Cold start to interactive Command Center (Tier A, SSD)', limit: COLD_START_TIER_A_MS, unit: 'ms', direction: 'max', ref: '§7.9; AC-11' },
  coldStartTierC: { id: 'coldStartTierC', label: 'Cold start to interactive Command Center (Tier C)', limit: COLD_START_TIER_C_MS, unit: 'ms', direction: 'max', ref: '§7.9; AC-11' },
  hotkeyToComposer: { id: 'hotkeyToComposer', label: 'Global hotkey to Composer focused (app in tray)', limit: HOTKEY_TO_COMPOSER_MS, unit: 'ms', direction: 'max', ref: '§7.9; AC-16' },
  keystrokePaintP95: { id: 'keystrokePaintP95', label: 'Keystroke to paint in Composer (p95)', limit: KEYSTROKE_PAINT_P95_MS, unit: 'ms', direction: 'max', ref: '§7.9' },
  routeChange: { id: 'routeChange', label: 'Route change to first paint of the new screen', limit: ROUTE_CHANGE_MS, unit: 'ms', direction: 'max', ref: '§7.9' },
  paletteOpenP95: { id: 'paletteOpenP95', label: 'Command Palette open (p95)', limit: PALETTE_OPEN_P95_MS, unit: 'ms', direction: 'max', ref: '§7.9; AC-16' },
  paletteKeystroke10k: { id: 'paletteKeystroke10k', label: 'Palette results per keystroke with 10,000 items', limit: PALETTE_KEYSTROKE_10K_MS, unit: 'ms', direction: 'max', ref: '§7.9; §16.4 M9' },
  liveRunFpsTierA: { id: 'liveRunFpsTierA', label: 'Live run with 50 events/s stays above (Tier A)', limit: LIVE_RUN_MIN_FPS_TIER_A, unit: 'fps', direction: 'min', ref: '§7.9; AC-12' },
  rendererMemIdle: { id: 'rendererMemIdle', label: 'Renderer memory, idle', limit: RENDERER_MEM_IDLE_MB, unit: 'MB', direction: 'max', ref: '§7.9' },
  rendererMem1kRun: { id: 'rendererMem1kRun', label: 'Renderer memory, 1,000-action run open', limit: RENDERER_MEM_1K_RUN_MB, unit: 'MB', direction: 'max', ref: '§7.9' },
  idleCpu: { id: 'idleCpu', label: 'CPU when idle and visible', limit: IDLE_CPU_MAX_PERCENT, unit: 'percent', direction: 'max', ref: '§7.9; AC-13' },
  initialJsGzip: { id: 'initialJsGzip', label: 'Initial renderer JavaScript (gzipped)', limit: INITIAL_JS_GZIP_MB, unit: 'MB', direction: 'max', ref: '§7.9' },
} as const satisfies Record<string, PerfBudget>

export type BudgetId = keyof typeof PERF_BUDGETS

export interface BudgetCheck {
  id: BudgetId
  value: number
  limit: number
  unit: BudgetUnit
  direction: BudgetDirection
  within: boolean
}

/** Whether a measured value satisfies a budget (max: value <= limit; min: value >= limit). */
export function withinBudget(budget: PerfBudget, value: number): boolean {
  return budget.direction === 'max' ? value <= budget.limit : value >= budget.limit
}

/** Check a measured value against a named budget, returning a structured result. */
export function checkBudget(id: BudgetId, value: number): BudgetCheck {
  const b = PERF_BUDGETS[id]
  return { id, value, limit: b.limit, unit: b.unit, direction: b.direction, within: withinBudget(b, value) }
}
