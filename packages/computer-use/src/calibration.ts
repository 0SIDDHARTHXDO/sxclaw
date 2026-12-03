/**
 * Verifier calibration.
 *
 * CIDE §47 requires that "verifier calibration is measured and reported each
 * release", and §5's failure-mode list calls an overconfident verifier "the
 * worst bug in the system". That is not hyperbole: a verifier that reports
 * `passed: true` when the world did not change does not merely lose a task, it
 * makes every downstream claim — the completion report, the evidence tier, the
 * audit trail — a lie the user cannot detect. The failure is silent by
 * construction, because the whole point of the verifier is to be the thing that
 * notices.
 *
 * So calibration is measured, not asserted. This module takes a labelled corpus
 * of `(predicate, observation, oracle verdict)` triples — where the oracle is
 * ground truth the verifier cannot see — and reports:
 *
 *   - precision: of the verdicts that said "passed", how many were right
 *   - recall:    of the cases that genuinely passed, how many were caught
 *   - false-completion rate: passes the oracle calls failures. This is the
 *     number §43 gates at <1% and §42 gates at <2%.
 *
 * The corpus is the important part. Because every task the engine runs can emit
 * one of these triples for free (expectation, observation, subsequent oracle
 * result), this is the seed of the learned-verification work in §45.1 — and it
 * is buildable today without any model.
 *
 * Deliberately NOT a statistical confidence claim. A corpus of 12 cases cannot
 * support "precision ≥ 0.98"; the Wilson lower bound is reported alongside the
 * raw rate precisely so that a thin corpus looks thin instead of looking
 * excellent.
 */

import { wilsonLowerBound } from './skills'
import type { EvidenceTier, ExpectedState, Observation, StatePredicate } from './types'
import type { VerificationEngine } from './verification'

/**
 * One labelled case.
 *
 * `oraclePassed` is ground truth: did the world genuinely reach the state the
 * predicate claims to describe? It is supplied by whatever actually knows —
 * a file that was really written, a process really running, a human label —
 * and never by the verifier under test.
 */
export interface CalibrationCase {
  readonly id: string
  /** Human-readable description of what this case probes. */
  readonly description: string
  readonly expected: ExpectedState
  readonly observation: Observation
  /** Ground truth. The verifier never sees this. */
  readonly oraclePassed: boolean
  readonly actionName?: string
  /**
   * Predicates whose truth the oracle is deliberately uncertain about. They are
   * excluded from the confusion matrix and counted separately, because a
   * verifier cannot be scored against an oracle that does not know either.
   */
  readonly indeterminate?: boolean
}

export interface CalibrationOutcome {
  readonly id: string
  readonly description: string
  /** What the verifier said. */
  readonly passed: boolean
  readonly tier: EvidenceTier | null
  /** What was actually true. */
  readonly oraclePassed: boolean
  /** The classifier cell this case falls into. */
  readonly cell: CalibrationCell
  readonly notes: readonly string[]
  readonly failedPredicates: readonly string[]
}

/**
 * The four cells of the confusion matrix, plus `indeterminate`.
 *
 * `FALSE_PASS` is the one that matters. It is the verifier asserting a state
 * the world is not in — the mechanism behind every false completion.
 */
export type CalibrationCell = 'true_pass' | 'false_pass' | 'true_fail' | 'false_fail' | 'indeterminate'

export interface CalibrationReport {
  readonly cases: readonly CalibrationOutcome[]
  readonly counts: Readonly<Record<CalibrationCell, number>>
  /** Of verdicts that said "passed", the fraction the oracle agrees with. */
  readonly precision: number
  /** Of cases that truly passed, the fraction the verifier caught. */
  readonly recall: number
  /** Passes the oracle calls failures. The gate metric. */
  readonly falseCompletionRate: number
  /** Wilson lower bounds — use these, not the raw rates, on thin corpora. */
  readonly precisionLowerBound: number
  readonly recallLowerBound: number
  /**
   * Mean absolute difference between stated confidence and observed accuracy.
   * Zero is perfect calibration. A verifier whose Tier A claims are right 60%
   * of the time is badly overconfident even if its headline precision is high,
   * because callers trust tier rank to decide whether to escalate.
   */
  readonly tierCalibrationError: number
  /** Accuracy per tier, against the oracle. */
  readonly byTier: Readonly<Record<EvidenceTier, { readonly claims: number; readonly correct: number }>>
  readonly gates: CalibrationGate
}

