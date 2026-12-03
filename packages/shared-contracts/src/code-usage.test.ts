import { describe, expect, it } from 'vitest'
import { buildTurnUsage, codeTurnUsageSchema, sumSessionUsage } from './code-usage'

describe('buildTurnUsage', () => {
  it('passes real provider-reported counts through verbatim', () => {
    const usage = buildTurnUsage({ inputTokens: 120, outputTokens: 40, totalTokens: 160 }, 1_450)
    expect(usage).toEqual({ inputTokens: 120, outputTokens: 40, totalTokens: 160, latencyMs: 1_450, costUsd: null })
  })

  it('derives total from input+output when the provider omitted a total', () => {
    const usage = buildTurnUsage({ inputTokens: 30, outputTokens: 12, totalTokens: 0 }, 900)
    expect(usage.totalTokens).toBe(42)
    expect(usage.inputTokens).toBe(30)
    expect(usage.outputTokens).toBe(12)
  })

  it('reports null tokens (not a misleading 0) when the provider was silent', () => {
    const usage = buildTurnUsage({ inputTokens: 0, outputTokens: 0, totalTokens: 0 }, 700)
    expect(usage.inputTokens).toBeNull()
    expect(usage.outputTokens).toBeNull()
    expect(usage.totalTokens).toBeNull()
    // Latency is still real and measured even when tokens are unavailable.
    expect(usage.latencyMs).toBe(700)
  })

  it('keeps a genuine 0 among non-zero siblings (provider DID report)', () => {
    const usage = buildTurnUsage({ inputTokens: 55, outputTokens: 0, totalTokens: 55 }, 300)
    expect(usage.outputTokens).toBe(0)
    expect(usage.inputTokens).toBe(55)
    expect(usage.totalTokens).toBe(55)
  })

  it('treats a null tally as unavailable but preserves the measured latency', () => {
    const usage = buildTurnUsage(null, 2_100)
    expect(usage.inputTokens).toBeNull()
    expect(usage.totalTokens).toBeNull()
    expect(usage.latencyMs).toBe(2_100)
  })

  it('never invents a cost (RULE A)', () => {
    expect(buildTurnUsage({ inputTokens: 9, outputTokens: 9, totalTokens: 18 }, 10).costUsd).toBeNull()
    expect(buildTurnUsage(null, 10).costUsd).toBeNull()
  })

  it('clamps a non-finite or non-positive latency to 0 and rounds a fractional one', () => {
    expect(buildTurnUsage(null, Number.NaN).latencyMs).toBe(0)
    expect(buildTurnUsage(null, -5).latencyMs).toBe(0)
    expect(buildTurnUsage(null, 12.7).latencyMs).toBe(13)
  })

  it('always produces a value the contract schema accepts', () => {
    expect(codeTurnUsageSchema.safeParse(buildTurnUsage({ inputTokens: 1, outputTokens: 2, totalTokens: 3 }, 5)).success).toBe(true)
    expect(codeTurnUsageSchema.safeParse(buildTurnUsage(null, 5)).success).toBe(true)
  })
})

describe('sumSessionUsage', () => {
  it('rolls up token counts and latency across the session turns', () => {
    const summary = sumSessionUsage([
      null, // user message
      buildTurnUsage({ inputTokens: 100, outputTokens: 40, totalTokens: 140 }, 1_200),
      null,
      buildTurnUsage({ inputTokens: 50, outputTokens: 30, totalTokens: 80 }, 800)
    ])
    expect(summary.inputTokens).toBe(150)
    expect(summary.outputTokens).toBe(70)
    expect(summary.totalTokens).toBe(220)
    expect(summary.latencyMs).toBe(2_000)
    expect(summary.turns).toBe(2)
    expect(summary.measuredTurns).toBe(2)
    expect(summary.costUsd).toBeNull()
  })

  it('counts a silent-provider turn but leaves token totals null (unavailable)', () => {
    const summary = sumSessionUsage([
      buildTurnUsage(null, 900),
      buildTurnUsage({ inputTokens: 0, outputTokens: 0, totalTokens: 0 }, 500)
    ])
    // Both turns ran (measured latency), but neither reported tokens.
    expect(summary.turns).toBe(2)
    expect(summary.measuredTurns).toBe(0)
    expect(summary.totalTokens).toBeNull()
    expect(summary.inputTokens).toBeNull()
    expect(summary.latencyMs).toBe(1_400)
  })

  it('sums only the turns that reported tokens when the session mixes silent and real turns', () => {
    const summary = sumSessionUsage([
      buildTurnUsage(null, 300),
      buildTurnUsage({ inputTokens: 20, outputTokens: 5, totalTokens: 25 }, 400)
    ])
    expect(summary.turns).toBe(2)
    expect(summary.measuredTurns).toBe(1)
    expect(summary.totalTokens).toBe(25)
    expect(summary.inputTokens).toBe(20)
    expect(summary.outputTokens).toBe(5)
  })

  it('is empty (zero turns) for a session with no recorded turns', () => {
    const summary = sumSessionUsage([null, undefined])
    expect(summary.turns).toBe(0)
    expect(summary.measuredTurns).toBe(0)
    expect(summary.totalTokens).toBeNull()
    expect(summary.latencyMs).toBe(0)
    expect(summary.costUsd).toBeNull()
  })

  it('never invents a session cost when no turn carried a price (RULE A)', () => {
    const summary = sumSessionUsage([
      buildTurnUsage({ inputTokens: 10, outputTokens: 10, totalTokens: 20 }, 100),
      buildTurnUsage({ inputTokens: 10, outputTokens: 10, totalTokens: 20 }, 100)
    ])
    expect(summary.costUsd).toBeNull()
  })
})
