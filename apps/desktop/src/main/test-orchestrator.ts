/**
 * Test run-all orchestration (Master PRD TST-002).
 *
 * Reuses the BUILD scheduler's execution discipline (one run at a time, dependency order,
 * cycle refusal, failure propagation, cancellation through the managed runner, real exit
 * codes/output) instead of a second scheduler. This module owns only the test-specific
 * projection: selecting suites, marking unsupported/skipped suites honestly, mapping
 * scheduler nodes to suite states, parsing counts when the output is machine-shaped, and
 * persisting a bounded, redacted history.
 */

import type { TestSuite } from '@openassist/environment'
import { parseTestOutput, summarizeParsed } from '@openassist/shared-contracts'
import { BuildScheduler, type BuildRunnerResult, type BuildRun } from './build-scheduler'
import { appendBounded, liveProgress } from './live-test-progress'
import { TEST_CONCURRENCY_DEFAULT, clampTestConcurrency } from './test-concurrency'
import type { BuildPlanNode } from './build-plan'

export type TestSuiteState =
  | 'pending' | 'queued' | 'running' | 'passed' | 'failed' | 'blocked' | 'cancelled' | 'skipped' | 'unsupported'
export type TestRunState = 'running' | 'passed' | 'failed' | 'cancelled'

export interface TestSuiteRun {
  readonly id: string
  readonly label: string
  readonly projectKind: string
  readonly root: string
  readonly taskId: string | null
  readonly state: TestSuiteState
  readonly exitCode: number | null
  readonly durationMs: number | null
  /** Redacted captured output (bounded by the scheduler). */
  readonly output: string
  readonly passed: number | null
  readonly failed: number | null
  readonly skipped: number | null
  /** A test the reporter has started but not finished; null when not identifiable. */
  readonly runningTest: string | null
  readonly error: string | null
}

export interface TestRun {
  readonly id: string
  readonly state: TestRunState
  readonly startedAt: number
  readonly finishedAt: number | null
  readonly selected: number
  /** The ACTIVE limit this run started with (policy changes do not alter it). */
  readonly concurrency: number
  readonly suites: readonly TestSuiteRun[]
  readonly error: string | null
}

export interface TestGraphReference {
  readonly root: string
  readonly references: readonly string[]
}

export interface TestRunPlan {
  readonly nodes: readonly BuildPlanNode[]
  readonly unsupported: readonly TestSuite[]
  readonly skipped: readonly TestSuite[]
  /** Referenced project roots with no test suite: expressed as a blocking dependency. */
  readonly missing: readonly string[]
}

