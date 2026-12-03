# Session R — external toolchain authorization plan

No installation, license acceptance, machine PATH mutation, elevation, virtualization change or
reboot is authorized by Session R. This is a review plan, not an installation script.

## Existing host capacity and tooling

Inventory: `session-r-evidence/initial-host-inventory.json`, captured 2026-11-04.
Windows 10 x64, Intel i5-7500, 4 logical CPUs, 25.16 GB physical RAM; C: about 47.95 GB free, D: about
628.85 GB free at collection. Recheck free capacity immediately before any approved download.

**Do not reinstall native build tooling:** VS 2022 BuildTools already contains MSVC 19.44.35228 x64,
CMake 3.31.6-msvc6, Ninja 1.12.1 and MSBuild 17.14.51.32402. Windows SDK headers/libraries exist for
10.0.19041.0 and 10.0.26100.0. Real C++ compile/run and CMake configure/build/run pass through SXCLAW's
managed runner after selecting that installation. Native DAP is a separate missing dependency.

## Dependency order

1. .NET SDK matching the project's target framework and global.json → authorized restore if needed →
   genuine SDK build output → compatible NetCoreDbg/runtime → real breakpoint/locals/step acceptance.
2. Existing MSVC/Windows SDK/CMake → Debug executable/PDB → compatible Windows LLDB-DAP or other
   supported native DAP → real breakpoint/locals/step acceptance.
3. JDK + matching Gradle/AGP + Android SDK/build tools → authorized Gradle dependency resolution →
   actual APK → official ADB + physical device or installed image/AVD → real launch/logcat.
4. Official initialized Flutter stable SDK + bundled Dart + compatible Android tooling → real
   device → authorized pub resolution → run/debug → Hot Reload/Hot Restart/test acceptance.

## Components requiring authorization

| Component | Official source | Version decision | What it unlocks |
|---|---|---|---|
| .NET SDK Windows x64 | https://dotnet.microsoft.com/download/dotnet | Select a currently supported patch for the actual target framework/global.json. Version not pinned here: live download page lookup timed out, so no unverified SDK version is invented. | SDK generation, compilation, test execution |
| NetCoreDbg Windows x64 | https://github.com/Samsung/netcoredbg/releases | Choose a release whose runtime support matches the chosen SDK/runtime; the existing integration expects 3.x. Recheck release notes and asset SHA before approval. | Managed CoreCLR DAP; not legacy .NET Framework debugging |
| Native DAP | https://github.com/llvm/llvm-project/releases and https://lldb.llvm.org/use/lldbdap.html | Verify that the chosen Windows distribution includes lldb-dap and supports this MSVC/PDB combination. Do not assume installing clang also installs the adapter. | Native breakpoint/stack/variables/step acceptance |
| JDK | https://learn.microsoft.com/java/openjdk/download | JDK 17 for AGP 8.7 compatibility, unless the opened project's actual AGP requires another version. Choose a supported patch explicitly. | Gradle and Android command-line tooling |
| Android command-line tools/platform/build tools | https://developer.android.com/studio and https://developer.android.com/tools/sdkmanager | AGP 8.7 official table: Gradle 8.9, JDK 17, Build Tools 34.0.0, max API 35. Actual project versions must be inspected before selecting packages. | Android model evaluation, build, artifact validation, ADB |
| Official emulator/system image | https://developer.android.com/studio/run/emulator and https://developer.android.com/studio/run/managing-avds | Select an actual repository-listed x86_64 image compatible with the chosen API/device profile; API 35 Google APIs is a candidate, not a claimed installed image. | Genuine AVD boot and app execution |
| Flutter stable Windows SDK | https://docs.flutter.dev/install/archive | Archive page's dynamic Windows table did not expose an exact downloadable release; choose and verify the stable archive before approval. No patch/version/size is fabricated. | Real Flutter/Dart run/debug/hot reload/testing |

## Approval details for each component

- **Licenses:** .NET SDK distribution and notices must be reviewed; NetCoreDbg has its own MIT license;
  LLVM distributions require checking the included current license/notices (do not rely on older
  handoff's UIUC-only characterization); JDK builds have applicable OpenJDK/vendor terms; Android SDK
  and each image require Google's applicable SDK/image terms; Flutter SDK license must be reviewed
  from the archive/repository, not confused with the docs website's CC license. No acceptance occurs
  automatically.
- **Download sizes and installed footprint:** not verified for these exact selected assets; shown as
  unknown. Do not use a generic size estimate as an approval amount. Record exact vendor metadata or
  measured archive size once a version/asset is chosen.
- **Storage:** prefer an explicitly selected directory on D: if space policy calls for it. Preserve
  existing SDKs and AVDs. AVD writable data consumes additional space beyond the system image.
- **Privileges:** user-directory ZIP/archive installations may avoid elevation where vendor supported;
  system installers/VS changes may require elevation. Confirm the exact installation mode before
  execution, rather than assuming administrator access.
- **Reboot:** SDK archives ordinarily do not require reboot, but installer pending state and any
  virtualization feature changes must be checked separately. WHP is disabled in the current inventory;
  enabling it is not authorized and may require a reboot.
- **Compatibility:** do not remove the existing .NET 9.0.7 runtime or install overlapping native
  toolsets unnecessarily. Preserve the selected x64 host/target architecture. Do not substitute
  runtime-only .NET for an SDK or csc Framework builds for CoreCLR acceptance.
- **Removal/rollback:** keep vendor installation records and exact directories. Remove only the
  newly approved component via its supported uninstaller or confirmed owned directory; never remove
  user work, shared runtimes, existing AVD data or system images implicitly.
- **Post-install verification:** real version/architecture probe, persisted selection and restart,
  real sample compile/run/debug with known output/local variable, cancellation and owned-child cleanup.
  Android additionally requires ADB device state plus sys.boot_completed=1 and package launch;
  Flutter additionally requires real VM connection and visible running-app changes after Hot Reload.

## Official compatibility references read during R

- .NET Windows installation: https://learn.microsoft.com/en-us/dotnet/core/install/windows — SDK
  includes runtimes; manual ZIP installation is supported for non-admin environments; system-wide
  installation requires admin; installer exit 3010 means restart required. Current documentation
  limits Windows 10 support to listed LTSC/Enterprise releases, so host edition/support lifecycle must
  be confirmed before promising vendor-supported deployment. An SDK merely launching is not that
  support certification. .NET 10's Visual Studio integration requires VS 2026, whereas standalone
  CLI integration is a separate compatibility question. No installer or security-setting change ran.
- MSVC environment guidance: https://learn.microsoft.com/en-us/cpp/build/building-on-the-command-line?view=msvc-170
  Microsoft recommends its installed developer command files because environment variables vary with
  installed toolsets. Current SXCLAW x64 recipe is a bounded subset, tested with this host, not every
  VS/SDK architecture combination.
- AGP 8.7 compatibility table: https://developer.android.com/build/releases/past-releases/agp-8-7-0-release-notes
- Flutter archive: https://docs.flutter.dev/install/archive — Windows table remained dynamic/loading;
  exact release asset not verified.

Until authorized prerequisites and genuine acceptance are present, M10, VAVD-M5 and Flutter M12 remain
**INCOMPLETE**, and external debugger/mobile acceptance is **ENVIRONMENT-BLOCKED**.
