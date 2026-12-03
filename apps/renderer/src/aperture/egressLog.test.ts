import { describe, expect, it } from 'vitest'
import {
  effectiveEgressSummary,
  formatEgressBytes,
  formatEgressClock,
  sortCallsNewestFirst,
  summarizeEgress,
  type EgressCall,
} from './egressLog'

const call = (id: string, destination: string, bytes: number, at: number, model = 'm'): EgressCall => ({
  id,
  destination,
  model,
  bytes,
  at,
})

describe('summarizeEgress', () => {
  it('totals bytes and calls across the session', () => {
    const s = summarizeEgress([call('a', 'Anthropic', 1000, 3), call('b', 'OpenAI', 500, 2)])
    expect(s.totalBytes).toBe(1500)
    expect(s.totalCalls).toBe(2)
  })

  it('rolls calls up by destination and orders by bytes desc, then name', () => {
    const s = summarizeEgress([
      call('a', 'Anthropic', 300, 1),
      call('b', 'OpenAI', 900, 2),
      call('c', 'Anthropic', 300, 3),
      call('d', 'Zed', 300, 4),
    ])
    expect(s.destinations.map((d) => d.destination)).toEqual(['OpenAI', 'Anthropic', 'Zed'])
    const anthropic = s.destinations.find((d) => d.destination === 'Anthropic')
    expect(anthropic).toMatchObject({ bytes: 600, calls: 2 })
    // 300 vs 300 tie broken by name ascending → Anthropic before Zed.
    expect(s.destinations[1]?.destination).toBe('Anthropic')
    expect(s.destinations[2]?.destination).toBe('Zed')
  })

  it('computes each destination share of the total', () => {
    const s = summarizeEgress([call('a', 'A', 750, 1), call('b', 'B', 250, 2)])
    expect(s.destinations.find((d) => d.destination === 'A')?.share).toBeCloseTo(0.75)
    expect(s.destinations.reduce((n, d) => n + d.share, 0)).toBeCloseTo(1)
  })

  it('floors malformed byte counts to zero rather than corrupting the total', () => {
    const s = summarizeEgress([call('a', 'A', -5, 1), call('b', 'A', Number.NaN, 2), call('c', 'A', 100, 3)])
    expect(s.totalBytes).toBe(100)
    expect(s.totalCalls).toBe(3)
  })

  it('is empty for no calls, with no divide-by-zero shares', () => {
    const s = summarizeEgress([])
    expect(s).toEqual({ totalBytes: 0, totalCalls: 0, destinations: [] })
  })
})

describe('sortCallsNewestFirst', () => {
  it('orders by timestamp descending without mutating the input', () => {
    const input = [call('a', 'A', 1, 10), call('b', 'B', 1, 30), call('c', 'C', 1, 20)]
    const sorted = sortCallsNewestFirst(input)
    expect(sorted.map((c) => c.id)).toEqual(['b', 'c', 'a'])
    expect(input.map((c) => c.id)).toEqual(['a', 'b', 'c'])
  })
})

describe('formatEgressBytes', () => {
  it('shows 0 B for nothing and clamps negatives', () => {
    expect(formatEgressBytes(0)).toBe('0 B')
    expect(formatEgressBytes(-100)).toBe('0 B')
  })
})

describe('formatEgressClock', () => {
  it('renders zero-padded local 24-hour HH:MM', () => {
    // Built from local components so the round-trip is timezone-independent.
    const at = new Date(2026, 0, 2, 3, 7).getTime()
    expect(formatEgressClock(at)).toBe('03:07')
    expect(formatEgressClock(new Date(2026, 0, 2, 14, 30).getTime())).toBe('14:30')
  })
})

describe('effectiveEgressSummary (AC-07)', () => {
  it('reads 0 B with Keep-everything-on-device on, whatever the raw calls hold', () => {
    const raw = summarizeEgress([call('a', 'Anthropic', 5000, 1), call('b', 'OpenAI', 2000, 2)])
    const gated = effectiveEgressSummary(raw, true)
    expect(gated).toEqual({ totalBytes: 0, totalCalls: 0, destinations: [] })
  })

  it('passes the summary through untouched when cloud is allowed', () => {
    const raw = summarizeEgress([call('a', 'Anthropic', 5000, 1)])
    expect(effectiveEgressSummary(raw, false)).toBe(raw)
  })
})
