import type { Series } from './runtime-counters'

export type Block = { start: number; end: number; size: number; id: number }
// Half-open block lifetimes make reuse at the exact time of release unambiguous.
export function allocationWindow(rows: readonly Block[], start: number, end: number) {
  if (start < 0 || end < start || !Number.isSafeInteger(start) || !Number.isSafeInteger(end))
    throw Error('Invalid allocation interval.')
  const transitions = new Map<number, number>()
  const add = (t: number, n: number) => transitions.set(t, (transitions.get(t) ?? 0) + n)
  let initial = 0,
    newLive = 0,
    released = 0,
    transient = 0
  const survivors: Block[] = []
  for (const row of rows) {
    if (row.start > end || (row.end !== -1 && row.end <= start)) continue
    const existed = row.start <= start
    const live = row.end === -1 || row.end > end
    if (existed) initial += row.size
    else add(row.start, row.size)
    if (!live) add(row.end, -row.size)
    if (existed && !live) released += row.size
    if (!existed && live) {
      newLive += row.size
      survivors.push(row)
    }
    if (!existed && !live) transient += row.size
  }
  let current = initial,
    peak = current,
    peakTime = start
  const changes = Array.from(transitions).sort((a, b) => a[0] - b[0])
  for (const [at, delta] of changes) {
    current += delta
    if (current > peak) {
      peak = current
      peakTime = at
    }
  }
  survivors.sort((a, b) => b.size - a.size || a.start - b.start)
  return {
    initial,
    current,
    peak,
    peakTime,
    newLive,
    released,
    transient,
    delta: current - initial,
    count: survivors.length,
    largest: survivors.slice(0, 5)
  }
}

export function distribution(values: number[]) {
  const ordered = values.filter((n) => Number.isFinite(n) && n >= 0).sort((a, b) => a - b)
  const rank = (q: number) => ordered[Math.ceil(q * ordered.length) - 1] ?? 0
  return {
    count: ordered.length,
    median: rank(0.5),
    p95: rank(0.95),
    p99: rank(0.99),
    worst: rank(1),
    total: ordered.reduce((sum, n) => sum + n, 0)
  }
}
export function gpuPasses(rows: readonly Series[], budget: number) {
  if (!Number.isFinite(budget) || budget <= 0) return []
  return rows
    .filter((row) => /(?:^| )GPU elapsed \(ms\)$/u.test(row.name))
    .map((row) => {
      const stats = distribution(row.points.map((p) => p.value))
      let misses = 0,
        streak = 0,
        longest = 0,
        slowest = -1,
        excessMs = 0,
        longestStart = 0
      for (const [i, p] of row.points.entries()) {
        if (!Number.isFinite(p.value) || p.value < 0) {
          streak = 0
          continue
        }
        if (p.value > budget) {
          misses++
          excessMs += p.value - budget
          if (++streak > longest) {
            longest = streak
            longestStart = i + 2 - streak
          }
        } else streak = 0
        if (slowest === -1 || p.value > row.points[slowest]!.value) slowest = i
      }
      return {
        key: row.key,
        label: row.name.replace('GPU elapsed (ms)', '').trim() + ' ' + row.tags.replace(/^pass=/u, ''),
        ...stats,
        misses,
        longest,
        excessMs, longestStart,
        slowest: slowest + 1
      }
    })
    .filter((p) => p.count > 0)
    .sort((a, b) => b.p95 - a.p95)
}
export function workerStats(rows: readonly Series[]) {
  const groups = new Map<string, { id: string; scope: string; work: number[]; wait: number[]; held: number[] }>()
  for (const row of rows) {
    const match = /^thread=(\d+), scope=(.*)$/u.exec(row.tags)
    if (!match || row.provider !== 'Native Windows') continue
    const field =
      row.name === 'Worker scope (ms)'
        ? 'work'
        : row.name === 'Lock wait (ms)'
          ? 'wait'
          : row.name === 'Lock held (ms)'
            ? 'held'
            : null
    if (!field) continue
    const group = groups.get(row.tags) ?? {
      id: match[1]!,
      scope: match[2]!,
      work: [] as number[],
      wait: [] as number[],
      held: [] as number[]
    }
    for (const p of row.points) group[field].push(p.value)
    groups.set(row.tags, group)
  }
  return Array.from(groups.values(), (g) => ({
    id: g.id,
    scope: g.scope,
    work: distribution(g.work),
    wait: distribution(g.wait),
    held: distribution(g.held)
  })).sort((a, b) => b.wait.total - a.wait.total || b.work.total - a.work.total)
}

// A cycle is evidence of inconsistent ordering, not a live wait-for graph.
// Iterative traversal keeps imported recordings off the JS recursion stack.
export function lockCycle(rows: readonly Series[]) {
  const graph = new Map<string, Map<string, Series>>()
  for (const row of rows) {
    if (row.provider !== 'Native Windows' || row.name !== 'Lock order') continue
    const match = /^from=([1-9]\d{0,8}), to=([1-9]\d{0,8}), /u.exec(row.tags)
    if (!match) continue
    const from = match[1]!,
      to = match[2]!
    if (from === to) continue
    const edges = graph.get(from) ?? new Map<string, Series>()
    edges.set(to, row)
    graph.set(from, edges)
  }
  const visited = new Set<string>()
  const active = new Map<string, number>()
  for (const root of graph.keys()) {
    if (visited.has(root)) continue
    const path: { id: string; edges: Iterator<[string, Series]>; via?: Series }[] = []
    const push = (id: string, via?: Series) => {
      active.set(id, path.length)
      visited.add(id)
      path.push({ id, edges: (graph.get(id) ?? new Map<string, Series>()).entries(), ...(via ? { via } : {}) })
    }
    push(root)
    while (path.length) {
      const next = path.at(-1)!.edges.next()
      if (next.done) {
        active.delete(path.pop()!.id)
        continue
      }
      const [id, edge] = next.value
      const i = active.get(id)
      if (i !== undefined) return [...path.slice(i + 1).map((node) => node.via!), edge]
      if (!visited.has(id)) push(id, edge)
    }
  }
  return []
}

// Count surviving allocations of equal size created throughout a window.
// The distribution test distinguishes repeat growth from a single warm-up burst.
export function retainedGroups(rows: readonly Block[], start: number, end: number) {
  const groups = new Map<number, { size: number; count: number; buckets: Set<number> }>()
  if (end <= start) return []
  for (const block of rows) {
    if (block.start <= start || block.start > end || block.size === 0 || (block.end !== -1 && block.end <= end))
      continue
    const group = groups.get(block.size) ?? { size: block.size, count: 0, buckets: new Set<number>() }
    group.count++
    group.buckets.add(Math.min(3, Math.floor(4 * ((block.start - start) / (end - start)))))
    groups.set(block.size, group)
  }
  return Array.from(groups.values())
    .filter((g) => g.buckets.size >= 3 && g.count >= 4)
    .map((g) => ({ size: g.size, count: g.count, bytes: g.size * g.count }))
    .sort((a, b) => b.bytes - a.bytes)
    .slice(0, 5)
}
