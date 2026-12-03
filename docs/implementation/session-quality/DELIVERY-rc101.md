# SXCLAW RC101 for Windows x64

The Windows x64 installer is 317,587,724 bytes. Its SHA-256 is `1436FE607DEA4A2822C8532DC9877493B2A6B7FE16C416D618FAD6AF15916F79`. Compilation, Electron runtime verification and Windows packaging each exited successfully. [Installer](../../../release/rc101-round/SXCLAW-0.1.0-rc.manual.101-x64-unsigned.exe) · [Build record](rc101-build/commands.json)

## Changes developers can see

The installed app launched as `0.1.0-rc.manual.101` with the existing profile, Full motion and the saved Numes DeepSeek Flash model. The composer ended about 20 pixels above the footer in the measured 1752 × 942 window. The previous runtime was backed up and the installed executable and application archive matched the packaged copies. [Installed launch](rc101-installed.json) · [Screenshot](rc101-installed.png) · [Backup](rc101-runtime-update.json)

| Action | Result |
| --- | --- |
| Open Account or Settings from the editor | The editor no longer intercepts clicks on the account dialog. Keyboard shortcuts and palette actions reveal the section that owns their destination. |
| Format or lint a newly opened file | The buttons become available when that file's live document is attached to its editor pane. Formatting handles split Unicode sequences, rejects oversized output and preserves edits made during the request. |
| Switch among general, desktop and mobile projects | The existing SXCLAW window switches its workspace tools. The VSIX marketplace belongs to general projects. CMake and Flutter projects show their respective tools. |
| Close a terminal | The tab is removed. A delayed exit event can update an existing tab but can no longer recreate a tab the developer closed. RC100 reproduced this after successfully calculating two values in the real shell. [Original reproduction](rc100-terminal-navigation.json) |

## Evidence from the review

Five of five desktop regression workflows passed on the packaged RC101 executable in 4.3 minutes, with zero skips. The suite opened 13 general, 11 desktop and 12 mobile panel positions. It installed Python and Code Runner, decoded their sidebar logos, selected an interpreter, opened both panels and executed all 300 Python modules in the original window. The program wrote its expected result of 4,455,100. The editor saved an emoji and Hindi text from a streamed formatter, then preserved the file after an oversized result. A real TypeScript server handled navigation across files. The terminal evaluated two arithmetic commands, displayed the calculated answers, closed the session and returned to the empty state. [Packaged RC101 results](rc101-final.json)

On a disposable Android API 35 AOSP emulator, the RC101 Flutter test built and ran the project, checked the foreground app, performed hot reload and restart, decoded preview frames, rotated the display, refreshed and paused capture, and stopped the app and emulator. The test took 5.3 minutes. During that run Android Launcher and System UI each displayed a guest ANR dialog. Selecting Wait in both dialogs allowed the app to regain focus. This was an assisted run. The fixture used three virtual CPUs, 4 GiB RAM and a 540 × 960 display. Its earlier configuration was preserved. [Device result](rc101-preview.json) · [Launcher interaction](rc101-preview-interaction.json) · [System UI interaction](rc101-preview-systemui.json) · [Preview screenshot](rc101-preview-results/device-preview-real-Androi-22212--rotates-and-clears-on-stop/real-device-preview.png)

The same final Android journey passed again in 3.0 minutes without manual intervention after enabling Quick Boot on this disposable AVD and saving a snapshot of a settled Android home screen. The Flutter app regained foreground focus after hot restart and the preview produced a PNG. The initial guest instability on cold boot remains relevant to fresh emulator sessions on this PC. [Unassisted repeat](rc101-preview-repeat.json) · [Snapshot preparation](rc101-snapshot.json) · [Final preview](rc101-preview-repeat-results/device-preview-real-Androi-22212--rotates-and-clears-on-stop/real-device-preview.png)

On RC99 the broader UI round passed 27 of 28 workflows. Long chat history scrolled with the composer visible, motion progressed over time and reduced motion stopped it, keyboard navigation worked, and a reopened session restored 30 tabs. Its terminal failure and the subsequent RC100 investigations remain in the receipts. [UI round](rc99-journeys.json)

RC100 exercised real Open VSX downloads, six declarative extensions and two workspace runtime packages, HTML designer edits and undo, CMake Debug and Release builds with CTest, Java execution across 128 classes, C# breakpoint inspection, and a live Numes DeepSeek patch followed by eight passing project checks. This review also recorded startup and timing failures and repeated the affected workflows. [RC100 results, including earlier failures](DELIVERY-rc100.md)

## Release scope

This is an unsigned local Windows build. Public publisher signing requires a signing identity. Physical Android hardware and third-party extension account logins were unavailable for this review. The coverage includes the named projects, extension workflows and HTML designer. Registry-wide VSIX compatibility and native designers for every platform remain unqualified.
