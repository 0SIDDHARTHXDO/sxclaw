# Session AC — final engineering report

**Date:** 2026-11-06
**Completion:** **COMPLETE for the independently feasible scope; all unavailable-toolchain acceptance is
explicitly BLOCKED with a staged authorization plan.**
**Release verdict:** **Core Windows IDE RC — CONDITIONAL GO (local unsigned preview). Full multi-language
v1.0 — NO-GO** (C++ debug, .NET, Android, Flutter runtimes are environment-blocked, not faked).
**Machine-readable:** `session-ac-evidence/final-ac/commands.json` (12/12 exit 0),
`acceptance-matrix.json` (70 IDs: 36 PASS / 33 BLOCKED / 1 NOT TESTED / 0 FAIL).

**Environment:** Windows 10 19045 x64 · Node 24.20.0 · Electron 44.1.1 · Playwright 1.58.0 ·
Vitest 5.0.0 · packaged candidate `0.1.0-rc.ab.5` (unchanged from AB; no product source modified in AC).

## A. Executive summary

Session AC advanced SXCLAW from "integration contracts implemented" to "verified where tools exist":
genuine MSVC/CMake/CTest C++ acceptance now passes both directly against the installed toolchain and
through the packaged executable (14/14 packaged toolchain journeys). Every unavailable toolchain
(C++ debug adapters, clangd, .NET SDK, NetCoreDbg, Android, Flutter) is recorded BLOCKED with exact
evidence of absence and a staged official-installation plan — nothing was installed, downloaded, or
licensed. The final frozen chain passed clean: unit **5,812 + 6 skips**, source Electron
**173 / 9 skips / 0 failed**, packaged **90 / 0 / 0**, visual **23/23** (zero approvals), calibration
honestly still **INSUFFICIENT-EVIDENCE 19/60**.

## B. Session AB handoff (verified, not assumed)

AB receipts read and re-verified: rc5 executable/installer exist (`baseline.json`), AB final gates
(unit 5,812+6, Electron 173+9, packaged 81/0/0), and the AB source freeze matched the tree at AC start
(changed [], added []). No P0 from AB. The directive-mandated documents exist and were used.

## C. Repository integrity

Unborn `master`, 0 tracked files, 32-byte index, no lock, pre-existing pack/temp objects retained.
No Git cleanup/stage/commit/push. Disk at AC start 15,056,977,920 B free; no deletion performed for space.
`session-ac-evidence/baseline.json` records the read-only audit.

## D. Toolchain inventory

Corrected inventory (`toolchain-inventory.json`; superseded PATH-only probe retained): **MSVC x64
BuildTools 14.44.35207** + VS-bundled **CMake 3.31.6-msvc6/CTest/Ninja** (STATE A — genuine acceptance);
**.NET runtime 9.0.7 only** (no SDK); Node v24.20.0 and Python present. Missing (STATE C): lldb-dap,
gdb, clangd, netcoredbg/vsdbg, .NET SDK, JDK, Android SDK/platform-tools/build-tools/cmdline-tools,
adb, gradle, emulator+image+AVD, flutter, dart.

## E. Shared execution infrastructure

Preserved, not rebuilt: every language continues to route through the managed task runner (Job-Object
ownership from AB), toolchain registry/selections, CMake/CTest services, DAP manager, LSP manager,
build scheduler, workspace ownership. No new independent engine. Execution identity, main-process
command validation, cancellation ownership, and real-output-only completion are covered by the
existing suites, which all passed unchanged.

## F. C++ compilation — REAL

Direct acceptance (`cpp-real-acceptance.json`, VS generator, x64): configure 4,640 ms → **Debug build
5,147 ms → Release 2,723 ms → run `ac-native-answer=42` → CTest Debug/Release pass → PDB present**;
a deliberately broken source **fails with exit 1 and real compiler diagnostics**; restored source
rebuilds clean. Two retained failed attempts (vcvars64 path) document the correct generator approach.

