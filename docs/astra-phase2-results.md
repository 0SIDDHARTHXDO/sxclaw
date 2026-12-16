# Astra 6.3 · Windows development

16 December 2026 · Windows 10 x64 · SXCLAW development build

## 13 · C++ solutions

The task scanner now reads the solution files it already found. It resolves nested project references under the workspace root, deduplicates projects shared by solutions and keeps known static libraries, DLLs and utility projects out of the startup list. For MSBuild projects, opening a solution scopes Run to its members. If multiple applications qualify, open the intended project file. Configuration-dependent output types may require MSBuild evaluation.

The nested Billing fixture uses the real MSVC v143 toolchain and Windows SDK. Its pricing library and invoice application live three directories below the solution. The test opened Billing.slnx and clicked Run project in SXCLAW. The first run wrote 10,000. A deliberately undefined variable failed the next build with C2065 at line 2, column 10. Selecting the Problems entry opened the affected library source in the editor. After correction the application wrote 10,800. The timestamp of the unchanged main.obj stayed the same.

Two earlier runs under Windows Temp returned 10,000 after the fix. MSBuild emitted MSB8029 about unreliable incremental build tracking under Temp. Repeating the project outside Temp fixed that result. SXCLAW now surfaces the warning against the affected project with steps to relocate the intermediate and output directories, clean and rebuild. It does not move the user's files. Compiler diagnostics with a project suffix resolve against that project. References outside the workspace are discarded.

## 14 · C# solutions

### Head-to-head baseline

The same .NET 10 console project and 16 libraries used 256 generated source components. Each round restored two fresh copies outside the timer and alternated product order. Both applications launched again for the incremental run. Editing one library changed its last component from 255 to 256. Executing the result after every build produced exactly 32,640 then 32,641 in all five rounds.

Windows 10 build 19045, Visual Studio 18.13.12503.80, .NET SDK 11.0.101, SXCLAW checkout with package version 0.1.39. Median seconds with minimum and maximum across five runs. [Raw times in milliseconds](astra-phase2-samples.json).

| Launch through build confirmation | SXCLAW | Visual Studio |
|---|---:|---:|
| First build | 19.310 (17.130–25.098) | 7.409 (6.441–9.627) |
| One-file rebuild | 16.763 (16.537–17.724) | 4.190 (3.980–4.906) |

Visual Studio was faster on this route. The Visual Studio driver invoked devenv.exe /Build and parsed the log for 17 successful or up-to-date projects. The SXCLAW driver launched an isolated Electron profile, entered the offline UI, opened and trusted the folder, then invoked the solution task through desktop IPC. These paths have different startup overhead. They do not isolate compiler speed, compare already-open editors, flush OS caches or measure peak memory. Output validation and process cleanup follow the timer.

Two early attempts timed out after building. The revised driver confirmed build completion from the log, then separately allowed 15 seconds for normal exit. All ten Visual Studio test processes remained open and required test cleanup. Their normal exit status is unknown. Only the test child was closed.

### Follow-up on SXCLAW

The scanner previously looked up dotnet-trace and dotnet-counters for every .NET project. It now checks once per detection pass, only after finding a runnable Debug output. The regression test checks zero lookups before the first build, one lookup for two built applications, and a fresh lookup on the next scan so a new installation is visible.

Five additional rounds on SXCLAW produced all ten expected outputs. These timings were collected after the original comparison, with a separate profile per launch. The difference from the baseline may include machine load and caching. The table reports median seconds, with ranges for total time. Phase medians are independent. [Raw follow-up timings](astra-phase2-optimized.json).

| Route | Total | Open app and enter offline | Open and trust workspace | Detect and start task | Wait for completion | Reduction in median time |
|---|---:|---:|---:|---:|---:|---:|
| First build | 16.015 (15.678–17.180) | 4.474 | 2.589 | 3.468 | 5.531 | 17.1% |
| Rebuild | 15.165 (12.741–16.109) | 4.462 | 3.086 | 3.532 | 3.896 | 9.5% |

The launch-to-result time remains higher than Visual Studio's baseline. The build wait starts when the task API returns. It should not be treated as a compiler-only benchmark. The startup, workspace and pre-launch stages deserve separate attention before another performance comparison.

