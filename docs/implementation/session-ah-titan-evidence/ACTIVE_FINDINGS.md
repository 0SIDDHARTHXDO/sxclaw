# Session AH — active findings (not final certification)

Date: 2026-11-07. Full directive preserved in `SESSION_AH_DIRECTIVE.md` (3,573 lines).

## Baseline

- Source freeze: `92ba0b81979dad32ee1c96723098385bc210e87d086010ef273ae2592d767c90`, 1,544 inputs, freshly recomputed.
- Read-only Git: unborn master, no tracked files; no cleanup/staging/commits.
- Storage observed: 35 GiB free. Cause of any earlier disk recovery is unknown.
- AH baseline node and renderer typechecks exit 0. Fresh unit run: 5,812 passed, 6 pending, 0 failed (`baseline-gates/unit.json`). These do not certify full product behavior.

## Findings being repaired

1. **AH-SEC-01 / P0 boundary:** `main/index.ts` invokes handlers for unrecognized webContents and does not authenticate sender frame/document. A real disposable unmanaged BrowserWindow with the actual preload successfully invokes `app:get-info`. New negative E2E fails with received `accepted`; see `ipc-before.log` and `ipc-before-results/`. This proves the admission defect, not a demonstrated arbitrary remote exploit.
2. **AH-SEC-02 / P0 privacy boundary:** default-session media permission handlers unconditionally grant `media`, including camera and unrecognized windows/frames. Source-confirmed; runtime negative acceptance pending.
3. **AH-VOICE-01 / P1:** global IPC admission rejects every ArrayBuffer/view, but production meeting recording explicitly sends Uint8Array. The renderer's save call can therefore reject before the recording service executes. Regression pending.
4. **AH-VOICE-02 / P0 lifecycle:** meeting recording stops microphone tracks only after awaited save succeeds. Constructor/start/save exceptions and a late getUserMedia result after view unmount lack independent cleanup. Fix must release tracks synchronously on stop/unmount irrespective of save.
5. **AH-VOICE-03 / P1 lifecycle:** Web Speech callbacks are not session-identity fenced; a cancelled recognizer can clear a newer recognizer or deliver late text. `listening=true` is set before `onstart`. Runtime API presence is not STT acceptance.

## Discovery limits

Production mounts `main.tsx` → `AuthGate`/`App`, with Agent/Computer/Meetings/Code surfaces. `shell/Shell.tsx` fixture-screen routes are not production proof. Voice currently includes Web Speech dictation/read-aloud and Meetings recording, not yet a verified continuous Jarvis loop. Complete feature inventory is being built; neither an unaudited feature nor an absent test is automatically a missing implementation.

## Evidence policy

No real microphone input, private audio, external provider requests, installer execution, SDK install, signing, upload or publication performed. Local tests use owned disposable profiles and synthetic inputs. Each failed attempt keeps its own output path. Historical claims (automatic crash recovery, distributed ONNX notice, universal security PASS) are not imported as AH results.
