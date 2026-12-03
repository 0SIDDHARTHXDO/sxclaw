# rc71 — developer workflow repairs

Status (2026-11-27): this reliability increment is implemented and packaged. All 13 selected final-candidate workflows have passing receipts across the initial run and the corrected serial rerun. Broader product parity remains subject to the boundaries below.

## Candidate

`release/manual-engineering-rc71-final/SXCLAW-0.1.0-rc.manual.71-x64-unsigned.exe` — 211,199,432 bytes.

SHA256: `27E4205FACDA03EF2D039CD3616717CEBD6A788D0E84044CCF4CABA65612F2C7`.

Build and full workspace typecheck passed (`.local/rc71-vite-fix-build.log`, exit0). Packaging, verified runtime extraction and native startup check passed (`.local/rc71-last-package.log`, exit0). Main entries and all 108 packaged renderer output files match compiled output. Hashes recorded in [artifact receipt](rc71-artifact.json).

## Implemented

- Run captures the focused editor file, saves its exact buffer, and refuses execution after a failed/conflicting save, edits during the save, or a workspace switch. Project-menu single-file Run uses the same flow. The toolbar recognises secondary editor focus.
- Delayed auto-save tracks each edited model and path, including split editors. Focus-change auto-save saves the pane losing focus. Switching files during a delay cannot save a different buffer.
- Split selection collapse clears AI context; the AI selection button reacts immediately. Cursor/language status follows editor focus. Saving or refreshing the model registry no longer resets an unchanged split's view; changing the shell theme no longer destroys its editor.
- Split F9 and gutter clicks target that file. Command-palette Close Active Tab closes the focused secondary view while preserving its shared buffer in the primary group.
- Slow file reads no longer override a later file selection or explicit split focus. Failed navigation cannot leave a stale reveal request. Background file reloads preserve focus.
- Static preview redirects folder links to their trailing-slash URL, preserving queries and correct relative CSS/JS resolution. Generated output folders take precedence over root source HTML and public templates, so built Vite projects do not load uncompiled TypeScript. Explicit directory selection still takes precedence. Resolved preview roots cannot escape through directory links.
- Preview server start/stop operations are serialised. A Stop/dispose/newer Preview action invalidates earlier pending window creation, preventing resurrected windows or orphan listening servers.

## Verification

- Initial targeted regressions: 35/35 passed across five files, including real loopback HTTP and preview session cancellation tests.
- First packaged UI pass: 12 passed, one Android device test skipped, 4.9 minutes. This earlier package predates the final selection/breakpoint/close/background-reload changes. Includes actual saved-code execution, conflict refusal, both auto-save modes across panes, nested preview CSS/JS, crash/multi-window isolation, thirty-tab restoration and missing-file recovery.
- Broader regression: **173/173 passed across 11 files**, zero skips, 77.64 seconds (`.local/rc71-regression-unit.log`). Covers preview, editor store/save/run, split state, breakpoint store, commands, workspace settings and actual task execution/orchestration.
- Final compiled-entry preview change: **18/18 preview regressions passed**, two files, 3.65 seconds (`.local/rc71-preview-final-unit.log`). Includes automatic built-output selection with a source root index and an explicit-root override. Actual Vite build/browser acceptance is included in the final candidate run.
- Broad packaged UI run before the final Vite entry change: **27/27 passed**, zero skips/failures, 684.93 seconds ([report](rc71-workflows-final.json)). Covers adaptive layouts, Python/C++/C#/Android/Flutter project creation, editing, restore/recovery, split actions, static previews and guarded Run. [Previous artifact receipt](rc71-before-vite-artifact.json) identifies that package. Of the audited production files, only preview-service.ts changed after this run.
- The first final-package attempt stopped because the concurrent task-service tests held the Windows job helper executable. Tests completed and released it; packaging was then run separately. No processes were killed or build guard bypassed.
- Final candidate first focused run: **11 passed / 2 failed**, zero skips. Vite browser text/CSS assertions succeeded, then temporary project removal failed with EBUSY. The fixture now passes the root explicitly while running the compiler from the repository, avoiding use of the disposable project as a native process working directory. The other failure was first-run runtime extraction still reporting `extracting` at the existing 120-second readiness timeout, before the thirty-tab workflow started. A concurrent Vite retry also hit that extraction timeout. Failed reports/traces are retained ([focused run](rc71-final-candidate.json), [concurrent retry](rc71-vite-acceptance.json)); neither is counted as passing.
- Corrected serial rerun: **2/2 passed**, zero skips, 84.10 seconds ([report](rc71-affected-serial.json)). Real Vite compilation, browser-rendered text/CSS and fixture cleanup passed; thirty tabs, pinned tab, cursor/selection/scroll restoration and post-restore editing/saving passed. Readiness checks and timeouts were unchanged. This completes passing coverage of the 13 selected workflows on the final candidate; it is not a claim of a single uninterrupted 13/13 run.
- Final artifact SHA256 rechecked unchanged after testing. Packaged main entries and all108 renderer outputs still match compiled files. No SXCLAW, esbuild or Windows task-job test process remained in the final process inventory. [Combined test receipts](rc71-test-summary.json) preserve each run separately.
- Actual final-package split-editor and Vite-preview screenshots were inspected. Fixtures deliberately use minimal source pages; their page styling is not the app's interface.

## Qualification boundaries

This is a concrete IDE reliability increment, not complete VS Code, Visual Studio or Android Studio parity. The extension runtime remains the documented subset; arbitrary VSIX APIs/Node dependencies/external authentication, full native/mobile visual designers and all platforms/devices are not qualified by these tests. The rc70 Android guest ANR failures remain unresolved and are not relabelled as passing. This increment does not modify Android runtime or device-preview code. See [compatibility inventory](IDE-COMPATIBILITY.md) and [three-phase programme](../IDE-THREE-PHASES.md).

No private credentials or provider calls are used in the offline workflow fixtures. Installer remains unsigned; clean-machine release qualification is not claimed.
