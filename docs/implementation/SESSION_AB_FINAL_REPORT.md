# Session AB — Windows desktop candidate engineering report

**Date:** 2026-11-06  
**Completion:** **PARTIALLY COMPLETE against the full directive; local package/installer generation and the selected acceptance gates are verified.**  
**Release verdict:** **CONDITIONAL GO — local unsigned limited technical preview only; NO-GO for public distribution/v1.0 Stable.**  
**Version:** 0.1.0-rc.ab.5 · Windows x64 · unsigned · local only.  
**Receipts:** `session-ab-evidence/final-gates.json`, `acceptance-matrix.json`, and `docs\implementation\session-ab-evidence\final-attempt3\artifact-manifest.json`.

## A. Executive summary

A real `SXCLAW.exe` and NSIS installer were built with the existing electron-builder toolchain.
The executable was launched without a dev server/source app argument and exercised against real
files, native modules, local provider fixtures, compatible VSIX packages and installed developer
tools. The final selected packaged suite passed **81 tests**, with
**0 failures, 0 skips, 0 flaky**.

The full directive has **100 IDs**: **85 PASS, 0 FAIL, 8 BLOCKED, 6 NOT TESTED, 1 NOT APPLICABLE**. Missing installation/upgrade/uninstall,
identity, broader adversarial, legal/advisory and long-duration evidence is not silently marked
complete. Installer generation is not installation; no installer was executed, signed or published.

## B. Session AA baseline

All 1,474 AA source hashes matched before changes. Actual AA raw results: 5,807 unit passes +6
skips, 173 source Electron passes +8 skips, visual23/23. AB baseline review corrected AA's
microbenchmark units (6.7/39.4 **ms**, not µs), its small-payload description, and its implied
transport memory guarantee. IPC admission runs after Electron deserialization. The LSP fixture's
prior disappearance is observed; attribution to OS cleanup/authorization was not independently
established. See `session-ab-evidence/baseline-corrections.md`.

## C. Repository integrity

Actual root verified as `C:/Users/SIDHU/Documents/NEWAP`. Unborn master, zero refs/tracked files,
32-byte index, pre-existing 1,335 packed objects and 179 Git-classified temporary entries retained.
No Git cleanup, staging, commit, push, reinitialization or backup replacement. No independent backup
was created or certified. Baseline disk observation: 23,810,383,872 bytes free. Old release outputs
were preserved; candidates used distinct rc1–rc5 directories. A truncated ignored-path audit was
explicitly flagged rather than treated as a complete count.

## D. Packaging architecture

Electron 44.1.1, electron-vite 5.0.0,
electron-builder 26.15.3; existing configuration extended by
`electron-builder.rc.yml`. Uses installed Electron distribution and native binaries; no package
installation or third-party native-addon rebuild. The project-owned task-job helper is compiled
from C# using the already installed .NET Framework compiler. Built main/preload/renderer, gateway and extension-host
chunks, Monaco workers/TextMate data and the existing Node runtime archive are packaged.
ONNX Windows x64 DLLs unpack beside the addon; PTY helpers and ripgrep remain real filesystem files.
Maps, dependency test folders, test/spec files and non-target native builds are excluded.

## E. Windows application identity

Existing appId `com.siddharth.sxclaw`, product `SXCLAW`, internal name `openassist-desktop`,
icon and storage identity retained. Packaged version **0.1.0-rc.ab.5**; Windows numeric executable
version **0.1.0.0**; installer version **0.1.0-rc.ab.5**. Prerelease
identity is not 1.0 Stable. No legal publisher/certificate was invented. Taskbar/Start Menu/shortcut
and full icon consistency after installation are NOT TESTED, not inferred from file metadata.

## F. Packaged application

- Directory executable: `release/session-ab-rc5/win-unpacked/SXCLAW.exe`
- Executable size: **245,289,984 bytes**
- SHA-256: `449eac96930f2d6c3e131d762cef74b4ef3446a643ad0b45fa7b954c52ae4706`
- Windows signature status: **NotSigned**, no signer.

