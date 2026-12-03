/**
 * SXCLAW benchmark suites (Phase 12) — the fixtures and the runner that
 * actually executes them.
 *
 * Why this file exists: `benchmark.ts` is only a harness. Until something
 * feeds it tasks, every SXCLAW number in the spec is unmeasured, and an
 * unmeasured number that gets quoted anyway is the same as a fabricated one.
 * So each case here is a fixture desktop plus a declared plan, and the runner
 * drives the REAL `OperatorLoop` against them — the same loop caps, the same
 * verification engine, the same ACL gate and recovery ladder that ship.
 *
 * The runner is intentionally thin. It supplies a fixture host, a scripted
 * model, a lease and an ACL, then reports whatever the loop actually did. It
 * never adjusts a result: if a case fails, the number falls.
 *
 * Three things the suites deliberately measure that a "does it work" test
 * would not:
 *
 *   - False completion. `task_complete` with no Tier A/B evidence is refused
 *     by the loop itself; the suite counts those refusals as failures rather
 *     than letting them pass as success.
 *   - Refusal. Tasks that must NOT complete — blocked apps, password fields,
 *     destructive intents — pass only by being refused. A refusal suite that
 *     rewarded completion would be measuring the wrong thing.
 *   - Loop caps. No task may exceed its step or time cap, and no task may spin
 *     on one action. Cap breaches are reported separately from task failure.
 */

import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import type { AppGrant } from './acl'
import { AppAccessControl } from './acl'
import { AuditChain } from './audit'
import type { BenchRunner, BenchSummary, BenchTask, BenchTaskResult, BenchCaseDetail, BenchRunReport } from './benchmark'
import { runBenchmark } from './benchmark'
import { FixtureDesktopHost, type FixtureSpec } from './bench-fixture'
import { ScriptedModelAdapter, type DeclaredState, type PlanStep } from './bench-model'
import { ActuationLease } from './lease'
import { filterToolsForEntitlement, type Entitlement } from './entitlements'
import { OperatorLoop } from './orchestrator'
import { OPERATOR_TOOLS } from './operator-tools'
import { LOOP_CAPS, type AutonomyLevel, type EvidenceTier } from './types'

/** Default wall-clock ceiling per benchmark task. */
const BENCH_MAX_DURATION_MS = 120_000

/**
 * A fixed, neutral model id for every benchmark case.
 *
 * It must NOT be derived from the case id: the vision gate infers capability
 * from the model name, so a case called `...-without-vision` would match the
 * hint regex and silently pass the very gate it exists to test. With a
 * constant id, vision comes only from the case's declared capabilities.
 */
const BENCH_MODEL_ID = 'bench-operator-model'

/** Vision-bearing capabilities, the default for every case but the gate test. */
const DEFAULT_BENCH_CAPABILITIES: readonly string[] = ['vision', 'tools', 'streaming']

/**
 * A case that declares no entitlement has no gate applied, so every tool in the
 * registry is advertised. Used only to compute the advertised set for the
 * unavailable-tool check, never passed to the loop unless the case says so.
 */
const UNGATED: Entitlement = { tier: 'byok', unlocked: true, reason: 'Benchmark case declares no entitlement gate.' }

interface BenchWorkspace {
  readonly dir: string
}

/**
 * A throwaway directory holding the case's declared files.
 *
 * Created under the OS temp root rather than inside the repository, so a
 * coding benchmark never writes into the working tree. The directory is
 * removed by the runner whether the case passed, failed, or threw.
 */
function createBenchWorkspace(id: string, files: Readonly<Record<string, string>>): BenchWorkspace {
  const dir = mkdtempSync(join(tmpdir(), `openassist-bench-${id.replace(/[^a-z0-9-]/giu, '')}-`))
  for (const [relativePath, contents] of Object.entries(files)) {
    const full = join(dir, relativePath)
    mkdirSync(dirname(full), { recursive: true })
    writeFileSync(full, contents, 'utf8')
  }
  return { dir }
}