### Additional solution tests

- SXCLAW discovered all 102 projects in a generated solution. The full build produced 5,050, caught a deliberate compile failure in Lib99 and produced 5,051 after the repair. Lib0 retained its original DLL timestamp.
- The focused build used a separate 102-project solution. Totals depended on three libraries and a shared base. The answer changed from 6 to 9 after a library edit. Lib99 stayed unbuilt.
- Classic .NET Framework project membership and library filtering have separate task discovery coverage. The .NET 10 build tests use the SDK route.

## Reproduction

Run from the checkout root with dependencies installed, on a Windows machine with MSVC v143, a Windows SDK, .NET 10 targeting and runtime packs and Visual Studio. Use a working directory outside Windows Temp. Set SXCLAW_COMPARE_DEVENV to the installed IDE executable before running the comparison. Leaving that variable unset skips the Visual Studio half.

~~~powershell
npm.cmd run build
$env:SXCLAW_E2E_LSP_FIXTURE = (Resolve-Path .local/qa-lsp-phase1).Path
$env:SXCLAW_TEST_NATIVE = '1'
$env:SXCLAW_TEST_ANALYSIS = '1'
$env:SXCLAW_TEST_EVALUATION = '1'
node node_modules/vitest/vitest.mjs run --maxWorkers=2 apps/desktop/src/main/solution-model.test.ts apps/desktop/src/main/code-task-service.test.ts apps/desktop/src/main/code-task-orchestration.test.ts apps/renderer/src/code/startup-task.test.ts apps/desktop/src/main/code-workspace-service.test.ts apps/desktop/src/main/ide-service.real-lsp.test.ts apps/desktop/src/main/dotnet-debug.test.ts apps/renderer/src/code/repair-diagnosis.test.ts
$env:SXCLAW_TEST_MSBUILD_REPAIR = '1'
$env:SXCLAW_TEST_WINFORMS_DOTNET = (Get-Command dotnet).Source
$env:SXCLAW_TEST_LARGE_SOLUTION = '1'
$env:SXCLAW_COMPARE_DOTNET = (Get-Command dotnet).Source
node node_modules/playwright/cli.js test -c scripts/astra-bench/bench.config.ts astra-native-solution.spec.ts solution-scale.spec.ts
$env:SXCLAW_WINDOWS_BENCH = '1'
node node_modules/playwright/cli.js test -c scripts/astra-bench/bench.config.ts editor-comparison.spec.ts -g "16-library"
~~~

## Additional regression checks

The production build and all 258 tests in eight targeted suites passed with the real language server, native compiler, MSVC analysis and SDK evaluation enabled. This supersedes the earlier 223-test run. The native analysis test caught an intentional memory error and verified the corrected C++ build.

The production build passed separate Electron checks for missing npm package recovery, building and running a native MSBuild executable, automatic reload after a renderer crash, restoring saved files and tabs after forced termination, and installing, disabling, enabling, restarting and removing a declarative extension.

## 15 · CMake and CTest

All four preset checks and three CTest checks passed. They cover a real configure, build, run, test and reopen cycle, rejecting a mismatched compiler before launch, isolating selection and cancellation between two windows, labels, individual tests and rerunning only failures. Untrusted preset and test definitions were left unevaluated.

## 16–19 · WinForms, WPF and control libraries

- WinForms docking and resizing matched the compiled control tree. The classic Framework sample loaded the local Guna.UI2 2.0.5.1 control. Four Krypton controls resolved by short assembly names could be edited.
- WinForms and WPF constructors produced actual painted pixels. WPF grid and stack edits were checked against the compiled tree. A separate WPF library used MaterialDesignThemes 5.2.1 and MahApps.Metro 2.4.10. Its command changed the editable Express property and the rendered result.
- The free toolkit test created a WinForms order desk from the toolbox. It checked installation, cancellation, preservation of local edits, nested controls, chart data, styling, motion, C# generation, compilation and button events. The generated executable ran in five fresh processes. Window messages went to the form's own controls for End and Left on segments, Home and Right on the slider, and Space on Dispatch. Each action had to change the expected value. The check verified selectability and TabStop, without simulating a physical keyboard or screen reader.
- [Toolkit samples](astra-phase2-toolkit.json) show a median 132.29 ms (131.09–144.34) from entering Main through the first message pump after Show. A warmed DrawToBitmap took a median 9.67 ms (9.22–9.93) over five per-run averages of ten renders. These timings exclude process startup and do not measure on-screen frame rate.

