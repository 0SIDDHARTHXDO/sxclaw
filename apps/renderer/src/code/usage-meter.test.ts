import { describe, expect, it } from 'vitest'
import type { CodeSessionUsage, CodeTurnUsage } from '@openassist/shared-contracts'
import { formatLatency, formatSessionUsage, formatTokenCount, formatTurnUsage } from './usage-meter'

const UNAVAILABLE = 'unavailable'

describe('formatTokenCount', () => {
  it('groups a real provider-reported count', () => {
    expect(formatTokenCount(1_234_567, UNAVAILABLE)).toBe('1,234,567')
    expect(formatTokenCount(42, UNAVAILABLE)).toBe('42')
  })

  it('shows the unavailable label for a null count, never a fabricated 0', () => {
    expect(formatTokenCount(null, UNAVAILABLE)).toBe(UNAVAILABLE)
  })

  it('shows a genuine reported 0 as "0", distinct from unavailable', () => {
    expect(formatTokenCount(0, UNAVAILABLE)).toBe('0')
  })
})

describe('formatLatency', () => {
  it('renders sub-second durations in milliseconds', () => {
    expect(formatLatency(0)).toBe('0 ms')
    expect(formatLatency(850)).toBe('850 ms')
  })

  it('renders seconds with one decimal under ten seconds', () => {
    expect(formatLatency(1_450)).toBe('1.5 s')
    expect(formatLatency(9_990)).toBe('10.0 s')
  })

  it('drops the decimal at or above ten seconds', () => {
    expect(formatLatency(12_300)).toBe('12 s')
  })

  it('never renders a negative or non-finite latency', () => {
    expect(formatLatency(-10)).toBe('0 ms')
    expect(formatLatency(Number.NaN)).toBe('0 ms')
  })
})

describe('formatTurnUsage', () => {
  it('formats a fully-reported turn', () => {
    const usage: CodeTurnUsage = { inputTokens: 120, outputTokens: 40, totalTokens: 160, latencyMs: 1_450, costUsd: null }
    const out = formatTurnUsage(usage, UNAVAILABLE)
    expect(out).toEqual({ total: '160', input: '120', output: '40', latency: '1.5 s', cost: UNAVAILABLE, hasTokens: true })
  })

  it('marks tokens unavailable when the provider was silent but keeps the real latency', () => {
    const usage: CodeTurnUsage = { inputTokens: null, outputTokens: null, totalTokens: null, latencyMs: 700, costUsd: null }
    const out = formatTurnUsage(usage, UNAVAILABLE)
    expect(out.total).toBe(UNAVAILABLE)
    expect(out.input).toBe(UNAVAILABLE)
    expect(out.latency).toBe('700 ms')
    expect(out.hasTokens).toBe(false)
  })

  it('never invents a cost (RULE A)', () => {
    const usage: CodeTurnUsage = { inputTokens: 9, outputTokens: 9, totalTokens: 18, latencyMs: 500, costUsd: null }
    expect(formatTurnUsage(usage, UNAVAILABLE).cost).toBe(UNAVAILABLE)
  })
})

describe('formatSessionUsage', () => {
  it('formats a session with real reported totals', () => {
    const summary: CodeSessionUsage = {
      inputTokens: 1_500, outputTokens: 620, totalTokens: 2_120, costUsd: null, latencyMs: 4_500, turns: 3, measuredTurns: 3
    }
    const out = formatSessionUsage(summary, UNAVAILABLE)
    expect(out.total).toBe('2,120')
    expect(out.input).toBe('1,500')
    expect(out.latency).toBe('4.5 s')
    expect(out.cost).toBe(UNAVAILABLE)
    expect(out.hasTokens).toBe(true)
  })

  it('marks tokens unavailable for an all-silent session but keeps the summed latency', () => {
    const summary: CodeSessionUsage = {
      inputTokens: null, outputTokens: null, totalTokens: null, costUsd: null, latencyMs: 1_400, turns: 2, measuredTurns: 0
    }
    const out = formatSessionUsage(summary, UNAVAILABLE)
    expect(out.total).toBe(UNAVAILABLE)
    expect(out.hasTokens).toBe(false)
    expect(out.latency).toBe('1.4 s')
  })
})
