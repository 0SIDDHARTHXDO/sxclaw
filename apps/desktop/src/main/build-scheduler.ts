/**
 * Dependency-aware build scheduler (Master PRD BLD-001..004).
 *
 * Runs the managed build task of each project in dependency order. The rules that matter:
 *  - a node runs only after EVERY reference dependency passed;
 *  - a failed/blocked/cancelled dependency makes the dependent `blocked` (never "passed");
 *  - a reference cycle refuses the whole run before anything executes — no invented order;
 *  - independent branches keep running when another branch fails;
 *  - cancellation aborts the owned runs (the task runner kills the process tree) and marks
 *    everything still queued as cancelled;
 *  - one build at a time; a second start is refused explicitly.
 *
 * The task execution is injected so ordering/failure/cancel semantics are unit-testable
 * without spawning anything; production wires the real managed task runner.
 */

import { randomUUID } from 'node:crypto'
import type { BuildConfiguration, BuildPlanNode } from './build-plan'

export type BuildNodeState = 'queued' | 'running' | 'passed' | 'failed' | 'blocked' | 'cancelled'
export type BuildRunState = 'running' | 'passed' | 'failed' | 'cancelled'

export interface BuildRunnerResult {
  readonly state: 'passed' | 'failed' | 'stopped'
  readonly exitCode: number | null
  readonly output: string
  /** A safe reason from the runner (`spawn-error`, `timeout`, …), never an OS message. */
  readonly reason?: string | undefined
}

export interface BuildRunNode {
  readonly id: string
  readonly label: string
  readonly projectKind: string
  readonly root: string
  readonly taskId: string | null
  readonly commandPreview: string | null
  readonly dependencies: readonly string[]
  readonly state: BuildNodeState
  readonly exitCode: number | null
  readonly startedAt: number | null
  readonly finishedAt: number | null
  readonly durationMs: number | null
  readonly output: string
  /** Failure/block reason; null while healthy. */
  readonly error: string | null
  readonly note: 'nothing-to-build' | null
}

export interface BuildMetric {
  readonly configuration: BuildConfiguration
  readonly taskId: string
  readonly projectKind: string
  readonly state: BuildRunnerResult['state']
  readonly durationMs: number
  readonly cacheHit: boolean
}

export interface BuildRun {
  readonly id: string
  readonly configuration: BuildConfiguration
  readonly state: BuildRunState
  readonly startedAt: number
  readonly finishedAt: number | null
  readonly cycle: readonly string[] | null
  readonly error: string | null
  readonly nodes: readonly BuildRunNode[]
}

export class BuildSchedulerError extends Error {
  readonly code: string

  constructor(code: string, message: string) {
    super(message)
    this.name = 'BuildSchedulerError'
    this.code = code
  }
}

export interface BuildSchedulerOptions {
  readonly runTask: (taskId: string, signal: AbortSignal, onOutput?: (chunk: string) => void) => Promise<BuildRunnerResult>
  readonly onUpdate?: (run: BuildRun) => void
  /** Live output chunks per node (already redacted by the caller's runner). */
  readonly onOutput?: (nodeId: string, chunk: string) => void
  /** Optional performance sink. It receives only bounded, non-secret metrics. */
  readonly onMetric?: (metric: BuildMetric) => void
  readonly now?: () => number
  readonly createId?: () => string
  readonly concurrency?: number
  readonly maxHistory?: number
}

const OUTPUT_CAP = 200_000

