// Performance-budget registry tests (PRD §7.9; §17 AC-11/12/16). Verifies the checker's
// max/min semantics, boundary equality, and that the constants match the §7.9 table
// verbatim — so a future edit that silently loosens a budget fails here.
import { describe, it, expect } from 'vitest'
import {
  PERF_BUDGETS,
  checkBudget,
  withinBudget,
  PALETTE_KEYSTROKE_10K_MS,
  PALETTE_OPEN_P95_MS,
  HOTKEY_TO_COMPOSER_MS,
  LIVE_RUN_MIN_FPS_TIER_A,
  type BudgetId,
} from './budgets'

describe('§7.9 budget constants match the PRD table', () => {
  it('pins the acceptance-criteria numbers verbatim', () => {
    expect(PERF_BUDGETS.coldStartTierA.limit).toBe(1800)
    expect(PERF_BUDGETS.coldStartTierC.limit).toBe(3000)
    expect(HOTKEY_TO_COMPOSER_MS).toBe(120) // AC-16
    expect(PERF_BUDGETS.keystrokePaintP95.limit).toBe(16)
    expect(PERF_BUDGETS.routeChange.limit).toBe(150)
    expect(PALETTE_OPEN_P95_MS).toBe(80) // AC-16
    expect(PALETTE_KEYSTROKE_10K_MS).toBe(30) // §16.4 M9 done-when
    expect(LIVE_RUN_MIN_FPS_TIER_A).toBe(55) // AC-12
    expect(PERF_BUDGETS.rendererMemIdle.limit).toBe(250)
    expect(PERF_BUDGETS.rendererMem1kRun.limit).toBe(450)
    expect(PERF_BUDGETS.idleCpu.limit).toBe(0.5)
    expect(PERF_BUDGETS.initialJsGzip.limit).toBe(4)
  })

  it('every budget carries a PRD ref and a well-formed direction/unit', () => {
    for (const b of Object.values(PERF_BUDGETS)) {
      expect(b.ref).toContain('§7.9')
      expect(['max', 'min']).toContain(b.direction)
      expect(['ms', 'fps', 'MB', 'percent']).toContain(b.unit)
      expect(b.limit).toBeGreaterThan(0)
    }
  })
})

describe('withinBudget / checkBudget semantics', () => {
  it('treats a "max" budget as value <= limit (boundary passes)', () => {
    expect(withinBudget(PERF_BUDGETS.paletteKeystroke10k, 29.9)).toBe(true)
    expect(withinBudget(PERF_BUDGETS.paletteKeystroke10k, 30)).toBe(true) // boundary
    expect(withinBudget(PERF_BUDGETS.paletteKeystroke10k, 30.1)).toBe(false)
  })

  it('treats a "min" budget as value >= limit (boundary passes)', () => {
    // Live-run fps must stay ABOVE-or-at 55 on Tier A.
    expect(withinBudget(PERF_BUDGETS.liveRunFpsTierA, 56)).toBe(true)
    expect(withinBudget(PERF_BUDGETS.liveRunFpsTierA, 55)).toBe(true) // boundary
    expect(withinBudget(PERF_BUDGETS.liveRunFpsTierA, 54)).toBe(false)
  })

  it('checkBudget returns a structured result', () => {
    const c = checkBudget('paletteOpenP95', 62)
    expect(c).toEqual({ id: 'paletteOpenP95', value: 62, limit: 80, unit: 'ms', direction: 'max', within: true })
  })

  it('covers every registered budget id', () => {
    const ids = Object.keys(PERF_BUDGETS) as BudgetId[]
    expect(ids.length).toBe(12)
    for (const id of ids) expect(checkBudget(id, 0).id).toBe(id)
  })
})
