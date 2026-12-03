# Session AH — implemented repairs (working ledger)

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

This is a partial implementation checkpoint, not a full-product completion statement.

| Requirement | Original defect | Production repair | Evidence / limit |
|---|---|---|---|
| Privileged IPC source authority | Unknown senders executed handlers; no main-frame/document authentication | `renderer-security.ts` + main wrapper reject unmanaged, child-frame and foreign-document requests before payload parsing | Actual unmanaged BrowserWindow test failed before and passed after. Synthetic unit frame tests; actual subframe negative still desirable. |
| Explicit microphone consent | Every default-session media request granted | Managed main-document/audio-only policy, native deny-default consent, per-window revocation | Actual synthetic-device getUserMedia: camera refused, microphone denied/allowed via native-dialog fixture. No physical mic used. |
| Real recording persistence | Global payload estimator rejected the Uint8Array required by recordings | Count backing buffer bytes, bounded binary support, reject unsupported containers | Real IPC silent WAV exact-byte persistence passes. |
| Stop releases audio | Track.stop occurred only after successful save; pending permission could outlive view | RecordingSession owns tracks independent of persistence; pending generation fence; release on stop/error/dispose; 24 MB limit | Unit constructor/start/stop/save failures; actual UI pending-navigation and delayed-save tests; real MediaRecorder with synthetic device writes WebM. |
| Voice state and callback integrity | Late recognition callbacks could affect new sessions; listening reported before start | RecognitionSession identity fence, final-only deduped text, onstart-driven state, cancellable starting UI in all five consumers | Isolated regression tests pass; real STT and multilingual accuracy remain unverified. |
| Tool approval ownership | First window received approvals; another managed window with request ID could respond | Resolve native owner, send only there, enforce owner on single/batch response, cancel on close/navigation/workspace change | Two actual managed windows: request arrives only at originating window, foreign response refused, owner denial produces no capture. |
| Approval delivery race | Pending map installed after send | Register before send; synchronous reply/abort and send exception fail safely | New unit cases. |
| Pending Computer Use consent cancellation | Lock acquired but no session existed for Stop until consent completed | Pending consent AbortController, visible consent state, stop/disable cancellation and lock release | Unit test confirms no model setup/desktop start and next consent can be requested. |
| Scheduled cancellation | Ignored abort remained running; retry timer unowned; retry could replay after drain | Cancellation race, owned retry map, backoff cancellation, drain clears timers, retry queue errors become failed records | Three new tests failed before, pass after; arbitrary external executor process termination is not claimed. |
| Gateway test discovery | Root Vitest omitted services | Include services/**/*.test.ts | Added existing gateway tests. One stale null-ID assertion replaced by persisted unique-ID + transport correlation checks. |
| Immutable screenshot evidence | Seven extension captures swallowed all errors and wrote shared names | Await captures, attach to per-test output; failures visible | Extension rerun pending in regression-02. No baseline approved. |
| Checksum-fixture determinism | Gradle test re-zipped after checksum, changing timestamp bytes | Copy checksum-pinned archive rather than regenerate it | Failed full unit receipt retained; targeted Gradle tests pass. Production checksum verification unchanged. |
| Safe release/recovery guidance | SmartScreen bypass, deleting recovery blobs, untested downgrade guarantees, perfect-redaction claims | Corrected cutover/backup/rollback/pilot/feedback docs | No installer, rollback, distribution or data collection performed. |

## Not newly built or certified

No continuous Jarvis coordinator, physical speech recognition acceptance, guaranteed offline STT, native/mobile toolchain install, account-data migration, whole-product approval, signed package or release has been completed. Existing IDE, browser and desktop automation implementations still require current bounded runtime acceptance. The full matrix keeps implementation, runtime, security and package results separate.
