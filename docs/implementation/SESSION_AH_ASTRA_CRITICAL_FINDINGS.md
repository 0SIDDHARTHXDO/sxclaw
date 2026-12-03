# Session AH — critical findings for review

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

## Release verdict

**NO-GO for a full three-pillar/public release.** AH has implemented and verified meaningful repairs, but unresolved mandatory safety and runtime work remains. No broad security certification follows from passing tests.

## Highest-priority unresolved items

1. **Account/data ownership:** one OS profile hosts shared chats/providers/meetings/settings; profile-name namespacing is not full account isolation. Auth status events currently broadcast without demonstrated cancellation/partition of all active work.
2. **Browser request authorization:** destination checks after actions/redirects do not prove requests were blocked before reaching a disallowed network origin. Need request-level policy tests and enforcement.
3. **Desktop host scope/privacy:** broad UIA enumeration, simplistic elevation reporting and screen-source selection need targeted validation. Do not promote a raw host test to full app/agent permission acceptance.
4. **Voice promise:** real encoder with synthetic input works, but physical STT/TTS, Hindi/Hinglish, duplex/barge-in and spoken tools have not been proven. Browser SpeechRecognition processing may be remote.
5. **Recovery/distribution:** existing crash tests are partially assisted/log-only. Installer/version-pair migration/rollback, signing, update trust and complete native notices/advisory review remain open.

## Defects genuinely repaired

Managed main-frame IPC, audio-only native consent, typed-array recording admission, stop/unmount recording lifetime, stale recognition callbacks, approval native ownership/delivery races, pending Computer Use consent cancellation, scheduler cancel/backoff/drain, cron executor integration, exact scheduled provider selection, false-positive completion predicates, omitted gateway test discovery, swallowed extension screenshots and timestamp-sensitive ZIP fixture.

## Current evidence

- Freeze `7bc15b65adf801790b72fea3097002d37dca610dbe6b0066289f6d231588bd96`, 1,555 inputs.
- Full unit: 5,888 pass / 6 skips / 0 fail.
- Targeted source Electron: 16 pass, zero fail/skip/flaky.
- New actual AH rc1 package: focused 10 pass, zero fail/skip/flaky; 114 bundle matches, 324 hashes; NotSigned.
- Real BrowserWorker controlled Chromium form+credential refusal passed.
- Full source185pass/9skip and actual AH package104/104 completed with zero fail/flaky; no full-product certification follows.

## Evidence mistakes deliberately not inherited

Historical “all P0 closed”, “automatic crash recovery proven”, “all audio local”, “ONNX distribution gap closed by evidence download”, and installer/rollback preservation guarantees were not accepted as proof. Current docs distinguish those limits. Test passes are not blanket feature passes; matrix fields separate implementation, runtime, security and packaged results.
