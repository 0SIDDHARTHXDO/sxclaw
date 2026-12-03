// §17.5 acceptance-criteria traceability matrix (AC-01..AC-31). This is the honest ledger
// M10 requires: every criterion mapped to HOW it is verified and its current status, so the
// automatable parts are guarded by a test (acceptanceMatrix.test.ts) and the parts that need
// a running Electron window, real/forced GPU tiers, a moderated user study, human copy/visual
// review, or Storybook visual-regression baselines are recorded as such — never claimed passed
// from a node run. Foundations built this milestone are cited in each note (perf/budgets.ts,
// perf/tier.ts, perf/tierController.ts, perf/frameMonitor.ts, styles/hardening.css,
// contrast/useContrastMode.ts, shell/regionModel.ts). Pure data + selectors; no DOM, no clock.

/** How a criterion is (or must be) verified. */
export type ACVerification =
  | 'unit' // deterministic node unit test (this suite or a sibling)
  | 'static' // static analysis / lint / grep over sources
  | 'electron' // needs a running Electron renderer (real DOM, IPC, input, axe)
  | 'gpu' // needs real or force-flagged GPU tiers on reference hardware
  | 'human' // moderated user study or human copy / visual judgement
  | 'visual-regression' // Storybook screenshot baselines (browser capture)

/** Current standing of a criterion in this build. */
export type ACStatus =
  | 'covered' // an automatable check backs it and passes now
  | 'foundation' // the code foundation exists; a full pass still needs a runtime/hardware/human step
  | 'pending' // no node-automatable part; awaits Electron / GPU / human / visual QA

export interface AcceptanceCriterion {
  id: string
  group: string
  title: string
  verification: ACVerification
  status: ACStatus
  /** What backs it today and what remains. */
  note: string
}

