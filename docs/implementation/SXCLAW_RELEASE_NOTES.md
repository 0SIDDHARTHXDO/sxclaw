# SXCLAW — AH engineering candidate release notes

CURRENT AH: PARTIAL / NO-GO. See final-gates.json: unit5888/6skip; latest source185pass/1fail/9skip (LNK1168 unresolved); rc3 targeted package11/11, full current package not run. Earlier rc1 full gates are historical.


**Version `0.1.0-rc.ah.1` · Windows x64 · 2026-11-07 · unsigned local engineering build.**

**Full-product/public release: NO-GO.** No installer execution, signing or publication occurred.

## Actual repairs since rc5

- Restrict privileged IPC to managed main frames at the configured application document.
- Require explicit audio-only microphone consent; refuse camera/untrusted frames/windows.
- Restore bounded binary recording IPC and release microphone tracks independently of save success.
- Fence cancelled recognition callbacks; show cancellable startup separately from actual listening.
- Bind approvals to originating native windows; cancel on close/navigation/workspace change.
- Cancel pending Computer Use consent before any capture begins.
- Repair scheduled run cancellation, owned retry backoff and drain behavior.
- Enable validated cron execution through the existing isolated chat executor.
- Select exact provider/model for schedules; ambiguous legacy choices fail without fallback.
- Reject unverified custom/empty/zero-change completion claims.
- Include previously omitted gateway tests; restore visible extension screenshot failures and per-test artifacts.
- Correct timestamp-sensitive Gradle archive fixture without weakening checksum enforcement.
- Include the retained exact-version ONNX license text in package resources.

## Current verification

- 5,888 unit tests passed, 6 skipped, 0 failed.
- Full source Electron/UI suite: 185 passed, 9 skipped, 0 failed/flaky.
- Visual comparison: 23/23, no baseline approvals.
- Full selected new AH packaged acceptance:104/104, no fail/skip/flaky; focused10 overlaps.
- 114 bundle byte-matches, 324 artifact hashes, source freeze unchanged.
- Real BrowserWorker/Chromium local form action and Windows UIA owned-button invocation passed as adapter tests.
- Real MediaRecorder used synthetic input; physical recognition/speaker/multilingual conversation not accepted.

## Preserved

Central Monaco inline red/green approval, source revision/dirty guards, exact configured AI routing, compatible VSIX host permissions, Windows Job Object task ownership and existing compiler/debugger paths.

## Remaining

Account isolation, browser/desktop boundary depth, real spoken three-pillar flow, live external runtime prerequisites, full recovery/install/rollback, signing/update trust and broader licensing/advisory review. See `SXCLAW_KNOWN_LIMITATIONS.md` and AH capability matrix. Do not use these notes as distribution authorization.
