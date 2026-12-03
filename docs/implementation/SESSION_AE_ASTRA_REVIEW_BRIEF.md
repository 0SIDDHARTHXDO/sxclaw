# Session AE — Astra review brief

**2026-11-07 · Acceptance-session report: no product source changed; one new recovery proof and one
harness limitation documented.**

## 1. Crash/recovery proof — the new evidence

`tests/e2e/crash-recovery.spec.ts` proves, in both suites: (a) a real renderer crash
(`forcefullyCrashRenderer`) triggers the product's `render-process-gone` handler, which records
`renderer_auto_reload` synchronously in the profile's startup log — asserted from disk; (b) a
whole-owned-tree `taskkill /T /F` (hard termination, no before-quit) followed by singleton-lock
cleanup and same-profile relaunch restores the workspace, tabs and saved bytes exactly.

**Harness limitation established and retained:** after `forcefullyCrashRenderer`, Playwright cannot
interact with the crashed ElectronApplication — page handles answer "Target crashed" and even
`app.close()` hangs (attempts 1–7). The journeys therefore assert journey 1 from the product log and
verify post-crash UI state via the relaunch journey. Review question: is the crash-loop guard
(RENDERER_CRASH_LIMIT → recovery page) itself covered adequately by the navigation-failure recovery
journey, or does it need a dedicated multi-crash loop journey?

## 2. Two transients — both classified, none called a flake without evidence

- AD attempt 1: `bundled-runtime` first-run card timeout → passed standalone + clean chain.
- AE attempt 1: `Y-PROJECT` "Check Flutter" not found → passed standalone (3/3, 53.7 s) + clean chain.
Both ran immediately after the taskkill-heavy crash journeys in alphabetical order; the hypothesis
(the journeys' process-tree kills perturb the following test's environment) was recorded before each
rerun. Review: should the crash journeys' teardown wait for full child-process reaping before the
worker finishes?

## 3. Residual risks (carried, unchanged)

Seven P1 environment blockers with staged plans; ONNX notices; installer acceptance; signing/trust;
forged-sender E2E depth; device ownership (needs a device). No new risks introduced.

**Evidence:** `session-ae-evidence/final-ae/*` (12/12 exits 0), `final-ae-attempt1/*`,
`acceptance-matrix.json` (110 IDs: 89 PASS / 21 BLOCKED / 0 FAIL), `crash-recovery-*.log` attempts 1–11.
