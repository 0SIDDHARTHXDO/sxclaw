# Session AE — final engineering report

**Date:** 2026-11-07
**Completion:** **COMPLETE for the independently feasible real-world acceptance scope.** The full
developer-journey matrix ran against the actual packaged Windows executable; one new recovery
capability (renderer-crash auto-reload + hard-termination relaunch) is proven in both suites; zero
FAIL cases; both attempt-1 transients diagnosed, reclassified, and superseded by a clean attempt 2.
**Machine-readable:** `session-ae-evidence/final-ae/commands.json` — **12/12 command exits 0**;
`session-ae-evidence/acceptance-matrix.json` — **110 IDs: 89 PASS / 21 BLOCKED / 0 FAIL / 0 NOT TESTED**.
**Release verdict:** **Core Windows AI-Native IDE RC — CONDITIONAL GO (strengthened: crash/restart
recovery now proven in the packaged app). Full multi-language v1.0 — NO-GO** (C++ debug/clangd,
.NET SDK, Android, Flutter absent — staged install plan still awaiting user authorization).

## A. Executive summary

Session AE answered the mission question — *can a developer use SXCLAW for real work without data
loss, fabricated functionality, or serious integration failures?* — with evidence: the complete
developer-journey matrix (110 cases across five verification layers) ran against the actual packaged
executable, including a NEW recovery capability proven this session: a **real renderer crash**
(`forcefullyCrashRenderer`) triggers the product's `renderer_auto_reload` handler (verified in the
product's own startup log), and a **hard termination** (whole owned process tree, `taskkill /T /F`)
followed by relaunch with the same profile restores the workspace, tabs and saved source exactly —
in the source app and in the packaged rc5 executable.

Final accepted chain: unit **5,812 + 6 skipped**; source Electron **176 / 9 skipped / 0 failed /
0 flaky** (20.4 min); packaged **93 / 0 / 0 / 0 flaky** (20.3 min); visual **23/23** zero approvals;
calibration **PASS — gates earned** (62 cases, precision 1.000); redaction clean; freeze
**`a841ca24…2cf0ea`** (1,544 inputs) verified unchanged; 114 ASAR bundle byte-matches; 326 hashes;
task-job provenance true/true.

## B. Session AD baseline (verified)

AD freeze `2a45c23d…934f3985` matched the tree at AE start. AD receipts: AI→build→test cycle proven;
calibration gates earned; packaged 91/91; no open P0. rc5 executable + unsigned installer present.

## C. Repository integrity

Unborn `master`, 0 tracked files, 32-byte index, no lock, pack/temp objects untouched. No Git
cleanup/stage/commit/push. No installs/downloads/licenses; no PATH/virtualization change; no
installer execution. ≥13 GiB free throughout.

## D. Windows packaged application

93/93 packaged tests including the new crash-recovery journeys. First-run flow (offline entry,
workspace open, edit/save, relaunch restore) verified. Toolchain paths resolve (MSVC 19.44). No
dev-vs-packaged divergence found.

## E. Core editor

Open/edit/save exact bytes, 30-tab restoration (pins/cursor/selection/scroll), external-change
conflict handling, missing-file retry — all packaged-verified. **NEW:** saved source survives a real
renderer crash and a hard process-tree termination + relaunch; dirty-unsaved content is honestly
documented as not persisted (no claim made).

## F. Smart Entry/projects

Smart Entry goals, recent/pinned resume, per-language panels, bounded large trees, project switching
— packaged-verified (AE-PROJ-01..08 PASS).

## G–K. Languages

C++: full build/run/CTest cycle REAL (MSVC 14.44/CMake 3.31.6); native debug + clangd BLOCKED
(Stage 1). Node/Python: real run/debug/attach journeys PASS. .NET: resolution/global.json PASS,
build/test/debug BLOCKED (no SDK — Stage 2). Android: metadata/refusal PASS, build/emulator/device
BLOCKED (Stages 3–4). Flutter: recognition/consent PASS, LSP/run/debug/Hot Reload BLOCKED (Stage 5).

## L. AI coding

AD-AI-01..12 re-passed in the packaged suite, including the AD flagship: approved inline edit →
real MSVC rebuild → changed executable output → CTest. Routing exact, no fallback, approval is the
only write boundary.

