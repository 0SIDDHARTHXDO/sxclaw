# Session AC — toolchain inventory and authorization plan

**2026-11-06 · Bounded, verified inventory of the actual current machine. No tool was installed,
downloaded, updated, or licensed by Session AC.**

Receipt: `session-ac-evidence/toolchain-inventory.json` (PATH + standard-root probes with versions).

## STATE A — Existing verified tools (genuine acceptance possible)

| Tool | Location | Version | Verification |
|---|---|---|---|
| MSVC x64 Build Tools | `C:\Program Files (x86)\Microsoft Visual Studio\2022\BuildTools` | VC tools **14.44.35207** (`cl.exe`, `link.exe` present) | `vswhere` + file inspection; used by the user-selected toolchain journeys |
| CMake (VS-bundled) | `BuildTools\Common7\IDE\CommonExtensions\Microsoft\CMake\CMake\bin\cmake.exe` | **3.31.6-msvc6** | `cmake --version` |
| CTest / Ninja (VS-bundled) | same CMake bin directory | bundled with CMake 3.31.6 | file presence + `ctest` runs |
| .NET runtime (no SDK) | `C:\Program Files\dotnet` | **9.0.7** runtime only | `dotnet --list-sdks` → empty; `--list-runtimes` → 9.0.7 |
| Node.js | PATH | v24.20.0 | `node --version`; used by real debugger journeys |
| Python | PATH | present | `python --version`; real debugpy journeys |

## STATE C — Missing (recorded BLOCKED; not searched exhaustively, not installed)

| Tool | Purpose blocked | Note |
|---|---|---|
| LLDB-DAP / GDB (+DAP bridge) | AC-CPP-06..09 native debugging | no `lldb-dap.exe`/`gdb.exe` found in PATH or VS roots |
| clangd | AC-CPP-10 C++ language intelligence | absent from PATH and VS trees |
| .NET SDK | AC-DOTNET-03..06 build/run/test | runtime-only install; `global.json`/SDK resolution correctly reports no SDK |
| NetCoreDbg/vsdbg | AC-DOTNET-07..10 managed debugging | absent |
| JDK, Android SDK (+platform/build-tools), ADB, Gradle | AC-ANDROID-01..05 | absent |
| Android Emulator + system image + AVD | AC-ANDROID-06..10 | absent; no `.android/avd` devices |
| Flutter SDK / bundled Dart | AC-FLUTTER-01..10 | absent |

## Staged official-installation approval plan (nothing executed)

Each stage is independent; no stage implies another. Every item needs explicit user approval for
download, license acceptance and PATH/registration side effects. Session AC did NOT run installers.

**Stage 1 — C++ debugging & intelligence (LLVM):** official LLVM Windows x64 release from
`github.com/llvm/llvm-project/releases` (or the VS Installer's "C++ Clang tools for Windows" component).
Provides `lldb-dap.exe` and `clangd.exe`. License: Apache-2.0-with-LLVM-exceptions (verify at download).
Expected footprint ~2–4 GB. Note honestly: Windows LLDB-DAP + MSVC/PDB support is partial; acceptance
may still fail on native MSVC binaries — record, don't promise. Unblocks AC-CPP-06..10 attempts.

**Stage 2 — .NET SDK + managed debugger:** official .NET SDK from `dotnet.microsoft.com` (LTS matching
fixture `global.json`), plus NetCoreDbg from `github.com/Samsung/netcoredbg/releases` (MIT) or the
vsdbg-vscode package. Unblocks AC-DOTNET-01..10. Verify SDK version against any `global.json` first.

**Stage 3 — Android build:** JDK 17 (Eclipse Temurin, GPL-2.0-with-classpath-exception), Android
Command-line Tools, `platform-tools`, one platform + matching build-tools via `sdkmanager`.
Unblocks AC-ANDROID-01..05.

**Stage 4 — Android emulator:** emulator package + one x86_64 system image via `sdkmanager`; AVD
creation through SXCLAW's existing consent-gated flow; host virtualization/HAXM/WHPX prerequisites and
~10 GB disk. Unblocks AC-ANDROID-06..10. Creating/deleting AVDs is already consent-gated in-product.

**Stage 5 — Flutter:** official Flutter Windows stable zip (no installer), bundled Dart included.
Pub resolution needs network consent per existing gates. Desktop Windows target has the fewest
prerequisites. Unblocks AC-FLUTTER-01..10.

For every stage: record downloaded artifact SHA-256 from the official publisher, install under the
user profile or an approved root, verify with the documented validation command before any acceptance
claim, and document uninstall/rollback. Session AC will only consume tools after that authorization.
