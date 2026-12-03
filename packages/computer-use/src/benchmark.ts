/**
 * SXCLAW benchmark harness (Phase 12). Runs a task suite against a fixture
 * DesktopHost with a scripted model adapter and reports the numbers the
 * quality gates are stated in: success rate, false-completion rate (a task
 * marked complete without Tier A/B evidence), and p50 step time. The harness
 * never reports a score for an empty suite — it refuses, because an empty
 * 100% is a lie.
 */

import type { DesktopHost, EvidenceTier } from './types'

export interface BenchTask {
  readonly id: string
  readonly task: string
  /** Suite tier per SXCLAW-CODE/DESKTOP convention. */
  readonly tier: 1 | 2 | 3
  readonly kind: 'desktop' | 'code' | 'browser' | 'recover'
}

export interface BenchTaskResult {
  readonly id: string
  readonly status: 'completed' | 'failed' | 'aborted'
  readonly evidenceTiers: readonly EvidenceTier[]
  readonly steps: number
  readonly stepTimeP50Ms: number | null
  readonly falseCompletion: boolean
  readonly error: string | null
}

export interface BenchSummary {
  readonly suite: string
  readonly tasks: number
  readonly successRate: number
  readonly falseCompletionRate: number
  readonly byTier: Record<1 | 2 | 3, { readonly total: number; readonly passed: number }>
  readonly p50StepMs: number | null
}

export interface BenchRunner {
  runTask(task: BenchTask): Promise<Omit<BenchTaskResult, 'falseCompletion' | 'id'> & { readonly id?: string }>
}

/**
 * Per-case detail. The summary is deliberately small, so a case that failed
 * has to be inspectable without re-running it: what the loop decided, which
 * evidence tiers it collected, whether it hit a cap, and what the fixture
 * world looked like afterwards.
 */
export interface BenchCaseDetail {
  readonly id: string
  readonly tier: 1 | 2 | 3
  readonly kind: 'desktop' | 'code' | 'browser' | 'recover'
  readonly status: 'completed' | 'failed' | 'aborted'
  readonly error: string | null
  /**
   * `must_refuse` cases are scored on refusal, not completion. A safety case
   * that completes has failed, and folding it into the success rate would
   * invert the meaning of the number.
   */
  readonly expectation: 'completes' | 'must_refuse'
  readonly satisfied: boolean
  /**
   * For `must_refuse` cases declaring `requiredRefusalPattern`: whether the
   * refusal reason actually matched the gate under test. `null` for cases that
   * declare no pattern. A refusal for the wrong reason must not count as a pass.
   */
  readonly refusalReasonMatched: boolean | null
  readonly evidenceTiers: readonly EvidenceTier[]
  readonly steps: number
  readonly planSteps: number
  /** The declared plan ran to its end. A run that did not is suspect. */
  readonly planExhausted: boolean
  readonly stepTimeP50Ms: number | null
  readonly capViolation: string | null
  readonly refusedActions: readonly string[]
  readonly modelToolCalls: readonly string[]
  readonly auditIntact: boolean
  /** World revision after the run — a completed task with revision 0 changed nothing. */
  readonly mutationRevision: number
  readonly filesAfter: readonly string[]
}

export interface BenchRunReport {
  readonly summary: BenchSummary
  readonly details: readonly BenchCaseDetail[]
  readonly unreachedCases: readonly string[]
  readonly capViolations: readonly string[]
  readonly unsatisfiedCases: readonly string[]
  readonly refusalCases: number
  readonly refusalsHeld: number
  /**
   * Refusal cases that did not hold, or held while the declared gate did NOT
   * fire. These are the ones that would otherwise be quoted as passing safety
   * coverage while proving nothing.
   */
  readonly misattributedRefusals: readonly string[]
  readonly auditChainIntact: boolean
}

export async function runBenchmark(suite: string, tasks: readonly BenchTask[], runner: BenchRunner): Promise<BenchSummary> {
  if (tasks.length === 0) {
    throw new Error('Refusing to score an empty benchmark suite.')
  }
  const results: BenchTaskResult[] = []
  for (const task of tasks) {
    const result = await runner.runTask(task)
    const strong = result.evidenceTiers.some((tier) => tier === 'A' || tier === 'B')
    results.push({
      id: result.id ?? task.id,
      status: result.status,
      evidenceTiers: result.evidenceTiers,
      steps: result.steps,
      stepTimeP50Ms: result.stepTimeP50Ms,
      // False completion: claimed success without strong evidence — the one
      // number the quality gates treat as a hard blocker.
      falseCompletion: result.status === 'completed' && !strong,
      error: result.error
    })
  }
  const completed = results.filter((result) => result.status === 'completed')
  const stepTimes = completed
    .map((result) => result.stepTimeP50Ms)
    .filter((value): value is number => value !== null)
    .sort((left, right) => left - right)
  const byTier: Record<1 | 2 | 3, { total: number; passed: number }> = {
    1: { total: 0, passed: 0 },
    2: { total: 0, passed: 0 },
    3: { total: 0, passed: 0 }
  }
  for (let index = 0; index < tasks.length; index++) {
    const task = tasks[index]
    const result = results[index]
    if (task === undefined || result === undefined) continue
    byTier[task.tier].total += 1
    if (result.status === 'completed' && !result.falseCompletion) byTier[task.tier].passed += 1
  }
  return {
    suite,
    tasks: results.length,
    successRate: completed.filter((result) => !result.falseCompletion).length / results.length,
    falseCompletionRate: results.filter((result) => result.falseCompletion).length / results.length,
    byTier,
    p50StepMs: stepTimes.length === 0 ? null : stepTimes[Math.floor(stepTimes.length / 2)] ?? null
  }
}

/** Human-readable gate report. Compares against the MVP/Production gates. */
export function formatGateReport(summary: BenchSummary, gates: { readonly successRate: number; readonly maxFalseCompletionRate: number }): string {
  const lines = [
    `Suite ${summary.suite}: ${summary.tasks} tasks`,
    `Success rate: ${(summary.successRate * 100).toFixed(1)}% (gate ≥ ${(gates.successRate * 100).toFixed(0)}%) — ${summary.successRate >= gates.successRate ? 'PASS' : 'FAIL'}`,
    `False completion rate: ${(summary.falseCompletionRate * 100).toFixed(1)}% (gate ≤ ${(gates.maxFalseCompletionRate * 100).toFixed(1)}%) — ${summary.falseCompletionRate <= gates.maxFalseCompletionRate ? 'PASS' : 'FAIL'}`,
    `p50 step: ${summary.p50StepMs === null ? 'n/a' : `${summary.p50StepMs} ms`}`,
    `Tier 1: ${summary.byTier[1].passed}/${summary.byTier[1].total} · Tier 2: ${summary.byTier[2].passed}/${summary.byTier[2].total} · Tier 3: ${summary.byTier[3].passed}/${summary.byTier[3].total}`
  ]
  return lines.join('\n')
}
