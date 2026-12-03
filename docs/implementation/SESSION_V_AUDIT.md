# Session V — audit and dependency map (2026-11-05)

**Directive:** [SESSION_V_DIRECTIVE.md](SESSION_V_DIRECTIVE.md) (preserved verbatim).
**Baseline read:** `SESSION_U_FINAL_REPORT.md`, `SESSION_U_ACCEPTANCE.md`, `SESSION_U_AUDIT.md`,
`CMAKE_PRESETS.md`, `EDITOR_SESSION_RESTORATION.md`, `DEBUGGER_COMPATIBILITY_MATRIX.md`,
`AI_CAPABILITY_MATRIX.md`, `EXTENSION_COMPATIBILITY_MATRIX.md`, `TOOLCHAIN_SELECTION.md`,
`PRD_TRACEABILITY.md`, `IMPLEMENTATION_ROADMAP.md`, `TECHNICAL_RISK_REGISTER.md`, `TEST_EVIDENCE.md`,
`SESSION_HANDOFF.md`, `RESUME_HERE.md`, `NEXT_SESSION_PROMPT.md` and ADR-028.

## 1. Source-to-feature map (actual)

| Surface | Existing implementation | Session V change |
|---|---|---|
| CMake presets | `cmake-presets.ts`, `development-workspace.ts`, `DevelopmentProjectsPanel.tsx` | preserved; CTest consumes the same resolved build directory/test preset |
| Managed task execution | `code-task-service.ts` | added optional completion `onStart`/`onOutput` hooks; same trust, env, queue, timeout, output bound and tree kill |
| Generic test suites | `test-discovery.ts`, `test-orchestrator.ts`, `CodeTestsPanel.tsx` | preserved; CTest suite row is superseded only when the real CTest Explorer is ready |
| CMake File API / compile DB | `cmake-file-api.ts`, `compilation-database.ts` | unchanged |
| CTest integration | one detected `cmake:test` task (`ctest --test-dir build`) | new real discovery/execution service and contracts |
| DAP / native debugger | `native-adapter-probe.ts`, `native-debug.ts`, `native-readiness.ts`, `stdio-dap.ts`, `ide-service.ts` | unchanged; no adapter found, runtime acceptance remains blocked |
| clangd / LSP | `cpp-intelligence.ts`, `compilation-database.ts`, `ide-service.ts` | unchanged; no clangd found, semantic acceptance remains blocked |
| Editor restoration | `code-store.ts`, `CodeEditorHost.tsx` | unchanged; CTest UI must not steal the active editor tab |
| Multi-window ownership | `WorkspaceServices` factory, `currentWindowScope`, per-window services | new per-window `CtestService`, disposed on window close and reset on workspace switch |
| Project/Solution Explorer | `solution-model.ts`, `CodeProjectHierarchy.tsx` | unchanged |

## 2. Defects/gaps found before implementation

1. CTest was executable only as one opaque generic suite (`ctest --test-dir build`). There was no
   test-case discovery, label/disabled metadata, source location, per-test output, selected-test
   execution, rerun-failed or per-test cancellation.
2. No shared contract or IPC existed for CTest identities; the renderer could not distinguish two
   similarly named tests or prove which test produced a failure.
3. No CTest-specific discovery budget, trust gate, stale-snapshot check, workspace-generation guard
   or per-window run state existed.
4. The installed CTest 3.31 supports JSON v1 discovery and JUnit output; this capability was unused.
5. No compatible `lldb-dap`, LLDB, GDB or `clangd` is installed. The Visual Studio LLVM directory
   contains `clang-format.exe` and `clang-tidy.exe` only. Native breakpoint and clangd semantic
   acceptance cannot be claimed.
6. `.NET` is runtime-only (9.0.7); no SDK is installed. Android/Flutter tools remain absent.
7. CTest stdout through a pipe is block-buffered by CTest. A slow test can remain `pending` in the UI
   until CTest flushes/exits; the managed run row is the truthful "process is alive" signal. The
   service does parse `Start N:` / status lines when they arrive, but this is not advertised as
   guaranteed per-test live streaming.

No speculative refactor was made. Existing DAP/LSP/build services were reused rather than duplicated.

### Defects exposed by the final regression

The complete Electron gate reproduced two real pre-existing UI races: Escape was handled only inside
the command-palette input (focus could leave the modal open), and startup environment `ensure`/`load`
could resolve after a newer user Re-check and replace a populated workspace snapshot with a global or
older one. Both were fixed with a modal-level Escape listener and monotonic snapshot request
generations plus workspace-scoped event filtering. `environmentStore.race.test.ts` covers the snapshot
ordering; the combined accessibility + environment E2E passed twice after the fixes. These changes are
part of the frozen final source, not a test-only workaround.

The visual gate then exposed a capture-timing issue: view 10 could be taken while the newly opened
multi-language workspace was still re-probing, hiding the readiness section. The capture now waits for
the settled readiness surface; the approved baseline was not replaced or approved. Current/approved
max changed ratio is 0.005747.

## 3. Targeted toolchain inventory (2026-11-05)

| Tool | Result |
|---|---|
| Visual Studio Build Tools | 17.14.37614.0 at `C:\Program Files (x86)\Microsoft Visual Studio\2022\BuildTools` |
| Visual Studio Community | 17.14.37614.0 at `C:\Program Files\Microsoft Visual Studio\2022\Community` |
| MSVC | 19.44.35228 for x64, toolset 14.44.35207 |
| CMake | 3.31.6-msvc6 (Build Tools private CMake, not on PATH) |
| CTest | 3.31.6-msvc6, JSON v1 and JUnit output verified |
| Ninja | 1.12.1 (Build Tools private Ninja) |
| LLDB-DAP / LLDB / GDB | **absent** on PATH and in bounded known locations |
| clangd | **absent**; Build Tools LLVM has only `clang-format`/`clang-tidy` |
| .NET | runtime 9.0.7; **no SDK** (`dotnet --info`: “No SDKs were found.”) |
| Android SDK / ADB / emulator | absent |
| Flutter / Dart | absent |

Targeted search only: composed PATH, `vswhere`, the two Visual Studio LLVM roots, `%ProgramFiles%\LLVM`,
`C:\LLVM`, MSYS/MinGW, Chocolatey and the user's VS Code extension directory. No whole-drive recursive
search, no download, no installation, no PATH or virtualization change.

## 4. Session V dependency decision

- **Native debugging acceptance:** blocked until an authorized compatible `lldb-dap` (or DAP-capable
  GDB 14+) is selected and the existing runtime gate passes. Static EXE/PDB identity remains static
  evidence only.
- **clangd semantic acceptance:** blocked until an authorized `clangd` is selected; the existing
  compile-command snapshot and no-query-driver configuration remain unchanged.
- **Independent scope:** real CTest discovery/execution, CTest UX, editor non-disturbance,
  workspace/window ownership, trust boundaries, regression and documentation.
