# Session AC — toolchain capability matrix

**2026-11-06 · Verified against the actual machine. No hypothetical PASS values. "Runtime Verified"
means the named real-process acceptance ran and passed; nothing else.**

Receipts: `session-ac-evidence/toolchain-inventory.json` (corrected inventory; superseded PATH-only
probe retained), `session-ac-evidence/cpp-real-acceptance.json`,
`session-ac-evidence/packaged-cpp-toolchains.json` (14/14 via rc5 executable),
`final-ac/commands.json` (12/12 exits 0).

| Capability | Installed | Configured | Compatible | Runtime Verified | Blocker |
|---|---|---|---|---|---|
| MSVC compilation | **Actual** (VC tools 14.44.35207, cl/link) | **Actual** (user-selected BuildTools root; VS generator + Ninja presets) | **Actual** (x64, VS generator verified) | **Actual** — direct fixture configure/build Debug+Release/run/CTest; packaged R-ENV + S-CMAKE journeys | — |
| C++ executable run + CTest | Actual | Actual | Actual | **Actual** — `ac-native-answer=42`, ctest −C Debug/Release pass | — |
| C++ debugging (LLDB-DAP) | **Missing** | — | — | — | No `lldb-dap.exe`/`gdb.exe` on machine; staged plan Stage 1 |
| clangd LSP | **Missing** | — | — | — | Absent from PATH and VS trees; Stage 1 |
| .NET SDK build | **Missing** (runtime 9.0.7 only) | Readiness UI distinguishes runtime-vs-SDK (packaged W-SDK journeys) | — | — | `dotnet --list-sdks` empty; Stage 2 |
| .NET managed debugging | **Missing** (no NetCoreDbg/vsdbg) | — | — | — | Stage 2 |
| Android build (JDK/SDK/Gradle) | **Missing** | Readiness/refusal journeys (X-PROJECT/X-SAFE) pass honestly | — | — | Stage 3 |
| Android emulator/ADB/AVD | **Missing** | Consent-gated VAVD code exists; no devices/images | — | — | Stage 4; M10/VAVD-M5 remain incomplete |
| Flutter/Dart execution | **Missing** | Metadata/distinction journeys (Y-PROJECT/Y-DART) pass honestly | — | — | Stage 5; Flutter M12 incomplete |
| Flutter Hot Reload | **Missing** | — | — | — | Requires real running app; Stage 5 |
| Node.js run/debug | **Actual** (v24.20.0) | Actual | Actual | **Actual** — packaged debug/run-file/attach journeys | — |
| Python run/debug (debugpy) | **Actual** | Actual | Actual | **Actual** — packaged debug/attach journeys | — |
| Windows packaged app toolchains | **Actual** (rc5 executable) | Actual | Actual | **Actual** — 14/14 packaged toolchain journeys | — |

Compiler-version note: the toolchain directory is `VC/Tools/MSVC/14.44.35207`; the validated compiler
binary version reported by the readiness probe (and asserted in journeys) is **19.44** (cl.exe version).
Both refer to the same installed toolset.
