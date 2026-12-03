# Delivery — desktop workspace and extension compatibility fixes, rc54

Date: 2026-11-15

## Download

Installer: `D:/NEWAP/release/manual-engineering-rc54/SXCLAW-0.1.0-rc.manual.54-x64-unsigned.exe`
Direct executable: `D:/NEWAP/release/manual-engineering-rc54/win-unpacked/SXCLAW.exe`
Bytes: 210982311
SHA-256: `7A95663D55B1FA9F615AC22D75D957BB978F917399C5CC75AA102E7A9420F2DC`

## Delivered changes

- New C++ / .NET layout: project explorer on the right, central editor, Build below. First-open native/.NET projects select this arrangement; existing saved layouts retain their choices.
- Sidebar placement is persisted per workspace. Pointer resizing accounts for the side; keyboard arrows resize with accessible separator values. Layout switching and reload restoration are verified.
- Extensions are available in Android and Flutter workspaces as well as general coding workspaces.
- Fixed active snippet/theme/grammar/keybinding-only packages being counted as having no supported contribution. Added snippet-only lifecycle coverage.
- Android Kotlin scripts (.kts), including build.gradle.kts and settings.gradle.kts, now select Kotlin instead of plaintext.

## Verification

- rc53 exact-candidate packaged suite: 19 passed, 0 failed/skipped/flaky, exit 0. Covers extension marketplace, lifecycle/restart, commands/views/settings/keybindings, read-only workspace APIs, prompts, output, webviews, multi-window host isolation, desktop resize/restore and six project-template journeys.
- rc53 focused source suite: 108 passed / 13 files.
- rc54 language mapping: 4 passed; complete typecheck and production build exit 0.
- rc54 packaging: exit 0. Exact-candidate packaged project/layout regression: **12 passed, 0 failed/skipped/flaky**, exit 0, 2.6 minutes (`rc54-acceptance.json`, `.log`, `.exit`). Includes Kotlin language detection in the Android editor.
- rc54 screenshots of the real C++ and Android workspaces inspected (`rc54-cpp-cmake-workspace.png`, `rc54-android-kotlin-workspace.png`, `rc54-desktop-workspace.png`). Android visual inspection exposed the .kts defect fixed in this candidate.

These are scoped receipts; the previous full 120-journey suite on rc51 was not rerun on rc54.

## Compatibility boundary

Not all VS Code extensions run. The application implements declarative contributions and a permission-gated subset of runtime APIs; ordinary arbitrary Node/VS Code extension packages are not compatible. Built-in LSP/DAP/tasks are separate from the extension host API. See IDE-COMPATIBILITY.md for the audited list and official API reference.

C++/.NET and Android/Flutter have functional SXCLAW workspace arrangements, not complete copies of Visual Studio or Android Studio. Full extension-host compatibility, WinForms/WPF/Compose/XML visual designers, external real-debugger/device qualification, signing and clean-machine release qualification are not completed by this pass. No claim of full parity or zero pending work is made.