/** Kahn over exactly the plan's nodes; returns the ids that never resolved (the cycle). */
const findCycle = (nodes: readonly BuildPlanNode[]): string[] => {
  const ids = new Set(nodes.map((node) => node.id))
  const indegree = new Map<string, number>()
  const dependents = new Map<string, string[]>()
  for (const node of nodes) {
    const deps = node.dependencies.filter((dependency) => ids.has(dependency))
    indegree.set(node.id, deps.length)
    for (const dependency of deps) {
      const list = dependents.get(dependency) ?? []
      list.push(node.id)
      dependents.set(dependency, list)
    }
  }
  const queue = [...indegree.entries()].filter(([, degree]) => degree === 0).map(([id]) => id)
  let resolved = 0
  while (resolved < queue.length) {
    const id = queue[resolved]!
    resolved += 1
    for (const dependent of dependents.get(id) ?? []) {
      const next = (indegree.get(dependent) ?? 0) - 1
      indegree.set(dependent, next)
      if (next === 0) queue.push(dependent)
    }
  }
  if (resolved === ids.size) return []
  return [...ids].filter((id) => (indegree.get(id) ?? 0) > 0).sort()
}

const snapshot = (node: BuildRunNode): BuildRunNode => ({ ...node, output: node.output.slice(-OUTPUT_CAP) })

export class BuildScheduler {
  readonly #options: BuildSchedulerOptions
  readonly #now: () => number
  readonly #createId: () => string
  readonly #concurrency: number
  readonly #maxHistory: number
  #current: BuildRun | null = null
  #active: AbortController | null = null
  #history: BuildRun[] = []
  /** Per-node controllers for scoped cancellation; cleared when the run ends. */
  readonly #taskControllers = new Map<string, AbortController>()

  constructor(options: BuildSchedulerOptions) {
    this.#options = options
    this.#now = options.now ?? (() => Date.now())
    this.#createId = options.createId ?? (() => randomUUID())
    this.#concurrency = Math.max(1, Math.min(4, options.concurrency ?? 2))
    this.#maxHistory = Math.max(1, options.maxHistory ?? 20)
  }

  isBusy(): boolean { return this.#active !== null }

  state(): BuildRun | null {
    return this.#current
  }

  history(): BuildRun[] {
    return this.#history.map((run) => ({ ...run, nodes: run.nodes.map(snapshot) }))
  }

  /** Abort the active run. Safe to call when idle. */
  cancel(): void {
    this.#active?.abort()
  }

  /**
   * Cancel ONE running node. Only that node's signal aborts; independent nodes keep
   * running and dependent nodes are blocked by the ordinary failure propagation rules.
   * Returns false when the node is not currently running (duplicate/stale request).
   */
  cancelTask(taskId: string): boolean {
    const controller = this.#taskControllers.get(taskId)
    if (controller === undefined) return false
    // Removed BEFORE aborting so a duplicate request in the same tick is refused.
    this.#taskControllers.delete(taskId)
    controller.abort()
    return true
  }

  async start(plan: readonly BuildPlanNode[], configuration: BuildConfiguration): Promise<BuildRun> {
    if (this.#active !== null) {
      throw new BuildSchedulerError('E-BUILD-BUSY', 'A build is already running. Wait for it to finish or cancel it first.')
    }
    if (plan.length === 0) {
      throw new BuildSchedulerError('E-BUILD-EMPTY', 'There is nothing to build: no project with a build task was detected.')
    }
    const ids = new Set<string>()
    for (const node of plan) {
      if (ids.has(node.id)) throw new BuildSchedulerError('E-BUILD-INVALID', `The build plan contains ${node.id} twice.`)
      ids.add(node.id)
    }
    const controller = new AbortController()
    const startedAt = this.#now()
    const cycle = findCycle(plan)
    const nodes: BuildRunNode[] = plan.map((node) => ({
      id: node.id,
      label: node.label,
      projectKind: node.projectKind,
      root: node.root,
      taskId: node.taskId,
      commandPreview: node.commandPreview,
      dependencies: [...node.dependencies],
      state: 'queued',
      exitCode: null,
      startedAt: null,
      finishedAt: null,
      durationMs: null,
      output: '',
      error: null,
      note: node.note
    }))
    let run: BuildRun = {
      id: this.#createId(),
      configuration,
      state: cycle.length > 0 ? 'failed' : 'running',
      startedAt,
      finishedAt: cycle.length > 0 ? this.#now() : null,
      cycle: cycle.length > 0 ? cycle : null,
      error: cycle.length > 0 ? `Reference cycle: ${cycle.join(' → ')}. No build was started.` : null,
      nodes: cycle.length > 0 ? nodes.map((node) => ({ ...node, state: 'blocked' as const, error: 'Refused: the project graph has a reference cycle.' })) : nodes
    }
    this.#current = run
    if (run.state === 'failed') {
      this.#publish(run)
      this.#finish(run)
      return run
    }
    this.#active = controller
    try {
      return await this.#execute(run, plan, controller.signal)
    } finally {
      this.#active = null
    }
  }

  #publish(run: BuildRun): void {
    this.#current = run
    try {
      this.#options.onUpdate?.(run)
    } catch {
      // A listener must not break a build.
    }
  }