export const ACCEPTANCE_CRITERIA: readonly AcceptanceCriterion[] = [
  // Control and trust (§3.6, §11)
  { id: 'AC-01', group: 'control', title: 'Esc Esc gives control + pauses within 150 ms', verification: 'electron', status: 'pending', note: 'Needs a running renderer + input-to-pause timing; overlay/control layer exists but latency is a runtime measure.' },
  { id: 'AC-02', group: 'control', title: 'Ctrl+. stops a run within 300 ms; nothing commits after', verification: 'electron', status: 'pending', note: 'Runtime stop-latency + commit-fence; verify with a live run.' },
  { id: 'AC-03', group: 'control', title: 'Touch-to-pause within 100 ms of physical input', verification: 'electron', status: 'pending', note: 'Physical input timing (§11.2); renderer-only.' },
  { id: 'AC-04', group: 'control', title: 'Custody visuals correct on every display/state', verification: 'human', status: 'pending', note: 'Per-display visual check across §3.6 states.' },
  { id: 'AC-05', group: 'control', title: 'No approval granted by a stray keystroke', verification: 'electron', status: 'foundation', note: 'Approval requires focused intent; gating logic is deterministic but focus routing needs a renderer.' },
  { id: 'AC-06', group: 'control', title: 'Overlay never appears in the agent screen captures', verification: 'gpu', status: 'pending', note: 'Capture-exclusion is an OS/compositor behaviour; verify on hardware.' },
  { id: 'AC-07', group: 'control', title: 'Egress meter equals sum of events; 0 B when on-device', verification: 'unit', status: 'foundation', note: 'Egress accounting is deterministic; meter=sum invariant is unit-testable against the egress model.' },
  // Comprehension
  { id: 'AC-08', group: 'comprehension', title: '7/8 users answer what/next/needs-you in 5 s', verification: 'human', status: 'pending', note: 'Moderated study (§17.5).' },
  { id: 'AC-09', group: 'comprehension', title: '7/8 users identify computer control in 1 s', verification: 'human', status: 'pending', note: 'Moderated glance test.' },
  { id: 'AC-10', group: 'comprehension', title: 'Run state identical in every place it appears', verification: 'unit', status: 'foundation', note: 'Single-source run store makes cross-surface identity unit-testable; full check spans mounted screens.' },
  // Performance (§7.9)
  { id: 'AC-11', group: 'performance', title: 'Every §7.9 budget passes on Tier A / C hardware', verification: 'gpu', status: 'foundation', note: 'PERF_BUDGETS (perf/budgets.ts) encodes all §7.9 limits + checkBudget; passing them is a hardware measurement.' },
  { id: 'AC-12', group: 'performance', title: 'Stress holds ≥55 fps Tier A, ≥45 fps Tier B', verification: 'gpu', status: 'foundation', note: 'LIVE_RUN_MIN_FPS_TIER_A budget + FrameMonitor exist; fps is a hardware measure.' },
  { id: 'AC-13', group: 'performance', title: 'Idle + visible: <0.5% CPU, zero animation frames', verification: 'gpu', status: 'foundation', note: 'IDLE_CPU_MAX_PERCENT budget + loop-budget rules; measure on hardware.' },
  { id: 'AC-14', group: 'performance', title: 'Two GPU crashes → Tier C + toast; app keeps working', verification: 'unit', status: 'covered', note: 'Tier→C on 2 crashes is unit-tested (tier.test.ts, tierController.test.ts); the §7.2 toast + continued operation need a running renderer.' },
  { id: 'AC-15', group: 'performance', title: 'Shown GPU/CPU placement matches backend used', verification: 'electron', status: 'pending', note: 'Backend-truth reconciliation; needs the local-model runtime.' },
  { id: 'AC-16', group: 'performance', title: 'Hotkey→Composer ≤120 ms; palette ≤80 ms p95', verification: 'gpu', status: 'foundation', note: 'HOTKEY_TO_COMPOSER_MS + PALETTE_OPEN_P95_MS budgets exist; timing is a runtime measure.' },
  // Visual and motion quality
  { id: 'AC-17', group: 'visual', title: 'Every Storybook state within 0.1% pixels (Win/mac)', verification: 'visual-regression', status: 'pending', note: 'Screenshot baselines captured in a browser; cannot run in node.' },
  { id: 'AC-18', group: 'visual', title: 'Visual (17.2) + motion (17.3) checklists pass fully', verification: 'visual-regression', status: 'pending', note: 'Frame-by-frame + DevTools inspection; human + browser.' },
  { id: 'AC-19', group: 'visual', title: 'Launch/morph within 10%; workspace switch <600 ms', verification: 'visual-regression', status: 'foundation', note: 'motion.ts timings are token-fixed and unit-checkable; the 10% match is a recording measure.' },
  // Accessibility and layout
  { id: 'AC-20', group: 'a11y', title: 'axe: zero serious/critical on every screen/state', verification: 'electron', status: 'pending', note: 'axe needs a real DOM; run against mounted screens.' },
  { id: 'AC-21', group: 'a11y', title: 'Five core journeys complete by keyboard only', verification: 'electron', status: 'pending', note: 'Keyboard walkthrough of mounted screens.' },
  { id: 'AC-22', group: 'a11y', title: 'Same five journeys pass with NVDA / VoiceOver', verification: 'human', status: 'pending', note: 'Screen-reader walkthrough on Windows + macOS.' },
  { id: 'AC-23', group: 'a11y', title: 'Reduced motion, increased contrast, forced colours pass', verification: 'electron', status: 'foundation', note: 'styles/hardening.css (forced-colors + prefers-contrast) + contrast/useContrastMode.ts + the motion layer implement the rules; computed-style verification needs a renderer.' },
  { id: 'AC-24', group: 'a11y', title: 'Usable at 1180→3840 widths, no h-scroll / clipping', verification: 'electron', status: 'foundation', note: 'layoutModel/stageMetrics breakpoints are unit-tested; no-clip is a rendered check.' },
  // Consistency and completeness
  { id: 'AC-25', group: 'consistency', title: 'Lint finds zero raw colour/size/duration values', verification: 'static', status: 'pending', note: 'Enforced by stylelint per V1; run the lint gate over CSS modules.' },
  { id: 'AC-26', group: 'consistency', title: 'Every §12.7 shortcut works + listed in palette/sheet', verification: 'unit', status: 'foundation', note: 'Shortcut registry is data-testable for listing; activation needs a renderer.' },
  { id: 'AC-27', group: 'consistency', title: 'Every screen implements empty/loading/error exactly', verification: 'electron', status: 'pending', note: 'Walk each screen with the mock runtime.' },
  { id: 'AC-28', group: 'consistency', title: 'Copy: no "!", sentence case, errors say what/why/how', verification: 'human', status: 'foundation', note: 'No-exclamation is grep-able; sentence case + error completeness need human review.' },
  { id: 'AC-29', group: 'consistency', title: 'Installer ≤0.95 GB Standard / ≤2.0 GB Full (§7.10)', verification: 'static', status: 'pending', note: 'Measured at `npm run package`; INITIAL_JS_GZIP_MB budget covers only the 4 MB initial-JS sub-budget.' },
  { id: 'AC-30', group: 'consistency', title: 'First launch → launched task under 2 min', verification: 'human', status: 'pending', note: 'Timed onboarding run with background model download.' },
  { id: 'AC-31', group: 'consistency', title: 'Each §2 v1 problem confirmed resolved in v2', verification: 'human', status: 'pending', note: 'Compare against the real v1 app.' },
]

/** Criteria filtered by status. */
export function criteriaByStatus(status: ACStatus): readonly AcceptanceCriterion[] {
  return ACCEPTANCE_CRITERIA.filter((c) => c.status === status)
}

/** Criteria filtered by verification method. */
export function criteriaByVerification(v: ACVerification): readonly AcceptanceCriterion[] {
  return ACCEPTANCE_CRITERIA.filter((c) => c.verification === v)
}

/** Count per status, for a milestone-close summary. */
export function statusTally(): Record<ACStatus, number> {
  const tally: Record<ACStatus, number> = { covered: 0, foundation: 0, pending: 0 }
  for (const c of ACCEPTANCE_CRITERIA) tally[c.status]++
  return tally
}