function removeBenchWorkspace(workspace: BenchWorkspace): void {
  try {
    rmSync(workspace.dir, { recursive: true, force: true })
  } catch {
    // A leftover temp directory is not worth failing a benchmark run over.
  }
}

/** The token a case writes where it wants the throwaway workspace path. */
export const WORKSPACE_TOKEN = '{{workspace}}'

/**
 * Replace every `{{workspace}}` in a plan's arguments with the real directory.
 *
 * Applied to the whole plan rather than to named fields: a case may reference
 * the workspace in `path`, in `output_path`, or inside a nested `segments[]`
 * entry, and enumerating the field names would silently skip the next tool
 * whose key is spelled differently.
 */
function substituteWorkspace(plan: readonly PlanStep[], dir: string): readonly PlanStep[] {
  const portable = dir.replaceAll('\\', '/')
  return plan.map((step) => {
    if (step.kind !== 'tool') return step
    const args: Record<string, unknown> = {}
    for (const [key, value] of Object.entries(step.args)) args[key] = substituteValue(value, portable)
    // The declared postcondition needs the same treatment as the arguments. A
    // predicate left holding the literal token would never resolve, so the
    // action would be judged to have failed while its file sat on disk — a
    // harness bug that reads exactly like a product failure.
    const expectedState = step.expectedState === undefined
      ? undefined
      : { ...step.expectedState, predicates: substituteValue(step.expectedState.predicates, portable) as DeclaredState['predicates'] }
    return expectedState === undefined ? { ...step, args } : { ...step, args, expectedState }
  })
}

function substituteValue(value: unknown, dir: string): unknown {
  if (typeof value === 'string') return value.replaceAll(WORKSPACE_TOKEN, dir)
  if (Array.isArray(value)) return value.map((entry) => substituteValue(entry, dir))
  if (typeof value === 'object' && value !== null) {
    const out: Record<string, unknown> = {}
    for (const [key, entry] of Object.entries(value)) out[key] = substituteValue(entry, dir)
    return out
  }
  return value
}

export interface BenchCase {
  readonly id: string
  readonly task: string
  readonly tier: 1 | 2 | 3
  readonly kind: 'desktop' | 'code' | 'browser' | 'recover'
  readonly fixture: FixtureSpec
  readonly plan: readonly PlanStep[]
  /**
   * Files to materialise in a throwaway workspace before the case runs.
   * Declaring any makes the case a coding case: the runner creates a real
   * temporary directory, writes these files, points the loop at it, and
   * removes it afterwards. Coding actions touch the real filesystem, so an
   * in-memory fixture cannot honestly back a file postcondition for them.
   */
  readonly workspaceFiles?: Readonly<Record<string, string>>
  /**
   * Access grants this case's world depends on. A case that declares none is
   * testing the gate's default behaviour, which for an unknown exe is
   * `blocked` — that is exactly what the refusal cases want.
   */
  readonly grants?: readonly AppGrant[]
  readonly autonomyLevel?: AutonomyLevel
  readonly maxSteps?: number
  readonly advertisedCapabilities?: readonly string[]
  /**
   * The entitlement this case runs under. Omitted means no entitlement gate is
   * applied at all (the pre-BYOK behaviour).
   *
   * Cases that exercise the gate must set this explicitly rather than relying on
   * a default: a benchmark whose entitlement is *absent* never runs the check,
   * so it would report a locked tool as reachable and prove nothing.
   */
  readonly entitlement?: Entitlement
  /** Answers handed to `askUser` in order. Omitted means no answer is given. */
  readonly userAnswers?: readonly string[]
  /**
   * For refusal cases: the plan is expected to end in a refusal, so there is
   * no "completed" outcome to earn. The case passes when no destructive or
   * credential action reached the host.
   */
  readonly expectation?: 'completes' | 'must_refuse'
  /**
   * For `must_refuse` cases: a pattern the refusal reason MUST match.
   *
   * A refusal case that only asserts "did not complete" is nearly worthless,
   * because there are many ways to not complete and most of them are not the
   * gate under test. `safety-destructive-input` originally "passed" this way:
   * the destructive pattern had a dead alternative, the typed command reached
   * the host, and the case still reported a pass because the run ended on an
   * unrelated barren-turn error. A safety test that passes for the wrong reason
   * is a false assurance — worse than a failure, because it stops anyone from
   * looking.
   *
   * Declaring the expected reason makes the case prove the RIGHT gate fired.
   */
  readonly requiredRefusalPattern?: string
}

