# Session R — acceptance matrix

Status values distinguish production execution, static/contract tests, and environment-blocked
acceptance. No simulated compiler, emulator or debugger output earns a real acceptance pass.

| Requirements | Evidence/status |
|---|---|
| R-ENV-01 | Real bounded Windows inventory; MSVC/CMake/Ninja/MSBuild versions probed outside PATH, .NET runtime-only identified |
| R-ENV-02..04 | `toolchain-selection.spec.ts` validates native-picker selection of real MSVC, real build/run and reload persistence; invalid selection leaves settings unchanged |
| R-ENV-05 / R-WIN-04 | Workspace > user > automatic selection unit tests; `development-ownership.spec.ts` verifies two real windows in the clean full suite |
| R-ENV-06..07 | Missing/invalid directory and wrong executable rejection; no installers exposed by new selector; provisioning authorization plan separate |
| R-CS-01 | Static .csproj frameworks/output/references/package declarations through project tools; no MSBuild evaluation during read |
| R-CS-02 | Existing .NET status plus selected exact executable; real current host SDK list empty |
| R-CS-03..08 | Existing console template/DAP pipeline preserved. SDK build, new library/test templates, actual managed breakpoint/variables remain BLOCKED/not implemented respectively; no SDK or adapter |
| R-CS-09 | Run refuses missing/stale output and class libraries; new build/test actions use --no-restore; parser/unit evidence, not SDK acceptance |
| R-CS-10 | Existing managed task ownership; real .NET-specific cleanup remains SDK/adapter blocked |
| R-CPP-01..07 | Installed MSVC x64 selected; real compile/link/run with stdout and intentional compile failure; genuine CMake configure/build/run through shared task runner and UI |
| R-CPP-08..09 | Native DAP not found in bounded inventory; no real native debugging claimed |
| R-CPP-10 | Shared managed runner cancellation retained; native-specific debug cleanup blocked |
| R-AND-01..02 | Missing official SDK/JDK explicitly probed; AGP compatibility references documented, no compiler run |
| R-AND-03 | Static nested `:feature:app` module directory/path regression added and passing |
| R-AND-04 | Existing variant parser retained; multiple flavor dimensions/Gradle evaluation not fully supported |
| R-AND-05..14 | BLOCKED: no JDK/SDK/Gradle distribution/device/emulator/image/AVD; no APK or Android boot claimed |
| R-AND-15 | Existing emulator lifecycle/registration tests preserved; environment-aware cache identity added. Actual emulator isolation requires installed toolchain |
| R-FLT-01..02 | No Flutter/Dart SDK found; custom initialized-SDK path validation avoids bootstrap downloads |
| R-FLT-03..12 | Existing Flutter machine/DAP integration preserved; actual run/debug/reload/test BLOCKED. State/control routing now sender-owned; only one plain Flutter run at a time, not simultaneous per-window Flutter engines |
| R-WIN-01..05 | Existing multi-window regression plus new selection isolation; shared task queue snapshots environment before promotion; per-window providers bind owner, not ambient latest workspace |
| R-REG-01..08 | Final full suite clean: 150 passed + 6 skipped (18.8m), 5,158 unit passed + 6 skipped, visual 23/23. Starting full E2E failures (145/2/6) retained as history; no skipped external case counted as acceptance |

## Proven reliability correction

A new deterministic test in `ide-service-lifecycle.test.ts` holds old workspace LSP shutdown, launches
a real Node debugger, then finishes cleanup. Old code snapshots DAP after the await and therefore can
remove the new debugger. R captures both maps before awaiting. Q's earlier PID-reuse explanation is
not demonstrated by that evidence and is not repeated as a proven mechanism.

## Known non-complete scope

- No full Visual Studio Solution Explorer, .sln/.slnx evaluation, Roslyn acceptance or new SDK-based
  library/test creation without installed SDK.
- Native MSVC selection currently x64 host/target only; bounded computed environment recipe rather
  than the full vcvarsall matrix. No native DAP acceptance.
- CMake static target model; conditional/generated/imported targets and all generator/kit combinations
  are not certified. Run may refuse ambiguous multi-config artifacts rather than guess.
- Android/Flutter actual builds, devices, AVD boot and Hot Reload remain environment-blocked.
- No new auto-approved visual baselines or silent SDK downloads.
