# Session handoff — Project Titan (latest Session AH, 2026-11-07)

CURRENT AH: PARTIAL / NO-GO. See final-gates.json: unit5888/6skip; latest source185pass/1fail/9skip (LNK1168 unresolved); rc3 targeted package11/11, full current package not run. Earlier rc1 full gates are historical.


## AH active checkpoint

Read SESSION_AH_DIRECTIVE.md, SESSION_AH_MASTER_CAPABILITY_MATRIX.json, SESSION_AH_ARCHITECTURE_AUDIT.md,
SESSION_AH_MISSING_FEATURE_IMPLEMENTATION.md and SESSION_AH_TITAN_ACCEPTANCE.md. Initial87-row inventory;
real safety/scheduler/verifier fixes shipped. Regression-03 unit5888/6skip and targetedElectron16/16,
source1555 identity7bc15b65...588bd96. New unsigned release/session-ah-rc1/win-unpacked built and10/10
packaged safety tests passed. Full source suite RUNNING, full package/visual gates still pending.
Account isolation, browser per-request policy, Windows host scope, physical speech/duplex and true
cross-pillar task acceptance remain open. No full-product completion/release approval. No SDK install,
installer execution, signing, publication or Git authorization. Earlier reports below are historical.

## Session AB — actual Windows candidate, partial full-directive acceptance

Read `SESSION_AB_FINAL_REPORT.md`, `SESSION_AB_ACCEPTANCE.md`, `WINDOWS_PACKAGING.md`,
`WINDOWS_INSTALLER_ACCEPTANCE.md`, `SESSION_AB_SECURITY_AND_SUPPLY_CHAIN.md`,
`SESSION_AB_PERFORMANCE_AND_RELIABILITY.md`, `SXCLAW_V1_RELEASE_READINESS.md`,
`SESSION_AB_ASTRA_REVIEW_BRIEF.md`, and `session-ab-evidence/final-gates.json`.

Actual candidate: `release/session-ab-rc5/win-unpacked/SXCLAW.exe`; installer:
`release/session-ab-rc5/SXCLAW-0.1.0-rc.ab.5-x64-unsigned.exe`. Both NotSigned; installer not executed.
Final gates: unit5812+6skip; source Electron173+9skip/0fail; packaged81/81/0skip/0flaky;
visual23/23 with zero approvals. Expanded1542-input freeze unchanged;114 ASAR bundles match rebuilt
out;326 artifacts hashed. Source identity: `394c5111e6ab2e2afbe1ab2a7eaa29c886ca8740a24a501e1d5ea5d03030171e`.

The package now ignores renderer dev/test overrides and leaves Windows protocol registration to
NSIS. Native ONNX DLLs unpack; test/spec/maps excluded; local build clears hosted-account config.
The expanded soak found a real Windows taskkill snapshot/pipe-close race; rc5 adds a project-owned
Job Object launcher (suspend→assign→resume, stdin EOF terminates job). It requires Windows .NET
Framework runtime; no compiler/runtime was installed.83 focused unit +10x100-cycle timing sweeps
and final81 packaged tests passed. ADR035/036 and process failure receipts document the repair.

Full directive **PARTIALLY COMPLETE**:100-ID matrix85 PASS/8 BLOCKED/6 NOT TESTED/1 N/A. Conditional
GO only for local unsigned limited preview; NO-GO public/stable distribution. Remaining: authorized
isolated install/upgrade/uninstall, taskbar/shortcut identity/icons, ONNX license text and broader
advisory/binary inventory, packaged malformed/forged IPC and endpoint matrix, cold-OS/long-horizon
soak, live hosted providers and missing SDK/device/adapter acceptance. M11 has implementation scope;
SDK installs do not automatically close it. No sign/publish/Git cleanup/commit/install authorized.

AA facts below are historical: benchmark values were milliseconds, not microseconds, and admission
is after Electron deserialization. See `session-ab-evidence/baseline-corrections.md`.

## Session AA — previous implementation

Read `SESSION_AA_DIRECTIVE.md`, `SESSION_AA_FINAL_REPORT.md`, `SESSION_AA_ACCEPTANCE.md`,
`SESSION_AA_SECURITY_AUDIT.md`, `SESSION_AA_PERFORMANCE_REPORT.md`,
`SESSION_AA_ACCESSIBILITY_REPORT.md`, `SESSION_AA_RELEASE_READINESS.md`,
`SESSION_AA_ASTRA_REVIEW_BRIEF.md` and `session-aa-evidence/final-gates.json`.

**Enterprise hardening scope complete; release remains NO-GO pending user authorization.** Three
targeted changes, no renderer/UI change: (P0) global bounded IPC admission (`ipc-payload.ts`,
ADR-034: 32 MB/depth 24/100k nodes/functions+typed arrays rejected; 6.7–39.4 µs measured overhead);
(P1) extension host deactivate→reactivate regression; (P1) AI stream shutdown persists an interrupted
assistant row with no post-shutdown writes. Accepted final gate: typecheck/build exit 0; unit
**5,807 passed +6 skipped** (458 files +4 skipped, 188 s); Electron **173 passed, 0 failed, 8 skipped**,
181 total, 21.6 m, 0 flaky; visual **23/23 with zero approvals**; redaction 108 files/36,392,249 B/
4 canaries; calibration INSUFFICIENT-EVIDENCE 19/60; PRD 115/30; **1,474** source/test files frozen
unchanged. Attempt 1 (retained) failed Electron 169/1/11 solely because OS temp cleanup had removed the
`%TEMP%\sxclaw-lsp-real` LSP fixture; restored from the test headers' documented provisioning and the
whole chain re-ran clean — only attempt 2 is acceptance.

Remaining blockers unchanged and environment-bound: no extension signature verification, no hosted AI
credentials, no Android/Flutter/.NET/native SDKs (6 unit + 8 Electron skips), no signing/packaging.
M10/VAVD-M5/M11/Flutter M12 incomplete. Session AB start point: get user decisions on SDK installs,
hosted credentials and signing, then run the gated real-acceptance journeys; otherwise implement the
extension signature-verification trust chain behind an approved ADR. No install/commit/push authorized.

## Session Z — previous implementation

Read `SESSION_Z_FINAL_REPORT.md`, `SESSION_Z_ACCEPTANCE.md`, `SESSION_Z_ASTRA_REVIEW_BRIEF.md`,
`EXTENSION_COMPATIBILITY_MATRIX.md`, `AI_CAPABILITY_MATRIX.md`, `SESSION_Y_DIRECTIVE.md` and
`session-z-evidence/final-gates.json`.

**Independently feasible AI/marketplace reliability scope is complete.** Open VSX discovery can no
longer bypass review: the Extensions search result opens detail/review, the renderer direct-install path
is removed, and the service refuses `installFromRegistry` with `E-EXT-REVIEW-REQUIRED`. Marketplace
details separate publisher identity, unavailable registry verification, checksum, compatibility review,
permission ratio and runtime activation. The shared AI registry retains exact routing, and a new test
proves no silent fallback when the selected adapter fails. Existing VSIX activation, staged update/
rollback, secure webviews, inline Monaco red/green/hunk approval and multi-window ownership remain
passing. No duplicate AI/provider or extension-host architecture was added.

**Final accepted gates:** typecheck/build exit 0; unit **5,802 passed + 6 skipped** (457 files + 4
skipped, 179.86 s); Electron **173 passed, 0 failed, 8 skipped** (181 total, 21.6 m, no retries); visual
**23/23** after explicit documented Marketplace baseline approval; redaction **108 files /
36,390,181 B / 4 canaries**; calibration **INSUFFICIENT-EVIDENCE 19/60**; PRD **115/30**. Source freeze:
**1,472 files** SHA-256 unchanged during the gate. Raw: `session-z-evidence/final-verification.log`,
`final-electron.json`, `final-visual-report.json`, `final-source-hashes.json`, `final-gates.json`. The
first attempt and targeted repairs are retained; only the clean run is acceptance.

**Boundaries:** no live hosted AI credentials; no package signature-verification/trust-chain
implementation; no arbitrary VS Code API compatibility; no live extension package downloaded/installed.
Eight E2E skips are six mobile/.NET/native environment journeys plus two missing-ESLint fixtures.
M10/VAVD-M5/M11/Flutter M12 remain incomplete. Git remains unborn `master`/0 tracked; Session Z did no
Git maintenance/stage/commit/push/install. Current observed free space was 25.41 GiB and must be
remeasured.

## Session Y — previous implementation

Read `SESSION_Y_FINAL_REPORT.md`, `SESSION_Y_ACCEPTANCE.md`, `FLUTTER_CAPABILITY_MATRIX.md`,
`SESSION_Y_INSTALLATION_APPROVAL.md`, `SESSION_Y_ASTRA_REVIEW_BRIEF.md`, `SESSION_Y_DIRECTIVE.md`,
`SESSION_X_GIT_RECOVERY.md`, `GIT_BASELINE_PROTECTION.md` and `session-y-evidence/final-gates.json`.

**Independently feasible Flutter/Dart scope is complete; runtime is environment-blocked.** Shipped:
bounded passive pubspec/lockfile/package-config project model distinguishing Flutter
application/package/plugin from standalone Dart package/console; Explorer integration and workspace-scoped
selection; no-execution discovery; network-consented Pub tasks; bounded per-file Flutter/Dart test tasks;
Dart's documented LSP entry point registration; stronger Flutter run/debug gates for application identity,
entry candidate, package roots, exact live device and ADB online; loopback-only VM-service data; and
two-window Flutter/Node isolation. No duplicate Flutter runner/SDK registry was added.

**Final accepted gates:** typecheck/build exit 0; unit **5,801 passed + 6 skipped** (457 files + 4
skipped, 203.00 s); Electron **172 passed, 0 failed, 8 skipped** (180 total, 22.5 m, no retries); visual
**23/23**, max **0.005738**, baseline unchanged; redaction **108 files / 36,388,647 B / 4 canaries**;
calibration **INSUFFICIENT-EVIDENCE 19/60**; PRD **115/30**. Source freeze: **1,472 files** SHA-256,
unchanged during the accepted run. Raw: `session-y-evidence/final-verification.log`, `final-electron.json`,
`final-visual-report.json`, `final-source-hashes.json`, `final-gates.json`. The one earlier complete
attempt and its network-consent test repair are retained; it is not acceptance.

**Host blockers:** no Flutter/Dart SDK, no resolved Pub cache, no analyzer/device/VM service/adapter, no
Android JDK/SDK/ADB/emulator/image/AVD. Real Pub resolution, Dart LSP, Flutter run/debug, hot
reload/restart, tests and DevTools remain **BLOCKED**. Eight E2E skips are six mobile/.NET/native
environment journeys plus two independent missing-ESLint fixtures. M10/VAVD-M5/M11/Flutter M12 remain
incomplete. Git remains unborn `master`/0 tracked; Session Y did no Git maintenance/stage/commit/push/
backup/install. Current observed free space was 26.47 GiB and must be remeasured.

## Session X — previous implementation

Read `SESSION_X_FINAL_REPORT.md`, `SESSION_X_ACCEPTANCE.md`, `SESSION_X_AUDIT.md`,
`ANDROID_CAPABILITY_MATRIX.md`, `ANDROID_GRADLE_WORKFLOW.md`, `SESSION_X_INSTALLATION_APPROVAL.md`,
`SESSION_X_ASTRA_REVIEW_BRIEF.md`, `SESSION_X_GIT_RECOVERY.md`, `GIT_BASELINE_PROTECTION.md` and
`session-x-evidence/final-gates.json`; original scope is `SESSION_X_DIRECTIVE.md`.

**Independently feasible scope is complete; Android runtime is environment-blocked.** Shipped: a
bounded/canonical passive Android project/module/source parser with honest unresolved variants; Explorer
navigation plus workspace-scoped persisted module/variant/device selection; separate JDK/SDK/component/
ADB/emulator/image readiness; versioned AGP/Gradle/JDK compatibility; typed managed build/rebuild/clean/
local-JVM-test planning through the existing runner; no wrapper bootstrap and exact retained distribution
verification; fresh AGP artifact association, bounded hash/aapt inspection and reserved immutable
install/launch receipts; official-tool device/AVD/emulator ownership, confirmed-exit and per-window
Stop/restart; corrected startup/source invalidation and two-window isolation. Existing C++/Node/Python/
.NET/AI/extension behavior is preserved. No duplicate Android build runner or project manager was added.

**Final accepted gates:** typecheck/build exit 0; unit **5,790 passed + 6 skipped** (455 files + 4
skipped, 358.85 s); Electron **169 passed, 0 failed, 8 skipped** (177 total, 27.4 m, no retries); visual
**23/23**, max **0.00421**, baseline unchanged; redaction **108 files / 36,329,214 B / 4 canaries**;
calibration **INSUFFICIENT-EVIDENCE 19/60**; PRD **115/30**. Source freeze: 1,466 files SHA-256, unchanged
during the accepted run. Raw evidence: `session-x-evidence/final-verification.log`, `final-electron.json`,
`final-visual-report.json`, `final-source-hashes.json`, `final-gates.json`. The three earlier failed
attempts and their exact repairs are retained in the same directory; none is acceptance.

**Host blockers:** no Java/JDK on PATH, no `ANDROID_HOME`/SDK, no ADB, no verified retained Gradle
distribution, no emulator/image/AVD. Real Gradle compile/JVM test, APK install/launch/logcat, official
emulator boot and Java/Kotlin debugging are **BLOCKED**, not passed. The 8 E2E skips are 6 mobile/.NET/
native environment journeys plus 2 independent missing-ESLint fixtures. M10/VAVD-M5/M11/Flutter M12 remain
incomplete. Next step requires separate authorization for the staged JDK/SDK/Gradle/device installation;
see `SESSION_X_INSTALLATION_APPROVAL.md`.

**Git:** Session X performed no backup, gc/prune/clean/reset, staging, commit, push, signing or deployment
and did not delete temp/ignored files. Historical read-only audit: unborn `master`, 0 tracked, 12.29 GB
`.git` incl. 11.84 GB `tmp_obj_*`, 17.71 GB full workspace, 34.19 GiB free at observation. Independent
full source+`.git` backup needs ≥21 GiB and separate approval. Do not treat these old counts as current.

## Session W — previous implementation

Read `SESSION_W_FINAL_REPORT.md`, `SESSION_W_ACCEPTANCE.md`, `SESSION_W_AUDIT.md`,
`DOTNET_SDK_RESOLUTION.md`, `SOLUTION_EXPLORER.md`, `SESSION_W_INSTALLATION_APPROVAL.md`,
`SESSION_W_ASTRA_REVIEW_BRIEF.md`, `GIT_BASELINE_PROTECTION.md` and `session-w-evidence/final-gates.json`;
original scope: `SESSION_W_DIRECTIVE.md`. Independently feasible scope complete: selected-host SDK
probing, workspace-confined `global.json` resolution (supported rollForward/prerelease), per-project
runtime-vs-SDK/build/run readiness, richer passive solution metadata (stable ids, packages/framework
refs/test markers), restore-safe build/test planning, explicit warned Restore, and two-window SDK
isolation.

Final: unit **449 files passed +4 skipped, 5,610 tests passed +6 skipped**, 177.89 s; Electron **166
passed, 0 failed, 8 skipped**, 174 total, 22.0 m; visual **23/23**, max 0.004866, baseline unchanged;
redaction 108 files / 36,164,390 B / 4 canaries; calibration INSUFFICIENT-EVIDENCE 19/60; PRD 115/30.

Toolchain: .NET host/runtime 9.0.7 x64, **no SDK**, no MSBuild, no NetCoreDbg, no Roslyn/OmniSharp, no
csc on PATH. Real .NET build/run/test/debug and C# semantic intelligence remain **BLOCKED**, not passed.
Official candidates (not downloaded): .NET SDK 9.0.320 ZIP; NetCoreDbg 3.2.0-1092 Windows zip
3,524,161 B with SHA-256. No installs, licences, PATH/virtualization changes, staging, commit, push,
reset, clean, prune or gc occurred. Git remains unborn `master`, 0 tracked, DB35; the repository
recovery plan is `GIT_BASELINE_PROTECTION.md`. Session V and earlier blocks below are historical.

## Session V — previous implementation

Read `SESSION_V_FINAL_REPORT.md`, `SESSION_V_ACCEPTANCE.md`, `SESSION_V_AUDIT.md`, `CTEST_EXPLORER.md`,
`SESSION_V_TOOLCHAIN_APPROVAL.md` and `SESSION_V_ASTRA_REVIEW_BRIEF.md`; original scope:
`SESSION_V_DIRECTIVE.md`. Independent scope complete: real CTest 3.31 JSON v1 case discovery, labels,
disabled/source metadata, exact test-number execution, per-test JUnit output, rerun-failed, managed
cancellation, stale/config refusal and per-window isolation are implemented through the existing
managed runner. 15 unit tests and 3 real MSVC/Ninja/CTest E2E pass. Final unit: **447 files passed +4
skipped, 5,594 tests passed +6 skipped**, 152.96 s; final Electron **166 passed, 0 failed, 6 skipped**
(172 total, 18.9m); visual **23/23**, max 0.005747, baseline unchanged; redaction 108 files /
36,126,477 B / 4 canaries; calibration INSUFFICIENT-EVIDENCE 19/60; PRD 115/30.

The final regression also fixed two real races: modal Escape no longer depends on palette input focus,
and environment snapshots use monotonic request generations with workspace-scoped event filtering so a
late startup probe cannot blank a newer Re-check. The visual capture now waits for the settled
multi-language readiness surface; the approved baseline was not changed. Failed full-suite logs are
retained in `session-v-evidence/`.

Toolchain recheck 2026-11-05: MSVC 19.44.35228, CMake/CTest 3.31.6, Ninja 1.12.1 are installed in
Build Tools; no `lldb-dap`/LLDB/GDB, no `clangd`; .NET runtime 9.0.7 only, no SDK; Android/Flutter
absent. Native breakpoint and clangd semantic acceptance remain **BLOCKED**. The smallest official
approval candidate is LLVM 20.1.8 Windows x64 portable archive (939,541,912 B); nothing was downloaded.

