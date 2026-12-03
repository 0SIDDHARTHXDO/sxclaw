# Session R — implementation and evidence report

Date: 2026-11-04. **SESSION R — PARTIALLY COMPLETE / ENVIRONMENT-BLOCKED.**

## A. Executive summary

Implemented an existing-installation selector in the actual Environment UI, exact tool resolution,
workspace/user selection persistence and reset/revalidation, language-specific project metadata and
managed actions. Crucially, the host already has MSVC/CMake/Ninja outside PATH: actual C++ compile,
CMake configure/build/run and compiler-error acceptance now pass through SXCLAW's existing task runner
and real Electron UI. No external tools were installed.

.NET SDK/managed debugger, native DAP, Android/JDK/emulator/images, and Flutter real acceptance remain
blocked. This is not Visual Studio/Android Studio equivalence or completion of all R phases.

## B. Repository audit

- Unborn `master`, zero tracked files; existing user/untracked files preserved.
- Existing `EnvironmentService`, composer, settings repository, `CodeTaskService`, DAP and window
  scope reused. No second scheduler/compiler runner/SDK registry introduced.
- Starting typecheck/unit/build passed. Starting full Playwright: **145 passed, 2 failed, 6 skipped
  (18.4m)**. Failures: rename apply and readiness visual capture; not hidden as a green baseline.
- Readiness expected a TypeScript LSP that was not on PATH; its existing real fixture is now explicitly
  provided to the capture test without installing or changing the assertion.
- Old workspace disposal captured DAP after waiting for LSP shutdown; R captures both ownership sets
  before awaiting. Deterministic real Node regression passes. Q's PID-reuse explanation was not proven.

## C. Windows inventory

See `session-r-evidence/initial-host-inventory.json` and `SESSION_R_AUDIT.md`.

- Windows 10 x64, i5-7500 (4 logical CPUs), 25.16 GB RAM (~23.4 GiB).
- C: ~47.95 GB free, D: ~628.85 GB at inventory; recheck before installation.
- VS 2022 BuildTools: MSVC **19.44.35228 x64**, CMake **3.31.6-msvc6**, Ninja **1.12.1**, MSBuild
  **17.14.51.32402**. Windows SDK headers/libs present. Community and BuildTools are distinct installs.
- .NET runtime **9.0.7**, no SDK. Python **3.12.10**, Node **24.20.0**.
- No JDK/Android/Flutter or NetCoreDbg/LLDB-DAP/GDB found by bounded inventory.
- Hypervisor present, WHP disabled; actual emulator acceleration unverified.

## D. Toolchain manager

Environment → Runtimes → Existing installations now offers native picker, workspace/user scope,
revalidate, reset and explicit source/status display. Supported selections: .NET, MSVC x64, CMake,
Ninja, Clang/GCC, NetCoreDbg/LLDB-DAP/GDB, JDK, Android SDK and initialized Flutter SDK.

- Main-owned strict request schema: renderer cannot supply arbitrary path or window identity.
- Native picker uses the requesting BrowserWindow and selects existing files/directories only.
- Canonical paths, expected binary names/layout, real bounded version probes, PE architecture and
  executable fingerprints. Runtime-only .NET and device-unverified Flutter are partial, not ready.
- Workspace > user > automatic. Missing/replaced explicit selection fails closed, never silently
  uses another compiler. Reset at workspace scope inherits user scope.
- Child PATH/variables and recorded environment plan agree. Queue admission snapshots selected env.
- Selection uses existing settings storage; no new database migration. DB head remains 35.

Limits: roles beyond MSVC/CMake are structurally/probe tested where available, not all independently
vendor-certified. Fingerprints are path/mtime/size change detectors, not publisher signatures.
Legacy runtime defaults remain soft preferences beneath explicit installations; per-run pin conflict
semantics are not fully unified. Automatic discovery does not yet enumerate every vendor install.

## E. C#/.NET

Project tools show declared target frameworks/output type/project references/package references.
Build/Test/Clean plans use real `dotnet` commands; build/test add `--no-restore`. Run refuses class
libraries, missing and stale artifacts, then launches the actual DLL with dotnet. Existing managed DAP
panel is preserved. `.cs` now routes to its registered LSP family rather than a null language mapping.

**Blocked:** actual SDK compilation, Roslyn/OmniSharp acceptance, NetCoreDbg breakpoint/step/locals.
**Not added:** full .sln/.slnx solution evaluation, complete Solution Explorer, SDK library/test project
creation. Static metadata is not evaluated MSBuild semantics.

