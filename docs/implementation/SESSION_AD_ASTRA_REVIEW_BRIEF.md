# Session AD — Astra review brief

**2026-11-07 · Two substantive changes only; everything else is evidence. Product security surface
untouched.**

## 1. Calibration corpus growth — verifier semantics now load-bearing

`packages/computer-use/src/calibration-corpus.ts`: fixture world extended (visible PowerShell window
with a declared-**disabled** button, an **invisible UAC dialog**, build/test files on the declared
disk, a third process) and 43 new hand-labelled cases, including five multi-predicate conjunctions.
The gates are now **earned** (62 cases, 0 false-completions, precision 1.000) — which means the
shipped verifier's semantics for `window_exists` (visibility-filtered), `element_enabled`,
`no_uac` (scans *all* windows), unconfigured `http_ok` (must fail) and AND-conjunctions are now
gate-bearing. Any future change to those code paths can fail the calibration gate — that is the
intended ratchet.

Review questions: (a) are the invisible-window labels the semantics we *want* (window_exists filters
visible; no_uac does not — deliberately asymmetric, matches real UAC watchdog needs)? (b) is
`CaseSpec.predicates` (AND) the right conjunction model, or do future cases need OR/tier-mixing?

## 2. New AI→build→test journey — no product change, but it crosses every boundary

`tests/e2e/ai-build-integration.spec.ts` chains the inline AI patch engine to the real MSVC task
runner and CTest service in ONE journey, in both suites. It required no product change — which is
itself the finding: approval gates, revision guards, task ownership and the AB Job-Object launcher
held under a real compiler. Eight failed attempts are retained; two of the failures were the product
and linker being **right** (workspace-trust refusal; LNK2019 for a genuinely unresolved symbol).

Review: the journey selects toolchain via the production `selectToolchain` IPC and generator/kit via
the project UI — confirm that is the sanctioned configuration path (no test-only backdoor).

## 3. Unresolved architecture risks (carried, unchanged)

- No LLDB-DAP/NetCoreDbg/Android/Flutter runtimes — all acceptance BLOCKED pending staged installs.
- ONNX notice inventory; installer execution acceptance; signing/trust decision.
- Forged-sender E2E depth (AD-SEC-02 is a mapping PASS over sender-scoping evidence).
- Device-ownership test requires a real device.

**Evidence:** `session-ad-evidence/final-ad/*` (12/12 exits 0), `final-ad-attempt1/*` (retained
failures + dispositions), `SESSION_AD_BLOCKER_LEDGER.md`, `npm run calibration` PASS receipt.
