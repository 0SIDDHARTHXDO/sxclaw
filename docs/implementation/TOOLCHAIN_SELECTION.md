# Existing toolchain selection — Sessions R/S/T/U/W/X/Y

## Session Y: Flutter SDK, Dart server and dependency facts

The existing Flutter role still requires an initialized SDK with native Flutter/Dart executables and
`flutter_tools.snapshot`; no bootstrap/download is performed. A selected installation is not run/device
readiness. The new passive Flutter model reads pubspec, lockfile and package-config facts; it never runs
`pub get` or repairs a missing SDK. Dart's documented `dart language-server --protocol=lsp` is the only
Dart LSP entry point registered, and only when a composed environment actually resolves `dart`.

Pub package resolution is a network-consent task; a missing package config or unavailable root blocks
run/debug instead of being silently restored. No Dart/Flutter SDK is installed on this host, so
LSP/run/debug/hot reload/DevTools remain blocked. See `SESSION_Y_INSTALLATION_APPROVAL.md` when written.

## Session X: Android JDK/SDK/Gradle selection

Android readiness is project-tuple aware. An existing JDK root must contain native `java`/`javac` and
readable release metadata; its major is checked against the literal AGP/Gradle tuple. An existing Android
SDK root requires its component layout and host-provided tools, and a workspace-local SDK/toolchain is
never accepted as an installation. Platform, Build Tools, Platform Tools/ADB, emulator and images are
reported separately; selecting an SDK root does not make the build/device/emulator ready.

A Gradle wrapper describes intent, not a runnable installation. SXCLAW accepts an exact official HTTPS
distribution URL with a SHA-256 pin only when the retained archive and its extracted files correspond;
it does not execute `gradlew` or bootstrap/download Gradle. Unknown AGP/Gradle/JDK combinations remain
unresolved. No JDK, Android SDK, ADB, Gradle distribution, image or emulator is installed on this host;
the final readiness state remains blocked and no selection was fabricated. See
`ANDROID_CAPABILITY_MATRIX.md` and `SESSION_X_INSTALLATION_APPROVAL.md`.

## Session W: .NET SDK resolution and safe project actions

A selected existing `dotnet` installation is probed for launcher/runtimes/SDKs. SDK resolution is
separate from runtime readiness and adds workspace-confined `global.json` handling (version, supported
rollForward, prerelease). A runtime-only host is never marked SDK-ready. Detected `dotnet build/test/run`
tasks use `--no-restore`; Build/Test require existing assets and an explicit warned Restore is the only
restore path. Test tasks are generated only for declared test projects. Details:
`DOTNET_SDK_RESOLUTION.md`, `SOLUTION_EXPLORER.md`.
This host has runtime 9.0.7 but no SDK/MSBuild/NetCoreDbg; real .NET execution and debugging remain
blocked. No SDK was downloaded.

## Session U: verified CMake presets and restoration

Project tools recognizes declared `CMakePresets.json`/`CMakeUserPresets.json` for schema versions 1–6.
Configure/build/test use the installed CMake/CTest CLI (`--preset`), never reconstructed args. The
selected preset owns generator/binary directory/configuration; an explicit Environment kit must match a
pinned compiler/toolchain or the action is refused. Post-configure cache verification protects File
API, artifacts, native readiness and clangd. **Refresh presets** is an explicit trusted action because
installed CMake rejects `--format=json`; passive reads never spawn a process. Included files, conditions,
environment macros and build directories outside the workspace are reported as unsupported rather than
silently resolved. Details: `CMAKE_PRESETS.md`.

Editor tabs retain source hydration plus per-tab cursor/selection/scroll, actionable missing-file
retry, stale-workspace cancellation and immediate selection persistence. Unsaved crash recovery is not
claimed. Details: `EDITOR_SESSION_RESTORATION.md`.

## Session T: native evidence and C++ language intelligence

Select an existing **C++ language server (clangd)**, **LLDB-DAP** or **GDB** in the same Environment
selector. No installation or global PATH change is performed. Adapter validation performs bounded
identity and DAP initialize-only checks; LLDB18 may identify through help rather than a version flag.
A successful probe is not successful debugging. Revalidation and reset preserve scope precedence.
Official documentation and the focused approval guidance are available in the existing panel;
`SESSION_T_INSTALLATION_APPROVAL_PLAN.md` records exact API-observed package candidates and unknowns.

Project tools shows actual target/PDB, native readiness, compilation database status and clangd state.
Debug is disabled until its installed adapter/target static preflight passes. A failed or active recent
build in the owning service prevents old output from being debugged. Real runtime verification still
requires breakpoint/locals/step acceptance. GDB baseline stop-on-entry means stopping at main.

