# Session AF — final engineering report

**Date: 2026-11-07 · Session AF — Final v1.0 Release Certification**
**Verdict: Core Windows AI-Native IDE RC — CONDITIONAL GO (local unsigned technical preview).**
**Full multi-language v1.0 Stable — NO-GO.**
**Certification receipt: `session-af-evidence/final-af/commands.json` — 12/12 command exits 0.**

## A. Executive summary

Session AF certified the final release candidate end-to-end. The accepted chain re-ran every gate on
the frozen source: unit **5,812 + 6 skips**, source Electron **176 / 9 skips / 0 failed / 0 flaky**,
**packaged 93 / 0 / 0 / 0 flaky**, visual **23/23** (zero approvals), calibration **PASS — gates
earned** (62 declared-oracle cases, precision 1.000), redaction clean, freeze
**`a841ca24…2cf0ea`** (1,544 inputs) verified unchanged, **114 ASAR bundles byte-matched** the
rebuilt output, and **326 artifact hashes** recorded with task-job provenance. The rc5 executable
and installer artifacts are unchanged since Session AB — no product source changed across AD/AE/AF.

## B. Session AE baseline (verified)

AE freeze `a841ca24…2cf0ea` matched at AF start; AE receipts: 110-case matrix 89 PASS / 21 BLOCKED /
0 FAIL, crash/recovery proven, calibration PASS, no open P0. rc5 executable + installer present.

## C. Repository integrity

Unborn `master`, 0 tracked, 32-byte index, no lock; pre-existing pack/temp objects preserved; no Git
maintenance, staging, commit, push or backup replacement. No installs/downloads/licenses; no
PATH/virtualization change; no installer execution; ≥13 GiB free at chain start.

## D. Blocker audit

No P0 known open. P1 environment blockers unchanged (7, staged plans ready). P2 carried items
documented in the ledger and known-limitations. One source-suite transient in AF attempt 1
(U-PRESET real-MSVC build failed once under load; standalone 4/4; clean chain passed 176/0/0 and
packaged 93/93 with the identical preset machinery) — classified with retained evidence.

## E–F. Windows executable / installer

rc5 artifacts re-verified byte-identical: `SXCLAW.exe` (245,289,984 B,
`449eac96…4706`), NSIS installer (209,881,763 B, `10a767dd…4f5`). **NotSigned** (Authenticode).
Installer **never executed** — installation/upgrade/uninstall acceptance BLOCKED (authorized
disposable environment required). Attempt-1 U-PRESET transient diagnosed and superseded by the
clean attempt-2 chain.

## G–I. Core IDE / AI / inline editing

All packaged journeys re-passed: file operations with exact bytes, 30-tab restoration, Smart Entry,
offline editing, AI exact routing/streaming/cancellation, central-Monaco inline red/green with
per-hunk approval, stale/dirty/traversal refusals, multi-file integrity, **AI proposal → approval →
real MSVC rebuild → run 43 → CTest** (AD proof, re-run in the AF chain).

## J–L. Extensions / languages / multi-window

Full VSIX lifecycle packaged-verified; compatibility honesty maintained. C++ build/run/CTest real
where MSVC exists; Node/Python real; C++ debug/clangd/.NET/Android/Flutter BLOCKED (staged plans).
Multi-window ownership journeys re-passed; device ownership NOT TESTED (no device).

## M. Security

No boundary changes in AF. Payload/schema/ownership/confinement refusals, secret redaction,
extension sandbox and package scan all clean. Signing truthfully NotSigned. Any unresolved P0
security defect would force NO-GO — none exists.

## N. Performance / O. Accessibility

Typing/tab-switch/streaming-latency/soak journeys re-passed (soak-100: 5 processes constant).
Five accessibility journeys re-passed (keyboard/focus/contrast/scaling/forced-colors/semantics);
non-color markers on inline proposals; no WCAG certification claimed.

## P–S. Gates / calibration / artifacts / supply chain

As summarized above; attempt-1 evidence retained with disposition (`final-af-attempt1/attempt1-record.md`).
SBOM/license inventory exists with documented scope limits (ONNX text open). Package scan clean.

## T–U. Artifacts and limitations

`SXCLAW_RELEASE_MANIFEST.json.md` carries paths, sizes, hashes, signing status and identity for every
artifact. `SXCLAW_KNOWN_LIMITATIONS.md` carries the full 24-item honest list.

## V. Release verdict

**Core Windows AI-Native IDE RC: CONDITIONAL GO** (local unsigned technical preview).
**Full multi-language v1.0 Stable + public distribution: NO-GO.** Rationale and scope boundaries:
`SESSION_AF_RELEASE_VERDICT.md`.

## W. Remaining mandatory actions

1. User authorization of install stages (unblocks 21 BLOCKED rows) → then their genuine acceptance.
2. Authorized disposable Windows environment → installer/upgrade/uninstall acceptance.
3. Signing + update-trust decision (requires user credentials/infrastructure).
4. ONNX notice text + full advisory/binary review.
5. Optional engineering: forged-sender E2E depth, device-ownership journey (needs a device).

## X. Final technical handoff

Read order for any future session: `memory.txt` (top block) → `RESUME_HERE.md` →
`SESSION_AF_FINAL_REPORT.md` → `session-af-evidence/final-af/commands.json` → `SXCLAW_RELEASE_MANIFEST.json.md`
→ capability matrices. Architecture, commands, security model and verification layers:
`SXCLAW_DEVELOPER_GUIDE.md`. Packaging: `WINDOWS_PACKAGING.md`. User operations: `SXCLAW_USER_GUIDE.md`.

## Y. Repository/system integrity

No unauthorized installation, license acceptance, PATH/virtualization/service/startup change,
installer execution, signing, publication, Git cleanup/stage/commit/push, or data deletion. All
failed attempts, prior candidates and Git objects preserved.