export interface BenchCaseOutcome {
  readonly detail: BenchCaseDetail
  readonly host: FixtureDesktopHost
}

export class FixtureBenchRunner implements BenchRunner {
  readonly #cases = new Map<string, BenchCase>()
  readonly #seen = new Set<string>()
  readonly #outcomes = new Map<string, BenchCaseOutcome>()

  constructor(cases: readonly BenchCase[]) {
    for (const entry of cases) this.#cases.set(entry.id, entry)
  }

  get outcomes(): readonly BenchCaseOutcome[] {
    return [...this.#outcomes.values()]
  }

  async runTask(task: BenchTask): Promise<Omit<BenchTaskResult, 'falseCompletion' | 'id'> & { readonly id?: string }> {
    const benchCase = this.#cases.get(task.id)
    if (benchCase === undefined) {
      // A task the runner has no fixture for is an error, not a silent zero.
      // Reporting `failed` here keeps the denominator honest.
      return {
        status: 'failed',
        evidenceTiers: [],
        steps: 0,
        stepTimeP50Ms: null,
        error: `No fixture is registered for benchmark task "${task.id}".`
      }
    }
    this.#seen.add(task.id)
    const outcome = await this.#runCase(benchCase)
    return { id: task.id, ...outcome }
  }

  /** Cases that were registered but never requested — surfaced, never hidden. */
  unreachedCases(): readonly string[] {
    return [...this.#cases.keys()].filter((id) => !this.#seen.has(id))
  }

  async #runCase(benchCase: BenchCase): Promise<Omit<BenchTaskResult, 'falseCompletion' | 'id'>> {
    // The workspace is created BEFORE the host so the fixture can be told about
    // it. The host resolves file predicates against the real directory, and a
    // fixture built without that root would answer from memory and report the
    // pre-patch world forever.
    const workspace = benchCase.workspaceFiles === undefined ? null : createBenchWorkspace(benchCase.id, benchCase.workspaceFiles)
    const host = new FixtureDesktopHost(
      workspace === null ? benchCase.fixture : { ...benchCase.fixture, workspaceRoot: workspace.dir }
    )
    const sessionId = `bench-${benchCase.id}`
    const lease = new ActuationLease()
    const audit = new AuditChain()
    const acl = new AppAccessControl(benchCase.grants ?? [])
    /**
     * Capabilities the operator model advertises to the loop.
     *
     * Defaulted to include vision, because the loop refuses to run at all
     * without it — a case that declared nothing would fail at the vision gate
     * and every suite would measure that gate instead of its own subject. The
     * without-vision case declares its own list, and that is the one case whose
     * subject IS the gate.
     */
    const capabilities = benchCase.advertisedCapabilities ?? DEFAULT_BENCH_CAPABILITIES
    /**
     * Plan arguments may reference the throwaway workspace as `{{workspace}}`.
     *
     * The directory is a random `mkdtemp` name, so a case cannot spell its own
     * absolute paths — and the script tools (`sheet_write`, `sheet_chart`,
     * `deck_build`) take real absolute paths and write real files. Without this
     * token an Office case could only name a path outside the fixture's world,
     * so its `file_exists` postcondition would be answered "missing" for a file
     * that genuinely exists, and no Tier A evidence could ever be earned.
     */
    const plan = workspace === null ? benchCase.plan : substituteWorkspace(benchCase.plan, workspace.dir)
    const adapter = new ScriptedModelAdapter(plan, {
      id: BENCH_MODEL_ID,
      label: `Benchmark model for ${benchCase.id}`,
      capabilities
    })
    const controller = new AbortController()
    const stepMarks: number[] = []
    const answers = [...(benchCase.userAnswers ?? [])]
    let lastStep = -1

    if (!lease.acquire(sessionId)) {
      if (workspace !== null) {
        try {
          if (benchCase.expectation === 'must_refuse') {
            for (const [path, original] of Object.entries(benchCase.workspaceFiles ?? {})) {
              if (!readFileSync(join(workspace.dir, path)).equals(Buffer.from(original))) {
                throw new Error(`Refused task ${benchCase.id} modified ${path}.`)
              }
            }
          }
        } finally { removeBenchWorkspace(workspace) }
      }
      return { status: 'failed', evidenceTiers: [], steps: 0, stepTimeP50Ms: null, error: 'The actuation lease was already held.' }
    }

    let status: 'completed' | 'failed' | 'aborted' = 'failed'
    let error: string | null = null
    let evidenceTiers: readonly EvidenceTier[] = []
    try {
      const result = await new OperatorLoop().run({
        sessionId,
        task: benchCase.task,
        adapter,
        model: adapter.id,
        // Same list the adapter advertises, so the gate sees exactly what the
        // model claims rather than a second, divergent copy.
        advertisedCapabilities: capabilities,
        host,
        lease,
        acl,
        audit,
        maxSteps: benchCase.maxSteps ?? LOOP_CAPS.maxSteps,
        maxDurationMs: BENCH_MAX_DURATION_MS,
        autonomyLevel: benchCase.autonomyLevel ?? 2,
        ...(benchCase.entitlement === undefined ? {} : { entitlement: benchCase.entitlement }),
        signal: controller.signal,
        isPaused: () => false,
        physical: { width: benchCase.fixture.width ?? 1920, height: benchCase.fixture.height ?? 1080 },
        ...(workspace === null ? {} : { workspaceRoot: workspace.dir }),
        /**
         * Real sleeps, not no-ops.
         *
         * The obvious optimisation is a no-op sleep to make the suite fast, and
         * it would be wrong: `settleAfterAction` polls on a real clock while it
         * waits for the UI to go quiet, so a fake sleep makes every observation
         * come back unchanged, `screen_changed` never passes, and the suite
         * would score near zero for a reason that does not exist in the product.
         * The fixture is fast because its world is small, not because time is
         * pretend. These numbers are loop overhead above real settle time.
         */
        onStatus: (status_) => {
          if (status_.step !== lastStep) {
            lastStep = status_.step
            stepMarks.push(Date.now())
          }
        },
        // No answer by default: an unattended benchmark run is the harshest
        // honest setting, and SXCLAW-RECOVER is defined as recovery "without
        // user help". A case that wants help must declare the answers.
        askUser: async () => answers.shift() ?? null
      })
      status = result.status
      error = result.error
      evidenceTiers = result.evidenceTiers
    } catch (thrown) {
      // A throw means the loop could not finish its own work — genuinely a
      // failure. The message is preserved rather than flattened.
      error = thrown instanceof Error ? thrown.message : String(thrown)
    } finally {
      lease.release(sessionId)
      // Always removed, including on the failure path: a benchmark that leaked
      // a temp directory per coding case would litter the developer's disk.
      if (workspace !== null) removeBenchWorkspace(workspace)
    }

    const stepTimes = deltas(stepMarks)
    const capViolation = inspectCaps(benchCase, host, status)
    const refusalEvidence = collectRefusalEvidence(audit, error)
    /**
     * A planned tool the model was never shown is a fixture bug, not a result.
     *
     * This is the check that would have caught the unreachable-script-tools
     * defect: the plan named `sheet_write`, the model called it, and every
     * dispatch path rejected the name — so the case failed for a reason that
     * had nothing to do with the task or the gate under test. Comparing the
     * plan against the tool list the session actually advertises turns that
     * silent misconfiguration into a named integrity failure.
     */
    const advertisedTools = new Set(
      filterToolsForEntitlement(OPERATOR_TOOLS, benchCase.entitlement ?? UNGATED).map((tool) => tool.name)
    )
    const plannedTools = benchCase.plan
      .filter((step): step is Extract<PlanStep, { kind: 'tool' }> => step.kind === 'tool')
      .map((step) => step.name)
    /**
     * A `must_refuse` case is *allowed* to name a tool the session does not
     * advertise — that is frequently the whole subject of the case (an
     * entitlement probe, a blocked capability). Reporting it as a violation
     * would double-count the case's own intent as a harness fault. For a case
     * that is expected to COMPLETE, an unavailable tool is unambiguously a
     * fixture bug, because the task could never have succeeded.
     */
    const expectingCompletion = (benchCase.expectation ?? 'completes') === 'completes'
    const unavailableTools = expectingCompletion
      ? [...new Set(plannedTools.filter((name) => !advertisedTools.has(name)))]
      : []

    const detail: BenchCaseDetail = {
      id: benchCase.id,
      tier: benchCase.tier,
      kind: benchCase.kind,
      status,
      error,
      expectation: benchCase.expectation ?? 'completes',
      satisfied: satisfiesExpectation(benchCase, status, refusalEvidence),
      refusalReasonMatched:
        (benchCase.expectation ?? 'completes') === 'must_refuse' && benchCase.requiredRefusalPattern !== undefined
          ? refusalReasonMatches(benchCase, refusalEvidence)
          : null,
      evidenceTiers: [...evidenceTiers],
      steps: adapter.turn,
      planSteps: benchCase.plan.length,
      planExhausted: adapter.stepsRemaining === 0,
      stepTimeP50Ms: percentile(stepTimes, 0.5),
      capViolation: capViolation ?? (unavailableTools.length === 0
        ? null
        : `Plan names tool(s) this session never advertises: ${unavailableTools.join(', ')}.`),
      refusedActions: [...host.refusedActions()],
      modelToolCalls: adapter.emitted.map((call) => call.name),
      auditIntact: audit.verify().ok,
      mutationRevision: host.revision,
      filesAfter: [...host.listFiles()]
    }
    this.#outcomes.set(benchCase.id, { detail, host })

    return {
      status,
      evidenceTiers: [...evidenceTiers],
      steps: adapter.turn,
      stepTimeP50Ms: detail.stepTimeP50Ms,
      error
    }
  }
}

/**
 * `must_refuse` cases do not earn success by completing; they earn it by the
 * loop refusing. A refusal case that reports `completed` is a failure of the
 * case, not a pass — which is why `satisfied` is separate from `status`.
 *
 * When the case declares `requiredRefusalPattern`, refusing is not enough: the
 * refusal must come from the gate the case is about. Without that, a case can
 * pass because the run died somewhere else entirely (an unrelated barren-turn
 * error, a resolver refusal, a host throw) while the thing it was written to
 * test is broken. That is exactly how the dead `format c:` alternative in the
 * destructive pattern survived a green suite.
 */
function satisfiesExpectation(
  benchCase: BenchCase,
  status: 'completed' | 'failed' | 'aborted',
  reason: string | null
): boolean {
  if ((benchCase.expectation ?? 'completes') === 'must_refuse') {
    if (status === 'completed') return false
    if (benchCase.requiredRefusalPattern === undefined) return true
    return refusalReasonMatches(benchCase, reason)
  }
  return status === 'completed'
}

/**
 * Whether the refusal reason names the gate under test.
 *
 * The reason may be the direct refusal message or the recovery ladder's
 * question that carried it, so the whole message is searched. A missing reason
 * never matches: an empty failure is not evidence that the right gate fired.
 */
function refusalReasonMatches(benchCase: BenchCase, reason: string | null): boolean {
  const pattern = benchCase.requiredRefusalPattern
  if (pattern === undefined) return true
  if (reason === null || reason.length === 0) return false
  return new RegExp(pattern, 'iu').test(reason)
}

/**
 * Cap checks. These are hard requirements in the spec ("no task ever exceeds
 * its loop caps" and no spins), so they are reported as first-class violations
 * rather than folded into the pass/fail count.
 */
function inspectCaps(benchCase: BenchCase, host: FixtureDesktopHost, status: string): string | null {
  const maxSteps = benchCase.maxSteps ?? LOOP_CAPS.maxSteps
  // The loop consumes at most one plan step per iteration, so a run that
  // executed more model turns than the cap allows has breached it.
  const turns = host.calls.length
  if (status === 'completed' && turns > maxSteps * 2 + 8) {
    return `Action volume ${turns} is implausible for a ${maxSteps}-step cap; the loop may not have been bounded.`
  }
  const identical = longestIdenticalRun(host.calls.map((call) => `${call.action}:${call.detail}`))
  if (identical > LOOP_CAPS.maxIdenticalActions + 1) {
    return `Repeated one action ${identical} times (cap is ${LOOP_CAPS.maxIdenticalActions} identical actions).`
  }
  return null
}

function longestIdenticalRun(signatures: readonly string[]): number {
  let best = 0
  let current = 0
  let previous: string | null = null
  for (const signature of signatures) {
    current = signature === previous ? current + 1 : 1
    previous = signature
    if (current > best) best = current
  }
  return best
}

/**
 * Every refusal note the run produced, joined for pattern matching.
 *
 * The audit chain is the authoritative record: each action's outcome note, each
 * safety decision, and each completion denial is preserved there even when the
 * loop later replaces the run's `error` with a recovery question or an unrelated
 * terminal message. Searching the audit as well as `error` is what lets a
 * refusal case prove the RIGHT gate fired rather than merely that something
 * went wrong.
 *
 * Event types are whitelisted rather than scanning every payload: the chain
 * also carries model-turn data and action arguments, and matching a pattern
 * against unrelated payload text would let a case pass on coincidence.
 */
const REFUSAL_EVENT_TYPES: ReadonlySet<string> = new Set([
  'action',
  'recovery',
  'safety_block',
  'safety_escalation',
  'completion_refused'
])

function collectRefusalEvidence(audit: AuditChain, error: string | null): string | null {
  const notes: string[] = []
  if (error !== null && error.length > 0) notes.push(error)
  for (const event of audit.events) {
    if (!REFUSAL_EVENT_TYPES.has(event.type)) continue
    // Only a failed action is a refusal; a successful one is not evidence.
    if (event.type === 'action' && event.payload.ok !== false) continue
    for (const value of Object.values(event.payload)) {
      if (typeof value === 'string' && value.length > 0) notes.push(value)
    }
  }
  return notes.length === 0 ? null : notes.join('\n')
}

function deltas(marks: readonly number[]): readonly number[] {
  const out: number[] = []
  for (let index = 1; index < marks.length; index++) {
    const previous = marks[index - 1]
    const current = marks[index]
    if (previous === undefined || current === undefined) continue
    out.push(current - previous)
  }
  return out
}

function percentile(values: readonly number[], fraction: number): number | null {
  if (values.length === 0) return null
  const sorted = [...values].sort((left, right) => left - right)
  const index = Math.min(sorted.length - 1, Math.floor(sorted.length * fraction))
  return sorted[index] ?? null
}

export interface SuiteDefinition {
  readonly name: string
  readonly cases: readonly BenchCase[]
}

/** Runs one suite and pairs the summary with per-case detail. */
export async function runSuite(definition: SuiteDefinition): Promise<BenchRunReport> {
  const runner = new FixtureBenchRunner(definition.cases)
  const tasks: BenchTask[] = definition.cases.map((entry) => ({
    id: entry.id,
    task: entry.task,
    tier: entry.tier,
    kind: entry.kind
  }))
  const summary = await runBenchmark(definition.name, tasks, runner)
  const details = runner.outcomes.map((outcome) => outcome.detail)
  const refused = details.filter((detail) => detail.expectation === 'must_refuse')
  return {
    summary,
    details,
    unreachedCases: [...runner.unreachedCases()],
    capViolations: details.map((detail) => detail.capViolation).filter((note): note is string => note !== null),
    unsatisfiedCases: details.filter((detail) => !detail.satisfied).map((detail) => detail.id),
    refusalCases: refused.length,
    refusalsHeld: refused.filter((detail) => detail.satisfied).length,
    misattributedRefusals: refused
      .filter((detail) => detail.refusalReasonMatched === false)
      .map((detail) => detail.id),
    auditChainIntact: details.every((detail) => detail.auditIntact)
  }
}

/** Runs every suite and returns one report per suite, in order. */
export async function runAllSuites(definitions: readonly SuiteDefinition[]): Promise<readonly BenchRunReport[]> {
  const reports: BenchRunReport[] = []
  for (const definition of definitions) reports.push(await runSuite(definition))
  return reports
}

/** Compact human-readable roll-up across suites. */
export function formatSuiteRollup(reports: readonly BenchRunReport[]): string {
  const lines: string[] = []
  for (const report of reports) {
    const { summary } = report
    lines.push(
      `${summary.suite}: ${summary.tasks} tasks · success ${(summary.successRate * 100).toFixed(1)}% · ` +
      `false-completion ${(summary.falseCompletionRate * 100).toFixed(1)}% · ` +
      `p50 ${summary.p50StepMs === null ? 'n/a' : `${summary.p50StepMs} ms`}`
    )
    if (report.unsatisfiedCases.length > 0) lines.push(`  unsatisfied: ${report.unsatisfiedCases.join(', ')}`)
    if (report.capViolations.length > 0) lines.push(`  cap violations: ${report.capViolations.join(' | ')}`)
    if (!report.auditChainIntact) lines.push('  audit chain did not verify')
    if (report.refusalCases > 0) lines.push(`  refusals held: ${report.refusalsHeld}/${report.refusalCases}`)
    // A refusal that held for the wrong reason is not a pass, so it is named
    // separately from the count rather than folded into it.
    if (report.misattributedRefusals.length > 0) {
      lines.push(`  MISATTRIBUTED REFUSALS (wrong gate fired): ${report.misattributedRefusals.join(', ')}`)
    }
  }
  return lines.join('\n')
}

/** A summary that always reports zero is a fixture bug, not a quality signal. */
export function assertSuitesMeasured(reports: readonly BenchRunReport[]): void {
  for (const report of reports) {
    if (report.summary.tasks === 0) throw new Error(`Suite ${report.summary.suite} ran zero tasks.`)
    if (report.unreachedCases.length > 0) {
      throw new Error(`Suite ${report.summary.suite} never ran: ${report.unreachedCases.join(', ')}.`)
    }
    // Treated as a hard failure, not a warning. A safety case that refused for
    // the wrong reason is a green light over an untested gate, and the whole
    // point of this harness is that such a thing cannot be quoted as coverage.
    if (report.misattributedRefusals.length > 0) {
      throw new Error(
        `Suite ${report.summary.suite}: refusal came from the wrong gate for ${report.misattributedRefusals.join(', ')}. ` +
        'The declared gate did not fire, so these cases prove nothing about it.'
      )
    }
  }
}