const normalizeRoot = (value: string): string => (value.replace(/\\/gu, '/').replace(/^\.\//u, '') === '.' ? '' : value.replace(/\\/gu, '/').replace(/^\.\//u, '').replace(/\/+$/u, ''))

/**
 * Deterministic plan: executable suites become scheduler nodes with edges to the suites of
 * the project roots they reference. A referenced project with no suite becomes a blocking
 * dependency id (`project:<root>`) so the dependent suite is blocked with a real reason.
 */
export function planTestRun(
  suites: readonly TestSuite[],
  references: readonly TestGraphReference[],
  selectedIds: readonly string[] | null
): TestRunPlan {
  const executable = suites.filter((suite) => suite.taskId !== null)
  const unsupported = suites.filter((suite) => suite.taskId === null)
  const selected = selectedIds === null ? executable : executable.filter((suite) => selectedIds.includes(suite.id))
  const selectedSet = new Set(selected.map((suite) => suite.id))
  const skipped = executable.filter((suite) => !selectedSet.has(suite.id))
  const suiteByRoot = new Map<string, TestSuite>()
  for (const suite of executable) suiteByRoot.set(normalizeRoot(suite.root), suite)
  const referenceByRoot = new Map(references.map((entry) => [normalizeRoot(entry.root), entry.references.map(normalizeRoot)]))
  const missing: string[] = []
  const nodes: BuildPlanNode[] = selected.map((suite) => {
    const root = normalizeRoot(suite.root)
    const dependencies = new Set<string>()
    for (const referencedRoot of referenceByRoot.get(root) ?? []) {
      const dependencySuite = suiteByRoot.get(referencedRoot)
      if (dependencySuite !== undefined) {
        if (selectedSet.has(dependencySuite.id)) dependencies.add(dependencySuite.id)
      } else {
        const synthetic = `project:${referencedRoot === '' ? '.' : referencedRoot}`
        dependencies.add(synthetic)
        if (!missing.includes(synthetic)) missing.push(synthetic)
      }
    }
    return {
      id: suite.id,
      label: suite.label,
      projectKind: suite.projectKind,
      root,
      taskId: suite.taskId,
      commandPreview: suite.commandPreview,
      dependencies: [...dependencies],
      note: null
    }
  })
  return { nodes, unsupported, skipped, missing }
}

const stateOf = (state: BuildRun['nodes'][number]['state']): TestSuiteState => state

const suiteResult = (suite: TestSuite, node: BuildRun['nodes'][number] | undefined): TestSuiteRun => {
  const output = node?.output ?? ''
  const parsed = parseTestOutput(output)
  const counts = parsed.format === 'unknown' ? null : summarizeParsed(parsed)
  const blocked = node?.state === 'blocked'
  return {
    id: suite.id,
    label: suite.label,
    projectKind: suite.projectKind,
    root: suite.root,
    taskId: suite.taskId,
    state: node === undefined ? 'pending' : stateOf(node.state),
    exitCode: node?.exitCode ?? null,
    durationMs: node?.durationMs ?? null,
    output,
    passed: counts?.passed ?? null,
    failed: counts?.failed ?? null,
    skipped: counts?.skipped ?? null,
    runningTest: null,
    error: node?.error ?? (blocked ? 'A prerequisite suite did not pass.' : null)
  }
}

export interface TestRunStore {
  get(key: string): unknown
  set(key: string, value: unknown): void
}

/**
 * A per-run process budget. The runner decides how it is implemented (production uses
 * the task service's concurrency lease); the orchestrator only requires that the run's
 * suites execute THROUGH it and that `release` is synchronous and idempotent, so the
 * previous budget applies again on success, failure, cancellation and exceptions.
 */
export interface TestRunBudget {
  readonly maxConcurrentTasks: number
  readonly runTask: (taskId: string, signal: AbortSignal, onOutput?: (chunk: string) => void) => Promise<BuildRunnerResult>
  readonly release: () => void
}

export interface TestRunServiceOptions {
  readonly runTask: (taskId: string, signal: AbortSignal, onOutput?: (chunk: string) => void) => Promise<BuildRunnerResult>
  /**
   * Acquire the run's scoped task budget. When absent the shared `runTask` and the
   * saved budget are used unchanged (unit tests that never spawn).
   */
  readonly acquireBudget?: (limit: number) => TestRunBudget
  readonly store: TestRunStore
  readonly workspacePath: () => string | null
  readonly now?: () => number
  readonly onUpdate?: (run: TestRun) => void
  /** Fallback limit when start() does not receive one (tests). */
  readonly concurrency?: number
  readonly createId?: () => string
  /** Applied to every captured output before it enters state/history. */
  readonly redactOutput?: (output: string) => string
}

const STORAGE_KEY = 'test.runs.v1'
const MAX_HISTORY = 10
const STORED_OUTPUT_CAP = 4_000

export class TestRunService {
  readonly #options: TestRunServiceOptions
  #scheduler: BuildScheduler | null = null
  readonly #now: () => number
  readonly #createId: () => string
  #current: { run: TestRun; suites: readonly TestSuite[]; plan: TestRunPlan } | null = null
  #last: TestRun | null = null
  /** Live, bounded per-suite output between scheduler updates. */
  readonly #live = new Map<string, string>()
  #liveTimer: ReturnType<typeof setTimeout> | null = null

  constructor(options: TestRunServiceOptions) {
    this.#options = options
    this.#now = options.now ?? (() => Date.now())
    this.#createId = options.createId ?? (() => crypto.randomUUID())
  }

  #createScheduler(limit: number, budget: TestRunBudget | undefined): BuildScheduler {
    return new BuildScheduler({
      runTask: budget === undefined ? this.#options.runTask : budget.runTask,
      concurrency: limit,
      onUpdate: (build) => {
        const current = this.#current
        if (current === null) return
        const mapped = this.#map(current.run, current.suites, build, current.plan)
        // A scheduler update can carry a LATER node snapshot whose output has not
        // been appended yet. Overlay the live tail so a chunk already shown to the
        // user cannot disappear until process exit (the "slow suite has no live
        // output" full-suite race).
        this.#current = {
          ...current,
          run: { ...mapped, suites: mapped.suites.map((suite) => this.#withLive(suite)) }
        }
        this.#emit(this.#current.run)
      },
      onOutput: (nodeId, chunk) => {
        const redact = this.#options.redactOutput ?? ((output: string) => output)
        this.#live.set(nodeId, appendBounded(this.#live.get(nodeId) ?? '', redact(chunk)))
        if (this.#liveTimer !== null) return
        this.#liveTimer = setTimeout(() => {
          this.#liveTimer = null
          this.#emitLive()
        }, 120)
      }
    })
  }

  /** Overlay the bounded live tail on a suite that has not finished yet. */
  #withLive(suite: TestSuiteRun): TestSuiteRun {
    const output = this.#live.get(suite.id)
    if (output === undefined || output.length === 0) return suite
    if (suite.state === 'passed' || suite.state === 'failed' || suite.state === 'cancelled' || suite.state === 'blocked' || suite.state === 'unsupported' || suite.state === 'skipped') {
      return suite
    }
    const progress = liveProgress(output)
    return { ...suite, state: 'running', output, passed: progress.passed, failed: progress.failed, skipped: progress.skipped, runningTest: progress.runningTest }
  }

  #emitLive(): void {
    const current = this.#current
    if (current === null) return
    // Preserve every non-live suite's real state (a just-finished fast suite must
    // NOT be reset to pending by this snapshot) and add the live tails.
    const run: TestRun = { ...current.run, suites: current.run.suites.map((suite) => this.#withLive(suite)) }
    this.#current = { ...current, run }
    this.#emit(run)
  }

  /** Cancel ONE running suite; other suites keep running. */
  cancelSuite(suiteId: string): boolean {
    return this.#scheduler?.cancelTask(suiteId) ?? false
  }

  #map(base: TestRun, suites: readonly TestSuite[], build: BuildRun, plan: TestRunPlan): TestRun {
    const redact = this.#options.redactOutput ?? ((output: string) => output)
    const unsupported = plan.unsupported.map((suite) => ({ ...this.#emptySuite(suite), state: 'unsupported' as const, error: 'No compatible test runner task is available for this project.' }))
    const skipped = plan.skipped.map((suite) => ({ ...this.#emptySuite(suite), state: 'skipped' as const, error: 'Not selected for this run.' }))
    return {
      ...base,
      id: build.id,
      state: build.state,
      startedAt: build.startedAt,
      finishedAt: build.finishedAt,
      suites: [
        ...suites.map((suite) => ({ ...suiteResult(suite, build.nodes.find((node) => node.id === suite.id)), output: redact(suiteResult(suite, build.nodes.find((node) => node.id === suite.id)).output) })),
        ...unsupported,
        ...skipped
      ],
      error: build.error
    }
  }

  state(): TestRun | null {
    return this.#current?.run ?? this.#last
  }

  cancel(): void {
    this.#scheduler?.cancel()
  }

  async start(
    suites: readonly TestSuite[],
    references: readonly TestGraphReference[],
    selectedIds: readonly string[] | null,
    concurrency?: number
  ): Promise<TestRun> {
    if (this.#current !== null) {
      throw new Error('A test run is already active.')
    }
    const limit = clampTestConcurrency(concurrency ?? this.#options.concurrency ?? TEST_CONCURRENCY_DEFAULT)
    const plan = planTestRun(suites, references, selectedIds)
    const suiteById = new Map(suites.map((suite) => [suite.id, suite]))
    const skipped = plan.skipped.map((suite) => ({
      ...this.#emptySuite(suite),
      state: 'skipped' as const,
      error: 'Not selected for this run.'
    }))
    const unsupported = plan.unsupported.map((suite) => ({
      ...this.#emptySuite(suite),
      state: 'unsupported' as const,
      error: suite.note === 'no-test-task' ? 'No compatible test runner task is available for this project.' : 'This suite cannot be executed.'
    }))
    if (plan.nodes.length === 0) {
      const finishedAt = this.#now()
      const run: TestRun = {
        id: this.#createId(),
        // Zero executed suites is NEVER a pass (PRD TST-001).
        state: 'failed',
        startedAt: finishedAt,
        finishedAt,
        selected: 0,
        concurrency: limit,
        suites: [...unsupported, ...skipped],
        error: unsupported.length > 0 ? 'No executable test suite: every project lacks a runnable test task.' : 'No executable test suite was selected.'
      }
      this.#last = run
      this.#persist(run)
      return run
    }
    const selectedSuites = plan.nodes.map((node) => suiteById.get(node.id)).filter((suite): suite is TestSuite => suite !== undefined)
    const initial: TestRun = {
      id: this.#createId(),
      state: 'running',
      startedAt: this.#now(),
      finishedAt: null,
      selected: plan.nodes.length,
      concurrency: limit,
      suites: [
        ...selectedSuites.map((suite) => ({ ...this.#emptySuite(suite), state: 'pending' as const })),
        ...unsupported,
        ...skipped
      ],
      error: null
    }
    this.#live.clear()
    this.#current = { run: initial, suites: selectedSuites, plan }
    this.#emit(initial)
    // The previous task budget is restored on EVERY path: the lease is released in
    // `finally`, and release is synchronous + idempotent.
    let budget: TestRunBudget | undefined
    try {
      budget = this.#options.acquireBudget?.(limit)
      this.#scheduler = this.#createScheduler(limit, budget)
      const build = await this.#scheduler.start(plan.nodes, 'debug')
      const run: TestRun = {
        id: build.id,
        state: build.state === 'running' ? 'running' : build.state,
        startedAt: build.startedAt,
        finishedAt: build.finishedAt,
        selected: plan.nodes.length,
        concurrency: initial.concurrency,
        suites: [
          ...selectedSuites.map((suite) => {
            const result = suiteResult(suite, build.nodes.find((node) => node.id === suite.id))
            return { ...result, runningTest: null, output: (this.#options.redactOutput ?? ((output: string) => output))(result.output) }
          }),
          ...unsupported,
          ...skipped
        ],
        error: build.error
      }
      if (this.#liveTimer !== null) { clearTimeout(this.#liveTimer); this.#liveTimer = null }
      this.#live.clear()
      this.#last = run
      this.#current = null
      this.#scheduler = null
      this.#persist(run)
      this.#emit(run)
      return run
    } catch (error) {
      if (this.#liveTimer !== null) { clearTimeout(this.#liveTimer); this.#liveTimer = null }
      this.#live.clear()
      this.#current = null
      this.#scheduler = null
      throw error
    } finally {
      budget?.release()
    }
  }

  #emptySuite(suite: TestSuite): TestSuiteRun {
    return {
      id: suite.id,
      label: suite.label,
      projectKind: suite.projectKind,
      root: suite.root,
      taskId: suite.taskId,
      state: 'pending',
      exitCode: null,
      durationMs: null,
      output: '',
      passed: null,
      failed: null,
      skipped: null,
      runningTest: null,
      error: null
    }
  }

  #emit(run: TestRun): void {
    try { this.#options.onUpdate?.(run) } catch { /* a listener must not break a run */ }
  }

  #history(): Record<string, unknown>[] {
    const value = this.#options.store.get(STORAGE_KEY)
    return Array.isArray(value) ? (value as Record<string, unknown>[]) : []
  }

  #persist(run: TestRun): void {
    try {
      const workspace = this.#options.workspacePath()
      if (workspace === null) return
      const entry = {
        workspace,
        run: {
          ...run,
          suites: run.suites.map((suite) => ({ ...suite, output: suite.output.slice(-STORED_OUTPUT_CAP) }))
        }
      }
      const history = [entry, ...this.#history()].slice(0, MAX_HISTORY)
      this.#options.store.set(STORAGE_KEY, history)
    } catch {
      // History is best-effort; the live state is authoritative.
    }
  }

  /** Persisted runs for the current workspace, newest first. */
  history(): TestRun[] {
    const workspace = this.#options.workspacePath()
    if (workspace === null) return []
    return this.#history()
      .filter((entry) => entry['workspace'] === workspace)
      .map((entry) => entry['run'] as TestRun)
  }
}

