# Session W — audit and source map (2026-11-05)

Original directive: `SESSION_W_DIRECTIVE.md` (preserved verbatim). Previous baseline:
`SESSION_V_FINAL_REPORT.md`, `SESSION_V_ACCEPTANCE.md`, `CTEST_EXPLORER.md`, `SESSION_HANDOFF.md`,
`RESUME_HERE.md`, `NEXT_SESSION_PROMPT.md`, `TOOLCHAIN_SELECTION.md`, `DEBUGGER_COMPATIBILITY_MATRIX.md`,
`language-capability-matrix.md`, `PRD_TRACEABILITY.md`, `TECHNICAL_RISK_REGISTER.md`, `TEST_EVIDENCE.md`,
`memory.txt`, ADR-029.

## 1. Actual environment

| Item | Observed |
|---|---|
| `dotnet` | `C:\Program Files\dotnet\dotnet.exe` |
| Host/runtime | 9.0.7 x64; `Microsoft.NETCore.App` + `Microsoft.WindowsDesktop.App` |
| SDKs | **none** (`dotnet --list-sdks` empty) |
| MSBuild | not on PATH |
| NetCoreDbg / vsdbg | not installed |
| Roslyn/OmniSharp/csharp-ls/roslyn-ls | not installed |
| `csc` | not on PATH (the legacy .NET Framework `csc.exe` path is a separate, already-verified route) |

Consequences: genuine SDK build/run/test/debug acceptance is **blocked**. Static metadata, command
planning and readiness remain independently testable.

## 2. Source-to-feature map

| Surface | Existing code | Session W change |
|---|---|---|
| .NET probe | `dotnet-debug.ts::probeDotnetEnvironment` + `parseSdkVersions` | keeps real `--version/--list-sdks/--list-runtimes`; adds parsed SDK installation paths |
| SDK/global.json | none | new `dotnet-sdk.ts`: bounded lookup from project dir to workspace root, version/rollForward/prerelease resolution, restore facts |
| Debug status | `dapDotnetStatus` / `DapDotnetStatus` | per-project `globalJsonPath`, requested/selected SDK, state/reason, build/run readiness |
| Project parsing | `parseDotnetProject` (TFMs/assembly/output) | new `dotnet-project.ts`: literal package/framework refs, Project SDK, test-project marker, notes |
| Solution model | `solution-model.ts` | stable solution-scoped id, project SDK, test marker, declared packages/framework refs |
| Solution Explorer | `CodeProjectHierarchy.tsx` | package/framework groups and test-project detail; no fake evaluated graph |
| Build/run | `development-workspace.ts`, `developmentAction` | SDK/global.json preflight; restore-required refusal; explicit restore; framework-scoped artifact; no implicit NuGet |
| Detected tasks | `code-task-service.ts` | `--no-restore` on build/test/run; test task only for declared test projects |
| NuGet | absent as a first-class state | `readDotnetRestoreState`: assets/lock/config counts (no URLs/credentials), no automatic restore |
| UI | `DevelopmentProjectsPanel`, `CodeDebugPanel` | per-project SDK reason, requested/selected version, runtime/adapter, disabled actions, explicit warned Restore |
| DAP | existing NetCoreDbg path | launch preflight uses resolved SDK/global.json and requires existing assets when build=true |
| Git | unborn master | audit + two scratch-file ignore rules; no staging/commit/prune |

## 3. Defects/gaps found before implementation

1. Existing readiness exposed only a flat `sdkVersions` list. There was no `global.json` lookup,
   requested-vs-selected SDK, roll-forward policy, or per-project incompatibility.
2. Build/test used `--no-restore` but did not distinguish missing restore assets; on a fresh project the
   failure came from `dotnet` after spawn instead of an explicit, safe preflight.
3. Detected `dotnet build/test/run` tasks could actually perform implicit restores (no `--no-restore`).
4. Detected `dotnet test` tasks existed for every C# project, not only declared test projects.
5. Project metadata did not expose test-project markers, package/framework references or stable
   solution-scoped identity in the Solution Explorer contract.
6. `.NET` model facts did not report the effective `global.json` request or restore/NuGet facts.
7. `.NET` Debug Launch readiness considered any installed SDK sufficient, ignoring the selected
   project's `global.json`.
8. Repository recovery risk: unborn `master`, 0 tracked files, about 12 GB `.git`, 11.03 GiB reported
   garbage temp objects, 105 ignored entries, an ignored `.env`, and ignored private PEMs. No commit or
   prune was authorized.

## 4. Boundaries preserved

No MSBuild targets/imports were evaluated in passive discovery. No NuGet restore, feed contact, SDK
download or debugger install was performed. Static XML remains static. The existing DAP/LSP/task/
extension/AI services were extended, not duplicated. The full Git state was preserved.