No installs, license acceptance, PATH/virtualization changes, staging, commits, push, signing, release
or deployment occurred. HEAD remains unborn master; DB head35. M10/VAVD-M5/Flutter M12 remain incomplete.
The Session U/T/S/R blocks below are historical where they describe earlier gates.

## Session U — previous implementation

Read SESSION_U_FINAL_REPORT.md, SESSION_U_ACCEPTANCE.md, SESSION_U_AUDIT.md, CMAKE_PRESETS.md and
EDITOR_SESSION_RESTORATION.md; original scope: SESSION_U_DIRECTIVE.md. Final: typecheck/build0; 5,577
unit passed+6 skipped; 163 Electron passed+6 skipped, clean 20.5m; visual23/23; redaction
108 files/36,041,034B/4 canaries; calibration insufficient19/60; PRD115/30; DB35/unborn master.

CMake presets: passive bounded metadata schema1-6; real CMake/CTest `--preset` execution; Debug/Release
builds/run, CTest and compiler failure verified; cache/kit/config verification; resolved build dir for
metadata/compile DB; explicit trusted refresh via plain `--list-presets`; selective refusal of
unsupported includes/macros/out-of-workspace dirs. Editor: 30-tab content/order/pins/cursor/selection/
scroll restore, missing-file Retry, stale-workspace cancellation, external conflict/reload; no unsaved
crash recovery. AI fixture isolated to a child process; 100 chunks verified.

Remaining: real native DAP/clangd semantics, .NET SDK/NetCoreDbg, Android emulator/images/AVD, Flutter;
M10/VAVD-M5/M12 incomplete. No installations/commits. Earlier Session T/S/R sections are historical.

## Historical Session T handoff

Read SESSION_T_FINAL_REPORT.md, SESSION_T_ACCEPTANCE.md, SESSION_T_AUDIT.md and
SESSION_T_INSTALLATION_APPROVAL_PLAN.md. The original scope is SESSION_T_DIRECTIVE.md.
T builds upon the existing Environment/Task/IDE/Explorer services, no duplicate runner or installer.
Final independent scope complete: typecheck/build0;5,561 unit passed+6 skipped (442 passed files/4 skipped);
full Electron156 passed+6 skipped,CLEAN17.6m/no retries;visual23/23;redaction108 files/35,964,906B/4
canaries;calibration insufficient19/60;PRD structure115/30. Exact log/snapshots: session-t-evidence.
Native DAP now separates identity, initialize-only transport, target/PDB static compatibility and
actual runtime verification. LLDB stdio/env/init extensions and GDB14 main-stop/native DAP are corrected.
Requests/framing/disconnect/initialized waiters are bounded, UTF-8 byte-correct and failure-cleaned.
Debugpy's deferred launch uses configuration-before-response too; actual Node/Python regressions pass.

CMake databases are bounded/canonical/exact; unsafe response/plugin/VFS indirect flags refuse. clangd
selection is optional and existing-file-only, with disabled workspace config/no query-driver. It reads
an owned snapshot of validated metadata/unchanged commands. Fingerprints/watchers/owner generations
invalidate sessions without old-workspace cleanup collecting new work. Actual clangd remains absent.
Nested project open/closed/selected/filter/scroll state and deduped source/header navigation persist.
Build/debug controls show native/compilation status honestly; failed recent builds block old output.

Real native MSVC/Ninja Debug/Release/CTest remains verified; native debugger and semantic LSP remain
blocked. Final counts/logs belong to session-t-evidence/final-gates.json, not historical blocks below.
No installs/licenses/PATH changes/proprietary debugger use or commits occurred. M10/VAVD-M5/M12 remain
incomplete; HEAD unborn master/zero tracked files and DB35 preserved. Do not propagate Q's unsupported
PID-reuse diagnosis; the proven R fix is detaching both ownership sets before awaiting old shutdown.

## Historical Session S handoff

## Session S — current implementation and evidence

Read SESSION_S_FINAL_REPORT.md, SESSION_S_AUDIT.md, SESSION_S_ACCEPTANCE.md and
SESSION_S_INSTALLATION_PLAN.md. Original requirements are preserved in SESSION_S_DIRECTIVE.md.
S extends existing R systems: persisted CMake generator/configuration/kit/target; separated explicit
build dirs; real File API targets/sources/artifacts and compile_commands; actual Ninja Debug/Release/
CTest; passive SLN/SLNX/CSProj/VCXProj hierarchy in existing Explorer; native lldb-dap/gdb launch.json
profiles, strict adapter snapshot, PE/PDB GUID+age/architecture validation and failed-prebuild refusal.
New real multi-window test closes native build A while Node debugger B remains live.

No native DAP/clangd found in bounded installed locations; proprietary VS components not invoked.
Native breakpoint/stack/locals/step and C++ semantic LSP remain blocked. No XML metadata/static PDB
check is compiler/debugger acceptance. .NET/Android/Flutter requirements and M10/VAVD-M5/M12 unchanged.

Final S gates: typecheck/build 0; 435 unit files / 5,300 passed + 6 skipped; Playwright 154 passed +
6 skipped (18.4m), visual 23/23 unchanged baseline, redaction 108 files / 35,846,567 B / 4 canaries,
calibration insufficient 19/60, PRD structure 115/30. Machine-readable record and frozen measurement
JSONs/screenshots: session-s-evidence/. All user work preserved, HEAD unborn, no staging/commit/install.

---

# Historical Session R handoff

## Session R — current implementation

The active user directive is Session R (multi-language/compiler/mobile execution), not Q's suggested
next task. See `SESSION_R_FINAL_REPORT.md`, `SESSION_R_AUDIT.md`, `SESSION_R_ACCEPTANCE.md`,
`TOOLCHAIN_SELECTION.md` and `SESSION_R_INSTALLATION_PLAN.md`.

Delivered: native existing-installation picker with workspace/user scope, strict validation,
reset/revalidate, exact executable resolution and effective env plan; real MSVC and CMake compile/run
through the existing managed task runner and Electron UI; language project metadata/actions;
Android nested modules, batch quoting and SDK env fixes; Flutter cache/owner safeguards; task queue
and DAP snapshots; owner-bound window env callbacks.

Corrected facts: MSVC 19.44.35228 x64/CMake/Ninja are installed in BuildTools outside PATH. No .NET SDK,
JDK/Android/Flutter or native/managed DAP was found. Q's PID-reuse explanation was unproven; R fixes
old workspace cleanup collecting new DAP after an LSP await, with deterministic regression.

**Final R gates:** typecheck/build exit 0; 432 unit files passed + 4 skipped, 5,158 tests passed +
6 skipped; full Playwright **150 passed + 6 skipped (18.8m)**; visual **23/23** against unchanged
approved baseline; redaction 108 files / 35,727,879 bytes / 4 canaries; calibration insufficient 19/60;
PRD structure 115/30. Exact JSON: `session-r-evidence/final-gates.json`.

New UI acceptance covers real selected-MSVC/CMake configure/build/run, reload persistence, invalid
selection refusal, and two native windows with isolated toolchains/project actions. Screenshot review
also fixed post-build configuration refresh and selected compiler display before the final run.
Starting R full E2E was 145 passed / 2 failed / 6 skipped and is retained as historical failure evidence.
No installations/commits/staging/PATH changes authorized or performed. M10/VAVD-M5/Flutter M12 remain
incomplete.

---

# Historical handoff through Session Q

**Date:** 2026-11-04. **Repository:** `C:\Users\SIDHU\Documents\NEWAP`.
**Working tree:** continuous with Sessions 14–43. **Nothing committed** (the baseline commit is
still unauthorized).

> **Authoritative current-state summary:** the `MASTER CONSOLIDATED HANDOFF` block at the TOP of
> `memory.txt`. The complete Session Q engineering context is
> `docs/implementation/SESSION_Q_CONTEXT_TRANSFER.md`; the ready-to-paste next-agent prompt is
> `GPT6_ASTRA_PROMPT.md`. A ready-to-paste prompt for the next agent is `NEXT_SESSION_PROMPT.md`.
> Sessions
> 16–31 are appended at the end of this file; session 19 started the Ultimate Adaptive IDE directive,
> session 20 delivered VSIX contribution UI, session 21 delivered AI-native coding, session 22
> delivered native multi-window projects and recovery, session 23 delivered the web visual
> designer plus per-window preview ownership, session 24 delivered bounded extension APIs and
> the isolated sidebar webview runtime, session 25 delivered the neutral workbench, non-intrusive
> AI review, the real marketplace and contextual project actions, session 26 delivered inline
> Monaco AI previews, one shared provider/model registry, staged extension update/rollback and a
> bounded `.vscode/settings.json` reader, session 27 delivered scoped extension
> secrets/state, a local auth provider, process tasks/Node launch configs and hunk-level AI approval,
> session 28 delivered dependency/background/shell tasks, bounded problem matchers, Python
> launch, Node attach, contextual Run/Debug and grounded AI activity, session 29 delivered
> genuine Python attach, task identity/cross-source references, probe-gated language readiness,
> accessibility journeys, a deterministic visual baseline and bounded resource measurements,
> session 30 delivered the debugger launch root-cause fix, per-keystroke rescan removal,
> perceptual visual gate, WCAG contrast/text-scaling checks and a bounded soak, and session 31
> delivered 23-view visual coverage, per-key 30-tab/streaming measurements, a 5,000-record catalog
> benchmark, a real 100-cycle soak and 200%/forced-colors semantic checks (Session Q is PARTIAL:
> full WCAG, extension-host soak repeats, OAuth and unavailable toolchains outstanding).

## What this session did

1. **Read the complete Master PRD** (2,809 lines) and copied it to the canonical repository path
   `docs/SXCLAW_PROFESSIONAL_IDE_MOBILE_PLATFORM_MASTER_PRD.md` (no content change).
2. **M0 audit and artefacts**:
   - `docs/implementation/PRD_TRACEABILITY.md` — every requirement family mapped to status,
     implementation and evidence, with blocked items naming the missing external input.
   - `docs/implementation/IMPLEMENTATION_ROADMAP.md` — M0–M16 state and next task.
   - `docs/implementation/TECHNICAL_RISK_REGISTER.md` — PRD risks + local dependencies.
   - `docs/implementation/POC_RESULTS.md` — 2 POCs passed, 2 blocked, 1 partial, 6 not started.
   - `docs/implementation/TEST_EVIDENCE.md` — executed gates and what is NOT measured.
   - `docs/implementation/ADR_INDEX.md` — the ten PRD decisions, with open ones named.
3. **First implementation slice (M3/PRD §9.1 + PRJ-005/009)**:
   - New schema `packages/shared-contracts/src/project-metadata.ts`
     (`sxclawProjectMetadataSchema`, `parseSxclawProjectMetadata`).
   - Every template now emits **`.editorconfig`** and **`.sxclaw/project.json`** (schema v1,
     template id/version, project name, provider hints; no absolute paths/secrets). The
     `csharp-console` SDK path gets README/.gitignore plus both standards, written after
     `dotnet new` with `wx` so a collision is a hard error.
   - `CodeWorkspaceService` writes through one `#writeTemplateFiles` helper; the SDK branch
     removes the partial folder if a standard file collides.
   - Tests: template suite 16/16 (exact manifests, schema parse, path/secret checks);
     workspace suite 33/33 (metadata equality, python/empty, sentinel preservation);
     `new-project.spec.ts` asserts the metadata through the real dialog flow.
   - **`.editorconfig` is now functional**, not just written: a pure parser
     (`apps/renderer/src/code/editorconfig.ts`, documented subset) is applied to each Monaco
     model, so a `[*.py] indent_size = 4` section really makes Tab indent by four while a
     TypeScript file in the same workspace keeps two. Evidence: 7 parser tests and an E2E
     that reads the saved bytes from disk.
   - Also fixed a real flake: `auth-service.test.ts` used a fixed 60 ms sleep for an
     asynchronous retry; it now polls with a 2 s bound (no assertion weakened).

## Gates (final, this tree)

- typecheck **0**
- `npm test` **357 files / 4,652 tests** pass
- `npm run build` **0** (entry 2,067.62 kB; Code workspace 970.41 kB; lazy onig 630.92 kB;
  extension-host 3.66 kB)
- `npm run redaction-gate` **OK** (108 files, 4/4 canaries)
- `npx playwright test` **68 passed** (see `TEST_EVIDENCE.md`)

## Session 2 (2026-10-30, later) — project graph, creation journal, Test Explorer

- **Project graph (PRJ-008):** `project-graph.ts` in `@openassist/environment` reads Node
  dependencies, Cargo `path` deps, Go `require`/`replace`, CMake `add_subdirectory`, Maven
  `<module>` and C# `ProjectReference`; reports reference cycles canonically and prefers real
  entry points as startups. Exposed with `codefs.detectProjects()` and shown in the Languages
  panel (summary, cycle alert, per-card `Depends on`, Startup chip). 7 unit tests + E2E.
- **Creation journal (PRJ-006):** migration 29 `project_creations`; every create writes
  `planned→generating→written→verified→ready` and records `failed` + reason; `resumeProjectCreation`
  writes only MISSING files (a user-edited README survives), verifies every manifest file and
  the metadata, and `forgetProjectCreation` never deletes files. Landing shows unfinished
  attempts with Resume/Forget. An injectable `templateWriter` seam makes the failure path
  deterministic in tests (36/36) and `project-resume.spec.ts` drives the real UI.
- **Test Explorer (TST-001/002, partial):** new bottom **Tests** tab. `discoverTestSuites`
  pairs detected projects with the REAL managed task list (cwd-matched), lists real test file
  names, and refuses to imply a pass: `no-test-task` when only files exist, `no-test-files`
  when the runner has no files. Run uses the existing task runner; state and stdout are real.
  5 discovery tests + E2E (real npm test → passed + output).
- **Gates:** typecheck 0; **357 files / 4,652 tests**; build 0; redaction OK (108 files);
  Playwright **68/68**. Migration tests updated to head 29.
- **NOT DONE from the requested sequence:** LSP completion + rename. No half-built path was
  left behind; this is the next task.

## Session 3 (2026-10-31) — LSP completion, reviewed rename, per-case tests

- **Completion (LANG-002):** normalizer + `ide:completion` + Monaco provider with revision
  guard; `additionalTextEdits` dropped; capability-gated; real tsserver E2E.
- **Rename (LANG-006):** prepare/apply; normalization refuses file ops/outside paths/
  overlaps; base-hash verification before any write; temp+rename with rollback and explicit
  partial reporting; project sources opened for the query (per-file sessions); completeness
  gate refuses an answer that omits a referencing file; F2 preview dialog; dirty refusal.
  Real tsserver E2E proves cross-file rename, stale-file conflict, and apply.
- **Per-case tests (TST-002):** TAP / Node spec / pytest parsing; counts/details; unknown
  format stated; exit 0 with failing cases ⇒ FAILED.
- **Gates:** typecheck 0; **360 files / 4,674 tests**; build 0; redaction OK; Playwright 68/68.
- **NOT DONE:** Phase 4 build DAG. No half-built code left.

## Session 4 (2026-10-31) — Build DAG and Build panel

- **Scheduler:** `build-scheduler.ts` runs each project's real managed task in dependency
  order; cycles refuse the run before anything executes; a failed/blocked dependency blocks
  dependents; independent branches continue; cancellation aborts the owned runs and marks
  queued nodes cancelled; one build at a time (`E-BUILD-BUSY`); per-node state/exit/output.
- **Plan:** `build-plan.ts` maps graph nodes to REAL tasks by kind+cwd, including new
  Release variants (`cargo build --release`, `dotnet build --configuration Release`,
  `cmake --build build --config Release`). Kinds without a build step are `nothing-to-build`.
- **UI:** Build bottom tab — configuration (persisted per profile), Build all, Cancel,
  dependency order via actual start times, per-node state/exit/duration, expandable output,
  cycle/failure explanations, `file(line,col)` navigation (opens the source file), history.
- **Evidence:** 9 scheduler + 4 plan + 3 location tests; `build-dag.spec.ts` with real npm
  builds and a cycle. Gates: typecheck 0; 363 files / 4,690 tests; build 0; redaction OK;
  Playwright 70/70.
- **Limitations:** build configuration is a task-variant selection (Rust/.NET/CMake) plus a
  remembered preference; project-specific argv/env/target profiles are NOT implemented
  because managed tasks have fixed argv. No incremental DAG cache or artifact/signing model.
- **NOT DONE:** nothing from this request; the next slice follows.

## Session 5 (2026-10-31) — workspace build profiles

- **Profiles:** validated Debug/Release, per-project extra argv, provider-supported targets,
  env refs resolved at launch. Stored per workspace in settings; applied through the
  task runner's explicit override (`extraArgs`/`env`), so argv stays an array and no shell
  string exists. Resolved env values are scrubbed from captured output before history.
- **UI:** configuration, target and per-project args in the Build panel; saves through the
  profile API. Env references are supported by the service/IPC but not yet exposed in the UI.
- **Evidence:** 4 profile tests + real-process override test. Gates: typecheck 0; 364 files /
  4,695 tests; build 0; redaction OK; Playwright 70/70.
- **NOT DONE (requested Phases 2–5):** artifact discovery, signing foundation, Test
  orchestration run-all/debug-test, and the next roadmap slice. No half-built code was left.

## Session 6 (2026-10-31) — artifact discovery

- Provider-declared output roots only; workspace-confined realpath/lstat; symlinks never
  followed; states expected/discovered/stale/missing/inaccessible with real size/mtime.
  Discovered-vs-stale compares against the build node's START time. Build panel lists roots
  and files with a Reveal action (main-process confinement; artifacts are never executed).
