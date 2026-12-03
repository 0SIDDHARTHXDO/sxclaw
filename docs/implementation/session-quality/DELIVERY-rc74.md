# rc74 — AI review and recovery qualification

Date: 2026-11-27. Superseded by rc75 for the large-workspace repair. This report does not declare complete IDE or coding-agent parity.

## Implemented repairs

- Patch lists, detailed reviews, inline previews and hunk reviews belong to their workspace and latest request. Late responses cannot replace a newer selection, reopen a dismissed preview, or cross A → B → A workspace transitions. Same-root metadata refreshes remain valid.
- Workspace changes reset the complete patch state synchronously, including when the IDE is unmounted. Rejected IPC promises surface operation errors and release busy indicators.
- Renderer Apply, Reject, Undo and hunk decisions are serialized. Main-process Reject and hunk decisions also respect an in-flight patch mutation. Hunk application checks both the patch and file identity.
- Undo carries unsaved editor paths through the validated IPC contract and refuses the whole operation if an affected buffer is dirty.
- Multi-file Undo snapshots the applied state before restoring. A mid-restore filesystem failure rolls back to that state and preserves recovery data for retry; patch decisions/backups are cleared only after every restore succeeds. Rollback failures are reported explicitly.
- Inline acceptance checks workspace ownership before reloading an editor. Successful Undo refreshes the active and inline reviews.
- Main-process path resolution stays pinned to the patch's persisted workspace even when hunk application or Undo outlives a workspace switch. A two-workspace regression uses identical filenames and original contents to detect cross-project writes.
- Changes review now sits above the top bar and floating AI card, keeping its header and Close control reachable. Escape is handled before Monaco can swallow it. An interrupted preview is reloaded when a list refresh supersedes it.

## Executed checks

- Regression suite: **68/68 passed**, five files, 14.52s. Includes real filesystem/SQLite Undo, an injected second-file write failure with successful rollback/retry, dirty Undo refusal, concurrent decision refusal, reversed response ordering, dismissal, workspace round trips and transport errors. Log: `.local/rc74-unit-final.log`.
- Full typecheck, build, checksum-verified Electron preparation, packaged runtime smoke and unsigned NSIS packaging passed (`.local/rc74-qualified-package.log`, exit 0).
- Core packaged run: **5 passed / 1 failed**, 234.81s, zero skips. Streaming, Stop, hunk decisions, restart persistence and workspace isolation passed. The checkout case failed because its helper toggled an already-open Tasks panel closed; the fixture now checks panel state. [Run report](rc74-acceptance.json).
- Preview/extensions: **4/4 passed**, 169.10s, zero skips. Actual Vite output and static CSS/JS preview, folder confinement/port lifecycle, VSIX workspace filesystem/tree/output/Quick Pick/Input Box and isolated webview resources/messaging. [Run report](rc74-preview-extensions.json).
- Corrected checkout journey: **1/1 passed**, 78.94s, zero skips. The real task runner reports 13 failures before approval, 13 passes after approval, and failures after full Undo. Unsaved Undo refusal preserves disk bytes. Header Close and Escape are both exercised. [Run report](rc74-checkout-qualified.json). Together these runs qualify **10 distinct packaged journeys** on the same final installer.
- The intermediate checkout rerun (`rc74-checkout-final.json`) reached 13 passing project tests and dirty Undo refusal but failed a fixture assumption that one editor Undo removes a whole typed comment. Monaco groups typing by words; the final test clears the deliberate note through normal keyboard selection/deletion and saves before patch Undo. No production behavior was weakened to satisfy that assertion.
- Real app-monorepo IDE typecheck failed while opening the workspace. The diagnostic retry also stalled, including when all test artifacts were written outside the watched checkout. A main-process CPU profile traced repeated synchronous manifest probes to `EnvironmentService` fingerprinting on Git child-process environment composition. [External diagnostic evidence](rc74-monorepo-external/report.json) and [CPU profile](rc74-monorepo-external/main.cpuprofile) are retained. This is a product performance failure; the ten other passing journeys do not qualify large-monorepo behavior. rc75 replaces per-manifest filesystem probes with one directory-entry read per visited folder.
- Initial packaged checkout attempt failed on the fixture's TAP-only assertion because Node selected its spec reporter. The fixture now explicitly selects TAP. The next attempt found a real modal layering/Escape problem after successful approval; screenshots and traces are retained in `rc74-checkout-results` and `rc74-checkout-reporter-results`. Both attempts are failures, not qualified passes. Final acceptance must include the corrected modal and the latest workspace guards.

## Developer journey under qualification

The checkout fixture exercises a production path: local provider HTTP/SSE → real AI context review → three-file proposal → explicit approval → modification/creation/deletion on disk → npm task execution → dirty-buffer Undo refusal → complete recovery. Its Node tests cover integer cents, discount-before-tax, rounding, empty carts, invalid inputs and overflow. Tests must fail before the edit, pass all 13 cases after approval, and fail again after Undo restores the original broken implementation.

The provider is deliberately scripted; the editor, proposal engine, database, filesystem and processes are real. This verifies integration and recovery, not autonomous model reasoning or equivalence to Codex/Claude Code.

Visually inspected screenshots: [review with reachable header/Close](rc74-acceptance-results/ai-coding-checkout-refacto-3c8f8-o-refusal-and-full-recovery/checkout-review.png), [13 passing checkout tests in the IDE](rc74-checkout-qualified-results/ai-coding-checkout-refacto-3c8f8-o-refusal-and-full-recovery/checkout-tests-passed.png).

## Candidate

- Installer: `release/manual-engineering-rc74-final/SXCLAW-0.1.0-rc.manual.74-x64-unsigned.exe`.
- Size: **211,201,227 bytes**.
- SHA-256: `CEE46E15F6DD8E210AF0AB933A28630951B33E76477312A9E3D2B1D14889983C`.
- Main, extension host and renderer assets matched the rc74 compiled output when recorded. [Artifact receipt](rc74-artifact.json). rc75 is the current candidate; rc74 is retained as historical evidence.

## Release limits

This is a targeted Windows qualification, not an enterprise-scale benchmark. Full VS Code extension API/Node compatibility, all extension authentication flows, Visual Studio/Android Studio designers and workloads, all-language/device coverage, signed clean-machine distribution and competitive live-model quality are not established. The [compatibility inventory](IDE-COMPATIBILITY.md) and [rc73 Android diagnostics](DELIVERY-rc73.md) remain applicable; the Android guest ANR and recurring host SDK modifications have not been resolved by these changes.
