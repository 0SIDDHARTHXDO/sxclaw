# rc83 — active AI streaming and concurrent edit protection

Work dated 2026-11-28. Installed and verified as an intermediate candidate; superseded by rc84's output-budget work.

## Changes

Includes rc82's pre-request file baselines, full-file disclosure fingerprints, workspace-change refusal and refusal to modify existing files excluded from context. See `DELIVERY-rc82.md` for the reproduced overwrite race and completed intermediate tests.

The live configured Numes model exposed a second defect: the editor action's fixed 120-second timer aborted an actively streaming response. OpenAI-compatible adapters now signal validated provider activity without placing reasoning into the answer transcript. The runtime resets its silence watchdog on that activity as well as ordinary output events. Editor actions reset a 120-second silence timer while progress arrives and retain a ten-minute total limit. Both timers are cleaned up on success and failure. This changes liveness handling, not model selection, prompts from the user, or authorization to apply code.

## Checks

- 117 unit checks passed across AI actions, patch service, Code chat, OpenAI-compatible adapter and runtime protocol/timeout suites (`.local/rc83-ai-unit.log`). Tests cover active reasoning-only progress, stalled streams, maximum duration and timer cleanup; reasoning payloads do not become answer text.
- A follow-up Code chat suite passed 26/26 including the additional end-to-end callback propagation test (`.local/rc83-chat-activity.log`): 118 unique unit checks across the two runs, with overlap counted once.
- Full production package command passed, including all repository type checks.
- Final packaged deterministic workflows: 4/4 passed (concurrent edit protection, ordinary review/apply, multi-file accept/reject/restart, checkout tests/undo). Report `rc83-ai-acceptance.json` also retains the separate live-model failure.
- Live Numes verification passed in 4.79 seconds. The real coding stream continued for 240865 ms, 1656 chunks / 545635 bytes, HTTP 200. This confirms the old 120-second timer no longer cuts active streaming. The completed response contained no answer text and returned `E-AI-EMPTY`; no patch was applied. Finish reason and token usage were not captured by this diagnostic version, so output-budget exhaustion was a hypothesis, not a confirmed provider fact.
- Installed executable/profile/version, Full motion, Numes model selection and composer geometry passed (`rc83-installed.json`, `rc83-installed-geometry.json`). Runtime replacement preserved the old app at `C:/Users/SIDHU/AppData/Local/Programs/SXCLAW-before-rc83`; startup logs show renderer load and ready-to-show without recovery.

## Artifact

Installer: `release/manual-engineering-rc83-final/SXCLAW-0.1.0-rc.manual.83-x64-unsigned.exe`.

Size: 211216166 bytes. SHA-256: `E7229F2568224388B01DC2B5CD19D379AD531691B6FA9E231D7D21D00CF8AFC4`.

`rc83-artifact.json` verifies main/extension-host and renderer bytes against the build output.

## Remaining qualification scope

Universal VSIX compatibility, full native designers/workloads and stable real Android/Flutter preview remain open. The restricted extension host cannot execute Microsoft Python or Code Runner. These requirements need substantial runtime/workbench work and their own end-to-end qualification; the passing subset checks are not proof of parity.
