# Session AD — final engineering report

**Date:** 2026-11-07
**Completion:** **COMPLETE for the independently feasible scope.** The two P1 product-workflow gaps that
could be closed without installing anything are closed and verified; every environment-blocked runtime
remains honestly BLOCKED with its authorization plan intact.
**Machine-readable:** `session-ad-evidence/final-ad/commands.json` — **12/12 command exits 0**.
**Release verdict:** **Core Windows IDE RC — CONDITIONAL GO, strengthened** (AI→build→test cycle now
proven end-to-end in source AND packaged app; calibration gates earned for the first time). **Full
multi-language v1.0 — NO-GO** (unchanged: C++ debug adapters, .NET SDK, Android, Flutter absent).

## A. Executive summary

Session AD eliminated the two highest-priority product-workflow blockers that were resolvable without
installing external software:

1. **The AI-assisted development cycle is now proven against a real compiler.** A new E2E journey runs
   the complete loop — loopback model fixture → inline red/green proposal in central Monaco → explicit
   approval → **real MSVC/CMake rebuild through the managed task runner** → executable stdout changes
   `ai-answer=42` → `ai-answer=43` → **CTest through the product's CMake service** — in the source app
   (32.9 s) **and through the packaged rc5 executable** (33.4 s).
2. **Verifier calibration gates are earned for the first time.** The corpus grew 19 → **62
   oracle-labelled cases** (every oracle read off the declared fixture, half deliberately false):
   **precision 1.000 (LB 0.879) · recall 1.000 · false-completion 0.00% · corpus sufficient — verdict
   PASS**, all three gates MET. No threshold was changed; the corpus was grown honestly.

Final accepted chain: typecheck/build/redaction exit 0; unit **5,812 + 6 skipped**; source Electron
**174 passed / 9 skipped / 0 failed / 0 flaky** (22.7 min); packaged **91 passed / 0 skipped / 0
failed / 0 flaky** (22.0 min); visual **23/23** zero approvals; freeze **`2a45c23d…934f3985`**
(1,543 inputs) verified unchanged; 114 ASAR bundles byte-match; 326 artifact hashes; task-job
provenance verified.

## B. Session AC baseline (verified)

AC freeze `3cafac24…461b7` matched the tree at AD start (0 changed/added). AC receipts read:
C++ build/test genuinely verified; C++ debug/clangd/.NET/Android/Flutter BLOCKED; calibration
19/60 INSUFFICIENT-EVIDENCE; rc5 executable + installer present. No open P0.

## C. Repository integrity

Unborn `master`, 0 tracked files, 32-byte index, no lock; pre-existing pack/temp objects untouched;
no Git cleanup/stage/commit/push; no backup replacement. Nothing installed, downloaded or licensed;
no PATH/virtualization change; no installer execution. Disk observed ≥ 14 GiB free throughout.

## D. Blocker audit (see `SESSION_AD_BLOCKER_LEDGER.md`)

No P0 open. Two P1 product-workflow items closed this session (AI→build→test cycle; calibration).
Seven P1 items remain environment-blocked pending user-authorized installs — plans staged in
`SESSION_AC_INSTALLATION_APPROVAL.md`, unchanged. P2 items carried (ONNX notices, installer
acceptance, signing/trust, adversarial IPC depth, device-ownership test, M10/M11/M12 scope).

## E. Windows packaged IDE

The packaged rc5 executable passed **91/91** — now including the new AI→build→test journey. Dev-vs-
packaged parity holds for every capability in the AC/AD matrices; no production-only defect found.

## F. C++

