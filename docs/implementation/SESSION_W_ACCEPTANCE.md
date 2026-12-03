# Session W — acceptance matrix (2026-11-05)

Status vocabulary: **PASS** = executed on this tree; **PASS-REGRESSION** = existing real test retained
and green in the final suite; **BLOCKED** = external SDK/debugger/LSP absent; **NOT CLAIMED** = outside
the supported subset.

## SDK and project models

| ID | Status | Evidence |
|---|---|---|
| W-SDK-01 | **PASS** | `dotnet-sdk.test.ts` runtime-only state has `buildReady=false`; real-app `session-w-dotnet.spec.ts` shows runtime-only and a disabled Build/Restore |
| W-SDK-02 | **PASS-REGRESSION** | existing toolchain selection validates an absolute `dotnet` executable and records runtime-only as `partial`; no install |
| W-SDK-03 | **PASS** | `global.json` lookup from project to workspace root; exact/patch/feature/minor/major/latest*/disable/prerelease unit cases; E2E requested `9.0.100` with rollForward `latestFeature` |
| W-SDK-04 | **PASS** | unit `global-json-sdk-missing`, malformed JSON, invalid version, missing launcher; build refusal uses `E-DOTNET-SDK-STATE` |
| W-SDK-05 | **PASS** | two real windows resolve independent `global.json` requests (9.0.100 vs 8.0.400); existing per-workspace toolchain persistence |
| W-PROJ-01 | **PASS** | `solution-model.test.ts` 58 tests; real SLN/SLNX/CSProj metadata; Session W E2E |
| W-PROJ-02 | **PASS** | project references preserved and shown; no evaluation |
| W-PROJ-03 | **PASS** | multi-target frameworks retained; framework-scoped artifact resolution test |
| W-PROJ-04 | **PASS** | conditions/imports/Choose/central package versions are explicitly noted as unevaluated; no evaluated graph claimed |
| W-PROJ-05 | **PASS** | `solution-model.test.ts` mocks every child-process API and asserts no execution; bounded passive reads only |
| W-PROJ-06 | **PASS** | existing nested expansion/filter/scroll tests plus new package/framework/test nodes; E2E tree navigation |

## Real .NET execution

| ID | Status | Evidence / blocker |
|---|---|---|
| W-BUILD-01 | **BLOCKED** | no .NET SDK; no compile was attempted or claimed. Command planning/unit tests pass |
| W-BUILD-02 | **BLOCKED** | configuration/framework are planned, but no SDK to execute |
| W-BUILD-03 | **BLOCKED** | no Roslyn/MSBuild diagnostics possible; the existing legacy `csc` route is separate |
| W-BUILD-04 | **PASS (planning)** | failed-build/stale-artifact refusal and SDK/restore preflight; real build failure not available |
| W-RUN-01/02 | **BLOCKED** | no SDK-built executable; no fabricated stdout/exit code |
| W-RUN-03 | **PASS (planning/regression)** | existing managed cancellation/tree-kill tests; .NET artifact/staleness/framework tests |
| W-TEST-01/02/03 | **BLOCKED** | no SDK/test runner; static test-project detection only. No result is invented |
| NuGet safety | **PASS (static)** | assets/lock/config state, remote/local source counts without values; Build/Test refuse without assets; explicit warned Restore only |

## Managed debugging

| ID | Status | Evidence / blocker |
|---|---|---|
| W-DAP-01 | **PASS-REGRESSION** | missing NetCoreDbg reports adapter blocker; E2E |
| W-DAP-02 | **PASS-REGRESSION** | selected path/allowlist validation; invalid executable refused |
| W-DAP-03 | **PASS** | launch input validation plus per-project SDK/`global.json` and assets preflight |
| W-DAP-04/05 | **BLOCKED** | no NetCoreDbg/SDK; no breakpoint/stack/locals/step claim |
| W-DAP-06 | **PASS-REGRESSION** | adapter/debuggee ownership, cleanup and no-stop launch tests retained |

## C# language intelligence

No Roslyn/OmniSharp/csharp-ls server exists. Syntax highlighting remains; completion/definition/
diagnostics are **BLOCKED**. The readiness surface names the missing server; no fabricated completion
or navigation exists.

## Multi-window

| ID | Status | Evidence |
|---|---|---|
| W-WIN-01 | **PASS** | real two-window Session W E2E; independent `global.json` |
| W-WIN-02/03 | **PASS-REGRESSION** | existing C++/Node/debug ownership and close isolation |
| W-WIN-04 | **PASS-REGRESSION** | old-workspace callbacks/generations retained; full suite |

## Existing regression

W-REG-01..10 were run by the complete final gates (MSVC/CMake/CTest, Node/Python debug, native readiness,
extension surfaces, inline AI hunk approval, model routing, editor restoration, visual comparison).
Final: **5,610 unit passed +6 skipped**; **166 Electron passed, 0 failed, 8 skipped** (174 total);
visual **23/23**, max 0.004866, baseline unchanged; redaction 108 files/36,164,390 B/4 canaries;
calibration 19/60; PRD 115/30. Exact record: `session-w-evidence/final-gates.json`.

## Explicit NOT CLAIMED

- A full Visual Studio/MSBuild evaluated project graph.
- Real .NET SDK compilation, run, test or managed debugging on this host.
- Real C# LSP semantic features.
- NuGet restore has not been run and no feed was contacted.
- Full WCAG or universal platform certification.