The **whole win-unpacked directory** is required. A standalone copied EXE is not the distribution.
Final acceptance asserts actual executable/isPackaged/userData/cwd and ASAR renderer identity.
All **114 packaged bundle files match the freshly rebuilt output**; source hash
identity **394c5111e6ab2e2afbe1ab2a7eaa29c886ca8740a24a501e1d5ea5d03030171e**, 1542 files, unchanged through the final chain.

## G. Installer

- `release/session-ab-rc5/SXCLAW-0.1.0-rc.ab.5-x64-unsigned.exe`
- **209,881,763 bytes**, **NotSigned**
- SHA-256: `10a767dda55a957723d16ae10f77d1db1347d14c9b1fa30d0d02e78938c124f5`

Actual NSIS build exit0, assisted per-user/no-elevation/no-auto-launch configuration, no update
publication. **Not executed.** Install/upgrade/uninstall/clean-machine, shortcuts and installed
registry effects remain BLOCKED pending authorized disposable Windows environment. See
`WINDOWS_INSTALLER_ACCEPTANCE.md` for the exact procedure.

## H. Startup and first run

Normal-startup test removes OPENASSIST/ELECTRON/SXCLAW development flags, uses a disposable user
profile as cwd, launches the actual executable, loads native SQLite/ONNX/PTY and verifies the
Windows protocol registration is unchanged. The real bundled runtime setup job completes and its
Continue button is used. Local-only candidate builds explicitly clear hosted sign-in configuration;
no auth bypass is added. Hosted account authentication is not accepted by this build.

Final normal-run sample: first window **827.64 ms**, usable editor
**12559.21 ms**, including setup and UI navigation. This is fresh-profile
on a warm host, **not cold-OS or clean-machine certification**.

## I. Monaco and source operations

Packaged open/edit/save with exact disk contents, restart/tab/pin/cursor/selection restoration,
external edit refusal and missing-file retry are verified by named journeys. Five worker categories
(editor, JSON, CSS, HTML, TypeScript) complete actual initialization/reply handshakes. Presence of
files alone is not the claim. No renderer UI styling was changed.

## J. AI providers

Controlled loopback BYOK fixtures prove exact endpoint/model routing, real context reads, streaming,
normal secure provider storage and interrupted/Stop behavior in the packaged Agent journey.
The no-fallback policy is retained; no fallback chain was implemented. No live hosted credentials
were supplied or sent; selectors alone are not acceptance. Package scan finds no credential-shaped
values; this is a bounded static detector, not universal secret certification.

## K. Inline AI source editing

Central Monaco red/green preview, no forced fullscreen/split/hijack, per-hunk accept/reject,
multi-file decisions across restart, stale-source/dirty-buffer/path/symlink refusals and cross-window
proposal isolation pass through real packaged production services. Unapproved source stays unchanged.
No source-writing shortcut was introduced for packaging.

## L. Extension Marketplace and host

Real compatible local VSIX packages are installed/activated through the production paths; activity
view, tree, commands, prompts, output, configuration, secure webviews/messages, permission refusal,
crash isolation and uninstall cleanup are tested. Registry fixtures remain distinct from live Open
VSX availability. No arbitrary VS Code API or cryptographic publisher verification is claimed.

## M. Language workflows

Real Node/Python run/debug, MSVC C++ build and CMake/CTest paths execute where installed. Metadata
and refusal journeys preserve .NET runtime-vs-SDK/global.json, Android project/SDK/device and
Flutter/Dart dependency/readiness truth. Real Android/Flutter/.NET/native debugger/device acceptance
remains blocked where prerequisites are absent; M11 also retains POC/implementation scope.

## N. Multi-window reliability

Separate project windows retain source/layout/toolchain/AI/extension/task/debugger state. Closing
Android/Flutter project A leaves B's Node debugger and source alive. Same-project focus policy,
concurrent tasks and cancellation, independent debuggers and dirty-close decisions are exercised.
No claim extends beyond the named scenarios or to multi-hour use without evidence.

