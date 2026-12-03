# Session AE — acceptance and evidence map

**Status: COMPLETE for the independently feasible real-world acceptance scope. Zero FAIL cases.
Two attempt-1 transients diagnosed (both passed standalone + clean rerun, hypotheses recorded
beforehand). Release verdict: Core Windows AI-Native IDE RC — CONDITIONAL GO; full multi-language
v1.0 — NO-GO.**

Machine-readable matrix: `session-ae-evidence/acceptance-matrix.json` — **110 IDs: 89 PASS /
21 BLOCKED / 0 FAIL / 0 NOT TESTED**, each row carrying its layer (Unit/Integration/Desktop E2E/
External Runtime/Packaged Application), evidence pointer, environment and source identity
`a841ca24d1b5d90d4c995cfc62dffb91e5731d3338149ab8f126ada18c2cf0ea` (1,544 inputs).

## Layer discipline

Every row names its verification layer; no higher layer was claimed from a lower one. The 21 BLOCKED
rows are exactly the environment-blocked runtimes (C++ debug/clangd, .NET SDK/managed debug, Android
build/emulator/device, Flutter LSP/run/debug/Hot Reload) — identical to the AC/AD blocked set, all
with staged install plans in `SESSION_AC_INSTALLATION_APPROVAL.md` (nothing installed).

## The new acceptance evidence this session

**Crash/restart recovery** (`tests/e2e/crash-recovery.spec.ts`, both suites):

| Journey | What is proven |
|---|---|
| Real renderer crash | `forcefullyCrashRenderer()` → the product's `render-process-gone` handler records `renderer_auto_reload` (asserted from the profile's startup log, synchronous appendFile); no `renderer_crash_loop` for a single crash |
| Hard termination + relaunch | whole-owned-tree `taskkill /T /F` (no graceful shutdown) → singleton-lock cleanup → relaunch with the same profile → workspace tree, saved.ts tab and edited bytes restored exactly |

Both journeys pass in the source app (22.6 s) and the packaged rc5 executable (31.0 s). Playwright
cannot interact with a crashed Electron renderer (retained attempts 1–7 document the "Target
crashed"/hang limitation), so journey 1 asserts from the product log and never touches the crashed
instance — the harness limitation is documented, not hidden.

## Final quality gates (attempt 2 — accepted)

| Gate | Result |
|---|---|
| Freeze verify (pre/post) | exit 0 / exit 0 — 1,544 inputs |
| Typecheck / build / redaction | exit 0 ×3 |
| Unit | **5,812 passed + 6 skipped** |
| Source Electron | **176 / 9 skipped / 0 failed / 0 flaky** (20.4 min) |
| Visual | **23/23**, zero approvals |
| Calibration | **PASS — gates earned** (62 cases, precision 1.000) |
| PRD | 115/30 structure only |
| Packaged | **93 / 0 / 0 / 0 flaky** (20.3 min) |
| Artifact | 114 bundle byte-matches; 326 hashes; task-job provenance true/true |

## Attempt history

Attempt 1 (retained, `final-ae-attempt1/`): source gates clean (176/9skip), but packaged **92/93** —
Y-PROJECT's Android-panel "Check Flutter" button not found within 30 s, immediately after the
taskkill-heavy crash journeys. Passed standalone 3/3 (53.7 s) right after; classified as a
load-sensitive transient with the hypothesis recorded *before* the clean rerun, which passed 93/93.
A cp/mv sequencing tangle duplicated the attempt-1 evidence directory; annotated and resolved.

## Definition of done

All 33 AE conditions from the directive are satisfied for the independently feasible scope; the
blocked runtime cases are explicit rows, not omissions. The verdict distinguishes the verified core
Windows IDE scope from the broader multi-language platform scope, and Session AF's handoff names
only the genuinely remaining work.
