# Delivery — rc49 (2026-11-15)

## Candidate

- Installer: `D:/NEWAP/release/manual-engineering-rc49/SXCLAW-0.1.0-rc.manual.49-x64-unsigned.exe`
- Direct executable: `D:/NEWAP/release/manual-engineering-rc49/win-unpacked/SXCLAW.exe`
- Bytes: 210,984,797
- SHA-256: `300FCBB04931006C3BE84DEAD6AE5997D855A7E46947072573A026CA14B85E0F`
- Unsigned local candidate. No publication or installed-app replacement.

## Implemented

HTML/CSS server integration, missing language file routing, real snippet-completion negotiation, bounded LSP process shutdown, Python alternative-server readiness, feature-specific native/.NET/JVM capability reporting, stale workspace-result protection, accurate formatter support labels, mixed mobile/web tools, and runtime-onboarding/project-consent sequencing. Prior rc47 Operator Model persistence and setup layout fixes remain included. See LANGUAGE-READINESS.md for details.

## Evidence

- Full source gate: 6,321 passed / 7 environment-gated skips; typechecks, production build, redaction and calibration passed (`language-full-gate.log`). This predates the final onboarding-visibility change.
- Real production-service fixtures: TypeScript diagnostics/navigation, HTML/CSS completion, Java JDI breakpoint/variables/stepping passed.
- rc49: complete typechecks, production build and installer packaging exited 0 (`rc49-build.log`, `rc49-package.log`).
- rc48 full packaged suite completed: **107 passed / 7 failed**, 114 total (`rc48-acceptance.json`). The earlier foreground attempt stopped without a report and is not acceptance.
- rc49 affected-workflow run: **14 passed / 1 failed**, plus worker teardown timeout (`rc49-focused.json`). AI approval→MSVC rebuild→changed output→CTest, crash/relaunch, CMake presets, CTest, .NET status and Android isolation passed. The remaining Android project test failed during temporary-profile deletion with Windows EBUSY; this is retained as a failed run.
- rc49 Android isolated rerun: **3 passed / 0 failed**, exit 0 (`rc49-android-final.json`).
- Final setup browser checks: **3 passed / 0 failed**, English/Hindi at three viewport sizes and suspension/resumption with no implicit consent (`setup-priority-final.log`). Earlier concurrent Hindi timeout remains recorded in `setup-priority.log`.

These runs are not combined into a fictional full rc49 pass. A complete 114-journey run of rc49 has not been performed. The native linker PDB-write failure and several closed-page failures from the long rc48 run did not recur in the focused rc49 run; their original reports remain available.

## Remaining production qualification

Full VS Code/Visual Studio/Android Studio parity is not delivered. Real native and .NET debugger acceptance remains gated by missing compatible debuggers/SDKs; emulator, Flutter and network JDK-install acceptance were not enabled in this source run. External SDK/server installation and licence review remain required. AI engine histories remain separate. Release signing and clean-machine qualification are not completed. This is a tested development candidate, not a fully qualified production release.