The rc4 expanded soak exposed a real Windows cancellation race: taskkill completed and the cmd
parent exited, but a late descendant retained output pipes. The project-owned Windows Job Object
launcher now assigns a suspended task before resuming it, owns all descendants, and terminates the
job on control-pipe EOF. The service still waits for real process close. Task/helper unit tests
passed83/83 and the repaired rc5 passed10 consecutive100-cycle timing-sweep soaks (1,000 cycles).
This introduces an explicit Windows .NET Framework runtime prerequisite, not a general sandbox.
See windows-job-owner-repair.md and retained process traces. Earlier green rc4 subsets did not
certify the later failing lifecycle scenario.

## O. Persistence and migration

UserData is outside immutable application files. Packaged profile restarts restore workspace/tabs,
layouts, extension and fixture state. Missing projects/files remain recoverable rather than being
deleted. No prior installed-version migration, cross-machine secret recovery or installer upgrade
was executed; those remain BLOCKED/NOT TESTED.

## P. Security and supply chain

Renderer override and Windows protocol ownership hardened; native resource placement verified;
internal test credential canaries removed from package, not detector-allowlisted. rc5 package scan:
5906 files / 168,558,268 bytes /
5 canaries, zero matches/profile paths/read errors/unwanted config paths.
Manifest SBOM, lockfile input inventory, upstream notices and bundled Node hash/license evidence
are archived. **ONNX license text and broader binary/advisory review remain incomplete.**
No remote audit upload, auto-update feed, signing or public distribution occurred. Explicit packaged
malformed raw IPC/forged-sender matrix still has untested coverage; source-unit results do not erase it.

## Q. Performance

Final packaged renderer samples: file open median **13.1 ms**, p95 **167.2 ms**;
30-tab switch median **7.2 ms**, p95 **7.9 ms**;
per-key typing median **10 ms**, p95 **17.8 ms**;
typing during streaming median **12.4 ms**, p95 **24.9 ms**.
Extension install **209 ms**, activation **499 ms**,
webview **477 ms**; processes **8→6**
after Stop. See `final-packaged-performance/` for actual samples and limits. Bounded/100-cycle soak
is not multi-hour leak certification; RSS is observation, not proof.

## R. Accessibility and UX

Five packaged core accessibility checks cover keyboard/focus/reduced motion, computed contrast,
125/150/200% scaling, forced colors and semantics. Full screen-reader/WCAG certification is not
claimed. Visual23/23 uses the existing baseline; Marketplace hover capture was made explicit to
match its approved interaction state. No baseline update or tolerance increase occurred.

## S. Full quality gates

| Gate | Command result / exact counts |
|---|---|
| Typecheck | exit 0, 22.79 s |
| Unit | exit 0; **5812 passed +6 skipped**, 5818; 460 files +4 skipped; Vitest 172.1 s |
| Build | exit 0, 76.87 s |
| Redaction | exit 0; 108 files / 36393778 reported bytes |
| Source Electron | exit 0; **173 passed / 0 failed / 9 skipped**, 22.92 min, flaky0 |
| Visual | exit 0; 23/23, zero baseline approvals |
| Calibration | exit 0; INSUFFICIENT-EVIDENCE19/60, gates not earned |
| PRD | exit 0; 115 groups/30 backlog, structure only |
| Packaged executable | exit 0; **81 passed / 0 failed / 0 skipped**, 21.75 min, flaky0 |
| Bundle/artifact/freeze | exits 0/0; 114 bundle matches; 326 artifacts; 1542 frozen inputs |

