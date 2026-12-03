# Session AH — Voice architecture and acceptance boundary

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

## Existing production paths

`useVoice.ts` is shared by Agent Chat, Meetings, IDE Chat, IDE Agent and inline edit. Recognition is browser Web Speech when exposed by the runtime; synthesis is browser SpeechSynthesis with available voices. Meetings additionally uses getUserMedia → MediaRecorder → bounded Uint8Array IPC → MeetingsService → local audio file and SQLite metadata.

No dedicated continuous duplex Jarvis coordinator, provider STT backend or recorded-file transcription was established by source discovery. Dictation adds text to a draft; manual submission and normal tool/source approvals remain in place. This is partial voice functionality, not a verified conversational agent.

## AH repairs

- Native deny-default microphone consent restricted to audio-only requests from managed main documents.
- Explicit disclosure: browser recognition may use a remote speech service; offline operation is not guaranteed.
- RecordingSession independently owns stream lifetime and pending permission; stopping does not await save.
- RecognitionSession fences stale callbacks and deduplicates final phrases. `requesting` and actual `listening` have distinct UI states with a cancel control.
- Stop/read-aloud cleanup does not cancel global speech if this hook has no owned utterance. Broader simultaneous-hook synthesis arbitration remains to be tested.

## Observed acceptance

| Test | Result | Boundary |
|---|---|---|
| Silent WAV through production preload/IPC/service | Passed | Exact saved bytes; no microphone or recognition. |
| Stop while save response is held | Passed | Real renderer controls, synthetic capture/recorder; tracks ended before save completed. |
| Navigate away while mic permission resolves late | Passed | Real renderer navigation, injected stream; late tracks end without capture start. |
| Real MediaRecorder with Chromium synthetic input | Passed | Native-dialog decision fixture, real getUserMedia/encoder/IPC/file persistence, WebM header verified, tracks ended. No private audio captured. |
| Camera request and denied audio request | Passed | Synthetic media device; real permission handlers; camera never prompts, audio denies through deny-default dialog. |
| Stale recognition callbacks / final-only delivery | Passed | Isolated test doubles, not speech-recognition accuracy. |

Receipts: `session-ah-titan-evidence/voice-e2e-03.log`, `approval-e2e-01.log`, `safety-e2e-02.log`, `safety-unit-04.json`.

## Not verified

Physical microphone/device disconnect, actual English/Hindi/Hinglish recognition, real speaker output, continuous turns, barge-in latency, cross-pillar spoken completion, voice provider reconnect, output-device selection and AH packaged audio acceptance. Do not claim these work from waveform/API presence or synthetic-input tests.

## Privacy limits

No actual user audio was captured or uploaded in AH. Recording is an explicit local retention feature. SpeechRecognition processing location is not controlled by BYOK model selection. Local speech voices may be exposed alongside remote voices; output privacy needs explicit review. A microphone permission policy does not bound desktopCapturer or OS-level desktop automation; those require separate authorized capture checks.
