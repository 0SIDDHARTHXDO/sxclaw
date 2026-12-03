# Session T — acceptance matrix

Date: 2026-11-04. Evidence levels are deliberately separate: **protocol/metadata**, **real installed
compiler/runtime**, and **blocked external native debugger/language server**. No fixture is described
as real LLDB/GDB/clangd acceptance. Final whole-suite results are in `SESSION_T_FINAL_REPORT.md` and
`session-t-evidence/final-gates.json`. **Final complete run passed: typecheck/build exit0;5,561 unit
passed +6 skipped;156 Electron passed +6 skipped;23/23 visual;redaction4/4.** Calibration remains
INSUFFICIENT-EVIDENCE19/60. Native debugging and clangd semantics are still blocked, not accepted.

## Native debugger readiness

| ID | Result / exact evidence |
|---|---|
| T-DBG-01 | Implemented/tested missing-adapter refusal in `native-readiness.test.ts`, existing native launch profile/refusal Electron journeys. Debug disabled without a compatible installed adapter. |
| T-DBG-02 | Invalid/missing/non-executable/foreign architecture paths rejected in `native-adapter-probe.test.ts`; native target validator unchanged in purpose. |
| T-DBG-03 | Identity banner/help/architecture, canonical stat and scoped selection tested with labelled structural/protocol fixtures. Actual LLDB/GDB identity remains blocked because absent. |
| T-DBG-04 | GDB14 banner without functioning Python/DAP interpreter refused; CLI/non-DAP/malformed/unanswered streams fail bounded initialize. Scripted tests, not genuine GDB. |
| T-DBG-05 | Actual MSVC Debug EXE/PDB identity matching retained in `native-debug-validation.test.ts` and professional-projects UI readiness assertions. |
| T-DBG-06 | Mismatched PDB GUID/age refused by retained native-artifact tests, including actual MSVC mutations. |
| T-DBG-07 | PE/adapter architecture guards retained and extended; structural tests do not prove all platforms/ABIs. |
| T-DBG-08 | Managed failed preLaunchTask never starts native DAP; failed active CMake builds block stale output. Existing native launch profile E2E plus real compiler failure. |
| T-DBG-09 | Six-level pure policy tests; current readiness producer hardcodes runtime evidence false. Presence, transport and PDB match never promote Runtime Verified. |
| T-DBG-10 | **BLOCKED**: no real native adapter. Source breakpoint, stack, locals=42, step, continue and owned cleanup are not claimed. Gated test corrected to inspect total only after stepping past initialization. |

### Protocol/lifecycle coverage

`dap-client.test.ts`: UTF-8 byte framing, malformed/oversized frames, early initialized latch, bounded
requests, send failures, close settlement, configuration rejection and bounded idempotent disposal.
`stdio-dap.test.ts`: real OS pipes with a scripted Node peer, raw fragmented Unicode, draining before
close, unavailable sends and owned child cleanup. Neither is a native debugger.
`native-dap-handshake.test.ts`: deferred/early/late initialized, launch rejection without initialized,
configurationDone refusal, owner change and unanswered launch. Actual debugpy was rerun after its
launch-before-configuration dependency surfaced; Node/debugpy results are separately genuine.

## C++ compilation metadata and optional clangd

| ID | Result / exact evidence |
|---|---|
| T-LSP-01 | Actual installed MSVC/Ninja configure output read by 106-case database suite; professional-projects E2E asserts ready DB after configure/build. |
| T-LSP-02 | Canonical source/directory/output identity, exact command/argv, symlink/junction/device refusal, malformed/oversized/partial data and entry uniqueness tested. |
| T-LSP-03 | Selected Debug/Release directories and nearest project control lookup; no wrong-configuration fallback. Fingerprints, watchers, immutable validated snapshots and lifecycle tests cover refresh. |
| T-LSP-04 | Workspace-confined readers and owner-local IdeService sessions; cross-workspace source refused, late configuration rejected after workspace change. |
| T-LSP-05 | Missing selected clangd remains not installed, with DB readiness shown separately. No fake completion/diagnostic engine. |
| T-LSP-06 | Optional existing clangd selection validates expected executable/name, architecture and version. Labelled fake-probe tests prove contract/refusal; no installed genuine clangd was validated here. |
| T-LSP-07 | **BLOCKED**: no real clangd. Completion, hover, definition, references, rename and semantic diagnostics need actual project acceptance; LSP transport connection alone is not enough. |

The selected database reader caps 8 MiB, 5,000 entries, retained strings/arguments and File API reference
fan-out. It retains exact argv/commands; no shell splitting or imaginary Clang arguments. A false
positive on a `-config` substring inside a source filename was fixed to recognize option boundaries;
all deny-scan tests stayed enabled. Response files, plugins, VFS overlays and indirect compiler
configuration refuse. clangd receives an owned snapshot of validated entries with canonical metadata
paths, disabled workspace config and no query-driver. Snapshots are removed with their owning sessions.
Metadata freshness is not complete CMake dependency evaluation. Headers without exact entries remain
no-matching-entry; Visual Studio generators are not presented as Ninja-equivalent.

