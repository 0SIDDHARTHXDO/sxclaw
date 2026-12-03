# Session AH — Automation audit (working)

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

## Located production systems

Agent Chat → ChatService → AgentLoopRunner → ToolRunner/PermissionService; Computer Use UI → ComputerUseService → OperatorLoop → Windows host; BrowserWorker/Playwright; gateway scheduler → AppScheduleExecutor → isolated ChatService; durable schedule/run/checkpoint repositories. These are distinct existing execution modes, not a single universal automation capability.

## Repaired in AH

1. Scheduled active cancellation now settles even if executor ignores AbortSignal; late results cannot turn it into success.
2. Retry backoff is owned, cancellable and counted as queued work. Drain cancels it rather than replaying on resume; overflow fails explicitly.
3. Cron executor now validates with the existing timezone-aware gateway evaluator instead of rejecting every cron task.
4. Schedules use exact providerId/modelId selection. Legacy model-only/default choices are permitted only when unambiguous; no silent fallback to another matching provider.
5. Native window-bound approval delivery/responses; pending Computer Use consent is cancellable before capture begins.
6. Completion verification no longer passes custom claims, empty expected file contents, zero/absent screen change, or treats code writes/runs as read-only observations.

## Current evidence

- Scheduler cancellation before-repair: 12 pass / 3 fail; after repair focused suite passes.
- Cron/executor/provider integration: 39 pass / 0 fail.
- Electron cron gateway test: 1 pass. Two live loopback HTTP providers advertised the same model name; only the explicitly selected provider received the task, and its response was persisted.
- Two-window approval E2E: origin-only delivery and foreign-response denial; no screen capture/action performed.
- Computer Use package after stricter verifier: 1,263 pass / 0 fail.
- Calibration: existing 62 synthetic cases still pass (28 true-pass, 34 true-fail); thresholds/corpus unchanged. This is not real-world accuracy or 98% confidence certification (reported precision lower bound 0.879).
- Latest aggregate regression-03: 5,888 unit pass / 6 skips, 16 targeted Electron pass, frozen source unchanged.

## Important limits and remaining findings

- Scheduled chat currently exposes no tools by design; successful scheduled text generation is not a scheduled desktop/file workflow.
- The cron Electron journey used Run Now on a valid disabled cron definition to avoid leaving an automation behind. It proves gateway/executor routing, not a real wall-clock scheduled fire across sleep/restart.
- Real installed Chromium BrowserWorker local form/credential-field refusal and production Windows UIA exact owned-button invocation passed. These are adapter checks, not full model-driven task acceptance.
- Windows host discovery traverses broad UIA trees, and capture chooses a screen source without demonstrated display-id matching. Scope/privacy and lock/elevation detection need deeper audit before broad claims.
- BrowserWorker guards navigation destinations after redirects/actions, but the inspected driver does not show a per-request network route guard. A post-navigation check does not prevent an already-issued private-network request. Audit before allowing untrusted public pages.
- Shared Computer Use status/view/control are app-global, not demonstrated per-account isolation.
- Account separation, retry idempotency for consequential tools, robust crash recovery and mixed-pillar soak remain open.

Full Automation pillar acceptance is PARTIAL. Do not turn adapter fixture counts into AUT-01…AUT-20 passes.