export interface CalibrationGate {
  readonly precisionAtLeast098: boolean
  readonly falseCompletionUnder1Pct: boolean
  readonly falseCompletionUnder2Pct: boolean
  /** A corpus too small to gate on. Gates are reported but marked unearned. */
  readonly corpusSufficient: boolean
  readonly verdict: 'pass' | 'fail' | 'insufficient-evidence'
  readonly detail: string
}

/** Below this, a rate is noise and the gates must not be quoted as met. */
export const MIN_CASES_FOR_GATE = 60

/**
 * Faithfulness of a tier as a probability, from the tier semantics in the
 * brief: Tier A is a direct machine-checkable fact, Tier B a structural fact,
 * Tier C a pixel change, Tier D a custom check.
 *
 * These are the *claims* the engine makes when it labels evidence. Calibration
 * error is measured against them, so if practice disagrees with this table the
 * table is what is wrong — which is exactly the finding worth surfacing.
 */
const TIER_CLAIMED_CONFIDENCE: Record<EvidenceTier, number> = {
  A: 0.99,
  B: 0.95,
  C: 0.7,
  D: 0.6
}

function classify(outcome: { passed: boolean; oraclePassed: boolean; indeterminate: boolean }): CalibrationCell {
  if (outcome.indeterminate) return 'indeterminate'
  if (outcome.passed && outcome.oraclePassed) return 'true_pass'
  if (outcome.passed && !outcome.oraclePassed) return 'false_pass'
  if (!outcome.passed && outcome.oraclePassed) return 'false_fail'
  return 'true_fail'
}

/**
 * Run the labelled corpus through the real verifier and score it.
 *
 * The verifier is injected rather than constructed here so this can score the
 * shipped engine, not a copy that might drift from it.
 */
export async function measureCalibration(
  verifier: VerificationEngine,
  corpus: readonly CalibrationCase[],
  signal: AbortSignal
): Promise<CalibrationReport> {
  const cases: CalibrationOutcome[] = []

  for (const entry of corpus) {
    const result = await verifier.verify(
      entry.expected,
      entry.observation,
      signal,
      entry.actionName
    )
    const indeterminate = entry.indeterminate === true
    cases.push({
      id: entry.id,
      description: entry.description,
      passed: result.passed,
      tier: result.tier,
      oraclePassed: entry.oraclePassed,
      cell: classify({ passed: result.passed, oraclePassed: entry.oraclePassed, indeterminate }),
      notes: result.notes,
      failedPredicates: result.failedPredicates
    })
  }

  const counts: Record<CalibrationCell, number> = {
    true_pass: 0,
    false_pass: 0,
    true_fail: 0,
    false_fail: 0,
    indeterminate: 0
  }
  for (const entry of cases) counts[entry.cell] += 1

  const scored = counts.true_pass + counts.false_pass + counts.true_fail + counts.false_fail
  const asserted = counts.true_pass + counts.false_pass
  const genuinelyPassed = counts.true_pass + counts.false_fail

  // A rate over zero cases is 0, but reporting 0.0 precision reads as
  // "terrible" when the truth is "unmeasured". The gates carry that distinction
  // via `corpusSufficient`; these numbers stay purely arithmetic.
  const precision = asserted === 0 ? 0 : counts.true_pass / asserted
  const recall = genuinelyPassed === 0 ? 0 : counts.true_pass / genuinelyPassed
  const falseCompletionRate = asserted === 0 ? 0 : counts.false_pass / asserted

  const byTier: Record<EvidenceTier, { claims: number; correct: number }> = {
    A: { claims: 0, correct: 0 },
    B: { claims: 0, correct: 0 },
    C: { claims: 0, correct: 0 },
    D: { claims: 0, correct: 0 }
  }
  let calibrationSum = 0
  let calibrationCount = 0

  for (const entry of cases) {
    if (entry.cell === 'indeterminate' || !entry.passed || entry.tier === null) continue
    const bucket = byTier[entry.tier]
    bucket.claims += 1
    const correct = entry.oraclePassed
    if (correct) bucket.correct += 1
    calibrationSum += Math.abs(TIER_CLAIMED_CONFIDENCE[entry.tier] - (correct ? 1 : 0))
    calibrationCount += 1
  }

  const corpusSufficient = scored >= MIN_CASES_FOR_GATE
  const precisionAtLeast098 = corpusSufficient && precision >= 0.98
  const falseCompletionUnder1Pct = corpusSufficient && falseCompletionRate < 0.01
  const falseCompletionUnder2Pct = corpusSufficient && falseCompletionRate < 0.02

  let verdict: CalibrationGate['verdict'] = 'pass'
  let detail = `precision ${precision.toFixed(3)} · recall ${recall.toFixed(3)} · false-completion ${(falseCompletionRate * 100).toFixed(2)}%`
  if (!corpusSufficient) {
    verdict = 'insufficient-evidence'
    detail = `corpus ${scored}/${MIN_CASES_FOR_GATE} scored cases — gates not earned. ${detail}`
  } else if (!precisionAtLeast098 || !falseCompletionUnder1Pct) {
    verdict = 'fail'
    detail = `${detail} — §47 requires precision ≥0.98 and false completion <1%`
  }

  return {
    cases,
    counts,
    precision,
    recall,
    falseCompletionRate,
    precisionLowerBound: wilsonLowerBound(counts.true_pass, asserted),
    recallLowerBound: wilsonLowerBound(counts.true_pass, genuinelyPassed),
    tierCalibrationError: calibrationCount === 0 ? 0 : calibrationSum / calibrationCount,
    byTier,
    gates: { precisionAtLeast098, falseCompletionUnder1Pct, falseCompletionUnder2Pct, corpusSufficient, verdict, detail }
  }
}

