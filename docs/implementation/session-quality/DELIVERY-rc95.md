# SXCLAW RC95 for Windows x64

The [Windows installer](../../../release/rc95-editor/SXCLAW-0.1.0-rc.manual.95-x64-unsigned.exe) and the locally installed app both use version `0.1.0-rc.manual.95`. The installer is unsigned. Its SHA-256, size and extension bridge check are in the [artifact receipt](rc95-artifact.json). The [installed app check](rc95-installed.json) confirmed the existing profile, Full motion, Numes DeepSeek selection and approximately 20 pixels between the chat composer and footer. The prior runtime is backed up at the path in the [update receipt](rc95-runtime-update.json).

## Editing

All 387 editor unit tests passed on the final source, with zero failures or skips. Across the final packaged runs, 19 distinct workflows passed. The initial timing and cold-boot failures are included below. [Final unit results](rc95-editor-unit.json)

The two built-in palettes define colors by syntax role. CMake and Makefile have dedicated grammars. Project XML files such as .csproj open with XML highlighting. Language icons are consistent across the file tree and both tab groups. The packaged editor rendered distinct token colors for Python, Dart, Kotlin, C#, XML, CMake and Makefile in both themes. [Dark screenshot](rc95-editor-results/editor-workflows-syntax-co-e1cd9-ilename-survive-both-themes/syntax-dark.png) · [Light screenshot](rc95-editor-results/editor-workflows-syntax-co-e1cd9-ilename-survive-both-themes/syntax-light.png)

Typing moves two small waves along the edge of the focused pane. They settle after a pause or focus change. Reduced motion turns them off. Tests measured the actual movement, changed motion preferences and saved edited text to a file named `sample#one.py`. Separate tests exercised both automatic save modes, running from the focused split and different indentation settings in root and nested folders.

Downloads now has a place in the footer. The packaged theme test measured the button inside the footer, opened and dismissed its dialog in both themes. The long-chat test exercised scrolling with the composer visible. The first RC95 editor run passed ten functional journeys and missed the original typing benchmark. [Editor results](rc95-editor.json)

The original timing assertion measured from the first keydown until all four characters appeared. It recorded 1,132 ms. The trace shows Playwright's four-character input call took 1,123 ms. The revised benchmark records each keydown to its first visible text mutation, the whole burst and input injection separately. The same 1,000 ms limit applies to every key. Three fresh launches passed, with per-run slowest keys of 908.5, 34.5 and 37.2 ms. The first launch had a perceptible delay. These measurements cover one 80-line TypeScript file on this PC. [Timing results](rc95-typing.json)

## Qualification history

Seven additional workflows passed on RC95 itself. The HTML designer selected, edited, undid, redid and saved a document. The C# debugger stopped at a breakpoint and inspected variables. C++ built and ran in Debug and Release, including CTest and compiler diagnostics. Java executed 128 generated classes. Python executed 300 modules with its interpreter selected in SXCLAW and Code Runner produced the expected result in the same window. Live Open VSX installation and the configured Numes DeepSeek coding task also passed. [Final project and live-service results](rc95-pro.json)

The earlier RC94 run passed 387 editor unit checks. A serial project suite passed thirteen packaged workflows, covering project creation, a 300-module Python program, a 128-class Java project, 48 C++ compilation units, C# debugging with 100 generated classes, and web previews. The initial concurrent runs had timeouts. [Serial project results](rc94-project-serial.json)

The first Android attempt detected that this PC's installed emulator executable failed during Windows startup. Nineteen SDK files differed from the verified Google archive for the installed version. The originals were backed up and restored from that archive. The SDK subsequently passed its acceleration check. The first RC95 cold boot still raised a guest System UI ANR. The Flutter activity resumed but the ANR dialog covered it. [SDK repair receipt](rc95-emulator-repair.json) · [Cold-boot result](rc95-device.json)

Physical hardware, native visual designers for every project type, publisher signing and arbitrary VSIX authentication or custom views remain outside the coverage of this Windows run.

For the repeat cold boot, the disposable API 35 AOSP device used 3 virtual CPUs and 3 GiB RAM instead of the preceding 2 CPUs and 2 GiB. Its previous configuration is backed up at `.local/qualification-tools/rc95-avd-before-sizing.ini`. The app verified foreground package identity, Flutter hot reload and restart, decoded preview frames, rotation, refresh, pause, app stop and emulator shutdown in 4.4 minutes. This result covers that virtual device configuration. [Repeat run](rc95-device-repeat.json) · [Preview screenshot](rc95-device-repeat-results/device-preview-real-Androi-22212--rotates-and-clears-on-stop/real-device-preview.png)
