# SXCLAW RC99 for Windows x64

The installed app launched as `0.1.0-rc.manual.99` with the existing user profile. The installed executable and application archive matched the packaged copies. The Windows installer is 317,581,948 bytes and unsigned. [Installer](../../../release/rc99-round/SXCLAW-0.1.0-rc.manual.99-x64-unsigned.exe) · [SHA-256 receipt](rc99-artifact.json) · [Build results](rc99-build/commands.json) · [Installation and backup](rc99-runtime-update.json)

## Findings fixed

| Developer action | Change |
| --- | --- |
| Open Account from Code and click Settings | The account dialog is mounted above the editor. Mouse and keyboard navigation now select the section that owns Settings. |
| Navigate among Computer, Agent and Code | Global commands open the requested panel, restore a collapsed panel when needed and give Computer a focusable main region. Background chat completion can return the developer to Agent from Code. |
| Format a document in either editor pane | The formatter preserves Unicode across output chunks and rejects oversized results before replacing the buffer. Typing while a formatter runs keeps the newer edits. Successful formatting can be undone. |
| Build a Windows candidate | The build pins its version and destination. The candidate script now runs the same verified Electron preparation step as the regular packaging command. The local runtime input used for RC99 was restored from the checksum-verified Electron archive. [Repair receipt](rc99-build/runtime-input.json) · [Preparation recheck](rc99-build/recheck-runtime.log) |

The installed launch check found Full motion enabled, the saved Numes DeepSeek Flash model selected, reasoning disabled and about 20 pixels of clearance between the composer and footer at a measured 1752 × 942 viewport. [Installed app receipt](rc99-installed.json) · [Screenshot](rc99-installed.png)

## Earlier qualification on this machine

Ten of eleven targeted packaged checks passed on RC99. The remaining check clicked Format immediately after opening a file and found that the control could accept input before the document was ready. This candidate is retained as the reproduction. [Packaged results](rc99-final.json)

The renderer unit suite passed 1,988 checks and the formatter service passed eight checks including exact-limit and oversized output. Previous packaged runs exercised a C# breakpoint, a 48-unit C++ project, a 128-class Java project, a 300-module Python project, Flutter hot reload and Android emulator preview. Dates, versions and the earlier Android cold-boot failure are recorded in the linked reports. [Renderer suite](rc96-renderer.json) · [Formatter suite](rc97-format-unit.json) · [RC95 project and emulator results](DELIVERY-rc95.md)

Public Windows publisher signing requires a publisher identity. Physical-device deployment requires attached hardware. Per-extension account login, custom views across the registry, and native visual designers for every platform remain outside the verified coverage.
