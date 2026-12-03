## Final Session AD checkpoint

Two P1 product-workflow blockers closed without installs: (1) the AI-assisted development cycle is
proven against a real compiler - model fixture -> inline red/green -> approval -> real MSVC rebuild ->
run 42->43 -> ctest, in source AND packaged app; (2) verifier calibration gates earned (62 declared-
oracle cases, PASS). Final chain 12/12 exits 0: unit 5,812+6skip, Electron 174/9skip/0fail, packaged
91/91/0fail, visual 23/23, freeze `2a45c23d...934f3985` verified. Environment-blocked runtimes
unchanged (nothing installed); Core RC CONDITIONAL GO strengthened; multi-language v1.0 NO-GO.

## Final Session AD checkpoint

Two P1 product-workflow blockers closed without installs: (1) the AI-assisted development cycle is
proven against a real compiler - model fixture -> inline red/green -> approval -> real MSVC rebuild ->
run 42->43 -> ctest, in source AND packaged app; (2) verifier calibration gates earned (62 declared-
oracle cases, PASS). Final chain 12/12 exits 0: unit 5,812+6skip, Electron 174/9skip/0fail, packaged
91/91/0fail, visual 23/23, freeze `2a45c23d...934f3985` verified. Environment-blocked runtimes
unchanged (nothing installed); Core RC CONDITIONAL GO strengthened; multi-language v1.0 NO-GO.

## Final Session AD checkpoint

Two P1 product-workflow blockers closed without installs: (1) the AI-assisted development cycle is
proven against a real compiler - model fixture -> inline red/green -> approval -> real MSVC rebuild ->
run 42->43 -> ctest, in source AND packaged app; (2) verifier calibration gates earned (62 declared-
oracle cases, PASS). Final chain 12/12 exits 0: unit 5,812+6skip, Electron 174/9skip/0fail, packaged
91/91/0fail, visual 23/23, freeze `2a45c23d...934f3985` verified. Environment-blocked runtimes
unchanged (nothing installed); Core RC CONDITIONAL GO strengthened; multi-language v1.0 NO-GO.

## Final Session AC checkpoint

Genuine multi-language runtime acceptance where tools exist: C++ MSVC/CMake/CTest verified directly
and through the packaged rc5 executable (14/14 toolchain journeys; final chain 90/90 packaged,
173/9skip source, 5,812+6 unit, visual 23/23, frozen identity `3cafac24…461b7`). All unavailable
runtimes (C++ debug adapters, clangd, .NET SDK/adapter, Android, Flutter) BLOCKED with a five-stage
official installation plan awaiting user authorization. Core Windows IDE RC: CONDITIONAL GO (local
unsigned preview); full multi-language v1.0: NO-GO. Nothing installed by AC; product source unchanged.

# Dependency-aware implementation roadmap

## Current milestone: Session AB (2026-11-06)

Real Windows executable and local NSIS installer generated with the existing toolchain. Packaged
startup/resource/protocol boundaries hardened; actual native loads, source editing, AI approvals,
extension host/webviews, multi-window ownership, available toolchains and accessibility exercised in
74 passing packaged journeys before the frozen final rerun. Source and packaged acceptance remain
separate. Final status/counts come from Session AB receipts, not historical AA/Z numbers.

No installed-app/upgrade/uninstall/clean-machine test, signing, publication or live hosted-provider
acceptance. ONNX notice text and full advisory/binary inventory remain distribution limitations.
M10/VAVD-M5/M11/Flutter M12 remain open; M11 includes implementation/POC scope, not just an SDK install.
See WINDOWS_PACKAGING.md, WINDOWS_INSTALLER_ACCEPTANCE.md and the Session AB reports.

## Final Session AB checkpoint

Accepted rc5 final-attempt3:unit5812+6skip,sourceElectron173+9skip,packaged81/81,visual23/23;
1542-input freeze and114bundle comparisons unchanged. Real executable/NSIS under release/session-ab-rc5.
The added Windows Job Object task owner fixes reproduced taskkill/descendant pipe-close race;ADR036,
83unit +10x100-cycle timing sweeps +final81package tests. Full directive partial:85PASS/8BLOCKED/
6NOT TESTED/1N/A. Conditional local unsigned preview only; public/stable NO-GO. No installer execution.

**AA evidence correction:** 6.7–39.4 ms, not µs; IPC admission follows Electron deserialization and is
not a transport-memory guarantee. See session-ab-evidence/baseline-corrections.md.

## Previous milestone: Session AA (2026-11-06)

Production hardening without architectural rewrite. The one P0 found in the boundary audit — any
renderer (compromised or buggy) could push unbounded structured IPC arguments before schema parsing —
is closed by a global admission backstop (`assertIpcPayload`: 32 MB, depth 24, 100k nodes,
functions/typed arrays rejected; ADR-034) with a measured cost of 6.7–39.4 µs per request. Two P1
lifecycle guarantees gained regressions: extension-host deactivate→reactivate re-registration (the
path update/rollback/uninstall depend on) and AI stream shutdown persisting an interrupted assistant
row without post-shutdown writes. Security audit, performance report and accessibility report are
published with real measured evidence; no renderer/UI change was made, so no visual baseline moved.

Live hosted AI, extension signature verification, arbitrary VS Code APIs, mobile/native/.NET runtimes
remain blocked/absent: M10, VAVD-M5, M11, Flutter M12 stay incomplete. Evidence:
`SESSION_AA_FINAL_REPORT.md`, `session-aa-evidence/`.

## Previous milestone: Session Z (2026-11-06)

AI-native and extension-marketplace reliability are hardened without duplicating architecture. Open VSX
discovery can no longer bypass review: `installFromRegistry` refuses direct installs, discovery opens
manifest/permission review, and Marketplace details separate publisher identity, unavailable registry
verification, checksum, compatibility review, permission ratio and runtime activation. The shared AI
provider registry keeps exact model routing and now has an explicit no-silent-fallback regression. Real
VSIX activation, staged update/rollback, secure webviews, window ownership, inline Monaco red/green
proposals and source-approval boundaries remain intact.

Live hosted AI, live extension package installation and arbitrary VS Code APIs are not claimed.
Marketplace live evidence is a bounded HTTP metadata read only. Existing mobile/native debugger/.NET
milestones remain blocked; M10, VAVD-M5, M11 and Flutter M12 remain incomplete. Evidence:
`SESSION_Z_FINAL_REPORT.md`, `session-z-evidence/`.

## Previous milestone: Session Y (2026-11-05)

Flutter/Dart project metadata, dependency-state truth, Explorer integration, workspace selection,
network-consented Pub tasks and safety-gated run/debug boundaries are implemented on the existing
services. A bounded model now distinguishes Flutter applications/packages/plugins from standalone Dart
packages and exposes lockfile vs package-config facts without resolution. Explorer navigation, per-file
Flutter/Dart test tasks, loopback VM-service validation and two-window Flutter/Node isolation are
implemented. Dart's official `dart language-server --protocol=lsp` is registered but semantic acceptance
remains blocked.