## F. Native C/C++

- Main validates an existing VS BuildTools root and composes an x64 child-only compiler environment.
- Exact compiler/tool paths prevent workspace-bin shadowing. No machine PATH mutation.
- Real direct C++ compile/link/run yields `native-answer=42`; intentional `#error` produces failure.
- CMake project tools: Configure, Build, Run, Test and service-level Clean. Actual configure/build/run
  yields `cmake-answer=42` in service acceptance and `ui-native-answer=42` through Electron UI.
- Single-config CMake refuses a mismatched requested configuration instead of pretending `--config`
  changes the build type. Missing/ambiguous/stale executables refuse run.
- C/C++ headers/source route to registered clangd family; no clangd results invented.

**Blocked:** real native DAP breakpoint/locals/step. MSVC selection supports x64 host/target only and a
bounded tested environment recipe, not the full vcvarsall architecture/toolset matrix. Full CMake
file API/presets/generator/kit selection and arbitrary imported targets remain incomplete.

## G. Android

- Nested Gradle module paths such as `:feature:app` now map correctly to `feature/app` directories and
  canonical model paths; regression tested without Gradle execution.
- Project tools show real declared modules, app id/SDK metadata, variants and manifest paths.
- SDK install callback now receives composed JDK/SDK env (no installation performed).
- Windows batch wrapper quoting accepts spaces/Unicode but refuses expansion/shell operators.

**Blocked:** JDK/SDK/Gradle build, actual APK, ADB device/app/logcat acceptance. Existing Android build
and device panels preserved; no JDWP debugger, full multidimensional Gradle model or Android Studio
project-equivalence claim.

## H. Virtual Android Phone

Existing official AVD/emulator lifecycle and consent gates preserved. Cached service identity now
includes environment identity, so idle services refresh when configured JDK/SDK changes. Active
emulator ownership is not replaced solely because settings changed.

**No official emulator boot occurred.** No SDK/system image/AVD available; acceleration unverified.
M10 and VAVD-M5 remain incomplete. Cross-window independent emulator ownership is not newly certified.

## I. Flutter

- Existing initialized-SDK selection checks launcher, cached Dart and flutter-tools snapshot; missing
  caches refuse rather than causing a bootstrap download. Dart version probe is real when available.
- Flutter cache identity includes the composed env; changing it does not silently stop an active run.
- Plain Flutter state/events/control are scoped to the initiating native project window. Another
  project cannot issue hot reload/stop; owning window close requests stop.
- Static Flutter project view displays actual package_config presence, not successful pub resolution.

**Blocked:** real run/debug/VM connection/Hot Reload/Hot Restart/test. Only one plain Flutter run is
supported at a time; simultaneous per-window Flutter runs and project-switch cleanup depth remain
open. Flutter M12 remains incomplete.

## J. Language-specific workspace UX

Preserved graphite UI and existing Smart Entry/custom layouts. Languages gains a compact, collapsible
Project tools section for .NET/CMake/Android/Flutter only. It shows declared targets/properties,
manifest navigation, managed actions and Toolchains navigation. Code's Open Environment button now
navigates to the actually mounted Agent settings surface rather than changing an invisible panel.
No forced AI diff panel, additional editor split, provider duplication or navy redesign.

Screenshot review also caught stale post-build configuration metadata and a status chip displaying
only automatic compiler discovery. Project cards now refresh when their managed task completes,
and explicit compiler selections participate in the recorded plan's resolved tools. The native UI
journey asserts refreshed configuration metadata and the selected MSVC version, not just green tasks.

## K. Multi-project execution

Per-window env callbacks bind their actual service owner. Queued tasks retain admission-time env;
DAP resolves/spawns using one snapshot. `development-ownership.spec.ts` opens two real native windows
and verifies separate project models/toolchain state and refusal of foreign project actions. Existing
multi-window regression remains required. Full cross-language simultaneous device/debug acceptance
is not claimed.

## L. Security review

No external installations, license acceptance, global PATH edits or privilege escalation. No automatic
restore in new .NET actions. Picker validates post-await workspace ownership before saving. Strict IPC
rejects extra path/window/argv fields; workspace manifests cannot set reserved executable-selection
env keys. Explicit stale selections propagate rather than falling back to host env. Paths and run
artifacts are confined; shared task owner retains cancellation/output/exit behavior. New component
UI does not expose arbitrary filesystem APIs. vm/iframe isolation is not OS sandboxing.

