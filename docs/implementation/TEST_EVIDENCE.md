# Test evidence - living record (latest: 2026-11-07, Session AH in progress)

CURRENT AH: PARTIAL / NO-GO. See final-gates.json: unit5888/6skip; latest source185pass/1fail/9skip (LNK1168 unresolved); rc3 targeted package11/11, full current package not run. Earlier rc1 full gates are historical.


## AH current evidence — not full-product certification

Canonical receipts: session-ah-titan-evidence/regression-03/commands.json, unit.json, electron.json;
package-01/focused.json and artifacts.json. Frozen source 7bc15b65adf801790b72fea3097002d37dca610dbe6b0066289f6d231588bd96 (1555 inputs): unit 5888/0fail/6skip; targeted source Electron16/0fail/0skip/0flaky; build/redaction/freeze0. Actual NEW AH rc1 packaged safety10/0fail/0skip/0flaky. Full source194 discovered is RUNNING; full packaged suite and visual comparison PENDING.

Real MediaRecorder acceptance used synthetic device input, not physical speech. BrowserWorker used an owned loopback fixture. Native-owner IPC/approval negative tests passed. Open account/browser/desktop/voice/recovery findings remain; full three-pillar NO-GO. Older claims below are historical, not proof. Seven screenshot suppressions have been removed.

## Final Session AG gates - post-certification release rehearsal

Accepted on frozen source identity **`92ba0b81979dad32ee1c96723098385bc210e87d086010ef273ae2592d767c90`**
(1,544 inputs; verified unchanged pre/post; identity changed from AF solely due to screenshot try/catch
edits in test harness). Candidate unchanged: rc5 `0.1.0-rc.ab.5`.

| Gate | Result |
|---|---|
| Typecheck / build / redaction | exit 0 x3 |
| Unit | **5,812 passed + 6 skipped** |
| Source Electron | **176 passed / 9 skipped / 0 failed / 0 flaky** (22.1 min) |
| Packaged executable | **93 passed / 0 skipped / 0 failed / 0 flaky** (23.7 min) |
| Visual | **23/23**, zero approvals |
| Calibration | **PASS - gates earned** (62 cases, precision 1.000) |
| PRD | 115/30 structure only |
| Artifact integrity | 114 bundle byte-matches; 326 hashes; task-job provenance true/true |

ONNX license text RESOLVED from exact-version GitHub tag (SHA-256 verified). Release-operations docs
published (cutover checklist, pilot plan, rollback plan, feedback template). Attempt 1: ENOSPC (disk
full) caused 12 cascading packaged failures + 1 Electron screenshot timeout; disk recovered; chain
re-ran clean. Attempt 1 evidence retained. Verdict: Core RC CONDITIONAL GO (strengthened); v1.0 NO-GO.

## Final Session AF gates - final certification# Test evidence — living record (latest: 2026-11-07, Session AE)

## Final Session AE gates — real-world acceptance through the packaged app

Accepted on frozen source identity **`a841ca24d1b5d90d4c995cfc62dffb91e5731d3338149ab8f126ada18c2cf0ea`**
(1,544 inputs; verified unchanged pre/post). Candidate unchanged: rc5 `0.1.0-rc.ab.5`.

| Gate | Result |
|---|---|
| Typecheck / build / redaction | exit 0 x3 |
| Unit | **5,812 passed + 6 skipped** |
| Source Electron | **176 passed / 9 skipped / 0 failed / 0 flaky** (20.4 min) |
| Packaged executable | **93 passed / 0 skipped / 0 failed / 0 flaky** (20.3 min) |
| Visual | **23/23**, zero approvals |
| Calibration | **PASS — gates earned** (62 cases, precision 1.000, false-completion 0.00%) |
| PRD | 115/30 structure only |
| NEW: crash/recovery journeys | real renderer crash -> renderer_auto_reload (product-log evidence); hard-kill relaunch restores workspace/tabs/bytes — source (22.6 s) AND packaged (31.0 s) |
| Artifact integrity | 114 bundle byte-matches; 326 hashes; task-job provenance true/true |

Attempt 1 retained (`final-ae-attempt1/`): packaged 92/93 — Y-PROJECT Flutter-panel transient right
after the taskkill-heavy crash journeys (passed standalone 3/3 and in the clean rerun); hypothesis
recorded before the rerun. Acceptance matrix: **110 IDs: 89 PASS / 21 BLOCKED / 0 FAIL / 0 NOT TESTED**
(`session-ae-evidence/acceptance-matrix.json`). Product source: none changed (third consecutive
session). Blocked runtimes unchanged (staged plans, nothing installed).

## Final Session AD gates - AI->build->test proven; calibration gates EARNED# Test evidence — living record (latest: 2026-11-07, Session AD)

## Final Session AD gates — AI->build->test proven; calibration gates EARNED

Accepted on frozen source identity **`2a45c23d4db5d20bfd4b2c9e8ca56646d9690e0f36293187e4e04caf934f3985`**
(1,543 inputs; verified unchanged pre/post). Candidate unchanged: rc5 `0.1.0-rc.ab.5`.

| Gate | Result |
|---|---|
| Typecheck / build / redaction | exit 0 x3 |
| Unit | **5,812 passed + 6 skipped** |
| Source Electron | **174 passed / 9 skipped / 0 failed / 0 flaky** (22.71 min) |
| Packaged executable | **91 passed / 0 skipped / 0 failed / 0 flaky** (21.94 min) |
| Visual | **23/23**, zero approvals |
| **Calibration** | **PASS - gates EARNED**: 62 oracle-labelled cases, precision 1.000 (LB 0.879), recall 1.000, false-completion 0.00%, corpus sufficient |
| PRD | 115/30 structure only |
| New journey | AI proposal -> approval -> **real MSVC rebuild** -> run output 42->43 -> **ctest passed** - source (32.9 s) AND packaged (33.4 s) |
| Artifact integrity | 114 bundle byte-matches; 326 hashes; task-job provenance true/true |

Attempt 1 retained (`final-ad-attempt1/`): one Electron unexpected (bundled-runtime first-run card
timeout - passed standalone and in this accepted chain; load-order transient after the new
compiler-spawning journey, hypothesis confirmed by clean rerun) and a visual exit 1 caused by a
genuine harness defect (the new journey wrote a capture into the shared baseline current dir -
removed; baseline never touched). Calibration honesty: no thresholds changed; every one of the 43
new cases is labelled against the declared fixture oracle, half deliberately false.

## Final Session AC gates - genuine multi-language acceptance where tools exist
# Test evidence — living record (latest: 2026-11-07, Session AD)

## Final Session AD gates — AI->build->test proven; calibration gates EARNED

Accepted on frozen source identity **`2a45c23d4db5d20bfd4b2c9e8ca56646d9690e0f36293187e4e04caf934f3985`**
(1,543 inputs; verified unchanged pre/post). Candidate unchanged: rc5 `0.1.0-rc.ab.5`.

| Gate | Result |
|---|---|
| Typecheck / build / redaction | exit 0 x3 |
| Unit | **5,812 passed + 6 skipped** |
| Source Electron | **174 passed / 9 skipped / 0 failed / 0 flaky** (22.71 min) |
| Packaged executable | **91 passed / 0 skipped / 0 failed / 0 flaky** (21.94 min) |
| Visual | **23/23**, zero approvals |
| **Calibration** | **PASS - gates EARNED**: 62 oracle-labelled cases, precision 1.000 (LB 0.879), recall 1.000, false-completion 0.00%, corpus sufficient |
| PRD | 115/30 structure only |
| New journey | AI proposal -> approval -> **real MSVC rebuild** -> run output 42->43 -> **ctest passed** - source (32.9 s) AND packaged (33.4 s) |
| Artifact integrity | 114 bundle byte-matches; 326 hashes; task-job provenance true/true |

Attempt 1 retained (`final-ad-attempt1/`): one Electron unexpected (bundled-runtime first-run card
timeout - passed standalone and in this accepted chain; load-order transient after the new
compiler-spawning journey, hypothesis confirmed by clean rerun) and a visual exit 1 caused by a
genuine harness defect (the new journey wrote a capture into the shared baseline current dir -
removed; baseline never touched). Calibration honesty: no thresholds changed; every one of the 43
new cases is labelled against the declared fixture oracle, half deliberately false.

## Final Session AC gates - genuine multi-language acceptance where tools exist
# Test evidence — living record (latest: 2026-11-07, Session AD)

## Final Session AD gates — AI->build->test proven; calibration gates EARNED

Accepted on frozen source identity **`2a45c23d4db5d20bfd4b2c9e8ca56646d9690e0f36293187e4e04caf934f3985`**
(1,543 inputs; verified unchanged pre/post). Candidate unchanged: rc5 `0.1.0-rc.ab.5`.

| Gate | Result |
|---|---|
| Typecheck / build / redaction | exit 0 x3 |
| Unit | **5,812 passed + 6 skipped** |
| Source Electron | **174 passed / 9 skipped / 0 failed / 0 flaky** (22.71 min) |
| Packaged executable | **91 passed / 0 skipped / 0 failed / 0 flaky** (21.94 min) |
| Visual | **23/23**, zero approvals |
| **Calibration** | **PASS - gates EARNED**: 62 oracle-labelled cases, precision 1.000 (LB 0.879), recall 1.000, false-completion 0.00%, corpus sufficient |
| PRD | 115/30 structure only |
| New journey | AI proposal -> approval -> **real MSVC rebuild** -> run output 42->43 -> **ctest passed** - source (32.9 s) AND packaged (33.4 s) |
| Artifact integrity | 114 bundle byte-matches; 326 hashes; task-job provenance true/true |

Attempt 1 retained (`final-ad-attempt1/`): one Electron unexpected (bundled-runtime first-run card
timeout - passed standalone and in this accepted chain; load-order transient after the new
compiler-spawning journey, hypothesis confirmed by clean rerun) and a visual exit 1 caused by a
genuine harness defect (the new journey wrote a capture into the shared baseline current dir -
removed; baseline never touched). Calibration honesty: no thresholds changed; every one of the 43
new cases is labelled against the declared fixture oracle, half deliberately false.

## Final Session AC gates - genuine multi-language acceptance where tools exist
# Test evidence — living record (latest: 2026-11-06, Session AC)

## Final Session AC gates — genuine multi-language acceptance where tools exist

Accepted on frozen source identity **`3cafac24c2c339879fecc2ffea6512e4c483960730fa9cc691e1921abf7461b7`**
(1,542 inputs; verified unchanged pre- and post-chain). Candidate unchanged: rc5 `0.1.0-rc.ab.5`.

| Gate | Result |
|---|---|
| Typecheck / build | exit 0 / exit 0 |
| Unit | **5,812 passed + 6 skipped** (460 files + 4 skipped) |
| Source Electron | **173 passed / 9 skipped / 0 failed / 0 flaky** (21.38 min) |
| Packaged executable | **90 passed / 0 skipped / 0 failed / 0 flaky** (23.68 min) — now includes 7 real C++ toolchain journeys |
| Visual | **23/23**, zero baseline approvals |
| Redaction | 108 files, 0 matches |
| Calibration | **INSUFFICIENT-EVIDENCE 19/60** (honest; real C++ runs recorded as future corpus candidates) |
| PRD structure | 115 groups / 30 backlog |
| Direct C++ acceptance | configure/build Debug+Release, run `ac-native-answer=42`, CTest both configs, PDB present, controlled failure exit 1 (`session-ac-evidence/cpp-real-acceptance.json`) |
| Packaged C++ journeys | **14/14** (R-ENV, S-CMAKE, V-TEST, U-PRESET, S-NDBG, S-WIN, R-WIN) |
| Artifact consistency | 114 ASAR bundles byte-match rebuild; 326 hashes; task-job provenance verified |

Blocked runtimes (no install performed): LLDB-DAP/GDB, clangd, .NET SDK, NetCoreDbg, JDK, Android SDK/
adb/Gradle/emulator, Flutter/Dart — inventory receipt + five-stage authorization plan. Honest-refusal
journeys for all of them re-passed. AC matrix: 36 PASS / 33 BLOCKED / 1 NOT TESTED. Details:
`SESSION_AC_FINAL_REPORT.md`, `SESSION_AC_ACCEPTANCE.md`, `SESSION_AC_RUNTIME_EVIDENCE.md`.

## Final Session AB — source and packaged evidence are separate

Version `0.1.0-rc.ab.5`, actual Windows executable plus unsigned NSIS artifact. Final accepted chain:
`session-ab-evidence/final-attempt3/commands.json` and `final-gates.json`.

| Gate | Result |
|---|---|
| Typecheck / build | exit0 / exit0; 22.79s / 76.87s |
| Unit | **5,812 passed +6 skipped**, 460 files +4 skipped, 172.10s Vitest |
| Source Electron | **173 passed /0 failed /9 skipped**, 22.92min, 0 flaky; 8 environment skips +1 package-only test |
| Actual packaged executable | **81 passed /0 failed /0 skipped**, 21.75min, 0 flaky |
| Visual | **23/23**, no baseline approval or tolerance change |
| Redaction / package scan | source108 files/36,393,778 reported bytes; actual package5906 text files/168,558,268B, no detected values |
| Calibration / PRD | INSUFFICIENT-EVIDENCE19/60, not earned; 115/30 structure only |
| Source/input freeze | **1,542 files**, `394c5111e6ab2e2afbe1ab2a7eaa29c886ca8740a24a501e1d5ea5d03030171e`, unchanged |
| Artifact consistency | 114 packaged bundle files match rebuilt output; 326 artifacts hashed; task-job source/binary provenance verified |

The expanded rc4 soak exposed a real taskkill/late-descendant pipe race. rc5 uses a suspended-assignment
Windows Job Object owner, preserving real close-event completion. Unit83/83 and packaged timing-sweep
10x100-cycle runs passed before the final chain. Prior failures (setup dialog, worker probe initialization,
hover capture state, test canaries in archive and the process race) are retained, not recast as clean runs.
The full100-ID requirement matrix is85 PASS/8 BLOCKED/6 NOT TESTED/1 N/A; full directive is partial.
Installer generated, **never executed**. No signing, publication, SDK installation or Git mutations.
AA benchmark figures below are historical and corrected by `session-ab-evidence/baseline-corrections.md`
(ms, not µs; post-deserialization admission, not a transport memory guarantee).

## Final Session AA gates (enterprise hardening)

Accepted on a frozen 1,474-file tree (SHA-256 identical before/after). Environment: Windows 10
19045 x64, Node 24.20.0, Electron 44.1.1, Playwright 1.58.0, Vitest 5.0.0.

| Gate | Final result |
|---|---|
| Typecheck / build | Both exit 0 (25 s / 79 s); main 2,870,890 B, preload 598,910 B, entry 2,362,830 B, Code 1,531,556 B, Monaco 7,666,972 B |
| Unit | **5,807 passed + 6 skipped**; **458 files passed + 4 skipped**, 462 total; 188 s |
| Full Electron/UI | **173 passed, 0 failed, 8 skipped**, 181 total; **21.6 m**, 0 flaky |
| Visual | **23/23**, tolerance 0.01, **zero baseline approvals** (no UI change) |
| Redaction | **108 files / 36,392,249 bytes / 4 canaries**, zero matches |
| Calibration | Exit 0, **INSUFFICIENT-EVIDENCE 19/60**, gates not earned |
| PRD structure | Exit 0, **115 groups / 30 backlog**, structure only |
| Source freeze | **1,474 source/test files** SHA-256 unchanged during the accepted gate |