**Real Flutter/Dart SDK, package resolution, LSP session, device run, DAP breakpoint/variables, hot
reload/restart and DevTools remain environment-blocked.** M10, VAVD-M5, M11 and Flutter M12 remain
incomplete. Evidence: `SESSION_Y_FINAL_REPORT.md`, `session-y-evidence/`. Git backup/cleanup/commit
remain separately unauthorized.

## Previous milestone: Session X (2026-11-05)

Android project systems, readiness, managed Gradle planning/execution boundaries, artifact receipts,
device/AVD ownership and two-window safety are implemented for the independently feasible scope.
Passive bounded DSL/manifest discovery identifies app/library modules and conventional source groups
without executing Gradle; Explorer navigation and workspace-scoped selection are integrated; dynamic
variants stay unresolved. The planner requires a supported AGP/Gradle/JDK tuple plus a retained
checksum-corresponding distribution and never bootstraps a wrapper. Build/rebuild/clean/local-JVM-test
actions use the existing managed runner; APK provenance uses fresh AGP metadata, source fingerprints,
bounded inspection and immutable install/launch receipts.

**Real Android Gradle compilation, JVM/instrumented tests, APK installation, official emulator boot and
Java/Kotlin debugging remain environment-blocked** (no JDK/SDK/ADB/verified Gradle/emulator/image/AVD).
M9 remains active, not complete; M10, VAVD-M5, M11 and Flutter M12 remain incomplete. Evidence:
`SESSION_X_FINAL_REPORT.md`, `SESSION_X_ACCEPTANCE.md`, `ANDROID_CAPABILITY_MATRIX.md`,
`ANDROID_GRADLE_WORKFLOW.md`, `SESSION_X_INSTALLATION_APPROVAL.md`,
`session-x-evidence/final-gates.json`. Git backup/cleanup/commit remain separately unauthorized.

## Previous milestone: Session W (2026-11-05)

Professional C#/.NET readiness and safety are implemented: selected-host SDK probing, workspace-confined
`global.json` resolution with supported rollForward/prerelease semantics, per-project requested/selected
SDK and runtime-vs-SDK readiness, richer passive solution/project metadata (stable ids, packages,
framework references, test-project markers), safe `--no-restore` tasks, explicit warned Restore, and
two-window isolation. **Real .NET build/run/test/debug and C# LSP remain environment-blocked** because
this host has runtime 9.0.7 but no SDK, MSBuild, NetCoreDbg or Roslyn/OmniSharp. Evidence:
`SESSION_W_FINAL_REPORT.md`, `SESSION_W_ACCEPTANCE.md`, `DOTNET_SDK_RESOLUTION.md`,
`SOLUTION_EXPLORER.md`, `SESSION_W_INSTALLATION_APPROVAL.md`. Git recovery plan:
`GIT_BASELINE_PROTECTION.md`. M8 remains partial; M10/VAVD-M5/Flutter M12 remain incomplete.

## Previous milestone: Session V (2026-11-05)

Real CTest case discovery/execution is integrated into the existing Tests panel and managed runner:
CTest JSON v1 metadata, labels, disabled tests, source locations, exact test-number selection,
per-test JUnit output, rerun-failed, managed cancellation, stale-snapshot refusal and per-window
isolation. Native debugging and clangd semantic intelligence remain external-tool blocked; .NET SDK,
Android/emulator and Flutter remain absent. Final evidence: `SESSION_V_FINAL_REPORT.md`,
`SESSION_V_ACCEPTANCE.md`, `CTEST_EXPLORER.md`. M8 is stronger but not complete; M10/VAVD-M5/Flutter
M12 remain incomplete. No installation or commit is authorized.

## Current milestone: Session U (2026-11-04)

Real CMake preset configure/build/test for a verified schema subset, compiler-kit/cache consistency,
professional project controls and hardened editor-session restoration are implemented. Final gates and
exact limitations are in SESSION_U_FINAL_REPORT.md/ACCEPTANCE. Native debugger and clangd runtime
acceptance remain external-tool blocked; M10/VAVD-M5/Flutter M12 remain incomplete.

## Current milestone: Session T (2026-11-04)

Independent native readiness/protocol, exact compilation database/clangd configuration and project
navigation/persistence are implemented. Genuine native Debug/Release/CTest, Node/debugpy regression
and project UI evidence are retained. Full final gate outcome is recorded in SESSION_T_FINAL_REPORT.md.
Native breakpoint/locals and actual clangd semantics remain separate environment-blocked milestones.
Smallest external approval candidates are standalone clangd and a source-verified LLDB-DAP archive;
see SESSION_T_INSTALLATION_APPROVAL_PLAN.md. Do not reinstall existing MSVC/CMake/Ninja.

S/R and older milestone tables below are historical where their host/tool claims conflict with T.
M8 remains partial; M10/VAVD-M5/Flutter M12 remain incomplete. No installations or commits authorized.

## Active milestone: Session S (2026-11-04)

Persistent CMake generator/configuration/kit/target, real codemodel target/source/artifact discovery,
MSVC+Ninja Debug/Release/CTest, passive solution/project Explorer, native launch profiles and PE/PDB
validation extend the verified R workflow. No compatible installed native DAP or clangd was found;
real breakpoint/locals/semantic acceptance stays blocked, not simulated. See SESSION_S_FINAL_REPORT.md
and SESSION_S_ACCEPTANCE.md. SDK/device authorization plan: SESSION_S_INSTALLATION_PLAN.md.

R and earlier sections below are historical; M10/VAVD-M5/Flutter M12 remain incomplete.


## Active milestone: Session R (2026-11-04)

Existing-installation selection, scoped persistence/exact resolution, native C++/CMake real
compile/run, language project tools, nested Android modules and lifecycle/environment ownership
hardening are implemented. Final gates and remaining limitations are recorded in
`SESSION_R_FINAL_REPORT.md`; requirement-level evidence is in `SESSION_R_ACCEPTANCE.md`.

Real .NET SDK/native debugger/Android emulator/Flutter acceptance remains environment-blocked;
`SESSION_R_INSTALLATION_PLAN.md` records authorization prerequisites. No installations are authorized.
Older Q next-task suggestions are superseded by Session R. M10/VAVD-M5/Flutter M12 remain incomplete.


**Product:** SXCLAW Professional IDE & Mobile Platform. **Source:** Master PRD §23, reconciled
with the repository audit (`PRD_TRACEABILITY.md`). This is a living document; each milestone
records the actual state, not an intention.

Legend: **DONE** = evidence in this repo · **ACTIVE** = real code, named gaps · **BLOCKED** =
external input missing · **NOT STARTED**.

