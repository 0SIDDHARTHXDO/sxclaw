# Quality pass — 2026-11-14 (rc47)

## Implemented

- Fixed an actual Operator Model reset: Zod defaults on the persisted Computer Use schema were also applied to partial setting updates. Enabling the feature or changing another setting injected `operatorModel: null`, autonomy 0 and other defaults. Persisted settings retain migration defaults; patches now validate only supplied fields. Added schema regressions and a database-backed service restart/routing test.
- Rebuilt setup review layout with a constrained, independently scrolling content area and always-visible heading/actions. Expanded source/destination/checksum details wrap long strings without truncation. Unselected tools, explicit licence acceptance and reviewed execution remain unchanged. New copy is localized in English and Hindi.
- Packaged screenshot review found the IDE's transformed/clipped containing block could still clip the dialog heading. The final rc47 modal portals to `document.body`; the browser fixture now deliberately reproduces that transformed/clipped parent. Both language/three-size regression journeys pass (`portal-tests.log`).
- Removed the duplicate IDE Chat/Agent tab row. The existing Chat/Plan/Code/Debug profile selector routes to the appropriate engine. Chat and agent histories remain separate internally; this is not a fully merged conversation implementation.
- Updated shared dark surfaces to the requested Obsidian/Graphite palette. AI/information states and saved profile accents now use neutral shades; existing accent identifiers remain valid for persisted settings. Status green/amber/red are desaturated. Updated intentional visual expectations and strengthened the identity guard.
- Installer popup now distinguishes initial loading, empty state and failed status reads. Slow polling cannot overlap or reorder responses. Cancellation errors are surfaced instead of swallowed.

## Evidence so far