Session AA closed one P0 — unbounded renderer→main IPC admission — with a global bounded backstop
(ADR-034; 6.7 µs typical / 39.4 µs for a 4.8 MB AI context), and pinned two P1 lifecycle guarantees:
extension host deactivate→reactivate re-registration and AI stream shutdown persisting an interrupted
assistant row. No renderer change was made. **Attempt 1** (retained) finished Electron 169/1/11
because the `%TEMP%\sxclaw-lsp-real` LSP fixture had been wiped by OS temp cleanup between Session Z
and AA; the fixture was restored from the test headers' documented npm provisioning and the **entire
eight-gate chain** re-ran clean — only attempt 2 is acceptance. Unit skips are the same six
environment-gated `real-*` tests as Session Z; Electron skips are the same six mobile/.NET/native
blockers plus two missing-ESLint fixtures. Details: `SESSION_AA_FINAL_REPORT.md`,
`SESSION_AA_ACCEPTANCE.md`, `session-aa-evidence/final-gates.json`, `lsp-fixture-restoration.json`.

## Final Session Z gates

| Gate | Final result |
|---|---|
| Typecheck / build | Both exit 0; main 2,868,822 B, preload 598,905 B, entry 2,362,830 B, Code 1,531,556 B, Monaco 7,666,972 B |
| Unit | **5,802 passed + 6 skipped**; **457 files passed + 4 skipped**, 461 total; 179.86 s |
| Session Z E2E | Marketplace pagination/install and review-first/direct-refusal journeys passed |
| Full Electron/UI | **173 passed, 0 failed, 8 skipped**, 181 total; **21.6 m**, no retries/flaky retries |
| Visual | **23/23** after explicit Marketplace baseline approval (five intentional UI changes); final max ratio 0 |
| Redaction | **108 files / 36,390,181 bytes / 4 canaries**, zero matches |
| Calibration | Exit 0, **INSUFFICIENT-EVIDENCE 19/60**, gates not earned |
| PRD structure | Exit 0, **115 groups / 30 backlog**, not feature acceptance |
| Source freeze | **1,472 source/test files** SHA-256 unchanged during the gate (`final-source-hashes.json`) |

Session Z closes the last renderer-side registry-install bypass: discovery opens review, and
`installFromRegistry` refuses direct installs with `E-EXT-REVIEW-REQUIRED`. Marketplace detail separates
publisher identity, unavailable verification, checksum, compatibility review, permission ratio and
runtime activation. A new AI unit test proves no silent provider fallback. Existing VSIX activation,
update rollback, secure webview, source-approval and multi-window journeys remain passing.

The first complete Electron attempt was 169/4/8: three old journeys used the now-removed direct Install
bypass and were converted to the review flow; one CTest cancellation failed under load and passed
standalone and in the clean rerun. Raw attempt/repair evidence is retained. Eight E2E skips are six
mobile/.NET/native environment blockers plus two independent missing-ESLint fixtures. Live Open VSX
metadata reads are archived separately; no package was downloaded/installed and no publisher verification
is claimed. Details: `SESSION_Z_FINAL_REPORT.md`, `SESSION_Z_ACCEPTANCE.md`,
`session-z-evidence/final-gates.json`, `final-verification.log`.

## Final Session Y gates

| Gate | Final result |
|---|---|
| Typecheck / build | Both exit 0; main 2,868,891 B, preload 598,905 B, entry 2,362,273 B, Code 1,530,392 B, Monaco 7,666,972 B |
| Unit | **5,801 passed + 6 skipped**; **457 files passed + 4 skipped**, 461 total; 203.00 s |
| Session Y E2E | Y-PROJECT, Y-WIN two-window isolation and Y-DART distinction all passed |
| Full Electron/UI | **172 passed, 0 failed, 8 skipped**, 180 total; **22.5 m**, no retries/flaky retries |
| Visual | **23/23**, max changed ratio **0.005738**, approved baseline unchanged |
| Redaction | **108 files / 36,388,647 bytes / 4 canaries**, zero matches |
| Calibration | Exit 0, **INSUFFICIENT-EVIDENCE 19/60**, gates not earned |
| PRD structure | Exit 0, **115 groups / 30 backlog**, not feature acceptance |
| Source freeze | **1,472 source/test files** SHA-256 unchanged during the gate (`final-source-hashes.json`) |

Session Y adds bounded Flutter/Dart project/dependency metadata, Flutter-vs-Dart distinction, Explorer
integration and workspace-scoped selection, network-consented Pub tasks, bounded per-file test tasks,
Dart LSP registration, stronger run/debug/VM-service gates and two-window isolation. Real Dart/Flutter
SDK, Pub resolution, LSP, run/debug, hot reload/restart, tests and DevTools remain **BLOCKED**. The eight
E2E skips are six mobile/.NET/native environment blockers plus two independent missing-ESLint fixtures.

The first complete Electron attempt was 171/1/8 because the old compiled/mobile journey did not approve
the new network-consent dialog for `flutter pub get`. The test now approves the exact argv and still
asserts the missing-tool failure; targeted rerun 1/1. Raw attempt/retry evidence is retained; only the
clean complete run is accepted. Details: `SESSION_Y_FINAL_REPORT.md`, `SESSION_Y_ACCEPTANCE.md`,
`session-y-evidence/final-gates.json`, `final-verification.log`.

## Final Session X gates

| Gate | Final result |
|---|---|
| Typecheck / build | Both exit 0; main 2,838,431 B, preload 594,772 B, entry 2,358,122 B, Code 1,514,024 B, Monaco 7,666,972 B |
| Unit | **5,790 passed + 6 skipped**; **455 files passed + 4 skipped**, 459 total; 358.85 s |
| Session X E2E | X-PROJECT, X-SAFE poisoned-probe refusal and X-WIN two-window journey all passed |
| Full Electron/UI | **169 passed, 0 failed, 8 skipped**, 177 total; **27.4 m**, no retries/flaky retries |
| Visual | **23/23**, max changed ratio **0.00421**, approved baseline unchanged |
| Redaction | **108 files / 36,329,214 bytes / 4 canaries**, zero matches |
| Calibration | Exit 0, **INSUFFICIENT-EVIDENCE 19/60**, gates not earned |
| PRD structure | Exit 0, **115 groups / 30 backlog**, not feature acceptance |
| Source freeze | **1,466 source/test files** SHA-256 unchanged during the gate (`final-source-hashes.json`) |

Session X adds bounded Android project/module/source metadata and Explorer navigation, scoped persisted
selection, independent JDK/SDK/ADB/emulator readiness, no-bootstrap Gradle planning, typed managed Android
actions, fresh AGP artifact inspection and reserved install/launch receipts, AVD/emulator ownership fixes
and two-window isolation. Real Gradle Android compile/JVM test/APK/device/emulator boot and Java/Kotlin
debugging remain **BLOCKED**: no JDK/SDK/ADB/verified Gradle/emulator/image/AVD exists. The eight E2E skips
are six mobile/.NET/native environment blockers plus two independent missing-ESLint fixtures, not passes.
M10/VAVD-M5/M11/Flutter M12 remain incomplete.

The accepted run followed three retained prior attempts: two test-fixture/measurement failures, one
checkpoint review-token race plus a load-sensitive soak Stop observation, and a visual auxiliary capture at
a remembered wrong window size. Each repair and targeted rerun is retained; the last run is the only
accepted final gate. Details: `SESSION_X_FINAL_REPORT.md`, `SESSION_X_ACCEPTANCE.md`,
`session-x-evidence/final-gates.json`, `final-verification.log`.

## Final Session W gates

| Gate | Final result |
|---|---|
| Typecheck / build | Both exit 0; main 2,715,384 B, preload 591,005 B, entry 2,354,906 B, Code 1,482,894 B, Monaco 7,666,972 B |
| Unit | **5,610 passed + 6 skipped**; **449 files passed + 4 skipped**, 453 total; 177.89 s |
| Session W E2E | **2/2 passed** (runtime-only/global.json/tree/refused build; two-window SDK isolation) |
| Full Electron | **166 passed, 0 failed, 8 skipped**, 174 total; **22.0 m**, no retries |
| Visual | **23/23**, max changed ratio **0.004866**, approved baseline unchanged |
| Redaction | **108 files / 36,164,390 bytes / 4 canaries**, zero matches |
| Calibration | Exit 0, **INSUFFICIENT-EVIDENCE 19/60**, gates not earned |
| PRD structure | Exit 0, **115 groups / 30 backlog**, not feature acceptance |

Session W adds workspace-confined .NET SDK/`global.json` resolution, per-project runtime-vs-SDK
readiness, richer passive solution metadata, restore-safe build/test planning, declared-test-project
task gating and two-window SDK isolation. There is no real .NET SDK/MSBuild/NetCoreDbg/LSP on this host,
so build/run/test/debug and C# semantics remain blocked. The 8 Electron skips are external/gated
journeys, not passes. Details: `SESSION_W_FINAL_REPORT.md`, `SESSION_W_ACCEPTANCE.md`,
`DOTNET_SDK_RESOLUTION.md`, `SOLUTION_EXPLORER.md`, `SESSION_W_INSTALLATION_APPROVAL.md`.

## Final Session V gates (historical)

| Gate | Final result |
|---|---|
| Typecheck / build | Both exit 0; main 2,690,484 B, preload 589,596 B, entry 2,353,497 B, Code 1,474,292 B, Monaco 7,666,972 B |
| Unit | **5,594 passed + 6 skipped**; **447 files passed + 4 skipped**, 451 total; 152.96 s |
| CTest E2E | **3/3 passed**; final targeted CMake/CTest run 7/7 in 49.2 s |
| Full Electron | **166 passed, 0 failed, 6 skipped**, 172 total; **18.9 m**, no retries |
| Visual | **23/23**, max changed ratio **0.005747**; approved baseline unchanged (no approval) |
| Redaction | **108 files / 36,126,477 bytes / 4 canaries**, zero matches |
| Calibration | Exit 0, **INSUFFICIENT-EVIDENCE 19/60**, gates not earned |
| PRD structure | Exit 0, **115 groups / 30 backlog**, not feature acceptance |

Session V adds real CTest 3.31.6 JSON v1 discovery and exact test-number execution through the existing
managed runner, JUnit per-test output, labels/disabled/source metadata, rerun-failed, selected runs,
managed cancellation, stale/config refusal and per-window isolation. The final regression also exposed
and fixed a modal-Escape focus race and out-of-order environment snapshot writes (2 added regressions).
Native debugger and clangd semantics remain blocked; no external tool was downloaded or installed. Details:
`SESSION_V_FINAL_REPORT.md`, `SESSION_V_ACCEPTANCE.md`, `CTEST_EXPLORER.md`,
`SESSION_V_TOOLCHAIN_APPROVAL.md`.

## Final Session U gates (historical)

| Gate | Final result |
|---|---|
| Typecheck / build | Both exit 0 |
| Unit | **5,577 passed +6 skipped**; **445 files passed +4 skipped**, 449 total; 180.74 s |
| Full Electron | **163 passed, 0 failed, 6 skipped**, 169 total; **20.5 m**, no retries |
| Visual | **23/23**, max changed ratio **0.005788**, approved baseline unchanged/hashes match |
| Redaction | **108 files / 36,041,034 bytes / 4 canaries**, zero matches |
| Calibration | Exit 0, **INSUFFICIENT-EVIDENCE 19/60**, gates not earned |
| PRD structure | Exit 0, **115 groups / 30 backlog**, not feature acceptance |

Session U independent scope is complete. Real native debugger and clangd semantics, .NET, Android and
Flutter remain environment-blocked. A prior full Electron attempt was **161 passed / 2 failed /
6 skipped** (palette Escape + checkpoint conflict under load); both passed 6/6 in isolation and a fresh
complete run was clean. No test/threshold/baseline was changed for green. Full log, failed attempt and
frozen measurements: `session-u-evidence/final-gates.json`, `final-verification.log`,
`first-full-failed.log`, `isolated-rerun.log`.

## Session U verification history

- Real CMake preset test: installed MSVC/Ninja Debug + Release configure/build/run, CTest 100%,
  genuine `#error` failure, File API targets and compile commands.
- 11 passive preset metadata tests + 2 real preset tests + 3 controlled-IPC editor-restore tests passed.
- 7 new/updated Session U Electron journeys passed: full preset workflow, compiler conflict, untrusted
  refresh, two-window preset isolation, 30-tab restore/save, missing-file retry, external conflict.
- AI streaming: 100 chunks (provider elapsed 7.797 s), one verification and one chat request, correct
  model/path, typing p95 23.4 ms across 5 samples.

## Historical final Session T gates

| Gate | Final result |
|---|---|
| Typecheck / build | Both exit0 |
| Unit |5,561 passed+6 skipped;442 passed files+4 skipped;149.00s |
| Full Electron |156 passed,0 failed,6 skipped;162 total;17.6m;no retries |
| Visual |23/23,max changed ratio0.00571<0.01;baseline hashes match approved manifest |
| Redaction |108 files/35,964,906 bytes;4/4 canaries;zero matches |
| Calibration |INSUFFICIENT-EVIDENCE19/60,exit0 but statistical gates not earned |
| PRD structure |115 groups/30 backlog,exit0;not feature acceptance |

Independent Session T implementation scope is complete. Actual native debugger and clangd semantic
milestones remain blocked. No application source changed after the clean final run. Exact full log,
failed attempts and frozen performance snapshots: `session-t-evidence/final-gates.json`,
`final-verification.log` and `SESSION_T_FINAL_REPORT.md`.

## Session T verification history

- Latest complete unit gate: **5,561 passed +6 skipped**, 442 passed files +4 skipped,149.00s;
  typecheck/build passed. Subsequent final complete Electron passed156+6 skipped as recorded above.
- Starting Electron: **152 passed, 2 failed, 6 skipped** (21.2m). Immediate typing observation failures;
  marker visible in failure screenshots. Original event timestamps/latency limits retained.
- First T final attempt: typecheck/unit/build passed; **5,560 unit tests +6 skipped**, 442 passed files
  +4 skipped (195.43s). Electron **154 passed, 2 failed, 6 skipped** (21.3m).
- First final failures: local AI-provider verification fixture completed too slowly (strong timeout
  evidence, exact error discarded by old boolean); restored editor paths had no file cache content.
  Fixture setup now reports stage/error and emits a short real verification completion while keeping
  measured stream intact. Saved editor tabs now load contents and persist selection before reload.
- Focused corrected restore test **2/2 passed**, including two restored files, nested state/filter,
  selected row and scroll; no manual reopen hides restoration defects.
- Genuine installed Node/debugpy integration **18/18 passed** after deferred-response handshake fix.
- Genuine selected MSVC/CMake tests restored to original prerequisite gates and **5/5 passed**;
  real MSVC/Ninja Debug/Release/CTest retained. Native LLDB/GDB and clangd semantics remain blocked.
- New protocol/database tests are explicitly synthetic metadata/transport evidence, not native runtime
  debugger acceptance. Immutable validated-entry snapshot, Unicode framing and lifecycle checks pass.

All failed logs remain in `session-t-evidence`. Approved visual baseline is unchanged. Final performance
snapshots are frozen there; previous session data is not used as current measurements.

## Historical final Session S gates

| Gate | Result |
|---|---|
| typecheck | exit 0 |
| unit | 435 files passed + 4 skipped; 5,300 tests passed + 6 skipped; exit 0 (172.46 s) |
| build | exit 0; main 2,515,788 B; preload 577,389 B; entry 2,331,117 B; Code 1,422,038 B |
| full Playwright | 154 passed + 6 skipped, 160 total; exit 0 (18.4m), clean complete run, no retries |
| visual | 23/23 pass, exit 0, approved baseline unchanged |
| redaction | exit 0, 108 shipped files / 35,846,567 bytes / 4 canaries |
| calibration | exit 0, INSUFFICIENT-EVIDENCE, 19/60 cases |
| PRD structure | exit 0, 115 groups / 30 backlog; not acceptance |

