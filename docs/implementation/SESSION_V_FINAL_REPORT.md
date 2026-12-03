# Session V — final engineering report

**Status: COMPLETE for the independently feasible Session V scope. Native LLDB-DAP/GDB runtime
acceptance and genuine clangd semantic acceptance remain ENVIRONMENT-BLOCKED.**
No application source changed after the final gate run. No external software was downloaded, installed
or licensed.

## A. Executive summary

Session V turns CTest from one opaque managed task into a real C++ Test Explorer. The installed CTest
3.31.6 now supplies machine-readable test-case discovery and per-test JUnit results; SXCLAW provides
bounded metadata, a trust-gated main-process service, exact test-number selection, the existing managed
runner and a compact Tests-panel tree. Real pass/fail/disabled tests, labels, source navigation,
selected runs, rerun-failed and a real 30-second cancellation all passed against MSVC 19.44/Ninja.

Native debugging and clangd semantics were not fabricated. A targeted 2026-11-05 recheck found no
`lldb-dap`, LLDB, GDB or `clangd`. Those acceptance items remain blocked; the smallest official
approval candidate is documented without downloading it.

## B. Baseline audit

Session U's reported baseline was read and the actual tree inspected: bounded CMake presets, real
CMake/CTest execution, resolved build directories, editor restoration, AI streaming and multi-window
ownership are present. The Session V starting point had no CTest case discovery: CTest was one generic
suite task with no per-test identity, labels, source, output attribution or selected execution.

The current tree's final unit run is **447 files passed + 4 skipped, 5,594 tests passed + 6 skipped**
(152.96 s), up from Session U's 5,577 by 15 CTest tests and 2 environment-ordering regressions. Current
source-to-feature mapping and
the pre-implementation gaps are in `SESSION_V_AUDIT.md`.

## C. LLDB-DAP readiness

- **Absent.** No `lldb-dap`, `lldb` or `gdb` on PATH or in the bounded known locations.
- The Build Tools LLVM folder contains `clang-format.exe` and `clang-tidy.exe` only.
- The existing native readiness UI therefore reports the honest blocker and does not enable a real
  Debug session from an EXE/PDB preflight.
- V-DBG-06 remains **BLOCKED**. No breakpoint, stack, locals or stepping result is claimed.
- Approval candidate: LLVM 20.1.8 Windows x64 portable archive, 939,541,912 bytes, Apache-2.0 WITH
  LLVM-exception. Package contents must be verified before extraction/selection. See
  `SESSION_V_TOOLCHAIN_APPROVAL.md`.

## D. clangd readiness

- **Absent.** No `clangd` on PATH, in the Build Tools LLVM directory or in the bounded user locations.
- Existing exact compile-command snapshot, no-workspace-config and no-query-driver policy were not
  weakened.
- V-LSP-05 remains **BLOCKED**. Syntax highlighting is not semantic intelligence; no completion,
  definition or diagnostic result from a real C++ language server is claimed.

## E. C++ Test Explorer

Real discovery and execution:

- CTest JSON v1 (`--show-only=json-v1`) supplies test numbers, names, labels, `DISABLED`, timeout,
  configuration and in-workspace source/backtrace location.
- The service uses the saved configure/test presets and the resolved build directory. Without a test
  preset it uses an absolute, workspace-confined `--test-dir` and `-C <configuration>`.
- Run All, Run Selected and per-test Run use exact CTest `-I` numbers. Rerun Failed uses only the
  failed/timed-out case ids.
- CTest JUnit results map per-test status, duration and output. Disabled tests are `skipped` and never
  launched. A selected test CTest did not report is `not-run`, never `passed`.
- Cancellation stops the managed process tree and marks active/unstarted selected tests honestly.
- Before each run the service re-discovers and refuses a changed project/preset/build directory/
  configuration/count/id/name with `E-CTEST-STALE`.
- The renderer shows project/preset/generator/configuration/build directory, label counts, text/label
  filters, test source navigation, progress, last-run duration and expandable output.
- The old suite-level CTest row stays available if the real explorer is unavailable; it is hidden only
  when the explorer is ready, not removed.

Real acceptance: `tests/e2e/session-v-ctest.spec.ts`, 3 passed (within a final targeted 7-test CMake/
CTest run of 49.2 s), real MSVC/Ninja/CTest:

1. pass + fail + disabled discovery, labels, run-all, per-test failure output, rerun-failed and exact
   selected-test pass;
2. untrusted CMake workspace returns `E-CTEST-TRUST` with no task;
3. real 30-second test cancellation through the managed runner, no running task left, and an
   independent second window with no CTest state.

Unit evidence: `apps/desktop/src/main/ctest-service.test.ts`, 15 passed. Detailed semantics and limits:
`CTEST_EXPLORER.md`.

