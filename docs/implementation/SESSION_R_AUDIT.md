# Session R — audit and implementation checkpoint

**Final checkpoint:** completed safe subset with typecheck/build exit 0, 5,158 unit passed + 6 skipped,
full Playwright 150 passed + 6 skipped (18.8m), visual 23/23. See SESSION_R_FINAL_REPORT.md for final
details; the audit notes below describe intermediate findings and failed attempts, not current gates.

Date: 2026-11-04. Active directive: the user's Session R, superseding the Q continuation suggestions.

## Actual starting evidence

- Repository: unborn `master`, zero tracked/staged files. Existing untracked files preserved.
- Starting typecheck, unit suite and build: command completed exit 0.
- Starting full Electron run: **145 passed, 2 failed, 6 skipped (18.4m)** on the Q production build.
  Failures: `lsp-features.spec.ts` second rename apply returned ok=false; `visual-baseline.spec.ts`
  Node readiness did not become ready within 30 s. Do not describe this starting baseline as green.
- Starting redaction: 108 files / 35,661,288 bytes, detector self-test pass.
- Host inventory persisted at `session-r-evidence/initial-host-inventory.json`.

## Important corrected host finding

MSVC **IS installed**, outside PATH, in Visual Studio **BuildTools** (the Community instance lacks the
workload). `vswhere -requires Microsoft.VisualStudio.Component.VC.Tools.x86.x64` identifies it.

- MSVC toolset 14.44.35207; real compiler banner **19.44.35228 for x64**.
- CMake **3.31.6-msvc6**, Ninja **1.12.1**, MSBuild **17.14.51.32402** in the same installation.
- Windows SDK headers/libs: 10.0.19041.0 and 10.0.26100.0.
- .NET runtime 9.0.7 exists, SDK list empty. No NetCoreDbg/native DAP found on PATH.
- JDK, Android SDK/emulator/system images/AVD and Flutter still absent from bounded probes.
- Windows 10 x64, i5-7500, 4 logical CPUs, 25,158,995,968 RAM bytes (~23.4 GiB).
- C: ~47.95 GB available at inventory, D: ~628.85 GB. These values are time-dependent.
- HypervisorPresent=true; WHP install state 2 (disabled). WMI virtualization flags false while a
  hypervisor is present are not standalone evidence of BIOS incompatibility. No emulator accel-check.

## Implemented so far (not final acceptance)

- Existing `EnvironmentService` now owns scoped toolchain selections using the existing settings
  repository; typed IPC/preload and native picker; workspace > user > auto, explicit target
  fingerprint refusal, reset/revalidate. No installers or PATH mutation.
- Selected MSVC x64 kit composes INCLUDE/LIB/LIBPATH and exact tools. Real managed-task test compiled
  a C++ program, ran it (`native-answer=42`) and caught a real intentional compiler error.
- Real CMake configure/build/run service test passed (`cmake-answer=42`) using that kit.
- Language-project models and actions reuse `CodeTaskService`, not a new runner. .NET build/test use
  --no-restore; CMake configure/build/run/test; static Android modules and Flutter dependency evidence.
- Nested Android Gradle module `:feature:app` resolution fixed; no Gradle executed during detection.
- Per-window child environment now binds to the actual service owner; task queue retains its launch
  snapshot; DAP uses one environment snapshot for resolution and spawn.
- Android SDK install callback now gets composed environment (no install executed).
- Flutter/AVD cached services include environment identity; a changed selection no longer silently
  shuts down an active Flutter run.
- Environment button from Code previously only opened an invisible Agent side panel. It now navigates
  to Agent settings where EnvironmentPanel is actually mounted. UI E2E is in progress.

## Correcting Q's root-cause claim

Q's handoff claimed a Windows PID-reuse root cause without PID-level evidence. The actual code had a
provable ownership race: `disposeForWorkspaceChange` awaited old LSP shutdown before snapshotting and
clearing DAP sessions. A new debugger started meanwhile could be collected by the old cleanup.

R captures/clears BOTH maps before the first await. A deterministic test holds scripted old LSP
shutdown while launching a **real Node debuggee**, and verifies that the new DAP remains running after
old cleanup. This test passes. Q's graceful shutdown improvement is preserved, but PID reuse must not
be presented as the proven mechanism.

## Verification and remaining work

- Focused typechecks pass; 32 focused tests passed including real MSVC compile and ownership test.
- New project model test caught a nested-module path representation mismatch; fixed.
- New UI acceptance initially failed because Environment navigation was invisible in Code; fixed,
  rebuild/retest pending.
- Finish mobile ownership/consent/validation checks, .NET/native project limitations, real UI
  acceptance, full regression and visual comparison. Do not auto-approve screenshots.
- Final report must remain **Partially Complete / Environment-Blocked** unless real .NET/native DAP/
  Android/Flutter acceptance becomes available; no installation permission exists.