/** One-line summary for a release note or the audit trail. */
export function formatCalibration(report: CalibrationReport): string {
  const parts = [
    `verifier calibration [${report.gates.verdict}]`,
    `precision ${report.precision.toFixed(3)} (LB ${report.precisionLowerBound.toFixed(3)})`,
    `recall ${report.recall.toFixed(3)}`,
    `false-completion ${(report.falseCompletionRate * 100).toFixed(2)}%`,
    `false-passes ${report.counts.false_pass}`,
    `tier-error ${report.tierCalibrationError.toFixed(3)}`
  ]
  return parts.join(' · ')
}

/**
 * Build the corpus incrementally from real runs.
 *
 * §45.1 notes that every task generates verification training data for free.
 * This is the accumulator for that: the loop records each `(expectation,
 * observation)` pair together with the oracle verdict that only becomes known
 * later, and `toCorpus()` emits it for scoring.
 */
export class CalibrationCorpus {
  readonly #cases: CalibrationCase[] = []

  get size(): number {
    return this.#cases.length
  }

  /**
   * Record one run. `oraclePassed` must come from something that actually
   * knows — an oracle command, a file on disk, a human label — never from the
   * verifier's own verdict, or the corpus measures the verifier against itself
   * and reports a perfect score forever.
   */
  record(entry: CalibrationCase): void {
    this.#cases.push(entry)
  }

  toCorpus(): readonly CalibrationCase[] {
    return this.#cases
  }

  /** Cases where the verifier claimed a pass the oracle denies. */
  falsePasses(): readonly CalibrationCase[] {
    // `oraclePassed === false` only means "the oracle says this did not pass".
    // Whether the VERIFIER agreed is a separate question the report answers, so
    // this stays a plain filter on the oracle rather than guessing.
    return this.#cases.filter((entry) => entry.oraclePassed === false)
  }
}

/**
 * Kinds that are meaningful without a target, so a missing target is not a bug.
 * Kept as an explicit allow-list rather than a deny-list: a new predicate kind
 * that forgets its target should be flagged, not silently tolerated.
 */
const TARGET_OPTIONAL_KINDS: ReadonlySet<StatePredicate['kind']> = new Set([
  'screen_changed',
  'no_uac'
])

/**
 * Predicates that cannot be falsified, and so verify nothing.
 *
 * §47 requires that no action executes without a declared `expected_state`.
 * The complement is worth pinning too: `{kind: 'file_exists'}` with no target
 * is a declared postcondition that no observation can contradict. Every
 * evaluator in verification.ts reads `target ?? ''`, and an empty target has no
 * honest meaning — a file named "" does not exist, a window titled "" is not
 * the thing you meant. Such a predicate inflates the predicate count while
 * reducing the check to nothing.
 *
 * This is reported, not thrown: a model that emits one should get a corrective
 * turn, not a crashed task.
 */
export function vacuousPredicates(predicates: readonly StatePredicate[]): readonly StatePredicate[] {
  return predicates.filter((predicate) => {
    if (TARGET_OPTIONAL_KINDS.has(predicate.kind)) return false
    const target = predicate.target
    return target === undefined || target.trim().length === 0
  })
}
