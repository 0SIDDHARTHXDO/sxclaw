# Delivery — project-specific workspaces, rc51

Date: 2026-11-15

## Download

Installer: `D:/NEWAP/release/manual-engineering-rc51/SXCLAW-0.1.0-rc.manual.51-x64-unsigned.exe`
Direct executable: `D:/NEWAP/release/manual-engineering-rc51/win-unpacked/SXCLAW.exe`
Bytes: 210,979,242
SHA-256: `BF0C79FE52E854F90A6A7832AA171468871B1339E6B7B15354F28C668B01E0DA`

## Delivered behavior

- Searchable 14-template project chooser with language/web, C++/.NET and Android/Flutter filters, tool requirements and starting-file details. English/Hindi layouts and retryable creation errors.
- First-open layouts match detected project families; saved user layouts remain authoritative. New workspaces no longer inherit the previous project's panels.
- Validated template metadata opens the correct starting file on first hydration, including projects opened in another window. Unknown template IDs do not select arbitrary paths.
- Mixed projects retain relevant tools. Static Preview is scoped to web/Node/unknown projects.
- Fixed the csc build-system contract mismatch that prevented Windows C# projects from reaching the adaptive workspace UI.
- Corrected obsolete static-site preview instructions. Prior rc49 language-server, readiness, setup and onboarding fixes remain included.

See PROJECT-WORKFLOWS.md for the template/workspace matrix.

## Verification on this candidate

- Full packaged acceptance: **120 passed, 0 failed, 0 skipped**, 31.8 minutes, exit 0. `rc51-acceptance.json`, `.log`, `.exit`.
- Full source suite: **6,338 passed, 7 environment-gated skips**, exit 0. `workflow-full-unit.log`.
- Complete typechecks, production build and installer packaging: exit 0 (`rc51-build.log`, `rc51-package.log`).
- Redaction and calibration gates: passed (`rc51-redaction.log`, `rc51-calibration.log`).
- Browser chooser verification: 2 passed, including filtering, error recovery and Hindi viewport fit (`project-chooser-ui.log`). Screenshot visually inspected.
- Real source/service tests include TypeScript diagnostics/navigation, HTML/CSS completion and Java JDI debugging. Packaged tests cover project creation, Python/Node debug, real C++ compilation/CTest, Android/Flutter project workflows, extension lifecycle, previews, restart/crash recovery, multiple windows and 100 mixed stability cycles.

The initial rc50 run (9 passed / 2 failed) exposed the C# contract bug and an old static-site test missing the normal trust dismissal. Both were corrected before this full rc51 run. Historical reports remain intact.

## Qualification boundaries

This release candidate implements the documented SXCLAW workflows; it does not reproduce every VS Code, Visual Studio or Android Studio feature. External SDKs, language servers and debug adapters must be installed/selected, with applicable licence review. C# framework creation/build is distinct from modern .NET SDK support.

The seven source skips remain real native debugger (2), real .NET debugger (2), emulator (1), Flutter runtime (1), network JDK-install acceptance (1). Passing Android/Flutter project-management journeys does not prove a real device deployment or every SDK installation path. Installer signing and clean-machine release qualification are outstanding. The installer is unsigned and local; no installed-app replacement or public publication was performed.
