# SXCLAW RC100 for Windows x64

The installed app reports `0.1.0-rc.manual.100`. The Windows x64 installer is 317,584,355 bytes and unsigned. Its SHA-256 is `568B47E182AC183E3E649A2D3DEBE6BA48288BB97A42D3A8F739DF6F0C31D6F8`. [Installer](../../../release/rc100-round/SXCLAW-0.1.0-rc.manual.100-x64-unsigned.exe) · [Checksum](rc100-artifact.json) · [Production build](rc100-build/commands.json)

The installed runtime was updated from the packaged files and its executable and application archive were checked against the build. The previous runtime was backed up. A launch from the installed location verified the existing user profile, the Numes DeepSeek Flash selection and Full motion. At 1752 × 942 the composer finished 20 pixels above the footer. [Installed launch](rc100-installed.json) · [Backup](rc100-runtime-update.json) · [Screenshot](rc100-installed.png)

## What changed in this review

- The Account menu opens above the editor and its Settings command opens the correct section. Global shortcuts and palette commands now open their destinations across Agent, Computer and Code. The Computer workspace accepts main-region keyboard focus. Completion notifications can bring the developer back to Agent while working in Code.
- Format and Lint become available when the selected file's text model has been attached to that editor pane. An immediate click on a newly opened file exposed this issue on RC99. The formatter also decodes streamed Unicode across chunk boundaries, rejects output over two million UTF-16 code units, and preserves the user's text if edits arrive during formatting.
- Windows candidate builds pin the release version and destination and prepare a checksum-verified Electron runtime before packaging. Compiling, runtime preparation and packaging all exited successfully for RC100.

## Packaged verification

The same immediate-click test that failed on RC99 passed on RC100. It split the bytes of an emoji across two writes, saved `// 🌊 नमस्ते` through the editor, then requested oversized output and verified the saved file and editor buffer were intact. [RC99 reproduction](rc99-final.json) · [RC100 result](rc100-format-integrity.json)

The preceding renderer unit run passed 1,988 checks. Eight formatter service checks covered success and failure paths including the output boundary. The RC99 functional review covered the schedule, notifications and real TypeScript navigation. Its wider review passed 27 of 28 journeys. The terminal journey completed the two commands, then Windows briefly held the disposable directory during teardown. The new terminal check requires two calculated answers that were absent from the typed commands and retries temporary directory cleanup on transient Windows locks. [Renderer suite](rc96-renderer.json) · [Formatter suite](rc97-format-unit.json) · [RC99 app round](rc99-journeys.json)

## Extension, AI, desktop and mobile results

On RC100 the six published theme/snippet packages and two workspace runtime packages installed in the original window. The published Python and Code Runner displays were exercised with a 300-module Python project on the repeat run. The configured Numes DeepSeek model produced a reviewed patch that passed eight project checks. CMake built Debug and Release and exercised CTest and compiler failures. Java ran a 128-class ledger. The HTML designer edited, undid, redid and saved source. The managed C# debugger stopped at a breakpoint and inspected variables. The first project run recorded two failures during concurrent qualification. The missing-formatter and Python workflows both passed on their serial repeat. [Project results](rc100-projects.json) · [Repeat results](rc100-recheck.json) · [C# debug and initial Android attempt](rc100-device-managed.json)

Android cold-boot qualification exposed a second occurrence of local SDK file changes. Nineteen emulator files differed from the verified Google archive. Their previous bytes were backed up and the restored emulator passed its acceleration probe. Gradle then detected a changed AAPT2 transform in its own immutable cache. That transform was moved to a backup so Gradle could regenerate it. The cause of these recurring local modifications has not been established. The RC100 installer checksum was rechecked, and the application executable extracted from inside the installer matched both the installed and unpacked executables byte-for-byte. [SDK changes](rc100-emulator-repair.json) · [Gradle cache backup](rc100-gradle-cache.json) · [Installer identity check](rc100-identity-recheck.json)

After the Gradle repair the Flutter project built and launched. Android Launcher reported an ANR over the target activity, which failed the foreground assertion. In the terminal, both arithmetic commands returned their correct results. An exited session tab could reappear after Kill because the renderer accepted a late native session event. That defect was carried into the next build for correction. Cross-file TypeScript navigation passed on the repeat with the real server. [Android foreground failure](rc100-device-restored.json) · [Terminal reproduction and language navigation](rc100-terminal-navigation.json)

## Coverage boundaries

The acceptance results apply to this Windows x64 environment and the extensions, projects and devices identified in the receipts. A public signed Windows release requires a publisher identity. Physical-device deployment requires a connected device. Third-party account login, custom extension GUIs across the registry, and native visual designers for all platforms remain unqualified. The HTML designer and Android virtual-device preview have their own tests.
