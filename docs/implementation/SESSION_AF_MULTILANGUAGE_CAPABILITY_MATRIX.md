# Session AF — Multi-language capability matrix

**2026-11-07 · Every verdict reflects an actual executed acceptance on this machine. "BLOCKED" means
the external toolchain is absent — the staged install plan (`SESSION_AC_INSTALLATION_APPROVAL.md`)
unblocks each set, and nothing was installed by these sessions.**

| Capability | State | Evidence / blocker |
|---|---|---|
| **C++ — MSVC compilation (Debug/Release)** | **VERIFIED** | MSVC 14.44.35207 + CMake 3.31.6: direct fixture acceptance + packaged journeys (ai-build, S-CMAKE, toolchain-selection) |
| **C++ — executable run, stdout verified** | **VERIFIED** | `ai-answer=42→43`, `ui-native-answer=42` real runs |
| **C++ — CTest execution** | **VERIFIED** | ctest Debug/Release pass; V-TEST discovery/run/rerun/cancel journeys |
| **C++ — artifact/config association** | **VERIFIED** | target selection + build-dir isolation (S-CMAKE pattern) |
| C++ — native debugging | **BLOCKED** | no LLDB-DAP/GDB on machine (Stage 1); PDB presence is preflight only |
| C++ — clangd intelligence | **BLOCKED** | clangd absent (Stage 1) |
| **Node/TypeScript — run** | **VERIFIED** | run-file + tasks journeys (packaged) |
| **Node/TypeScript — debug (breakpoints/variables/stepping)** | **VERIFIED** | inspector-adapter journeys (packaged) |
| **Python — run** | **VERIFIED** | tasks/python journeys (packaged) |
| **Python — debug (debugpy)** | **VERIFIED** | python-debug/attach journeys (packaged) |
| **.NET — SDK/global.json readiness** | **VERIFIED** | runtime-vs-SDK distinction honest (W-SDK journeys); runtime 9.0.7 present, no SDK |
| .NET — build/run/tests | **BLOCKED** | no .NET SDK (Stage 2) |
| .NET — managed debugging | **BLOCKED** | no NetCoreDbg/vsdbg (Stage 2) |
| Android — project metadata + honest refusals | **VERIFIED** | X-PROJECT/X-SAFE journeys (packaged) |
| Android — Gradle build/APK | **BLOCKED** | no JDK/SDK/Gradle (Stage 3) |
| Android — ADB device/emulator boot | **BLOCKED** | no ADB/emulator/image/AVD (Stage 4) |
| Android — APK install/launch/logs | **BLOCKED** | no device (Stage 4) |
| Flutter/Dart — project recognition + consent gates | **VERIFIED** | Y-PROJECT/Y-DART journeys (packaged) |
| Flutter — Dart LSP / run / debug / Hot Reload / tests | **BLOCKED** | no Flutter/Dart SDK (Stage 5) |

## Scope statement

**Verified workflows on this machine:** C++ build/run/test (real MSVC), Node and Python run/debug,
plus the core IDE, AI coding cycle and extension platform. **Not verified (BLOCKED):** C++ native
debugging and clangd, .NET compilation/debugging, all Android runtime, all Flutter runtime.

Milestones stay honest: M10 (virtual Android device), VAVD-M5, M11 (Android debugging — needs POC
implementation, not just an SDK) and Flutter M12 remain incomplete until their genuine criteria pass.
No "All Languages Fully Supported" label is issued.