**Known limitation:** CTest block-buffers stdout when piped. A per-test `Start N:` line may not appear
until CTest flushes/exits; the managed run row is the reliable process-alive signal. No guaranteed
per-test live streaming is claimed.

## F. CMake integration

Session U's verified preset/kit/cache/build-directory behavior remains intact. The CTest E2E configures
and builds a real CMake project with MSVC through the app, uses `build/dev`, and discovers/tests from
the same resolved directory. `cmake-presets.real.test.ts` continues to prove Debug/Release
configure/build/run, CTest and a genuine compiler failure. Preset or configuration changes invalidate
the CTest snapshot rather than silently retargeting a run.

## G. Editor/project stability

The CTest E2E opens `main.cpp`, then opens the Tests panel, runs CTest and confirms the active editor
tab is still `main.cpp`; source navigation can then open the recorded `CMakeLists.txt` line. Session U's
30-tab content/order/pin/cursor/selection/scroll restoration, missing-file Retry, stale-workspace
rejection and external-conflict handling remain in the full regression. No CTest operation recreates
Monaco models or hijacks the active file.

The full-suite gate exposed two real pre-existing UI races, now fixed and covered:

- **Command palette Escape was input-scoped.** A focus race could leave the modal open. Escape is now a
  modal-level window listener while the palette is open; arrow/Enter/Tab remain input-scoped.
- **Environment snapshots could arrive out of order.** Background startup `ensure`/`load` could overwrite
  a newer user Re-check, briefly blanking the requirement table. Snapshot writes now use a monotonic
  request generation, and a global/other-workspace event cannot replace the current workspace snapshot.
  Two focus/ordering regressions are in `environmentStore.race.test.ts`.

Both were reproduced by repeated combined E2E runs (7/7 twice) after the fixes, then exercised by the
full suite.

## H. Multi-window

Each window owns one `CtestService`. Only one CTest run is active per window. The real two-window E2E
starts a CTest run/cancellation in window A and proves window B's CTest state remains empty. Window
close and workspace switch cancel/detach the owned run before late completion; a unit test proves a
late old-workspace result cannot create a row for the new workspace. Existing native-build/Node-
debugger close isolation remains in the full suite.

## I. Security

- CTest discovery and execution require workspace trust.
- Untrusted non-C++ workspaces return an empty CTest list rather than an unrelated trust banner;
  untrusted CMake projects return `E-CTEST-TRUST` and start nothing.
- The renderer sends only project + discovered test ids. Main constructs argv, resolution, build
  directory, environment and JUnit path.
- CTest resolves from the selected toolchain or composed PATH; discovery does not prefer a
  project-local `node_modules/.bin/ctest`.
- Execution uses the managed runner's confined cwd, sanitised env, queue, timeout, output caps and
  process-tree termination.
- Per-test/total output caps and build-profile secret redaction apply to JUnit/console output; the
  temporary JUnit file is outside the workspace and removed on every terminal path.
- Stale test numbers/configurations are refused before launch.
- CMake/CTest output is not treated as a shell string.

## J. Performance

Small, workload-specific observations (not benchmarks or population percentiles):

- Final unit suite: 5,594 tests in 152.96 s.
- Real CTest E2E: 3 tests pass; the final targeted CMake/CTest run (7 tests including Session U preset
  journeys) completed in 49.2 s, including app launches, configure/build and a 30-second test cancelled
  early.
- CTest discovery/run has a 45 s discovery budget; the explorer only mounts when the Tests panel is
  active. No per-keystroke CTest work was added.
- Final build: main 2,690,484 B, preload 589,596 B, entry 2,353,497 B, Code 1,474,292 B, Monaco
  7,666,972 B.

## K. Quality gates

| Gate | Final result |
|---|---|
| Typecheck | Exit 0 |
| Build | Exit 0; main 2,690,484 B, preload 589,596 B, entry 2,353,497 B, Code 1,474,292 B, Monaco 7,666,972 B |
| Unit | **447 files passed + 4 skipped**, **5,594 passed + 6 skipped**, 152.96 s |
| CTest E2E | **3/3 passed**; targeted CMake/CTest run 7/7 in 49.2 s |
| Full Electron | **166 passed, 0 failed, 6 skipped**, 172 total; **18.9 m**, no retries |
| Visual | **23/23**, max changed ratio **0.005747**, approved baseline unchanged (no approval) |
| Redaction | **108 files / 36,126,477 bytes / 4 canaries**, zero matches |
| Calibration | Exit 0, **INSUFFICIENT-EVIDENCE 19/60**, gates not earned |
| PRD structure | Exit 0, **115 groups / 30 backlog**, not feature acceptance |