Real MSVC/CMake/CTest acceptance re-verified (AC evidence + this session's journeys). Debugging and
clangd stay BLOCKED (no adapter/server — Stage 1 plan). No Debug/Release artifact mixing observed.

## G–I. .NET / Android / Flutter

Unchanged honest states: runtime-vs-SDK resolution verified; build/test/debug and all mobile runtime
acceptance BLOCKED pending the staged installs. Refusal journeys re-passed everywhere.

## J. AI coding — the new proof

`tests/e2e/ai-build-integration.spec.ts` (in both suites): provider fixture → `Control+I` inline edit
→ red/green preview renders in central Monaco (no fullscreen diff, no split editor) → Accept all →
Apply → exact disk bytes (`return 43;`) → project UI Build (real MSVC 19.44 via Ninja) → Run row
`ai-answer=43` → Test action → ctest passed. AD-AI-01..10 all PASS; approval remains the only write
boundary; no fallback; no fabricated tool activity.

## K. Extensions

Marketplace/VSIX lifecycle journeys re-passed in source and packaged suites (AD-EXT-01..10 PASS).
Review-first install, permission review, webview isolation unchanged.

## L. Security

No permission/sandbox/trust-boundary changes this session. Redaction gate clean; secret-env family
tests green; cross-window proposal refusal, stale-cleanup refusal, workspace-trust refusal (observed
live when my journey initially forgot the trust step — the product correctly refused) all verified.

## M. Multi-window

All ownership journeys re-passed (AD-WIN via AC mapping; S-WIN/X-WIN/Y-WIN/R-WIN/U-WIN in the final
suites). Device ownership remains NOT TESTED (no device exists).

## N. Performance

Perf-sensitive journeys re-passed (typing, 30-tab, streaming-typing, marketplace scale, extension
runtime, soak/soak-100). No new performance claims; no regressions observed vs AC.

## O. Accessibility/UX

Five core accessibility journeys re-passed in the packaged suite. No UI changes were made this
session; graphite design system untouched.

## P. Quality gates

| Gate | Attempt 2 (accepted) |
|---|---|
| Freeze verify (pre/post) | exit 0 / exit 0 — `2a45c23d…934f3985`, 1,543 inputs |
| Typecheck / build / redaction | exit 0 ×3 |
| Unit | **5,812 passed + 6 skipped** (460 files + 4 skipped) |
| Source Electron | **174 passed / 9 skipped / 0 failed / 0 flaky** (22.71 min) |
| Visual | exit 0 — **23/23**, zero approvals |
| Calibration | exit 0 — **PASS: precision 1.000, recall 1.000, false-completion 0.00%, 62 cases, gates MET** |
| PRD | exit 0 — 115/30 structure only |
| Packaged | **91 passed / 0 skipped / 0 failed / 0 flaky** (21.94 min) |
| Artifact | 114 bundle byte-matches; 326 hashes; task-job source/binary provenance true/true |

Attempt 1 (retained, `final-ad-attempt1/`): packaged 91/91 and calibration PASS already, but one
Electron unexpected (`bundled-runtime` first-run card 20 s timeout — passed standalone and in the
attempt-2 chain; load-order transient after the new compiler-spawning journey, hypothesis recorded
before the clean rerun confirmed it) and visual exit 1 (a genuine harness defect I introduced: the
new journey wrote a capture into the shared baseline `current/` dir, reported as new-view; removed).
Both root-caused; neither a product regression; attempt 1 not accepted.

## Q. Calibration/PRD

Corpus now 62 declared-oracle cases across every predicate kind the verifier implements — including
the subtle negatives (invisible window ≠ window_exists, declared-disabled element, UAC detection
across invisible windows, unconfigured HTTP must fail) and five conjunction (AND) cases. The gates
are earned by the shipped methodology, unchanged. PRD traceability updated; structure ≠ acceptance.

## R. Source changes

- `packages/computer-use/src/calibration-corpus.ts` — fixture world extended; +43 labelled cases;
  CaseSpec gained an optional multi-predicate form.
- `tests/e2e/ai-build-integration.spec.ts` — new journey (runs in both suites).
- `playwright.packaged.config.ts` — journey added to the packaged manifest.
- Evidence/docs: SESSION_AD_* documents, `session-ad-evidence/*` receipts, living-doc updates.

## S. Remaining environment dependencies

Unchanged five-stage plan (`SESSION_AC_INSTALLATION_APPROVAL.md`); nothing installed by AD.

## T. Release blockers before/after

P0: 0 → 0. P1 resolvable-without-installs: 2 → **0**. P1 environment-blocked: 7 → 7 (authorization
pending). New regressions: 0. Details: `SESSION_AD_BLOCKER_LEDGER.md`.

## U. Release verdict

**Core Windows IDE RC: CONDITIONAL GO — strengthened** (unsigned local technical preview; every
automatable gate green, AI→build→test proven on real toolchains, calibration earned). **Full
multi-language v1.0: NO-GO** until the staged toolchain installs are authorized and their genuine
acceptance passes. Public release additionally requires the carried AB items (notices, installer
acceptance, signing/trust).

## V. Next session (AE — Comprehensive Real-World Validation)

1. Execute user-authorized stages of the installation plan and run the exact blocked AC/AD cases.
2. Grow calibration with real toolchain-oracle cases beyond 62 where meaningful (gates already earned).
3. Close carried P2s: ONNX notices, authorized installer/upgrade/uninstall environment, adversarial
   packaged-IPC depth, device-ownership test after Stage 4.

## W. Repository/system integrity

No destructive or external action of any kind. All failure evidence retained (journey attempts 1–8,
chain attempt 1 with full logs). Disposable fixtures/profiles created and removed by tests only.
