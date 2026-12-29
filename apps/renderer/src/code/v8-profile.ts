type V8Node = {
  id: number
  callFrame: { functionName: string; url: string; scriptId: string; lineNumber: number; columnNumber: number }
  children?: number[]
}

function check(condition: unknown): asserts condition {
  if (!condition) throw new Error('Invalid CPU profile. Export a complete Node or Chrome CPU profile.')
}

/** Collapse equal sampled paths before expanding stacks, keeping the shared
 * Speedscope reader's recursion, self time and flame graph semantics. */
export function v8Samples(input: {nodes: V8Node[]; samples: number[]; timeDeltas: number[]; startTime:number; endTime:number}) {
  const { nodes, samples, timeDeltas, startTime, endTime } = input
  check(Array.isArray(nodes) && nodes.length && nodes.length <= 100_000)
  check(Array.isArray(samples) && samples.length && samples.length <= 600_000 &&
    Array.isArray(timeDeltas) && samples.length === timeDeltas.length)
  const duration = endTime - startTime
  check(Number.isFinite(startTime) && Number.isFinite(endTime) && Number.isFinite(duration) && duration >= 0)
  const frameByNode = new Map<number, number>()
  const parent = new Map<number, number>()
  const ids = new Map<string, number>()
  const frames: {name:string}[] = []
  for (const node of nodes) {
    check(Number.isSafeInteger(node.id) && !frameByNode.has(node.id))
    const frame = node.callFrame
    check(typeof frame.functionName === 'string' && typeof frame.url === 'string' &&
      typeof frame.scriptId === 'string' && Number.isSafeInteger(frame.lineNumber) && Number.isSafeInteger(frame.columnNumber))
    const identity = JSON.stringify([frame.scriptId, frame.url, frame.functionName, frame.lineNumber, frame.columnNumber])
    if (!ids.has(identity)) {
      ids.set(identity, frames.length)
      const file = frame.url.split(/[?#]/u,1)[0]?.split(/[\\/]/u).pop()
      const location = file ? ' · '+file.slice(-120)+(frame.lineNumber >= 0 ? ':'+(frame.lineNumber+1) : '') : ''
      frames.push({name:(frame.functionName || '(anonymous)').slice(0,256)+location})
    }
    frameByNode.set(node.id, ids.get(identity)!)
    check(node.children === undefined || Array.isArray(node.children))
    for (const child of node.children ?? []) {
      check(Number.isSafeInteger(child) && !parent.has(child))
      parent.set(child,node.id)
    }
  }
  // Reject cycles, multiple roots and missing children even in unsampled branches.
  check(parent.size === nodes.length - 1)
  const root = nodes.find(node => !parent.has(node.id))
  check(root)
  const connected = new Set([root.id])
  for (const node of nodes) {
    const chain = new Set<number>()
    let id = node.id
    while (!connected.has(id)) {
      check(!chain.has(id) && parent.has(id))
      chain.add(id)
      id = parent.get(id)!
    }
    for (const current of chain) connected.add(current)
  }
  const costs = new Map<number,number>()
  let elapsed = 0
  for (const [i, id] of samples.entries()) {
    const delta = timeDeltas[i]!
    check(frameByNode.has(id) && Number.isFinite(delta) && delta >= 0)
    elapsed += delta
    check(elapsed <= duration)
    // timeDeltas[0] is the delay before the first observation.
    const weight = i+1 === samples.length ? duration-elapsed : timeDeltas[i+1]!
    check(Number.isFinite(weight) && weight >= 0)
    costs.set(id,(costs.get(id) ?? 0)+weight)
  }
  const stacks: number[][] = []
  const weights: number[] = []
  let remaining = 600_000
  for (const [leaf, weight] of costs) {
    const path: number[] = []
    for (let id:number|undefined = leaf; id !== undefined; id = parent.get(id)) {
      if (--remaining < 0) throw Error('Too many unique call paths. Record a shorter trace.')
      path.push(frameByNode.get(id)!)
    }
    stacks.push(path.reverse())
    weights.push(weight)
  }
  return {shared:{frames}, profiles:[{name:'JavaScript CPU', unit:'microseconds', type:'sampled',
    startValue:0, endValue:duration-timeDeltas[0]!, samples:stacks, weights}]}
}
