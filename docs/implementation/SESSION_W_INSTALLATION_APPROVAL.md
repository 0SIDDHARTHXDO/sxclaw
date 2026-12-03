# Session W — external .NET toolchain approval plan

**Status: NOT AUTHORIZED, NOT DOWNLOADED, NOT INSTALLED.** This plan records the smallest official
prerequisites for genuine C# build/run/test/debug acceptance. Nothing in this document authorizes a
download, licence acceptance, PATH change or installer execution.

## Verified host

- Windows 10 x64.
- `C:\Program Files\dotnet\dotnet.exe` present.
- `.NET runtime 9.0.7` (`Microsoft.NETCore.App` and `Microsoft.WindowsDesktop.App`).
- **No SDK** (`dotnet --list-sdks` empty).
- No `msbuild`, `netcoredbg`, `vsdbg`, `OmniSharp`, `csharp-ls`, `roslyn-ls` or `csc` on PATH.
- No .NET 9 SDK in known locations. The existing `csc.exe` .NET Framework path is a separate legacy
  compilation route and is not .NET SDK acceptance.

## Smallest official build/test prerequisite

| Item | Candidate |
|---|---|
| Product | .NET SDK 9.0.320 (official .NET download page, listed 2026-10-25 with .NET 9.0.22 security patch) |
| Download package | Official Windows x64 **binaries ZIP** (`sdk-9.0.320-windows-x64-binaries-zip`) |
| Source | `https://dotnet.microsoft.com/en-us/download/dotnet/9.0` |
| License | MIT for .NET |
| Install model | Extract to a user-selected directory; no administrator install and no PATH change required |
| Size | The download page did not expose a verified byte size; confirm before download |
| Compatibility | Includes .NET 9 runtime/ASP.NET/Desktop runtime 9.0.22; x64 Windows |

**Feature-band warning:** an SDK `9.0.320` belongs to the `9.0.3xx` feature band. A project with
`global.json` asking for `9.0.100` under the default `patch` policy is **not** satisfied by 9.0.320.
SXCLAW correctly refuses it. The user must either install a matching feature-band SDK or explicitly
change the project's `global.json` policy; SXCLAW will not rewrite it.

After authorization, select the extracted `dotnet.exe` in Environment (workspace or user scope). The
existing resolver validates the executable, reads `--list-sdks`, and reports the resolved version.

## Smallest official managed-debugger prerequisite

| Item | Candidate |
|---|---|
| Product | NetCoreDbg |
| Official source | `https://github.com/Samsung/netcoredbg/releases` |
| Version | `3.2.0-1092`, published 2026-06-25 |
| Windows asset | `netcoredbg-win64.zip`, **3,524,161 bytes** |
| SHA-256 | `3c410a45fa502415203a94fcb88654af65bf8e3dac158a5527a722e7a6b9274a` |
| License | MIT (upstream project; confirm the package LICENSE before acceptance) |
| Transport | DAP over loopback TCP with `--server=<port> --interpreter=vscode`, already implemented |
| Install model | Extract to a user-selected directory and select `netcoredbg.exe` in Environment; no PATH change required |

The existing DAP path validates the adapter, scopes launch ownership to the window, resolves a fresh
Debug assembly/PDB, refuses failed builds and logpoints, and cleans up the adapter/debuggee. Runtime
acceptance only becomes possible after this binary exists.

## Optional C# language intelligence

No C# language server is installed. For actual completion/definition/diagnostics, the user would need
to authorize a compatible Roslyn-based language server or another legitimate LSP installation and
select it in Environment. This is optional for build/run/test/debug and is not downloaded or bundled.
Syntax highlighting remains available without it.

## Acceptance that becomes possible after explicit authorization

1. Open a real SDK-style C# solution/project with a compatible `global.json`.
2. Build Debug/Release through the existing managed runner with no implicit restore.
3. Restore explicitly with user consent if assets are absent, then build.
4. Run the compiled assembly and verify stdout/exit code/cancellation.
5. Run real `dotnet test` for a declared test project and verify per-test results.
6. Launch NetCoreDbg, hit a source breakpoint, inspect a known local and stack, step/continue, stop,
   and verify adapter/debuggee cleanup.
7. If an authorized C# LSP exists, verify completion, definition and diagnostics through the existing
   LSP service.

Until then, W-BUILD-01, W-RUN-01, W-TEST-01 and W-DAP-04/05 remain **environment-blocked**, not
passed. Static project metadata, command planning and readiness tests do not substitute for runtime
acceptance.