- Evidence: 7 real-filesystem tests (incl. junction escape) + E2E discovering a real npm
  build artifact. Gates: typecheck 0; 365 files / 4,702 tests; build 0; redaction OK;
  Playwright 70/70.
- **NOT DONE:** Phase 3 signing foundation, Phase 4 env-refs/profile UI completion, Phase 5
  test orchestration, Phase 6 next milestone. No half-built code left.

## Session 7 (2026-10-31) — signing capability, identity, approval foundation

- **Capability detection:** probes real tools only (signtool on Windows, apksigner, codesign on
  macOS). On this machine none exist -> every signable format is `unavailable` with the tool
  named; `gpg` exists but is not accepted as a code-signing provider. No configured-name
  inference, no readiness without a real probe answer and version.
- **Identity:** workspace-relative path, realpath confinement, symlinks/junctions refused,
  regular files only, size/mtime/SHA-256 re-read immediately before signing; a changed or
  stale artifact is refused.
- **Credentials:** secret REFERENCES only, resolved in main; missing secret or invalid
  reference blocks before anything starts; values never returned over IPC/status/logs.
- **States/approval:** unsupported/unavailable/unsigned/signing-ready/signed/verification-
  failed; `signed` impossible without recorded verification; approval is per artifact and
  mandatory. No signing process exists in this build, so even a fully valid request fails
  `E-SIGN-PROVIDER-NOT-IMPLEMENTED`; tests inject a signer to prove it is called ONLY with
  approval + credentials + unchanged identity.
- **UI:** artifact rows expose a Signing status action showing state/provider/reason; no sign
  action is offered while credentials/tools are absent.
- **Gates:** typecheck 0; **366 files / 4,714 tests**; build 0; redaction OK; Playwright 70/70.
- **NOT DONE:** real signing/verification providers, certificate provisioning (final config
  phase), env-reference editor UI, test run-all/debug-test orchestration, next PRD milestone.

## Session 8 (2026-10-31) — env-reference editor + debugger audit

- **Env-reference editor:** add/remove `NAME → secret reference` in the Build panel with
  client validation, per-reference existence status from main (values resolved and discarded),
  workspace persistence, and the existing pre-launch refusal when a reference is missing.
- **Debugger audit:** `DEBUGGER_COMPATIBILITY_MATRIX.md` covers Node/TS, Python, C#, C/C++,
  Java/Kotlin/Android, Rust, Go and Flutter/Dart with adapter, tools, launch/attach,
  breakpoints, stacks, variables, exceptions, limitations and POC evidence. Only Node and
  Python are supported; the rest are explicitly unsupported with the missing dependency named.
- **Gates:** typecheck 0; **366 files / 4,715 tests**; build 0; redaction OK; Playwright 70/70.
- **NOT DONE:** Phase 2 test run-all orchestration, Phase 3 Debug Test, Phase 5 next milestone.
  No half-built code was left.

## Session 9 (2026-10-31) — test run-all orchestration

- **Orchestrator:** `test-orchestrator.ts` reuses `BuildScheduler` (not a second scheduler):
  deterministic plan from discovered suites + graph references, unsupported/skipped marked
  without executing, missing-suite dependencies expressed as blocking ids, per-suite states,
  one active run, cancellation of every owned task, real exit codes/durations/output, parsed
  counts only when machine-shaped, bounded redacted history in settings (10 runs, 4k/suite).
- **IPC/UI:** tests.start/state/cancel/onEvent; Test panel Run All, Cancel All, per-suite run,
  overall progress, per-suite state/exit/duration/counts/output, blocked/unsupported
  explanations, failure-location open, history line.
- **Security:** runner output is redacted with the profile's resolved env values before state
  or history; renderer never receives secret values; argv/env boundaries untouched.
- **Gates:** typecheck 0; **367 files / 4,728 tests**; build 0; redaction OK; Playwright 71/71.
- **NOT DONE:** Debug Test (unsupported per `DEBUGGER_COMPATIBILITY_MATRIX.md`), per-case live
  progress inside a running suite, next roadmap milestone.

## Session 10 (2026-10-31) — live test streaming + per-suite cancellation

- **Streaming:** managed runner gained an output callback; BuildScheduler forwards per-node
  chunks. The orchestrator redacts per chunk, appends to a 200k bounded tail, and emits a
  throttled (120 ms) live TestRun so output/counts appear before completion. Live parsing
  uses COMPLETE lines only, dedupes TAP indices/exact lines, and never invents a running test.
- **Per-suite cancellation:** BuildScheduler has per-node AbortControllers and
  `cancelTask(id)` (removed before abort so duplicates are refused); run-level Cancel All is
  unchanged. A cancelled suite is `cancelled` (never passed); the overall run is `cancelled`;
  independent queued suites continue and can pass. Final output is the scheduler's authoritative
  redacted output, so streaming and final never duplicate.
- **UI:** live output in running suite rows, live pass/fail/skip counts, per-suite Cancel
  button, Run All/Cancel All retained, EN/HI labels.
- **Gates:** typecheck 0; **368 files / 4,736 tests**; build 0; redaction OK; Playwright
  (final run recorded in TEST_EVIDENCE).
- **Limitations:** running-test name stays null (reporters only print on completion); the
  managed task queue may serialise suites, so "independent" completion can mean queued-then-run;
  no per-case streaming beyond counts; Debug Test unsupported.

## Session 11 (2026-10-31) — bounded parallel test execution

- **Policy:** persisted 1–4 (`tests.concurrency.v1`, default 2), validated/clamped in main,
  selector in the Test panel; each run snapshots the limit, so changing it never alters an
  active run. UI shows running/queued counts and the active limit.
- **Scheduler:** TestRunService now creates a per-run BuildScheduler with that concurrency
  (builds keep their existing behaviour; nothing about ordinary builds changed). Ready-queue
  ordering, dependency blocking, per-suite cancel and Cancel All are preserved; queued suites
  are cancelled by Cancel All and never start.
- **Reliability fixes:** live dedupe narrowed to TAP test indices only — identical lines from
  different tests are legitimate and no longer suppressed. Live E2E root cause for the earlier
  full-suite failure was the 60 s slow fixture finishing before the readiness poll under load;
  the fixture now sleeps 10 minutes and the assertion remains unchanged.
- **Evidence:** real-process E2E with three suites and timestamp intervals: policy 1 -> max
  overlap 1; policy 2 -> max overlap exactly 2. Unit: 2 policy + 3 parallel scheduler tests.
- **Gates:** typecheck 0; **369 files / 4,741 tests**; build 0; redaction OK; Playwright 73/73.
- **Limitations:** the managed task budget (default 2) still caps total processes; policy 3–4
  is honoured by the scheduler but cannot exceed that cap until the budget follows the policy;
  test suites queued behind the task budget must wait.

## Session 12 (2026-10-31) — per-run concurrency lease + mandatory Virtual Android Phone PRD

- **Phase 1 — budget alignment without changing the saved budget.** `CodeTaskService` now
  supports a scoped `TaskConcurrencyLease` (`createConcurrencyLease(limit)`,
  `TaskConcurrencyLease.runToCompletion`, idempotent `release`). Admission is per launch:
  a leased launch is bounded by the lease's own cap, an ordinary launch (build, detected
  task, run file, saved config) is still bounded by the saved `maxConcurrentTasks`, and the
  total is bounded by `max(saved, live lease caps)`, clamped to the absolute 16. The saved
  settings/DB value is never written, so "restore" is inherent; release also cancels any
  stranded queued launch owned by that lease and is called from the orchestrator's `finally`
  (success, failure, cancel, exception). Decisions and counter updates happen in one
  synchronous turn, so a budget change cannot race a spawn; `effectiveBudget()` exposes the
  configured/total snapshot for tests.
- **Phase 1 — detection race fixed.** Launching several suites at once on a cold service made
  every detection but the newest decline to publish, and losers returned the empty cache →
  `E-TASK-UNKNOWN`. A detection that loses the generation race now still returns the list it
  just read (it never overwrites the newer published list). Found by the new real-process
  tests; fixed at the root.
- **Phase 1 — orchestrator wiring.** `TestRunServiceOptions.acquireBudget(limit)` returns a
  run-scoped `TestRunBudget` (`maxConcurrentTasks`, `runTask`, `release`); the per-run
  scheduler executes every suite through it. Main wires a `TaskConcurrencyLease`; redaction,
  live output and result mapping are unchanged (one shared `testTaskResult`).
- **Phase 2 — real-process evidence.** `code-task-service.test.ts` adds 4 tests (100 total in
  the two files): limits 1/2/3/4 each run exactly that many concurrent `node` processes
  (timestamp sweep line); a fifth suite stays `queued` at limit 4 and starts only after a
  process ended; budget restored after success/failure/cancellation and a released lease
  refuses work; ordinary launches stay at the saved 2 while a 4-slot lease is active, and one
  launched while the lease owns the total cap never starts. `test-orchestrator.test.ts` adds
  7 budget-lifecycle tests (clamped limit, release on success/failure/cancel/exception, no
  acquire for an empty plan, second run refused without a second budget). Playwright
  `test-explorer.spec.ts` now proves limits 1–4 with FIVE real npm suites: overlap exactly
  1/2/3/4 and, at 4, one suite starting after another ended.
- **Phase 3 — mandatory Virtual Android Phone.** Master PRD §7.3 rewritten as a binding
  requirement: VAVD-001…012 (Pixel-style profile, official SDK/ADB/emulator, create/start/
  stop/restart/remove, Flutter hot reload/debug, logcat/screenshot/status, Run/Debug device
  selection, prerequisite diagnosis, licensing/storage review, physical devices preserved),
  architecture rules (main-process lifecycle, honest state, no silent downloads, per-device
  serialisation), dependencies, VAVD-A1…A8 acceptance tests, VAVD-M1…M5 milestones. §8.3 makes
  it a required Flutter target. Roadmap M10 is now mandatory and blocks M12; traceability adds
  DEV-VAVD; risk register adds RISK-08a…e; §14.1 fixes the 10-step dependency order.
- **Gates:** typecheck 0; **369 files / 4,752 tests**; build 0 (entry 2,092.42 kB); redaction
  OK (108 files, 4/4 canaries); Playwright **73/73 (7.2m)**. Nothing committed.

## Session 13 (2026-10-31) — professional Node.js / TypeScript debugger

- **Attach (A):** `IdeService.attachDap` + `dap:attach`, `NodeInspectorAdapter#attach`. Accepts
  a port (discovered via `/json/list`) or a full `ws://` URL; the target must answer
  `/json/version` with `node.js/<version>` before any WebSocket is opened. Only loopback
  hosts are accepted (`validateInspectorEndpoint`, also pure-tested), credentials are refused,
  a second attach to the SAME endpoint is refused in-process, and the session records
  `attached`/`endpoint`. The adapter never spawns a child for attach; `disconnect` sends
  `terminateDebuggee:false`; a lost attached connection is reported as `disconnected`, never a
  false `exited`. Node allows one inspector client, so an external debugger attaching
  displaces ours — that is documented, not hidden.
- **Conditions and logpoints (B/C):** `DapLaunchInput.breakpoints` now carries
  `{ line, condition, logMessage }`; the built-in adapter compiles every condition/logpoint
  expression with `Runtime.compileScript` (V8's parser) BEFORE binding, so an invalid
  expression is reported as `verified:false` with a message instead of silently never firing.
  Regular conditions are passed to CDP as breakpoint conditions (V8 evaluates them);
  logpoints are generated side-effecting conditions (`console.log(marker + message); return
  false`) — measured on Node 24: **no `Debugger.paused` event at all**, marker-stripped output
  goes to the Debug Console, `{expr}` interpolation runs in the frame, and source files are
  never touched. A throwing condition/interpolation is recognised from V8's `eval` exception
  frame and surfaced as `Breakpoint condition at …:line threw: …`, then execution continues.
  Breakpoints are replace-per-file with remove+rebind, so editing a condition while paused
  reaches the live adapter (`setDapBreakpoints` / `dap:set-breakpoints`).
- **Restart and lifecycle (D):** `controlDap({action:'restart'})` is allowed only for a
  session SXCLAW launched (`DAP_RESTART_UNSUPPORTED` for attach). It deletes the old session
  first (a racing restart gets `DAP_SESSION_UNKNOWN`), disconnects with
  `terminateDebuggee:true`, kills its own child, emits `dap-removed` so the renderer drops the
  row, then launches a fresh session from the same validated config. Terminal states are
  guarded: a clean exit that races the handshake is never rewritten as `failed` (a real
  defect the new tests exposed), and the synthetic `exited` stop reason is not shown as a
  stop. Sessions are capped at 16 (ended rows pruned oldest-first); output is bounded at 300
  lines and coalesced per session; CDP calls have 10 s timeouts.
- **Experience (E):** Debug panel gains a Launch/Attach switch, a per-breakpoint
  condition/logpoint editor persisted in workspace UI state (legacy `number[]` rows still
  load), `if`/`log` badges and distinct gutter glyphs, Restart, watch expressions (re-evaluated
  on every stop), selectable frame scopes (Local/Closure/Global), a Debug Console (`evaluate`
  in frame or global) and a bounded Output view.
  Session rows show `Attached`, the endpoint and an explicit capability line
  (`conditions · logpoints · no source maps`). EN/HI strings and §31 error titles were added.
- **Evidence:** 14 real-process integration tests (`ide-service.real-node-debugger.test.ts`),
  28 new unit tests (logpoint parsing, endpoint validation, contracts, DAP payloads), and 3
  real Playwright journeys (conditional→logpoint, attach→detach survival, restart).
- **Races found by the full suite and fixed:** (1) an attach breakpoint could hit before
  `waitForStop` was registered, leaving a `stopped` session with an empty stack;
  `#settleInitialStop` now refreshes an already-recorded stop for launch and attach (attach
  journey 4/4 repeats). (2) The LSP rename journey queried the `model.ts` per-file session
  while it was still `starting` (`IDE_SESSION_NOT_READY`); the test now waits for that session
  to be ready (4/4 repeats). The product refusals were correct in both cases.
- **Gates:** typecheck 0; **373 files / 4,793 tests**; build 0 (entry 2,100.43 kB); redaction
  OK (108 files); Playwright **76/76 (9.6m)**. Nothing committed.

## Session 14 (2026-11-01) — .NET/C# managed debugger (DOT-006): implemented, real POC BLOCKED

- **Environment audit (refreshed):** `dotnet` **9.0.7 launcher + Microsoft.NETCore.App /
  WindowsDesktop.App 9.0.7 runtimes** are installed; `dotnet --list-sdks` is **empty** (no SDK,
  no `packs/`, no NuGet cache). `netcoredbg` and `vsdbg` are **not present anywhere** on the
  machine. The only C# compiler is the legacy `csc.exe` (.NET Framework). **A runtime cannot
  compile a project, and no managed adapter exists → the real .NET POC cannot run here.**
- **Adapter decision (ADR-011):** **NetCoreDbg 3.2.0** (Samsung, **MIT**) speaks DAP over
  loopback TCP with `--server=<port> --interpreter=vscode` (verified in upstream `main.cpp` and
  README), so the existing DapClient/IdeService are reused unchanged. `vsdbg` is proprietary and
  cannot be redistributed. **Nothing is bundled, downloaded or installed**; the adapter is
  resolved from the composed PATH and refused by name with the official releases URL.
- **Implemented:** registry entry `netcoredbg` (languages `csharp`, TCP, exact args); a new
  `dotnet-debug.ts` with real environment probes (`--version/--list-sdks/--list-runtimes`),
  `.csproj` parsing, bounded project discovery, artifact/PDB resolution that REFUSES
  missing/ambiguous/stale outputs and missing symbols, managed `dotnet build` task matching
  (Debug/Release, cwd-scoped), C# logpoint refusal, and the exact NetCoreDbg Launch config;
  contracts/IPC/preload for `dap:dotnet-status` and `dap:launch-dotnet`; `launchDap` gained a
  MAIN-owned context (language, confined cwd, pre-launch build output) without changing Node or
  Python behaviour; Debug panel gained a **.NET mode** with real readiness chips, project and
  configuration selection, Build-first, and a disabled action when prerequisites are absent.
- **Honesty boundaries:** the .NET adapter does **not** advertise logpoints, so C# logpoints are
  refused with the exact file:line; attach is not offered for NetCoreDbg; exception filters are
  not exposed; the legacy `csc`/Framework workflow is explicitly not a NetCoreDbg target.
- **Verification:** 25 foundation unit tests + a NetCoreDbg DAP payload test + a real-app UI
  refusal E2E (asserts `No .NET SDK`, `NetCoreDbg not installed`, the official install hint,
  `.csproj` discovery, and a disabled Build & Debug). The real POC (`POC-01..10`) is a compiled
  but **environment-gated test that SKIPPED** with both missing prerequisites; it is *not*
  presented as evidence. Node (14 real-process tests) and Python debug suites still pass.
- **Blocker (exact):** install a compatible **.NET SDK** (builds the target and produces the
  portable PDB) and **NetCoreDbg** on PATH (managed adapter). Then run
  `npx vitest run apps/desktop/src/main/ide-service.real-dotnet.test.ts`.
- **Gates:** typecheck 0; **374 files / 4,819 tests passed + 2 skipped**; build 0 (entry
  2,104.82 kB); redaction OK (108 files); Playwright **77 passed + 1 skipped (7.7m)**.
  Nothing committed; VAVD untouched.

## Session 15 (2026-11-01) — C/C++ native debugger (CPP-005): implemented, real POC BLOCKED

- **Environment audit (refreshed):** Visual Studio 2022 Community 17.14 is installed **without the
  C++ workload** (`vswhere -requires …VCTools` finds none; no `cl.exe`), the Windows SDK
  10.0.26100 headers/libs exist but no `cdb`; there is **no gcc/g++/clang, no CMake/Make/Ninja,
  and no lldb-dap/gdb/lldb/codelldb** anywhere. No native compiler or debugger is available, so
  the real C/C++ POC cannot run here.
- **Adapter decision (ADR-012):** **LLDB-DAP** primary — LLVM's standalone DAP adapter, started
  with `--connection listen://127.0.0.1:<port>` so the existing TCP transport is reused
  (LLDB is UIUC/NCSA permissive per LLVM `LICENSE.TXT`). **GDB 14+** fallback via
  `--interpreter=dap` over a NEW stdio DAP transport (GDB is GPLv3; GDB <14 has no DAP mode and
  is refused). Neither is bundled, downloaded or installed.
- **Implemented:** `lldb-dap` (TCP) and `gdb` (stdio) registry entries; `stdio-dap.ts` (framed
  DAP over a child's pipes, graceful stdin close + 1.5 s kill grace); `native-debug.ts` (real
  compiler/build-system/adapter probes with versions, CMake `project()`/`add_executable()`
  discovery, executable resolution with missing/ambiguous/stale refusal, honest PDB/DWARF/unknown
  symbol indicator, `cmake --build build` task matching, native logpoint refusal, exact launch
  configs); `dap:native-status` + `dap:launch-native` contracts/preload/main; adapter preference
  now honours a MAIN-validated adapter id; a Native Debug-panel mode with real readiness chips,
  CMake project/target selection, executable mode, Build-first and a disabled action when
  prerequisites are absent.
- **Reliability found by the full suite and fixed:** (1) a late adapter `closed`/`exited` event
  could re-add a session that Restart had already removed (strict-mode duplicate Disconnect);
  the event bridge now drops events for removed+closing sessions and the real Node restart test
  asserts no resurrection (Restart journey 4/4 repeats). (2) `environment-install` E9.1/E10
  polled with a 120 s budget but relied on Playwright's 60 s default; E10 timed out under
  full-suite load (29.9 s isolated). Both now set `test.setTimeout(180_000)`; assertions
  unchanged.
- **Honesty boundaries:** no real native session is claimed; the gated POC skipped with all
  three blockers. Native attach, exception filters and logpoints are not offered (logpoints are
  refused); CMake + explicit executable are the only project flows (no MSBuild/vcxproj/Make
  target model); the symbol check is an indicator, not a promise.
- **Verification:** 20 foundation unit tests, 2 real-child stdio transport tests, a real-app
  Native refusal E2E, and the compiled-but-skipped real POC/UI journey. Node (14 real-process)
  and Python debug suites still pass.
- **Gates:** typecheck 0; **376 files / 4,841 tests passed + 4 skipped**; build 0 (entry
  2,112.04 kB); redaction OK (108 files); Playwright **78 passed + 2 skipped (8.7m)**.
  Nothing committed; VAVD untouched.

## Exact next task (pick up here)

**Android SDK / Java / Kotlin development milestone** (roadmap order 5): blocked until a JDK,
Android SDK and Gradle exist. Implement the same honest registry/readiness/refusal pattern, then
the **mandatory Virtual Android Phone** (VAVD-M1…M5), which gates Flutter. In parallel, the
provisioned .NET and native debugger POCs remain blocked until their toolchains are installed:
run `ide-service.real-dotnet.test.ts` and `ide-service.real-native.test.ts` then, and only then
promote DOT-006/CPP-005.

## Previously recorded next task (superseded — integration done, real acceptance blocked)

**C/C++ native debugger POC** (roadmap order 4): requires a compiler with symbols (MSVC or
MinGW) plus a tested gdb/lldb DAP bridge; implement the same honest registry/readiness/refusal
pattern used here, and do not inherit .NET/Node capabilities. In parallel, **.NET acceptance
stays blocked** until an SDK and NetCoreDbg are present; run the gated POC then and only then
promote DOT-006.

**Align the managed task budget with the test concurrency policy.** When a test run starts,
raise the task budget for that run to at least the policy limit (explicitly scoped, restored
after), so policy 3–4 genuinely runs 3–4 processes. Test with three suites at limit 4. Then
next roadmap milestone.

## Previously recorded next task (superseded)

**Test-run concurrency policy (TST-002).** Expose and respect a test concurrency setting so
independent suites can run genuinely in parallel (the task service currently caps concurrent
tasks), and add a reliable "currently running test" only if a reporter emits a start marker —
otherwise keep it null. Then next roadmap milestone.

## Previously recorded next task (superseded)

**Per-case live progress for a running suite (TST-002 continuation).** Stream the managed
task's output chunks into the orchestrator while a suite runs (currently parsed at stream
end), emitting case updates without buffering unbounded text, then add cancellation of a
single suite alongside Cancel All. Debug Test stays unsupported until a real runner+debugger
integration exists.

