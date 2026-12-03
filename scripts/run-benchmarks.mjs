/**
 * SXCLAW benchmark entry point — runs every registered suite and prints the
 * rollup plus per-case detail.
 *
 * Why this file exists: `bench-cases.ts` shipped with five suites and thirteen
 * cases that nothing ever invoked. A harness nobody runs produces no numbers,
 * and an unmeasured number that gets quoted anyway is the same as a fabricated
 * one. This is the thing that makes the suites reachable.
 *
 * Run with:  npm run bench
 *
 * Expect it to be slow. The suites use REAL sleeps on purpose — `settleAfterAction`
 * polls a real clock, so faking time would make `screen_changed` never pass and
 * every suite would score near zero for a reason that does not exist in the
 * product. A full run is roughly a minute; the fixture world is small, not fast.
 *
 * Exit code is 0 only when every suite ran, every case was reached, and no
 * refusal came from the wrong gate. Read the PRINTED numbers, never a presumed
 * one: this script reports what happened and never adjusts a result.
 */

import { createJiti } from 'jiti'

const jiti = createJiti(import.meta.url, { interopDefault: true })

const { BENCH_SUITES, benchCaseCount } = await jiti.import('../packages/computer-use/src/bench-cases.ts')
const { runAllSuites, formatSuiteRollup, assertSuitesMeasured } = await jiti.import('../packages/computer-use/src/bench-suite.ts')

const declaredCases = benchCaseCount()
console.log(`SXCLAW benchmark: ${BENCH_SUITES.length} suites, ${declaredCases} declared cases`)
console.log('Running with real sleeps (this is intentionally slow)…')
console.log('')

const started = Date.now()
const reports = await runAllSuites(BENCH_SUITES)
const elapsedMs = Date.now() - started

console.log(formatSuiteRollup(reports))

console.log('')
console.log('Per-case detail:')
for (const report of reports) {
  console.log('')
  console.log(`[${report.summary.suite}]`)
  for (const detail of report.details) {
    const flags = [
      detail.satisfied ? 'PASS' : 'FAIL',
      `status=${detail.status}`,
      `expectation=${detail.expectation}`,
      `steps=${detail.steps}/${detail.planSteps}`,
      `tiers=[${detail.evidenceTiers.join(',')}]`,
      `auditOK=${detail.auditIntact}`
    ]
    if (detail.refusalReasonMatched !== null) flags.push(`gateMatched=${detail.refusalReasonMatched}`)
    if (detail.capViolation !== null) flags.push(`CAP_VIOLATION(${detail.capViolation})`)
    console.log(`  ${flags.join(' ')}  ${detail.id}`)
    if (detail.error !== null) console.log(`      error: ${detail.error}`)
  }
}

console.log('')
let measured = true
try {
  assertSuitesMeasured(reports)
  console.log('Integrity: OK — every suite ran, every case reached, every refusal came from its declared gate.')
} catch (error) {
  measured = false
  console.log(`Integrity: FAILED — ${error instanceof Error ? error.message : String(error)}`)
}

const totals = reports.reduce(
  (accumulator, report) => ({
    tasks: accumulator.tasks + report.summary.tasks,
    satisfied: accumulator.satisfied + report.details.filter((detail) => detail.satisfied).length
  }),
  { tasks: 0, satisfied: 0 }
)
console.log(`Totals: ${totals.satisfied}/${totals.tasks} cases satisfied · wall clock ${(elapsedMs / 1000).toFixed(1)}s`)

process.exitCode = measured && totals.satisfied === totals.tasks &&
  reports.every(report => report.auditChainIntact && report.capViolations.length === 0) ? 0 : 1