## G. C++ debugging — BLOCKED

No `lldb-dap.exe`/`gdb.exe` exists on the machine. AC-CPP-06..09 BLOCKED (Stage 1). Product-side,
the native-debug panel already names the missing compiler/build-system/adapter instead of faking
(`native-debug` refusal journeys pass).

## H. clangd — BLOCKED

Absent from PATH and VS trees (Stage 1). Existing LSP journeys (TypeScript server) pass; C++ semantic
acceptance remains blocked, not simulated.

## I–K. .NET — BLOCKED except resolution correctness

`dotnet --list-sdks` is empty (runtime 9.0.7 only). Packaged W-SDK/PROJ + W-WIN journeys prove the
runtime-vs-SDK distinction and `global.json` handling are correct (AC-DOTNET-01/02 PASS); build/run/
test/managed-debug (03..10) are BLOCKED pending Stage 2. The dotnet-debug panel's honest refusal passed.

## L–M. Android — BLOCKED

No JDK/SDK/adb/Gradle/emulator/image/AVD. X-PROJECT/X-SAFE (honest offline refusals; poisoned probes
never executed) and X-WIN (window ownership) pass; AC-ANDROID-01..10 BLOCKED (Stages 3–4). M10/VAVD-M5
stay incomplete; M11 additionally needs debugger POC work — an SDK install alone cannot close it.

## N–O. Flutter/Dart — BLOCKED

No Flutter/Dart SDK. Y-PROJECT/Y-DART (metadata distinction; standalone Dart offers no Flutter actions)
and Y-WIN (window ownership) pass; AC-FLUTTER-01..10 BLOCKED (Stage 5). Flutter M12 incomplete.

## P. Packaged SXCLAW

**90/90 packaged tests** including the seven newly added toolchain journeys. Real external-toolchain
workflows through the packaged executable: MSVC selection/persistence, Ninja Debug/Release builds,
CTest, preset trust gates, native launch profiles, and multi-window toolchain isolation (AC-PKG-01..10
PASS). The packaged app correctly resolves the user-selected BuildTools root — no source-tree paths.

## Q. AI coding — preserved

Exact endpoint/model routing (second endpoint receives nothing), 100-chunk streaming, Stop ends
`stopped`, inline red/green with per-hunk approval, stale/dirty/traversal/symlink refusals, exact
approved disk bytes — all in the packaged suite. No fallback policy exists; approval remains the only
write boundary; AI-suggested commands still pass the task/consent gates.

## R. Extensions — preserved

Real fixture VSIX lifecycle (install→disable→enable→restart→uninstall), activity-bar view, commands,
prompts, output, secure webview, permission refusal, host-failure isolation, contribution cleanup —
all packaged-tested. Compatibility matrix unchanged; no fake APIs.

## S. Multi-window

Independent projects/toolchains/AI/extension state; closing a native build window preserves another
window's running Node debugger (S-WIN/X-WIN/Y-WIN); concurrent tasks with cancellation; CTest state
per window. AC-WIN-01..04 PASS; AC-WIN-05 (device ownership) NOT TESTED — no device exists.

## T. Security

No privilege/permission/sandbox changes in AC. Redaction gate clean (108 files / 0 matches);
`sanitiseEnv` family tests green; cross-window patch access refused; no unapproved source writes;
**no SDK/tool installation, license acceptance, PATH/virtualization change, or installer execution
occurred in AC.**

## U. Performance/accessibility

Existing packaged perf journeys re-passed (typing, 30-tab, streaming-typing, marketplace scale,
extension lifecycle); toolchain probes remain bounded/consent-gated with no per-keystroke discovery.
The five accessibility journeys re-passed; no WCAG certification claimed. No timing regressions were
observed vs AB; no new performance claims are made beyond the recorded journeys.

## V. Quality gates (final-ac, frozen source `3cafac24…461b7`)

