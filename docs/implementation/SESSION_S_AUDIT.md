# Session S — audit, dependency map and native debugger inventory

Date: 2026-11-04. Original attached directive: `SESSION_S_DIRECTIVE.md`.

## Starting verification

R source typecheck, 5,158 unit tests (+6 skips) and production build pass. Starting S full Electron
run: **149 passed, 1 failed, 6 skipped (18.6m)**. Failure: environment-install E10 expected two
available install actions within 15 s. This run is not a clean S baseline; final regression required.

## Dependency map

- Existing settings repository → EnvironmentService → ToolchainSelections → exact selected executables
  and child env plan → CodeTaskService admission snapshot → real MSVC/CMake/CTest execution.
- Project preferences (existing settings table) → CMake generator/configuration/kit/target → configure
  request writes bounded File API query → actual CMake codemodel reply → target/source/artifact model.
- Project-aware tree uses existing CodeExplorer/openFile/codefs actions; no new filesystem engine.
- Native launch profile → existing managed preLaunchTask → target validation/adapter compatibility →
  IdeService + DapClient + existing DAP controls. Missing adapters refuse before pretending success.
- Solution metadata parsing is read-only; no MSBuild evaluation or NuGet restore during browsing.
- Android/Flutter provisioning remains dependent on official installed SDK/JDK/device; no downloads.

## Bounded native debugger/LSP search

No `lldb-dap.exe`, `lldb-vscode.exe`, `lldb.exe`, `gdb.exe`, `clangd.exe`, or `netcoredbg.exe` was found
in inspected PATH, selected conventional tool roots, or documented installation directories. This is
not an assertion that no such binary exists anywhere on the disk.

Inspected: process + persisted user/machine PATH; Program Files LLVM/bin (both arch roots absent);
VS BuildTools `VC/Tools/Llvm/{bin,x64/bin,ARM64/bin}` (contains clang-format/clang-tidy only); Community
LLVM roots (absent); conventional C:/msys64, msys32, tools/msys64, MinGW/mingw32/mingw64 and Git bins;
per-user LLVM/Scoop/Chocolatey/.dotnet tools/VS Code extension locations. No full-disk recursion.
No allowlisted native debugger path in VS Code settings; workspace .vscode settings/launch absent.
No app secrets or arbitrary databases read. No appropriate candidate existed for version invocation.

## Proprietary Visual Studio metadata (not invoked or copied)

Installed VS metadata: 17.14.37614.0.

| Component | Product version | PE architecture |
|---|---|---|
| BuildTools/Common7/IDE/Remote Debugger/x64/msvsmon.exe | 17.14.20325.5805 | x64 |
| BuildTools/Common7/IDE/Remote Debugger/x86/msvsmon.exe | 17.14.20325.5805 | x86 |
| BuildTools/Common7/IDE/vsdebugeng.dll | 17.14.20325.2 | x86 |
| BuildTools/Common7/IDE/Remote Debugger/x64/vsdebugeng.dll | 17.14.20325.2 | x64 |

These are not proven standalone DAP adapters. No proprietary debugger extraction, invocation or
redistribution was attempted. Installed license references: BuildTools
https://go.microsoft.com/fwlink/?LinkId=2179911 and Community
https://go.microsoft.com/fwlink/?LinkId=2179811 (from local installation catalogs).

## Compatibility and licensing boundary

LLVM/LLDB/clangd upstream license: Apache-2.0 with LLVM exceptions
(https://github.com/llvm/llvm-project/blob/main/LICENSE.TXT). GDB: GPLv3-or-later
(https://www.gnu.org/software/gdb/). NetCoreDbg: MIT plus dependency notices
(https://github.com/Samsung/netcoredbg/blob/master/LICENSE), managed .NET only.

No native DAP session, breakpoint, variable or step occurred. Native debugging remains
**ENVIRONMENT-BLOCKED** until a compatible legally usable adapter is explicitly installed/selected
and proves real MSVC/PDB acceptance. Existing compilation/run remains intact.
