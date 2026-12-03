# Session AC — runtime evidence

**2026-11-06 · Every claim below cites a real process run. Missing tools are recorded BLOCKED, never inferred.**

## 1. Genuine C++ acceptance (source-level, direct toolchain)

Receipt: `session-ac-evidence/cpp-real-acceptance.json`. Disposable fixture
(`%TEMP%\sxclaw-ac-cpp-*`): static library + executable + test target, Debug and Release.

| Step | Result | Duration |
|---|---|---|
| cmake --version | exit 0 — **3.31.6-msvc6** | 51 ms |
| Configure `-G "Visual Studio 17 2022" -A x64` | exit 0 | 4,640 ms |
| Build **Debug** | exit 0 | 5,147 ms |
| Build **Release** | exit 0 | 2,723 ms |
| Run Debug executable | exit 0 — stdout **`ac-native-answer=42`** | 21 ms |
| Run Release executable | exit 0 | 21 ms |
| `answer.pdb` exists next to Debug EXE | yes | — |
| CTest `-C Debug` | exit 0 (1/1 passed) | 50 ms |
| CTest `-C Release` | exit 0 | 43 ms |
| **Controlled compile error** | **exit 1** with real compiler diagnostics (fixture deliberately broken) | 2,773 ms |
| Restored source rebuild | exit 0 (fixture hygiene) | 2,616 ms |

`genuineAcceptancePassed: true`. First two attempts used `vcvars64.bat`, which is not present in the
BuildTools layout; the VS generator needs no vcvars environment. Failed attempts are retained in the
session evidence, not hidden.

## 2. Genuine C++ acceptance (packaged rc5 executable)

Receipt: `session-ac-evidence/packaged-cpp-toolchains.json` — **14/14 passed, 4.3 min** through
`release/session-ab-rc5/win-unpacked/SXCLAW.exe`:

- **R-ENV** native installation picker validates the installed MSVC (compiler version **19.44**
  asserted; directory `VC/Tools/MSVC/14.44.35207`), project UI Configure/Build/Run all pass, output
  `ui-native-answer=42` read from the real run row, selection persisted across reload, workspace
  scope isolated from other workspaces, reset restores auto-detection.
- **S-CMAKE** actual Ninja Debug/Release targets, CTest, real compiler failure surfaced, configuration
  restart.
- **V-TEST** real CTest discovery, labels, run-all, rerun-failed, exact selection; untrusted workspace
  never evaluated; cancellation managed; two windows keep independent CTest state.
- **U-PRESET** real configured presets build/run/test and persist; preset pinned to another compiler
  refused before any task; untrusted preset files never evaluated by CMake; two windows independent.
- **S-NDBG / S-WIN / R-WIN** native launch profiles never substitute Node; closing an actual native
  build window leaves another window's Node debugger running; two native windows keep toolchain
  selections and project actions isolated.

## 3. Node/Python (already genuine; re-verified in AC chain)

Real Node debugger (breakpoint/variables/conditional/logpoint/attach/restart) and real debugpy
journeys passed in both the source Electron suite and the packaged suite
(`final-ac/electron.json`, `final-ac/packaged.json`). Python attach refuses a missing listener
honestly and never kills the external process.

## 4. Explicitly blocked runtimes (no execution, no fabrication)

| Runtime | Evidence of absence | Blocked cases |
|---|---|---|
| LLDB-DAP / GDB | `where` + VS-tree search found no adapter | AC-CPP-06..09 |
| clangd | absent (PATH + VS trees) | AC-CPP-10 |
| .NET SDK | `dotnet --list-sdks` empty (runtime 9.0.7 only) | AC-DOTNET-03..06 |
| NetCoreDbg/vsdbg | absent | AC-DOTNET-07..10 |
| JDK / Android SDK / ADB / Gradle | absent (ANDROID_HOME unset, no platform-tools) | AC-ANDROID-01..05 |
| Android Emulator / system image / AVD | no emulator, no `.android\avd` entries | AC-ANDROID-06..10 |
| Flutter / Dart SDK | absent | AC-FLUTTER-01..10 |

The honest readiness/refusal journeys for these runtimes (X-PROJECT, X-SAFE, Y-PROJECT, Y-DART,
W-SDK/PROJ, W-WIN, dotnet-debug refusal, native-debug refusal, compiled-refusal) all passed in the
final suites — the product reports missing tools accurately; it does not fake success.

## 5. Final chain identity

`session-ac-evidence/final-ac/commands.json`: **12/12 exits 0**. Unit **5,812 passed + 6 skipped**;
source Electron **173 passed / 9 skipped / 0 failed / 0 flaky** (21.38 min); packaged
**90 passed / 0 skipped / 0 failed / 0 flaky** (23.68 min); visual **23/23** zero approvals;
redaction clean; calibration **INSUFFICIENT-EVIDENCE 19/60** unchanged; PRD 115/30 structure only.
Frozen source identity **`3cafac24c2c339879fecc2ffea6512e4c483960730fa9cc691e1921abf7461b7`**
(1,542 inputs; verified unchanged after all gates). 114 ASAR bundles byte-match the rebuild; 326
artifact hashes recorded; task-job source/binary provenance verified. Candidate remains the AB-built
`0.1.0-rc.ab.5` (no product source changed in AC; only the packaged test manifest gained the seven
toolchain journeys, which is part of the frozen identity above).