## Previously recorded next task (superseded)

**Test run-all orchestration (TST-002).** A scheduler over discovered suites reusing the
build DAG's execution discipline: run real managed tasks, per-suite queued/running/passed/
failed/blocked/cancelled, continue independent suites after a failure, block dependents,
cancel owned runs, refuse duplicate concurrent runs. Unit-test with an injected runner, then
an E2E with two real suites (one failing) proving independent completion and cancellation.
Debug Test stays unsupported until a real runner-debugger combination exists.

## Previously recorded next task (superseded)

**Build-profile environment-reference editor UI.** Add a compact NAME = secret-reference editor
to the Build panel using the existing profile API (values never enter renderer state), with
validation/missing-secret status. Then Test orchestration run-all + cancellation, then a real
signing provider only after the user provisions a certificate and a supported tool.

## Previously recorded next task (superseded)

**Phase 3 — signing foundation (PKG-003/004).** Platform capability detection (signtool /
osslsigncode / codesign presence only), artifact identity + workspace validation, explicit
per-artifact approval, secret REFERENCES resolved in main only, states unsupported/
unavailable/unsigned/signing-ready/signed/verification-failed with recorded verification
evidence. No signing without the user's real certificate; never simulate a signature.

## Previously recorded next task (superseded)

**Phase 2 — artifact discovery (PKG-001).** After a build finishes, ask each provider for its
declared output roots (from the plan's task/provider, never a broad scan), stat only inside
the workspace, and show discovered/expected/missing/stale per project+configuration in the
Build panel with open-reveal navigation. Then signing capability detection (unsigned/
signing-ready/signed/verification-failed) with secret references only.

## Previously recorded next task (superseded)

**M6 build configuration profiles (BLD-001/002).** Introduce a validated, workspace-scoped
build profile (args/env references/target) that the scheduler applies by extending the
managed task runner with an explicit argv/env override — one configuration system, not a
second task system. Then artifacts/signing, then Test run-all/debug-test. Keep every value
secret-free; env values come from references resolved by the existing environment service.

## Previously recorded next task (superseded)

**M6 build DAG (BLD-001..004).** Dependency-aware scheduler over `buildProjectGraph`:
dependencies first, cycles refused, per-node `CodeTaskService` runs with project cwd, failure
propagation, independent branches continue, cancellation, per-node state/logs. Unit-test with
an injected runner, then a two-package npm integration. After that: TST run-all/debug-test/
coverage, then artifacts/signing.

## Previously recorded next task (superseded)

**LSP completion + rename (PRD LANG-002/006).** `LspClient.request()` is already generic and
`ide-service` has the per-file session + cancel plumbing. Add `textDocument/completion` with
items normalized to `{label, kind, detail, insertText, documentation, sortText}` (drop
`additionalTextEdits` — never apply unseen edits), a Monaco completion provider through the
existing `runQuery`, then rename: `textDocument/rename` → workspace edit → apply through
codefs with a base-hash check so a stale buffer is refused, not overwritten. E2E with a real
tsserver on a fixture whose rename must compile. Then per-case test parsing and the M6 build
DAG.

## Previously recorded next task (superseded)

**Project graph + creation journal (PRD PRJ-006/008/010).**
Start with the contract: extend `.sxclaw/project.json` with an optional
`workspace: { projects: [{ id, relativePath, kind, references: string[] }] }` block validated by
a new schema, keep it backward compatible with v1 template files, and have
`CodeWorkspaceService` populate it on create/import. Then persist creation stages
(`planned → generating → written → verified → ready|failed`) in the database and make retry
resume a failed stage without regenerating user-edited source. Tests: two-project references,
cycle rejection, interrupted create resuming, and a reopened workspace reading the graph.

After that, in order: Test Explorer for existing runners → LSP completion/rename path → toolchain
install resume → mobile work when SDKs are installed.

## Known issues / cautions

- The full suite is order-sensitive under load (two different single-test flakes observed across
  runs; each passed in isolation). Both are documented; the auth one is now deterministic.
- Tier-1 host: `vm` is not a hard security boundary; the separate process + grants + timeouts are
  the controls. Do not widen its API without per-API fixtures.
- No hosted AI key, no cloud relay, no compiled/mobile toolchains on this machine.
- Do not run destructive git commands; the tree contains the only copy of this work.

## Session 16 (2026-11-01) — Android SDK / Java / Kotlin infrastructure (AND-001..020): built and tested, real acceptance BLOCKED

**Environment (real probe, this host):** no JDK, no Android SDK (`ANDROID_HOME` unset and no
common install), no Gradle/Kotlin, no adb, no emulator, no AVD, no Flutter. Only a leftover
`~/.gradle` directory. No SDK package, wrapper JAR, emulator or image was downloaded or created.

**Implemented (all in production paths; no capability is UI-only):**
1. `apps/desktop/src/main/android-toolchain.ts` — real JDK discovery (`JAVA_HOME`, PATH, Android
   Studio JBR, `~/.jdks`, Program Files; both `java` and `javac` required), SDK root resolution
   (`ANDROID_HOME`/`ANDROID_SDK_ROOT`, workspace `local.properties` with Java-properties
   unescaping, common locations), full layout scan (platforms, build-tools, cmdline-tools,
   platform-tools/adb, emulator, system-images, licences), real `gradle --version`,
   `kotlinc -version`, `adb version`, AVD listing, `ready.virtualDevice` = emulator AND system
   image AND AVD, and actionable `missing` rows (VAVD-M1/M2 wording included).
2. `android-project.ts` — Gradle Kotlin/Groovy DSL model (namespace/applicationId/SDK levels,
   buildTypes, productFlavors, dimensions, AGP variant naming), manifest package/launcher,
   includes/root name, wrapper properties, bounded nested discovery, APK resolution (newest,
   signed preferred, `-unsigned` surfaced, missing typed).
3. `android-process.ts` — bounded argv-only runner with no shell; Windows `.bat/.cmd` tools run
   through a strict-charset, quoted, double-wrapped `cmd /d /s /c` command line; output caps,
   timeout and process-tree kill. A timeout now reports `exitCode: null` instead of the kill's
   exit code.
4. `android-sdk.ts` — official `sdkmanager --list`; server-side install plan (≤10 ids, 5-minute
   TTL) plus `approved: true`; one install at a time; cancellable; stdin not connected so a
   licence prompt fails and the error names `sdkmanager --licenses`; shutdown aborts on quit.
5. `android-device.ts` — real `adb devices -l`, `install -r`, `am start`/monkey, `logcat -d -t`;
   serial/package/activity validation; bounded output/timeouts. Physical devices are first-class.
6. `android-diagnostics.ts` — Kotlin/javac/resource/Gradle diagnostics, ANSI-stripped, deduped,
   capped.
7. Project creation — 13th template `android-kotlin` (settings/build/gradle.properties/app
   module, manifest, Kotlin activity using fully qualified platform names, layout/strings,
   standards). The binary wrapper JAR is deliberately NOT fabricated.
8. Managed tasks — `assemble<Variant>` per REAL parsed variant (except the already-covered
   `debug`) and `installDebug`/`adb devices`, only when a real wrapper exists.
9. Contracts/IPC/preload — a new `android.ts` contract family (strict schemas, approval literal,
   caps), 10 channels, `window.desktopApi.codeandroid`, main handlers with workspace trust for
   build/install/launch, `realpath` APK confinement, composed `JAVA_HOME`/`ANDROID_HOME`, and a
   practice of re-reading the project/variant from disk (never trusting the renderer).
10. UI — Android activity-rail tab, `CodeAndroidPanel` (toolchain chips, missing list, VAVD
    readiness + explicit "NEXT milestone" scope, project/module/variant selection, Build with
    diagnostics/APK, devices/install/launch/logcat, SDK package list/plan/approval/cancel), EN/HI
    copy and panel CSS. No emulator/AAB/signing claim.

**Tests:** `android-toolchain.test.ts` 10, `android-project.test.ts` 15, `android-process.test.ts`
5 (real children incl. `.cmd`), `android-device.test.ts` 7 (real fake-adb scripts),
`android-diagnostics.test.ts` 3, `android-sdk.test.ts` 10 (real fake-sdkmanager),
`android-toolchain.real.test.ts` 1 (real host probe with honesty invariants),
`packages/shared-contracts/src/android.test.ts` 5, template suite 18 (Android exact set/model/
manifest + esm-shim fence), Gradle task tests 2 (variants; no-wrapper refusal), Playwright
`android.spec.ts` refusal journey **passed** (8.4 s). The gated real journey **skipped** because
this host has no `java`, `adb`, `ANDROID_HOME`, wrapper or device — NOT evidence.

**Gates (this tree):** typecheck 0 · `npm test` **384 files / 4,900 passed + 4 skipped** ·
build 0 (entry 2,130.17 kB; Code workspace 1,101.47 kB; Monaco 7,666.97 kB) · redaction OK
(108 files, 4/4 canaries) · Playwright **79 passed, 3 skipped (8.8m)**, exit 0. An earlier full
run failed only the known `test-explorer` ordering/load flake; it passed **4/4 isolated** (51.9 s)
with no assertion changed, and the final run passed it. Nothing committed.

**Exact readiness for the Virtual Android Phone (VAVD-001…012 / A1…A8 / M1…M5):**
- **VAVD-M1 inventory: ready to implement** on top of `probeAndroidToolchain` (SDK root,
  sdkmanager/avdmanager/emulator paths, installed images, real AVD names, actionable gaps). It
  MUST still add virtualization/disk/RAM diagnosis; those probes do not exist yet.
- **VAVD-M2 create/delete: NOT ready.** `avdmanager` discovery exists but no create/delete code,
  no Pixel hardware-profile catalogue, no licence/size review and no disk accounting.
- **VAVD-M3 lifecycle: NOT ready.** No emulator spawn, `adb wait-for-device`/`sys.boot_completed`
  gate, per-device lock, orphan sweep or screenshot path.
- **VAVD-M4 surface: NOT ready.** The Android panel reports prerequisites only; there is no
  device manager, screenshot or shared Run/Debug device selector.
- **VAVD-M5 Flutter: NOT ready.** No Flutter/Dart runtime; hot reload/debug on the managed
  device remains unverified and is not claimed.
- **Host prerequisites:** install a JDK 17+, Android SDK cmdline-tools/platform-tools/emulator,
  a Pixel-style system image, accept its licence yourself, and validate hardware virtualization.
  Until then `ready.virtualDevice` is false and every VAVD acceptance test stays blocked.

**Next task:** (1) install the Android toolchain listed above (user action; SXCLAW must not
download it) and run the gated `android.spec.ts` build/install/launch/logcat journey; (2) then
start VAVD-M1 inventory and M2 create/delete, preserving §7.3 and physical-device support.

## Session 17 (2026-11-01) — Virtual Android Phone (VAVD-001..012): M1–M4 implemented/tested, REAL EMULATOR ACCEPTANCE BLOCKED; M5 Flutter unverified

**Outcome.** The manager, host diagnostics, AVD creation/deletion, owned emulator lifecycle,
screenshots, device selection, SDK storage/licence honesty and a documented Flutter run session
are implemented and independently tested. **No real AVD was created, booted, screenshotted or
deleted on this host**, and no Flutter hot reload was executed. M10 and M12 are **NOT complete**.

**Why (real host facts).** No JDK, Android SDK, cmdline-tools/avdmanager, platform-tools/adb,
official emulator, system image, AVD or Flutter exists. Host diagnostics do run: Windows
Hyper-V is present; WMI reports firmware virtualization/SLAT/VMM false (common under Hyper-V, not
proof of failure); `emulator -accel-check` cannot run; ~23.4 GiB RAM and ~42 GiB free disk are
measured; GPU adapters are reported. No package, image, emulator or licence was downloaded or
accepted.

**Implemented (VAVD-M1..M4, M5 groundwork):**
1. `android-host.ts` — real virtualization probes (Windows CIM JSON + systeminfo fallback, Linux
   `/dev/kvm` access, macOS `kern.hv_support`), official `emulator -accel-check` when present,
   RAM/disk/GPU, AVD-home resolution, actionable issues. Acceleration is "verified" only from
   the emulator's verdict.
2. `android-avd.ts` — real `.ini`/`config.ini` registrations, `avdmanager list avd/device`
   parsing, Pixel-profile preference, system-image options with ABI compatibility/installed
   bytes/licence kind, consent-gated create (live image+profile re-validation, unique name,
   disk headroom, no `--force`, post-create registration check), confirmed delete that refuses a
   running AVD and verifies removal, real disk accounting. System images are never touched.
3. `android-emulator.ts` — official emulator spawned argv-only by main; free even port
   5554–5682 checked against ADB and managed records; `running` requires a live owned child AND
   `adb get-state=device` AND `sys.boot_completed=1`; starting/booting/running/stopping/stopped/
   crashed/failed states; boot timeout kills the owned tree; stop uses `adb emu kill` then the
   owned tree kill; restart; `will-quit` awaits shutdown; PNG screenshots via
   `adb exec-out screencap -p` with signature/size checks.
4. `android-virtual-manager.ts` + 14 IPC channels + preload — one main-process owner for host
   status, AVD create/delete, emulator start/stop/restart, screenshots, Flutter status/run/
   commands/events; state pushed to the renderer; quit cleanup.
5. Android panel — host chips/issue list, AVD list with status/Start/Stop/Restart/Screenshot/
   two-step Delete, Pixel create form with approval, merged ADB device list (managed emulator
   serial marked with its AVD), and a Flutter section (Check Flutter, run target, Run, Hot
   reload, Hot restart, Stop, real VM-service URI, "not verified"/"debugging not implemented"
   notes). Physical-device flows are unchanged.
6. SDK plan honesty — free disk at the SDK/AVD location, real licence files, and an explicit
   statement that sdkmanager does not report download sizes (no fabricated size).
7. `flutter.ts` — documented `flutter run --machine` protocol: JSON-array frames, `app.restart`
   (hot reload), `fullRestart: true` (hot restart), `app.stop`, appId/debugPort/wsUri events,
   one active session, owned process cleanup. **Not a Dart debugger.**

**Tests:** 42 focused tests plus the Playwright refusal journey. Real-child harnesses exist for
the emulator tree, AVdmanager and Flutter protocol but are explicitly harnesses, not acceptance.
Gated real tests (`SXCLAW_REAL_AVD`, Playwright VAVD/Flutter journeys) skip with the exact
blockers.

**Gates:** typecheck 0 · unit **393 files / 4,946 passed + 6 skipped** · build 0 (entry
2,151.13 kB; Code 1,129.70 kB) · redaction OK (108 files, 34,641,807 bytes) · Playwright: the
final full run was **78 passed, 1 failed, 5 skipped (8.3m)**. The failure was local-provider
streaming (`agent-response.spec.ts:146`) under load; it passed **1/1 isolated (8.8s)**. An earlier
full run on the preceding build was 79 passed + 5 skipped. Other full runs failed only
`environment-install` E10 or Restart under load; those passed isolated (install 2/2, Restart 4/4
after scoping its Disconnect click to the restarted row). The final full suite is therefore
recorded honestly as not clean. Nothing committed.

**Exact readiness for the next steps:**
- **VAVD-M1/M2/M3/M4 code:** ready to run; no code work remains for acceptance.
- **VAVD-M2 real create/delete:** blocked on JDK + cmdline-tools + emulator + an installed,
  ABI-compatible image (licence accepted by the user).
- **VAVD-M3 real boot/stop/screenshot:** blocked on the above; then run
  `SXCLAW_REAL_AVD=<avd> npx vitest run apps/desktop/src/main/android-emulator.real.test.ts`.
- **VAVD-M4 real UI:** blocked on the above; then run the gated Playwright VAVD journey
  (create → boot → screenshot → stop → delete).
- **VAVD-M5 Flutter:** blocked on Flutter/Dart + a working managed emulator; run/hot reload/hot
  restart are implemented but unverified; **Dart VM debugging is not implemented**, so VAVD-007
  and M12 cannot be complete.
- Physical devices remain first-class throughout.

**Next task:** provision the toolchain (user action, no SXCLAW downloads/licence acceptance), run
the gated service + Playwright VAVD journeys, then implement Dart VM debugging and run the gated
Flutter journey. Do not mark M10/M12 complete before those pass.

## Session 18 (2026-11-01) — Flutter/Dart VM debugging, VAVD-M5 wiring and E2E reliability: implemented, REAL FLUTTER ACCEPTANCE BLOCKED

**Outcome.** SXCLAW now integrates Flutter's **official DAP adapter** (`flutter debug-adapter`) into
the existing debugger: launch on one real Flutter device, breakpoints, stepping, call stack,
scopes/variables, evaluate, disconnect, plus the adapter's documented `hotReload`/`hotRestart`
custom requests. The Debug panel has a Flutter mode with the workspace's Flutter project, a
project-relative Dart entry point and a device from Flutter's LIVE `devices --machine` list
(managed AVD or physical). Flutter run and a Flutter debug session are mutually exclusive.

**This is NOT verified on a real Flutter toolchain or emulator.** The host still has no Flutter,
JDK, Android SDK, official emulator, image or AVD, so the gated journeys skip with those exact
reasons. **VAVD-M5, M10 and M12 remain incomplete** under the PRD completion rule.

**Implemented:**
1. Registry: `flutter-debug-adapter` (`flutter debug-adapter`, stdio, `dart`) with `.dart`
   language mapping.
2. Launch: `flutter-debug.ts` builds the documented DAP launch body — `program` (target),
   `cwd`, `toolArgs: ['-d', <serial>]`, args. `IdeService` keeps the MAIN-owned launch context
   (language/cwd/device) so Restart re-uses the same device.
3. Debugger operations: the existing DAP client now exposes a narrow `customRequest`; only
   `hotReload`/`hotRestart` are allowed for Flutter sessions, with a 120 s bound. Breakpoints,
   stepping, stack, scopes/variables and evaluate use the existing shared DAP path.
4. Windows real defect fixed: a real `flutter.bat` is not an npm Node shim, so a direct stdio
   spawn failed with `spawn EINVAL`. Non-Node `.bat/.cmd` tools now go through the validated
   `cmd.exe` command line (`windowsVerbatimArguments`), shared by LSP and both DAP transports.
5. Main handlers: `dap:flutter-launch` validates workspace trust, pubspec Flutter dependency,
   confined project/target paths and a live Flutter device; `dap:flutter-command` accepts only
   the two documented commands. Mutual exclusion with the Android panel's Flutter run.
6. Debug panel: Flutter mode (project, target, live device, Launch), session hot reload/restart
   controls, existing breakpoints/stack/variables/evaluate surfaces, and an explicit
   "NOT verified in this build" note.
7. E2E reliability root causes fixed: composer overlap now re-pins from real scroll geometry in
   the post-layout frame (not a state ref); E10 asserts the trusted verdict and reports last
   run/output on failure; Restart waits for the settled row and an enabled control; Test Explorer
   rows expose stable `data-suite-id`/`data-root` and the journeys address them by project root
   instead of by process output, with Run All disabled until discovery completes. A real
   TestRunService race was also fixed: a live chunk could disappear when a later scheduler
   update carried an older node snapshot; #emitLive now preserves suite state and every update
   overlays the bounded live tail (new unit test).

**Real verification:** 3 Flutter config/contract tests; 1 REAL-child DAP protocol test through
the production `IdeService` (launch body with `-d emulator-5554`, verified breakpoint, frame,
variables, evaluate, hot reload/restart, disconnect); 3 new store tests; Flutter-mode refusal
Playwright (no SDK → disabled Launch, no session). Stress: streaming 5/5, install 6/6,
Restart 4/4. Gated real Flutter/AVD journeys skipped; NOT evidence.

**Gates:** typecheck 0 · unit **395 files / 4,954 passed + 6 skipped** · build 0 (entry
2,155.87 kB; Code 1,140.32 kB) · redaction OK (108 files, 34,666,015 bytes) · **Playwright
80 passed, 6 skipped (9.1m), exit 0 — a clean complete run on the final build.** Nothing committed.

**Blockers (exact):** no Flutter/Dart SDK; no JDK, Android SDK, cmdline-tools/avdmanager,
platform-tools/adb, official emulator, system image or AVD. Hyper-V is present but
`emulator -accel-check` cannot run without the emulator. No dependency was installed and no
licence accepted.

**Exact Flutter readiness for acceptance:** install Flutter and the Android SDK/emulator + a
Pixel-style image (accept licences yourself); create/start a managed AVD; then run
`npx playwright test tests/e2e/flutter-debug.spec.ts`. That gated journey sets a breakpoint,
launches through the official adapter, checks the frame/variables, hot reloads/restarts,
disconnects and deletes the AVD. Only after it passes may VAVD-M5/M12 be called complete.

**Next task:** provision the toolchain and run the gated Flutter debug journey; investigate any
protocol mismatch it exposes (the scripted harness cannot replace it). Flutter attach and
Dart VM-service direct attach are not implemented. Existing Node/Python/.NET/C/C++/Android/VAVD
paths are unchanged and remain green except the environment-gated real journeys.

## Session 19 (2026-11-01) — Ultimate Adaptive IDE Phase A + B/C/D vertical slice (verified)

**Directive.** The user asked to transform the IDE into a coherent professional environment at the
design-system/product level. Phase A audit was completed against the real shell/tokens/panels/
extension host/persistence; baseline screenshots are `adaptive-baseline-*`. This session delivered
the first end-to-end vertical slice rather than mockups.

**Delivered:**
1. **Smart Entry launcher** (`CodeLanding`, `entry-goals.ts`, `project-template-copy.ts`): ten
   goals mapped to real actions/templates, goal-filtered language chips, real recents with pins
   and missing state, Default IDE/Open/New/Clone, Work with AI → Agent, Advanced → all tools.
   `CodeNewProjectDialog` accepts a preselected template/name.
2. **Real Flutter template** (`flutter-app`): pubspec, analysis options, Material entry point,
   widget test, README/.gitignore/editorconfig/metadata. The Dart `import` keyword is assembled at
   runtime so the bundled main chunk stays safe for electron-vite's esm-shim; the generated files
   contain real Dart imports (E2E reads them from disk).
3. **Adaptive workspaces** (`workspace-profile.ts`, `CodeActivityBar`, `CodeBottomPanel`,
   `WorkspaceView`): tools derive from detected projects; Android management is hidden outside
   Android/Flutter; hidden current tab falls back to Explorer; per-tool auto/show/hide overrides
   persist in localStorage; customize popover + reset.
4. **Professional shell context** (`CodeTopBar`, `CodeLayoutMenu`, `CodeWorkspaceSwitcher`,
   CSS): workspace kind/language chips, command-palette button, named layout presets (immediate
   persistence; manual change = Custom), project switcher with current/missing rows.
5. **Project library** (`project-library.ts`, store): DB recents + persisted pins; Continue
   prefers pinned/most recent; switching/creating/cloning is refused while tabs are dirty rather
   than discarding edits. Per-workspace tabs/layout restore already existed and still work.
6. **Tests/evidence:** 12 new unit tests across four pure modules plus the Flutter template case;
   five new Playwright journeys (Flutter scaffold, Work with AI, adaptive tools, layout persistence,
   pins/safe switching), plus existing CODE suites re-run. Screenshots before/after in
   `.utim_tmp/shots/adaptive-*`.

**Gates:** typecheck 0 · unit **399 files / 4,967 passed + 6 skipped** · build 0 (entry
2,164.03 kB; Code 1,174.34 kB) · redaction OK (108 files, 34,721,285 bytes) · **Playwright
85 passed + 6 skipped, CLEAN COMPLETE RUN (10.8m)**; baseline 80/6 plus five real journeys.

**Explicitly not done / not claimed:**
- Genuine VSIX contributed activity-bar icons/views/tree data/menus (Phase F) — delivered in the
  next session; see Session 20 below. No full compatibility claim.
- Simultaneous multi-window projects (single active workspace; recents/pins/switcher only).
- Flutter build/run/debug/emulator acceptance (no SDK/device); **M10, VAVD-M5 and M12 remain
  incomplete**.
- AI selection actions/diff approval beyond the existing agent/patch surfaces (Phase G).
- Designer POCs (WinForms/WPF/Qt).
- The "light" screenshot exposed an existing Monaco/editor theme mismatch; recorded, not fixed.

**Next task:** Phase F — implement one genuine contributed activity-bar icon + view container +
functional tree view + command through the real Tier-1 host, with manifest storage, a
security-reviewed asset path/CSP, explicit compatibility classifications and one permitted fixture
E2E. Then continue Phase D multi-window/recovery depth, Phase C per-manifest bottom-tool relevance
and Phase G AI context/approval.

## Session 20 (2026-11-01) — MEGA SESSION F: Genuine VSIX contribution UI, activity bar and functional extension host (VERIFIED)

**Outcome.** A real `.vsix` now contributes a real activity-bar icon and sidebar tree view backed by
extension code in the disposable Tier-1 host. The fixture journey installs through the production
Extensions UI, reviews and approves permissions, opens the contributed view (which activates the
host), loads async roots and children, runs a tree-item command and a context-menu command, runs a
palette command, refreshes through a view/title command and a keybinding, changes workspace-scoped
settings and observes the provider output change, switches projects and back, disables/re-enables,
and uninstalls. No mock stands in for extraction, validation, SQLite, IPC, the host or the provider.

### Architecture delivered

1. **Typed contribution registry.** `packages/shared-contracts/src/extensions.ts` now models
   `viewsContainers`, `views`, `commands`, `menus`, `configuration` (boolean/string/number/integer/
   enum, window/resource), `keybindings`, activation events, tree nodes/events, assets,
   configuration snapshots and the five compatibility classifications. `extension-when.ts` is a
   restricted, tested `when`/keybinding grammar.
2. **Manifest audit at install.** `extension-contributions.ts` validates every contribution against
   bounds, the package namespace and real files. Container/view icons must be real PNG/SVG/JPEG/WebP
   files inside the package (≤256 KB). Bad icons degrade to the UI fallback with a note; webviews,
   unknown menu locations and executable contributions in a declarative-only package are audited.
   Tier-2 packages cannot present a view that has no host.
3. **Scoped `vscode` API.** `extension-sandbox.ts` adds `require('vscode')` via a one-specifier
   allowlist (`fs`, `child_process`, etc. throw), `TreeItem`, `TreeItemCollapsibleState`,
   `ThemeIcon`, `EventEmitter`, `Disposable`, `window.registerTreeDataProvider`/`createTreeView`,
   `workspace.getConfiguration` (get/has/inspect), `onDidChangeConfiguration`,
   `workspace.name`/`workspaceFolders`, and status-bar items. `sxclaw` retains the same core API.
   Tree nodes are serialized values with bounded labels/descriptions/tooltips, JSON-safe command
   arguments, stable element handles and `TreeItem.id` values for refresh preservation.
4. **Functional host protocol.** `extension-host-entry.ts` handles `get-tree`,
   `configuration-changed` and `tree-changed`; `extension-host-manager.ts` now runs **one process per
   extension** (max 4, LRU), with per-extension commands/views/messages/status, 6 s activation, 10 s
   command (kill on overrun), 8 s tree timeout (error only), stale-handle errors, per-session
   workspace root and serialized start/stop. A workspace change stops all hosts before the renderer
   sees the new root; `workspace-read` additionally requires workspace trust at launch and per read.
5. **Storage and IPC.** Migration 30 adds `extension_configuration` (extension id, key, workspace
   id, JSON value). Only declared keys and typed values are written; values are re-validated on every
   read; uninstall removes them. New typed IPC: asset read (data URL), tree get, tree event,
   configuration get/set/reset, per-extension host stop, and command execution with an explicit
   extension id.
6. **Renderer surface.** The activity rail shows enabled packages' contributed containers with
   package-served icons, fallbacks, per-tool Auto/Show/Hide overrides and pinning. The sidebar host
   renders honest loading/empty/error/needs-permission/inactive states, ARIA tree navigation,
   expand/collapse, selection, title commands, context menus, refresh, tooltips and a dismissible
   notice. Configuration is editable at User or Workspace scope with declared type/enum/range
   validation and Reset. Contributed commands are discoverable in the palette; safe keybindings run
   only while CODE is mounted, never while typing and never with reserved IDE chords.
7. **Adaptive integration.** Contributed containers participate in the existing Auto/Show/Hide tool
   model and pinned ordering; they are not hidden merely because the active language differs. The
   per-workspace sidebar tab persists. Disable/uninstall removes the rail entry, resets cached tree
   state and clears the icon cache. Project switching resets handles and restarts the host for the
   new root; workspace-scoped settings do not leak across projects.

### Real acceptance evidence

`tests/fixtures/vsix-extension/` is a permitted fixture package with an activity-bar container,
package icon, one tree view, three commands, three menus, three settings and one keybinding.
`tests/e2e/extension-ui.spec.ts` (single journey) passes all of:

install `.vsix` via the Extensions header → four declared permissions reviewed → approve → rail icon
with a `data:image/svg+xml` source → open view activates the host → async roots →
expand → children with ThemeIcon/image icons → leaf click command → right-click context command →
host messages → command-palette discovery/execution → view/title refresh (expansion preserved) →
`Ctrl+Alt+R` keybinding → workspace setting `showDetails=false` + `prefix=Item` change the provider
output → switch to project B (defaults, new workspace name, restarted host) → switch back (workspace
overrides still apply) → disable (rail entry gone) → re-enable (rail entry returns, config retained)
→ uninstall (row, rail entry and view gone).

Screenshots: `.utim_tmp/shots/extension-session-f/01-contributed-tree.png`,
`02-extension-configuration.png`, `03-reeanabled-view.png`.

### Gates (final tree; see TEST_EVIDENCE for exact output)

| Gate | Result |
|---|---|
| `npm run typecheck` | **exit 0** |
| `npm test` | **403 files / 5,007 passed + 6 skipped**, exit 0 |
| `npm run build` | **exit 0** — entry **2,179.94 kB**, Code workspace **1,251.12 kB**, Monaco 7,666.97 kB, lazy onig 630.92 kB |
| `npm run redaction-gate` | **OK** — 108 files (34,920,430 bytes), 4/4 canaries |
| `npx playwright test` | **86 passed + 6 skipped (12.8m), exit 0 — CLEAN COMPLETE RUN** on the final build |

### Full-suite defects found and fixed

The first final full run exposed a regression introduced by the new mount effect: its cleanup
`return` preceded the settings/notification/debug store starts, leaving DAP events unsubscribed and
debugger launches stuck on "Launching". While fixing it, two real async races were also found: the
launch could run before the adapter probe finished (empty adapter id was correctly refused by the
preload, but the button stayed stuck), and stale launch/control/refresh replies could overwrite a
newer exited/running event. Fixes: correct effect ordering; await the adapter probe and fail
honestly when none exists; seed-only launch replies; never downgrade a terminal session; merge
refresh snapshots. `debug-store.test.ts` now has 12 tests (5 new) and the real debug suite passed
5/5. The two legacy extension E2E specs were updated to the new permission/status UI (no assertion
removed or weakened).

### Compatibility and limits (authoritative table: `EXTENSION_COMPATIBILITY_MATRIX.md`)

- Supported: activity-bar tree containers, tree views, declared commands, three menu locations,
  restricted `when`, declared settings with user/workspace overrides, safe keybindings, `onView:`/
  `onCommand:` activation.
- Partial: `createTreeView` (`reveal`/title/description/message are not fully live), `ThemeIcon`
  colors, status-bar alignment/priority, configuration `inspect`, menu group sorting, the `vscode`
  version string.
- Unsupported and audited: webviews, welcome content, view badges/drag-drop, terminal/output
  channel/quick-pick/input-box, `Uri`/`WorkspaceEdit`/`workspace.fs`, language/debug/task APIs,
  cross-extension command execution, ESM and arbitrary modules.
- **Not full VS Code compatibility.** Most real Marketplace extensions will be partially compatible,
  installed-unsupported or refused.
- `vm` is not a hard OS boundary. Compensating controls: separate process, no inherited env/secrets,
  explicit permissions, workspace trust for reads, path-confined assets, bounded protocol and the
  CSP.
- Still incomplete from the programme: simultaneous multi-window projects; Flutter build/run/debug
  and emulator acceptance; designer POCs. **M10, VAVD-M5 and Flutter M12 remain incomplete** until
  a real Flutter app runs, hot reloads and debugs on an SXCLAW-managed official Android Emulator.

**Next task:** widen real-world extension value in a bounded way (start with `Uri`/`workspace.fs`
read-only or quick-pick/input-box + output channel), add activation-failure and second-host
concurrency E2E, then Phase G (AI context/approval) and Phase D multi-window. Any API widening needs
a new ADR and must update the matrix and acceptance test.

## Session 21 (2026-11-01) — SESSION G: professional AI-native coding, context and safe multi-file editing (VERIFIED)

**Outcome.** SXCLAW's existing chat/agent/BYOK/patch infrastructure is now a genuine editor-integrated
AI assistant. A user can select code, run Explain/Fix/Refactor/Tests/Optimize/Document/Explain Error/
Fix Build actions, review the EXACT context bundle before any fee-bearing call, receive a real answer
or a strict multi-file proposal, inspect real diffs, accept/reject individual files, and verify only
authorized files changed. Stale, dirty, traversal, symlink and cross-workspace operations are refused.

### Architecture delivered

1. **MAIN-side context engine** (`code-ai-service.ts`): exact selection from disk, active file, open
   tabs, explicit `@mentions`, workspace search, repo-map summary, LSP/ESLint diagnostics, last real
   BuildScheduler output and TestRunService output. Sensitive paths are excluded even when explicit;
   the shared context packer enforces kind priority, token budget (model window × 0.6 capped by the
   user setting) and `SecretRedactor`. Returns exact blocks plus a disclosure list and fingerprint.
2. **Disclosure-first UI**: a review card shows each block's kind/path/range, estimated tokens,
   redaction/truncation, excluded sources and exact expanded content. Chat and editor actions both
   stop at this review; Run is disabled when no verified model exists.
3. **Editor actions** (`ai-actions.ts`, `ai-action-store.ts`, `CodeAIActionPanel`, inline menu):
   nine actions using the real selection. Answer actions call the verified provider once; edit
   actions demand a strict JSON file proposal; Ask seeds chat without sending.
4. **Provider path**: `CodeChatService.complete` reuses the same BYOK registry, model verification
   and encrypted credential store as chat/agent. No second key store.
5. **Proposal engine** (`code-patch-service.ts` + migration 31 + contracts): `REPLACE_FILE`,
   CREATE/DELETE, per-file status, Accept All/Reject All, file reject, `partially-applied`, dirty
   refusal, base-hash conflicts, symlink/junction and traversal refusal, atomic temp+rename writes,
   pre-write snapshots, rollback, persisted undo backups with after-hash verification, workspace
   scoping. Undo reopens the proposal.
6. **Chat integration**: context chips for tabs/diagnostics/build/tests, the same disclosure before
   send, real streaming, file/line references preserved from the existing renderer, workspace-scoped
   sessions (migration 31) and reset on project switch. Fixed a real defect where the user's question
   was dropped when context was attached.
7. **Build/test grounding**: Build panel exposes Explain Error/Fix Build Failure; Explain Error on a
   genuinely failing build feeds the captured output to the provider; approved tests run through the
   existing TestRunService and show real output.
8. **Security**: model output is untrusted data parsed into bounded patch ops; repository content is
   untrusted data; no privileged operation is model-invoked; approval is the write boundary;
   sensitive files never enter the bundle; workspace isolation for sessions/proposals; bounded
   context/ops/read/backup sizes.

### Real acceptance evidence

`tests/e2e/ai-coding.spec.ts` — **10/10 passed** with a deterministic local OpenAI-compatible provider
configured through the app: selection→provider→answer; chat disclosure+stream; fix→diff→accept→disk;
multi-file accept/reject + restart persistence; traversal refusal; symlink refusal; stale disk
conflict; dirty-buffer refusal + project isolation; real build error explanation + real test run;
no-provider refusal. Screenshots `.utim_tmp/shots/ai-session-g/*`.

The first complete Playwright run was **not clean**: 95 passed / 1 failed / 6 skipped. The VSIX
extension journey failed at its config-applied assertion because `extension-tree-store` coalesced a
newer provider refresh into an older in-flight load, allowing rows computed from the previous setting
value to become the final state. Every refresh now chains behind the previous one; a new unit test
reproduces the overlap, and the complete rerun below is clean. No assertion, timeout or test was
weakened.

### Gates

| Gate | Result |
|---|---|
| `npm run typecheck` | **exit 0** |
| `npm test` | **407 files / 5,034 passed + 6 skipped**, exit 0 |
| `npm run build` | **exit 0** — entry **2,264.20 kB**, Code **1,211.17 kB**, Monaco 7,666.97 kB |
| `npm run redaction-gate` | **OK** — 108 files (35,029,950 bytes), 4/4 canaries |
| `npx playwright test` | **96 passed + 6 skipped, CLEAN COMPLETE RUN (11.9m)**, exit 0 |

### Compatibility / capability truth

See `AI_CAPABILITY_MATRIX.md`. Verified: context sources, disclosure, answer/proposal actions,
multi-file diff/per-file accept/reject, conflicts, dirty/symlink/traversal refusal, rollback/undo,
workspace isolation, real build/test grounding, deterministic local provider. Partial: git diff
context, action reuse of the proposal pipeline for Refactor/Tests/Optimize/Document. Blocked: live
hosted OpenAI/Anthropic/Gemini/Ollama calls (no key/endpoint). Unsupported/not claimed: automatic
application without approval, embeddings/semantic retrieval, dependency installation, auto-commit,
cross-workspace context, OS sandbox for the AI runtime.

### Limits / blockers

- Live hosted-provider acceptance cannot be run here: no credential/endpoint is configured and none
  was requested. The deterministic local provider exercises the real adapter and the app's own
  provider/verification path.
- The AI runtime uses the existing Electron main-process/secret-store model; it is not an OS sandbox.
- **M10, VAVD-M5 and Flutter M12 remain incomplete** — no Flutter/JDK/Android SDK/emulator/image/AVD
  exists on this host. No toolchain was installed and no licence accepted.

**Next task:** Phase D multi-window/recovery depth (keeping AI session/context/proposal state isolated
per window and workspace), or the smallest bounded extension API widening under a new ADR. Then run
the gated toolchain-dependent journeys when the user provisions the toolchains.

## Session 22 (2026-11-02) — SESSION H: professional multi-window IDE, project isolation and recovery (VERIFIED)

**Outcome.** SXCLAW now runs multiple genuine native project windows. Each window owns its project,
editor surface, adaptive tools, terminals, tasks, builds, tests, debugger, AI conversation/context/
proposals and extension host. IPC authorization is sender-derived, not a global active-workspace
pointer. Closing/saving/restoration are explicit; windows, layouts and tabs survive a normal quit.

### Architecture delivered

1. **Window runtime** in main: stable window ids, BrowserWindow focus policy, one window per project
   (realpath identity), open/new/focus/reveal/list IPC, close request/response handshake, bounds/
   workspace persistence and process cleanup.
2. **Sender scope**: one IPC wrapper runs every handler inside the calling window's
   `AsyncLocalStorage`; `readWorkspace`, per-path trust and service proxies resolve from it. Renderer
   window ids are display/focus data only.
3. **Per-window service bundles** for `CodeWorkspaceService`, Git, terminal, tasks, build scheduler,
   test runner, LSP/DAP, formatting/linting, chat/context/patch/agent/AI and extension host. Shared
   process-wide services (DB, provider vault, approvals, environment, extension registry, settings,
   run ledger) are explicit.
4. **Migration 32 `code_windows`**: open/closed state, absolute project, JSON bounds, timestamps,
   unique open project. Normal quit leaves rows open; explicit window close marks closed. Startup
   restores only surviving projects, skips project-less/duplicate/missing rows and never relaunches
   managed work.
5. **Dirty close/quit**: main asks the renderer for the real dirty count; Save All/Discard/Cancel;
   per-file save failures keep the window open; quit uses the same gate.
6. **Project library**: open-window list, filter, reveal, open in new window, create project in new
   window, kind badge, live missing status; pins/recents survive restart.
7. **Theme fix**: premium shell tokens were hardcoded dark on `.app-shell`; light theme now
   re-declares the same semantic token set and the main code surfaces, so the CODE top bar/sidebar
   and Monaco agree. Legacy global icon-rail/status chrome still renders its premium dark treatment
   and is recorded as a residual cosmetic limitation.
8. **Proposal review fix**: `codepatch.review` recomputes an existing proposal's diff without
   inserting a duplicate. Session G's review path had accumulated duplicate rows.

### Real acceptance evidence

`tests/e2e/multi-window.spec.ts` — **11/11**: AI proposal isolation; concurrent tasks/output/
cancellation/child crash; restart restoration of two windows/layouts/tabs with no work restarted;
concurrent Node debuggers; concurrent builds; dirty close Cancel/Discard/Save All; VSIX A/B settings
and tree isolation; create-in-new-window; light shell+Monaco theme; missing project history; file/
layout/adaptive-rail isolation, same-project focus/refusal and renderer cleanup. Screenshots can be
captured from the spec on demand; no fake windows/tabs are used.

### Gates

| Gate | Result |
|---|---|
| `npm run typecheck` | **exit 0** |
| `npm test` | **409 files / 5,040 passed + 6 skipped**, exit 0 |
| `npm run build` | **exit 0** — main **2,176.68 kB**, entry **2,269.28 kB**, Code **1,224.69 kB**, preload 540.33 kB |
| `npm run redaction-gate` | **OK** — 108 files (35,091,273 bytes), 4/4 canaries |
| `npx playwright test` | **107 passed + 6 skipped (12.8m), CLEAN COMPLETE RUN**, exit 0 |

### Limits / blockers

- Same-project concurrent editing is not supported; the policy is focus existing (open-new) or
  refuse/focus owner (current-window switch).
- Static-site preview and the Android emulator remain app-wide shared services.
- Multi-window memory/startup measured only on this Windows host; no certified budget across
  hardware. Renderer count returns to baseline after close; owned processes are disposed.
- Live hosted AI, real Flutter/Android/.NET/native acceptance remain externally blocked.
- **M10, VAVD-M5 and Flutter M12 remain incomplete.** No toolchain was installed.

**Next task:** per-window static-preview ownership, crash telemetry/diagnostics for a single window,
optional cross-project search, or the smallest bounded extension API widening behind a new ADR.

## Session 23 (2026-11-02) — SESSION I: visual designer, source synchronization and per-window preview (VERIFIED for the web slice)

**Outcome.** Preview is no longer a process-global singleton: every native project window owns its
loopback server, preview window and designer lease. The Code workspace now has a real Designer tool
for a constrained HTML/CSS subset. Selecting an element in the canvas selects real source; text,
allow-listed attributes and inline styles edit exact source spans; save writes through the existing
hash-checked workspace writer and refuses stale/dirty state. Unsupported frameworks are detected and
named as blockers, not simulated.

### Architecture delivered

1. **`PreviewSession` per window** (`apps/desktop/src/main/preview-session.ts`). Owns its
   `PreviewService`, ephemeral 127.0.0.1 port, sandboxed preview BrowserWindow and designer document.
   Navigation/window-open are origin-pinned. Preview close stops that server unless a designer lease
   still uses it; workspace switch/window dispose release everything. A crashed preview renderer is
   destroyed, its server stopped and a redacted local diagnostic recorded.
2. **Adapter registry** (`designer-adapters.ts`). `DesignerAdapter` is a model-erased source contract
   (`parse`, `apply`, `describe`, `render`, `accepts`); `defineDesignerAdapter<Model>` preserves the
   concrete model inside the adapter. `web-html` is the only round-trip adapter. Detection
   candidates for WinForms/WPF/Qt/Android contribute blocker strings only; `DESIGNER_FRAMEWORK.md`
   records SDKs, hosts, licensing, limitations and the smallest honest POC.
3. **Source-spanned HTML model** (`designer-html.ts`). Exact spans for open tags, attributes, text
   and close tags; max 1 MB / 500 elements; malformed or unsupported markup is read-only. Edits splice
   only the targeted span (leaf text, attribute, inline style, insertion of a fixed component set).
   Comments and unrelated markup are preserved; no regex or whole-document regeneration.
4. **Script-free preview.** The preview document is reconstructed from the model: scripts, iframes,
   objects, embeds, noscript, event handlers and unsafe URLs are removed; CSP disables connections,
   frames and objects; the iframe has `allow-scripts` only and the bridge validates `event.source`
   and a source tag. The project's page is never executed in the design canvas.
5. **Revision and conflict safety.** Each document carries a current sha256 revision and the last
   disk hash. Edits name a base revision; save names the expected revision and the renderer's dirty
   Monaco paths. External edits and unsaved editor buffers are refused. Undo/redo holds up to 100
   source snapshots; save reloads the clean file into Monaco and notifies the explorer.
6. **Close/save integration.** Designer dirty/save functions are registered in the shared
   `window-close-bridge`; native close and quit count designer state with editor dirty state, so Save
   All persists both. The Designer document is disposed on workspace switch/window close.
7. **Professional UI.** Adaptive Designer rail item/panel, document discovery, framework/level and
   support note, component tree, canvas selection, inspector (text/attributes/styles), toolbox
   insertion, Source/Design/Split, wide/desktop/tablet/mobile viewports, zoom/fit, undo/redo/save,
   discard/open-source/close, diagnostics and keyboard shortcuts (`Ctrl+S`, `Ctrl+Z`, `Ctrl+Y`,
   `Escape`). The design surface uses the existing dark/light tokens.
8. **Crash diagnostics with privacy.** Preview/renderer crash records are local, rotated, mode-0600,
   redacted JSONL with `windowId`, reason and exit code only — no source, prompts or secrets. A real
   `forcefullyCrashRenderer` E2E verifies server cleanup and that the IDE remains alive.

### Real acceptance evidence

- `designer-html.test.ts` (6) and `designer-adapters.test.ts` (3): source preservation, span edits,
  sanitization, malformed read-only, registry selection and blocker detection.
- `tests/e2e/designer.spec.ts` (5/5): real hierarchy/script-free preview, text/style edits and visual
  selection, insertion/undo, source/split/viewport/zoom, save/reopen; external-edit and dirty-Monaco
  refusal; malformed read-only; two-window independent designers; native close Save All.
- `tests/e2e/preview-multi-window.spec.ts` (2/2): two windows preview independently and closing one
  leaves the other alive; a crashed preview renderer stops only its own server and leaves the IDE
  alive. Screenshots: `.utim_tmp/shots/session-i/01-designer-open.png`,
  `02-designer-edited.png`, `03-designer-saved.png`.

### Gates (final tree)

| Gate | Result |
|---|---|
| `npm run typecheck` | **exit 0** |
| `npm test` | **411 files / 5,049 passed + 6 skipped**, exit 0 |
| `npm run build` | **exit 0** — main **2,224.04 kB**, entry **2,279.68 kB**, Code **1,261.34 kB**, preload 547.23 kB |
| `npm run redaction-gate` | **OK** — 108 files (35,206,322 bytes), 4/4 canaries |
| `npx playwright test` | **114 passed + 6 skipped (13.6m), CLEAN COMPLETE RUN**, exit 0 |

### Limits / blockers

- The web adapter is deliberately constrained: no React/JSX/Vue/Svelte editing, external CSS rule
  editor, drag-and-drop, multi-file design transactions or browser-accurate rendering. Source/Split
  is read-only; direct source edits use `Open in editor`, and there is no live Monaco-cursor↔canvas
  selection synchronization.
- WinForms/WPF/Qt/Android designers are **not implemented**. Marker detection and named blockers
  exist; this host has no .NET SDK (`dotnet --list-sdks` empty), Qt/PySide, JDK, Android SDK or
  Gradle. No fake canvas or source writer is offered.
- The preview bridge/sandbox is not a hard OS security boundary.
- Live hosted AI and real Flutter/Android/.NET/native acceptance remain externally blocked.
- **M10, VAVD-M5 and Flutter M12 remain incomplete.**

**Next task:** bounded designer depth with real source evidence (for example external stylesheet
rules or multi-file design transactions) or a bounded extension API widening; run framework POCs
only when their SDKs/hosts/licence decisions exist.

## Session 24 (2026-11-02) — SESSION J: extension APIs, secure webviews and professional tooling (VERIFIED for the documented subset)

**Outcome.** The Session F extension host now exposes the high-value APIs real extensions need —
Uri, read-only workspace.fs, Output channels, Quick Pick/Input Box with real validation and sidebar
webviews — without turning the renderer into a privileged extension surface. Every new capability is
permission-gated, per-window owned, bounded and exercised by real VSIX fixtures.

### Architecture delivered

1. **Permissions.** `output`, `ui` and `webviews` join the declared/granted set. `workspace-read`
   still requires workspace trust on every read. Revoking a permission still stops the host first.
2. **Uri + workspace.fs.** `Uri.file/parse/joinPath/with/toString` support file/http/https/untitled
   with Windows drive handling. `workspace.fs` is read-only (`readFile`, `stat`, `readDirectory`,
   `isWritableFileSystem`), file-scheme only, realpath-confined to the open workspace, rejects
   traversal/symlink escapes and >1 MB reads, and returns named refusals for write/rename/delete.
3. **Output channels.** `window.createOutputChannel` creates real channels in the Output bottom
   tab. Main and renderer each cap at 20 channels / 2,000 lines / 256 KB; `append`, `appendLine`,
   `replace`, `clear`, `show`, `hide`, `dispose` work; stop/disable/workspace switch/window close
   dispose and clear them.
4. **Real user prompts.** `showQuickPick` and `showInputBox` cross typed IPC into modal SXCLAW
   dialogs. Single/multi-select, filtering, cancellation and initial values work; `validateInput`
   invokes the extension's real callback through a host round-trip. Prompt ids are random UUIDs in
   the owning window; commands waiting on a prompt get a bounded UI grace, but a synchronous loop
   is still killed after 10 s.
5. **Secure sidebar webviews.** A `views` entry with `type: "webview"` supports
   `registerWebviewViewProvider`. Each host gets an ephemeral loopback server with a random token;
   extension HTML, tokenised `asWebviewUri` resources, strict CSP, a bridge and two-way messages are
   served from it. The renderer frames it with `<iframe sandbox="allow-scripts">` without
   same-origin, validates the exact `contentWindow` and a source tag, and never exposes Node,
   preload, Electron or IDE IPC. Main blocks subframe navigation outside loopback (including
   `data:` and public HTTP/S), bridge clicks intercept external links, resources are allowlisted and
   realpath-confined, and messages are JSON-safe, ≤64 KB, ≤200/10 seconds.
6. **Lifecycle and multi-window.** One manager per window owns hosts, output buffers, prompt
   requests and webview servers. Workspace switch/close stops only that window; failed hosts reject
   pending work and clean channels/servers; other extension hosts and the IDE stay alive. Session F
   tree refresh/serialization and Session H sender scope are unchanged.
7. **Capability reporting.** Installed packages show supported APIs, unsupported APIs and
   limitations; the five status labels remain honest. Installation is never called compatibility.

### Real acceptance evidence

- `extension-runtime-sandbox.test.ts` (5) and `extension-webview.test.ts` (3), plus updated
  contribution/service tests (typed webview views, capability report).
- `tests/e2e/extension-runtime.spec.ts` (3/3): workspace.fs/Uri/output/Quick Pick/validated Input
  Box and output disposal; real webview local resources/two-way messaging/no-ambient-authority/
  blocked external navigation/refused out-of-package resource/dispose semantics; two windows with
  independent output, denied permission, two live hosts, unsupported APIs and an isolated host kill.
- `tests/e2e/extension-runtime-perf.spec.ts` (1/1): measured install/activation/output/webview
  startup and host-process cleanup; `.utim_tmp/perf/session-j.json`.
- Existing `extension-ui.spec.ts` and `tier1-host.spec.ts` still pass.
- Screenshots: `.utim_tmp/shots/extension-session-j/01-workspace-fs-tree.png`,
  `02-output-channel.png`, `03-quickpick-input-box.png`, `03b-input-validation.png`,
  `04-interactive-webview.png`, `05-second-window-output.png`, `06-host-failure-isolation.png`.

### Gates (final tree)

| Gate | Result |
|---|---|
| `npm run typecheck` | **exit 0** |
| `npm test` | **413 files / 5,057 passed + 6 skipped**, exit 0 |
| `npm run build` | **exit 0** — main **2,272.43 kB**, entry **2,289.55 kB**, Code **1,292.47 kB**, preload 557.48 kB |
| `npm run redaction-gate` | **OK** — 108 files (35,345,985 bytes), 4/4 canaries |
| `npx playwright test` | **118 passed + 6 skipped (13.2m), CLEAN COMPLETE RUN**, exit 0 |

The complete run required two pre-existing E2E race fixes: environment E9.1 now waits for the real
requirement row while the workspace snapshot propagates, and the stale-proposal journey accepts the
watcher flagging the conflict before the click. No assertion was removed or weakened.

### Limits / blockers

- No `createWebviewPanel`, terminals, language/debug/task APIs, WorkspaceEdit, file watchers, ESM,
  multi-root, cross-extension commands, webview panels or context retention.
- `vm` and the iframe are not hard OS boundaries; no OS-level sandboxing is claimed.
- No cross-hardware performance certification or long soak.
- Live hosted AI and real Flutter/Android/.NET/native acceptance remain externally blocked.
- **M10, VAVD-M5 and Flutter M12 remain incomplete.**

**Next task:** a fixture-backed bounded widening (for example read-only completion or terminal
proposals) only under a new ADR, or continue UI/perf/accessibility depth; preserve Session F–J
boundaries.

## Session 25 (2026-11-02) — SESSION K: premium workbench, real marketplace and non-intrusive AI (PARTIAL)

**Outcome.** Session K is **Partially Complete**. P0 (neutral professional design system and AI
non-intrusion) is implemented and verified. P1's real Open VSX-compatible marketplace and
consent-gated staged **install** flow are verified; the pre-existing Extensions-panel **update**
path still installs without staged review. P3 is an initial contextual Project-menu slice. P2
extension authentication/secrets and P4 `.vscode` configuration were deliberately not implemented,
and P5 is not fully certified.

### P0 — neutral workbench and intent-separated AI

1. Central graphite/charcoal semantic surfaces replace the navy/purple shell identity. Dark, light
   and system preferences persist; system follows `prefers-color-scheme` live. `.app-shell`,
   Aperture tokens, Monaco, terminal, trust bar, icon rail, sidebars, dialogs and extension frames
   follow the active theme. Chrome is neutral; syntax keeps semantic hues (dark keyword `#5B9BF0`,
   string `#4FB3A8`) so tokenization remains visible.
2. `ai-action-store.ts` no longer calls `openPanel()` when a proposal arrives. It refreshes the
   Changes badge; a collapsed AI dock shows a compact non-modal floating card with context,
   progress, answer/proposal summary and explicit Review Changes/Reject. Approval still runs the
   existing base-hash, dirty-buffer, traversal and symlink checks. E2E asserts the active tab,
   editor-group count, Ln/Col, Monaco scroll, selection, absence of overlay/AI sidebar, and
   restoration after review.

### P1 — marketplace and staged installation

3. Paged Open VSX-compatible search (`offset/limit/category/sortBy`, real total/hasMore,
   deduplication, bounds), virtualized Marketplace rows, real detail metadata, registry icons, and
   origin-confined bounded README/changelog/license with raw HTML/scripts stripped. Publisher
   verification is shown as unavailable; checksum wording is byte consistency, not authenticity.
4. `ext:reviewRegistryInstall` stages the real archive, audits its manifest and returns declared
   permissions, tier, contributions, unsupported entries and compatibility before any install.
   Confirm consumes a random, sender-bound, single-use, 10-minute, three-token-capped review id and
   runs the existing atomic installer. Unsupported manifests refuse during review.

### P3 — contextual project actions

5. The Project menu derives Build, Tests, Debug/Android/Designer from the real adaptive profile.
   A Node build through the menu produced the real `dist/marker.txt`; Tests uses real suite
   discovery and refuses when no runner exists; Debug opens the real Debug panel. C#/C++/Android/
   Flutter execution remains toolchain-blocked.

### Real defects fixed during verification

- `CodeMarketplace` used `state.state?.installed ?? []`, handing `useSyncExternalStore` a fresh
  array on every check while extension state loaded (React #185 / black renderer on restart). Both
  selectors now use a stable module-level empty array; the same pattern was fixed in
  `SavedRunConfigDialog`.
- The multi-file restart test exposed that bug; the dirty-buffer test also looked up a proposal card
  after the overlay intentionally hid it. Both test helpers now capture the proposal id and open
  review explicitly rather than assuming auto-open.
- Monochrome Monaco syntax erased keyword/string distinction and the unchanged TextMate acceptance
  journey caught it. Semantic syntax hues were restored while chrome stayed neutral.
- `multi-window.spec.ts` still assumed auto-open; it now explicitly opens review after checking the
  originating window owns the proposal. No assertion was deleted or weakened and no timeout was
  inflated.

### Evidence

- `professional-workbench.spec.ts` 2/2; `extension-marketplace.spec.ts` 1/1; AI P0 journey 1/1;
  updated AI/multi-window journeys; unchanged TextMate journey passes.
- Screenshots under `.utim_tmp/shots/session-k/` (AI before/proposal/review, Code and Agent dark/
  light, marketplace detail/review/installed, project menu).
- ADR-018; `PROFESSIONAL_WORKBENCH_UX.md`; updated AI, extension and traceability/roadmap/risk docs.

### Gates (final tree)

| Gate | Result |
|---|---|
| `npm run typecheck` | **exit 0** |
| `npm test` | **413 files / 5,057 passed + 6 skipped**, exit 0 |
| `npm run build` | **exit 0** — main **2,285.01 kB**, entry **2,301.09 kB**, Code **1,331.39 kB**, preload **562.38 kB**, Monaco 7,666.97 kB |
| `npm run redaction-gate` | **OK** — 108 files (35,429,832 bytes), 4/4 canaries |
| `npm run calibration` | exit 0 — INSUFFICIENT-EVIDENCE (19/60 corpus; precision/recall 1.000; gates not earned) |
| `npx playwright test` | **122 passed + 6 skipped (15.1m), CLEAN COMPLETE RUN**, exit 0 |

### Limits / blockers

- P2 extension `authentication.getSession/removeSession`, providers, PKCE, system-browser callback,
  scoped secrets and `globalState`/`workspaceState` are **not implemented**. No fake login UI exists.
- P4 `.vscode/settings.json`, `tasks.json`, `launch.json` compatibility is **not implemented**;
  `.editorconfig` remains the supported configuration surface.
- P5 is not a WCAG or visual-regression certification; catalog scale beyond the fixture, live
  open-vsx.org, signature/publisher authenticity, install rollback and version pinning are untested.
- Updating an installed extension still uses the existing `extensions.update` path, which is not
  staged/consent-reviewed. Update review, pinning and rollback remain open.
- Live hosted AI and real .NET/C/C++/Android/Flutter acceptance remain externally blocked.
- **M10, VAVD-M5 and Flutter M12 remain incomplete.**

**Next task:** P2 under a fresh threat model (provider registration, PKCE, loopback/deep-link
callback, OS secret store for extension-scoped secrets, local IdP fixture) or P4 schema-aware
`.vscode` parsing with trust-gated execution. Do not call Session K complete until those land.

## Session 26 (2026-11-02) — SESSION L: inline AI editing, shared providers and Session K completion (PARTIAL)

**Outcome.** Session L is **Partially Complete**. The AI-native editor workflow, one shared model
registry with custom Base URL execution, staged extension update/rollback and bounded
`.vscode/settings.json` support are implemented and verified. Extension authentication/secrets/state,
`.vscode/tasks.json`/`launch.json` and full P5 certification remain open.

### 1. Inline AI editing

- `inline-diff.ts` maps the REAL before/after from `codepatch.review` into bounded hunks (LCS capped
  at 4M cells).
- Removed/modified source lines get red whole-line decorations; exact proposed lines render in green
  read-only Monaco view zones. Heights use the editor's live line height so they cannot overlap the
  next source line.
- The original model is never modified by preview code. The bottom inline bar offers
  Previous/Next, Review changes, Reject file/Accept file and dismiss. File-level acceptance goes
  through the existing base-hash/dirty/confine/symlink/atomic apply path; accept reloads the clean
  buffer, reject leaves bytes untouched.
- Stale previews (buffer edit or model/disk mismatch) remove the mapping and show Refresh/Review.
  Decorations are per-model and cleaned on tab switch; decided files never reappear after partial
  accept/reject. Multi-file proposals mark Explorer and show each file's preview on open.
- Evidence: `inline-diff.test.ts` 8; inline/multi-file journeys in `ai-coding.spec.ts`; existing P0
  non-intrusion journey remains green.

### 2. Shared provider/model registry and AI Chat

- `CodeChatService.listModels()` now lists every enabled provider and every configured/discovered
  model, including custom Base URL/local endpoints. Unverified models are visible but disabled and
  `#resolveModel` still refuses sends.
- IDE selector groups by real provider, shows model id, locality, capabilities, context and
  verification. A two-provider E2E proves the selected custom provider receives the exact chat
  request and the other receives none.
- AI Chat uses neutral surface depth, grouped selector, live first-token/generating status and
  reduced-motion-aware microinteractions. No fake tool activity.

### 3. Staged extension update and rollback

- Legacy `extensions.update` refuses with `E-EXT-UPDATE-REVIEW`.
- `reviewRegistryUpdate` stages the archive, returns the permission delta and keeps a persisted
  recoverable copy of the installed package/record. Confirm uses the existing review token and atomic
  installer; failure restores the previous version. `rollbackUpdate` explicitly restores files, row,
  enabled state and approved permissions.
- Extensions sidebar shows the review and rollback action; `extensions.spec.ts` and
  `extension-service.test.ts` cover the flow.

### 4. `.vscode/settings.json` (bounded)

- JSONC parser applies tabSize/insertSpaces/wordWrap/fontSize/fontFamily/minimap/lineNumbers/
  files.autoSave to real Monaco models; invalid values are ignored and unknown keys are preserved.
- E2E proves four-space indentation is saved over a conflicting `.editorconfig`.
- `.vscode/tasks.json` and `launch.json` are **not implemented**; no project command is executed.

### Gates (final tree)

| Gate | Result |
|---|---|
| `npm run typecheck` | **exit 0** |
| `npm test` | **415 files / 5,071 passed + 6 skipped**, exit 0 |
| `npm run build` | **exit 0** — main **2,294.85 kB**, entry **2,306.57 kB**, Code **1,363.12 kB**, preload **563.33 kB**, Monaco 7,666.97 kB |
| `npm run redaction-gate` | **OK** — 108 files (35,488,531 bytes), 4/4 canaries |
| `npm run calibration` | exit 0 — INSUFFICIENT-EVIDENCE (19/60; gates not earned) |
| `npm run prd:coverage` | **OK** — 115 groups, 30 backlog areas (structural only) |
| `npx playwright test` | **125 passed + 6 skipped (14.1m), CLEAN COMPLETE RUN**, exit 0 |

### Limits / blockers

- Extension authentication/providers/PKCE/scoped secrets/`globalState`/`workspaceState` are **not
  implemented**. No fake login or credential claims.
- `.vscode/tasks.json`/`launch.json` remain unsupported. Hunk-level AI apply is not offered.
- No WCAG/visual-regression baseline, large-catalog/typing benchmark, long soak, package signature
  chain, update channel or version pinning.
- Live hosted AI and real .NET/C/C++/Android/Flutter acceptance remain externally blocked.
  **M10, VAVD-M5 and Flutter M12 remain incomplete.**

**Next task:** extension authentication/state under a new threat model with a local IdP fixture, or
trust-gated `.vscode/tasks.json`/`launch.json`; then P5 certification. Do not call Session L complete
until those land.

## Session 27 (2026-11-03) — SESSION M: extension state/auth, workspace tasks/launch and hunk-level AI (PARTIAL)

**Outcome.** Session M is **Partially Complete**. Scoped extension secrets/state, a real local auth
provider, bounded process tasks, Node launch configurations and hunk-level AI decisions are
implemented and verified. External OAuth/OIDC, shell/dependency tasks, non-Node launch and formal
certification remain open.

### 1. Extension identity/state

- `context.secrets.get/store/delete/onDidChange` uses the existing encrypted store with a reference
  hashed from extension id + key; SQLite stores only an index for uninstall cleanup. 64 KB cap.
- `globalState`/`workspaceState` use `extension_state` keyed by extension + scope + workspace id,
  with JSON/keys caps and restart persistence. Each project window gets its own workspace snapshot.
- Uninstall removes state and indexed secrets. Evidence: unit tests + extension-runtime E2E with
  stop/restart and two project windows.

### 2. Authentication — local provider only

- New `authentication` permission; `vscode.authentication.getSession/getAccounts/removeSession/
  onDidChangeSessions` backed by `sxclaw.local`.
- Per-extension consent (native dialog in production; E2E decision seam), scopes limited to
  profile/email, 8-hour expiry, opaque token in the encrypted store, token reference only in SQLite,
  cross-extension isolation and sign-out.
- **External OAuth/OIDC, PKCE, provider registration and `registerAuthenticationProvider` are not
  implemented.** No fake external account exists.

### 3. `.vscode/tasks.json` process subset

- Version 2.0.0, `type: "process"`, command + static argv, confined cwd, validated/sanitized env,
  `${workspaceFolder}`/`${workspaceFolderBasename}`, managed trust/output/cancel/exit lifecycle.
- Shell, dependency, platform and unsupported-variable entries are refused with visible notes.
- Evidence: parser tests + real task E2E writing argv/env marker.

### 4. `.vscode/launch.json` Node subset

- node/pwa-node launch, program/args/cwd/stopOnEntry/preLaunchTask, workspace variables.
- preLaunchTask runs through the managed runner and must pass before `node-inspector` starts.
- Current breakpoints are passed; Debug panel lists configs and refusals.
- Evidence: parser test + E2E with real artifact, breakpoint `app.js:3`, `answer=42`, and failed
  pre-launch blocking startup. Other debugger types/attach/env are unsupported.

### 5. Hunk-level AI decisions

- MAIN-computed hunk ids/status, persisted source/hash/decisions (migration 34); accept/reject
  current/all in the inline bar; one atomic decision-set write against the captured base; stale
  source refuses with `E-PATCH-HUNK-STALE`; persisted across restart.
- Incremental apply/rebased pending hunks are not implemented; regenerate instead.

### 6. Activation fix

A contributed language could miss an already-open model. Activation now retags existing
`/sxclaw-workspace/` models and the editor publishes the model language to the status strip.

### Gates (final tree)

| Gate | Result |
|---|---|
| `npm run typecheck` | **exit 0** |
| `npm test` | **421 files / 5,094 passed + 6 skipped**, exit 0 |
| `npm run build` | **exit 0** — main **2,344.44 kB**, entry **2,313.39 kB**, Code **1,372.83 kB**, preload **567.54 kB**, Monaco 7,666.97 kB |
| `npm run redaction-gate` | **OK** — 108 files (35,579,314 bytes), 4/4 canaries |
| `npm run calibration` | exit 0 — INSUFFICIENT-EVIDENCE (19/60) |
| `npm run prd:coverage` | **OK** — 115 groups, 30 backlog |
| `npx playwright test` | **128 passed + 6 skipped (14.4m), CLEAN COMPLETE RUN**, exit 0 |

### Limits / blockers

- No external OAuth/OIDC/PKCE or provider registration; no cloud state sync.
- No shell tasks, task dependencies/order, background readiness or problem matchers.
- No Python/.NET/C++/Flutter launch mapping, attach configs or env/runtime options.
- No incremental hunk rebasing; no formal WCAG/visual-regression/performance certification.
- Live hosted AI and real .NET/C/C++/Android/Flutter acceptance remain externally blocked.
  **M10, VAVD-M5 and Flutter M12 remain incomplete.**

**Next task:** a registered external identity-provider flow under a new threat model, task dependency
semantics, or P5 certification. Preserve the local-provider and workspace-execution boundaries.

## Session 28 (2026-11-03) — SESSION N: professional workflow and execution engine (PARTIAL)

**Outcome.** Session N is **Partially Complete**. Dependency-aware task orchestration, real
background readiness, reviewed shell execution, bounded problem matchers, Python debugpy launch,
Node attach, contextual Run/Debug actions and grounded AI activity are implemented and verified.
External OAuth, .NET/C++/Flutter launch.json mappings, Python attach and formal accessibility/
performance certification remain open.

### 1. Task orchestration on the existing runner

- `.vscode/tasks.json` graph metadata (`dependsOn`, `dependsOrder`, `isBackground`, `shell`,
  `shellCommand`) rides on `CodeTask`; `CodeTaskService` executes it through the same lifetime,
  budget, queue, output caps, cancellation and history.
- Sequence waits in declared order; parallel uses `Promise.all` under the saved budget; memoised
  node promises launch each id once. Missing labels and cycles refuse before any child starts.
  Failed/stopped prerequisites block the dependent; cancellation propagates.
- Background readiness uses `$tsc-watch` or a literal `problemMatcher.background.endsPattern`.
  Death/timeout blocks dependents; graph-owned watches are stopped when the graph settles; a watch
  requested directly stays running until Stop.

### 2. Reviewed shell execution

- Shell tasks are listed with a shield and exact command. Running them requires workspace trust
  **and** the in-app review dialog (`aria-modal`, initial focus, Escape). `cmd.exe /d /s /c`
  (Windows, verbatim argv) or `/bin/sh -c` (POSIX); no argv concatenation. Shell `args` are refused;
  the full command belongs in `command`.
- A shell-backed `preLaunchTask` is refused because a debugger cannot supply the approval.

### 3. Problem matchers

- Closed set: `$tsc`, `$tsc-watch`, `$gcc`, `$eslint-stylish`. Paths are confined, positions
  converted to 0-based, severity preserved, output bounded, stale diagnostics cleared at run start
  and replaced at completion. They share the existing Problems panel with LSP/ESLint.

### 4. Python launch and Node attach

- `python`/`debugpy` launch configs map program/args/cwd/env/pythonPath/justMyCode/stopOnEntry/
  preLaunchTask to the registered debugpy adapter. A missing interpreter is `DAP_PYTHON_MISSING`.
  Real E2E stops at `app.py:5` and reads `answer=42`.
- Node attach accepts exactly one validated loopback port or `ws://` URL; duplicate attach is
  refused; detach never kills the external process (real inspector heartbeat continues).

### 5. Contextual workflow and AI activity

- Project menu Run launches the active file through `runFile` or a real start task; Build/Test/
  Debug invoke the existing services and panels. No inert row.
- Chat emits `model`/`context`/`request`/`complete`/`error` activity from the real service path.
  Agent rows are derived from the real tool name and safe arguments (`file`, `search`, `test`,
  `patch`, `verify`) without echoing file contents. E2E asserts the exact context and completion.

### 6. External authentication readiness

- `EXTERNAL_AUTH_SPEC.md` + `external-auth-pkce.ts`: RFC 7636 S256 vector, state matching,
  HTTPS issuer, loopback redirect and discovery validation. **No live external provider exists.**

### Gates (final tree)

| Gate | Result |
|---|---|
| `npm run typecheck` | **exit 0** |
| `npm test` | **425 files / 5,120 passed + 6 skipped**, exit 0 |
| `npm run build` | **exit 0** — main 2,376.48 kB, entry 2,317.13 kB, Code 1,382.49 kB, preload 570.02 kB, Monaco 7,666.97 kB |
| `npm run redaction-gate` | **OK** — 108 files (35,659,750 bytes), 4/4 canaries |
| `npm run calibration` | exit 0 — INSUFFICIENT-EVIDENCE (19/60) |
| `npm run prd:coverage` | **OK** — 115 groups, 30 backlog |
| `npx playwright test` | **131 passed + 6 skipped (15.6m), CLEAN COMPLETE RUN**, exit 0 |

### Limits / blockers

- No registered external OAuth/OIDC client, browser consent, token exchange or refresh.
- No Python attach; no .NET/C++/Flutter launch.json mappings; no source maps/runtimeExecutable.
- No shell-task args/platform profiles or arbitrary matcher regexes.
- No WCAG/visual-regression certification, RSS/process-count series or large/typing benchmark.
- .NET/C++/Android/Flutter real acceptance remains toolchain-blocked. **M10, VAVD-M5 and Flutter M12
  remain incomplete.**

**Next task:** a registered external identity-provider flow under the spec's threat model, or formal
accessibility/visual-regression certification, then cross-file task dependencies and Python attach.

## Session 29 (2026-11-03) — SESSION O: quality, Python attach, readiness and visual/performance engineering (PARTIAL)

**Outcome.** Session O is **Partially Complete**. Genuine Python debugpy attach, stable task
identity/cross-source references, probe-gated language readiness, keyboard/focus/reduced-motion
journeys, a deterministic visual baseline and bounded resource measurements are implemented and
verified. Registered OAuth, a full WCAG audit, marketplace/webview/multi-window baselines and the
unavailable toolchains remain open.

### 1. Python attach

- `python -m debugpy --listen 127.0.0.1:<port> --wait-for-client` starts the target's own adapter.
  SXCLAW connects its DAP client directly, starts `attach`, sets breakpoints, sends
  `configurationDone`, then awaits the attach response (awaiting first deadlocks).
- No adapter child is owned; disconnect sends `terminateDebuggee:false` and leaves the external
  process running.
- `tests/e2e/python-attach.spec.ts`: real breakpoint `app.py:5`, `answer=42`, duplicate-attach refusal,
  missing-listener refusal, heartbeat continues after detach.

### 2. Task identity and cross-source references

- Task rows carry stable `data-task-id`/`data-source`; run rows carry `data-run-id`/`data-task-id`.
- Label references resolve by exact id first, then label; two matches throw `E-TASK-AMBIGUOUS`.
- `task:<detected-id>` is the explicit cross-source dependency form, executed through the same graph;
  missing ids refuse before execution. Real E2E proves npm-before-vscode order.

### 3. Toolchain readiness

- Readiness cards consume environment toolchains, IDE/LSP/DAP probes, `dap.dotnetStatus`,
  `dap.nativeStatus`, `android.status` and `flutter.status`.
- Runtime-only is `partial` (.NET runtime without SDK); missing essential tools are `blocked`;
  discovery-only is never ready. The card is withheld until the environment probe completes.
- Each card names components/versions, blocked features, an Environment action and the official setup
  page. No install occurs without approval.

### 4. Workbench, accessibility and visual baseline

- Fixed a false “Node missing/blocked” state caused by rendering readiness before the environment
  probe; the panel now refreshes once per workspace and withholds the card while probing.
- Fixed AI session DTO leak (`workspacePath`) that made every non-empty session list fail strict IPC
  validation; sessions now project only contract fields.
- AI activity is a bounded strip outside the transcript with provider/model labels, and the transcript
  re-pins when it changes height.
- Keyboard: `Ctrl+Shift+P` palette with focused combobox/Escape; AI composer focus when enabled;
  shell dialog initial focus/Escape/focus restoration; OS reduced-motion reflected onto
  `<html data-motion>`.
- `docs/visual-baseline/session-o/` contains 10 screenshots + SHA-256 manifest at 1366/1600/1920,
  dark/light, tasks, readiness, AI activity, stopped debugger and multi-language readiness.

### 5. Performance

- Real workload JSON: `docs/perf/session-o-measurements.json` and `session-o-workloads.md`.
- Project open 412 ms; 120-file expand 168 ms; 8 tab switches 4.6 s; task runs 1.0–2.3 s; stop 552 ms;
  Node debugger 620 ms then 12.1 s (outlier recorded); RSS 156→180 MB; Electron processes 5→5;
  zero running tasks after the workload.

### Gates (final tree)

| Gate | Result |
|---|---|
| `npm run typecheck` | **exit 0** |
| `npm test` | **426 files / 5,130 passed + 6 skipped**, exit 0 |
| `npm run build` | **exit 0** — main 2,383.62 kB, entry 2,318.21 kB, Code 1,400.15 kB, preload 570.02 kB, Monaco 7,666.97 kB |
| `npm run redaction-gate` | **OK** — 108 files (35,659,750 bytes), 4/4 canaries |
| `npm run calibration` | exit 0 — INSUFFICIENT-EVIDENCE (19/60) |
| `npm run prd:coverage` | **OK** — 115 groups, 30 backlog |
| `npx playwright test` | **137 passed + 6 skipped (16.6m), CLEAN COMPLETE RUN**, exit 0 |

### Limits / blockers

- No registered external OAuth/OIDC client; protocol validators/spec only.
- No full WCAG 2.2 AA, text-scaling or high-contrast certification; no perceptual visual-diff gate.
- No marketplace/extension-webview/multi-window screenshots; no 100-run soak/watcher/buffer series.
- .NET/C++/Android/Flutter real acceptance remains toolchain-blocked. **M10, VAVD-M5 and Flutter M12
  remain incomplete.**

**Next task:** registered external identity-provider flow under the existing spec, then formal
accessibility/visual-regression certification, or cross-file task dependencies.

## Session 30 (2026-11-03) — SESSION P: performance root cause, visual gate, accessibility and soak (PARTIAL)

**Outcome.** Session P is **Partially Complete**. The repeated debugger launch outlier is fixed at root
cause, a per-keystroke all-model rescan was removed, muted text now passes WCAG AA computed contrast,
a dependency-free perceptual visual gate exists with explicit baseline approval, 125%/150% text
scaling is verified, and bounded task/debug/project soak data is recorded.

### 1. Performance root cause

- Repeated debugger launches measured 12,144/12,214 ms. The launch was awaiting
  `#settleInitialStop` with the 12 s timeout even when `stopOnEntry` was false and no breakpoint was
  set. The wait is now skipped in that case; when a stop is possible it is bounded at 1.2 s. After:
  562/563 ms, soak lock <4 s.
- Session O’s 8-tab 4,576 ms was Playwright overhead: renderer-internal warm switch is 7.3–7.9 ms
  median/p95 8.6–12.2 ms across 30 models. Cold open 11–15 ms median.
- Typing: dirty was a dependency of the model-sync effect, causing an all-model content comparison on
  every keystroke. Dirty is read through a ref now; 30-tab typing 558→487 ms. Single-file product
  latency 69.9 ms.

### 2. Visual regression gate

- `scripts/visual-compare.mjs` decodes 8-bit RGB/RGBA PNGs with `node:zlib`, validates dimensions,
  compares pixels (channel tolerance 12), writes diff PNGs and `report.json`, fails above 1% changed,
  and only replaces a baseline with `--approve --reason`.
- `docs/visual-baseline/session-p/{baseline,current,diff}`; 10/10 views passed, max changed 0.82%;
  approval.json records the reason and pre-approval result. Captures are stabilized (bounds, mouse,
  toasts, reduced motion, no-animation CSS).
- Missing: Marketplace/webview/multi-window/Python/inline-AI views.

### 3. Accessibility

- Computed contrast gate caught status bar 3.96 and trust text 4.36; dark tertiary raised to #8A8A8A,
  light to #6E6E6E. All sampled workbench text now passes AA.
- 125%/150% zoom keeps topbar/editor/status/bottom tabs visible with no horizontal overflow.
- Palette, composer, shell-dialog focus and reduced-motion journeys remain green. Full WCAG 2.2 AA,
  forced-colors, screen-reader and 200% certification are **not** claimed.

### 4. Soak

3 builds, 5 slow start/stops, 4 project switches, 3 debugger launches: process count 5→5, zero running
tasks, debugger launches 668/562/563 ms, RSS 156.9→173.3 MB recorded (not classified as a leak).

### 5. Preserved surfaces

Existing AI inline/hunk, custom model routing, extension install/tree/webview, multi-window isolation,
Node/Python execution, readiness and toolchain-honesty suites remain green. No security boundary or
source-safety control was weakened.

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

### Limits / blockers

- Missing marketplace/webview/multi-window/Python/inline-AI baseline images.
- No full WCAG 2.2 AA / screen-reader / forced-colors / 200% certification.
- No large-catalog or 30-tab typing benchmark; no 100-run soak or extension-host repeat.
- External OAuth remains specification-only; .NET/C++/Android/Flutter acceptance remains
  toolchain-blocked. **M10, VAVD-M5 and Flutter M12 remain incomplete.**

**Next task:** expand the approved visual gate to the missing surfaces and run a full WCAG audit, then
registered OIDC/OAuth with a real client.

## Session 31 (2026-11-03/04) — SESSION Q: complete visual coverage, measured latency, catalog scale, 100-cycle soak and advanced accessibility (PARTIAL)

**Outcome.** Session Q is **Partially Complete**. The visual gate now covers 23 critical views, typing
is measured per key (including during a real AI stream), a 5,000-record catalog stays virtualized, a
real 100-cycle soak completes with no running tasks or live DAP sessions, and 200%/forced-colors/
semantic checks are automated. Three real defects were found and fixed: editor lifecycle after the
last tab, a Windows secret-store rename race, and an LSP PID-reuse kill of a new debuggee.

### 1. Visual gate

- 23 approved views: the Session P ten plus Marketplace browse/detail/permission/installed/unsupported,
  extension tree/webview/configuration, Python debugger, two real windows, and inline AI red/green +
  hunk decisions.
- `scripts/visual-compare.mjs` scans PNGs (no manifest dependency), validates dimensions and RGB/
  alpha, writes `*.diff.png` + `report.json`, fails above 1%, and requires `--approve --reason` to
  replace a baseline. The approval records 10 pass + 13 new-view before copying.
- `npm run visual:capture` and `npm run check:runtime` wire capture/compare into the workflow.

### 2. Measured editor and AI-stream latency

- 30 open models: warm switch median 7.5 ms/p95 28.7 ms; cold open median 10.9 ms; per-key
  keydown→paint median 7.9 ms/p95 12.5 ms.
- The same per-key measurement during a deterministic 100-chunk AI stream: median 16.2 ms/p95 21.5 ms
  while the stream was still active. Batch duration is never presented as per-key latency.
- Closing the last tab now disposes Monaco and clears the ref; the create effect re-runs when a tab
  returns. The soak failed on a blank canvas before this fix and now completes 100 cycles.

### 3. Marketplace scale

Deterministic 5,000-record loopback registry through the production parser/pagination/virtualized UI:
first paint 107 ms, 12 DOM rows, single-record search 113 ms/1 row, load-more 86 ms, scroll 235 ms,
159.6 MB RSS / 5 processes. This is a scale fixture, not live inventory.

### 4. 100-cycle soak

30 task cycles (10 build, 10 slow start/stop, 10 Python), 20 editor open/close, 20 project switches,
10 debugger launch/disconnect, 10 AI session create/delete, 10 edit/save. RSS 160.8→187.1 MB at five
checkpoints; process count stayed 5; final task runs 24 with 0 running; 0 live DAP sessions.
Extension-host/webview/preview-server repeats remain a named gap.

### 5. Advanced accessibility

Computed WCAG contrast still passes; 125/150/200% zoom keeps topbar/editor/status/tabs visible with no
horizontal overflow; forced-colors emulation preserves regions and `aria-selected`; tree/tab/
composer/palette role+name checks and keyboard journeys pass. No screen-reader or WCAG certification.

### 6. Reliability fixes

- Windows encrypted secret writes: bounded retry of `EPERM`/`EACCES`/`EBUSY` on the atomic rename
  (5 attempts, 30 ms exponential backoff); permanent errors fail closed. Unit-tested.
- LSP shutdown: the final full run reproduced a new Node debuggee dying 46 ms after `starting` while
  closed tabs' language servers were torn down. The stdio transport now waits up to 500 ms for the
  real child exit after the LSP `exit` notification and kills only a still-live child; the duplicate
  PID kill in `IdeService` is removed. The soak failed before and passed 100 cycles after.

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

### Limits / blockers

- No full WCAG 2.2 AA/screen-reader/non-text-contrast/text-spacing certification.
- No extension-host/webview/preview-server cycles in the soak; additional theme×viewport views and a
  perceptual CI job remain open.
- No registered external OAuth/OIDC; .NET/C++/Android/Flutter real acceptance remains
  toolchain-blocked. **M10, VAVD-M5 and Flutter M12 remain incomplete.**

**Next task:** full WCAG/screen-reader audit, extend the soak with extension/webview/preview cycles,
or registered OIDC/OAuth with a real client.