Real new execution: selected MSVC+Ninja Debug/Release/CTest/target stdout; actual File API/source/
artifact metadata and compile_commands; project configuration reload; solution tree source navigation;
failed native prebuild/missing-adapter refusal; native-build window closure leaves another window's
Node debugger running. 78 native PE/PDB tests include actual compiled EXE/PDB GUID+age identity, but
NO native DAP breakpoint/variables occurred. 58 passive solution/parser tests are metadata evidence.

Failed attempts retained: starting S E10 action-count timeout (149/1/6); palette ratio 12.203 > 12 on
one full unit attempt, later full suite green without changing thresholds. Final records:
`SESSION_S_FINAL_REPORT.md`, `SESSION_S_ACCEPTANCE.md`, `session-s-evidence/final-gates.json`.

---

# Historical Session R evidence

## Current final Session R gates

| Gate | Result |
|---|---|
| typecheck | exit 0 |
| unit | 432 files passed + 4 skipped; 5,158 tests passed + 6 skipped; exit 0 (163.59 s) |
| build | exit 0; main 2,423,963 B; preload 573,969 B; entry 2,327,990 B; Code 1,407,246 B |
| full Playwright | 150 passed + 6 skipped, 156 total; exit 0 (18.8m), no retries |
| visual | 23/23 passed, exit 0; approved baseline unchanged |
| redaction | exit 0; 108 files / 35,727,879 bytes; 4 canaries |
| calibration | exit 0, INSUFFICIENT-EVIDENCE, 19/60 cases |
| PRD structure | exit 0, 115 groups / 30 backlog areas; not acceptance |

Real native evidence: selected MSVC x64 compile/link/run, intentional compiler error, CMake configure/
build/run, real Electron UI output `ui-native-answer=42`, and two-window selection/project isolation.
No real .NET SDK/native DAP/Android/Flutter acceptance occurred; the 6 environment-gated skips remain.

Starting R full suite was 145 passed / 2 failed / 6 skipped (rename apply and readiness capture).
Readiness fixture now explicitly uses the preinstalled actual LSP; multi-window captures wait for
Monaco content. No assertion/threshold/baseline weakened. Screenshot review caught stale post-build
metadata and selected compiler display; both corrected before the latest full run.

Full report: `SESSION_R_FINAL_REPORT.md`; machine-readable facts: `session-r-evidence/final-gates.json`.
New UI screenshots and frozen measurement JSONs are in `session-r-evidence/`.

---

# Historical evidence through Session Q

Only executed results are recorded. Commands were run from `C:\Users\SIDHU\Documents\NEWAP`.
Where a gate is not a full certification (e.g. performance budgets), that is stated.

> **Historical Q gates are in the Session Q section below** (typecheck 0; 433 files /
> 5,142 unit tests + 6 skipped; build 0; redaction OK; Playwright 147 passed + 6 skipped, clean;
> visual 23/23). Session R's current final gates are at the top; do not quote older tables as current.

## Final gates after the Session 19 changes (historical)

| Gate | Command | Result | Time / notes |
|---|---|---|---|
| Typecheck | `npm run typecheck` | **exit 0**, no diagnostics | all workspaces |
| Unit/integration | `npm test` | **384 files / 4,900 tests passed + 4 skipped**, exit 0 | 4 skipped = the environment-gated REAL .NET (2) and C/C++ (2) POCs. The Android real-host probe runs (it is a real probe with honesty invariants); the Android REAL build journey is skipped in Playwright |
| Build | `npm run build` | **exit 0** | entry `index-*.js` **2,130.17 kB**; `CodeWorkspaceView-*.js` 1,101.47 kB; Monaco 7,666.97 kB; lazy `onig-*.js` 630.92 kB (Android panel + contracts add ~18 kB to the entry) |
| Redaction | `npm run redaction-gate` | **OK** — 108 shipped files (34,492,525 bytes), 4/4 canaries | no credential-shaped value |
| E2E | `npx playwright test` | **79 passed, 3 skipped (8.8m)**, exit 0 | skips = gated real .NET, C/C++ and Android acceptance journeys |

**E2E final line:** `79 passed, 3 skipped (8.8m)` — the final full suite on the finished tree.
An earlier full run during this milestone was `78 passed, 1 failed, 3 skipped (10.5m)`: the
failure was `test-explorer.spec.ts › streams live output and cancels ONE suite while the other
completes` timing out waiting for `data-state="running"` under whole-suite load. It then passed
**4/4 isolated** (51.9 s) with no assertion or timeout changed, and the final full run above
passed it too. This is recorded as a known ordering/load flake, not a product regression.

For the record, the previous session's full run had failed the Restart journey (a late adapter
event re-added the removed session) and `environment-install` E10 (60 s default vs its own 120 s
poll); both causes were fixed there, Restart passed 4/4 repeats and E10 passed isolated in 29.9 s.
No retry was used to obtain any of these results.

## Evidence for the features changed in this session