Raw command arrays, logs, timestamps/durations, test failures/skips and identity are in final-gates.json.
Unit skips are the six external real-tool cases. Source Electron skips:
- `e2e/android.spec.ts`: Android real acceptance: build, install, launch and logcat on a real device
- `e2e/android.spec.ts`: Virtual Android Phone acceptance: create, boot, screenshot, stop and delete
- `e2e/android.spec.ts`: Flutter acceptance on the managed emulator: run, hot reload, hot restart, stop
- `e2e/diagnostics-ownership.spec.ts`: ESLint and language-server diagnostics coexist in Problems and clear independently
- `e2e/dotnet-debug.spec.ts`: real .NET debugging through the UI: build, breakpoint stop, variables, continue, stop
- `e2e/flutter-debug.spec.ts`: Flutter REAL debug acceptance on the managed emulator
- `e2e/lint.spec.ts`: real ESLint: UI lint shows a diagnostic in Problems, navigates, re-lint clears it
- `e2e/native-debug.spec.ts`: real C/C++ debugging through the UI: build, breakpoint stop, variables, continue, stop
- `e2e/packaged-startup.spec.ts`: packaged first run uses no development variables, loads native modules and preserves protocol registration

Failed attempts are retained: first core setup-modal race, native-test dynamic import mismatch,
inherited hosted auth configuration, test canaries in archive, final-attempt1 visual hover mismatch
and language-worker test bootstrap, plus final-attempt2's reproduced taskkill/descendant-pipe race.
The latter required a production Windows Job Object owner and new rc5 artifacts. Focused repairs
and repeated packaged timing sweeps passed; the complete chain was rerun. No
assertions were weakened and no skipped external test is counted as a pass.

## T. Artifact manifest and changed files

Production changes: `apps/desktop/src/main/index.ts`, `code-task-service.ts`; new
`packaged-startup.ts`, `windows-task-job.ts`, and `build/windows/task-job.cs`. Regression tests:
`packaged-startup.test.ts`, `windows-task-job.test.ts`, `tests/e2e/packaged-startup.spec.ts`;
updated `harness.ts`, `extension-marketplace.spec.ts`, `visual-capture.ts`, `soak-100.spec.ts`.
Build/config: `package.json`, `electron-builder.yml`, new `electron-builder.rc.yml`,
`playwright.packaged.config.ts`, and scripts for Windows candidate/helper builds, ASAR/package audit,
source/artifact manifests and full verification. No renderer production component or stylesheet changed.
`session-ab-evidence/source-change-map.json` records the AA-scope delta and expanded manifest inputs.

`docs\implementation\session-ab-evidence\final-attempt3\artifact-manifest.json` lists all **326** candidate/installer files,
size and SHA-256, package config hash, source identity and per-bundle comparison. Windows signature
receipts independently verify unsigned status. A hash records integrity, not publisher authenticity.

## U. Known limitations

The 100-ID matrix contains 85 PASS, 0 FAIL, 8 BLOCKED, 6 NOT TESTED, 1 NOT APPLICABLE. Missing full installer acceptance,
notice/advisory review, signed updates, installed identity/icon checks, expanded packaged adversarial
cases, cold-machine/multi-hour tests and live external providers/toolchains remain explicit.
Neither the source nor packaged green suite is a complete product/release certification.

## V. Release verdict

**CONDITIONAL GO — local unsigned limited technical preview only; NO-GO for public distribution/v1.0 Stable.**

The selected package workflows are usable and evidence-backed, but the full directive is **partially
complete**. Public/stable release remains blocked; do not describe outstanding engineering as merely
“one user decision away.” See `SXCLAW_V1_RELEASE_READINESS.md`.

## W. Remaining product roadmap

Complete packaged adversarial/recovery/identity and extended-duration evidence; resolve exact-version
notices/binary inventory/advisories; obtain authorized isolated install/upgrade/uninstall environment;
then legitimate signing/update trust and chosen external toolchain/device/provider acceptance.
Preserve review-first install, no implicit AI fallback, source approval/revision/ownership guards,
no unauthorized system/Git changes, and honest calibration. Detailed list: remaining-acceptance.md.

## X. Repository and system integrity

No project source deletion, Git cleanup/reinitialization/staging/commit/push, backup replacement,
system-wide PATH/virtualization/firewall/service/startup mutation, SDK installation, signing,
installer execution, update publication or external artifact upload. New tests create and remove
only their disposable fixture/profile data. Source/input hash verification passed after all accepted
gates; old candidates and failed evidence remain retained.
