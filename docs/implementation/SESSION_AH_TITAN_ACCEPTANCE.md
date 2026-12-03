# Session AH — acceptance checkpoint

## USER DELIVERABLE — AH rc6 installer + portable app (supersedes rc4/rc5 as the shipping candidate)

**Installer:** `release/session-ah-rc6/SXCLAW-0.1.0-rc.ah.6-x64-unsigned.exe` — 64-bit NSIS, per-user, bundles app + Node 24.22.1 runtime + task owner + ripgrep + node-pty + ONNX Runtime + license texts. SHA-256 `e03d28d426976d23ab97a40647d54a0d7fcbd6e104ef8a8429cf07a0bab3ff46`. NEVER executed in AH (install acceptance = separate authorization).

**Portable:** `release/session-ah-rc6/win-unpacked/` (whole tree; exe SHA-256 `775f0e414c41ef466f6fe326fc69abf64f52aef6ec3e19b903037867a46b91d2`).

**Icon:** the user's SX monogram is the exe/installer/shortcut icon (7 sizes verified; extracted exe icon visually confirmed).

**Offline guarantee:** the rc5 build silently baked hosted-auth config from a root .env (sign-in-only gate, no Continue offline). rc6 forces an offline build, asserts the shipped asar carries no hosted endpoint, and the packaged-startup regression test now passes: 106/106 packaged journeys green on this exact build. Source `b6f4c3bf1ea064977633ae94b85745bc2ed6d5afc7f875f0919d465e8ed0dd61` line of testing carried through rc6's own freeze receipt (`rc6-verify/source.json`).

## AH rc4 final chain — GREEN (supersedes every earlier AH interim total)

**PARTIALLY COMPLETE — NO-GO for public release; controlled engineering testing only.**

Candidate **0.1.0-rc.ah.4** (`release/session-ah-rc4/win-unpacked`, unsigned). 13/13 gate stages green across `ah-final-attempt5` + `ah-final-resume2` (failed intermediate attempts retained). Frozen source **1558 inputs**, `b6f4c3bf1ea064977633ae94b85745bc2ed6d5afc7f875f0919d465e8ed0dd61`, verified unchanged at chain end. Unit **5897 passed / 0 failed / 6 skipped**. Full source suite **187 passed / 0 failed / 9 skipped / 0 flaky**. Full packaged suite on the actual rc4 executable **106 passed / 0 failed / 0 skipped / 0 flaky**. Visuals 23/23 + 23/23, zero approvals. 114 bundle byte-matches, 324 artifact hashes, candidate reuse re-verified in-receipt.

New client-facing capabilities this push: single logged auto-retry for transient linker output locks on builds; live mid-task typed guidance delivered to the Computer-Use agent at the next step boundary; explicit user-initiated local screen preview. Standing limits unchanged (physical voice, model-driven desktop/video tasks, account partition, installer/signing — each needs its own authorization or further engineering).

## Current RC3 status — supersedes interim green RC1 references

**PARTIALLY COMPLETE / NO-GO.** Current source: **1556 inputs**, `042717b02fb7f6c6dec308bcff0ef74b81a7d6b2fe97fa7bc6a981ec8b1c1e89`. Unit **5888 passed / 0 failed / 6 skipped**. Latest full source run: **185 passed / 1 failed / 9 skipped / 0 flaky**. The failure is a real MSVC **LNK1168 cannot open answer.exe for writing**; root cause remains unresolved. Full current packaged suite did not run.

Corrected offline candidate **0.1.0-rc.ah.3** at `release/session-ah-rc3/win-unpacked` passed **11 targeted package tests / 0 failed / 0 skipped** (UI, consent, recording, scheduling, startup). RC2's normal startup failed due to inherited hosted-auth build settings; RC3 explicitly cleared those settings and revalidated normal startup. Neither correction erases the native build failure. Earlier RC1 full source185/9skip and package104/104 are retained historical results, not current certification.