- Original new schema regression reproduced three failures before the fix.
- `focused-tests-2.log`: 31 passed (contracts, Computer Use service, IDE options, identity guard).
- `ui-tests-2.log`: 3 passed. Actual production review component in an isolated API fixture, English/Hindi at 1280×720, 1366×768 and 1920×1080; actions remain visible, long paths wrap, explicit licence gating and Escape work. Shared dropdown dark/light token acceptance included.
- `installer-ui.log`: 1 passed. Held status request proves no overlapping polls; actual failure displays an error instead of claiming nothing is running.
- `full-check.log`: first full run failed: 6,307 passed / 2 failed / 11 skipped. One new test initially called the consent-denied path instead of the approved tool path (fixture corrected). Native CMake build test failed in the combined run; isolated unchanged rerun passed 2/2 (`cmake-isolated.log`). This first run is not a full pass.
- `full-check-2.log`: 6,308 passed / 1 failed / 11 skipped. Only the intentional workspace tint literal had an old expected value; updated to the requested palette.
- `full-check-3.log`: 6,304 passed / 11 skipped plus one native terminal worker access violation (exit 3221225477); not a passing run. Unchanged isolated terminal suite passed 10/10 (`terminal-isolated.log`).
- **Final `full-check-4.log`: exit 0, 6,309 passed / 11 skipped / 0 failures**, with `VITEST_MAX_WORKERS=2`. Full workspace typechecks, build, redaction gate and verifier calibration pass. Worker concurrency was bounded; assertions and coverage were unchanged.
- `ui-final.log`: 4/4 passed. Final licence box display adjustment additionally passed both language/three-resolution layout journeys (`setup-final.log`, 2/2); screenshots in `setup-verified/`.
- rc46 production-build and package-win exit 0 (`candidate-build-rc46/commands.json`). Installer: `D:/NEWAP/release/manual-engineering-rc46/SXCLAW-0.1.0-rc.manual.46-x64-unsigned.exe`, 210,977,051 bytes, SHA-256 `7d3807108fd72162351772755b8eafe430ff66dae431fd32920f2b7faa8a3987`. Local unsigned candidate only.
- First full packaged run: **99 passed / 2 failed / 0 skipped**, plus worker teardown error (`rc46-packaged.log/json`). VSIX multi-window startup failed once and passed isolated. Android reached and passed all pre-restart assertions, but the Playwright context-close promise hung even after the application's `shutdown_completed` and native process exit. Receipt: `android-shutdown-evidence.jsonl`.
- Corrected only the E2E harness: request actual Electron `app.quit()` and await native process exit, with a failing 30-second deadline. No force-kill, no production changes, no assertions removed. The old hung runner was stopped after recording evidence; its incomplete rerun is not a pass. **3/3 targeted packaged journeys pass** (`rc46-shutdown-fix.log/json`): VSIX windows, Android restart, Operator Model restart.
- Second rc46 full attempt logged a teardown failure when a test had already closed its app, plus two Flutter startup closures; it did not leave a completed JSON receipt and is not counted as a pass. Harness now caches the native process at launch and retains Playwright's normal close path while awaiting actual exit. All six affected lifecycle tests pass (`rc46-lifecycle.log/json`). The next rc46 attempt was explicitly stopped when screenshot review found the remaining modal containing-block issue; it is not acceptance.
- **Final candidate is rc47**, superseding rc46: production build (including full typechecks) and packaging exit 0 (`candidate-build-rc47/commands.json`). `D:/NEWAP/release/manual-engineering-rc47/SXCLAW-0.1.0-rc.manual.47-x64-unsigned.exe`, **210,971,516 bytes**, SHA-256 `792a92e04d839ef6f98be672d6e1969a0b950cbe1803820d460f2d00902fc182`. The full 6,309-test gate above preceded only the final portal correction; that correction has its own passing browser regressions and full candidate compilation.
- rc47 full packaged attempt stopped producing output at journey 49; the runner was no longer present and no final JSON was produced. Cause not established. **Not a completed full-suite pass.** Partial progress is not added to other runs.
- **Final rc47 focused packaged acceptance: 12 passed / 0 failed / 0 skipped (3.6 minutes)** (`rc47-focused.log/json`): actual dark/light shell/editor/dropdown palette, packaged startup, trust and dependency review/decline, Operator Model update/restart persistence, model/profile/reasoning controls, direct IDE messaging/context, Android navigation/restart/poisoned-tool refusal/window isolation, Flutter metadata/restart/window isolation and standalone Dart distinction. No live Flutter runtime or new emulator download is implied.
- Actual packaged setup screenshot visually inspected at `rc47-focused-results/project-setup-review-proje-5034a-and-does-nothing-on-decline/project-setup-review.png`: heading and footer fully inside the viewport, readable wrapped details, no clipping from the IDE parent. Portal browser regression independently passed both locales at all three sizes.

## Exact unit environment gates

Confirmed by `environment-gates.json`, not counted as passes:

| Cases | Gate |
| --- | --- |
| 1 emulator | `SXCLAW_REAL_AVD_ACCEPTANCE` and a named registered `SXCLAW_REAL_AVD` not supplied |
| 1 Flutter | `SXCLAW_REAL_FLUTTER_ACCEPTANCE` not enabled |
| 2 .NET debugger | Runner discovers no .NET SDK and no `netcoredbg` on PATH |
| 2 TypeScript LSP | Dedicated `%TEMP%/sxclaw-lsp-real` fixture shim absent; `SXCLAW_E2E_LSP_FIXTURE` not supplied |
| 2 C/C++ debugger | No compiler or LLDB-DAP/GDB 14+ on runner PATH (separately selected MSVC compile tests do pass) |
| 2 JVM debugger | Explicit `SXCLAW_JVM_FIXTURE_JDK` not supplied |
| 1 isolated JDK installer | `SXCLAW_REAL_JDK21_ACCEPTANCE` not enabled |

## Not claimed complete

Full Android Studio/Visual Studio parity, a unified durable conversation across both engines, every-language real host acceptance, a whole-product screenshot audit, and live private-provider Computer Use acceptance are not delivered by this pass. Existing Android/emulator/compiler services were preserved, not reimplemented or newly certified. No claim that a text-only model can control screenshots. No installed app replacement, publishing or commit.
