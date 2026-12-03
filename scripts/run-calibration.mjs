/**
 * Verifier calibration entry point.
 *
 * Runs the labelled corpus in `calibration-corpus.ts` through the SHIPPED
 * `VerificationEngine` and prints the confusion matrix plus the §47 gates.
 *
 * Run with:  npm run calibration
 *
 * Read the verdict on the last line. `insufficient-evidence` means the corpus
 * is too small to support a claim — which is the honest state of this corpus
 * today, and printing a cheerful "precision 1.000" over 19 cases would be
 * exactly the kind of unearned number this whole project keeps getting bitten
 * by. The gates are only "pass" once MIN_CASES_FOR_GATE real oracle-labelled
 * cases exist.
 *
 * The corpus is small ON PURPOSE right now: every case here is hand-labelled
 * against a declared fixture. Growing it is the point of `CalibrationCorpus`,
 * which accumulates `(expectation, observation, oracle)` triples from real runs
 * for free.
 */

import { createJiti } from 'jiti'

const jiti = createJiti(import.meta.url, { interopDefault: true })

const { buildCalibrationCorpus } = await jiti.import('../packages/computer-use/src/calibration-corpus.ts')
const { measureCalibration, formatCalibration } = await jiti.import('../packages/computer-use/src/calibration.ts')
const { VerificationEngine } = await jiti.import('../packages/computer-use/src/verification.ts')

const { corpus, host } = await buildCalibrationCorpus()
const verifier = new VerificationEngine(host)
const controller = new AbortController()

console.log(`Verifier calibration — ${corpus.length} oracle-labelled cases`)
console.log('')

const report = await measureCalibration(verifier, corpus, controller.signal)

for (const entry of report.cases) {
  const mark = entry.cell === 'true_pass' || entry.cell === 'true_fail' ? 'ok  ' : 'FAIL'
  console.log(
    `  ${mark} ${entry.cell.padEnd(13)} verifier=${entry.passed ? 'pass' : 'fail'} ` +
    `oracle=${entry.oraclePassed ? 'pass' : 'fail'} tier=${entry.tier ?? '-'}  ${entry.id}`
  )
  if (entry.cell === 'false_pass') {
    console.log(`       ^^ FALSE COMPLETION — the verifier asserted a state the oracle denies`)
    console.log(`          ${entry.description}`)
  }
  if (entry.cell === 'false_fail') {
    console.log(`       ^^ MISSED PASS — the world was in the state but the verifier said no`)
  }
}

console.log('')
console.log('Confusion matrix:')
console.log(`  true_pass  ${report.counts.true_pass}`)
console.log(`  false_pass ${report.counts.false_pass}   <-- false completions`)
console.log(`  true_fail  ${report.counts.true_fail}`)
console.log(`  false_fail ${report.counts.false_fail}`)
console.log('')
console.log('Per-tier accuracy (claims vs oracle):')
for (const tier of ['A', 'B', 'C', 'D']) {
  const bucket = report.byTier[tier]
  if (bucket.claims === 0) continue
  console.log(`  Tier ${tier}: ${bucket.correct}/${bucket.claims} correct`)
}
console.log('')
console.log(formatCalibration(report))
console.log(`Gates: precision>=0.98 ${report.gates.precisionAtLeast098 ? 'MET' : 'not met'} · ` +
  `false-completion<1% ${report.gates.falseCompletionUnder1Pct ? 'MET' : 'not met'} · ` +
  `corpus sufficient ${report.gates.corpusSufficient ? 'yes' : 'no'}`)
console.log(`Verdict: ${report.gates.verdict.toUpperCase()} — ${report.gates.detail}`)

// The fixture host owns no child process, but dispose keeps the contract honest
// for the day this corpus runs against a real host instead.
await host.dispose?.()

process.exitCode = report.gates.verdict === 'fail' ? 1 : 0