Earlier complete Electron attempts are retained, not hidden. The first failed the `environment-install`
E10 test under load and passed 1/1 in isolation. A later attempt failed the accessibility palette
Escape and E9.1/E10 environment tests; both causes were real UI races (modal Escape depended on input
focus; a late background environment probe could overwrite a newer Re-check). They were fixed with a
modal-level Escape listener and monotonic snapshot generations plus workspace-scoped event filtering,
then passed repeated combined E2E runs. The visual capture also now waits for the settled readiness
surface. The final full run is clean, and no test assertion, timeout or visual baseline was weakened or
approved. Failed logs are in `session-v-evidence/`.

## L. Changed files

**New main/service/contracts**

- `apps/desktop/src/main/ctest-service.ts` — plan, bounded JSON/JUnit/console parsers, service,
  stale/config checks, cancellation, workspace reset.
- `apps/desktop/src/main/ctest-service.test.ts` — 15 unit tests.
- `packages/shared-contracts/src/ctest.ts` — bounded discovery/run/case contracts.
- `tests/e2e/session-v-ctest.spec.ts` — 3 real CTest E2E tests.
- `tests/e2e/visual-baseline.spec.ts` — waits for the multi-language readiness surface to settle before
  capture; the approved baseline itself was not changed.

**Modified application**

- `apps/desktop/src/main/code-task-service.ts` — optional development-run start/output hooks.
- `apps/desktop/src/main/android-process.ts` — optional cwd for bounded tool spawning.
- `apps/desktop/src/main/index.ts` — trust-gated CTest IPC, per-window service, disposal.
- `apps/desktop/src/preload/index.ts` — typed CTest API/event.
- `packages/shared-contracts/src/index.ts` — CTest exports, channels, DesktopApi.
- `apps/renderer/src/code/CtestExplorer.tsx` — C++ Test Explorer.
- `apps/renderer/src/code/CodeTestsPanel.tsx` — integration, visible-only Run All + legacy fallback.
- `apps/renderer/src/code/CodeCommandPalette.tsx` — modal-level Escape robustness.
- `apps/renderer/src/environment/environmentStore.ts` — snapshot request generations and
  workspace-scoped event filtering.
- `apps/renderer/src/environment/environmentStore.race.test.ts` — 2 ordering/focus regression tests.
- `apps/renderer/src/styles/refinement.css` — compact CTest styles.
- `apps/renderer/src/locales/en.ts`, `hi.ts` — CTest strings.

**Documentation/evidence**

`SESSION_V_DIRECTIVE/AUDIT/ACCEPTANCE/FINAL_REPORT`, `CTEST_EXPLORER.md`,
`SESSION_V_TOOLCHAIN_APPROVAL.md`, `SESSION_V_ASTRA_REVIEW_BRIEF.md`, this report,
`session-v-evidence/`, ADR-029, PRD traceability, roadmap, risk register, toolchain/debugger/language
matrices, CMake presets doc, test evidence, Session handoff, root `memory.txt`, `RESUME_HERE.md`,
`NEXT_SESSION_PROMPT.md`.

## M. External authorization plan

`SESSION_V_TOOLCHAIN_APPROVAL.md` records the LLVM 20.1.8 official candidate, size, license, portable
extraction model, unimplemented content-manifest verification, exact selection steps and the runtime
acceptance that would follow. Nothing was downloaded or installed. .NET SDK, Android/emulator and
Flutter are separate decisions.

## N. Remaining gaps

- Real native breakpoint/stack/locals/step/cleanup: **BLOCKED** (no adapter).
- Genuine clangd completion/definition/diagnostics: **BLOCKED** (no server).
- .NET build/debug: runtime only, no SDK.
- Android SDK/emulator/images/AVD: absent.
- Flutter/Dart: absent.
- CTest live per-test lines are not guaranteed because CTest buffers piped stdout.
- CTest Explorer is bounded to 1,000 tests/project; no coverage, test-debug or attach-test workflow.
- Full WCAG certification and universal performance percentiles are not claimed.

## O. Next milestone

If the user authorizes an official LLVM package, verify the exact archive/signature, extract it
portably, select `lldb-dap.exe` and/or `clangd.exe`, then run the existing real runtime gates:
MSVC Debug breakpoint → stack → locals=42 → step/continue → cleanup; and clangd diagnostics,
completion and definition against a real MSVC compile command. If not authorized, continue only
independently testable C++ workflow/editor reliability work; do not repeatedly scan for absent tools or
rewrite unverified DAP/LSP scaffolding.

## P. Repository integrity

No external download, install, package-manager mutation, license acceptance, system PATH change,
virtualization change, proprietary debugger extraction, staging, commit, push, signing, release or
deployment. Only existing project dependencies and local fixtures were used. All user files and
untracked work were preserved. Git remains unborn `master` with zero tracked files; database migration
head is 35. The model names in the directive did not alter the session/host model; no model switch is
claimed.