## M. Extensions

Full VSIX lifecycle (install→permission review→activate→sidebar→commands→webview→disable/uninstall)
packaged-verified. Live Open VSX search re-verification deferred (Z-era live receipts retained);
fixture journeys re-passed.

## N. Multi-window

Concurrent build/AI/extension/debugger workloads; closing one window preserves the other's debugger;
no cross-window file access — packaged-verified.

## O. Recovery — the new evidence this session

- **Journey 1:** `forcefullyCrashRenderer()` on the main window → `renderer_auto_reload` recorded in
  the product's startup log (synchronous appendFile, asserted from disk); no crash-loop page.
- **Journey 2:** whole-owned-tree `taskkill /T /F` (hard termination) → singleton-lock cleanup →
  relaunch with the same profile → workspace tree, saved.ts tab and edited bytes restored.
- Both journeys pass in source and packaged suites. Unsaved-buffer non-persistence documented
  honestly (not claimed as recovery).

## P. Security

No boundary changes. Payload/schema/ownership refusals, traversal/symlink refusals, AI approval
gates, extension sandbox, secret redaction — all re-verified in the packaged suite. Package scan:
no credential-shaped values. Installer generated, never executed.

## Q. Performance

Typing/tab-switch/streaming-latency/soak journeys re-passed (soak-100: 5 processes constant across
100 cycles). No regressions vs AD; no new claims beyond recorded journeys.

## R. Accessibility

Five core journeys re-passed (keyboard/Escape/focus, computed WCAG contrast, 125/150/200% scaling,
forced colors, semantics). Inline red/green uses structural (non-color) markers. No WCAG
certification claimed.

## S. Test infrastructure

AD attempt-1 transient (bundled-runtime) and AE attempt-1 transient (Y-PROJECT under Flutter-panel
load right after the taskkill-heavy crash journeys) both: failed in chain → passed standalone →
passed in the clean full rerun → hypothesis recorded before the rerun. All 11 crash-journey attempts
retained; the journey-1 `rmSync(...).catch` on a synchronous API was a real harness bug (fixed).

## T. Full quality gates

| Gate | Attempt 2 (accepted) |
|---|---|
| Freeze verify (pre/post) | exit 0 / exit 0 — `a841ca24…2cf0ea`, 1,544 inputs |
| Typecheck / build / redaction | exit 0 ×3 |
| Unit | **5,812 + 6 skipped** |
| Source Electron | **176 / 9 skipped / 0 failed / 0 flaky** (20.4 min) |
| Visual | **23/23**, zero approvals |
| Calibration | **PASS — precision 1.000, false-completion 0.00%** (gates earned) |
| PRD | 115/30 structure only |
| Packaged | **93 / 0 / 0 / 0 flaky** (20.3 min) |
| Artifact | 114 byte-matches; 326 hashes; task-job provenance true/true |

## U. Calibration/PRD

Calibration gates remain EARNED at 62 cases (PASS). PRD traceability updated; structure ≠ acceptance.

## V. Changed files

- `tests/e2e/crash-recovery.spec.ts` (new), `playwright.packaged.config.ts` (+1 journey).
- Evidence/docs: SESSION_AE_* reports, `session-ae-evidence/*`, living-doc updates.
- Product source: **none** (third consecutive session without product regressions).

## W. Remaining release blockers

Unchanged from AD: seven P1 environment blockers (staged plans ready), P2 carried items (ONNX
notices, installer acceptance, signing/trust, forged-sender E2E depth, device ownership, M10/M11/M12).

## X. Release readiness

**Core Windows AI-Native IDE RC: CONDITIONAL GO** (unsigned local technical preview — every
automatable gate green, AI cycle + crash recovery proven in the packaged app). **Full multi-language
v1.0: NO-GO** until staged installs are authorized and their acceptance passes. Distribution still
requires the carried AB items.

## Y. Session AF requirements

Final certification only: (1) execute user-authorized install stages + exact blocked cases;
(2) close carried P2s; (3) produce the v1.0 decision and distribution readiness; (4) full handoff.

## Z. Repository and system integrity

No unauthorized installs, Git operations, destructive actions, or system changes. All failure
evidence and old candidates retained.
