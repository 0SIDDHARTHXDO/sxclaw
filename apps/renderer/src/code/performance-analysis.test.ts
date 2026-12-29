import { describe, expect, it } from 'vitest'
import {
  allocationWindow,
  distribution,
  gpuPasses,
  workerStats,
  lockCycle,
  retainedGroups
} from './performance-analysis'
import { readCounters } from './runtime-counters'

describe('Allocation comparisons', () => {
  const rows = [
    { id: 1, start: 0, end: 25, size: 64 },
    { id: 2, start: 25, end: -1, size: 32 },
    { id: 3, start: 28, end: 30, size: 96 },
    { id: 4, start: 25, end: 25, size: 4096 },
    { id: 5, start: 50, end: -1, size: 512 }
  ]
  it('treats release and reuse at the same instant atomically', () => {
    expect(allocationWindow(rows, 0, 25)).toMatchObject({
      initial: 64,
      current: 32,
      peak: 64,
      released: 64,
      transient: 4096,
      newLive: 32,
      delta: -32
    })
    expect(allocationWindow(rows, 25, 30)).toMatchObject({
      initial: 32,
      current: 32,
      peak: 128,
      peakTime: 28,
      newLive: 0,
      transient: 96
    })
    expect(allocationWindow(rows, 50, 50)).toMatchObject({ initial: 544, current: 544, peak: 544, count: 0 })
    expect(() => allocationWindow(rows, 40, 39)).toThrow()
  })
  it('matches an independent time-by-time oracle across overlapping and zero-length allocations', () => {
    const blocks = Array.from({ length: 3000 }, (_, i) => ({
      id: i,
      size: 1 + (i % 51),
      start: i % 70,
      end: i % 9 ? (i % 70) + (i % 21) : -1
    }))
    const live = (t: number) =>
      blocks.reduce((v, row) => v + (row.start <= t && (row.end < 0 || row.end > t) ? row.size : 0), 0)
    for (let i = 0; i < 65; i += 5) {
      const result = allocationWindow(blocks, i, i + 20)
      expect(result.delta).toBe(live(i + 20) - live(i))
      expect(result.peak).toBe(Math.max(...Array.from({ length: 21 }, (_, j) => live(i + j))))
      expect(result.newLive - result.released).toBe(result.delta)
    }
  })
})
describe('Timing analysis', () => {
  const series = (values: number[], name = 'D3D12 GPU elapsed (ms)', tags = 'pass=Shadows') =>
    readCounters(
      JSON.stringify({
        Events: values.map((value, i) => ({
          timestamp: new Date(i).toISOString(),
          name,
          value,
          provider: 'Native Windows',
          tags
        }))
      })
    )
  it('uses nearest ranks, original sample positions and strictly exceeded budgets', () => {
    const values = Array.from({ length: 100 }, (_, i) => 100 - i)
    const stats = gpuPasses(series(values), 95)
    expect(stats[0]).toMatchObject({ p95: 95, p99: 99, median: 50, worst: 100, slowest: 1, misses: 5, longest: 5 })
    expect(values[0]).toBe(100)
    expect(gpuPasses(series([1, 5, 7, 4, 8], 'Vulkan GPU elapsed (ms)'), 4)[0]).toMatchObject({ misses: 3, longest: 2, longestStart: 2, excessMs: 8 })
    expect(gpuPasses(series([0]), 0)).toEqual([])
    expect(distribution([])).toMatchObject({ count: 0, total: 0 })
  })
  it('does not combine unrelated scopes, workers or counters', () => {
    const stats = workerStats([
      ...series([1, 2], 'Lock wait (ms)', 'thread=2, scope=Queue'),
      ...series([8, 2], 'Lock held (ms)', 'thread=2, scope=Queue'),
      ...series([5], 'Lock wait (ms)', 'thread=2, scope=Submit'),
      ...series([10], 'Worker scope (ms)', 'thread=9, scope=Queue'),
      ...series([1000])
    ])
    expect(stats.map((s) => [s.id, s.scope, s.wait.total, s.held.total, s.work.total])).toEqual([
      ['2', 'Submit', 5, 0, 0],
      ['2', 'Queue', 3, 10, 0],
      ['9', 'Queue', 0, 0, 10]
    ])
  })
})

describe('Native risk analysis', () => {
  function trace(edges: [number, number][]) {
    return readCounters(
      JSON.stringify({
        Events: edges.map(([from, to]) => ({
          timestamp: '2026-01-01T00:00:00Z',
          provider: 'Native Windows',
          name: 'Lock order',
          tags: 'from=' + from + ', to=' + to + ', Cache -> Queue',
          value: 1
        }))
      })
    )
  }
  it('reports the cycle and excludes unrelated nesting', () => {
    expect(
      lockCycle(
        trace([
          [7, 1],
          [1, 2],
          [2, 3],
          [3, 1],
          [1, 4]
        ])
      )
    ).toHaveLength(3)
    expect(
      lockCycle(
        trace([
          [1, 2],
          [1, 3],
          [3, 2],
          [1, 2]
        ])
      )
    ).toEqual([])
    expect(lockCycle(trace([[1, 1]]))).toEqual([])
    expect(
      lockCycle(
        trace([
          [1, 2],
          [2, 1]
        ]).map((s) => ({ ...s, provider: 'custom' }))
      )
    ).toEqual([])
    expect(lockCycle(trace(Array.from({ length: 1800 }, (_, i) => [i + 1, i + 2])))).toEqual([])
  })
  it('ignores warmup bursts and blocks released before the end', () => {
    const blocks = [1, 28, 52, 77].map((start) => ({ id: start, start, size: 4096, end: -1 }))
    expect(retainedGroups(blocks, 0, 80)).toEqual([{ size: 4096, count: 4, bytes: 16384 }])
    expect(retainedGroups(blocks, 0, 1000)).toEqual([])
    expect(
      retainedGroups(
        blocks.map((b) => ({ ...b, end: 80 })),
        0,
        80
      )
    ).toEqual([])
    expect(retainedGroups(blocks, 0, 0)).toEqual([])
  })
})
