# SXCLAW RC92 Windows qualification

RC92 opens a project in the SXCLAW editor. General coding projects expose extension tools, desktop projects expose build and solution tools, and mobile projects expose device and Flutter controls. The desktop application retains its own editor, AI dock, theme and motion settings. The Windows package carries VSCodium's compatibility runtime and its license notices. The runtime client has no visible window.

The Windows x64 NSIS artifact is unsigned. Its SHA-256 is recorded in [the artifact receipt](rc92-artifact.json). On this machine the verified application directory was swapped in, with the previous runtime retained at `%LOCALAPPDATA%\Programs\SXCLAW-before-rc92`. Installed version, saved model, motion preference and composer geometry were read back from the installed executable. [Installed check](rc92-installed.json) · [Update receipt](rc92-runtime-update.json)

## Language and build workflows

| Demo | Packaged app checks |
| --- | --- |
| Python, 300 imported modules | Installed published Microsoft Python and Code Runner from VSIX using the normal Extensions panel. Decoded both rail logos, opened their SXCLAW panels, selected an interpreter and ran the saved file. Verified output 4455100 and one native app window. |
| Java, 128 generated classes | Ran Ledger.java from the editor. Verified task output ledger-total=8128. |
| C++, 48 compiled library units | Configured MSVC and Ninja, linked and ran the executable in Debug and Release, ran CTest, checked symbols, compilation database and compiler-error reporting. |
| C#, 100 generated account classes | Built and debugged the SDK project with NetCoreDbg, hit a breakpoint, inspected values, continued and disconnected. Opened real project and solution navigation in an independent test. |
| Flutter, 96 imported Dart modules | Analyzer passed and Gradle built the debug APK. The first AOSP API 35 cold boot had a System UI ANR that obscured the app. The repeat run exercised foreground app identity, hot reload, restart, device frames, rotation, refresh, pause and shutdown. |

[Language suite, five passed](rc92-python-native-java.json) · [First Android run](rc92-device.json) · [Repeat device preview](rc92-workspace-results/device-preview-real-Androi-22212--rotates-and-clears-on-stop/real-device-preview.png)

## Compatibility

The integrated Python and Code Runner panels implement selected actions using the publishers' runtimes. Other workspace extensions can declare commands, authentication flows, custom editors and webviews that need additional host integration. The tested sample and the package registry do not establish compatibility for every VSIX. Native designers, physical devices, other OS targets and publisher-signed clean-machine deployment remain outside this qualification.

## Packaged UI and live services

All 15 [workspace UI checks](rc92-workspace.json) passed on the installed candidate's matching unpacked executable. These included project creation, both themes, long chat scrolling and composer visibility, motion and reduced motion, isolated web previews, the Android repeat run, six theme/snippet packages and two workspace runtime packages. The eight published packages were installed from unchanged VSIX archives. Two real projects explicitly opened as separate SXCLAW windows retained independent preview servers. Ordinary project creation and preview used the existing window.

The [live registry journey](rc92-live.json) downloaded a theme, reviewed its checksum and installed it. The same test reviewed and installed the published Python runtime through Open VSX. The first AI qualification invocation supplied an invalid test option. The corrected invocation with reasoning disabled passed on the configured Numes DeepSeek endpoint. It reviewed a real source change, applied the patch, and ran all eight project checks. [Live AI rerun](rc92-numes.json)

The final successful runs cover 22 distinct packaged journeys. The original Android cold-boot failure is retained above. Unit runs covered 177 distinct checks. Two bundled-runtime hydration checks exceeded their original run's 30-second deadline during concurrent qualification, and both passed in isolation with the same timeout. This is one Windows installation and one virtual device configuration.