Canonical receipts: `session-ah-titan-evidence/final-gates.json`, `rc2-final/source.json`, `rc3-checks/commands.json`, `rc3-checks/package.json`, `rc2-native-build-failure.md`. Remaining account/browser/desktop/physical-voice and release gaps remain open.

**PARTIALLY COMPLETE; full-product NO-GO.** This ledger does not close the full Titan mission.

## Completed runs

| Receipt | Scope | Pass | Fail | Skip | Notes |
|---|---|---:|---:|---:|---|
| baseline-gates/unit.json | Original AH baseline | 5812 | 0 | 6 | Gateway services omitted by original glob. |
| regression-01/unit.json | First aggregate attempt | 5877 | 1 | 6 | Retained ZIP fixture checksum/timestamp defect; chain stopped. |
| regression-02/unit.json | Safety slice | 5882 | 0 | 6 | Includes gateway services and new safety tests. |
| regression-02/electron.json | Safety slice targeted source | 15 | 0 | 0 | 0 flaky; unchanged source freeze. |
| schedule-integration-01.json | Cron/provider/gateway targeted | 39 | 0 | 0 | Isolated provider fixtures. |
| computer-use-after-01.json | Computer Use package | 1263 | 0 | 0 | Includes stricter completion predicates; not 1263 real desktop tasks. |
| regression-03/unit.json | Current frozen source | 5888 | 0 | 6 | Build/typecheck/redaction and freeze verify also exit 0. |
| regression-03/electron.json | Current targeted source | 16 | 0 | 0 | 0 flaky; includes exact-provider cron gateway. |
| package-01/focused.json | Actual AH rc1 executable | 10 | 0 | 0 | 0 flaky; not installer acceptance. |
| browser-runtime-01.json | Real production BrowserWorker | 1 | 0 | 0 | Actual installed Chromium, owned loopback page, credential field refused. Injected local-origin guard; not model/tool approval E2E. |

Do not sum overlapping runs. Completed full source `full-source-01.json`: **185 pass / 0 fail / 9 skip / 0 flaky**. Completed actual AH package `package-01/full.json`: **104 pass / 0 fail / 0 skip / 0 flaky**. Source visual comparison: **23/23**, zero approvals.

## Non-numeric gates

- Calibration: 62 synthetic oracle-labelled cases, 28 true-pass/34 true-fail, zero observed false-pass/false-fail. Reported precision lower bound 0.879; not 98% confidence. No thresholds/corpus changed.
- PRD: structural checker passes, 115 groups/30 backlog areas. Its own statuses are 0 working/96 partial/6 missing/12 unverified/1 external-blocked. Not feature certification.
- Packaging: 114 bundle matches, 324 artifact hashes, task helper provenance matched, unsigned.
- Visual: required extension screenshots restored; full source comparator23/23, no approvals. Final post-package comparison recorded separately.
- Physical microphone/speech/TTS and real desktop actuation: not yet accepted. Synthetic audio results are labelled explicitly.

## Retained failures

- Unmanaged IPC accepted before repair (`ipc-before.log`).
- Gateway null-ID assertion exposed by test discovery (`security-gateway-unit-02.json`); updated to stronger persisted/transport correlation checks.
- Three scheduler cancellation failures before repair (`scheduler-cancel-before.json`).
- Four verifier false-positive failures before repair (`verifier-before.json`).
- Build-02 missing `voiceStarting` prop; fixed then rebuilt.
- Regression-01 checksum-pinned Gradle ZIP was regenerated with timestamp differences; fixture now copies exact archive, verification unchanged.

## Required completion still open

Account-data isolation; browser network request boundaries; Windows host privacy/scope validation; genuine model-driven desktop task; real recognition/output/multilingual/duplex voice and cross-pillar spoken actions; full threat/security review; installer/version-pair recovery; manual assistive technology; longer mixed soak; remaining AH reports and PRD updates.