| Gate | Result |
|---|---|
| Freeze verify (pre + post) | exit 0 / exit 0 — unchanged through the chain |
| Typecheck | exit 0 |
| Unit | **5,812 passed + 6 skipped** (6 environment-gated real-* tests) |
| Build | exit 0 (includes task-job helper provenance compile) |
| Redaction | exit 0 — 108 files, 0 matches |
| Source Electron | **173 passed / 9 skipped / 0 failed / 0 flaky** (21.38 min) |
| Visual | **23/23**, zero baseline approvals |
| Calibration | exit 0 — **INSUFFICIENT-EVIDENCE 19/60**, gates not earned (unchanged honestly) |
| PRD | exit 0 — 115 groups / 30 backlog, structure only |
| Packaged executable | **90 passed / 0 skipped / 0 failed / 0 flaky** (23.68 min) |
| Artifact manifest | 326 files hashed; **114 ASAR bundles byte-match rebuild**; task-job source/binary provenance verified |

## W. Calibration and PRD

Audited methodology: corpus is 19 hand-labelled fixtures; `MIN_CASES_FOR_GATE = 60`. The real C++
runs are eligible future corpus triples but were **not** hand-labelled into the corpus this session —
inflating to "60" from process receipts would violate the oracle-labelling rule, so the verdict stays
INSUFFICIENT-EVIDENCE. PRD structure gate passed; structure ≠ feature acceptance. Runtime-verified
features are tracked in the capability matrices, not the structure count.

## X. Changed files

Product source: **none**. Test/config only: `playwright.packaged.config.ts` (added 7 toolchain
journeys to the packaged manifest — included in the frozen identity). Reports/evidence: the seven
SESSION_AC_* documents, `session-ac-evidence/*` receipts, and the living-doc updates listed in the
acceptance file. Frozen identity changed from AB's `394c51…` solely because of that test-manifest
change; it was frozen before the chain and verified unchanged after.

## Y. Toolchain authorization plan

`SESSION_AC_INSTALLATION_APPROVAL.md` — five independent stages (LLVM; .NET SDK + managed debugger;
Android build tools; Android emulator + one image; Flutter SDK), each with official publisher/source,
license, expected footprint, PATH implications, rollback, and the exact AC cases it unblocks.
**No stage was executed.** The user may approve stages independently.

## Z. Remaining release blockers

`SESSION_AC_RELEASE_BLOCKERS.md`: no known P0; seven P1 environment blockers (above); P2 engineering
items (calibration corpus growth, device-ownership test, M10/M11/M12 scope, ONNX notices, installer
acceptance, signing/update trust).

## AA. Release verdict

**Core Windows IDE RC: CONDITIONAL GO** — local unsigned technical preview, verified through the
packaged executable with the genuinely available toolchains. **Full multi-language v1.0: NO-GO** —
C++ debugging, .NET build/debug, Android, and Flutter runtime acceptance remain BLOCKED on missing
external tools and must not be relabelled as ready.

## AB. Next milestone recommendation

1. After the user approves specific stages of the installation plan, run the corresponding genuine
   acceptance (LLDB-DAP PDB caveat recorded; M11 needs implementation work; VAVD consent-gated AVD flow).
2. Grow the calibration corpus with hand-labelled real-process cases (now available from C++/Node/Python).
3. Close carried AB items: ONNX notice inventory, authorized installer/upgrade/uninstall environment,
   signing/update-trust decision.

## AC. Repository and system integrity

No project source deletion; no Git cleanup/reset/prune/stage/commit/push/backup replacement; no
external software installed, downloaded, updated or licensed; no license acceptance; no global PATH
or virtualization change; no installer execution; no signing, publication or deployment; no services,
firewall rules or startup tasks added. Disposable fixtures/profiles were created and removed by tests.
All prior candidates, failed attempts and Git objects remain preserved.