| PRD milestone | State | Real evidence | Next concrete task |
|---|---|---|---|
| **M0** Existing-product evidence and baseline | **DONE (2026-10-30)** | `PRD_TRACEABILITY.md`, `TEST_EVIDENCE.md`, module map in `SESSION_HANDOFF.md`; baseline 354 files / 4,629 tests / Playwright 64 | Keep this file current at every milestone |
| **M1** Secure platform foundation | **ACTIVE (strong)** | Typed IPC + zod, preload `safeParse`, trust gates, argv-only spawn, process-tree kill, encrypted secret store, checkpoints, redaction gate | Persisted operation journal for multi-file/SDK/extension transactions; unified permission-class store; Safe Mode toggle |
| **M2** Extension/editor architecture spike | **DONE (widened in sessions 20 and 23)** | Constrained Tier-1 host + TextMate + contribution registry + Session J Uri/read-only workspace.fs/output/Quick Pick/Input Box/sidebar webviews under ADR-017; E2E `extension-ui.spec.ts`, `tier1-host.spec.ts`, `extension-runtime.spec.ts`, `extension-runtime-perf.spec.ts`; API matrix `EXTENSION_COMPATIBILITY_MATRIX.md` | Webview panels, terminals, language/debug/task APIs, ESM, multi-root and cross-extension commands remain unsupported; every further API needs a fixture + ADR |
| **M3** Project system + first vertical slice | **ACTIVE (strong)** | 13 templates with standards + metadata (incl. Android Kotlin/Gradle); collision-proof create; project graph (Node/Cargo/Go/CMake/Maven/C# references, cycles, startup); resumable creation journal (migration 29) with Resume/Forget UI | Tree/cost preview; build-verification inside creation (currently structural); solution-level startup target selection |
| **M4** Toolchain/download platform | **ACTIVE** | Discovery/probe/composer, signed-catalog listing, install/cancel/retry, ownership rules | Resumable downloads with validators, update/rollback, repair scope, per-project pins UI |
| **M5** IDE core, language services, Git | **ACTIVE (strong)** | Real LSP (tsserver, Python), diagnostics, format, search, terminal, Git, `.editorconfig` indentation | LSP completion/rename/code-actions E2E; replace-with-conflict preview; named layouts |
| **M6** Unified build/debug/test/package | **ACTIVE (strong; Session N)** | Managed runner with scoped per-run budgets and **dependency graphs/background readiness/reviewed shell/problem matchers**; **Node/TS debugger: launch, launch.json, attach, conditional breakpoints, logpoints, restart, watch/console, detach-without-kill**; **Python debugpy including launch.json (real E2E)**; build DAG + workspace profiles + artifact discovery + signing foundation; **Test Explorer with run-all, live streaming, per-suite cancellation and genuine 1–4 parallel execution; real CTest case explorer with labels/exact selection/JUnit output** | .NET and C/C++ debugger POCs (each toolchain-blocked); Python attach, source maps / hit-count breakpoints / child-process debugging are NOT claimed |
| **M7** Broad language/template expansion | **ACTIVE** | Java/Go/Rust/PHP/Ruby/C++/web templates + task generation; language capability registry | Real execution per toolchain once installed; template certification receipts |
| **M8** C#/C++ professional workflows | **PARTIAL; CTest Explorer + .NET SDK/project readiness verified; .NET runtime/debugger and native debugger/clangd blocked** | Installed MSVC/Ninja Debug/Release/Run; bounded CMake File API/database/presets; real CTest case Explorer; **.NET global.json SDK resolution, runtime-vs-SDK readiness, richer solution metadata, restore-safe build/test planning and two-window SDK isolation** | Authorize official .NET SDK + NetCoreDbg to run real build/run/test/debug; separately authorize LLDB-DAP/clangd. No evaluated MSBuild graph is claimed. |
| **M9** Android build foundation | **ACTIVE — Session X infrastructure/readiness/ownership implemented and tested; real build BLOCKED (no JDK/SDK/verified Gradle)** | Canonical bounded Android project/module/source parser; Explorer and persisted scoped selection; independent JDK/SDK/ADB/emulator/image facts; versioned AGP/Gradle/JDK tuple; no-bootstrap distribution verification; typed managed actions and honest variants; fresh AGP artifact inspection; reserved immutable deployment/launch receipts; trust/owner/window isolation; passive `sdkmanager` plan/install remains separately consent-gated | Separately authorize/install the pinned JDK+SDK+CLI+Build/Platform Tools and verified Gradle distribution, then run genuine selected-module build/local-JVM test/APK/install/launch/logcat acceptance. No runtime success is claimed before that |
| **M10** Virtual Android Phone + device manager | **ACTIVE — M1–M4 implemented/tested; REAL ACCEPTANCE BLOCKED (no SDK/emulator)** | Real host diagnostics (WMI/systeminfo/KVM/HVF, accel-check, RAM/disk/GPU); AVD inventory/create/delete via avdmanager with approval, Pixel profiles, disk checks and registration verification; owned emulator lifecycle with ADB boot detection, crash states, restart, tree-kill and quit cleanup; PNG screenshots; Android-panel manager and merged device list; Flutter discovery/run session groundwork. Gated real journeys SKIPPED | Install JDK 17+, cmdline-tools, platform-tools, emulator + a Pixel-style image, accept licences, then run the gated VAVD journeys. M10 is not complete until they pass |
| **M11** Android debugging | **REQUIRES POC** | — | JDWP/DAP spike on the virtual phone from M10 |
| **M12** Flutter platform | **BLOCKED (no Flutter/Dart/emulator)** | Detection + tasks; documented `flutter run --machine` session with hot reload/hot restart/stop; **official `flutter debug-adapter` integrated as a stdio DAP adapter with device targeting, breakpoints, stepping, stack, scopes/variables, evaluate and lifecycle, plus Flutter Debug-panel mode; scripted real-child DAP protocol test through the production IdeService**; NOT verified on a real Flutter toolchain/emulator | Install Flutter + the managed emulator; run the gated Flutter debug journey (breakpoint → stack → variables → hot reload/restart → disconnect). M12 is not complete until that passes |
| **M13** Visual designers | **WEB SLICE DELIVERED; FRAMEWORK POCs BLOCKED** | Adapter registry, source-spanned HTML/CSS round-trip designer (tree/selection/inspector/toolbox/canvas/source-split/undo/save conflicts), per-window preview ownership, Designer panel; framework markers + blockers; feasibility doc | WinForms/WPF/Qt/Android require real design-time hosts/SDKs and licence decisions (no .NET SDK, Qt or Android toolchain here); no fake canvases |
| **M14** Extension production lifecycle | **ACTIVE (strong; Session J capability verified for the documented subset)** | Install/update/disable/uninstall; nine declared permissions; containers/tree/commands/menus/config/keybindings; output/prompt/webview capabilities; capability reports; five statuses; full fixture lifecycle + multi-host/host-failure E2E; API matrix | Rollback/version pinning UI, Safe Mode, webview panels, activation-failure fixture beyond the failure fixture |
| **M15** Agent project integration | **ACTIVE** | Agent tools, approvals, checkpoints, run ledger, local streaming E2E | File/hunk approval UI, bounded repair loop with real build evidence, rollback conflict tests |
| **M16** Performance/security/release | **NOT STARTED as certification** | Gates green; startup measured; redaction; packaging exists | Frozen benchmark profiles, soak, accessibility audit, clean-machine installer matrix |

## Ordering rules in force

1. No UI claim precedes the service path and a test (repo rule).
2. Toolchain-dependent milestones stay BLOCKED until the exact tool is installed; the app
   refuses by name instead of faking (M42–M43 work).
3. Extension API breadth (M2/M14) cannot outrun the isolation story; every new API gets a
   permission and a fixture.
4. Designers (M13) never block a truthful core release.
5. Mobile work (M9/M10/M12) is not claimed while no SDK/device exists on the host.
6. **The Virtual Android Phone (M10) is mandatory for M12.** Flutter is not complete until
   it installs, launches, hot reloads and debugs on the managed virtual device. It may not be
   deferred behind designers or the extension marketplace.
7. Milestone order for the current wave is fixed by dependency:
   test execution → Node/TS debugger → .NET debugger POC → C/C++ debugger POC →
   Android SDK/Java/Kotlin → Flutter + Virtual Android Phone → visual designers →
   extension ecosystem/toolchains → cross-workspace/performance → final release audit.
   Reorder only with a recorded technical reason.

## M10 — Virtual Android Phone (mandatory requirement)

The Master PRD §7.3 defines this as a genuine installable/runnable Android virtual device
managed by SXCLAW, not a simulated UI. The product requirement, VAVD-001…012, architecture
constraints, dependencies, acceptance tests VAVD-A1…A8 and milestones VAVD-M1…M5 live in the
Master PRD and are binding here.

Repository state (2026-11-01, session 17): **implemented through VAVD-M4 with M5 groundwork;
REAL EMULATOR ACCEPTANCE IS BLOCKED and nothing is marked complete.**

- **VAVD-M1 — done in code and tested.** `android-host.ts` probes real virtualization facts
  (Windows CIM + `systeminfo` fallback, Linux `/dev/kvm`, macOS `kern.hv_support`), the
  emulator's own `-accel-check`, RAM, free disk, GPU adapters and AVD home; `android-avd.ts`
  reads real on-disk AVD registrations and config, lists `avdmanager` AVDs/devices and builds
  system-image options with ABI compatibility and licence kind.
- **VAVD-M2 — done in code and tested.** Consent-gated creation through `avdmanager` with a
  re-validated installed image and real hardware profile, Pixel preference, disk pre-check,
  post-create registration verification, confirmed deletion that refuses a running AVD and
  never touches the system image, and real AVD disk accounting.
- **VAVD-M3 — done in code and tested.** `android-emulator.ts` owns the official emulator
  process (argv-only), allocates a free 5554–5682 port, detects boot via `adb get-state` +
  `sys.boot_completed=1`, reports starting/booting/running/stopping/stopped/crashed/failed,
  stops through `adb emu kill` with an owned tree-kill guarantee, restarts, kills owned
  processes on quit, and captures real PNG screenshots with a size cap.
- **VAVD-M4 — done in code and tested.** The Android panel exposes host diagnostics, AVD
  create/start/stop/restart/delete, screenshots, a device list that reuses ADB and marks the
  managed emulator serial, and the existing install/launch/logcat actions target the selected
  serial. Physical devices are unchanged.
- **VAVD-M5 — partial and NOT verified.** Flutter discovery (`flutter devices --machine`) and
  a managed `flutter run --machine` session with `app.restart` hot reload, `fullRestart` hot
  restart and `app.stop` are implemented against the documented protocol. No Dart VM debugger
  exists; the VM service URI is data only. No Flutter SDK exists here, so the real protocol has
  not been executed.

**Exact blocker for acceptance:** this host has no JDK, Android SDK, `avdmanager`, `adb`,
official `emulator`, system image, AVD or Flutter. The gated service/UI/compatibility journeys
skip with those reasons. `ready.virtualDevice` is false and no device row is invented. The
required user actions are in the session handoff; SXCLAW never downloads or licenses them.

The traceability row is `DEV-VAVD` in `PRD_TRACEABILITY.md`; the risks are RISK-08a…e,
RISK-AND-01…06 and RISK-VAVD-01…06.

Acceptance order once the toolchains exist (no code work remains for M1–M4):

1. Run `android-emulator.real.test.ts` with `SXCLAW_REAL_AVD=<name>` (real boot + screenshot + stop).
2. Run the gated `android.spec.ts` VAVD journey (create → boot → screenshot → stop → delete).
3. Only then run the gated Flutter journey (run → hot reload → hot restart → stop). VAVD-M5 and
   M12 remain incomplete until it passes; a Dart VM debugger is still unimplemented.

## Immediate next three tasks (highest value, dependency order)

1. **VAVD real acceptance** — provision the toolchain, then run
   `SXCLAW_REAL_AVD=<name> npx vitest run apps/desktop/src/main/android-emulator.real.test.ts`
   and the gated `android.spec.ts` VAVD journey. M10 is not complete until both pass; do not
   report a boot, screenshot or lifecycle as verified before then.
2. **Flutter on the managed phone (M12)** — with a Flutter SDK, run the gated Flutter journey
   (`flutter run`, hot reload, hot restart, stop). A Dart VM debugger still has to be
   implemented before VAVD-007/debug can be claimed.
3. **Run the provisioned debugger POCs** — with a .NET SDK + NetCoreDbg and a C/C++ compiler +
   CMake + lldb-dap/gdb, run `ide-service.real-dotnet.test.ts` and
   `ide-service.real-native.test.ts`; promote DOT-006/CPP-005 only if they pass.
4. **Flutter/Dart** — after Android tooling and the VAVD milestones; Flutter is not complete
   until it runs on the managed virtual device.

## Ultimate Adaptive IDE (new directive, 2026-11-01) — Phase B/C/D vertical slice

The user's newest directive supersedes the "next task" order: build a coherent professional IDE
with a design system, Smart Entry, adaptive workspaces, a project library, genuine VSIX UI, and
AI-native workflows. It does not relax the honesty rules or the VAVD/M10→M12 gate.

**Phase A — audit:** completed against the real Code shell, design tokens, activity/sidebar/
editor/bottom panels, project creation, extension host, toolchain and persistence. Baseline
screenshots captured in `.utim_tmp/shots/adaptive-baseline-*` (principal screens, min/short
windows). The largest gaps found were the generic landing, no workspace context in the title bar,
an always-full tool rail, no named layouts, no pins/project switcher, and no contributed extension
views.

**Phase B — design system/shell (delivered slice):** compact Smart Entry hierarchy, workspace
capability chips, project switcher, command-palette entry, named layout presets (Default, Coding,
Review, Android, Flutter, Focus), adaptive tool rail with a customization popover, cleaner
recents/pins, and responsive CSS at 1120/860 px. Panels remain the existing real services; no
decorative controls were added.

**Phase C — Smart Entry + adaptive layouts (delivered slice):** ten goal choices mapped to real
templates/actions; language/framework chips filtered per goal; Flutter goal → genuine Flutter
template; Continue opens the pinned/most recent real project; Work with AI switches to the Agent
workspace; Advanced workspaces open with every tool shown; `workspace-profile.ts` hides Android
management outside Android/Flutter; per-tool auto/show/hide overrides persist; a hidden current
tool falls back to Explorer.

**Phase D — project library + native multi-window projects (DELIVERED, session 22):** recents remain
DB-backed, pins persist, the title-bar switcher lists current/missing/open projects with filter,
reveal and open-in-new-window, and switching is refused while a tab is dirty. Real Electron
BrowserWindows now own independent project service bundles (tasks/build/test/debug/terminal/LSP,
AI, extensions), with sender-derived IPC scope, one-window-per-project policy, dirty
Save All/Discard/Cancel close, migration-32 `code_windows` restoration of windows/layouts/tabs, and
11 real multi-window acceptance journeys. Same-project concurrent editing is intentionally not
offered. See ADR-015.

**Phase E — templates/execution (partial):** new Flutter scaffold (pubspec, Material app, widget
test, analysis options, README/gitignore/editorconfig/metadata) is written and E2E-verified.
Flutter build/run/debug still requires a real SDK/device and remains gated.

**Phase F — VSIX contribution UI:** **superseded by Session 20 below (delivered for the documented subset).** The historical text follows. Contributed activity-bar icons/views/tree
data/menus/keybindings still do not render; the extension panel remains honest about what is
supported. This is the next highest-value IDE gap, but it needs manifest storage, host API and a
CSP/isolation design before any compatibility claim.

**Phase G/H:** AI context actions/diff approval delivered in session 21; the web designer vertical
slice and per-window preview ownership are delivered in session I. Framework designer POCs remain
blocked; E2E/perf/a11y polish continues with every slice.

**Next concrete task:** keep the web designer's constrained scope truthful while adding bounded,
high-value depth (multi-file design transactions or external stylesheet rules) only with real
source-span parsing and acceptance tests; run framework POCs only when their SDKs/licences exist.

## Phase F — Genuine VSIX contribution UI (DELIVERED, 2026-11-01, session 20)

**Delivered**

- Typed manifest registry for activity-bar containers, tree views, commands, three menu locations,
  configuration (boolean/string/number/integer/enum, window/resource), keybindings and
  `onView`/`onCommand` activation.
- One disposable host per extension; scoped `vscode` module (`require` allowlist), TreeDataProvider/
  TreeItem/EventEmitter/ThemeIcon/config/status APIs; async tree pull with expansion, refresh,
  stale-handle and error handling.
- Secure package icons (path/realpath/MIME/size confinement, data URLs), bounded tree payloads,
  serialized command arguments, per-request timeouts, 4-host LRU and crash isolation.
- SQLite migration 30 for declared settings with user/workspace overrides; typed IPC for assets,
  trees, config and per-extension commands/hosts; workspace-trust gate for `workspace-read`.
- Activity rail and sidebar surfaces: contributed icons, Auto/Show/Hide, pins, loading/empty/error/
  needs-permission/inactive states, ARIA tree keyboard navigation, context menus, title commands,
  palette discovery, safe keybindings, configuration editor, cleanup on disable/uninstall.
- Real fixture VSIX and a complete Playwright acceptance journey; compatibility matrix and ADR-013.

**Not delivered (not claimed)**

- Webviews, panel/secondary-sidebar containers, welcome content, view badges/drag-drop, terminal/
  output/quick-pick APIs, `Uri`/`WorkspaceEdit`/`workspace.fs`, language/debug/task APIs, ESM,
  multi-root, third-party extension corpus.
- Multi-host activation-failure/concurrency E2E (the manager supports multiple hosts; one fixture is
  exercised).
- Full VS Code compatibility is explicitly out of scope.

**Next (ordered)**

1. **Phase G — AI context/approval depth:** explain/refactor selection actions, per-file diff
   approval, project-aware context in the CODE AI dock.
2. **Phase D depth:** multi-window is delivered; next is recovery/UX depth (per-window preview ownership, crash telemetry, optional multi-project search).
3. **Extension value, bounded:** pick the smallest high-value API addition (read-only `Uri` +
   `workspace.fs`, quick-pick/input-box, output channel) behind a new ADR; add an activation-failure
   fixture and a two-host E2E; then update the compatibility matrix.
4. **Programme gates still blocked:** run the env-gated real .NET/C/C++/Android/VAVD/Flutter
   journeys when the toolchains exist. **M10/VAVD-M5/M12 remain incomplete** until a real Flutter
   app runs, hot reloads and debugs on an SXCLAW-managed official Android Emulator.

## Phase G — AI-native coding, context and reviewable multi-file edits (DELIVERED, 2026-11-01, session 21)

**Delivered**

- MAIN-side context engine: exact selection/active file/open tabs/mentions/project map/diagnostics/
  build output/test output/workspace search; sensitive-file exclusion; shared token-budget packer and
  `SecretRedactor`; stable disclosure fingerprint.
- Disclosure review in the AI dock for both chat and editor actions: exact blocks, path/range,
  tokens, redaction/truncation, excluded sources; Run disabled without a verified model.
- Nine editor AI actions wired to the verified provider path. Answer actions show grounded text;
  edit actions produce strict structured proposals; Ask seeds chat; no action auto-sends.
- Proposal engine hardening: `REPLACE_FILE`, per-file accept/reject, Accept/Reject All,
  `partially-applied`, persisted per-file status, dirty-buffer refusal, traversal/symlink refusal,
  atomic writes, rollback on mid-sequence failure, persisted undo with after-hash verification.
- Workspace isolation for chat sessions and proposals (migration 31), UI reset on project switch.
- Real build/test grounding: Explain Error on a captured failing build; approved tests run through
  TestRunService and show real output.
- 10-journey Playwright acceptance with a deterministic local OpenAI-compatible provider.
- Complete suite clean on the final build: **96 passed + 6 skipped (11.9m)**, after fixing a
  lost extension-tree refresh found by the first complete run (95/1/6).
- `AI_CAPABILITY_MATRIX.md` and ADR-014.

**Not delivered / remains**

- Live hosted-provider acceptance (no key/endpoint); the hosted adapters are implemented but not
  claimed live.
- Semantic repository retrieval/embeddings, AI dependency installation, auto-commit, automatic
  application without approval.
- Direct-action repair loops (the agent mode retains its bounded propose/verify/repair loop).
- The web designer slice and per-window preview ownership were delivered in session I; WinForms/WPF/
  Qt/Android designer POCs remain blocked.
- **M10/VAVD-M5/Flutter M12 remain incomplete** until a real Flutter app runs, hot reloads and
  debugs on an SXCLAW-managed official Android Emulator.

**Next (ordered)**

1. Session I depth: keep the web designer's source-preservation guarantees while adding only
   bounded features with real E2E evidence; consider optional cross-project search.
2. Framework designer POCs only if their SDKs/licences/hosts can run; otherwise continue UI/perf/
   accessibility polish.
3. Extension value: the smallest bounded API addition under a new ADR, with activation-failure and
   two-host E2E.
4. When the user provisions toolchains: run the gated .NET/native/Android/VAVD/Flutter journeys.

## Session H — professional multi-window IDE and crash-safe recovery (DELIVERED, 2026-11-02)

**Delivered**

- Real Electron `BrowserWindow` manager with stable window ids, focus policy, same-project focus
  instead of duplicates, `E-WINDOW-PROJECT-OPEN` on cross-window current-window switching, and
  actionable window list events.
- Sender-derived IPC authorization via AsyncLocalStorage; every workspace-sensitive lookup and
  service proxy resolves the calling window. Renderer-supplied window ids never authorize.
- Per-window service bundles: filesystem watcher, Git, terminal pool, task runner, build scheduler,
  test runner, LSP/DAP, formatter/linter, chat/context/patch/agent/AI and extension host. Shared
  services are explicit.
- Migration 32 `code_windows` with bounds/workspace/state; explicit close marks closed, quit leaves
  recoverable rows, startup restores surviving projects only and never relaunches tasks/terminals/
  debuggers. Layouts/tabs continue through per-workspace UI state.
- Project library additions: open-window list, filter, reveal location, open in new window, create
  project in new window, language/framework badge, live missing status and pinned/recents history.
- Dirty close and quit handshake: real dirty count, Save All/Discard/Cancel, per-file save failures
  keep the window open. Close reaps only that window's watchers/PTYs/LSP/DAP/tasks/extension hosts.
- Light-theme shell/editor mismatch fixed by making the premium shell tokens obey the light theme.
  Duplicate-patch review bug fixed: reviewing an existing proposal no longer persists a second row.
- `tests/e2e/multi-window.spec.ts` 11/11 and 409 files / 5,040 unit tests; ADR-015 and risk rows.

**Remaining**

- Same-project concurrent editing is expressly unsupported (focus/refusal policy).
- The Android emulator remains an app-wide shared resource; the stale shared-preview note is
  superseded by session I (each native window now owns its preview server and preview window).
- Live hosted AI, real Flutter/Android/.NET/native acceptance remain externally blocked.
- Per-window performance budgets across different hardware not certified.

## Session I — visual designer, source synchronization and per-window preview (DELIVERED, 2026-11-02)

**Delivered**

- Per-window `PreviewSession`: server, ephemeral loopback port, preview BrowserWindow and designer
  lease belong to the owning native window. Two windows preview independently; closing one stops
  only its own server/preview. Workspace switch/window dispose release resources. Preview crash
  diagnostics are redacted local JSONL records with the managed window id.
- Extensible adapter registry (`designer-adapters.ts`) behind a model-erased contract; format
  detection and adapter-derived document scanning. `web-html` is the only round-trip adapter.
- Source-spanned HTML/CSS designer: real hierarchy, visual selection, text/attribute/inline-style
  edits, component insertion, undo/redo, script-free CSP preview, source/design/split, viewports,
  zoom/fit, diagnostics, keyboard shortcuts and a polished adaptive Designer rail/panel.
- Revision + base-hash save with stale external-edit refusal and dirty-Monaco-buffer refusal; save
  reloads the clean editor file. Dirty designer state participates in native close/quitting Save All.
- Framework feasibility/architecture for WinForms, WPF, Qt and Android with measured blockers;
  detection never offers a document for an unsupported framework.
- Unit tests (`designer-html.test.ts`, `designer-adapters.test.ts`) and E2E:
  `designer.spec.ts` (5 journeys) and `preview-multi-window.spec.ts` (2 journeys, including a
  real crashed-preview renderer).
- Gates: typecheck 0; **411 files / 5,049 unit + 6 skipped**; build 0; redaction OK; **Playwright
  114 passed + 6 skipped (13.6m), CLEAN COMPLETE RUN**.

**Not delivered / remains**

- React/JSX/Vue/Svelte designers, external CSS rule editing, drag-and-drop layout, multi-file design
  transactions, browser-accurate rendering, live Monaco-cursor↔canvas synchronization.
- WinForms/WPF/Qt/Android designers are blocked on real hosts/SDKs and licence decisions; they are
  not claimed as implemented.
- Full visual regression/WCAG certification for the Designer surface.

## Session J — extension APIs, secure webviews and professional tooling (DELIVERED for the documented subset, 2026-11-02)

**Delivered**

- Uri subset + read-only `workspace.fs` with workspace trust, per-request realpath confinement,
  symlink/traversal refusal, 1 MB cap and truthful read-only write errors.
- Per-host output channels surfaced in the real Output bottom tab, with host/renderer caps
  (20 channels, 2,000 lines, 256 KB) and disposal on stop/workspace switch/window disposal.
- Real Quick Pick/Input Box modals over typed IPC, cancellation, multi-select, filtering and the
  extension's actual `validateInput` callback.
- Sidebar `WebviewViewProvider` runtime: tokenised loopback HTML, strict CSP, resource allowlist and
  realpath confinement, opaque-origin sandboxed iframe, validated two-way messages, size/rate
  bounds, external-navigation blocking, visibility/dispose lifecycle.
- Per-package capability reports (supported/unsupported APIs and limitations); five honest statuses.
- Three real-VSIX journeys and a measurement journey; Session F and Tier-1 regressions remain green.

**Remaining**

- No `createWebviewPanel`, terminal, language/debug/task API, ESM, multi-root, workspace edit,
  file watcher, cross-extension command or context retention.
- `vm` and the iframe are not hard OS boundaries; no OS-level sandbox claim.
- No cross-hardware performance certification or long soak.

**Gates:** typecheck 0; **413 files / 5,057 unit + 6 skipped**; build 0; redaction OK; **Playwright 118 passed + 6 skipped (13.2m), CLEAN COMPLETE RUN**.

## Session K — premium workbench, marketplace and AI interaction (PARTIAL, 2026-11-02)

**Completed and verified**

- Neutral graphitic design system across shell/Monaco/terminal/trust bar/rail/panels, with
  dark/light/system themes (system follows the media query live) and no decorative navy gradients.
- AI editor actions no longer open the AI dock, a diff or a second editor group. A collapsed AI dock
  shows a compact floating disclosure/result; proposals refresh the top-bar badge and open Changes
  only through Review Changes. Editor tab, cursor, scroll, selection and group count are asserted
  unchanged.
- Real Open VSX-compatible marketplace: paged/sorted/categorised search, real totals, virtualized
  result rows, registry icons, detail view with bounded/sanitized README/changelog/license,
  checksum/source/publisher-verification reporting, and staged manifest-level permission review
  before any install. Unsupported packages are refused during review. Install remains atomic and
  permission activation remains explicit.
- Contextual Project menu backed by the adaptive profile: real Node build (verified artifact),
  real test discovery/start-or-refusal, Debug/Android/Designer routing.
- Real screenshots under `.utim_tmp/shots/session-k/`; ADR-018 and `PROFESSIONAL_WORKBENCH_UX.md`.

**Gates:** typecheck 0; **413 files / 5,057 unit + 6 skipped**; build 0 (main 2,285.01 kB; entry
2,301.09 kB; Code 1,331.39 kB; preload 562.38 kB); redaction OK (108 files, 35,429,832 bytes);
calibration exit 0 but INSUFFICIENT-EVIDENCE (19/60); **Playwright 122 passed + 6 skipped (15.1m),
CLEAN COMPLETE RUN**. Two real verification findings were fixed at root cause: a React #185 unstable
marketplace selector on restart and a monochrome-syntax regression caught by the unchanged TextMate
journey.

**Not completed (explicit continuation)**

1. Extension authentication (`authentication.getSession/removeSession`, provider registration, PKCE,
   system-browser callback, extension-scoped secrets) and `ExtensionContext` global/workspace state.
   No fake login UI was added.
2. `.vscode/settings.json`, `tasks.json`, `launch.json` and recommendations compatibility. Session L
   added the bounded settings reader; tasks/launch remain unsupported.
3. Full language-workspace depth for C#/C++/Android/Flutter remains toolchain-blocked; the Project
   menu routes to existing panels and does not invent launches.
4. PERF-01/02 (large catalog, typing responsiveness under streaming/extension search) and a formal
   WCAG/visual-regression audit are not certified.
5. Marketplace **update** review/rollback was added in Session L; package signatures, update channels
   and version pinning are still absent.

**Next:** extension OAuth/secrets architecture under a new ADR with a deterministic local IdP
fixture, or the `.vscode` configuration layer; keep the P0/P1 acceptance tests green.

## Session L — inline AI editing, shared providers and Session K completion (PARTIAL, 2026-11-02)

**Completed and verified**

- Inline Monaco AI preview over MAIN's real before/after: red removed-line decorations, green
  read-only proposed-line view zones, file-level accept/reject, hunk navigation, stale invalidation,
  per-model cleanup and Explorer markers. No overlay/editor-group takeover.
- One provider/model registry for IDE Chat: every enabled provider and configured/discovered model,
  custom Base URL/local endpoints included; unverified entries disabled; two-provider E2E proves the
  selected endpoint receives the request.
- AI Chat presentation: grouped model selector, locality/capability/verification, live first-token
  and streaming status, neutral surfaces and reduced-motion-aware motion.
- Staged extension update/rollback: legacy one-click update refused; manifest/permission review;
  persisted recoverable copy; auto-restore on failure; explicit rollback UI/API.
- Bounded `.vscode/settings.json` JSONC reader applied to real Monaco options; unsupported keys are
  preserved and never executed.

**Gates:** typecheck 0; **415 files / 5,071 unit + 6 skipped**; build 0 (main 2,294.85 kB; entry
2,306.57 kB; Code 1,363.12 kB; preload 563.33 kB); redaction OK (108 files, 35,488,531 bytes);
calibration INSUFFICIENT-EVIDENCE (19/60); prd:coverage OK (115 groups/30 backlog);
**Playwright 125 passed + 6 skipped (14.1m), CLEAN COMPLETE RUN**.

**Not completed:** extension authentication/providers/PKCE/scoped secrets/state; `.vscode/tasks.json`
and `launch.json`; hunk-level apply; WCAG/visual-regression and scale/typing certification; package
signatures/update channels/pinning. **M10/VAVD-M5/Flutter M12 remain incomplete.**

**Next:** extension authentication/state with a local IdP fixture, then trust-gated tasks/launch and
P5 certification.

## Session M — extension state/auth, workspace tasks/launch and hunk-level AI (PARTIAL, 2026-11-03)

**Completed and verified**

- Extension `secrets` (existing encrypted store, per-extension reference, 64 KB cap, `onDidChange`,
  uninstall cleanup), `globalState` and `workspaceState` (JSON bounds, per-workspace isolation,
  restart persistence).
- `authentication` permission and one real local provider (`sxclaw.local`): consent, scopes,
  expiry, getSession/getAccounts/removeSession/onDidChangeSessions, opaque token in encrypted store,
  cross-extension isolation. No external account is invented.
- `.vscode/tasks.json` `type: "process"` subset through the managed task runner with trust,
  argv-only execution, cwd/env confinement, allowlisted variables and visible refusal notes.
- `.vscode/launch.json` Node launch subset with real `node-inspector`, current breakpoints and
  `preLaunchTask` through the managed runner; a failed pre-launch blocks the debugger.
- Hunk-level AI decisions: MAIN-computed ids/status, accept/reject current/all, one atomic
  decision-set write against the captured base, stale refusal, persistence; UI/unit/E2E.
- Fixed a contributed-language activation race: a model opened before activation now retags to the
  contributed language and the status strip updates.

**Gates:** typecheck 0; **421 files / 5,094 unit + 6 skipped**; build 0 (main 2,344.44 kB; entry
2,313.39 kB; Code 1,372.83 kB; preload 567.54 kB); redaction OK (108 files, 35,579,314 bytes);
calibration INSUFFICIENT-EVIDENCE (19/60); prd:coverage OK; Playwright **128 passed + 6 skipped
(14.4m), CLEAN COMPLETE RUN**.

**Not completed:** external OAuth/OIDC + PKCE/provider registration, cloud state sync, shell task
execution, task dependencies/background readiness, non-Node launch mappings/attach/env, incremental
rebased hunk application, typed chat file/tool activity and formal accessibility/performance
certification. **M10/VAVD-M5/Flutter M12 remain incomplete.**

**Next:** external identity-provider registration under a new threat model, task dependency
semantics, or P5 certification; preserve the local-provider boundaries.

## Session N (2026-11-03) — professional workflow and execution engine (PARTIAL)

**Delivered and verified.**

- Task graph on the existing managed runner: `dependsOn`, `dependsOrder: sequence`, parallel
  dependencies under the saved budget, one launch per id, missing/cycle refusal before execution,
  failure/stop propagation, cancellation and a six-run lifecycle soak.
- Background readiness: `$tsc-watch` or a literal `problemMatcher.background.endsPattern`, real
  readiness wait, death/timeout states, dependent refusal and graph cleanup.
- Reviewed shell tasks: trust + exact-command dialog (`aria-modal`, focus, Escape), Windows
  `cmd.exe /d /s /c` / POSIX `/bin/sh -c`, no argv concatenation; a real E2E proves nothing runs
  before approval.
- Bounded problem matchers (`$tsc`, `$tsc-watch`, `$gcc`, `$eslint-stylish`) feeding the shared
  Problems panel with path confinement and stale cleanup.
- Python `launch.json` → real debugpy (program/args/cwd/env/pythonPath/justMyCode/preLaunchTask);
  real breakpoint `app.py:5`, `answer=42`.
- Node attach to a validated loopback inspector; detach does not kill the external process.
- Contextual Project menu Run (current file or a real start task), Build, Tests and Debug launch.
- Grounded AI activity: chat model/context/request/complete/error; agent file/search/test/patch/
  verify rows from real tool calls. E2E asserts the exact context and completion rows.
- External OAuth specification + PKCE/state/issuer/redirect/discovery protocol fixtures.

**Not completed:** shell-task `args`/platform profiles, matcher regex/custom multi-line patterns,
Python attach, .NET/C++/Flutter launch.json mappings, source maps/runtimeExecutable, compounds,
registered external OAuth, WCAG/visual-regression certification and large/typing workloads.
**M10/VAVD-M5/Flutter M12 remain incomplete.**

**Next:** registered OAuth/OIDC with a real client (external input required), task dependency
semantics across included files, or formal accessibility/visual-regression certification.

## Session O (2026-11-03) — professional quality and execution reliability (PARTIAL)

**Delivered and verified.**

- Genuine Python debugpy attach to an external loopback target: direct DAP client, breakpoint,
  variable, continue, safe detach, duplicate and missing-listener refusals; real E2E.
- Task identity: stable UI data ids, exact-id-first reference resolution, ambiguity refusal,
  explicit `task:<id>` cross-source dependencies through the existing managed graph; real E2E.
- Probe-gated language readiness cards over environment/IDE/.NET/native/Android/Flutter probes;
  runtime-only is partial, missing SDKs are blocked, and the card is withheld while probing.
- Workbench/visual audit with 10 deterministic screenshots and a SHA-256 manifest; fixed the
  probe-race false “missing”, the AI session DTO validation failure, activity clipping and the
  toast overlay in the baseline.
- Keyboard/focus/reduced-motion journeys: command palette, AI composer focus, shell-dialog focus
  restoration, OS reduced-motion resolution.
- Bounded performance workload and JSON measurements; no running task leaked and the Electron
  process count stayed constant.

**Not completed:** registered external OAuth, full WCAG 2.2 AA audit, text-scaling/high-contrast
certification, perceptual visual-diff gate, marketplace/webview/multi-window baseline views, 100-run
soak/watcher/buffer series and large-catalog/typing benchmark. **M10/VAVD-M5/Flutter M12 remain
incomplete.**

## Session P (2026-11-03) — quality/performance remediation (PARTIAL)

**Delivered and verified.**

- Reproduced the 12.2 s repeated debugger launch and fixed it: no initial-stop wait when
  `stopOnEntry` is false and no breakpoint exists; second/third launches 562/563 ms; soak lock <4 s.
- Measured renderer-internal tab switching (7.3–7.9 ms median, 30 models) and removed a per-keystroke
  all-model content rescan (typing 558→487 ms; single-file 69.9 ms).
- Added a dependency-free perceptual visual gate (`scripts/visual-compare.mjs`), explicit approval
  workflow, diff images/report; 10/10 views passed and the baseline was approved with a reason.
- Added computed WCAG contrast checks; fixed muted dark/light tokens (3.96/4.36 → pass) and verified
  125%/150% text scaling without horizontal overflow.
- Added a bounded real soak (tasks/stops/project switches/debugger launches) with process/RSS data.

**Not completed:** Marketplace/webview/multi-window/Python/inline-AI baseline views, full WCAG 2.2 AA,
large-catalog and 30-tab typing benchmark, 100-run soak, external OAuth, arbitrary toolchain path
selection and real compiled/mobile toolchain acceptance. **M10/VAVD-M5/Flutter M12 incomplete.**

## Session Q (2026-11-03) — complete visual coverage, measured latency, catalog scale, soak and advanced accessibility (PARTIAL)

**Delivered and verified.**

- Expanded the approved visual gate from 10 to 23 views: Marketplace browse/detail/permission/
  installed/unsupported, extension tree/webview/configuration, Python debugger, two real windows,
  inline AI red/green and hunk decisions. The comparator scans PNGs, checks dimensions and RGB/alpha,
  writes diff images/report, and requires `--approve --reason`; 23/23 pass.
- Measured 30-model editing per key (keydown → first painted view line) and repeated it while a real
  deterministic AI provider streamed 100 chunks; batch duration is reported separately.
- Benchmarked a deterministic 5,000-record Open VSX-compatible fixture with virtualized rows,
  single-record search, load-more and scroll.
- Ran a real 100-cycle soak (30 tasks, 20 editor open/close, 20 project switches, 10 debugger,
  10 AI sessions, 10 edit/save) with a constant 5-process count, zero running tasks and zero live
  debug sessions.
- Added 200% scaling, forced-colors emulation and semantic role/name checks to the accessibility
  suite; contrast tokens from Session P remain green.
- Fixed two real defects: closing the last tab left Monaco attached to a detached container; and a
  load-induced Windows `EPERM` on the encrypted secret-store rename now has a bounded retry.
- Fixed a third real defect found by the first post-fix full suite: an LSP server killed immediately
  after LSP `exit` could target a recycled PID and terminate a new Node debuggee. Shutdown now waits
  for the child's own exit and kills only a still-live child.

**Not completed:** full WCAG 2.2 AA/screen-reader/non-text-contrast/text-spacing certification,
extension-host/webview/preview-server repeats in the soak, additional theme×viewport visual
combinations, a perceptual CI job, external OAuth and real compiled/mobile toolchain acceptance.
**M10/VAVD-M5/Flutter M12 incomplete.**

**Full Session Q context:** `docs/implementation/SESSION_Q_CONTEXT_TRANSFER.md`.
**Next-agent prompt:** `GPT6_ASTRA_PROMPT.md`.
