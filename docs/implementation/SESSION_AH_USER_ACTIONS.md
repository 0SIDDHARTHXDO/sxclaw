# Session AH — user actions required only where necessary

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

Engineering can continue without installing SDKs or supplying secrets. The current app is a local unsigned engineering candidate, not approved for public distribution.

| Decision / prerequisite | Why needed | Works without it? | Safe next step |
|---|---|---|---|
| Physical microphone and speech-service use | Required for actual audio/STT/TTS, Hindi/Hinglish and latency acceptance; synthetic tests cannot prove it | Text/IDE and synthetic capture tests work | When ready, explicitly authorize the chosen device and whether audio may be processed remotely. Do not send recordings or keys in chat. |
| Account isolation policy/migration | Same OS profile currently shares core local data; account switching is not a private boundary | Single-user disposable/offline testing works | Engineering must first define and implement safe partition/legacy-data handling. No real account changes needed for local regression. |
| External SDK/device installs | Native DAP/.NET/Android/Flutter acceptance requires actual runtimes | Core editor and installed Node/Python/MSVC paths work | Approve exact prerequisites and disposable validation scope only if those platforms are needed. No blanket install request. |
| Installer/upgrade/uninstall environment | Local directory build is not installation or rollback certification | Unpacked candidate can be tested | Provide/authorize a disposable Windows environment separately. Do not install on the primary machine without consent. |
| Publisher trust, signing and distribution | Candidate is NotSigned and not release-certified | Local authorized engineering only | Decide signing/distribution only after safety gates close. Never bypass Windows warnings. |

No user action is needed merely to continue code fixes, local fixture tests or evidence documentation. No publication, diagnostics upload, destructive Git operation or installer execution has been authorized by this document.
