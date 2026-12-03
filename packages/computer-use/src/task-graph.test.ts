import { describe, it, expect } from 'vitest'
import { TaskGraph, seedDesktopPlan } from './task-graph'
import type { TaskNode, TaskNodeStatus } from './task-graph'

function node(
  id: string,
  dependsOn: readonly string[] = [],
  status: TaskNodeStatus = 'pending'
): TaskNode {
  return { id, title: `T-${id}`, detail: `detail-${id}`, status, dependsOn }
}

function graphOf(...nodes: TaskNode[]): TaskGraph {
  const graph = new TaskGraph()
  for (const entry of nodes) graph.add(entry)
  return graph
}

describe('TaskGraph.add / nodes getter', () => {
  it('keeps nodes in insertion order', () => {
    const graph = graphOf(node('a'), node('b'), node('c'))
    expect(graph.nodes.map((n) => n.id)).toEqual(['a', 'b', 'c'])
  })

  it('throws on a duplicate node id', () => {
    const graph = graphOf(node('a'))
    expect(() => graph.add(node('a'))).toThrow(/Duplicate task node a/)
  })
})
describe('TaskGraph.nextRunnable', () => {
  it('returns a pending node that has no dependencies', () => {
    expect(graphOf(node('a')).nextRunnable()?.id).toBe('a')
  })

  it('returns null when no node is pending', () => {
    const graph = graphOf(node('a', [], 'verified'), node('b', [], 'failed'))
    expect(graph.nextRunnable()).toBeNull()
  })

  it('skips a node whose dependency is not yet verified', () => {
    // a is running (not pending) so not itself runnable; b depends on the unverified a.
    const graph = graphOf(node('a', [], 'running'), node('b', ['a']))
    expect(graph.nextRunnable()).toBeNull()
  })

  it('runs a node once its dependency is verified', () => {
    const graph = graphOf(node('a', [], 'verified'), node('b', ['a']))
    expect(graph.nextRunnable()?.id).toBe('b')
  })

  it('treats a dependency on a missing node as permanently blocking', () => {
    expect(graphOf(node('b', ['ghost'])).nextRunnable()).toBeNull()
  })

  it('returns the first runnable node in insertion order', () => {
    const graph = graphOf(node('a', [], 'verified'), node('b'), node('c'))
    expect(graph.nextRunnable()?.id).toBe('b')
  })

  it('skips non-pending nodes even when dependencies are satisfied', () => {
    const graph = graphOf(node('a', [], 'skipped'), node('b', [], 'verified'))
    expect(graph.nextRunnable()).toBeNull()
  })
})
describe('TaskGraph.mark / journal', () => {
  it('updates status and appends an "id:status" journal entry', () => {
    const graph = graphOf(node('a'))
    graph.mark('a', 'running')
    expect(graph.nodes[0]?.status).toBe('running')
    expect(graph.journal).toEqual(['a:running'])
  })

  it('includes the note in the journal entry when one is given', () => {
    const graph = graphOf(node('a'))
    graph.mark('a', 'failed', 'boom')
    expect(graph.journal).toEqual(['a:failed:boom'])
  })

  it('is a no-op for an unknown id (no throw, no status change, no journal entry)', () => {
    const graph = graphOf(node('a'))
    expect(() => graph.mark('missing', 'verified')).not.toThrow()
    expect(graph.journal).toEqual([])
    expect(graph.nodes[0]?.status).toBe('pending')
  })
})

describe('TaskGraph.checkpoint', () => {
  it('records a checkpoint and journals it with the explicit timestamp', () => {
    const graph = graphOf(node('a'))
    const point = graph.checkpoint('a', 'after a', 3, 1000)
    expect(point).toEqual({ at: 1000, nodeId: 'a', summary: 'after a', revision: 3 })
    expect(graph.checkpoints).toEqual([{ at: 1000, nodeId: 'a', summary: 'after a', revision: 3 }])
    expect(graph.journal).toEqual(['checkpoint:a:after a'])
  })
})
describe('TaskGraph.restore', () => {
  it('rewinds to a node: earlier nodes verified, the node and later nodes pending', () => {
    const graph = graphOf(node('a'), node('b', ['a']), node('c', ['b']), node('d', ['c']))
    for (const id of ['a', 'b', 'c', 'd']) graph.mark(id, 'verified')
    const point = graph.checkpoint('c', 'redo from c', 1, 5)
    graph.restore(point)
    const byId = Object.fromEntries(graph.nodes.map((n) => [n.id, n.status]))
    expect(byId).toEqual({ a: 'verified', b: 'verified', c: 'pending', d: 'pending' })
    // the rewound node becomes the next runnable (its deps are verified again)
    expect(graph.nextRunnable()?.id).toBe('c')
  })

  it('marks every node verified when the checkpoint node is not in the graph', () => {
    const graph = graphOf(node('a'), node('b'))
    graph.restore({ at: 0, nodeId: 'ghost', summary: '', revision: 0 })
    expect(graph.nodes.map((n) => n.status)).toEqual(['verified', 'verified'])
  })
})

describe('TaskGraph serialize / deserialize', () => {
  it('round-trips nodes, journal and checkpoints and preserves behaviour', () => {
    const graph = graphOf(node('a'), node('b', ['a']))
    graph.mark('a', 'verified')
    graph.checkpoint('a', 'done a', 2, 7)
    const clone = TaskGraph.deserialize(graph.serialize())
    expect(clone.nodes).toEqual(graph.nodes)
    expect(clone.journal).toEqual(graph.journal)
    expect(clone.checkpoints).toEqual(graph.checkpoints)
    expect(clone.nextRunnable()?.id).toBe('b') // a verified ⇒ b runnable after the round-trip
  })

  it('deserializes an empty payload into an empty graph', () => {
    const clone = TaskGraph.deserialize('{}')
    expect(clone.nodes).toEqual([])
    expect(clone.journal).toEqual([])
    expect(clone.checkpoints).toEqual([])
    expect(clone.nextRunnable()).toBeNull()
  })
})
describe('seedDesktopPlan', () => {
  it('builds the perceive → act → verify → report chain, all pending', () => {
    const graph = seedDesktopPlan('open notepad')
    expect(graph.nodes.map((n) => n.id)).toEqual(['perceive', 'act', 'verify', 'report'])
    expect(graph.nodes.map((n) => n.dependsOn)).toEqual([[], ['perceive'], ['act'], ['verify']])
    expect(graph.nodes.every((n) => n.status === 'pending')).toBe(true)
    expect(graph.nodes.every((n) => n.detail === 'open notepad')).toBe(true)
  })

  it('advances one runnable step at a time as each node is verified', () => {
    const graph = seedDesktopPlan('task')
    const order: string[] = []
    let next = graph.nextRunnable()
    while (next !== null) {
      order.push(next.id)
      graph.mark(next.id, 'verified')
      next = graph.nextRunnable()
    }
    expect(order).toEqual(['perceive', 'act', 'verify', 'report'])
    expect(graph.nextRunnable()).toBeNull()
  })
})
