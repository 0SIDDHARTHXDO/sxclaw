# Session AH — Project Titan engineering report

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

**Status: PARTIALLY COMPLETE. Verdict: NO-GO for the full three-pillar product/public release.**

The implemented safety/automation/UI slice has been built and tested, but the latest full regression is not green. The mission is not audit-only: concrete production repairs, real browser/desktop adapter actions and new Windows candidates were completed.

## Three pillars

| Pillar | Initial condition | Work completed | Verification | Remaining condition |
|---|---|---|---|---|
| Automation | Substantive agent/host/gateway code; cancellation, cron wiring and verifier gaps | Scheduler cancel/backoff/drain, cron executor, exact provider selection, approval ownership, pending consent and truthful completion predicates repaired | 39 scheduling tests; Computer Use package1263; real Chromium/Windows UIA adapter checks; source/package cron and approval tests | Partial: full model-driven multi-step computer task, account/network/desktop boundaries incomplete |
| Voice/Jarvis | Web Speech dictation/TTS and Meetings recorder; not a verified duplex agent; payload/lifetime defects | Binary recording IPC, audio-only native consent, independent track cleanup, stale-recognition fencing and accurate starting UI | Real MediaRecorder with synthetic input; source/package capture/denial/persistence; unit race tests | Partial: physical recognition/output, Hindi/Hinglish, duplex/barge-in and spoken cross-pillar tasks incomplete |
| AI IDE | Extensive Monaco/AI/task/debug/extension implementation | Shared IPC/approval/voice safety; existing source-review architecture preserved; screenshot suppression removed | Full source185pass/9skip; exact inline approval→MSVC→CTest; compatible VSIX/windows | Verified subset, not all languages/SDKs or full recovery certification |

## Already correct and preserved

- Central Monaco inline red/green proposals, reject/preview no writes, explicit hunk/file apply and stale/dirty/traversal safeguards: current source AI tests pass.
- Existing MSVC/CMake/CTest and Node/Python paths: actual current source journeys pass where prerequisites exist.
- Compatible extension host trees, output, prompts and sandboxed webview messaging: current source journeys and required screenshots pass.
- Windows Job Object task ownership and per-project services retained; native build-window close leaves another debugger running.
- Existing provider registry and tool/permission architecture reused; no duplicate registry/runner/write service introduced.

## Broken features fixed

1. Unknown IPC senders executed handlers. Added managed main-frame/exact-document admission; real before-test accepted, after-test rejects.
2. All media requests were granted. Added audio-only managed-origin policy and deny-default native consent; camera/denial tests pass.
3. Recording Uint8Array was rejected globally. Bounded backing-buffer accounting restores legitimate recording IPC.
4. Recording tracks depended on successful save and could outlive view teardown. Dedicated resource owner releases on stop/error/dispose and ignores late permission.
5. Cancelled recognition callbacks could affect newer input; Listening was premature. Session identity, final-only delivery and onstart state fix this.
6. Approval requests went to the first window with no response owner. Native owner routing, response checks and close/navigation/workspace cancellation now hold.
7. Approval pending state was registered after send. Registration-before-delivery handles synchronous abort/response and failed delivery.
8. Pending Computer Use consent could not be stopped. Separate consent controller and lock release prevent later capture.
9. Scheduler ignored abort until response/timeout, could not cancel retry backoff and replayed retries after drain. Owned retry timers and cancellation races repaired all three reproduced failures.
10. Cron executor rejected UI-supported cron. Existing timezone evaluator now validates execution.
11. Model-only schedules could silently select a matching provider. Exact provider/model UI plus ambiguity refusal prevents substitution.
12. Verifier accepted unproven custom/empty/zero-change evidence and classified write/run as observation. Four negative regressions now fail closed.
13. Gateway tests were absent from root discovery; enabled them. A stale null-ID assertion was replaced with stronger unique persisted/transport-ID assertions.
14. Seven extension screenshot errors were suppressed; restored failures and per-test attachments.
15. Gradle test re-zipped checksum-pinned data with variable ZIP timestamps; copies exact archive now. Production checksum validation unchanged.
16. Schedule dialog/history classes had no production styling; added bounded graphite modal, form/history layout, focus states and explicit accessible model label. Permanent source/package UI test passes.
17. Late rc2 build inherited hosted-auth settings and failed normal offline startup. Rebuilt rc3 with explicit offline build configuration; normal startup passes. This does not fix the separate unresolved native linker failure.