## M. Performance

Actual native UI capture records Configure about 4.0 s, Build about 1.9 s and Run 32 ms on this host
(single observations, not statistical budgets); stdout is `ui-native-answer=42`. Final full-suite
measurements, archived under `session-r-evidence/`, are:

| Workload | Final measured result |
|---|---|
| 30-tab warm switch | 10 samples, median 8.8 ms / p95 12.1 ms |
| Cold file open | 8 samples, median 11.0 ms / p95 127.3 ms |
| Per-key editor render | 3 recorded samples, median 8.4 ms / p95 8.9 ms |
| Per-key during deterministic AI stream | 4 recorded samples, median 9.6 ms / p95 26.6 ms |
| 5,000-record catalog | First paint 145 ms, search 86 ms, load-more 113 ms; 12 DOM rows |
| 100-cycle mixed soak | 5 Electron processes throughout, 0 running tasks, 0 live DAP; main RSS 162.1 → 191.6 MB |

Small sample counts are disclosed; no paired performance improvement or leak-free certification is
claimed. The soak retains Q's schedule, not extended mobile/extension cycles. Selected-installation
validation is explicit; project metadata discovery executes no build scripts.

## N. Final quality gates

Final checks completed on the final source/build. The earlier R run also passed (19.5m), but the
results below are the later run after screenshot-discovered stale-state fixes.

| Gate | Final result |
|---|---|
| typecheck | **exit 0** (final source) |
| unit | **432 files passed + 4 skipped; 5,158 tests passed + 6 skipped**, exit 0 (163.59 s) |
| build | **exit 0**; main 2,423,963 B; preload 573,969 B; entry 2,327,990 B; Code 1,407,246 B; Monaco 7,666,972 B |
| redaction | **exit 0**; 108 shipped files / 35,727,879 bytes; 4/4 canaries |
| full Playwright | **150 passed + 6 skipped, 156 total, exit 0 (18.8m)**; clean complete run |
| visual compare | **23/23 passed, exit 0**; approved baseline never overwritten |
| calibration | **exit 0, INSUFFICIENT-EVIDENCE**; 19/60 cases, no earned statistical gate |
| PRD structure | **exit 0**; 115 groups / 30 backlog areas; structural validation only |

## O. Changed files

- Added contracts: `toolchain-selection.ts`, `development-workspace.ts`, contract tests.
- Added main services/helpers: `toolchain-selections.ts`, `development-workspace.ts`, focused tests.
- Added UI: `ToolchainSelectionsPanel.tsx`, `DevelopmentProjectsPanel.tsx`, scoped styles.
- Modified EnvironmentService/main/preload/shared API, command resolver, task queue/env, IDE disposal/
  DAP snapshot, language mapping, Android nested paths/batch quotes/SDK env, Flutter manager ownership.
- Added `toolchain-selection.spec.ts`, `development-ownership.spec.ts`; existing visual capture now
  explicitly provisions its already-installed LSP path and awaits real multi-window Monaco content.
- Docs: audit, inventory, installation plan, acceptance matrix, this report and handoff updates.

## P. External prerequisites

See `SESSION_R_INSTALLATION_PLAN.md`: official sources, compatibility, licensing/authorization,
unknown exact download footprints, disk/privilege/reboot considerations and verification/removal plan.
No current prompt grants installation permission. Do not reinstall already working MSVC/CMake.

## Q. Remaining limitations

All named limitations in D–I remain. In particular: full solution model/templates; full compiler kit
matrix and native DAP; complete Gradle/AGP model; official emulator boot; actual Flutter debugging and
reload; arbitrary language launch.json mapping; full localization of new controls; Q's manual WCAG,
longer extension/webview soak and CI visual matrix. None is silently marked complete.

## R. Next milestone

Finish real native DAP once a compatible adapter is authorized/available; .NET SDK + NetCoreDbg then
real managed acceptance; JDK/Android/emulator/image then ADB boot/app acceptance; initialized Flutter
then VM/debug/hot-reload acceptance. Independent solution-model/toolchain-validation tests can proceed
without installation, but do not replace real compiler/device evidence.

## S. Repository integrity

No commit, stage, push, signing, release, deployment, dependency/SDK installation, license acceptance,
machine PATH mutation, virtualization change or reboot. Existing user files preserved. Handoff must
state the exact final source/test state and retain environment-blocked milestones.
