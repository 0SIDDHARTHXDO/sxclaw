# Session V — external toolchain approval plan

**Status: NOT AUTHORIZED, NOT DOWNLOADED, NOT INSTALLED.** This document records the smallest
official additions that would unblock genuine native debugging and C++ semantic intelligence. It does
not authorise any download or license acceptance.

## 1. Current environment (verified 2026-11-05)

- Windows 10 x64 (10.0.19045).
- Visual Studio Build Tools 17.14.37614.0, MSVC 19.44.35228 x64.
- CMake/CTest 3.31.6-msvc6, Ninja 1.12.1 (Build Tools private installs).
- No `lldb-dap`, `lldb`, `gdb` or `clangd` on PATH or in bounded known locations.
- Build Tools `VC/Tools/Llvm/x64/bin` contains only `clang-format.exe` and `clang-tidy.exe`.
- .NET 9.0.7 runtime only, no SDK. Android/Flutter tools absent.

## 2. Smallest recommended official candidate

| Item | Value |
|---|---|
| Project | LLVM / Clang / LLDB |
| Official source | `https://github.com/llvm/llvm-project/releases` |
| Proposed release | **LLVM 20.1.8** (`llvmorg-20.1.8`, released 2025-07-09) |
| Why this release | Mature release branch, not the newest (23.1.5); same major generation as the verified CMake 3.31 toolchain is not required, but a stable branch reduces DAP/clangd protocol churn |
| Windows asset | `clang+llvm-20.1.8-x86_64-pc-windows-msvc.tar.xz` |
| Asset size | **939,541,912 bytes** (verified from the official GitHub release API) |
| Signature asset | `clang+llvm-20.1.8-x86_64-pc-windows-msvc.tar.xz.sig` (543 bytes) |
| Architecture | x86_64 Windows MSVC build |
| License | Apache License v2.0 WITH LLVM-exception |
| Installation model | Portable extraction to a user-writable directory; no administrator install and no PATH change required |
| Extracted disk requirement | **Not verified without downloading.** The full toolchain is substantially larger than the archive; confirm free space before extraction |

The official release cache enables `clang;lld;lldb;clang-tools-extra;polly;mlir;flang`, so LLDB and
clang-tools/clangd are part of the release build configuration. The package's exact file manifest was
**not** verified from release metadata, because that requires downloading the archive. That
verification remains a prerequisite:

1. Verify the published signature/checksum through LLVM's official release instructions.
2. Inspect the archive listing **before** extraction and select it only if both
   `bin/clangd.exe` and `bin/lldb-dap.exe` exist.
3. If only one exists, do not install the other from an unverified source; report the package gap and
   choose another official release after approval.

## 3. What becomes possible after explicit authorization

### LLDB-DAP

- Select the extracted `bin/lldb-dap.exe` in SXCLAW Environment as the `lldb-dap` executable.
- The existing identity/initialize DAP probe must pass; architecture and transport are checked.
- Rebuild the real CMake Debug fixture, then run the existing native launch workflow:
  source breakpoint, thread/stack, local variable, step over/into, continue, stop and cleanup.
- Matching EXE/PDB GUID+age remains only a preflight; it is not runtime acceptance.

### clangd

- Select the extracted `bin/clangd.exe` in Environment.
- Existing compile-command snapshot and no-workspace-config/no-query-driver policy stay in force.
- A new real acceptance test must prove diagnostics, completion and go-to-definition against a real
  MSVC compile command; startup alone is not semantic acceptance.

### Not covered

.NET SDK/NetCoreDbg, Android SDK/emulator/images/AVD and Flutter SDK remain separate authorizations.
This plan adds no proprietary debugger, no Visual Studio component extraction and no signing material.

## 4. Exact user decision required

To proceed, the user must explicitly authorize:

1. downloading **one** official LLVM 20.1.8 Windows archive (or another named official release),
2. verifying and extracting it to a user-selected local directory,
3. accepting the Apache-2.0 WITH LLVM-exception license, and
4. selecting the resulting `lldb-dap.exe` and/or `clangd.exe` in SXCLAW.

Until then, native debugging and clangd semantic intelligence remain **environment-blocked**, not
passed, and no mocked DAP/LSP events are treated as acceptance.