  #finish(run: BuildRun): void {
    this.#history = [run, ...this.#history].slice(0, this.#maxHistory)
  }

  async #execute(run: BuildRun, plan: readonly BuildPlanNode[], signal: AbortSignal): Promise<BuildRun> {
    const specById = new Map(plan.map((node) => [node.id, node]))
    const nodeById = new Map(run.nodes.map((node) => [node.id, node]))
    // Unlock each edge once. No-op nodes may finish synchronously and unblock
    // another node earlier in the original plan, including a reverse-ordered DAG.
    const dependents = new Map<string, string[]>()
    const waiting = new Map<string, number>()
    const ready: string[] = []
    for (const node of run.nodes) {
      const dependencies = new Set(node.dependencies.filter(id => nodeById.has(id)))
      waiting.set(node.id, dependencies.size)
      if (!dependencies.size) ready.push(node.id)
      for (const id of dependencies) {
        const list = dependents.get(id) ?? []
        list.push(node.id)
        dependents.set(id, list)
      }
    }
    const updateNode = (id: string, patch: Partial<BuildRunNode>): BuildRun => {
      const current = nodeById.get(id)
      if (current === undefined) return run
      const next = { ...current, ...patch }
      nodeById.set(id, next)
      if (next.state !== 'running' && next.state !== 'queued') {
        for (const dependent of dependents.get(id) ?? []) {
          const left = waiting.get(dependent)! - 1
          waiting.set(dependent, left)
          if (!left) ready.push(dependent)
        }
      }
      run = { ...run, nodes: run.nodes.map((node) => (node.id === id ? next : node)) }
      this.#publish(run)
      return run
    }
    const markBlocked = (id: string, reason: string): void => {
      run = updateNode(id, { state: 'blocked', error: reason, finishedAt: this.#now() })
    }
    const running = new Map<string, Promise<void>>()

    const launch = (node: BuildRunNode): void => {
      const spec = specById.get(node.id)
      if (spec === undefined) return
      if (node.note === 'nothing-to-build' || spec.taskId === null) {
        // Honest: this kind has no build step. Not a failure, but it built nothing.
        run = updateNode(node.id, {
          state: signal.aborted ? 'cancelled' : 'passed',
          startedAt: this.#now(),
          finishedAt: this.#now(),
          durationMs: 0,
          output: '',
          error: signal.aborted ? 'Build cancelled.' : null
        })
        return
      }
      const startedAt = this.#now()
      run = updateNode(node.id, { state: 'running', startedAt, error: null })
      const taskController = new AbortController()
      const onRunAbort = (): void => taskController.abort()
      if (signal.aborted) taskController.abort()
      else signal.addEventListener('abort', onRunAbort, { once: true })
      this.#taskControllers.set(node.id, taskController)
      const task = (async () => {
        let result: BuildRunnerResult
        try {
          result = await this.#options.runTask(spec.taskId as string, taskController.signal, (chunk) => {
            this.#options.onOutput?.(node.id, chunk)
          })
        } catch (error) {
          result = {
            state: 'failed',
            exitCode: null,
            output: '',
            reason: error instanceof Error ? error.message.slice(0, 200) : 'The build task could not run.'
          }
        }
        const finishedAt = this.#now()
        signal.removeEventListener('abort', onRunAbort)
        this.#taskControllers.delete(node.id)
        const cancelled = taskController.signal.aborted
        const failed = result.state !== 'passed'
        run = updateNode(node.id, {
          state: cancelled ? 'cancelled' : failed ? 'failed' : 'passed',
          exitCode: result.exitCode,
          finishedAt,
          durationMs: finishedAt - startedAt,
          output: result.output.slice(-OUTPUT_CAP),
          error: cancelled
            ? 'Build cancelled.'
            : failed
              ? `The build task ended with ${result.state}${result.reason === undefined ? '' : ` (${result.reason})`}.`
              : null
        })
        try {
          this.#options.onMetric?.({
            taskId: spec.taskId as string,
            projectKind: spec.projectKind,
            configuration: run.configuration,
            state: cancelled ? 'stopped' : result.state,
            durationMs: Math.max(0, finishedAt - startedAt),
            // A build runner can explicitly report a cache hit in its reason.
            // Unknown runners remain false, so the metric never overclaims.
            cacheHit: !cancelled && !failed && result.reason === 'cache-hit'
          })
        } catch {
          // A metrics sink must never change build correctness.
        }
      })()
      running.set(node.id, task.finally(() => running.delete(node.id)))
    }

    let cursor = 0
    while (true) {
      if (signal.aborted) {
        for (const id of nodeById.keys()) {
          if (nodeById.get(id)?.state === 'queued') updateNode(id, { state: 'cancelled', error: 'Build cancelled.' })
        }
      } else {
        while (cursor < ready.length && running.size < this.#concurrency && !signal.aborted) {
          const current = nodeById.get(ready[cursor++]!)
          if (current === undefined || current.state !== 'queued') continue
          const deps = current.dependencies
          if (deps.some((dependency) => !nodeById.has(dependency))) {
            markBlocked(current.id, `Dependency ${deps.find((dependency) => !nodeById.has(dependency)) ?? ''} is not part of this build.`)
            continue
          }
          const states = deps.map((dependency) => nodeById.get(dependency)?.state ?? 'queued')
          if (states.some((state) => state === 'failed' || state === 'blocked' || state === 'cancelled')) {
            markBlocked(current.id, `A dependency did not pass (${deps.filter((dependency) => {
              const state = nodeById.get(dependency)?.state
              return state === 'failed' || state === 'blocked' || state === 'cancelled'
            }).join(', ')}).`)
            continue
          }
          if (states.every((state) => state === 'passed')) launch(current)
        }
      }
      if (running.size === 0) {
        const pending = run.nodes.some((node) => nodeById.get(node.id)?.state === 'queued' || nodeById.get(node.id)?.state === 'running')
        if (!pending) break
        // No runnable node and nothing running means every remaining node is blocked.
        for (const node of run.nodes) {
          const current = nodeById.get(node.id)
          if (current?.state === 'queued') markBlocked(current.id, signal.aborted ? 'Build cancelled.' : 'A dependency did not pass.')
        }
        break
      }
      await Promise.race(running.values())
    }
    await Promise.all(running.values())
    this.#taskControllers.clear()

    const finalNodes = run.nodes.map((node) => nodeById.get(node.id) ?? node)
    // A node cancelled on its own (per-task cancellation) means the run did not complete,
    // even though the run-wide signal was never aborted.
    const cancelled = signal.aborted || finalNodes.some((node) => node.state === 'cancelled')
    const failed = finalNodes.some((node) => node.state === 'failed' || node.state === 'blocked')
    const finished: BuildRun = {
      ...run,
      nodes: finalNodes,
      state: cancelled ? 'cancelled' : failed ? 'failed' : 'passed',
      finishedAt: this.#now(),
      error: cancelled
        ? 'The build was cancelled; every owned process was asked to stop.'
        : failed
          ? 'At least one project did not build; dependents were not run.'
          : null
    }
    this.#publish(finished)
    this.#finish(finished)
    return finished
  }
}
