export type TaskNodeStatus = 'pending' | 'running' | 'verified' | 'failed' | 'skipped'

export interface TaskNode {
  readonly id: string
  readonly title: string
  readonly detail: string
  status: TaskNodeStatus
  readonly dependsOn: readonly string[]
}

export interface TaskCheckpoint {
  readonly at: number
  readonly nodeId: string
  readonly summary: string
  readonly revision: number
}

export class TaskGraph {
  readonly #nodes = new Map<string, TaskNode>()
  readonly #order: string[] = []
  readonly #journal: string[] = []
  readonly #checkpoints: TaskCheckpoint[] = []

  get nodes(): readonly TaskNode[] {
    return this.#order.map((id) => this.#nodes.get(id)).filter((node): node is TaskNode => node !== undefined)
  }

  get journal(): readonly string[] {
    return this.#journal
  }

  get checkpoints(): readonly TaskCheckpoint[] {
    return this.#checkpoints
  }

  add(node: TaskNode): void {
    if (this.#nodes.has(node.id)) throw new Error(`Duplicate task node ${node.id}`)
    this.#nodes.set(node.id, node)
    this.#order.push(node.id)
  }

  nextRunnable(): TaskNode | null {
    for (const id of this.#order) {
      const node = this.#nodes.get(id)
      if (node === undefined || node.status !== 'pending') continue
      const blocked = node.dependsOn.some((dep) => this.#nodes.get(dep)?.status !== 'verified')
      if (!blocked) return node
    }
    return null
  }

  mark(id: string, status: TaskNodeStatus, note?: string): void {
    const node = this.#nodes.get(id)
    if (node === undefined) return
    node.status = status
    this.#journal.push(`${id}:${status}${note === undefined ? '' : `:${note}`}`)
  }

  checkpoint(nodeId: string, summary: string, revision: number, at = Date.now()): TaskCheckpoint {
    const point: TaskCheckpoint = { at, nodeId, summary, revision }
    this.#checkpoints.push(point)
    this.#journal.push(`checkpoint:${nodeId}:${summary}`)
    return point
  }

  restore(checkpoint: TaskCheckpoint): void {
    let seen = false
    for (const id of this.#order) {
      const node = this.#nodes.get(id)
      if (node === undefined) continue
      if (id === checkpoint.nodeId) {
        node.status = 'pending'
        seen = true
        continue
      }
      if (!seen) node.status = 'verified'
      else node.status = 'pending'
    }
  }

  serialize(): string {
    return JSON.stringify({
      nodes: this.nodes,
      journal: this.#journal,
      checkpoints: this.#checkpoints
    })
  }

  static deserialize(raw: string): TaskGraph {
    const parsed = JSON.parse(raw) as {
      nodes?: TaskNode[]
      journal?: string[]
      checkpoints?: TaskCheckpoint[]
    }
    const graph = new TaskGraph()
    for (const node of parsed.nodes ?? []) graph.add({ ...node })
    for (const line of parsed.journal ?? []) graph.#journal.push(line)
    for (const point of parsed.checkpoints ?? []) graph.#checkpoints.push(point)
    return graph
  }
}

export function seedDesktopPlan(task: string): TaskGraph {
  const graph = new TaskGraph()
  graph.add({ id: 'perceive', title: 'Perceive desktop', detail: task, status: 'pending', dependsOn: [] })
  graph.add({ id: 'act', title: 'Execute GUI steps', detail: task, status: 'pending', dependsOn: ['perceive'] })
  graph.add({ id: 'verify', title: 'Verify with Tier A/B evidence', detail: task, status: 'pending', dependsOn: ['act'] })
  graph.add({ id: 'report', title: 'Report outcome', detail: task, status: 'pending', dependsOn: ['verify'] })
  return graph
}