## 20 and 25 · Dependency repair and Release output

The Tasks panel now offers Publish Release per detected SDK executable and target framework. Restore the intended project first. Publishing uses --no-restore and keeps the project defaults for the runtime. The log names the output under bin/SXCLAW-Publish in the task's working directory. Each run has a separate folder. Keep the entire output for a framework-dependent build. Old runs consume disk space until removed.

An offline Invoice project used two locally packed versions of a Charges library. A locked restore correctly rejected the mismatch with NU1004 and left the lock file unchanged. The Problems view can associate NuGet errors with the project, and repair suggestions narrow the restore to the relevant project.

The initial update test caught a stale dependency after publishing twice into the same folder. After isolating outputs, a new install, update and rollback produced 35, 70 and 35. The test verified the dependency hash and reran all three executables after rollback. Before trust, SXCLAW blocked publication with E-TASK-UNTRUSTED-WORKSPACE. After trust, a restore without explicit network permission returned E-TASK-NETWORK-CONSENT. Neither operation created bin or obj. Only after those checks did the workflow grant the needed task permissions. This is a project publication test, independent of signing or distributing SXCLAW itself.

## 21–22 · Mixed and asynchronous debugging

Order Desk used 64 native policies and 64 managed projects for the calculation. CTest and the generated application verified 221 batches of 100,000 orders with a checksum of 11,613,988,740. A conditional C++ stop exposed region 2 and subtotal 754. The managed caller retained first = 648. A step and resume produced the expected 648 and 779, and the original argument list survived.

StockAudit compared a C++ inventory calculation called by C# against independent Python totals for one million movements. Debug and Release agreed on 74,111 positions, 14 net units and 36,152 negative positions. Each build passed eight additional input checks, including a missing file. In the SXCLAW UI the form rendered both the button and label. The debugger stopped at inventory.cpp line 54 with the C# caller on the stack and at Program.cs line 19 with all three watched totals intact.

The portable debugger followed the selected order across worker threads and a 256-task fan-out. Conditional breakpoints, logical callers, watch evaluation and stepping back to the parent returned the expected values. The final totals were 64 and 10,752.

AsyncRecovery passed in Debug and Release. The debugger followed one invoice through an exception filter, retry, finally and asynchronous disposal into another assembly. The 128 invoices produced 99,072 with 16 retries and 128 released leases. Cancelling an additional suspended approval stopped in Main after the final lease was released. The local variable and output both showed 129.

## 23–24 · Profiling and designer hosts

The managed profile showed CalculateTotals and the thread call tree. The counters view separated gen0 and gen2 and charted working set. One run took 2.900 s from task invocation to completion for the prebuilt app, 4.203 s with tracing, and 4.876 s with counters. These single observations include tool startup and status polling and cannot establish overhead for other applications.

The editor opened a native thread profile, heap snapshots, hardware D3D11 timings, D3D12 and Vulkan reports and allocation data. A bounded RDC header was inspected without starting a third-party viewer.

The designer host now accepts compiled Windows Desktop control libraries with usable Debug outputs and runtime metadata. It keeps direct DLL execution and profiling restricted to applications. The host loaded a ControlDesigner from a separate assembly, edited a Microsoft DataGridView setting and exercised undo. Single-assembly and two-assembly VSIX toolbox fixtures built and ran the embedded or inherited designer. This host runs project code, so trust only sources you have reviewed.

[Repeat the Windows checks](../scripts/astra-bench/README.md#phase-2-on-a-windows-x64-development-machine).

## Scope of the results

All 13 Windows workflows have at least one functional check. Only the 17-project build has paired Visual Studio measurements in this report. No ranking is established for arbitrary controls, custom DPI configurations, commercial plugin suites, proprietary GPU captures, all asynchronous programs, device combinations or end-to-end performance in other IDEs. This work does not publish a new desktop app or installer.