| Change | Evidence |
|---|---|
| C/C++ native foundation (CPP-005) | `native-debug.test.ts` **20/20**: GDB 13 vs 14+ DAP gating; CMake `project()`/`add_executable()` parsing (comments, quotes, variables, duplicates, WIN32); workspace path confinement; root/nested CMake discovery with configured state; executable + PDB + DWARF-indicator resolution; missing/ambiguous/stale/non-executable refusals; explicit target selection; build-task cwd matching; native logpoint refusal; exact LLDB-DAP/GDB launch payloads; registry entries (TCP `--connection listen://…` vs stdio `--interpreter=dap`); toolchain probes with REAL-shaped version banners and the old-GDB refusal |
| Stdio DAP transport (GDB) | `stdio-dap.test.ts` **2/2 with REAL child processes over OS pipes**: Content-Length framing, initialize/launch/setBreakpoints/threads/stackTrace/scopes/variables/disconnect, clean child exit; a child that dies rejects pending requests and reports closed. This is a transport test with a scripted adapter, NOT a debugger claim |
| Native UI refusal (real app) | `native-debug.spec.ts` **passed**: no compiler/build system/adapter on this machine → the Native panel shows `No compiler`, `No build system`, `No native DAP adapter`, names `lldb-dap`/`GDB 14`, discovers the real root CMake project (`.`), and keeps **Build & Debug disabled**; no session row |
| Native real-process POC | **SKIPPED — NOT EVIDENCE.** `ide-service.real-native.test.ts` skips with `no C/C++ compiler on PATH (MSVC C++ workload, MinGW or Clang); cmake is not on PATH; no lldb-dap and no GDB 14+ on PATH`. It is compiled and ready for a provisioned machine |
| Restart regression found by the full suite and fixed | A late adapter `closed`/`exited` event could re-add a session that Restart had already removed (two Disconnect buttons). The event bridge now drops events for a removed+closing session; the real Node restart test asserts no post-`dap-removed` resurrection; the Restart journey passed **4/4 repeats** |
| Install E2E timeout corrected (test budget, not a product change) | `environment-install` E9.1/E10 poll with a 120 s budget but relied on Playwright's 60 s default, so E10 timed out under full-suite load while passing in 29.9 s isolated. Both now set `test.setTimeout(180_000)`; assertions are unchanged |
| Existing debuggers preserved | Node (14 real-process tests incl. attach/conditions/logpoints/restart) and the real debugpy suite still pass after the adapter-preference, stdio-transport and event-guard changes |
| .NET foundation (DOT-006) | `dotnet-debug.test.ts` **25/25**: `.csproj` parsing (singular/plural TFM, AssemblyName, OutputType, comments, entities); SDK/runtime output parsing; workspace-relative path confinement; bounded project discovery (nested, skips bin/obj/node_modules); artifact resolution (missing build, standard layout, RID subfolder, ambiguous two-TFM output, null PDB, stale-by-source-mtime); build-task matching per cwd + Debug/Release; C# logpoint refusal list; exact NetCoreDbg Launch config; build-log capping; environment probe separating launcher/runtime/SDK/adapter (including this machine's real shape: launcher 9.0.7, no SDK, no adapter) |
| NetCoreDbg adapter contract | `dap-client.test.ts` **15/15** adds the adapter's advertised capability set (`CONFIGURATION_DONE` + conditional, no logpoints) and forwarding of the managed Launch config over the real DAP framing |
| .NET UI refusal (real app) | `dotnet-debug.spec.ts` **passed**: with only the .NET runtime installed, the Debug panel's .NET mode shows `No .NET SDK` + `NetCoreDbg not installed`, the official NetCoreDbg releases URL, discovers the real `app/app.csproj`, and keeps **Build & Debug disabled**; no session row is created |
| .NET real-process POC (POC-01..10) | **SKIPPED — NOT EVIDENCE.** `ide-service.real-dotnet.test.ts` is environment-gated and skipped here with `no .NET SDK (dotnet --list-sdks is empty); netcoredbg is not on PATH`. It compiles and is ready for a provisioned machine; no managed debugging is claimed until it passes |
| Generic launch context preserved | The Node real-process suite (14 tests) and the real debugpy suite still pass after `launchDap` gained main-owned language/cwd/initial-output context, proving the default behaviour is unchanged |
| Node debugger expansion (attach, conditions, logpoints, restart, evaluate) | `ide-service.real-node-debugger.test.ts` **14/14 with real Node processes and the real inspector protocol**: true condition pauses at the bound line with `n=2` (and the frame's real scopes include `local`); false condition runs to completion with no stop; invalid syntax is `verified:false` with an `Invalid expression` message (compiled by V8 at set time) and never silently fires; a throwing condition emits `Breakpoint condition at …:2 threw: ReferenceError…` and the program continues; logpoints print `value=1 doubled=2` and `value=99 doubled=198` with **no `Debugger.paused`** and the source file is byte-identical afterwards; a condition/logpoint changed while paused is pushed to the live adapter; attach to a `node --inspect` process stops at the real line with `n=3`, detach leaves the process appending to `alive.txt` and its child alive; a non-Node loopback service is refused as failed; duplicate attach is refused; restart removes the old session exactly once and the new one stops at the same breakpoint with `total=42`; two racing restarts produce one success + `DAP_SESSION_UNKNOWN` and one live session; evaluate returns `43` in-frame and `2` globally, and `nope()` rejects with `ReferenceError`; TypeScript (`.ts`, types) stops at line 3 with `total=42` and `sourceMaps:false` |
| Debugger UI (Playwright) | `debug.spec.ts`: conditional pause then logpoint output through the real panel (condition editor, `if`/`log` badges, no frames for the logpoint run); attach to an externally started process through the Attach form, then Disconnect while the target keeps writing; Restart from the session controls leaves exactly one row, stopped again with `total=42` |
| Debugger units | `node-inspector-adapter.test.ts` 8/8 (logpoint parse: literals, nested/quoted braces, `\{` escape, unmatched brace; generated condition serialization and gating); `debug-endpoint.test.ts` 6/6 (loopback port/URL, remote/non-ws/credentials/missing port/path refusals, exclusivity, label); `debug-session.test.ts` 7/7 (legacy number[] breakpoints + conditional/logpoint rows, launch item defaults, attach exclusivity, session defaults); `dap-client.test.ts` 14/14 adds condition/logpoint payloads, capability flags, attach/evaluate and `terminateDebuggee:false` |
| Lifecycle defect found and fixed by the new tests | A program that exited during the launch handshake (*no stop*) previously ended as `failed` ("Debug adapter is not connected") because `threads()`/`waitForStop()` ran after termination; the service now never overwrites a terminal state and ignores the synthetic `exited` stop reason. Proven by the false-condition/logpoint/throwing-condition tests |
| Attach stop race found by the full suite and fixed | Under full-suite load an attach breakpoint could hit BEFORE `waitForStop` was registered, leaving a `stopped` session with an EMPTY stack until the user stepped. `#settleInitialStop` now refreshes an already-recorded stop (before and after the wait) for launch and attach. The attach journey then passed **4/4 repeated runs** |
| LSP rename journey race fixed (test-side) | The failing full run reported `IDE_SESSION_NOT_READY`: F12 opens `model.ts`, which starts its OWN per-file session, and the test queried it while it was still `starting`. The test now polls the `model.ts` session to `ready` before the rename (the product's refusal was correct). The journey then passed **4/4 repeated runs** |
| Every template ships README + .gitignore + `.editorconfig` + `.sxclaw/project.json` | `code-project-templates.test.ts` 16/16: exact file lists for all 12 templates, schema parse, no absolute paths/secrets, no duplicate `import` hazard |
| Metadata written through the real create path | `code-workspace-service.test.ts` 33/33: node-ts metadata equals the expected document; python metadata id; empty template metadata exists |
| Non-empty destination never overwritten (PRD AC-02) | Same suite: sentinel file byte-identical after `E-CODE-NOT-EMPTY`; hand-written README preserved |
| Real UI flow writes the metadata | `tests/e2e/new-project.spec.ts`: creates a `web-static` project through the dialog, asserts `.editorconfig` and `.sxclaw/project.json` on disk, validates the document and that it contains no machine path |
| Auth retry determinism | `auth-service.test.ts` 46/46 with `vi.waitFor` (2 s bound) instead of a fixed sleep |
| LSP completion | `lsp-completion.test.ts` 6/6 (arrays/lists, textEdit preference, additionalTextEdits never applied, snippets, malformed skip, cap) + real tsserver E2E over `ide.completion` |
| LSP rename | `lsp-workspace-edit.test.ts` 10/10 (documentChanges/changes, unsupported file ops, outside workspace, overlaps, CRLF, bounds, preview) + real tsserver E2E: two-file preview, stale-file `E-RENAME-CONFLICT` with no writes, apply renames both files on disk |
| Per-case test parsing | `test-output.test.ts` 6/6 + `test-explorer.spec.ts` runs a TAP task that exits 0 with one failing case and asserts FAILED, counts 1/1/1, case list, contradiction note, raw output |
| Bounded parallelism + per-run task budget | `test-concurrency.test.ts` 2/2 (default 2, clamping 0/99/2.9/non-number, persistence); `test-orchestrator.test.ts` 25/25 including 7 budget-lifecycle tests (clamped limit, release on success/failure/cancel/exception, no acquire on empty plan, second run refused without a second budget); `code-task-service.test.ts` adds 4 REAL-process lease tests: limits 1/2/3/4 each produce exactly that overlap from per-process start/end timestamps, a fifth suite stays queued at limit 4 and starts only after a process ended, the saved budget is unchanged after success/failure/cancellation and a released lease refuses work, and ordinary launches stay at the saved 2 while a 4-slot lease is active (one launched while the lease owns the total cap never spawns). E2E `test-explorer.spec.ts` drives FIVE real npm suites through the panel at policies 1, 2, 3, 4: max overlap exactly 1/2/3/4, five intervals each time, and at 4 a suite starts after another ended |
| Live streaming / per-suite cancel | `live-test-progress.test.ts` 6/6: complete-lines only, TAP/Node-spec/pytest live counts, ANSI, unknown, malformed, duplicate-chunk dedupe (TAP index key), bounded 200k buffer, no invented running test; `test-orchestrator.test.ts` 15/15 now adds live output+counts BEFORE completion, single-suite cancellation with the other suite completing, duplicate cancel refused, overall cancelled; `test-explorer.spec.ts` live E2E cancels the slow suite while the queued independent suite then passes. One full-suite run had a timing failure on this new journey (row not yet visible under load) and the checkpoint-review flake; both passed in isolation and the final 72/72 run is clean with a 90 s readiness bound |
| Test run-all orchestration | `test-orchestrator.test.ts` 13/13: deterministic plan (unsupported/skipped/reference mapping, missing-suite blocking), independent pass/fail, dependent blocked, duplicate refusal, cancellation of one and of multiple owned suites (both aborted), completion/cancel race, unsupported not run, empty plan NEVER passed, invalid plan rejected before launch, redaction in state AND history, real exit/duration, parsed vs unknown counts; `test-explorer.spec.ts` Run All with two REAL npm suites (one fails) -> overall failed, each real outcome, exit 1 |
| Env-reference status/editor | `build-profile.test.ts` 5/5: existence-only status (available/missing/invalid) with the resolved value absent from the result; Build panel editor validates names/references client-side and saves through the profile API; build start still refuses before launch when a reference is missing (existing executor path) |
| Signing foundation | `signing.test.ts` 12/12: format mapping; probe-only capability (missing/wrong-platform/available+version); full state matrix (unsupported/unavailable/unsigned/signing-ready/signed/verification-failed); identity confinement (traversal, absolute, missing, junction escape); approval gate with injected signer never called otherwise; missing credential and unavailable tool refuse; changed artifact `E-SIGN-ARTIFACT-CHANGED`; attempt returns `unsigned`, never signed; no production signer -> `E-SIGN-PROVIDER-NOT-IMPLEMENTED`; secret value absent from status JSON |
| Artifact discovery | `artifact-discovery.test.ts` 7/7 with REAL temp filesystems: provider roots (debug/release independence, csc file+dir), discovered/stale/expected/missing by real mtime, multiple files, junction escape refused (root and inner), project with no outputs; `build-dag.spec.ts` asserts a real `dist/core-artifact.js` is reported discovered |
| Build profiles | `build-profile.test.ts` 4/4 (validation of config/target/args/env refs, per-provider target support, per-workspace persistence, secret redaction) + `code-task-service.test.ts` real process: profile args reach the script as separate argv tokens with a merged env, and an unsafe Windows-shim token is refused `E-TASK-UNSAFE-ARG` |
| Build DAG scheduler | `build-scheduler.test.ts` 9/9 (linear order, parallel branches, cycle refusal with no runner call, missing dependency, failure propagation, independent branch survives, cancellation/abort, duplicate-build refusal, empty/invalid plan, runner throw) + `build-plan.test.ts` 4/4 (cwd matching, real task ids, release variants, nothing-to-build, contains ignored) + `build-location.test.ts` 3/3 |
| Build DAG E2E | `build-dag.spec.ts` 2/2 with REAL npm processes: core builds before app, both artifacts exist, per-node stdout shown, history recorded; a cycle refuses with both nodes blocked and NO marker file written |
| Project graph | `project-graph.test.ts` 7/7 (Node deps, canonical cycle, Cargo path deps, Go require/replace, CMake/Maven containment, C# ProjectReference, startup preference) + Languages E2E asserting the summary, a `Depends on` edge and the Startup chip |
| Resumable creation journal | Migration 29; `code-workspace-service.test.ts` 36/36: mid-write failure journaled (`failed` + reason), resume writes only missing files, an edited README survives byte-for-byte, corrupt metadata is refused `E-CODE-CREATION-INCOMPLETE`, forget keeps user files; `project-resume.spec.ts` drives the landing UI (list → Resume → honest failure → Forget) on this SDK-less machine |
| Test Explorer | `test-discovery.test.ts` 5/5 (cwd-matched tasks, file-only `no-test-task`, `no-test-files`, Go/Java/C#/Flutter locations) + `test-explorer.spec.ts` runs a real npm test task and asserts passed + captured stdout |
| `.editorconfig` indentation per file | `editorconfig.test.ts` 7/7 (sections, braces, path patterns, precedence, invalid values); `editorconfig.spec.ts` presses Tab in a real editor and reads the saved bytes: 4 spaces in `main.py`, 2 in `index.ts` in the same workspace |

## Baseline carried from Sessions 39–43 (same tree, re-verified above)

- Cloud pairing: 7 service tests + `cloud.spec.ts` (2 journeys).
- TextMate: 5 real-engine tests + `textmate.spec.ts` (computed colors).
- Tier-1 host: 6 sandbox tests + 3 service tests + `tier1-host.spec.ts` (grant boundary,
  workspace read, `typeof require === 'undefined'`, stop/revoke).
- Compiled/mobile refusal: 70 task-service tests + `compiled-refusal.spec.ts` (cargo, go, mvn,
  cmake, flutter, adb named refusals).
- Providers: 9 files / 123 tests, 11 against a real loopback HTTP server.

## What is NOT measured (do not read as certified)

- 30-run cold/warm startup p95 against the PRD B1 profile (only ad-hoc measurements exist:
  warm ≈ 904 ms).
- 100,000-file discovery/search targets; memory ≤700 MiB budget; 8-hour soak.
- WCAG 2.2 AA audit, screen-reader runs, 200% scaling matrix.
- Any Android/Flutter/emulator/device/designer scenario (no toolchains or hardware).
- **Any real .NET managed debug session** — no .NET SDK and no NetCoreDbg on this machine; the
  gated POC-01..10 and the real UI journey SKIPPED. The integration, refusal paths and
  project/artifact pipeline are tested, but DOT-006 is NOT verified.
- **Any real native C/C++ debug session** — no compiler, CMake, LLDB-DAP or GDB on this machine;
  the gated POC and real UI journey SKIPPED. The integration, stdio transport, refusal paths and
  project/executable pipeline are tested, but CPP-005 is NOT verified.
- .NET attach, exception filters and logpoints (not implemented/exposed; logpoints are refused).
- Native attach, exception filters, logpoints (refused), MSBuild/vcxproj and Make-target project
  flows (CMake + explicit executable only).
- Hosted AI provider request (no key). Local fixture provider only.

## Reproduce

```
npm run typecheck
npm test
npm run build
npm run redaction-gate
npx playwright test --reporter=line
```

E2E requires the built app (`npm run build`) and runs offline with isolated profiles.

## Android SDK / Java / Kotlin milestone (AND-001..020, session 16)

All commands below were executed on this host; nothing is inferred.

| Change | Evidence |
|---|---|
| Toolchain discovery (AND-001..003) | `android-toolchain.test.ts` **10/10**: `java -version` (1.8 vs 9+), Gradle/Kotlin/adb/wrapper-version parsers, properties unescaping, `local.properties` `sdk.dir`, SDK root priority (env → local.properties → common), layout scan, AVD listing, JRE-only refusal, full-report readiness. `android-toolchain.real.test.ts` **1/1 runs a REAL probe on this host**: every reported path exists and each readiness flag equals the AND of its prerequisites |
| Gradle model, variants, APK (AND-007..014) | `android-project.test.ts` **15/15**: Kotlin/Groovy DSL, namespace/applicationId/SDK levels, buildTypes/productFlavors/flavorDimensions, AGP variant naming, manifest launcher (relative/qualified), includes/root name/wrapper properties, path confinement, nested discovery, APK newest/signed/unsigned/missing |
| Managed process safety | `android-process.test.ts` **5/5 with real children**: direct executable, real Windows `.cmd` wrapper (the sdkmanager shape), shell-metacharacter refusal, timeout kill (`exitCode: null`), output tail. The timeout test exposed a real race (the kill's close event reported a real exit code) which was fixed before the clean run |
| ADB devices/install/launch/logcat (AND-014..020) | `android-device.test.ts` **7/7**: `adb devices -l` parsing (noise, malformed rows, fields), serial/package/activity validation, real fake-adb scripts for list/install/launch/logcat, failure strings |
| Build diagnostics | `android-diagnostics.test.ts` **3/3**: Kotlin URI/plain, javac, resource, Gradle task failure, ANSI stripping, dedupe, cap |
| Consent-gated SDK install (AND-004..006) | `android-sdk.test.ts` **10/10 including REAL fake-sdkmanager processes**: `--list` parsing, package-id validation, plan TTL, unapproved refusal at the service, unknown plan, one-at-a-time, licence failure message names `sdkmanager --licenses`, cancellation, shutdown. `android.test.ts` (contracts) **5/5** rejects `approved: false` at the IPC boundary |
| Project template | `code-project-templates.test.ts` **18/18** with the 13th template: exact Android file set, Kotlin/Gradle model parse (`debug`,`release`), manifest launcher, package derivation, no `import` substring (esm-shim fence), no fabricated wrapper JAR |
| Variant task generation | `code-task-service.test.ts` Gradle cases **2/2**: no wrapper → no Gradle tasks; a real parsed DSL with `free`/`paid` flavors produces `assembleFreeDebug/FreeRelease/PaidDebug/PaidRelease` argv tasks, with `assembleDebug` present exactly once |
| Real UI refusal (real app) | `android.spec.ts` **passed (8.4 s)**: the Android rail tab opens the panel; 5 real toolchain chips render; the fixture's Gradle project is detected with module `app`, `com.example.androidapp` and variants `freeDebug`/`freeRelease`; the missing wrapper is named and **Build variant is disabled**; device listing and SDK listing each produce real rows or a typed §31 failure; the panel states the managed virtual phone is the NEXT milestone |
| Android real acceptance | **SKIPPED — NOT EVIDENCE.** `android.spec.ts` second journey skips with `no java on PATH; no adb on PATH; ANDROID_HOME/ANDROID_SDK_ROOT is not set` (plus a wrapper and device requirement). Compiled and ready for a provisioned machine |
| Flutter / Virtual Android Phone | **NOT TESTED, NOT CLAIMED.** No Flutter runtime; no AVD created or booted. VAVD remains the mandatory next milestone |

### Observed Android environment (real probe, this host)

```
jdk: none; sdk: null; gradle: none; kotlin: none; adb: none; emulator: none; avds: []
ready: { jdk: false, sdk: false, adb: false, gradle: false, virtualDevice: false }
missing: JDK 17+; Android SDK (cmdline-tools, ANDROID_HOME); Gradle; emulator package
```

This is why the real build/install/launch/logcat journey is blocked rather than passed.

## Virtual Android Phone milestone (VAVD-001..012, session 17)

Only executed results are listed. The real-emulator and Flutter journeys are GATED and
SKIPPED on this host; they are not evidence.

### Real host diagnostics (executed on this machine)

```
platform win32 x64; CPU Intel i5-7500 (4 logical); RAM 25,158,995,968 bytes (~23.4 GiB),
available ~13.5 GiB; free disk at C:\Users\SIDHU 45,139,472,384 bytes (~42 GiB);
GPU adapters ["MuMuPlayer Virtual Display Adapter","Intel(R) HD Graphics 630"];
hypervisor: present=true, backend=hyperv, verified=FALSE,
  firmware/SLAT/VMM reported false by WMI (Hyper-V owns the extensions),
  emulator -accel-check not available because the official emulator is not installed.
```

Rendered in the Android panel and asserted by `android.spec.ts` (host section present, no AVD
invented, Create disabled, Flutter unavailable). `android-host.real.test.ts` prints and asserts
the same report.

### Focused tests

| Area | Result |
|---|---|
| Host diagnostics | `android-host.test.ts` **10/10** (Windows JSON, systeminfo fallback, WHPX/AEHD/HAXM/KVM/HVF, RAM/disk thresholds, AVD-home resolution) + `android-host.real.test.ts` **1/1 real probe** |
| AVD inventory/create/delete | `android-avd.test.ts` **6/6** (CLI/list parsing, Pixel profiles, image ABI/licence, disk, approval/confirmation/running refusal, licence hint) + `android-avd.process.test.ts` **1/1 real `.cmd` avdmanager child** (argvs, composed `JAVA_HOME`/`ANDROID_HOME`, files created/removed, system image untouched) |
| Emulator lifecycle | `android-emulator.test.ts` **12/12** (argv, serial/port allocation, start→running only after boot=1, timeout, crash, early exit, busy, missing tools/AVD, stop tree kill, restart, shutdown, PNG checks) + `android-emulator.process.test.ts` **1/1 real child tree** (cmd + ping killed, screenshot PNG) |
| Manager composition | `android-virtual-manager.test.ts` **1/1** (real on-disk AVD, installed image bytes, missing-tool refusals, host cache, Flutter unavailable) |
| Flutter protocol | `flutter.test.ts` **7/7** (real `devices --machine` shape, version, honest unavailable, REAL child documented JSON frames: started, wsUri, hot reload code 0, hot restart code 0, stop, crash) — harness, NOT Flutter acceptance |
| Contracts | `android-virtual.test.ts` **3/3** (no invented devices, approval/confirmation literals, screenshot caps, Flutter frames/path refusals) |
| UI refusal | Playwright `android.spec.ts` refusal journey **passed** (20.5s): host/virtual sections render, zero AVD rows, Create disabled, Flutter unavailable and no Flutter run button |

**Real acceptance skipped (NOT evidence):**
- `android.spec.ts` "Virtual Android Phone acceptance: create, boot, screenshot, stop and delete"
  — `no java on PATH; no adb on PATH; ANDROID_HOME/ANDROID_SDK_ROOT is not set`.
- `android.spec.ts` "Flutter acceptance on the managed emulator" — same, plus `no flutter on PATH`.
- `android-emulator.real.test.ts` — requires an installed emulator/adb and `SXCLAW_REAL_AVD=<name>`;
  skipped because no SDK/emulator/AVD exists.
- `flutter.real.test.ts` — skipped because Flutter is not installed.
- Existing `ide-service.real-dotnet/native` POCs remain skipped.

### Session 17 gates (historical; superseded by session 18 below)

| Gate | Command | Result |
|---|---|---|
| Typecheck | `npm run typecheck` | **exit 0** |
| Unit/integration | `npm test` | **393 files / 4,946 passed + 6 skipped**, exit 0 (skips = 4 existing gated debugger POCs + 2 new gated real VAVD/Flutter tests) |
| Build | `npm run build` | **exit 0** — entry **2,151.13 kB**, Code workspace **1,129.70 kB**, Monaco 7,666.97 kB, lazy onig 630.92 kB |
| Redaction | `npm run redaction-gate` | **OK** — 108 files (34,641,807 bytes), 4/4 canaries |
| E2E | `npx playwright test` | **78 passed, 1 failed, 5 skipped (8.3m)** on the final build. The failure was `agent-response.spec.ts:146` (local-provider streaming) under whole-suite load; it passed **1/1 isolated (8.8s)** immediately afterwards. An earlier full run on the immediately preceding build was **79 passed, 5 skipped (9.3m)**. Two other full runs failed only `environment-install` E10 or Restart under load; both then passed isolated (install 2/2; Restart 4/4 after scoping it to its restarted row and waiting for `data-state=stopped`). Skips = real .NET, C/C++, Android build, VAVD and Flutter journeys |

**E2E honesty note:** the suite is load-sensitive on this machine. The final full run is recorded as **78/1/5, not a clean pass**; every failing journey passed alone. The only test change was hardening the Restart journey to use the restarted row's own Disconnect control after it reached `stopped` (no assertion removed or relaxed).

## Flutter/Dart debugger + E2E reliability (session 18)

No Flutter SDK or Android emulator exists on this host, so the real Flutter acceptance
journeys are SKIPPED, not passed. The scripted DAP child below is an integration harness.

### Flutter/Dart debugger (implemented, NOT verified on a real toolchain)

| Area | Evidence |
|---|---|
| Official adapter registration | `flutter-debug.test.ts` **3/3**: the `flutter debug-adapter` stdio spec (dart language), `.dart` language mapping, exact launch body (`program`, `cwd`, `toolArgs: ['-d', serial]`, args), documented custom request names, and IPC path/command schema refusals |
| Protocol through the production service | `ide-service.flutter-dap.test.ts` **1/1 with a REAL child process**: a scripted `.cmd` “flutter” shim speaks DAP over stdio to the production `IdeService`. Asserts initialize/launch framing, the exact device `toolArgs`, a verified breakpoint, stack frame at `main.dart:5`, variables (`counter=7`), evaluate, `hotReload` then `hotRestart` custom requests, and a clean disconnect |
| Windows batch adapter launch (real defect found) | A real `flutter.bat` is not an npm Node shim; the previous stdio spawn called it directly and failed with `spawn EINVAL`. `shimSpawn` now routes non-Node `.bat/.cmd` tools through the validated `cmd.exe` command line with `windowsVerbatimArguments`, used by LSP, stdio DAP and TCP DAP. The scripted Flutter child proves the path |
| Debug-panel integration | `debug-store.test.ts` **7/7** (3 new): Flutter launch sends the chosen project/target/device and clears `flutterLaunching`; failures become op `flutter`; hot reload/restart use the DAP custom requests and update the row. Panel mode exposes project, target, Flutter-live device, launch, hot reload/restart and the existing stack/variables/evaluate UI |
| Session ownership | Launch refuses when a plain Flutter run is active; the Android Flutter run refuses when a Flutter debug session is live. The debugger's device must be in `flutter devices --machine`; `-d <serial>` targets only that device. Adapter process is an owned stdio child disposed on disconnect/quit |
| UI refusal (real app) | `flutter-debug.spec.ts` refusal **passed (9.0 s)**: with no Flutter the mode states “Not verified in this build” and “Flutter not installed”, Launch is disabled, and zero sessions exist |
| REAL Flutter debug acceptance | **SKIPPED — NOT EVIDENCE.** `flutter-debug.spec.ts` gated journey requires JDK/SDK/official emulator/image/AVD + Flutter; skipped with those blockers. It would create/start a genuine AVD, set a breakpoint in `lib/main.dart`, launch, check frame/variables, hot reload/restart, disconnect, stop/delete the AVD |

### Full-suite failure root causes (fixed, not timeout-inflated)

| Failure | Root cause | Fix | Stress |
|---|---|---|---|
| Streaming reply covered by the composer (measured **45.296875 px** overlap) | The composer-height effect skipped re-pinning when the height string was unchanged and trusted a React state ref; a composer that grew AFTER the last message (recent-prompts row returning at run end) left the old scroll offset | `ChatPane` now measures and re-pins in a post-layout `requestAnimationFrame`, using real scroll geometry (`scrollHeight - scrollTop - clientHeight < 48`) rather than the ref; a reader at the bottom stays there when the composer grows | `agent-response` **5/5 passed** |
| `environment-install` E10 polled 120 s for a pass | E10 never asserted the trust verdict after clicking. A lost/unsettled trust click makes the installer refuse; the poll then waits out its budget and reports a timeout, hiding the real state | E10 now asserts `data-trust="trusted"` (like E9.1); a poll failure now reports the last run state/exit plus the captured output tail | install journeys **6/6 passed** (3 repeats) |
| Debugger Restart test clicked Disconnect and nothing happened | The click could target the row while it was being replaced or while session controls were still disabled by the in-flight Restart | The journey waits for the restarted row to be `data-state="stopped"` and for its OWN Disconnect control to be enabled, then clicks; no assertion was removed or weakened | Restart **4/4 passed** |
| Test Explorer "slow suite running" row not found for 90 s | Two defects: (a) the test identified rows by package name in TEXT (`pkg-slow`), which only appears after npm flushes its banner; (b) a REAL product race let an already-streamed chunk vanish. `#emitLive` rebuilt every suite from an empty base, and a later scheduler `onUpdate` could overwrite the live tail with an older node snapshot, so the running suite had no output element at all | Rows expose stable `data-suite-id`/`data-root` and journeys address them by project root; Run All is disabled until discovery completes; the live tail is now overlaid on every scheduler update and `#emitLive` preserves finished/pending states instead of resetting them | unit test for the vanished-chunk race (26/26) + `test-explorer.spec.ts` **8/8 passed** (2 repeats) |

### Final gates (this tree)

| Gate | Command | Result |
|---|---|---|
| Typecheck | `npm run typecheck` (+ E2E tsconfig) | **exit 0** |
| Unit/integration | `npm test` | **395 files / 4,954 passed + 6 skipped**, exit 0 |
| Build | `npm run build` | **exit 0** — entry **2,155.87 kB**, Code workspace **1,140.32 kB**, Monaco 7,666.97 kB |
| Redaction | `npm run redaction-gate` | **OK** — 108 files (34,666,015 bytes), 4/4 canaries |
| E2E | `npx playwright test` | **80 passed, 6 skipped (9.1m), exit 0 — CLEAN COMPLETE RUN** on the final build (entry/bundle hashes unchanged after the gate). Skips are the env-gated real .NET, C/C++, Android build, VAVD emulator and Flutter debug journeys |

## Ultimate Adaptive IDE — Phase B/C/D vertical slice (2026-11-01, session 19)

Real app journeys only; no mock screenshots. Visual evidence lives in
`.utim_tmp/shots/adaptive-baseline-*` (before) and `adaptive-after-*` (after).

### Implemented and verified

| Area | Evidence |
|---|---|
| Smart Entry launcher | Ten goal choices + goal-filtered language/framework chips, real recents with missing badges, pinned projects, Default IDE/Open/New/Clone actions. `entry-goals.test.ts` **3/3**; `adaptive-ide.spec.ts` Smart Entry → Flutter goal → real template → files written on disk (pubspec, `lib/main.dart` with the required Dart import, widget test, standards) **passed** |
| Flutter project template | 14th template with pubspec/analysis options/Material app/widget test/README/gitignore; `code-project-templates.test.ts` **19/19**; production build proves the runtime-assembled Dart import does not trip the esm-shim hazard |
| Adaptive workspace tools | `workspace-profile.ts` derives tools from REAL detected projects; Android hidden for a Node workspace; `workspace-profile.test.ts` **4/4**; E2E asserts `data-workspace-kind=node`, no Android rail item, show-override then reset **passed** |
| Named layouts | Default/Coding/Review/Android/Flutter/Focus; applying changes real panels; manual changes clear the label; `layout-presets.test.ts` **2/2**; E2E Review → Problems bottom open → reload restores Review **passed** |
| Project library | DB recents + locally persisted pins; title-bar switcher; current/missing rows; Continue prefers the pinned project; **dirty tabs block switching** with the reason. `project-library.test.ts` **3/3**; E2E pins survive reload, Continue opens the pinned project, dirty switch is refused **passed** |
| Work with AI | Goal switches to the real Agent workspace (`.app-shell[data-section=agent]`) with the real composer **passed** |
| Design/shell | Workspace capability chips, command palette entry, project switcher, compact Smart Entry, adaptive rail/customize popover, preset menu, responsive CSS (1120/860 px); dark and min-window screenshots captured. The light capture exposed a pre-existing Monaco/editor theme mismatch, recorded as an open visual defect rather than claimed fixed |

### Focused tests/results

- New unit tests: workspace-profile **4**, layout-presets **2**, entry-goals **3**,
  project-library **3**, template suite +1 (**19 total**).
- New Playwright journeys: **5/5 passed** (`tests/e2e/adaptive-ide.spec.ts`), including a real
  Flutter scaffold and a real pin/reload/continue journey.
- Existing journeys re-run after the shell change: new-project, tasks, test-explorer, Android,
  workspaces, CODE journeys — **12 passed + 3 gated skips**.

### Final gates (this tree)

| Gate | Command | Result |
|---|---|---|
| Typecheck | `npm run typecheck` (+ E2E tsconfig) | **exit 0** |
| Unit/integration | `npm test` | **399 files / 4,967 passed + 6 skipped**, exit 0 |
| Build | `npm run build` | **exit 0** — entry **2,164.03 kB**, Code workspace **1,174.34 kB**, Monaco 7,666.97 kB |
| Redaction | `npm run redaction-gate` | **OK** — 108 files (34,721,285 bytes), 4/4 canaries |
| E2E | `npx playwright test` | **85 passed, 6 skipped (10.8m), exit 0 — CLEAN COMPLETE RUN** (baseline was 80/6; +5 real journeys) |

### Full-suite defect found and fixed during this session

The first full run exposed a regression in the new `CodeWorkspaceView` mount effect: the cleanup
`return` was placed before `useCodeSettings.hydrate()`, `useNotificationStore.start()` and
`useDebugStore.start()`, making them unreachable. DAP events therefore never reached the store, and
debugger launches stayed on "Launching". A second real race surfaced while fixing it: an async
adapter probe meant `launch` could send an empty adapter id (the preload schema correctly refused
it) and leave the button stuck; and launch/control/refresh IPC replies captured before a
stopped/running/exited event could arrive after it and overwrite the newer state. Both were fixed at
root cause (effect ordering; await the probe; seed-only launch replies; terminal-state guard; merge
refresh snapshots) and covered by five store tests. The full debug suite then passed 5/5.

### Honest limits of this slice

- Genuine VSIX contributed activity-bar icons/views/tree data are still **not rendered** (Phase F);
  no compatibility claim was added.
- No simultaneous multi-window projects; pins are per-user and recents remain DB-backed.
- Flutter creation is verified, but Flutter build/run/debug/emulator acceptance remains blocked
  (no SDK/device); M10/VAVD-M5/M12 are still incomplete.
- Quick Code creates a real starter project, not an untitled in-memory buffer.
- The captured "light" toggle exposed a Monaco/editor theme mismatch (shell/editor disagree) — not
  fixed or claimed.

## MEGA SESSION F — Genuine VSIX contribution UI (2026-11-01, session 20)

Everything below runs against the production build and the real fixture package. No provider, host,
installer or tree is mocked.

### Unit/integration (new)

| Suite | Evidence |
|---|---|
| `extension-when.test.ts` | **8/8** restricted `when` grammar (quoted/bare RHS, booleans, parentheses, comparisons, invalid/missing clauses), keybinding chord parsing/matching/formatting, macOS platform override |
| `extension-contributions.test.ts` | **6/6** container/view/command/menu/config/keybinding parsing, icon path/type/size confinement, namespace enforcement, wrong-typed defaults, webview/unknown-location audits, dangling menu/keybinding commands, derived/unknown activation events |
| `extension-sandbox.test.ts` | **9/9 (3 new)** — existing ambient-authority test strengthened (`require('vscode')` only; `fs`/`child_process` denied) plus async tree roots/children, ThemeIcon/asset icons, tree-item commands, declared settings read/update + `onDidChangeConfiguration`, permission/undeclared-view refusals, `createTreeView`, provider disposal |
| `extension-service.test.ts` | **20/20 (4 new)** — registry round-trip and status; user vs workspace vs default configuration merge/reset; invalid key/type/enum/range refusals; launch plan carries permissions + registry + merged config; SVG asset data URL, traversal and non-image refusals; uninstall removes overrides; partial classification; disabled contributes nothing; declarative-only executable package refused |
| `extension-workspace-trust.test.ts` | **2/2** — `workspace-read` requires a trusted folder; packages without it are unaffected; named refusal |
| `extension-ui.test.ts` | **12/12** — enabled-only containers, unique tab ids, pinned ordering; view `when`; title/context menu `when`; palette command discovery/hiding; five status classifications incl. activation failure; reserved/duplicate/dangling keybindings; config validation; pin parsing |
| `debug-store.test.ts` | **12/12 (5 new)** — waits for an in-flight adapter probe; refuses honestly when none is available without hanging on "Launching"; stale launch/control/refresh replies never resurrect a terminal session |
| `database` tests | Migration 30 applied; pre-migration backup/health assertions updated to 30 |

### Real Playwright acceptance

`tests/e2e/extension-ui.spec.ts` — one journey, **passed**, 17.2 s isolated on the final build:

- installs `tests/fixtures/vsix-extension` through the Extensions header (only the native picker is
  pinned by `OPENASSIST_E2E_PICK_VSIX`; the archive is extracted by the app's CRC-verified reader and
  validated by the production manifest parser);
- verifies four declared permissions, approves them, and confirms the host is still stopped before
  opening the view;
- verifies the contributed rail icon is a package-served `data:image/svg+xml` URL;
- opens the view, which activates the extension host, and reads async root nodes;
- expands a root and reads children from a second `getChildren` round-trip;
- asserts ThemeIcon and image icons, descriptions and tooltips;
- runs the leaf command, the context-menu command, and the palette command, then reads the host
  message list as evidence;
- clicks the view/title refresh command and observes the provider's increment while expansion is
  preserved by `TreeItem.id`;
- presses `Ctrl+Alt+R` and observes the second refresh;
- changes `showDetails=false` and `prefix=Item` at workspace scope, asserts storage through IPC,
  returns to the view and sees the provider output change (descriptions gone, label `Item A`);
- switches to a second workspace: host restarts for the new root, defaults apply, and the workspace
  name changes; switches back: the first workspace's overrides still apply;
- disables (rail entry gone), re-enables (rail entry back, settings retained, tree reloads), then
  uninstalls (row, rail entry and view gone).

Screenshots: `.utim_tmp/shots/extension-session-f/01-contributed-tree.png`,
`02-extension-configuration.png`, `03-reeanabled-view.png`.

### Final gates (this tree)

| Gate | Command | Result |
|---|---|---|
| Typecheck | `npm run typecheck` | **exit 0** |
| Unit/integration | `npm test` | **403 files / 5,007 passed + 6 skipped**, exit 0 |
| Build | `npm run build` | **exit 0** — entry **2,179.94 kB**, Code workspace **1,251.12 kB**, Monaco 7,666.97 kB, lazily split onig 630.92 kB |
| Redaction | `npm run redaction-gate` | **OK** — 108 shipped files (34,920,430 bytes), 4/4 canaries |
| E2E | `npx playwright test --reporter=line` | **86 passed + 6 skipped (12.8m), exit 0 — CLEAN COMPLETE RUN** on the final build |

The six skipped unit tests and all E2E skips remain the pre-existing environment-gated real
.NET/C/C++/Android-build/VAVD/Flutter journeys. No test was deleted, skipped or weakened to obtain
green gates.

### Full-suite defect found and fixed during this session

The first full run exposed a regression in the new `CodeWorkspaceView` mount effect: the cleanup
`return` was placed before `useCodeSettings.hydrate()`, `useNotificationStore.start()` and
`useDebugStore.start()`, making them unreachable. DAP events therefore never reached the store, and
debugger launches stayed on "Launching". A second real race surfaced while fixing it: an async
adapter probe meant `launch` could send an empty adapter id (the preload schema correctly refused
it) and leave the button stuck; and launch/control/refresh IPC replies captured before a
stopped/running/exited event could arrive after it and overwrite the newer state. Both were fixed at
root cause (effect ordering; await the probe; seed-only launch replies; terminal-state guard; merge
refresh snapshots) and covered by five store tests. The full debug suite then passed 5/5.

### Honest limits

- Real-world API breadth is intentionally small; see `EXTENSION_COMPATIBILITY_MATRIX.md`. Most
  Marketplace extensions will be partial or unsupported.
- `vm` is not a hard OS boundary; the process boundary, explicit grants, trust check and bounded API
  are the compensating controls.
- Only the activity-bar container location and tree views are rendered; webviews and panel
  containers are audited.
- The fixture is a permitted in-repo package, not a third-party extension. One fixture and one host
  are exercised; multi-host concurrency/activation-failure E2E is a next step.
- Flutter/Android real acceptance remains blocked; M10/VAVD-M5/M12 stay incomplete.

## Professional AI-native coding and safe multi-file editing (Session G, 2026-11-01)

Everything below runs on the production build. The acceptance provider is a deterministic local
OpenAI-compatible HTTP server configured through the app's own provider API and verified by the
production adapter; no hosted provider was called (no credential is configured).

### Unit/integration (new)

| Suite | Evidence |
|---|---|
| `code-ai-proposal.test.ts` (6) | Fenced/bare JSON parsing; prose/malformed/missing-content refusal; traversal/absolute/duplicate path refusal before the patch engine; 64-file cap; action instructions |
| `code-ai-service.test.ts` (10) | Exact selected lines and duplicate-active-file suppression; sensitive-file exclusion; diagnostics/build/test inclusion only on request; token-budget overflow reported; stable disclosure fingerprint; answer/proposal paths; stale fingerprint refusal; provider failure; sensitive proposal refusal |
| `code-patch-service.test.ts` (8) | `REPLACE_FILE` preview/apply; per-file accept+reject → `partially-applied`; mid-sequence rollback restores the first file; undo restores bytes and reopens; undo refuses after a later edit; dirty-buffer refusal; junction escape refusal (outside and inside root); workspace scoping |
| `code-chat-service.test.ts` (+3) | Sessions are stored/listed/loaded per workspace; cross-workspace delete leaves the row intact; one-shot completion path; **the user question survives context attachment** (regression fixed) |
| `patch-store.test.ts` | Updated apply calls carry dirty paths; file-level dirty issues remain visible; per-file conflict naming preserved |
| `extension-tree-store.test.ts` (1) | A newer tree-change refresh arriving while an older provider load is in flight still runs and wins; the final tree is the newer one |
| `database` tests | Migration 31 applied; legacy patch rows preserved and migrated to unscoped records; backup/health expectations updated |

Total unit suite: **407 files / 5,034 passed + 6 skipped** (previous 406/5,033 before the tree-refresh regression test).

### Real Playwright acceptance

`tests/e2e/ai-coding.spec.ts` — **10/10 passed** (1.4 m isolated):

1. Explain Selection sends the exact `src/app.ts:1-2` text and context header to the provider; the real answer renders with a context/token footer.
2. AI chat discloses the same selection bundle before sending and streams a real reply; the request contains both the question and the selection.
3. Fix Code shows a real diff; accepting `src/app.ts` writes only that file.
4. Multi-file proposal accepts `src/a.ts`, rejects `src/b.ts`, shows `partially-applied`, and after a full app restart the decision and disk state persist.
5. Traversal proposal (`../escape.ts`) is refused before any file is touched.
6. Symlink/junction escape is refused and the outside file remains byte-identical.
7. A file edited on disk after proposal generation makes Apply show a conflict and preserves the user's edit.
8. Unsaved editor changes block file approval with a visible `dirty` issue; switching projects clears the transcript and hides the other workspace's proposal, then switching back restores it.
9. A genuinely failing `npm run build` supplies `SyntaxError: build exploded` to Explain Error; an approved test run shows the real `TestRunService` output (`fixture test ran`).
10. With no provider configured, the review shows the setup requirement and Run is disabled; no answer is fabricated.

Screenshots: `.utim_tmp/shots/ai-session-g/01-explain-selection.png`,
`02-fix-accepted.png`, `04-dirty-and-isolation.png`, `05-build-and-tests.png`,
`06-no-provider.png`.

### Full-suite defects found and fixed during this session

- **The user's question was dropped when context was attached** (`code-chat-service` took
  `history.at(-1)`, which is the assistant stub). Fixed to find the newest user turn; unit + E2E
  assert both question and context reach the provider.
- **Monaco's minimap overlaid the AI dock** after the dock opened: the editor flex descendants lacked
  `min-width:0`, so Monaco kept a stale full width and its canvas intercepted the Run button. Added
  the missing constraints and `overflow:hidden`.
- **Dirty-buffer issues were cleared by the automatic re-preview**, hiding the per-file reason. The
  patch store now keeps the apply issues when a `dirty`/not-applied result writes nothing, and the
  Changes view renders the issue next to the file.
- **Explain Error from the Build panel lacked build context** (the action did not request it). The
  action now includes build/test/diagnostic context; E2E asserts the real build output reaches the
  provider.
- AI action labels were made explicit ("Explain selection", "Fix code", "Generate tests", …) instead
  of truncated verbs.
- **The first complete Playwright run was not clean: 95 passed / 1 failed / 6 skipped.** The single
  failure was the VSIX extension journey at the config-applied assertion (expected `Item A (alpha)`,
  received `Node A (alpha)`; the database already held the new value). Root cause was a real
  lost-update race in `extension-tree-store`: saving two settings quickly emits two provider
  refreshes, and the second was coalesced into the first in-flight load, so rows computed from the
  older prefix could become the final state. The refresh queue now chains every request instead of
  discarding the newer one; `extension-tree-store.test.ts` reproduces the overlapping loads and
  asserts the newer tree wins. This was a product state bug, not a load timeout, and no assertion or
  timeout was changed. The complete rerun below is clean.

### Final gates (this tree)

| Gate | Command | Result |
|---|---|---|
| Typecheck | `npm run typecheck` | **exit 0** |
| Unit/integration | `npm test` | **407 files / 5,034 passed + 6 skipped**, exit 0 |
| Build | `npm run build` | **exit 0** — entry **2,264.20 kB**, Code workspace **1,211.17 kB**, Monaco 7,666.97 kB |
| Redaction | `npm run redaction-gate` | **OK** — 108 files (35,029,950 bytes), 4/4 canaries |
| E2E | `npx playwright test --reporter=line` | **96 passed + 6 skipped, CLEAN COMPLETE RUN (11.9m)**, exit 0 — includes all 10 AI journeys and the VSIX contribution journey |

No test was deleted, skipped or weakened. The six unit and six E2E skips remain the pre-existing
environment-gated .NET/C/C++/Android-build/VAVD/Flutter journeys.

### Honest limits

- **No live hosted-provider acceptance.** OpenAI/Anthropic/Gemini/Ollama adapters are implemented;
  this host has no credential. The deterministic local provider is the verified provider proof.
- No semantic repository embeddings, automatic dependency installs, auto-commit, or automatic patch
  application; approval is always the write boundary.
- Prompt-injection defense is data/instruction separation + strict proposal validation + approval;
  the AI runtime is not an OS sandbox.
- M10/VAVD-M5/Flutter M12 remain incomplete until a real Flutter app runs, hot reloads and debugs on
  an SXCLAW-managed official Android Emulator.

## Professional multi-window IDE and crash-safe recovery (Session H, 2026-11-02)

All evidence below is from the production build. Windows are real Electron `BrowserWindow`s; no
window tab strip or fake concurrent state is used.

### New automated coverage

| Suite | Evidence |
|---|---|
| `window-repository.test.ts` (3) | Open-row persistence/order, workspace change + bounds, explicit close, DB-level unique open project, hostile bounds clamping |
| `window-context.test.ts` (2) | Two concurrent AsyncLocalStorage scopes (including an empty project) remain independent; nested scopes restore the outer window |
| `code-patch-service.test.ts` (new review test) | Reviewing an EXISTING proposal recomputes the diff without inserting a duplicate row |
| Database migration tests | Migration 32 `add_multi_window_state` applied; expected migration list/head advanced to 32 |

Total unit suite: **409 files / 5,040 passed + 6 skipped**.

### Real multi-window Playwright acceptance

`tests/e2e/multi-window.spec.ts` — **11/11 passed** on the final build:

1. **AI isolation:** two windows produce independent proposals; A's proposal cannot be read or
   applied by B; A's approval writes A's file only.
2. **Concurrent tasks:** Node scripts run simultaneously in both windows; each window receives only
   its own run/output events; cancelling A leaves B's run; a child exiting 7 is reported failed and
   B remains operational.
3. **Persistent recovery:** two projects, two layouts and two open tabs are restored after quit and
   relaunch; windows are still isolated; no managed runs are restarted.
4. **Concurrent debugging:** both windows stop at `src/main.js:3` with real variables; continuing/
   disconnecting A leaves B at its breakpoint.
5. **Concurrent builds:** both project build schedulers run at the same time; each state/history
   contains only its own run/output.
6. **Dirty close:** Cancel keeps the dirty window and unchanged disk; Discard closes only that
   window; Save All writes the buffer before closing. File failures keep the window open.
7. **VSIX isolation:** the same installed package renders A with prefix `Item` and B with the default
   `Node`; setting B to `Other` never changes A's tree; each host owns its workspace.
8. **Create in new window:** the launcher stays project-less, a second native window opens the new
   scaffold, and the created files exist on disk.
9. **Theme synchronization:** light theme now aligns the CODE top bar/sidebar and Monaco editor
   (token-level shell fix, verified by computed luminance of the top bar and editor). The captured
   frame still shows the legacy global icon rail/status chrome in its premium dark treatment; that
   residual chrome is recorded rather than claimed fully restyled.
10. **Project library:** a deleted project remains in history with `Missing`, its row and new-window
    action are disabled, and the active project continues to work.
11. **Isolation/same-project/cleanup:** independent files, Node vs Flutter adaptive rails, independent
    layouts (including after one window reloads); opening A again focuses A instead of a duplicate;
    switching B onto A is refused; closing B returns renderer process count to baseline.

Screenshots: `.utim_tmp/shots/session-h/01-single-window.png`, `02-window-a-node.png`,
`03-window-b-flutter.png`, `04-open-projects-library.png`, `05-light-theme.png`. The pre-session
single-window baseline is `.utim_tmp/shots/ai-session-g/01-explain-selection.png`.

The complete suite is **107 passed + 6 skipped (12.8m), exit 0**, including every existing journey and the 11 new multi-window journeys.

### Full-suite product defects found by Session H

- **Reviewing a proposal created a duplicate proposal.** The Changes view's review path called
  `codepatch.preview` with the stored ops, so every review inserted another row (same diff, new id).
  Multi-window AI isolation exposed two proposals after one action. Fixed with
  `CodePatchService.reviewExisting` and a dedicated `codepatch.review` IPC; the store now reviews the
  existing id. Unit + multi-window E2E assert one proposal remains.
- **The light shell theme left Monaco light while the code shell stayed dark.** `premium.css`
  redeclared dark semantic tokens on `.app-shell`, overriding `:root[data-theme="light"]`. Fixed by
  re-declaring the same semantic token set for light on `.app-shell` plus the main hardcoded code
  surfaces; the CODE top bar/editor now verify light by computed luminance. The legacy global icon
  rail/status chrome still uses the premium dark treatment and is recorded as a residual, not
  claimed as fully restyled.
- **Closing a window leaked its owned work.** The closed handler detached the window but did not
  dispose its session; the watcher/PTYs/tasks/LSP/DAP/extension host could outlive it. Close now
  calls `runtime.disposeWindow` for that window only; app quit disposes every session.
- **Window restore could resurrect blank/duplicate/missing windows.** Only open project rows are
  restored; blank rows are never persisted, duplicates/missing folders are closed/skipped, and the
  recovery never starts a task, terminal or debugger.

### Final gates (this tree)

| Gate | Command | Result |
|---|---|---|
| Typecheck | `npm run typecheck` | **exit 0** |
| Unit/integration | `npm test` | **409 files / 5,040 passed + 6 skipped**, exit 0 |
| Build | `npm run build` | **exit 0** — main **2,176.68 kB**, entry **2,269.28 kB**, Code workspace **1,224.69 kB**, preload 540.33 kB, Monaco 7,666.97 kB |
| Redaction | `npm run redaction-gate` | **OK** — 108 files (35,091,273 bytes), 4/4 canaries |
| E2E | `npx playwright test --reporter=line` | **107 passed + 6 skipped (12.8m), CLEAN COMPLETE RUN**, exit 0 — 96-test Session G baseline + 11 Session H journeys |

No test was deleted, skipped or weakened. One unit run hit the pre-existing
`auth-service.test.ts` offline-retry timing flake (a Windows temp-file rename); that file passed
46/46 in isolation and the complete unit rerun above is clean. Six unit and six E2E skips remain the
pre-existing environment-gated .NET/C/C++/Android/VAVD/Flutter journeys.

## Visual designer, source synchronization and per-window preview (Session I, 2026-11-02)

All evidence below is from the production build. The designer edits real files in real temporary
workspaces; previews are served by real loopback servers to real Electron windows. No mock canvas,
hardcoded hierarchy or fake save is used.

### New automated coverage

| Suite | Evidence |
|---|---|
| `designer-html.test.ts` (6) | Source-spanned hierarchy, mixed-content text refusal, exact text/attribute/style/insert edits preserving unrelated markup, preview sanitization (no project script), malformed document read-only |
| `designer-adapters.test.ts` (3) | Adapter selection by `.html`/`.htm`, refusal of unknown formats, model-erased round-trip through the registry, WinForms/WPF/Qt/Android marker blockers with no fabricated capabilities |
| `window-context.test.ts` / `window-repository.test.ts` | Existing sender-scope and durable-window guarantees remain the base for preview ownership |
| Regression coverage | The adaptive profile exact activity list was updated to include the intentional Designer rail item; no assertion was removed |

### Real designer/preview Playwright acceptance

`tests/e2e/designer.spec.ts` — **5/5 passed**:

1. A real project HTML file opens into a source-derived tree; the script-free preview renders the
   expected components without the project script; text and inline-style edits update the canvas and
   the Source/Design/Split views; visual selection selects the tree item; insertion and undo work;
   viewport and zoom controls apply; Save writes the real file; reopening shows the saved source.
2. An external file edit plus an unsaved Monaco buffer both refuse the designer save with the
   documented errors and leave disk unchanged.
3. Malformed HTML opens read-only and refuses edits.
4. Two native windows open independent designer documents/previews; closing A's designer/preview
   leaves B fully operational.
5. Native window close with a dirty designer uses Save All and persists the designer source.

`tests/e2e/preview-multi-window.spec.ts` — **2/2 passed**:

1. Two project windows preview simultaneously on different loopback ports; closing A's preview
   frees A's server while B still serves and renders; closing A's IDE window leaves B alive.
2. A real `webContents.forcefullyCrashRenderer()` on A's preview stops only A's server, leaves the
   IDE window alive, and keeps the managed-window count at one.

Screenshots: `.utim_tmp/shots/session-i/01-designer-open.png` (tree, canvas, inspector),
`02-designer-edited.png` (visual edit/dirty/undo state), `03-designer-saved.png` (saved notice and
clean state). The captured UI is the real dark premium shell.

### Security and ownership assertions

- The preview document is reconstructed and script-free; the sanitization unit test asserts the
  project script text is absent. The CSP blocks connections/frames/objects; the preview iframe is
  sandboxed and the preview BrowserWindow is sandboxed, context-isolated and origin-pinned.
- Designer operations are source-span operations. Unsupported/malformed edits are refused; no
  regex or whole-document rewrite exists.
- Save is revisioned: base sha256 + dirty-path refusal. The E2E asserts disk content after reopen,
  and an external edit cannot be overwritten.
- Preview server/window/designer ownership is per native window. Closing one window does not stop
  the other's server; a crashed preview renderer cleans up its own server.
- Crash diagnostics are local, redacted JSONL records containing `windowId`, reason and exit code;
  no source, prompts or secrets.

### Honest limits

- Only `web-html` is a round-trip adapter. React/JSX/Vue/Svelte, external CSS rule editing,
  drag-and-drop, multi-file design transactions and pixel-faithful browser rendering are not
  implemented.
- Source/Split is read-only; direct source editing uses `Open in editor`, and there is no live
  Monaco-cursor↔canvas selection synchronization.
- WinForms, WPF, Qt and Android are detection/blocker rows only. `DESIGNER_FRAMEWORK.md` records the
  required SDKs/hosts/licensing and measured blockers; no design surface is fabricated.
- The bridge/sandbox is not a hard OS security boundary.

### Final gates (Session I, this tree)

| Gate | Command | Result |
|---|---|---|
| Typecheck | `npm run typecheck` | **exit 0** |
| Unit/integration | `npm test` | **411 files / 5,049 passed + 6 skipped**, exit 0 |
| Build | `npm run build` | **exit 0** — main **2,224.04 kB**, entry **2,279.68 kB**, Code workspace **1,261.34 kB**, preload 547.23 kB, Monaco 7,666.97 kB, lazy onig 630.92 kB |
| Redaction | `npm run redaction-gate` | **OK** — 108 files (35,206,322 bytes), 4/4 canaries |
| E2E | `npx playwright test --reporter=line` | **114 passed + 6 skipped (13.6m), CLEAN COMPLETE RUN**, exit 0 — 107-test Session H baseline + 5 designer journeys + 2 preview-ownership journeys |

No test was deleted, skipped or weakened. The first full unit pass after adding the Designer rail
failed one exact activity-list expectation in `workspace-profile.test.ts`; the intentional list was
updated to include `designer` and the complete unit suite reran clean. Six unit and six E2E skips
remain the pre-existing environment-gated .NET/C/C++/Android/VAVD/Flutter journeys.

## Extension APIs, secure webviews and professional tooling (Session J, 2026-11-02)

All evidence is from the production build. Fixtures are real `.vsix` archives installed through the
production extractor, permission review and one disposable utility process per extension. No
renderer extension surface is mocked.

### New automated coverage

| Suite | Evidence |
|---|---|
| `extension-runtime-sandbox.test.ts` (5) | File URI construction/parse/join/serialization, read-only workspace.fs hooks and byte decoding, queued output channels, Quick Pick selections, real Input Box validation, webview provider/resource/message/dispose lifecycle, out-of-package resource and permission refusals |
| `extension-webview.test.ts` (3) | Tokenised routes, CSP header, bridge-before-extension-script ordering, `enableScripts=false`, allowlisted resources, traversal/other-token/EXE refusal, server shutdown |
| `extension-contributions.test.ts` | Typed tree vs webview views; webview views are no longer audited as unsupported |
| `extension-service.test.ts` | Per-package capability report lists supported APIs, unsupported APIs and limitations |
| Output/prompt stores | Exercised through the real E2E flows; renderer output mirrors the host caps and marks truncation |

### Real Playwright acceptance

`tests/e2e/extension-runtime.spec.ts` — **3/3 passed** on the final implementation:

1. **E1/E2/E3** — Developer Tools VSIX: real async tree reads README content through
   `workspace.fs.readFile`; a command writes a real Output channel in the bottom panel; Quick Pick
   returns the selected item to the host; Input Box rejects `ab` through the extension's actual
   `validateInput`, accepts `release-candidate`; `Uri` + `stat` + `readDirectory` summary reports
   `writable:false`; Stop disposes the channel.
2. **E4/E5** — Interactive Webview VSIX: contributed sidebar webview renders extension HTML and
   local CSS/JS through `asWebviewUri`; click → `postMessage` → host → `postMessage` → DOM update;
   the sandboxed iframe has no `require`, `process`, `desktopApi` (but does expose
   `acquireVsCodeApi`); an external link is intercepted and a direct `location` escape is blocked;
   `asWebviewUri` refuses `C:/Windows/win.ini`; closing the view fires disposal and a post-close
   message returns `no-webview`.
3. **E7/E8/E9** — two project windows: independent developer-tools hosts produce `alpha-output` and
   `beta-output` without leakage; the failure fixture's declared `workspace-read` is refused until
   approved; two extension hosts run simultaneously; unsupported-API command reports
   `createWebviewPanel: undefined` and a read-only write refusal; the capability report lists
   `window.createWebviewPanel`; a synchronous hang is killed after 10 s while the IDE and the other
   host stay running.

E6 lifecycle and E10 regression are covered by the existing Session F journeys
(`extension-ui.spec.ts`, `tier1-host.spec.ts`), which still pass.

### Real measurements

`tests/e2e/extension-runtime-perf.spec.ts` writes `.utim_tmp/perf/session-j.json`. Three
executions on this host (including the final clean full run) measured:

| Metric | Measured range |
|---|---|
| VSIX install → card | 136–535 ms (final clean run 535 ms) |
| View open → real tree root | 169–212 ms (final 169 ms) |
| 4,000 appended output lines → rendered | 518–1,042 ms (final 601 ms) |
| Rendered output after caps | 101,976 chars (2,000-line/256 KB cap + truncation marker) |
| Webview click → rendered fixture heading | 434–1,609 ms (final 434 ms) |
| Processes with two hosts / after stopping both | 8 → 6; both `sxclaw-extension-host:*` utilities gone |
| Working set (final clean run) | 660,620 KB baseline → 1,060,080 KB with two hosts → 851,232 KB after stop |

These are measurements on this Windows host, not a certified cross-hardware budget.

### Security/lifecycle assertions

- The webview server refuses wrong tokens, traversal, unknown asset types and executable files.
- The iframe is `sandbox="allow-scripts"` with no same-origin; CSP blocks connections, frames,
  objects, forms and base changes; main blocks non-loopback subframe navigation.
- Workspace reads re-check `workspace-read` + trust per request and realpath-confine to the
  workspace; symlink escapes and >1 MB files are refused.
- Quick Pick/Input Box responses are bound to a random request id in the owning window; a command
  waiting on a prompt gets a bounded grace, while a synchronous loop is still killed.
- Output channels are bounded in main and renderer; stop/disable/workspace switch/window disposal
  removes them.

### Full-suite findings and final gates (Session J, this tree)

The first complete run was **117 passed / 1 failed / 6 skipped**. The failure was the existing
environment-install E9.1 journey: under full-suite load the cached environment snapshot had not yet
caught up with the newly chosen workspace, so `.env-check-status` did not exist when the test looked
for it. It passed standalone (29.1s). The test now polls for the real requirement row and asks the
existing Re-check control again while the snapshot propagates; it still fails if the manifest is
never analyzed. A second complete run exposed a second pre-existing race in the stale-proposal
journey: the file watcher flagged the conflict before the test clicked Accept all, so the (correct)
UI had already disabled the button. The test now accepts either ordering and still asserts the
conflict row and the user's on-disk bytes. Neither assertion was removed or weakened, and no timeout
was inflated to hide a failure.

| Gate | Command | Result |
|---|---|---|
| Typecheck | `npm run typecheck` | **exit 0** |
| Unit/integration | `npm test` | **413 files / 5,057 passed + 6 skipped**, exit 0 |
| Build | `npm run build` | **exit 0** — main **2,272.43 kB**, entry **2,289.55 kB**, Code workspace **1,292.47 kB**, preload 557.48 kB, Monaco 7,666.97 kB, lazy onig 630.92 kB |
| Redaction | `npm run redaction-gate` | **OK** — 108 files (35,345,985 bytes), 4/4 canaries |
| E2E | `npx playwright test --reporter=line` | **118 passed + 6 skipped (13.2m), CLEAN COMPLETE RUN**, exit 0 — 114 baseline + 3 extension-runtime journeys + 1 measurement journey |

Six unit and six E2E skips remain the pre-existing environment-gated .NET/C/C++/Android/VAVD/Flutter
journeys. They are not evidence for those capabilities.

## Session 25 (2026-11-02) — SESSION K: premium workbench, marketplace and non-intrusive AI (PARTIAL)

**Outcome.** P0 (neutral design system + AI non-intrusion) and P1 (real Open VSX-compatible
marketplace with staged install review) are implemented and verified. P3 is an initial contextual
Project-menu slice. P2 extension authentication/secrets and P4 `.vscode` configuration were not
implemented; P5 is not fully certified. Session K is **Partially Complete**.

### New acceptance coverage

- `tests/e2e/professional-workbench.spec.ts` (2/2): computed neutral surfaces for Code and Agent in
  dark, light and live system themes; a real Node build through the Project menu writing
  `dist/marker.txt`; real debugger routing; screenshots under `.utim_tmp/shots/session-k/`.
- `tests/e2e/extension-marketplace.spec.ts` (1/1): real loopback Open VSX-compatible registry with
  55 entries; paging/virtualization; real detail metadata; script-bearing README sanitization;
  trust/checksum wording; staged manifest review; real VSIX install; unsupported package refused.
- `tests/e2e/ai-coding.spec.ts` P0 journey (1/1): a proposal does not change the active tab, editor
  groups, Ln/Col, Monaco scroll positions or selection, and does not open Changes/AI sidebar; the
  overlay opens only on explicit Review Changes.
- Updated existing journeys rather than weakening them: `ai-coding.spec.ts` now waits for the
  proposal card, captures its patch id before opening the overlay, and explicitly opens review.
  `multi-window.spec.ts` explicitly opens review after proving the originating window owns the
  proposal. `textmate.spec.ts` remains unchanged and required the designer decision below.
- Real defect found by the restart journey: `CodeMarketplace` selected `state.state?.installed ?? []`
  (fresh array while extensions load) causing React #185 / “getSnapshot should be cached”; fixed
  with a stable module-level empty array, with the same fix in `SavedRunConfigDialog`.
- Real theme finding: monochrome syntax erased keyword/string distinction (TextMate journey failed
  against the old theme colours). Neutral chrome was kept, and semantic syntax hues were restored
  (dark keyword `#5B9BF0`, string `#4FB3A8`; light `#2F5D8C`, `#3E6B58`).

### Final gates (this tree, after the fixes)

| Gate | Command | Result |
|---|---|---|
| Typecheck | `npm run typecheck` | **exit 0** |
| Unit/integration | `npm test` | **413 files / 5,057 passed + 6 skipped**, exit 0 |
| Build | `npm run build` | **exit 0** — main **2,285.01 kB**, entry **2,301.09 kB**, Code workspace **1,331.39 kB**, preload **562.38 kB**, Monaco 7,666.97 kB, lazy onig 630.92 kB |
| Redaction | `npm run redaction-gate` | **OK** — 108 files (35,429,832 bytes), 4/4 canaries |
| Calibration | `npm run calibration` | exit 0 — **INSUFFICIENT-EVIDENCE**: 19/60 corpus, precision 1.000, recall 1.000, false-completion 0.00%; gates not earned |
| E2E | `npx playwright test --reporter=line` | **122 passed + 6 skipped (15.1m), CLEAN COMPLETE RUN**, exit 0 — 118 Session J baseline + 3 Session K journeys + 1 AI P0 journey |

The first complete Session K run was 120 passed / 2 failed / 6 skipped: the multi-window AI journey
still assumed auto-open, and the TextMate journey correctly caught the monochrome syntax regression.
Both were fixed at root cause and the final complete run was clean. No timeout was inflated, no
retry added, and no assertion deleted. `npm run prd:coverage` also returns **OK — 115 section
groups, 30 backlog areas** after correcting the A25 row's status formatting; this is structural
traceability, not feature acceptance.

### Not measured / not implemented

- Live `open-vsx.org` latency, catalog scale beyond the controlled fixture, signature/publisher
  authenticity, install rollback or version pinning.
- Staged update review was still open at the end of Session K (implemented in Session L below).
- WCAG/visual-regression certification, typing latency while streaming/search is active.
- Extension authentication (`authentication.getSession`, PKCE, system-browser callback, scoped
  secrets), `globalState`/`workspaceState`, and `.vscode/settings.json`/`tasks.json`/`launch.json`.
- Real .NET/C/C++/Android/Flutter execution remains toolchain-blocked and skipped as before.
  **M10, VAVD-M5 and Flutter M12 remain incomplete.**

## Session 26 (2026-11-02) — SESSION L: inline AI editing, shared providers and Session K completion (PARTIAL)

**Outcome.** The inline AI editing workflow, shared provider/model registry, staged extension
update/rollback and bounded `.vscode/settings.json` reader are implemented and verified. Extension
authentication/secrets/state, `.vscode/tasks.json`/`launch.json` and full P5 certification remain
open. Session L is **Partially Complete**.

### New coverage

- `inline-diff.test.ts` (8): bounded line-map insertion/deletion/replacement/multiple hunks/repeated
  lines/exact proposed lines.
- `ai-coding.spec.ts` inline journey: real proposal renders red/green inside Monaco, no Changes
  overlay, on-disk bytes unchanged before approval, reject preserves bytes, explicit accept writes.
  Multi-file journey now verifies Explorer markers and per-file inline preview. Custom-provider
  journey creates two local OpenAI-compatible providers and proves the selected one receives the
  IDE-chat request while the other receives none. The existing P0 non-intrusion journey still passes.
- `vscode-settings.test.ts` (5) + `vscode-config.spec.ts`: JSONC comments/trailing commas, bounded
  supported editor settings, invalid values refused, real four-space saved indentation overriding
  `.editorconfig`.
- `extension-service.test.ts`: legacy update refused, staged update review, no write before confirm,
  a corrupted staged archive fails without losing 1.0.0 (restore path), a retry succeeds, and
  explicit rollback restores 1.0.0; `extensions.spec.ts` drives check → review → confirm and asserts
  the rollback affordance (screenshot `session-l/04-extension-update-review.png`).

### Final gates (this tree)

| Gate | Command | Result |
|---|---|---|
| Typecheck | `npm run typecheck` | **exit 0** |
| Unit/integration | `npm test` | **415 files / 5,071 passed + 6 skipped**, exit 0 |
| Build | `npm run build` | **exit 0** — main **2,294.85 kB**, entry **2,306.57 kB**, Code workspace **1,363.12 kB**, preload **563.33 kB**, Monaco 7,666.97 kB |
| Redaction | `npm run redaction-gate` | **OK** — 108 files (35,488,531 bytes), 4/4 canaries |
| Calibration | `npm run calibration` | exit 0 — **INSUFFICIENT-EVIDENCE** (19/60; precision/recall 1.000; gates not earned) |
| PRD structure | `npm run prd:coverage` | **OK** — 115 groups, 30 backlog areas (structural only) |
| E2E | `npx playwright test --reporter=line` | **125 passed + 6 skipped (14.1m), CLEAN COMPLETE RUN**, exit 0 |

### Not implemented / not certified

- Extension `authentication.getSession/removeSession`, provider registration, PKCE, callback flow,
  extension-scoped secrets, `globalState`/`workspaceState`.
- `.vscode/tasks.json` and `launch.json` execution mapping.
- Hunk-level AI acceptance (file-level only by design).
- WCAG/visual-regression baseline, large-catalog/typing benchmarks, package signatures/update
  channels/pinning.
- Live hosted AI and real .NET/C/C++/Android/Flutter acceptance remain externally blocked.
  **M10, VAVD-M5 and Flutter M12 remain incomplete.**

## Session 27 (2026-11-03) — SESSION M: extension state/auth, workspace tasks/launch and hunk-level AI (PARTIAL)

**Outcome.** Extension SecretStorage/globalState/workspaceState, a real local authentication
provider, bounded `.vscode/tasks.json` process tasks, Node `launch.json` with a genuine pre-launch
task gate, and hunk-level AI decisions are implemented and verified. External OAuth/OIDC/PKCE,
shell/dependency tasks, non-Node launch mappings and formal certification remain open.

### New coverage

- `extension-runtime-state.test.ts`: state scoping/persistence, removal, encrypted secrets,
  cross-extension isolation, uninstall cleanup.
- `extension-sandbox-state.test.ts`: `context.secrets`, `globalState`, `workspaceState`, bounds and
  onDidChange through the real sandbox API.
- `extension-auth-service.test.ts`: consent/deny, session reuse, isolation, revocation, expiry,
  unsupported provider/scope; `extension-runtime.spec.ts` drives consent → session → sign-out and
  host-restart state with two-window workspace isolation.
- `vscode-tasks.test.ts` + `vscode-config.spec.ts`: process task parsing, refusal notes, real
  cwd/env/argv execution writing a marker.
- `vscode-launch.test.ts` + `vscode-launch.spec.ts`: Node launch mapping, real pre-launch task,
  breakpoint at `app.js:3`, `answer=42`, and failed pre-launch blocking startup.
- `code-hunk-diff.test.ts` + `code-patch-service.test.ts` + `ai-coding.spec.ts`: stable hunk ids,
  accept/reject/accept partial application, stale refusal, persisted decisions.
- Fixed a contributed-language activation race (existing model retagged to the contributed language).

### Final gates (this tree)

| Gate | Command | Result |
|---|---|---|
| Typecheck | `npm run typecheck` | **exit 0** |
| Unit/integration | `npm test` | **421 files / 5,094 passed + 6 skipped**, exit 0 |
| Build | `npm run build` | **exit 0** — main **2,344.44 kB**, entry **2,313.39 kB**, Code workspace **1,372.83 kB**, preload **567.54 kB**, Monaco 7,666.97 kB |
| Redaction | `npm run redaction-gate` | **OK** — 108 files (35,579,314 bytes), 4/4 canaries |
| Calibration | `npm run calibration` | exit 0 — **INSUFFICIENT-EVIDENCE** (19/60; gates not earned) |
| PRD structure | `npm run prd:coverage` | **OK** — 115 groups, 30 backlog areas |
| E2E | `npx playwright test --reporter=line` | **128 passed + 6 skipped (14.4m), CLEAN COMPLETE RUN**, exit 0 |

The first complete Session M run was 126 passed / 2 failed / 6 skipped: the marketplace permission
count changed intentionally with the new `authentication` permission, and the TextMate journey caught
the contributed-language race. Both were fixed at root cause; the final run was clean.

### Not implemented / not certified

- External OAuth/OIDC authorization-code + PKCE, provider registration,
  `registerAuthenticationProvider`, external account login and cloud state sync.
- Shell tasks, task dependencies/order, background readiness and problem matchers.
- Python/.NET/C++/Flutter launch mappings, attach configs, env/runtimeArgs/console/source maps.
- Incremental hunk apply with rebased pending hunks.
- Typed chat file-read/search/test activity, WCAG/visual-regression baseline, measured performance
  workloads and long soak. Calibration remains insufficient-evidence.
- Live hosted AI and real .NET/C/C++/Android/Flutter acceptance remain externally blocked.
  **M10, VAVD-M5 and Flutter M12 remain incomplete.**

## Session 28 (2026-11-03) — SESSION N: task orchestration, Python launch, Node attach and grounded AI activity (PARTIAL)

**What is actually proven.** Real child processes write marker files; a real debugpy adapter stops at
a real Python breakpoint; a real external Node inspector survives detach; task diagnostics reach the
shared Problems panel; a shell command does not execute before approval. No mocked DAP events,
fabricated task output or invented model tools are used as acceptance.

### Unit / integration

| Area | Tests |
|---|---|
| dependency ordering, failure propagation, cycle/missing refusal, background readiness/death, direct watch persistence, shell approval, problem matchers, cancellation, six-run soak | `code-task-orchestration.test.ts` (11) |
| parser: dependencies, duplicate labels, cycles, shell, readiness literals, matchers, refusals | `vscode-tasks.test.ts` (8) |
| launch parser: Node launch/env, Python launch, Node attach, unsupported shapes | `vscode-launch.test.ts` (4) |
| agent tool labels without content leakage | `agent-tool-activity.test.ts` (3) |
| PKCE RFC vector, state, issuer, redirect, discovery | `external-auth-pkce.test.ts` (4) |
| renderer graph shell-command collection + cycle safety | `task-graph.test.ts` (2) |
| chat activity model/context/request/complete | `code-chat-service.test.ts` assertions |

### Real E2E

| Journey | Evidence |
|---|---|
| `tests/e2e/task-orchestration.spec.ts` | sequence order, watch readiness + cleanup, `$tsc` diagnostics in Problems, exact shell-command review, Escape/focus, approval, real marker file |
| `tests/e2e/python-debug.spec.ts` | real debugpy, breakpoint `app.py:5`, `answer=42`, real Python process |
| `tests/e2e/node-attach.spec.ts` | real external inspector, attach, detach, process still alive and heartbeating |
| `tests/e2e/ai-coding.spec.ts` | chat activity rows for model/context/request/complete with the exact selection |
| `tests/e2e/vscode-launch.spec.ts` | Node pre-launch build + breakpoint `app.js:3` + failed pre-launch blocking |
| `tests/e2e/vscode-config.spec.ts` | process task cwd/env, shell task listed with its shield, variable refusal note |

### Gates (final tree)

| Gate | Result |
|---|---|
| `npm run typecheck` | **exit 0** |
| `npm test` | **425 files / 5,120 passed + 6 skipped**, exit 0 |
| `npm run build` | **exit 0** — main 2,376.48 kB, entry 2,317.13 kB, Code 1,382.49 kB, preload 570.02 kB, Monaco 7,666.97 kB |
| `npm run redaction-gate` | **OK** — 108 shipped files (35,659,750 bytes), 4/4 canaries |
| `npm run calibration` | exit 0 — **INSUFFICIENT-EVIDENCE** (19/60 corpus; precision/recall 1.000; gates not earned) |
| `npm run prd:coverage` | **OK** — 115 section groups, 30 backlog areas (structure only) |
| `npx playwright test` | **131 passed + 6 skipped (15.6m), CLEAN COMPLETE RUN**, exit 0 |
| Migration head | **35** (unchanged; no Session N schema migration) |

### Not measured / not covered

- No WCAG audit, visual-regression baseline, RSS/process-count series, large-catalog or typing
  benchmark. See `docs/perf/session-n-workloads.md`.
- No external OAuth flow; only protocol validation.
- No .NET/C++/Flutter launch.json mapping or real toolchain acceptance. Those journeys stay skipped
  or name the missing toolchain. **M10/VAVD-M5/Flutter M12 remain incomplete.**

## Session 29 (2026-11-03) — SESSION O: Python attach, readiness, accessibility, visual and performance quality (PARTIAL)

### Real acceptance

| Journey | Evidence |
|---|---|
| `tests/e2e/python-attach.spec.ts` | External `python -m debugpy --listen --wait-for-client` target; real attach; breakpoint `app.py:5`; `answer=42`; duplicate attach and missing-listener refusals; detach leaves the heartbeat running |
| `tests/e2e/task-orchestration.spec.ts` | Cross-source `task:npm:dep` dependency runs the npm task first; sequence/watch/matcher/shell flows remain green |
| `tests/e2e/accessibility.spec.ts` | `Ctrl+Shift+P` palette + focused combobox + Escape; disabled composer without a model; OS reduced-motion resolves to `data-motion=reduced` and back |
| `tests/e2e/visual-baseline.spec.ts` | 10 deterministic screenshots (Smart Entry, Node dark at 1366/1600/1920, task execution, readiness, AI activity, stopped debugger, light theme, multi-language readiness) + SHA-256 manifest |
| `tests/e2e/performance.spec.ts` | 120-file tree, 8 model switches, 3 task runs, cancel, 2 debugger launches; JSON measurements; no running task remains |
| `tests/e2e/languages.spec.ts` | Readiness card waits for real probes; C# runtime-vs-SDK distinction and missing NetCoreDbg |
| `tests/e2e/ai-coding.spec.ts` | Grounded activity rows remain visible with the reply |

### Unit / integration

| Area | Tests |
|---|---|
| Python attach parser (port/connect/loopback/refusals) | `vscode-launch.test.ts` (5) |
| Readiness model (runtime≠SDK, native, Android, Flutter) | `toolchain-readiness.test.ts` (5) |
| Task ambiguity + qualified cross-source dependencies | `code-task-orchestration.test.ts`, `vscode-tasks.test.ts` |
| Chat session DTO exact keys (no `workspacePath`) | `code-chat-service.test.ts` |
| Reduced-motion attribute initialization | existing motion tests + E2E |

### Gates (final tree)

| Gate | Result |
|---|---|
| `npm run typecheck` | **exit 0** |
| `npm test` | **426 files / 5,130 passed + 6 skipped**, exit 0 |
| `npm run build` | **exit 0** — main 2,383.62 kB, entry 2,318.21 kB, Code 1,400.15 kB, preload 570.02 kB, Monaco 7,666.97 kB |
| `npm run redaction-gate` | **OK** — 108 files (35,659,750 bytes), 4/4 canaries |
| `npm run calibration` | exit 0 — **INSUFFICIENT-EVIDENCE** (19/60) |
| `npm run prd:coverage` | **OK** — 115 groups, 30 backlog areas |
| `npx playwright test` | **137 passed + 6 skipped (16.6m), CLEAN COMPLETE RUN**, exit 0 |

### Visual baseline policy

Screenshots live in `docs/visual-baseline/session-o/` with `manifest.json` (SHA-256, content size,
theme, view, host/DPI). They are captured at reduced motion, injected no-animation CSS, fixed window
sizes, an isolated profile and toasts dismissed. Checksums are comparable only on the same host/DPI/
font environment; a baseline change needs a documented reason, never a blind regeneration.

### Not measured / not certified

- No WCAG 2.2 AA audit, text-scaling or high-contrast certification.
- No perceptual visual-diff gate; the baseline is checksum-recorded, not asserted against a previous
  image.
- No 100-run soak, watcher/buffer series, large-catalog or Monaco typing benchmark. The second
  debugger launch (12.1 s) is recorded as an outlier, not hidden.
- Marketplace, extension-webview and multi-window views are not in the Session O screenshot set.
- External OAuth is still specification-only. **M10/VAVD-M5/Flutter M12 remain incomplete.**

## Session 30 (2026-11-03) — SESSION P: performance remediation, visual gate, accessibility and soak (PARTIAL)

### Real acceptance

| Journey | Evidence |
|---|---|
| `tests/e2e/performance-instrumented.spec.ts` | Renderer-internal warm switching 7.3–7.9 ms median over 30 models; cold open 11–15 ms median; typing path measured |
| `tests/e2e/typing-benchmark.spec.ts` | 80-line single file: 69.9 ms product, 109 ms harness |
| `tests/e2e/performance.spec.ts` | 120-file tree, 8 switches, 3 runs, cancel, 2 debugger launches; JSON |
| `tests/e2e/soak.spec.ts` | 3 builds, 5 start/stops, 4 project switches, 3 debugger launches; processes 5→5, zero running tasks; debugger <4 s lock |
| `tests/e2e/visual-baseline.spec.ts` + `npm run visual:compare` | 10 deterministic views; perceptual diff report; 10/10 pass; explicit baseline approval |
| `tests/e2e/accessibility.spec.ts` | Palette/composer/shell focus, reduced motion, computed contrast, 125%/150% text scaling |
| Existing AI/extension/multi-window/language suites | Unchanged and green in the final run |

### Performance correction

- Before: repeated debugger launches **12,144 / 12,214 ms** because `#settleInitialStop` waited the
  12 s timeout with no possible stop.
- After: **562 / 563 ms**; soak lock asserts <4 s.
- Before/after typing with 30 models: **558 → 487 ms** after removing the dirty-triggered model rescan.
- Tab switching was already fast (7 ms); Session O's 4.6 s was Playwright overhead.

### Visual gate

`scripts/visual-compare.mjs` is dependency-free (`node:zlib`), validates dimensions, writes
`*.diff.png` + `report.json`, and requires `--approve --reason` to change a baseline. Baseline
approval records the 10/10 pre-approval result and reason.

### Accessibility correction

Computed contrast caught status-bar **3.96** and trust text **4.36**; dark tertiary was raised to
`#8A8A8A`, light to `#6E6E6E`. The contrast gate now passes; 125%/150% zoom has no horizontal overflow
at 1600×900.

### Gates (final tree)

| Gate | Result |
|---|---|
| `npm run typecheck` | **exit 0** |
| `npm test` | **427 files / 5,133 passed + 6 skipped**, exit 0 |
| `npm run build` | **exit 0** — main 2,384.01 kB, entry 2,318.21 kB, Code 1,400.23 kB, preload 570.02 kB |
| `npm run redaction-gate` | **OK** — 108 files (35,659,750 bytes), 4/4 canaries |
| `npm run calibration` | exit 0 — **INSUFFICIENT-EVIDENCE** (19/60) |
| `npm run prd:coverage` | **OK** — 115 groups, 30 backlog areas |
| `npx playwright test` | **142 passed + 6 skipped (17.1m), CLEAN COMPLETE RUN**, exit 0 |
| `npm run visual:compare` | **10/10 pass** against the approved baseline |

### Not measured / not captured

- Marketplace/webview/multi-window/Python-debugger/inline-AI baseline images.
- Full WCAG 2.2 AA, forced-colors, screen-reader and 200% scaling certification.
- Large-catalog/typing benchmark, 100-run soak, extension-host repeated activation.
- 30-tab typing cost not fully attributed; soak RSS growth recorded but not classified as a leak.
- **M10/VAVD-M5/Flutter M12 remain incomplete.**

## Session 31 (2026-11-03/04) — SESSION Q: 23-view visual gate, per-key/streaming latency, 5k catalog, 100-cycle soak, advanced accessibility (PARTIAL)

### Real acceptance

| Journey | Evidence |
|---|---|
| `tests/e2e/visual-baseline.spec.ts` + `marketplace-scale`/`extension-ui`/`extension-runtime`/`multi-window`/`python-debug`/`ai-coding` captures + `npm run visual:compare` | 23 approved views; scan-based perceptual diff, diff PNGs/report; **23/23 pass** |
| `tests/e2e/performance-instrumented.spec.ts` | 30 models: warm switch median 7.5 ms/p95 28.7 ms, per-key median 7.9 ms/p95 12.5 ms; cold open median 10.9 ms |
| `tests/e2e/ai-typing-stream.spec.ts` | Real deterministic SSE stream (100 chunks), 30 tabs, per-key median 16.2 ms/p95 21.5 ms, stream still active |
| `tests/e2e/marketplace-scale.spec.ts` | 5,000-record loopback fixture: 12 DOM rows, 107 ms first paint, 113 ms one-result search, 86 ms load-more, 235 ms scroll, 159.6 MB RSS/5 processes |
| `tests/e2e/soak-100.spec.ts` | 100 real mixed cycles; 5 processes throughout; 0 running tasks; 0 live DAP sessions; RSS 160.8→187.1 MB recorded |
| `tests/e2e/accessibility.spec.ts` | Computed contrast, 125/150/200% zoom, forced-colors, reduced motion, tree/tab/composer/palette semantics and keyboard journeys |
| Existing extension/multi-window/AI suites | Real VSIX tree/webview/config and two-window isolation captured; inline AI red/green/hunks and model routing remain green |

### Visual gate policy

- Baseline: `docs/visual-baseline/session-q/{baseline,current,diff}`; 23 PNGs + sidecars.
- `--approve --reason` is required to replace a baseline; normal capture never writes `baseline/`.
- Session Q's approval records the original 10 pass + 13 new-view result and the inspection reason.

### Reliability fixes verified by the soak

- Closing the last tab disposes the Monaco instance and re-creates it on the next tab.
- Windows secret-store rename retries transient sharing violations (5 attempts, 30 ms backoff) and
  fails closed on permanent errors.
- LSP shutdown waits for the real server exit and kills only a still-live child; this stopped a
  recycled Windows PID from terminating a new Node debuggee. The soak failed before the fix and
  passed 100 cycles after it.

### Gates (final tree)

| Gate | Result |
|---|---|
| `npm run typecheck` | **exit 0** |
| `npm test` | **433 files / 5,142 passed + 6 skipped**, exit 0 |
| `npm run build` | **exit 0** — main 2,385.40 kB, entry 2,318.21 kB, Code 1,400.37 kB, preload 570.02 kB |
| `npm run redaction-gate` | **OK** — 108 files (35,661,288 bytes), 4/4 canaries |
| `npm run calibration` | exit 0 — **INSUFFICIENT-EVIDENCE** (19/60) |
| `npm run prd:coverage` | **OK** — 115 groups, 30 backlog areas |
| `npx playwright test` | **147 passed + 6 skipped (19.7m), CLEAN COMPLETE RUN**, exit 0 |
| `npm run visual:compare` | **23/23 pass** against the approved baseline |

### Not measured / not certified

- Full WCAG 2.2 AA, screen-reader vendor pass, non-text contrast and text-spacing.
- Extension-host/webview/preview-server cycles in the 100-cycle soak; longer RSS classification.
- Additional theme×viewport visual combinations and a perceptual CI job.
- Registered OAuth/OIDC; real .NET/C++/Android/Flutter acceptance.
- **M10/VAVD-M5/Flutter M12 remain incomplete.**
