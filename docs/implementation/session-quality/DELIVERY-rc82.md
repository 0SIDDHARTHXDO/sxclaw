# rc82 — preserve developer edits during AI completion

Work dated 2026-11-28. Intermediate candidate, superseded by the rc83 streaming repair; not installed. This document does not claim universal extension compatibility or full IDE parity.

## Changes

AI editor actions previously read patch base hashes after the provider finished. If a developer saved a file while the model was responding, the outdated proposal could inherit the newer file's hash and overwrite that edit when accepted. Baselines now come from the exact file reads used to assemble the request, and remain private to each concurrent action. The existing patch engine detects the changed file at review and apply.

The context fingerprint now includes the full source-file hash, so a change outside the selected lines invalidates an earlier disclosure too. Switching workspace during context preparation or model completion refuses the response. Modifying or deleting an existing file that was excluded from the reviewed context is refused with a request to attach that file. Creating new files still uses the patch engine's existing collision checks. The model receives the same scope instruction.

## Checks

- Focused AI context/action and patch-service unit checks: 30 passed. Includes same-file concurrent edits, changes outside selected lines, workspace switches, unreviewed targets, independent concurrent requests, existing apply/undo/conflict behavior.
- Full package command completed, including repository type checks and production builds.
- Expanded AI context/chat/patch unit regression: 55 passed (`.local/rc82-ai-regression.log`).
- Four packaged journeys passed in `rc82-ai-acceptance.json`: concurrent developer edit protection, normal review/apply, symlink refusal and stale-file refusal. Two fixture journeys initially failed because the direct-API setup did not refresh Changes or expand the Explorer. After correcting setup, both multi-file accept/reject/restart and checkout failing-tests → review/apply → passing-tests → dirty undo refusal → full undo passed in `rc82-multi-file-recheck.json`. The original failures are retained.
- Live transport diagnostics record only timings, status, byte/chunk counts and prompt length. They do not record authorization headers, credentials, prompt content or model reasoning.

## Artifact

Installer: `release/manual-engineering-rc82-final/SXCLAW-0.1.0-rc.manual.82-x64-unsigned.exe`

Size: 211217388 bytes. SHA-256: `9E2F2504AF81D537269BE3430E75F889E67A9871F7AAF74841C9F9809A6B2644`.

`rc82-artifact.json` verifies packaged main/extension host and renderer bytes against the built output and records source hashes.

## Scope still open

The full VS Code/Node extension host required by Microsoft Python and Code Runner is not implemented. Native visual designers and complete native/mobile workload parity remain open. The previous real Android/Flutter qualification hit guest SystemUI/launcher ANRs. Live Numes verification passed in 4.03 seconds, but the coding action failed at the fixed 120-second limit. Transport evidence shows two HTTP 429 responses followed by HTTP 200 SSE, 782 chunks / 258216 bytes, still arriving at 117850 ms. This exposed an app-side timeout defect, repaired in rc83. No live AI patch was applied in this run. These items cannot be relabelled complete by passing deterministic AI or declarative-extension tests.