## Project/Solution Explorer

| ID | Result / exact evidence |
|---|---|
| T-PROJ-01 | Actual SLN/SLNX project hierarchy shown; existing 58 parser tests and source-navigation E2E retained. |
| T-PROJ-02 | Real CMake File API targets, configuration/type/artifact/sources and dependencies displayed after configure. |
| T-PROJ-03 | Real source opens in Monaco, copy/reveal controls use bounded path authority, active target persists through existing preferences. Reveal rejects an outside path. |
| T-PROJ-04 | Pure persistence tests plus Electron nested collapse/reload test. Open and closed states persist; selection/filter survive reload. Scroll stored/restored where feasible; no broad scroll-layout certification claimed. |
| T-PROJ-05 | Composite IDs include solution/project/target/configuration, not labels. Electron two identical App labels remain independent. |
| T-PROJ-06 | Memoized discovered-tree filtering keeps parent paths; real two/Main.cs result opens exact content and excludes unrelated source. Filter-time expansion does not overwrite stored collapse. |
| T-PROJ-07 | Malformed/unsupported XML/SLN subset rejected without MSBuild/CMake/Gradle invocation or restore. UI fixture produces zero tasks and no obj directory. |
| T-PROJ-08 | Pure 10,000-node filter correctness plus 1,000-file real metadata UI fixture; at most 600 file rows rendered. This is bounded behavior, not a universal performance percentile claim. |

## Native compilation and build workflow

T-CMAKE-01..07 are covered by the retained real MSVC/Ninja File API test and
`professional-projects.spec.ts`: Debug/Release compile, deterministic stdout, genuine CTest,
persisted generator/configuration/kit/target, intentional compiler error, and post-task model/readiness
refresh. The latest original selected-toolchain tests remain prerequisite-gated exactly as before;
a delegated opt-in-only modification was rejected/restored before final gates. No tests were skipped
to obtain green results. A successful compile is not debugger or C++ semantic acceptance.

## Window ownership

- **T-WIN-01/02:** `native-multi-window.spec.ts` and `development-ownership.spec.ts` use actual windows;
  native build A closes while B's real Node debugger remains alive. Existing broader multi-window
  editor/provider/extension isolation journeys retained.
- **T-WIN-03:** deterministic old scripted-LSP shutdown plus new real Node debugger regression;
  both ownership sets detach before await. Historical Q PID-reuse diagnosis remains unproven.
- **T-WIN-04:** main owner-bound environment/config callbacks, LSP generation/fingerprint guards,
  session detachment, watchers and renderer late-reply checks; scripted lifecycle tests. No genuine
  multi-window clangd process evidence is possible without clangd.

## Regression and quality

T-REG-01/02: genuine Node/debugpy launch, variables, stepping/continue, attach/detach/restart plus full
Electron debugger journeys. T-REG-03..06: existing extension views/webviews, inline AI previews/hunk
approval/source bytes, custom provider routing in the full Electron suite. Local scripted providers
prove client routing/streaming, not third-party hosted service acceptance. T-REG-07: existing 23-view
visual comparator against unchanged approved baseline; final result in the report.

Starting full Electron: 152 passed / 2 failed / 6 skipped. The failures sampled typing before Monaco's
rendered marker, whose complete text appears in both failure PNGs. Post-input waits retain original
keydown timestamps and existing latency limits; no CPU-contention or product speedup claim is made.
New screenshots are archived in `session-t-evidence`, without overwriting Session S evidence.

The first full T final-gate attempt also failed AI-stream fixture setup before chat/typing. The
15.521-second setup strongly suggests the 15-second model verification deadline, but the old boolean
fixture discarded the exact IPC stage/error, so timeout cause is not claimed proven. The local fixture
now answers the exact 8-token verification prompt immediately through real SSE and completion, while
the measured 100-chunk/60-ms chat stream is unchanged. All create/update/verify/select results are
checked with safe stage/error metadata. No production timeout or performance threshold was relaxed.

The same full attempt exposed a real restored-editor defect after adding a screenshot content gate:
`restoreUiState` repopulated tab paths but never file contents. The store now hydrates all restored tabs
in bounded batches without changing saved active selection/MRU, guarded against workspace changes.
Electron coverage checks both active and inactive restored source content; it does not hide the defect
by calling Open File again. Immediate tab activation/open persistence and a pagehide layout flush avoid
losing the last selection inside the old 200-ms debounce. Scroll persistence is explicitly checked across reload.

## Explicitly not accepted

No native runtime debug or semantic clangd acceptance; no .NET SDK/NetCoreDbg, Android/AVD/image or
Flutter runtime approval/installation. M10, VAVD-M5 and Flutter M12 remain incomplete. No full evaluated
SLNX/MSBuild parity, query-driver configuration UI, native attach/remote endpoint, hard OS sandbox,
universal platform compatibility or WCAG certification. No commits, pushes, signing, releases or deployment.
