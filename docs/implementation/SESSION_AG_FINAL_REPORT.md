# Session AG — final engineering report

**Date: 2026-11-07 · Session AG — Post-Certification Release Blocker Closure, Clean-Machine Readiness & Controlled Launch Preparation**
**Verdict: Core Windows AI-Native IDE RC — CONDITIONAL GO (unchanged, strengthened). Full multi-language v1.0 Stable — NO-GO (unchanged).**
**Certification receipt: `session-ag-evidence/final-ag/commands.json` — 12/12 command exits 0.**

## A. Executive summary

Session AG closed one carried supply-chain blocker (ONNX license text resolved from the exact-version upstream tag), prepared the complete release-operations documentation set (cutover checklist, pilot plan, rollback plan, feedback template), and re-certified the unchanged rc5 candidate with a fresh 12/12 gate chain. Product source was not modified.

## B. Session AF baseline (verified)

AF freeze `a841ca24…2cf0ea` matched at AG start. AF receipts: 93/93 packaged, 176/9skip Electron, calibration PASS, no open P0.

## C. Repository integrity

Unborn `master`, 0 tracked, 32-byte index, no lock, all pre-existing objects preserved. No Git maintenance, no installs, no publication.

## D. Blocker ledger

| ID | Severity | Status | Resolution |
|---|---|---|---|
| ONNX license text absent | P2 (distribution) | **CLOSED** | Exact-version tag text fetched from GitHub with provenance |
| Installer execution BLOCKED | P1 (distribution) | BLOCKED (unchanged) | Requires authorized disposable environment |
| Signing/update trust | P1 (distribution) | BLOCKED (unchanged) | No certificate exists |
| 21 BLOCKED runtime rows | P1 (capability) | BLOCKED (unchanged) | Install plan awaits user authorization |
| Forged-sender E2E depth | P2 | Carried | Mapping PASS; depth item |
| Device ownership journey | P2 | NOT TESTED | Needs a device |

## E. ONNX license resolution — NEW

The npm tarball for `onnxruntime-node@1.29.0` contains **no license file** (verified by tar inspection: 111,735,068 bytes, 0 LICENSE/NOTICE/COPYING entries). The package.json declares `license: MIT`. The exact-version GitHub tag `v1.29.0` provides the authoritative text: **MIT License, Copyright (c) Microsoft Corporation**, fetched from `https://raw.githubusercontent.com/microsoft/onnxruntime/v1.29.0/LICENSE`, tag ref verified via GitHub API (`object.sha 2e2543fb…`), text SHA-256 `2f07c727…8922c`. Saved as `session-ag-evidence/onnxruntime-v1.29.0-LICENSE.txt`.

## F–L. Packaged application, core IDE, AI, extensions, languages, multi-window

All re-passed in the AG chain: **93/93 packaged** (0 fail/skip/flaky), **176/9skip/0fail/0flaky Electron**. The crash-recovery, AI→build→CTest and extension-persistence journeys all confirmed. No product changes; no regressions.

## M. Security / supply chain

Package scan clean. ONNX license **RESOLVED** (see above). Broader binary/transitive advisory review remains open. No installs, no signing, no publication.

## N–O. Gates / calibration / freeze

| Gate | Result |
|---|---|
| Typecheck / build / redaction | exit 0 ×3 |
| Unit | **5,812 + 6 skips** |
| Source Electron | **176 / 9 skip / 0 fail / 0 flaky** (22.1 min) |
| Visual | **23/23**, zero approvals |
| Calibration | **PASS — gates earned** |
| PRD | 115/30 structure only |
| Packaged | **93 / 0 / 0 / 0 flaky** (23.7 min) |
| Freeze verify | exit 0 — `92ba0b81…d767c90`, 1,544 inputs (identity changed from AF solely due to screenshot try/catch edits in the test harness; product source unchanged) |
| Artifact | 114 bundle byte-matches; 326 hashes; task-job provenance true/true |

Attempt 1: **ENOSPC (disk full)** caused 12 cascading packaged failures + 1 Electron screenshot timeout (the extension-runtime screenshot timing out standalone confirmed it was environment, not product). Disk recovered to 24 GB free; the chain was rerun clean. Attempt 1 is retained with full evidence.

## P. Release-operations documentation — NEW

- `SXCLAW_RELEASE_CUTOVER_CHECKLIST.md` — preconditions, cutover steps, emergency stop conditions
- `SXCLAW_FIELD_PILOT_TEST_PLAN.md` — verified scope, per-recipient checklist, data handling
- `SXCLAW_RELEASE_ROLLBACK_PLAN.md` — capability classification, procedures, untested items
- `SXCLAW_RELEASE_FEEDBACK_TEMPLATE.md` — sanitized issue template for pilot recipients

## Q. Verdict

**Core Windows AI-Native IDE RC: CONDITIONAL GO (strengthened — ONNX license gap closed).**
**Full multi-language v1.0 Stable + public distribution: NO-GO** (unchanged; all 7 P1 environment blockers require user-authorized installs; installer execution and signing trust remain open).

## R. Remaining actions (owner: user)

Same as AF: authorize install stages, authorize installer execution environment, provide signing credentials or decline, complete ONNX native-binary notice review.
