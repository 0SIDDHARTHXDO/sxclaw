# Session V — acceptance matrix (2026-11-05)

Status vocabulary: **PASS** = executed on this tree with real tooling; **PASS-REGRESSION** = existing
real test retained and passed in the final suite; **BLOCKED** = external binary/credential absent;
**NOT CLAIMED** = deliberately outside this session's verified surface.

## Native debugging

| ID | Status | Evidence / reason |
|---|---|---|
| V-DBG-01 | PASS-REGRESSION | `native-readiness.test.ts`, `native-debug.test.ts`; status reports no compatible adapter, never a fake ready state |
| V-DBG-02 | PASS-REGRESSION | `native-adapter-probe.test.ts`, `native-debug-validation.test.ts`; identity/transport mismatch refuses |
| V-DBG-03 | PASS-REGRESSION | adapter/target PE architecture checks in `native-adapter-probe.test.ts`, `native-debug-validation.test.ts` |
| V-DBG-04 | PASS-REGRESSION | matching EXE/PDB preflight remains static-only: `native-debug*.test.ts` |
| V-DBG-05 | PASS-REGRESSION | recent failed build refuses Debug launch (`native-debug`, E2E debug journeys) |
| V-DBG-06 | **BLOCKED** | no compatible `lldb-dap`/GDB on the machine; `ide-service.real-native.test.ts` remains skipped. No mocked DAP events are acceptance |
| V-DBG-07 | PASS-REGRESSION | window/workspace/session ownership tests, `native-multi-window.spec.ts`, `development-ownership.spec.ts` |
| V-DBG-08 | PASS | UI/service never promotes static compatibility to runtime verified; bounded toolchain inventory contains no adapter |

## C++ semantic intelligence

| ID | Status | Evidence / reason |
|---|---|---|
| V-LSP-01 | PASS-REGRESSION | `compilation-database.test.ts`, `cpp-intelligence.test.ts`; preset-resolved compile DB is selected |
| V-LSP-02 | PASS-REGRESSION | preference/preset change invalidates clangd configuration; real DB mapping tests |
| V-LSP-03 | PASS-REGRESSION | per-window/per-project LSP session tests in `ide-service*.test.ts` |
| V-LSP-04 | PASS | `cpp-intelligence.test.ts` and `session-u-presets.spec.ts` readiness: no clangd → `not-installed`, not “connected” |
| V-LSP-05 | **BLOCKED** | no real `clangd`; completion/definition/diagnostics against MSVC compile commands not run |
| V-LSP-06 | PASS-REGRESSION | LSP exit/replacement isolation tests in `ide-service.test.ts` / ownership suites |

## CTest (new)

| ID | Status | Evidence |
|---|---|---|
| V-TEST-01 | **PASS** | real CTest JSON discovery in `session-v-ctest.spec.ts`; 3 tests found from a configured MSVC/Ninja project |
| V-TEST-02 | **PASS** | real passing test (`alpha.pass`) executes and reports passed |
| V-TEST-03 | **PASS** | real failing test (`beta.fail`) runs and is marked failed; output identifies it |
| V-TEST-04 | **PASS** | labels `fast/slow/smoke`, disabled metadata and numeric identities preserved; duplicate-name parser test |
| V-TEST-05 | **PASS** | Run Selected uses exact `-I 1,1`; only `alpha.pass` executes, others `not-run` |
| V-TEST-06 | **PASS** | Rerun Failed executes only `beta.fail` (`1/1`) |
| V-TEST-07 | **PASS** | real 30 s test cancelled through managed runner; no running task remains |
| V-TEST-08 | **PASS** | JUnit output attributed to the correct test; per-test expandable output |
| V-TEST-09 | **PASS** | workspace switch cancels/detaches old run and cannot create a new-workspace row (unit test); UI reload guarded by workspace path/generation |
| V-TEST-10 | **PASS** | second window has independent empty CTest state before/after the first window's run |

## CMake workflows

| ID | Status | Evidence |
|---|---|---|
| V-CMAKE-01/02 | **PASS-REGRESSION** | `cmake-presets.real.test.ts` Debug and Release configure/build/run; full unit suite |
| V-CMAKE-03 | **PASS** | CTest E2E builds and runs the real `answer.exe` tests; Session U preset E2E prints expected stdout |
| V-CMAKE-04 | **PASS-REGRESSION** | File API target/artifact tests and Session U preset E2E |
| V-CMAKE-05 | **PASS-REGRESSION** | preset/compiler-kit conflict refusal unit + Session U E2E |
| V-CMAKE-06 | **PASS** | CTest reads the preset-resolved `build/dev`; stale configuration/tests refused before execution |

## Editor and project

| ID | Status | Evidence |
|---|---|---|
| V-EDIT-01/02 | **PASS-REGRESSION** | `session-u-editor-restore.spec.ts` 30 tabs, active/pins/cursor/selection/scroll |
| V-EDIT-03 | **PASS-REGRESSION** | external conflict dialog/reload E2E |
| V-EDIT-04 | **PASS-REGRESSION** | stale workspace hydration unit tests |
| V-EDIT-05 | **PASS** | CTest E2E keeps `main.cpp` active while tests run; source navigation opens the recorded file; project hierarchy suite remains green |
| V-EDIT-06 | **PASS** | Modal Escape closes the command palette regardless of focus; accessibility spec passes in repeated combined runs |
| V-WORKSPACE-01 | **PASS** | Environment snapshot request generations prevent late `ensure`/`load` from replacing a newer Re-check; workspace-scoped event filtering; 2 unit regressions + repeated environment E2E |

## AI and extensions

| ID | Status | Evidence |
|---|---|---|
| V-AI-01/02 | **PASS-REGRESSION** | inline red/green, hunk/revision approval E2E in the full suite |
| V-AI-03/04 | **PASS-REGRESSION** | selected endpoint/model E2E; 100-chunk typing fixture |
| V-EXT-01/02/03 | **PASS-REGRESSION** | extension tree/permissions/webview suites in the full run |

## Process isolation

| ID | Status | Evidence |
|---|---|---|
| V-WIN-01 | **PASS** | CTest two-window test uses two genuine Electron windows |
| V-WIN-02/03 | **PASS-REGRESSION** | native-build/Node-debugger and window-disposal ownership suites |
| V-WIN-04 | **PASS-REGRESSION** | workspace-cleanup race regressions remain in the full suite |
| V-WIN + CTest | **PASS** | window B CTest state stays empty while window A runs/cancels CTest |

## Required command evidence

See `session-v-evidence/final-gates.json` and `final-verification.log` after the final run. The CTest
screenshot is `session-v-evidence/ctest-explorer.png`.

## Explicitly NOT claimed

- A real native breakpoint/stack/locals/step session (no adapter).
- Real clangd completion/definition/diagnostics (no server).
- .NET build/debug (runtime only, no SDK).
- Android/Flutter run/debug (tools absent).
- CTest live per-test streaming while CTest buffers piped stdout; the managed run state is the live
  process signal.
- Full WCAG certification or universal performance percentiles.