## Missing capability built

Validated cron execution is now connected to the genuine gateway/chat path with an exact provider/model selector. A real loopback two-provider Electron test demonstrates the selected route and persisted output. This is scheduled text generation, not arbitrary unattended tools.

Resource/session ownership modules are production repairs, not claimed as a completed Jarvis engine.

## Current verification

- Unit: **5,888 passed / 0 failed / 6 skipped**.
- Latest full source Electron/UI: **185 passed / 1 failed / 9 skipped / 0 flaky**. Failure: initial native Debug link, LNK1168; root cause unresolved.
- Current rc3 targeted packaged acceptance: **11 passed / 0 failed / 0 skipped / 0 flaky**. Full rc3 packaged suite **not run** because the full source gate failed.
- Visual comparator: **23/23**, no baseline approvals; new scheduler modal source/package journey passes.
- Earlier rc1 source185/9skip and package104/104 passed, but predate the late UI repair and are historical only.
- Calibration:62 synthetic cases,28 true-pass/34 true-fail;0 false-pass/false-fail; precision lower bound0.879, not98% confidence.
- PRD structural check:115 groups/30 areas; not feature proof.
- Current source freeze1556 inputs: `042717b02fb7f6c6dec308bcff0ef74b81a7d6b2fe97fa7bc6a981ec8b1c1e89`.
- Candidate: `release/session-ah-rc3/win-unpacked`,0.1.0-rc.ah.3, NotSigned;114 bundle matches, artifact/freeze checks pass.
- Earlier rc1/rc2 bounded package scans had zero detector/path/read errors; rc3 rebuilt redaction gate passes. No exhaustive security claim.
- Real browser and Windows UIA adapter checks passed on owned fixtures.

## Incomplete / blocked

The latest native build failure must be root-caused before the full gate can be accepted. Account partition/migration, browser pre-request network enforcement, Windows host scope/elevation/display, genuine full voice conversation and spoken tools, complete integrated desktop tasks, usable unassisted crash recovery, long mixed soak, manual screen-reader scope, missing native/mobile SDK/device acceptance, installer/version-pair rollback, signing/update trust and broader native licensing/advisories.

The initial matrix has87 features. A separate86-case directive ledger explicitly leaves partial/blocked/untested cases visible. No arbitrary completion percentage.

## UI/UX

Preserved graphite density and central editor. Added honest cancellable microphone startup, exact schedule provider selector and corrected privacy copy. This is not the full requested design overhaul/every-control audit. Required extension screenshots and23 baseline views passed; actual Automation/Voice layout review remains narrower.

## Ship readiness

- Private testing: conditional, controlled single-user disposable engineering scope only.
- Public distribution: no.
- All three advertised pillars fully operational: not established.
- No installer executed, external SDK installed, signing, publication, destructive Git maintenance, staging or commits.

## Final user actions — required only where necessary

No user action is needed for further reversible code/fixture work. Physical audio/service consent, exact SDK/device prerequisites, disposable installer environment and signing/distribution decisions are separate authorizations; see SESSION_AH_USER_ACTIONS.md. Never paste production secrets into chat or logs.

## Hinglish summary

IDE ke kaafi real workflows pehle se working the aur unhe preserve karke dobara test kiya. IPC, microphone lifetime/permissions, approvals, scheduler cancel/retry, cron routing aur false-completion checks mein genuine defects mile aur fix hue. Naya AH Windows candidate bana hai; lekin real Hindi/Hinglish voice conversation, account isolation aur full three-pillar workflow abhi complete nahi hain. Isliye status Partial hai—public release ke liye NO-GO, controlled engineering testing ke liye limited scope hi sahi hai.