For Ninja/Make CMake projects, the selected build directory's actual database is validated (8 MiB,
5,000 entries, aggregate/path limits) and exact argv/command retained. Visual Studio generators,
missing databases, ambiguous source/configuration ownership and unsafe indirect compiler flags refuse.
The existing LSP manager supplies a temporary snapshot of validated entries to clangd, with
`--enable-config=false` and no query-driver. Fingerprints/watchers trigger owner-scoped restart on
configuration changes. No semantic completion/diagnostic acceptance is claimed without a real server.
Headers without an exact compilation entry are conservatively reported as no matching entry; no
imaginary header command is synthesized.

Explorer nested open/closed nodes, selected node/target, filter and scroll persist per workspace.
Stable solution/project/target IDs avoid duplicate-label collisions. Search filters discovered metadata;
files are deduplicated within each project, grouped into source/header nodes, with 600 rendered rows
maximum. Open/copy/reveal/select-target use existing authority. Literal metadata is not full MSBuild
or SLNX evaluation, and browsing never restores packages or runs project scripts.

## Session S project configuration

Code → Languages → Language project tools persists generator, Debug/Release, selected target and
compiler-kit requirement per workspace/project. Choose and validate the actual kit in Environment
first; selecting MSVC/Clang/GCC in Project tools never installs or substitutes it. Explicit generators
use separate build directories. Configure produces actual CMake File API targets and compile commands
where supported; Build/Run/Test/Clean/Rebuild use the existing Tasks output. Build and Debug requires
an installed compatible native DAP and valid target/symbol preflight; current host has none.

Explorer → Projects & solutions shows passive SLN/SLNX/C# and C++ project metadata with file search,
open/copy and CMake target sources. This does not evaluate MSBuild or restore packages. Native launch
profiles accept explicit lldb-dap/gdb types only; arbitrary MI/debugger command arrays are refused.


## User flow

Open Environment → Runtimes → Existing installations. From Code → Languages, Open Environment now
navigates to the visible settings surface. Select a tool, choose This workspace or All workspaces,
and use Select existing installation. This opens a native existing-file/directory picker owned by
that window. Validation probes selected executable identity and native adapter transport only; it does not install tools.

- .NET/CMake/Ninja/Clang/GCC/debugger: select the expected executable.
- MSVC: select the Visual Studio **installation root**, e.g. the existing BuildTools directory, not
  a random bin folder. Current recipe supports x64 host and x64 target, with installed Windows SDK
  headers/libraries.
- JDK: select a JDK root containing java and javac, not a JRE.
- Android SDK: select its root; adb must validate. Other required components may still be partial.
- Flutter: select an already initialized SDK containing cached Dart and flutter_tools.snapshot.
  Missing caches are refused rather than downloaded.

## Precedence and persistence

Workspace override → user selection → existing automatic detection. Settings are kept in SXCLAW's
existing local settings table, not written into user project files. Closing/reopening/reloading the
workspace retains selection. Native picker cancel makes no changes. Reset affects the selected scope;
resetting a workspace override inherits the user selection if one exists.

A selected installation's canonical executable paths, version/architecture and file identity are
recorded. Missing or changed executables block launches until revalidated/reset, rather than silently
falling back. Identity is a stat-based change detector, not a vendor signature. Version/layout evidence
is not equivalent to successful compilation/debug/device acceptance.

## Execution and observability

The existing EnvironmentService composes selected paths/variables into the child env and recorded
plan. Main-generated executable hints override workspace-bin lookup for selected commands. The
managed task runner snapshots env before queue admission; the DAP launch uses one snapshot. Window
service providers bind the originating workspace. The machine-wide PATH and process.env are untouched.

Legacy per-run runtime pins and automatic runtime defaults remain; their conflict semantics with all
explicit selections are not yet fully consolidated. Avoid presenting this as a complete compiler-kit
manager. Auto detection still has bounded vendor coverage; the native picker is how an installation
outside PATH can be used deliberately.

## Project tools

Code → Languages → Language project tools:

- .NET: declared target frameworks/output type/references/packages and `global.json` facts; resolved
  per-project SDK state; Build/Test require assets and use `--no-restore`; Run only a built, non-stale
  DLL (framework-restricted when selected); explicit warned Restore; Clean. Test only for declared test
  projects. SDK may still be absent; no compile is claimed.
- CMake: declared executable targets and cached generator/configuration, Configure/Build/Run/Test.
  A single-config mismatch requires reconfigure. Ambiguous artifacts refuse rather than guess.
- Android: declared modules/SDK/app/variant metadata; use the existing Android panel for device/build.
- Flutter: pubspec and package_config presence; use existing real device/debug controls.

This is a bounded supported subset, not full evaluated Solution Explorer, Android Studio model or
Flutter Inspector. CMake File API/database and native compile/run are real; .NET SDK/native DAP/clangd
semantics/mobile acceptance remain blocked as stated in SESSION_T_FINAL_REPORT.md.
