# PRD traceability matrix - SXCLAW Professional IDE & Mobile Platform

## Session AG addendum (2026-11-07)

Post-certification release rehearsal: AG chain 12/12 exits 0 re-certified the unchanged rc5 candidate.
ONNX license text RESOLVED from exact-version GitHub tag (closing a carried supply-chain gap). Release-
operations documentation published: cutover checklist, pilot plan, rollback plan, feedback template.
Verdict unchanged: Core RC CONDITIONAL GO, multi-language v1.0 NO-GO. Environment-blocked runtimes
unchanged (21 BLOCKED rows; nothing installed). Product source unchanged.

# PRD traceability matrix — SXCLAW Professional IDE & Mobile Platform

## Session AE addendum (2026-11-07)

Real-world acceptance through the packaged rc5 executable: **110-case matrix — 89 PASS / 21 BLOCKED /
0 FAIL** (`session-ae-evidence/acceptance-matrix.json`), each row layer-tagged. NEW recovery proof:
real renderer crash -> `renderer_auto_reload` (product-log evidence) and hard-termination relaunch
restoring workspace/tabs/bytes — both suites. Environment-blocked runtimes unchanged (21 BLOCKED
rows = the AC/AD blocked set; staged install plans pending user authorization; nothing installed).
AI approval/no-fallback, review-first extensions, multi-window ownership and crash recovery all
packaged-verified. Calibration gates remain EARNED (62 cases, PASS).

# PRD traceability matrix - SXCLAW Professional IDE & Mobile Platform

## Session AD addendum (2026-11-07)

Blocker burn-down with real evidence (`session-ad-evidence/acceptance-matrix.json`, 84 IDs:
53 PASS / 30 BLOCKED / 1 NOT TESTED / 0 FAIL):

- **AI coding -> build -> test cycle proven end-to-end**: new journey chains the inline Monaco
  red/green approval to a real MSVC/CMake rebuild, real executable run (output changes 42->43) and
  the product CTest service - in the source app and through the packaged rc5 executable. AD-AI-01..10
  all PASS; approval remains the only write boundary.
- **Verifier calibration gates EARNED** for the first time: corpus 19 -> 62 hand-labelled
  declared-oracle cases (43 new, half deliberately false, incl. invisible-window, disabled-element,
  cross-window UAC, unconfigured-HTTP and conjunction cases). Verdict PASS, precision 1.000,
  false-completion 0.00%. No thresholds changed.
- Environment-blocked runtimes unchanged and honest: C++ debug/clangd, .NET SDK/managed debug,
  Android, Flutter (staged install plan pending user authorization; refusal journeys re-passed).
- Security/isolation re-verified (AD-SEC-01..08, 10 PASS; device ownership NOT TESTED without a device).
- Performance/soak journeys re-passed; no regressions.

# PRD traceability matrix - SXCLAW Professional IDE & Mobile Platform

## Session AD addendum (2026-11-07)

Blocker burn-down with real evidence (`session-ad-evidence/acceptance-matrix.json`, 84 IDs:
53 PASS / 30 BLOCKED / 1 NOT TESTED / 0 FAIL):

- **AI coding -> build -> test cycle proven end-to-end**: new journey chains the inline Monaco
  red/green approval to a real MSVC/CMake rebuild, real executable run (output changes 42->43) and
  the product CTest service - in the source app and through the packaged rc5 executable. AD-AI-01..10
  all PASS; approval remains the only write boundary.
- **Verifier calibration gates EARNED** for the first time: corpus 19 -> 62 hand-labelled
  declared-oracle cases (43 new, half deliberately false, incl. invisible-window, disabled-element,
  cross-window UAC, unconfigured-HTTP and conjunction cases). Verdict PASS, precision 1.000,
  false-completion 0.00%. No thresholds changed.
- Environment-blocked runtimes unchanged and honest: C++ debug/clangd, .NET SDK/managed debug,
  Android, Flutter (staged install plan pending user authorization; refusal journeys re-passed).
- Security/isolation re-verified (AD-SEC-01..08, 10 PASS; device ownership NOT TESTED without a device).
- Performance/soak journeys re-passed; no regressions.

# PRD traceability matrix - SXCLAW Professional IDE & Mobile Platform

## Session AD addendum (2026-11-07)

Blocker burn-down with real evidence (`session-ad-evidence/acceptance-matrix.json`, 84 IDs:
53 PASS / 30 BLOCKED / 1 NOT TESTED / 0 FAIL):

- **AI coding -> build -> test cycle proven end-to-end**: new journey chains the inline Monaco
  red/green approval to a real MSVC/CMake rebuild, real executable run (output changes 42->43) and
  the product CTest service - in the source app and through the packaged rc5 executable. AD-AI-01..10
  all PASS; approval remains the only write boundary.
- **Verifier calibration gates EARNED** for the first time: corpus 19 -> 62 hand-labelled
  declared-oracle cases (43 new, half deliberately false, incl. invisible-window, disabled-element,
  cross-window UAC, unconfigured-HTTP and conjunction cases). Verdict PASS, precision 1.000,
  false-completion 0.00%. No thresholds changed.
- Environment-blocked runtimes unchanged and honest: C++ debug/clangd, .NET SDK/managed debug,
  Android, Flutter (staged install plan pending user authorization; refusal journeys re-passed).
- Security/isolation re-verified (AD-SEC-01..08, 10 PASS; device ownership NOT TESTED without a device).
- Performance/soak journeys re-passed; no regressions.

# PRD traceability matrix — SXCLAW Professional IDE & Mobile Platform

## Session AC addendum (2026-11-06)

Multi-language runtime acceptance, evidence-based (`session-ac-evidence/acceptance-matrix.json`,
70 IDs: 36 PASS / 33 BLOCKED / 1 NOT TESTED):

- **C++ build/run/CTest — REAL:** direct MSVC 14.44.35207 + CMake 3.31.6 fixture acceptance
  (Debug+Release builds, run output, CTest, PDB presence, controlled compile failure) plus 14/14
  packaged toolchain journeys through the rc5 executable. C++ debugging and clangd stay BLOCKED
  (no adapter/server; staged plan).
- **.NET — resolution correctness verified** (runtime-vs-SDK, `global.json`, per-window); build/test/
  managed-debug BLOCKED: runtime-only host, no SDK/adapter. **Android/Flutter — BLOCKED:** no JDK/SDK/
  adb/Gradle/emulator/Flutter; honest-refusal and window-ownership journeys re-passed.
- **Packaged app:** 90/90 tests including toolchain journeys; AC-PKG-01..10 PASS. AI approval, no-fallback
  routing and extension lifecycle re-verified in the packaged run (AC-AI/AC-EXT PASS).
- **Security:** cross-window refusal, stale-cleanup refusal, redaction, no unauthorized installs, no
  unapproved writes (AC-SEC-01..05 PASS). Device ownership NOT TESTED (no device exists).
- **Calibration:** corpus 19/60, INSUFFICIENT-EVIDENCE retained; real C++ runs recorded as future
  corpus candidates, not hand-labelled this session. Structure gate ≠ feature acceptance.

# PRD traceability matrix — SXCLAW Professional IDE & Mobile Platform

## Session AB addendum (2026-11-06)

AB-PKG/INST map to electron-builder.rc.yml, reproducible local build/audit/manifest scripts,
packaged-startup.ts and the separate packaged Playwright configuration. Actual executable and NSIS
artifact exist; installation/upgrade/uninstall remain blocked. AB-IDE/AI/EDIT/EXT/DEV/REL/UX/PERF map
to actual packaged journeys with source/build identity, not source Electron passes alone. The complete
100-ID acceptance matrix records each scope and any NOT TESTED/BLOCKED result separately.

Supply-chain inventory and actual ASAR secret scan are independent of application tests. ONNX license
text/current advisory/full native SBOM and signed-update/clean-machine evidence remain incomplete.
The final Session AB report and machine-readable matrix are authoritative; no PRD structure count is
feature acceptance. AA benchmark figures below were mislabelled (ms, not µs), and its IPC admission is
post-deserialization; see session-ab-evidence/baseline-corrections.md.

## Session AA addendum (2026-11-06)

Enterprise hardening maps onto the existing PRD quality/security/UX requirements rather than new
feature groups:

- **Unbounded renderer→main payload admission (P0)** — closes a main-process memory-exhaustion vector
  across all IPC channels: global `assertIpcPayload` backstop (32 MB / depth 24 / 100k nodes /
  functions+typed arrays rejected) runs before sender resolution and zod parsing
  (`ipc-payload.ts`, `ipc-payload.test.ts`, ADR-034). Measured cost 6.7–39.4 µs/request.
- **Extension host lifecycle (P1)** — deactivate → reactivate regression pins clean command/channel
  re-registration after dispose, the path update/rollback/uninstall depend on
  (`extension-sandbox.test.ts`).
- **AI stream shutdown integrity (P1)** — shutdown mid-stream ends `stopped`, persists the assistant
  row `interrupted: true`, no post-shutdown writes (`code-chat-service.test.ts`).
- **Security/performance/accessibility evidence** —
  `SESSION_AA_SECURITY_AUDIT.md`, `SESSION_AA_PERFORMANCE_REPORT.md`, `SESSION_AA_ACCESSIBILITY_REPORT.md`
  record audited boundaries, real extension-runtime timings, process-ownership cleanup and the 5/5
  focused accessibility journeys.

All Session Z AI/extension/marketplace guarantees are preserved and re-verified in the AA final gates.
Final exact counts/skips/hashes: `session-aa-evidence/final-gates.json`.

## Session Z addendum (2026-11-06)

Z-MKT-01..08 map to the existing Open VSX-compatible service/UI plus a bounded live open-vsx.org HTTP
read receipt (`session-z-evidence/live-openvsx-*`): search returned real `ms-python` entries and detail
reported version/metadata; publisher verification remains unavailable. Deterministic fixture tests
remain separate from live evidence. Z-MKT-05 is strengthened: publisher verification is never invented.

Z-VSIX-01..08 map to the existing staged install/update/rollback lifecycle plus one new boundary: a
search result can no longer bypass review. `installFromRegistry` refuses direct registry installs with
`E-EXT-REVIEW-REQUIRED`; only the sender-bound review token writes a package. Invalid/incompatible
manifests and unsupported APIs retain typed refusals.

Z-EXT-01..09 and Z-WIN-01..05 remain covered by the real VSIX/tree/command/webview/auth and
multi-window journeys. Z-AI-01..09 map to the shared provider registry, exact model dispatch,
unverified-model refusal, visible errors, stream cancellation and redaction; a new unit test proves no
silent fallback when the selected adapter fails. Z-EDIT-01..10 and Z-SEC-01..05 map to the existing
inline red/green, hunk approval, source hash/dirty/traversal guards and webview/process isolation;
no AI direct-write or extension privilege change was introduced.

Final exact counts/skips/hashes: `session-z-evidence/final-gates.json`.

## Session Y addendum (2026-11-05)

Y-GIT-01..04 are covered by the read-only recheck in `session-y-evidence/git-source-baseline.json`: unborn
HEAD, zero refs, zero tracked/staged entries, 32-byte index, no lock, current disk observation and all
1,466 Session X source/test hashes unchanged before Session Y changes. No gc/prune/clean/reset/reflog
expiry/staging/commit/push/backup occurred.

Y-PROJ-01..10 map to the new bounded `flutter-project.ts` model and `flutter-selection.ts`: Flutter
application/package/plugin and standalone Dart package/console projects are distinguished; pubspec
environment/dependencies, lockfile metadata, package-config roots, assets/fonts, `.metadata`,
analysis options, platform directories, source roots and entry candidates are bounded and canonical.
Malformed YAML/JSON and escaping/linked roots refuse safely; discovery runs no Pub/Flutter/Dart process.
The existing Development model exposes `dart` as a separate kind from `flutter`.

Y-SDK-01..09 map to the existing Flutter selection validation, `FlutterDiscoveryService`, per-target
readiness and the new `dart-language-server` registry entry. A filesystem-present `dart` executable is
not semantic readiness; no Dart/Flutter SDK exists on this host, so LSP/run/debug/hot reload remain
BLOCKED. Y-PUB-01..07 are represented in the dependency model, and `pub get` is a network-consent task;
no package resolution ran.

Y-RUN/DAP/HOT/TEST remain protocol/process-tested only. The existing managed `flutter run --machine`,
official `flutter debug-adapter`, hot reload/restart and Test Explorer rows are retained; launch now
requires a bounded Flutter application, resolved package-config roots, a declared entry point and the
exact live device (with ADB online for Android). VM-service data is loopback-only. Final accepted gates:
unit 5,801+6 skipped; Electron 172+8 skipped/0 failed; visual 23/23; redaction 4/4; calibration
INSUFFICIENT-EVIDENCE 19/60; PRD 115/30; 1,472-file source freeze. M10/VAVD-M5/M11 and Flutter M12 remain
incomplete. See `session-y-evidence/final-gates.json`.

## Session X addendum (2026-11-05)

X-GIT-01..05 map to the read-only unborn-HEAD/object/disk audit and separately authorized recovery plan
(`SESSION_X_GIT_RECOVERY.md`, `GIT_BASELINE_PROTECTION.md`, `session-x-evidence/git-disk-audit.json`).
No gc/prune/clean/reset/reflog expiry/staging/commit/backup occurred.

X-PROJ-01..07 map to `android-project.ts`/`android-metadata.test.ts`/`android-project.test.ts`, the
`AndroidProjectSummary` contract, `CodeProjectHierarchy.tsx`, `android-selection.ts` and
`session-x-android.spec.ts`. Literal app/library modules, conventional source/resource/asset/manifest and
test roots are navigable and workspace-scoped selection survives restart. Dynamic settings, convention
plugins, flavor combinations and custom source sets remain explicitly unresolved. Passive discovery
executes no Gradle, wrapper, Java or download.

X-SDK-01..07 map to `android-toolchain.ts` and the per-window Environment/Android probes. JDK, SDK root,
platform, Build Tools, Platform Tools/ADB, command-line tools, emulator and images are independent facts;
unknown/incompatible tuples block. No installation/license/PATH/virtualization change occurred.

X-GRADLE-01..07 map to `android-gradle.ts`, `android-build-session.ts`, `android-artifact.ts`,
`CodeTaskService.runAndroidToCompletion` and their tests. Execution requires trust, verified tuple and a
retained checksum-corresponding distribution; typed module/variant tasks route through the existing
managed queue/Stop/tree-kill path. X-GRADLE-05/06 runtime success remains **BLOCKED**.

X-ADB-01..03 map to `android-device.ts` and main trust/owner gates; no ADB is installed, so genuine
enumeration is **BLOCKED**. X-AVD-01..06 map to existing official-tool adapters plus Session X atomic
ownership/lifecycle corrections. AVD list creation/deletion and emulator boot/stop are protocol/process
tested, not real-tool accepted; real boot/deployment is **BLOCKED** and no phone mock is substituted.

X-TEST-01..03 distinguish static unit/instrumented source groups and route only the typed local JVM task;
instrumented execution is refused pending a verified device runner. X-DEBUG-01/02 remain **BLOCKED**:
no certified ART/JDWP adapter is advertised; Node, Python, native and Flutter debuggers are separate.

X-WIN-01..04 and X-REG-01..08 are covered by the complete Electron/regression gates and the real
two-window Android-A/Node-B journey. M10, VAVD-M5 and Flutter M12 remain incomplete. Exact final counts
and evidence: `SESSION_X_ACCEPTANCE.md`, `SESSION_X_FINAL_REPORT.md`,
`session-x-evidence/final-gates.json`.

## Session W addendum (2026-11-05)

W-SDK-01..05 map to selected-host probing, `global.json` lookup/roll-forward/prerelease resolution,
per-project requested-vs-selected SDK and two-window isolation. W-PROJ-01..06 map to bounded static
solution/project metadata, stable solution-scoped ids, package/framework/test-project declarations and
passive no-execution discovery. W-BUILD/W-RUN/W-TEST/W-DAP runtime acceptance remains **BLOCKED** because
this host has .NET runtime 9.0.7 but no SDK, MSBuild, NetCoreDbg or C# LSP. Build/Test never implicitly
restore; a warned explicit Restore action is the only restore path. Exact evidence:
`SESSION_W_ACCEPTANCE.md`, `DOTNET_SDK_RESOLUTION.md`, `SOLUTION_EXPLORER.md`,
`SESSION_W_INSTALLATION_APPROVAL.md`. No Visual Studio/MSBuild evaluated graph or .NET completion is
claimed. Repository audit/recovery plan: `GIT_BASELINE_PROTECTION.md`.

## Session V addendum (2026-11-05)

V-TEST-01..10 map to CTest JSON v1 discovery, exact test-number execution through the managed runner,
labels/disabled metadata, per-test JUnit output, rerun-failed, selected-test execution, managed
cancellation, stale-snapshot refusal and two-window state isolation. V-DBG-06 and V-LSP-05 remain
blocked: no compatible `lldb-dap`/GDB or `clangd` is installed. CPP-006 is promoted only for CTest and
artifact/test-result surfacing; CPP-005 remains runtime-blocked. Exact evidence:
`SESSION_V_ACCEPTANCE.md`, `CTEST_EXPLORER.md`, `session-v-evidence/`. CMake Debug/Release presets and
editor restoration remain Session U-verified. No native-breakpoint, clangd-semantic, .NET,
Android/emulator or Flutter capability is inferred.

## Session U addendum (2026-11-04)

U-PRESET-01..12 map to the bounded preset reader, real CMake/CTest execution, kit/cache verification,
per-workspace persistence, trustworthy refresh and untrusted-workspace refusal. U-CMAKE-01..08 are
backed by a real MSVC/Ninja Debug+Release preset test, actual stdout and CTest. U-EDIT-01..12 map to
30-tab/content/state restoration, pinned tabs, actionable missing-file Retry, stale-read cancellation,
dirty/external-conflict safety, measured active readiness and edit/save. U-AI/U-WIN/U-REG retain the
full Electron regression. Exact evidence: `SESSION_U_ACCEPTANCE.md`; final counts:
`SESSION_U_FINAL_REPORT.md`. Native debugger/clangd, .NET, Android and Flutter remain blocked and
M10/VAVD-M5/Flutter M12 are not promoted.

## Session T addendum (2026-11-04)

T-DBG-01..09 map to evidence levels, executable/transport probing, retained PE/PDB validation,
failed-build guards and disabled Debug controls. T-DBG-10 remains blocked: no installed native adapter.
T-LSP-01..06 map to exact bounded CMake compilation metadata, optional clangd selection, immutable
validated snapshots and owner-scoped LSP lifecycle. T-LSP-07 remains blocked: no genuine clangd semantics.
T-PROJ-01..08 map to passive hierarchy, stable nested state/selection/filter/scroll, deduped source
navigation and bounded large-tree rendering. T-CMAKE/T-WIN preserve real MSVC/Ninja Debug/Release/CTest
and native-window-A versus real Node-debugger-B isolation. T-REG is measured on the full final build.
Exact individual evidence and limitations: `SESSION_T_ACCEPTANCE.md`; final counts: `SESSION_T_FINAL_REPORT.md`.
This does not promote M8, M10, VAVD-M5, Flutter M12 or universal IDE compatibility to complete.

## Session S addendum (2026-11-04)

S-CMAKE/S-PROJ requirements map to persistent project preferences, real CMake File API targets,
Ninja Debug/Release/CTest and passive SLN/SLNX/project hierarchy. S-NDBG adds strict profile/PE/PDB
preflight, but NDBG-04..10 are BLOCKED because no appropriate native DAP is installed. S-WIN adds
native build versus live Node debugger close-isolation. Full details and limits: SESSION_S_ACCEPTANCE.md.
No debugger or .NET/mobile completion is inferred from metadata tests or a green app build.


## Session R addendum (2026-11-04)

Requirement-level R-ENV/R-CS/R-CPP/R-AND/R-FLT/R-WIN/R-REG evidence and limitations are in
`SESSION_R_ACCEPTANCE.md`. Toolchain selection uses the existing Environment/Settings/managed runner;
MSVC and CMake real compile/run are now verified. SDK/debugger/mobile acceptance remains explicitly
blocked where dependencies are absent. This addendum does not promote the entire Master PRD or old
section groups to complete. Final gate results belong to `SESSION_R_FINAL_REPORT.md`.


**Source:** `docs/SXCLAW_PROFESSIONAL_IDE_MOBILE_PLATFORM_MASTER_PRD.md` (v1.0, 30 Oct 2026).
**Audit date:** 2026-10-30. **Method:** every requirement family below was checked against the
repository code and the evidence named in the row. Statuses use the directive's vocabulary.

**Status values**

| Value | Meaning |
|---|---|
| **Verified Complete** | Implemented and proven by an automated test / E2E / real process evidence in this repo. |
| **Already Implemented — Verified** | Same as above; kept for requirements that predate this programme. |
| **Partially Implemented** | Real code exists; named operations or environments are not yet proven. |
| **Blocked by External Dependency** | The remaining work needs a toolchain, SDK, hardware, credential or service that is absent here. |
| **Requires User Configuration** | The code path exists but needs the user's key/account/authorisation. |
| **Requires Technical POC** | Feasibility is not established; a spike must run before implementation. |
| **Not Implemented** | No code exists. |
| **Broken** | Known defect; none is claimed below without a failing reproduction. |

**Baseline at audit:** typecheck 0; **376 files / 4,841 unit tests passed, 4 skipped**; build 0;
redaction OK (108 files); **Playwright 78 passed, 2 skipped**. Machine: Windows 10 x64, Node 24,
Python 3.12, git, **.NET 9.0.7 launcher/runtime but NO SDK**, **Visual Studio 2022 without the
C++ workload** (no `cl.exe`), Windows SDK 10.0.26100 headers/libs, no CMake/Make/Ninja; no
`netcoredbg`/`vsdbg`/`lldb-dap`/`gdb`, no C/C++ compiler, JDK, Go, Rust, Flutter/Dart, Android
SDK/adb/emulator.

---

## §7 Project system and creation lifecycle

| IDs | Requirement | Status | Implementation | Evidence / gap |
|---|---|---|---|---|
| PRJ-001 | Creation wizard (language, framework, name, location, template) | Partially Implemented (strong) | `CodeNewProjectDialog`, **14 built-in templates including Flutter**, Smart Entry goal/language launcher preselects the real template | E2E `new-project.spec.ts` + `adaptive-ide.spec.ts` (Flutter goal writes a real pubspec/Material app/widget test); still one dialog, no target/toolchain/licence review step |
| PRJ-002 | Name/path validation, preview, cost estimate | Partially Implemented | `createProject` rejects separators, `..`, reserved names; collision refusal | Unit tests; no cost/size estimate or tree preview |
| PRJ-003 | Reproducible pinned template + generator versions | Partially Implemented | Template ids frozen in code; `.sxclaw/project.json` records `template.version: 1` | No external generator registry; `dotnet new` uses the machine SDK (documented) |
| PRJ-004 | Staged creation, verify, commit | Partially Implemented | Files written with `wx`; dotnet path removes partial folder on failure; project opened only after | No verify-build stage inside creation |
| PRJ-005 | Never overwrite based on matching names | Verified Complete | Non-empty destination refused `E-CODE-NOT-EMPTY`; `wx` refuses per-file clobber | Unit test asserts a sentinel stays byte-identical; E2E refusal |
| PRJ-006 | Creation stages persisted and retryable | **Verified Complete (structural)** | Migration 29 `project_creations`; stages `planned→generating→written→verified→ready/failed`; `resumeProjectCreation` writes only MISSING files; landing shows Resume/Forget | Service tests (failure via an injected writer, user-edited README preserved, corrupt metadata refusal, forget keeps files) + `project-resume.spec.ts`. Build verification inside creation is still NOT performed (stated as structural only) |
| PRJ-007 | Import detection (.sln, CMake, package.json, pubspec, …) | Partially Implemented | `project-detection.ts` covers node/python/csharp/cpp/java/go/rust/php/ruby/android/flutter/web | Unit tests; no solution/`.slnx` graph model |
| PRJ-008 | Explicit project graph and reference edges | **Implemented (conservative subset)** | `packages/environment/src/project-graph.ts`: Node deps, Cargo path deps, Go require/replace, CMake `add_subdirectory`, Maven `<module>`, C# `ProjectReference`; reference cycles reported canonically; startup candidates from real entry points; graph exposed with detection and shown in the Languages panel | 7 unit tests (references, cycles, containment, startup, unreadable manifests) + `languages.spec.ts` graph journey |
| PRJ-009 | Portable `.sxclaw/workspace.json`, local state separated | **Implemented this session (portable part)** | `sxclawProjectMetadataSchema` + `.sxclaw/project.json` in every template | Template + service tests + E2E; no workspace-level graph file yet |
| PRJ-010 | Migration of schemas with preview/backup | Not Implemented | — | No prior schema exists to migrate |
| PRJ-011 | Reopen dirty buffers, tabs, breakpoints | Partially Implemented | Editor tabs/breakpoints persist per profile | Session-recovery E2E exists for crash; no project-graph restore |

## §8 Editor, language services, navigation, terminal, Git

| IDs | Requirement | Status | Implementation | Evidence / gap |
|---|---|---|---|---|
| EDT-001 | Tabs, splits, MRU, breadcrumbs, scroll state | Partially Implemented | `CodeEditorHost`, split panes, breadcrumbs, persisted tabs | Split/scroll E2E; no pinned/preview tabs |
| EDT-002 | Encoding/EOL, large-file mode, multi-cursor, folding, diff, indentation | Partially Implemented | Monaco capabilities; binary/oversize guards; diff view; **root `.editorconfig` applied per file** (subset: `[*]`, `[*.ext]`, braces, paths; `indent_style/size/tab_width`) | Large-file guard tested; editorconfig parser 7 tests + real Tab/save E2E; encoding conversion UI absent; per-directory cascade not implemented |
| EDT-003 | Canonical model by URI, conflict handling | Partially Implemented | One model per open tab; external-change detection | Conflict choices not implemented |
| EDT-004 | Save All partial failures, multi-file undo | Partially Implemented | Save path reports per-file failures | No multi-file transactional undo |
| EDT-005 | Physical vs solution vs symbol explorer | Partially Implemented | Explorer + outline/symbols view | No Solution Explorer tree |
| LANG-001 | Grammars/language config separate from semantic services | Verified Complete | Monaco + contributed languages + **TextMate grammars** | `textmate.spec.ts`, engine tests |
| LANG-002 | LSP init/capabilities/diagnostics/hover/definition/references/symbols | Verified Complete | `LspClient` + `IdeService` | Real tsserver + Python E2E; rename/actions/formatting via LSP partially wired |
| LANG-002 (completion) | `textDocument/completion` | **Verified Complete** | `ide:completion` through the session/cancel path; bounded normalizer (drops `additionalTextEdits`); Monaco provider with revision guard; capability-gated | 6 tests + real tsserver E2E |
| LANG-002 (signature/implementation/code actions) | Remaining LSP operations | Not Implemented | — | Next after completion/rename |
| LANG-003 | One authoritative provider per feature | Partially Implemented | Single server per language/root | No user override UI |
| LANG-004 | Project roots/flags/compile DB honored | Partially Implemented | Workspace root + per-file language; no compile-commands ingestion | `clangd` adapter exists without compile DB wiring |
| LANG-005 | Trust-gated language servers | Verified Complete | Servers launch only after trust | Trust tests + E2E |
| LANG-006 (rename) | Reviewed rename | **Verified Complete** | prepare/apply split; WorkspaceEdit normalization refuses file ops/outside paths/overlaps; base-hash check before ANY write; temp+rename with rollback + `E-RENAME-PARTIAL`; completeness gate; F2 preview dialog; dirty refusal | 10 tests + real tsserver E2E (cross-file, conflict, apply) |
| LANG-006 (format-on-save) | Format-on-save budget | Partially Implemented | Format Document action, deadline | No format-on-save toggle |
| NAV-001 | Command registry + palette | Verified Complete | Command palette E2E | — |
| NAV-002 | Workspace search, regex, replace preview | Partially Implemented | Real ripgrep/walker search with caps, cancel | Replace-with-revision conflict preview absent |
| NAV-003 | Problems/Output/Build/Debug/Test panels | Partially Implemented | Problems/output/tasks/debug console | No Build DAG panel or Test Explorer |
| NAV-004 | Tasks: plans, readiness, cancellation | Verified Complete | `CodeTaskService` + Tasks panel | Real process E2E (npm, run-file, cancel) |
| NAV-005 | Layout persistence/reset | Partially Implemented | Panel visibility/splits persist | No named layouts/zen mode |
| TERM-001 | Reuse audited PTY; tabs/split/search/resize | Verified Complete | xterm + node-pty | `terminal.spec.ts` |
| TERM-002 | Project env without global PATH changes | Verified Complete | Composed env per task/terminal | Env tests |
| TERM-003 | Tasks vs terminals distinct | Verified Complete | Separate services | E2E |
| TERM-004 | Close-window running-job review | Partially Implemented | Job shutdown on quit | No interactive close dialog |
| GIT-001 | Status/diff/stage/commit/branch/stash | Verified Complete | `CodeGitService` | Service tests + E2E git journeys |
| GIT-002 | URL validation, no credentials in files | Verified Complete | Clone validation, refused local paths | Tests |
| GIT-003 | Hooks/filters trust treatment | Partially Implemented | Trust gates on commands | No hook-specific disclosure |

## §10 .NET and C++

| IDs | Requirement | Status | Implementation | Evidence / gap |
|---|---|---|---|---|
| DOT-001 | SDK discovery, effective SDK/TFM | **Partially Implemented (resolution verified; execution blocked)** | Real host probes plus workspace-confined `global.json` lookup (version, supported rollForward, prerelease), per-project requested/selected SDK and build/run readiness; runtime-only is never SDK-ready | 12 SDK unit tests + real-app E2E + two-window isolation; no SDK installed so build remains blocked |
| DOT-002 | Solution/project model, references | **Partially Implemented (static metadata complete)** | Passive SLN/SLNX metadata with stable solution-scoped ids, project/framework/package references, project SDK, test-project marker and bounded source discovery; no evaluated MSBuild graph | 58 solution + 4 project-metadata tests, E2E tree; conditions/imports/targets unevaluated |
| DOT-003 | NuGet search/add/remove | Not Implemented | Restore-state safety only (assets/lock/config counts, no URLs/credentials) | Adding/removing packages not implemented; no feed contacted |
| DOT-004 | Build solution with configurations/RIDs | **Blocked by External Dependency; planning/safety verified** | Real managed `dotnet build`/`test`/`run` tasks now use `--no-restore`; build/test preflight SDK/global.json and assets; explicit warned Restore; configuration/framework arguments planned | No SDK. Real compile blocked; `csc` single-file route is separate |
| DOT-005 | Console/library/API/WinForms/WPF fixtures | Partially Implemented | `csharp-console` template via real `dotnet new`; `csharp-framework` via `csc` | `csc` build/run E2E verified; SDK path honestly fails here |
| DOT-006 | Managed debugger (licensed provider) | **Blocked by External Dependency (integration implemented; no real session)** | NetCoreDbg 3.2.0-1092 registry entry (MIT, DAP loopback TCP `--server --interpreter=vscode`), readiness, bounded artifacts/PDB, scoped launch, no-stop behavior, logpoint refusal; launch now preflights project `global.json` and restore assets | 25 unit tests + refusal/ownership E2E; real launch/breakpoint/stack/vars/step blocked: no SDK, no NetCoreDbg |
| DOT-007 | Publish profiles (FDD/SCD/single-file) | Blocked by External Dependency | — | Needs .NET SDK |
| DOT-008 | Restore/NuGet safety | **Partially Implemented (safety verified)** | Explicit restore action only; build/test refuse missing assets; workspace NuGet source counts without values; no automatic feed access | Unit/E2E static safety; no restore was run on this host |
| CPP-001 | Compiler kit model | **Verified Complete (MSVC)** | Real installed-toolchain selection and `--version` probes for cl/gcc/g++/clang/clang++, cmake/ninja/ctest; scoped MSVC environment; per-workspace/project kit persistence | MSVC 19.44 x64 verified by real compile/build. GCC/Clang kits remain unverified because those compilers are absent |
| CPP-002 | CMake configure/build/test presets | **Verified Complete (supported subset)** | Real CMake/CTest `--preset` execution, schema 1–6 bounded reader, cache/kit/config verification, resolved build directory for File API/compile DB | Session U real Debug+Release preset test and Session V CTest E2E; Session V acceptance |
| CPP-003 | Target-scoped flags and effective command | Partially Implemented | Preset target lists and actual CMake target artifacts are shown/validated; arbitrary flag editing is not exposed | No free-form flag editor; unsupported preset fields remain outside the verified subset |
| CPP-004 | MSVC/Clang/GCC + vcxproj import | Partially Implemented | Real MSVC x64 toolchain + CMake/Ninja; passive SLN/SLNX/VCXProj hierarchy | MSVC verified; Clang/GCC not installed; no full vcxproj build import |
| CPP-005 | Symbol-correct native debugger | **Blocked by External Dependency (integration implemented; no real session)** | LLDB-DAP + GDB 14+ profiles, identity/initialize probes, CMake project discovery, executable/PDB/DWARF preflight with missing/ambiguous/stale refusal, scoped launch context | Static/unit/transport tests pass; no `lldb-dap`/GDB on the machine, so breakpoint/stack/locals/step remain unverified. See `SESSION_V_TOOLCHAIN_APPROVAL.md` |
| CPP-006 | CTest and artifact outputs | **Verified Complete (CTest cases + artifacts)** | Real CTest JSON discovery, labels/disabled/source metadata, exact test-number execution, JUnit per-test output, rerun-failed, selected runs, managed cancellation, two-window isolation; CMake target artifacts already surfaced | `session-v-ctest.spec.ts` (3 real E2E), 15 CTest unit tests, `CTEST_EXPLORER.md`; CTest 3.31.6 + MSVC/Ninja. Per-test live streaming while CTest buffers stdout is not claimed |
| CPP-007 | vcpkg/Conan | Not Implemented | — | — |

## §11 Designers

| IDs | Requirement | Status | Implementation | Evidence / gap |
|---|---|---|---|---|
| DES-001..005 | Designer subsystem (toolbox/tree/props/canvas/undo/transactions/host) | **Implemented for web HTML/CSS; framework candidates blocked** | Adapter registry (`designer-adapters.ts`), source-spanned HTML model, component hierarchy/selection, property inspector, toolbox insertion, script-free CSP preview, source/design/split, undo/redo, revisioned save with stale/dirty refusal, per-window host lifecycle; adaptive Designer rail/panel | `designer-html.test.ts` + `designer-adapters.test.ts` (9), `designer.spec.ts` (5 journeys: real edits/save/reopen, conflict+dirty refusal, malformed read-only, two-window isolation, native close Save All), `preview-multi-window.spec.ts`; screenshots `.utim_tmp/shots/session-i/`; ADR-016. Limited subset: no React/JSX, external CSS rule editor, drag-and-drop or pixel-faithful browser rendering |
| DES-WF-001..006 | WinForms constrained round-trip | **Blocked (detected, not implemented)** | Real marker detection (`*.Designer.cs`/`*.resx`) produces a named blocker; feasibility/architecture in `DESIGNER_FRAMEWORK.md` | No .NET SDK (`dotnet --list-sdks` empty) and no supported standalone design-time host; no code, preview or source writer claimed |
| DES-WPF-001..004 | WPF source/preview | **Blocked (detected, not implemented)** | Real `*.xaml` detection + blocker; feasibility/architecture in `DESIGNER_FRAMEWORK.md` | No .NET SDK and no sandboxed XAML rendering host; XAML loading is code execution if unrestricted; preview-only plan requires a real STA host |
| DES-QT-001..004 | Qt external Designer integration | **Blocked by External Dependency** | Real `*.ui` detection + blocker; feasibility/licensing record in `DESIGNER_FRAMEWORK.md` | No Qt/PySide runtime; no LGPL/GPL/commercial licence decision; Designer remains an external-tool integration |

## §12 Android

| IDs | Requirement | Status | Implementation | Evidence / gap |
|---|---|---|---|---|
| AND-001..006 | Compatible set, wrapper, Gradle model, variants, resources | **Implemented — verified; real SDK blocked** | `android-toolchain.ts` (JDK/SDK/Gradle/Kotlin/adb/emulator probes, SDK layout, licences indicator, AVD listing); `android-project.ts` (Gradle Kotlin/Groovy model, buildTypes/productFlavors → variants, manifest launcher, wrapper, APK resolution); `android-sdk.ts` (official `sdkmanager --list`, server-side plan, install only with `approved: true`, one at a time, cancellable, never accepts a licence); Android Kotlin/Gradle project template; sidebar Android panel | 10 toolchain + 15 project + 10 SDK + 5 contract tests; a real host probe asserts every reported path exists and readiness is the AND of real prerequisites. Real build/install blocked: this host has no JDK, Android SDK or Gradle; a real `sdkmanager --list` cannot run here |
| AND-007..013 | Kotlin/Java assistance, manifest/resources, lifecycle | **Partially Implemented — blocked** | Existing Monaco/Tree-sitter syntax + Java/Kotlin LSP registry (server not installed); manifest/resource files created and parsed; no Android classpath/API completion, no lifecycle-aware editor actions | LSP coverage is Java/Kotlin editing only; `androidx`/SDK classpaths and JDWP are absent. Not claimed |
| AND-014..020 | Build/run/test/APK/AAB/signing | **Infrastructure implemented — real acceptance blocked** | Variant build tasks generated only from a REAL Gradle wrapper; build spawns `gradlew assemble<Variant>` in a TRUSTED workspace with composed `JAVA_HOME`/`ANDROID_HOME`, 15-minute timeout, bounded output, structured Kotlin/javac/resource/Gradle diagnostics and APK resolution; `adb devices -l`/`install -r`/`am start`/`logcat -d -t` with validated serial/package/activity; AAB/signing remain unimplemented | Unit + real fake-adb/sdkmanager processes; refusal E2E asserts the panel parses the project, lists `freeDebug`/`freeRelease`, disables Build without a wrapper and shows typed device/SDK failures. Gated real journey SKIPPED: no JDK/SDK/adb/wrapper/device. No AAB or signing claim |
| AND-DBG-001..005 | ART/JDWP debugging | Requires Technical POC | — | High-risk adapter + device required |
| DEV-001..021 | AVD/SDK/ADB device lifecycle | **Partially Implemented — AVD lifecycle blocked** | Real SDK/ADB discovery, SDK component install with consent, physical-device discovery/install/launch/logcat; no AVD create/start/stop and no emulator boot | No SDK/adb/emulator/hardware here; the panel reports the missing prerequisites and never claims a device was created or booted |
| DEV-VAVD-001..012 | **Virtual Android Phone — mandatory genuine AVD** (Pixel-style profile, SDK/ADB/emulator integration, create/start/stop/restart/remove, Flutter hot reload/debug, logcat/screenshot/status, Run/Debug device selection, prerequisite diagnosis, licensing/storage review, physical devices preserved) | **M1–M4 implemented/tested; Flutter run + official Dart DAP debugging implemented; REAL EMULATOR ACCEPTANCE BLOCKED** | `android-host.ts` (real Windows CIM/systeminfo, Linux KVM, macOS HVF, emulator `-accel-check`, RAM/disk/GPU/AVD-home diagnostics); `android-avd.ts` (real AVD registration/config, `avdmanager` list/create/delete with approval+confirmation, installed-image/profile re-validation, Pixel preference, disk accounting, delete refuses running, system image untouched); `android-emulator.ts` (official emulator argv-only, free port, ADB boot detection, start/stop/restart/crash/timeout states, tree kill, quit cleanup, real PNG screenshot); manager + 14 IPC channels + Android panel, merged physical/virtual device list; `flutter.ts` machine-protocol run/hot reload/hot restart/stop; `flutter-debug.ts` official `flutter debug-adapter` launch config (device `-d`, target, cwd) with DAP breakpoints/step/stack/vars/evaluate and custom hot reload/restart; Debug-panel Flutter mode with live project/device selection; SDK plan exposes real free disk, licence files and the sdkmanager download-size limitation | 46 focused tests: host 11 (incl. real host probe), AVD 7 + real avdmanager child, emulator 12 + real child tree, manager 1, Flutter machine protocol 7, contracts 3, Flutter DAP config 3 + scripted DAP child through the production IdeService. Playwright refusal journeys pass and invent no device/Dart adapter. Gated REAL emulator + Flutter debug journeys SKIPPED: no JDK/SDK/avdmanager/adb/emulator/image/AVD/Flutter. **Do not mark M10/M12 complete** | Master PRD §7.3 (requirements, architecture, VAVD-A1…A8, VAVD-M1…M5). Host has a detected Hyper-V hypervisor but no official emulator, so `-accel-check` cannot verify acceleration. Mandatory gate for FLT-005..010 |

## §13 Flutter

| IDs | Requirement | Status | Implementation | Evidence / gap |
|---|---|---|---|---|
| FLT-005..010 | Hot reload/restart, Dart debug, DevTools, packaging, devices | **Implemented — NOT verified; real Flutter/emulator acceptance BLOCKED** | `flutter.ts` (`flutter devices --machine`, managed `flutter run --machine` with `app.restart` hot reload, `fullRestart` hot restart, `app.stop`, VM-service events); **Dart VM debugging through Flutter's official `flutter debug-adapter`** registered as a stdio DAP adapter, launched with `program`/`cwd`/`toolArgs: ['-d', <serial>]`; the existing Debug panel drives breakpoints, stepping, call stack, scopes/variables, evaluate and lifecycle, plus the adapter's `hotReload`/`hotRestart` custom requests. Device must be one of Flutter's live devices (managed emulator or physical) | Parser/session tests 7 + scripted-child DAP protocol test through the production IdeService (launch config, breakpoint, frame, variables, evaluate, hot reload/restart, disconnect) + Flutter-mode refusal Playwright. **No real Flutter SDK/emulator here**, so the gated E2E is SKIPPED. Dart VM debugging is IMPLEMENTED but NOT verified; Do not claim it works | Master PRD §7.3 / FLT-005..010; completion requires the real managed-emulator journey (§7.3, DEV-VAVD) |
| FLT-001..004 | SDK discovery, generator, pub, analyzer | Blocked by External Dependency | `pubspec.yaml` detection + tasks | No Flutter/Dart SDK; the new discovery is code-ready but unexecuted |

## §14 Emulator/devices — see DEV/DEV-VAVD rows above; **code implemented, real acceptance Blocked by External Dependency** (SDK, virtualization verification, images, USB). Real host diagnostics, consent-gated SDK install, genuine AVD create/delete, an owned emulator lifecycle, screenshots, physical-device ADB operations and the merged device list now exist and are tested. No official emulator/AVD exists on this host, so no boot is claimed. The Virtual Android Phone is a mandatory deliverable, not an optional one.

## §15 Extension ecosystem

| IDs | Requirement | Status | Implementation | Evidence / gap |
|---|---|---|---|---|
| EXT-001..004 | Open VSX default, no Marketplace, architecture decision | Verified Complete (policy) | Open VSX client; Marketplace never called; ADR-002 recorded | Tests |
| EXT-005..006 | Compatibility classification/inspection | **Implemented for the documented subset (session 23)** | Five explicit statuses, per-kind audit, full API matrix, and a per-package capability report (supported APIs, unsupported APIs, limitations); activity-bar containers, tree views and sidebar webviews render from installed packages | No full VS Code API surface; see `EXTENSION_COMPATIBILITY_MATRIX.md` |
| EXT-007..011 | Discover/install/lifecycle/rollback | **Implemented for the documented subset (session 24)** | Paged Open VSX-compatible catalog with real metadata/detail/README; staged archive review of manifest permissions/contributions before install; single-use token and atomic install; enable/disable/uninstall/update | `extension-marketplace.spec.ts`, `extension-service.test.ts`; live open-vsx.org not verified; no rollback/version pinning UI; publisher authenticity not verified |
| EXT-012..015 | Host isolation, permissions, webviews, perf | **Implemented for the documented subset (session 23)** | Tier-1 host per extension in a separate process; grants for commands/notifications/status/views/configuration/workspace-read/output/ui/webviews; real Uri + read-only workspace.fs; bounded Output channels; Quick Pick/Input Box with real validation; isolated sidebar webviews with tokenised loopback HTML/CSP/sandboxed iframe/resource confinement/message limits; per-window ownership | `extension-runtime-sandbox.test.ts`, `extension-webview.test.ts`, `extension-runtime.spec.ts` (3), `extension-runtime-perf.spec.ts`; documented `vm`/iframe limits; **no webview panels, terminals, language/debug/task APIs, ESM or multi-root** |

## §16 Toolchains

| IDs | Requirement | Status | Implementation | Evidence / gap |
|---|---|---|---|---|
| SDK-001..004 | Discovery/inventory/resolution/env composition | Verified Complete (core) | discovery + probe + composer + managed store | Tests + Environment E2E |
| SDK-005..011 | Consent, download integrity, resume, update, uninstall, health | Partially Implemented | Signed catalog listing + install + probes; owner artifacts required | No catalog artifacts here; external installs protected |

## §17 Build/run/debug/test/package

| IDs | Requirement | Status | Implementation | Evidence / gap |
|---|---|---|---|---|
| PKG-003/004 (signing) | Signing capability + approval foundation | **Partially Implemented** | `signing.ts`: real tool probes only (signtool/apksigner/codesign by platform), no configured-name inference; format detection; main-process artifact identity (workspace confinement, no symlinks, regular file, size/mtime/SHA-256); credential REFERENCES only, resolved in main, missing blocks; pure state machine (`signed` requires recorded verification); explicit per-artifact approval; no production signer (refuses `E-SIGN-PROVIDER-NOT-IMPLEMENTED` rather than pretending) | 12 tests incl. approval/credential/traversal/junction/changed-artifact/secret-leak. NOT implemented: actual signing process, real signature verification, certificate provisioning (final config phase), env-refs UI |
| PKG-001 (discovery) | Provider-aware artifacts | **Partially Implemented** | `artifact-discovery.ts`: declared roots per provider/config, workspace-confined lstat/realpath, symlinks never followed, regular files only, expected/discovered/stale/missing/inaccessible with size/mtime; Build panel "Find artifacts" + Reveal (main-process confinement, no execution) | 7 real-filesystem tests + E2E. NOT yet: signing, stale-vs-run metadata persistence, non-Node provider E2E |
| BLD-001/002 (profile env UI) | Env-reference editor | **Verified Complete** | Build panel add/remove NAME → secret-reference with client validation, existence status from main (values resolved and discarded), persistence per workspace; missing reference refuses the whole build before spawn; values never in renderer state/IPC/logs/history | 5 tests + existing real-process env test and redaction gate |
| BLD-001/002 (profiles) | Workspace build profiles | **Partially Implemented** | `build-profile.ts`: validated Debug/Release, per-project extra argv tokens, provider-supported targets, env REFERENCES resolved from the secret store at launch, stored per workspace in settings; applied through explicit `CodeTaskOverrides` (argv array + merged env), never a shell string; resolved values scrubbed from captured output | 4 validation/persistence tests + real-process argv/env test. NOT yet: env-refs editor UI (API supports it), per-profile named presets, target for Node/web |
| BLD-001..009 | Dependency-aware build DAG | **Verified Complete (orchestration)** | `build-scheduler.ts`: dependency order, cycle refusal with nothing executed, missing-dep blocking, failure propagation, independent branches, cancellation via the runner signal, per-node state/exit/output, one build at a time; `build-plan.ts` maps graph nodes to REAL tasks (Debug/Release variants for Rust/.NET/CMake); Build bottom tab with per-node output, history, cycle explanation and output-location navigation | 9 scheduler + 4 plan + 3 location tests; `build-dag.spec.ts` with real npm builds and a cycle. NOT yet: project-specific argv/env/target profiles (task argv is fixed), artifact/signing model, incremental DAG cache |
| RUN-001..004 | Launch profiles, readiness, ports, restart | Partially Implemented | Run current file + tasks; per-window static preview server (ADR-016) | No compound readiness model |
| DBG-001..007 | DAP client, breakpoints, variables, lifecycle | Verified Complete (Node/Python) | First-party Node CDP adapter + debugpy; typed attach/evaluate/set-breakpoints IPC | `debug.spec.ts` E2E; other languages unsupported |
| DBG-001..007 (Node expansion) | Attach, conditional breakpoints, logpoints, restart, evaluate/watch/console | **Verified Complete (Node/TS)** | Launch and **attach** (port or full loopback `ws://`; target must identify as `node.js/<version>`; detach never kills); line, **conditional** and **logpoint** breakpoints — conditions/logpoint expressions compiled by V8 before binding, logpoints are side-effecting conditions that never pause and never edit source; **Restart** re-launches a managed session with the same config and removes the old row; evaluate in frame/global powers watch expressions and the Debug Console; per-frame scopes (Local/Closure/Global) are selectable; bounded output (300 lines), CDP timeouts, 16-session cap, terminal-state guard | 14 real-process integration tests (`ide-service.real-node-debugger.test.ts`: true/false/throwing/invalid conditions, non-pausing interpolation, live breakpoint edit, attach + detach survival, non-Node refusal, duplicate attach, restart + restart race, evaluation, TypeScript type stripping) + 5 Playwright journeys + 28 unit tests for logpoint parsing, endpoint validation and DAP wire payloads. NOT: source maps, hit-count breakpoints, child-process debugging, exception filters |
| TST-002 (parallel) | Configurable bounded test concurrency | **Verified Complete** | Persisted 1–4 policy (default 2) in settings, clamped in main, exposed in Test panel; each run snapshots its limit (policy changes affect new runs only); TestRunService builds a per-run scheduler with that cap, preserving ready-queue dependency ordering, failure propagation, per-suite cancel and Cancel All; **each run takes a scoped TaskConcurrencyLease, so policy 1–4 is genuine managed-process concurrency while the saved task budget (2) is never modified and ordinary/build launches stay capped by it**; the lease is released in `finally` on success, failure, cancellation and exception; UI shows policy, active/queued counts and the run limit | 2 policy tests + 10 scheduler/lease-budget tests + 4 real-process lease tests (limits 1–4 exact overlap, fifth waits, restoration after success/failure/cancel, build cap unchanged) + real-process E2E with five suites proving overlap 1/2/3/4 and a waiting suite. No remaining budget limitation |
| TST-002 (live/cancel) | Live streaming + individual cancellation | **Verified Complete (suite level)** | BuildScheduler extended with an output hook and scoped `cancelTask` (per-node controllers, duplicate cancel refused, run-level cancel preserved); managed runner streams chunks; redaction applied per chunk and to final output; live progress from complete lines only with dedupe and bounded buffer; Test panel streams output, shows live counts and per-suite Cancel; overall cancelled when a suite is cancelled | 6 live-progress + 15 orchestrator tests; real E2E: live output before completion, cancel one suite, other passes. Limitation: running test name is null because supported reporters only emit on completion; task-runner concurrency serialises some suites (queue), so independence is proven at the scheduler/queue level |
| TST-002 (run-all) | Workspace test orchestration | **Verified Complete (suite level)** | `test-orchestrator.ts` reuses the build scheduler: deterministic plan from discovered suites + project graph (unsupported/skipped explicit, missing-suite dependencies block), per-suite pending/queued/running/passed/failed/blocked/cancelled/skipped/unsupported, one run at a time, cancellation reaches every owned task, real exit/duration/output, counts only when parsed, bounded redacted history; UI Run All/Cancel All/selected suite/progress/output/history | 13 unit tests + real two-suite E2E. NOT yet: per-case incremental progress during a suite, Debug Test (unsupported per matrix), long-run history browsing |
| TST-001..004 | Test Explorer with states | **Partially Implemented (C++ cases complete)** | New bottom **Tests** tab: suites discovered from detected projects + the REAL task list (`discoverTestSuites`), real files listed, run via the existing managed task runner, real state/output shown; no runner → explicit note; no files → explicit note; **C++ projects additionally use the real CTest case explorer** | 5 discovery tests + `test-explorer.spec.ts`; per-case parsing (TAP / Node spec / pytest) with counts/details, and a suite shown FAILED when parsed cases contradict exit 0. C++ CTest: 15 unit tests + 3 real E2E (`session-v-ctest.spec.ts`). NOT yet: debug-test, coverage, native adapter |
| TST-005 (CTest) | Real CTest discovery/execution | **Verified Complete** | CTest JSON v1 case identities, labels/disabled/source, exact `-I` execution through managed runner, per-test JUnit output, rerun-failed, selected runs, cancellation, stale/config mismatch refusal, per-window isolation; legacy suite row retained when explorer unavailable | 15 unit tests + real MSVC/Ninja/Ctest E2E; `CTEST_EXPLORER.md`. Limitation: CTest pipe buffering prevents guaranteed per-test live lines; 1,000-test/project bound |
| PKG-001..005 | Artifacts, signing, verification | Not Implemented | Build outputs only | No signing broker |

## §18 AI-assisted development

| IDs | Requirement | Status | Implementation | Evidence / gap |
|---|---|---|---|---|
| AI-001..004 | Tools, multi-file diffs, revision checks, rollback | Partially Implemented | Agent tools + checkpoints + patches | No hunk-level approval UI |
| AI-005..009 | Command plans, bounded loops, redaction, injection resistance | Partially Implemented | Approval gateway, redaction, safe errors, local provider chain | Prompt-injection fixtures absent |
| AI-010..013 | Designer model edits, dependency changes, cancel | Partially Implemented | Cancellation + evidence summaries | No designer |

## §19 UX and accessibility

| IDs | Requirement | Status | Implementation | Evidence / gap |
|---|---|---|---|---|
| UX-01 | Project dashboard with recents/missing tools | **Implemented (adaptive slice)** | Smart Entry launcher (10 goals + filtered language/framework chips), real recents with live missing badges, **pinned projects persisted locally**, project switcher in the title bar with current/missing state, and safe switching that refuses while tabs are dirty | `adaptive-ide.spec.ts` (pins survive reload, Continue uses pinned project, dirty switch refusal) + project-library unit tests; no missing-toolchain list in the launcher yet |
| UX-02 | Multi-step wizard | Partially Implemented | Single dialog | See PRJ-001 |
| UX-03..09 | Editor/settings/designer/debugger/build/tests/extensions screens | Partially Implemented (strong) | Existing split editor groups, settings, debugger, build/test panels; named layout presets + adaptive tool rail; **real Designer tab with tree/inspector/toolbox/canvas, source/design/split, viewports, zoom and diagnostics**; contributed extension views, isolated webviews, real Output channels and prompt dialogs | `designer.spec.ts` (5), `preview-multi-window.spec.ts`, `adaptive-ide.spec.ts`, `extension-ui.spec.ts`, `extension-runtime.spec.ts` (3); no formal visual regression/WCAG audit |
| UX-10..12 | Toolchains/Device Manager/mobile preview | Partially Implemented (toolchains), Not Implemented (device/preview) | Languages & Toolchains panel | No device manager |
| UX-13 | AI review surface | Partially Implemented | Agent transcript + run ledger | No per-file approval |
| UX-14 | Settings/diagnostics | Verified Complete | Settings dialog + diagnostics | E2E |
| UX-A01..A04 | Keyboard, contrast, scaling, screen reader | Partially Implemented | Focus rings, keyboard journeys, min-window tests | No formal WCAG audit/screen-reader runs |

## §20 Security, trust, recovery

| IDs | Requirement | Status | Implementation | Evidence / gap |
|---|---|---|---|---|
| SEC-001 | Restricted mode default for imported projects | Verified Complete | Trust bar + gates | E2E |
| SEC-002 | Separate permission classes | Partially Implemented | Trust + extension permissions + command approvals | No unified grant store for all classes |
| SEC-003 | IPC sender/schema/path validation | Verified Complete | zod + preload safeParse + channel security tests | Tests |
| SEC-004 | argv-only execution, Windows shim handling | Verified Complete | `spawn` argv, shim resolver | Tests + E2E |
| SEC-005 | Truthful sandbox disclosure | Verified Complete (documentation) | Tier-1 host docs/plan state the limit | — |
| SEC-006 | Path canonicalisation, zip-slip prevention | Verified Complete | Confinement + CRC zip reader | Tests |
| SEC-007 | OS secure storage | Verified Complete | Encrypted file secret store | Tests |
| SEC-008 | Integrity/checksums, revocation | Partially Implemented | sha256 when provided; signed catalog | No revocation feed |
| SEC-009..013 | Extension/designer/signing/device/audit policies | Partially Implemented | Extension permissions; no signing/device/audit implementations | — |
| REC-001..005 | Transaction journal, unsaved recovery, checkpoints | Partially Implemented | Checkpoint store, crash recovery, retention | Recovery E2E for editor; no journal for SDK/extensions |

## §21 Performance

| IDs | Requirement | Status | Evidence / gap |
|---|---|---|---|
| PERF-001 | Cold ≤4 s, warm ≤2 s | Partially Verified | Measured warm ~904 ms in this environment (harness evidence); cold ~0.94–1.09 s. Not a 30-run frozen-budget certification |
| PERF-002 | Typing ≤50 ms, palette ≤150 ms, open ≤300 ms | Partially Verified | Startup/typing instrumentation exists; no frozen 30-run p95 report |
| PERF-003 | Empty workspace ≤700 MiB | Not Measured | Diagnostics exist; no budget claim |
| PERF-004 | 100k-file discovery/search targets | Not Measured | Search caps tested at 50k matches |
| PERF-005..014 | Idle CPU, log caps, concurrency, installer, soak | Partially Implemented | Log/output caps and lazy services exist; no soak receipts |

## §24 Acceptance scenarios (summary)

| IDs | Status | Note |
|---|---|---|
| AC-01, AC-02 | Partially Verified | Template create + collision/sentinel tests (new this session); no build-verification inside creation |
| AC-04 | Partially Verified | Reopen workspace/tabs; native window records restore project windows (Session H); no solution graph |
| AC-06..AC-11 | Partially Verified | Editor recovery, LSP, formatter, search, terminal, git journeys exist |
| AC-12..AC-15 | Partially Verified | SDK discovery/compose; install integrity needs artifacts |
| AC-16..AC-22 | Partially Verified | Build cancellation/exit codes verified; no DAG, debug crash harness, test explorer or package signing |
| AC-23..AC-24 | Blocked by External Dependency | No .NET SDK / C++ toolchain |
| AC-25..AC-27 | Partially Verified (web); Blocked (framework designers) | HTML/CSS designer journeys verified in `designer.spec.ts`; WinForms/WPF/Qt/Android remain blockers |
| AC-28..AC-39 | Partially Verified / Blocked by External Dependency | Android toolchain/SDK/Gradle/ADB infrastructure + refusal E2E verified; real build/install/emulator/Flutter blocked |
| AC-40..AC-41 | Partially Verified | Extension lifecycle + Tier-1 grant/host E2E |
| AC-42..AC-44 | Partially Verified | Agent streaming/stop/ledger; no multi-file approval or repair loop receipts |
| AC-45 | Partially Verified | IPC/path/secret denial tests |
| AC-46..AC-48 | Not Executed / Partially | Accessibility audit, PERF soak, upgrade/uninstall matrix |

## §25 Gates

| Gate | Status |
|---|---|
| G0 Repository reality | **Passed this session** — baseline + module map recorded in `TEST_EVIDENCE.md` / `SESSION_HANDOFF.md` |
| G1 Platform safety | Partially — typed IPC, process ownership, secrets, file conflicts verified; transaction journal absent |
| G2 Real project | Partially — template file manifests + real create/run for Node/Python/C#; build-verification inside creation absent |
| G3 Tooling truth | Passed for implemented surfaces (capability registry refuses overclaims) |
| G4 Mobile reality | **Blocked** — no emulator/device |
| G5 Designer reality | **Passed for the web HTML/CSS slice; framework designers blocked** — real source edits/save/reopen/undo/conflict + two-window preview isolation; WinForms/WPF/Qt/Android have named SDK/licence blockers and no fake canvas |
| G6 Supply chain/legal | Partially — provenance fields, owner artifact requirements; no licence review record |
| G7 Nonfunctional | Partially — redaction/gates pass; no frozen perf/accessibility certification |
| G8 Existing-product continuity | Passed — full suite green, Agent/Computer/Meetings/auth untouched |
| G9 Operational support | Partially — known-limits docs updated; no Safe Mode UI |

---

## Ultimate Adaptive IDE directive (pasted 2026-11-01) — Phase B/C/D slice

| Area | Status | Implemented evidence | Open gap |
|---|---|---|---|
| Professional design system / shell | **Delivered for the workbench** | Neutral graphite design tokens shared by shell, Monaco, terminal, sidebars, panels, dialogs and the trust/status chrome; dark/light/system themes; compact Smart Entry; project switcher; named layouts; adaptive rail; contexts | No formal WCAG/visual-regression certification; legacy app-wide cosmetic overrides may remain outside the workbench |
| Extensions Marketplace | **Delivered (bounded)** | Real paged search/sort/categories, virtualized rows, registry icons, detail metadata, sanitized README/changelog/license, source/checksum/trust reporting, staged permission review/install, staged update and rollback | Live public registry not tested offline; no publisher verification invented; no signature chain/update channel/version pinning |
| AI default editor behavior | **Delivered** | AI proposals show real inline red/green changes in the active Monaco editor plus a compact action/result; never auto-open Changes, a diff group or the AI dock; explicit Review Changes; editor tab/cursor/scroll/selection/groups preserved in E2E | Hunk-level approval not implemented; create/delete previews remain file-level |
| `.vscode` configuration compatibility | **Partial (settings only)** | `.vscode/settings.json` JSONC reader applies a bounded editor subset to real Monaco (`vscode-config.spec.ts`); unsupported keys preserved and nothing is executed | `.vscode/tasks.json`, `launch.json` and recommendations remain unsupported |
| Smart IDE entry | **Implemented for real flows** | 10 goal choices; goal→real template filtering (14 templates incl. Flutter); open/continue/AI/advanced wired to production actions; recents, missing badges, pins; Default IDE shortcut | No multi-step target/toolchain/licence review; Quick Code is a real starter project (not an untitled buffer); launcher missing a toolchain-gap list |
| Adaptive workspaces | **Implemented (capability-driven)** | `workspace-profile.ts` derives activity/bottom tools from REAL detected projects; Android hidden for non-Android/Flutter; per-tool auto/show/hide overrides persist; hidden current tab falls back safely | Bottom Tools/Tests/Build follow project-kind capabilities, not per-manifest scripts; extension relevance and per-language command routing are not yet capability-driven |
| Multi-project library | **Implemented (single active workspace)** | DB recents + missing state; locally persisted pins; title-bar switcher; safe switching refuses while tabs are dirty; per-workspace tabs/layout persist and restore | Native multi-window projects delivered in Session H (one window per project; same-project concurrency refused); no recents status columns for toolchain readiness |
| Templates / execution | **Partially complete** | New genuine Flutter template (pubspec, Material app, widget test, analysis options, standards); existing build/run/debug routers preserved | No Flutter SDK here, so creation is verified but build/run/debug remains gated; no compile-verification inside creation |
| Genuine VSIX contribution UI | **Delivered and verified for the supported subset (session 20)** | Real fixture VSIX: activity-bar container + secure icon, async tree, tree-item/context/palette commands, view/title refresh, keybinding, declared settings with user/workspace overrides, project switching, disable/re-enable/uninstall | Webviews, panel containers, terminals, language/debug/task APIs and most real-world APIs remain unsupported |
| AI integration | **Existing, project-aware foundation** | Code AI dock/agent/patch review exist; Smart Entry "Work with AI" navigates to the real Agent workspace | Explain/refactor selection actions and per-file diff approval are not added in this slice |
| Designer foundation | **Implemented web vertical slice (Session I)** | Adapter registry; real source-spanned HTML model; hierarchy/selection; text/attribute/inline-style/insert edits; script-free CSP preview; source/design/split; viewports/zoom; undo/redo; revision/hash save with stale/dirty refusal; per-window lifecycle; Designer rail/panel | React/JSX and external CSS rules are not supported; WinForms/WPF/Qt/Android remain detection blockers |

---

## Honest summary

- **Verified Complete / Already Implemented — Verified:** the core editing/LSP/terminal/Git/task/
  environment/extension-declarative/Tier-1/TextMate/security surface (details above), plus the
  Smart Entry/adaptive-tool/layout-preset/project-pin slice with E2E evidence.
- **Partially Implemented:** project system depth, LSP breadth, search replace, layout, extension
  contributed UI, AI context/diff approval, permissions, packaging, performance certification.
- **Blocked by External Dependency:** every compiled-language execution path (no toolchains),
  Android/Flutter/emulator/device real acceptance, .NET solution/NuGet/publish, Qt.
- **Requires Technical POC:** WinForms/WPF/Qt/Android designers, Flutter hot reload,
  managed .NET debugger, extension API breadth beyond the Session J matrix.
- **Not Implemented:** solution graph, NuGet client, webview panels, terminals,
  extension OAuth/authentication, extension secrets/globalState, `.vscode` settings/tasks/launch
  compatibility, signing provider/broker, SDK download resume with validators
  (owner artifacts absent). Genuine VSIX activity-bar/tree containers are now delivered for the
  documented subset (session 20).

No requirement above is marked complete because a button or screen exists. Each "verified"
row names executable evidence; each blocked row names the external input that is missing.

---

## MEGA SESSION F — genuine VSIX contribution UI (2026-11-01, session 20)

This section supersedes the "Phase F not implemented" notes above **only for the supported subset**.
The authoritative API/semantics table is `EXTENSION_COMPATIBILITY_MATRIX.md`.

| Area | Status | Evidence | Remaining gap |
|---|---|---|---|
| Activity-bar containers + icons from installed/enabled VSIX | **Verified** | Manifest registry; package icon served as a data URL; fixture E2E asserts the rail button and `data:image/svg+xml` source; Auto/Show/Hide and pins | Only `activitybar`; light/dark picks one image; no theme colors |
| Sidebar view containers + persisted tabs | **Verified** | `views` render inside the contributed container; per-workspace `sidebarTab` persisted; disable/uninstall removes the rail entry and view | No panel/secondary-sidebar locations; no welcome content |
| Tree View API (`registerTreeDataProvider`, `createTreeView`, `TreeItem`, states, events) | **Verified for the scoped subset** | Async roots/children, expand/collapse, icons, labels/descriptions/tooltips, context values, selection, refresh, disposal; E2E expands and refreshes with expansion preserved | `reveal`/title/description/message are partial; no `getParent`, drag/drop, badges, decorations, checkboxes |
| Commands from tree items, context menus, palette | **Verified** | Tree-item click, right-click menu item, palette command; host message evidence | Menu locations limited to `view/title`, `view/item/context`, `commandPalette`; group order is manifest order |
| Safe keybindings | **Verified** | `Ctrl+Alt+R` works while the view is active; exact modifiers; reserved IDE chords/dangling/duplicate bindings filtered | CODE-focused only; no OS-global or modal chords |
| Declared configuration with defaults + user/workspace overrides | **Verified** | Boolean/enum/string changed in the UI; provider output changes; per-workspace isolation across project switch; invalid key/type/range refused; persisted in SQLite | No array/object; no language-specific overrides; `inspect` partial; no `update` |
| Activation events | **Implemented (partial)** | `onView:` activates on view open; `onCommand:`; derived when absent; fixture uses both | `*`/`onStartupFinished`/`workspaceContains` audited, never run |
| Permission/trust/process isolation | **Strengthened and verified** | `views`/`configuration` permissions; per-extension utility process (max 4, LRU); no inherited secrets; revoke stops host; `workspace-read` requires trust at launch and per read; start/stop serialized; workspace change stops hosts before the renderer sees the root | `vm` is not a hard OS boundary; OS-level sandbox is future work |
| Manifest/asset/IPC hardening | **Implemented and tested** | Bounds, namespace, icon confinement/realpath/MIME/256 KB, node caps, JSON-only args, timeouts, typed schemas in main/preload | SVG/theme color edge cases; no antivirus/signature verification of packages |
| Compatibility classifications + documentation | **Implemented** | Verified / partial / installed-unsupported / disabled / activation-failed with live host failure; matrix enumerates APIs and gaps | Classification is per declared subset, not VS Code compatibility |
| Adaptive integration | **Implemented** | Containers respect Auto/Show/Hide; pinned ordering; commands stay discoverable; compatible extensions are not hidden by language; state persists per workspace/restart | No per-manifest bottom-panel contributions |
| Webview/terminal/language/debug/task contributions | **Unsupported (audited)** | Registry records unsupported kinds; UI says so | A future ADR is required to widen |
| Multi-host concurrency | **Implemented and verified (session 24)** | One process per extension + bounded LRU; two extension hosts run simultaneously in the failure/isolation journey; one host killed by a synchronous overrun leaves the other and the IDE alive; denied permission and unsupported-API states are exercised | No two-host test that opens two contributed views at the same instant; no dedicated activation-timeout fixture |
| Real third-party extension compatibility | **Not claimed** | Fixture is a permitted in-repo package; matrix lists missing APIs | External extension corpus/telemetry absent |

### Acceptance scenario mapping

- **AC-40/AC-41** (extension lifecycle / Tier-1 grant): now additionally verified end-to-end for a
  contributed activity-bar icon, sidebar tree, commands, menus, palette, keybinding, configuration,
  project switch, disable/re-enable and uninstall. The prior "partial" note is superseded for this
  subset by `tests/e2e/extension-ui.spec.ts`.
- **Phase F** of the Ultimate Adaptive IDE directive is **delivered for the documented subset**, not
  "full VS Code compatibility".

---

## Session G — professional AI-native coding, context and safe multi-file editing (2026-11-01)

This section records the AI coding vertical slice. The authoritative capability table is
`AI_CAPABILITY_MATRIX.md`; the decision is ADR-014.

| Area | Status | Evidence | Remaining gap |
|---|---|---|---|
| Context awareness (selection, active file, tabs, project, diagnostics, build, tests, search, mentions) | **Implemented and verified** | MAIN collects from real workspace/LSP/build/test services; sensitive files excluded; shared packer enforces token budget and redaction; 10-journey E2E + 10 service tests | No embeddings/semantic index; git diff is not auto-attached |
| Context disclosure before send | **Implemented and verified** | Review panel lists exact blocks, paths/ranges, tokens, redacted/truncated and excluded sources; a fingerprint refuses a changed bundle; chat and editor actions both use it | User cannot edit individual block content in place (remove chips and retry) |
| Editor actions (Explain, Fix, Refactor, Tests, Optimize, Document, Ask, Explain Error, Fix Build) | **Implemented and verified** | Real selection/range, provider call through the verified BYOK path, answer/proposal states; no-provider refusal; inline menu + `Ctrl+I` | Refactor/Tests/Optimize/Document share the proposal pipeline but only Fix and Explain have dedicated E2E journeys; custom instruction still uses the agent seed path |
| Structured multi-file proposals | **Implemented and verified** | Strict JSON contract → CREATE/REPLACE/DELETE ops; real multi-file diff; per-file accept/reject; Accept/Reject All; `partially-applied`; persistent per-file status across restart | No automatic application; no auto-commit; no binary/AI-generated assets |
| Conflict and safety | **Implemented and verified** | Base sha256, dirty-buffer refusal, traversal/absolute refusal, symlink/junction component refusal, 2 MB read cap, 4 MB undo-backup cap | No OS-level sandbox for the AI runtime; conflict UX requires reopening the proposal |
| Atomic writes, rollback and undo | **Implemented and verified** | Temp-file + rename writes, pre-write snapshots, rollback on mid-sequence failure, persisted undo backups with after-hash verification; unit tests | Undo is per proposal, not a global file-history timeline |
| Workspace isolation | **Implemented and verified** | Migration 31 adds `workspace_path` to patches and chat sessions; list/get/apply/reject/delete refuse another workspace; UI resets context on switch | Delivered in Session H (one window per project); same-project concurrent editing remains refused |
| Real provider integration | **Verified for a deterministic local OpenAI-compatible provider; hosted live call BLOCKED** | Provider creation/verification/streaming through the production adapter; no live credential in this environment | OpenAI/Anthropic/Gemini/Ollama live acceptance needs the user's key/endpoint |
| Real build/test grounding | **Implemented and verified** | Explain Error on a genuinely failing build; approved test run shows real TestRunService output | No automatic repair loop in direct-action mode (agent mode retains its bounded loop) |
| AI capability reporting | **Implemented** | `AI_CAPABILITY_MATRIX.md` with verified/partial/unsupported/blocked rows | — |

### Acceptance scenarios (Session G)

1. Select code → Explain → actual selection reaches the provider — verified.
2. Faulty code → Fix → diff → approve → disk content verified.
3. Multi-file proposal → accept one / reject the other — verified.
4. File modified after proposal → stale proposal refuses safely.
5. Traversal and symlink escape refused; dirty buffer blocks approval.
6. Project switch → conversation/context/proposal isolation verified.
7. Genuine build error explained from captured diagnostics — verified.
8. Approved tests run with real process output — verified.
9. No provider → honest refusal, no fabricated answer — verified.
10. Restart → partially-applied proposal and per-file decisions recovered — verified.

The final complete Playwright run is **96 passed + 6 skipped (11.9m), exit 0**, including the 10
Session G journeys and the VSIX contribution journey. The first complete run was 95/1/6 and exposed
a lost extension-tree refresh (a newer configuration refresh was coalesced into an older in-flight
load); it is fixed and covered by `extension-tree-store.test.ts`.

### Not claimed

- Full autonomous multi-file editing without review; AI never applies a patch by itself.
- Live hosted provider behaviour or token/cost accounting beyond what the adapter reports.
- OS-level isolation of the AI runtime; the existing Electron process/secret-store model applies.
- Repository-wide semantic retrieval, AI dependency installation, or cross-workspace context.
- **M10/VAVD-M5/Flutter M12 remain incomplete**; no SDK/emulator/Flutter exists on this host.

## Session H — native multi-window projects and recovery (2026-11-02)

Decision: ADR-015. Acceptance: `tests/e2e/multi-window.spec.ts`.

| Area | Status | Evidence | Remaining gap |
|---|---|---|---|
| Native windows and project identity | **Implemented and verified** | `windows.openNew/focus/list`, one BrowserWindow per project, realpath duplicate focusing, `E-WINDOW-PROJECT-OPEN` for a cross-window current-window switch | One project per window by policy; concurrent same-project editing not offered |
| Sender-derived IPC authorization | **Implemented and verified** | one handler wrapper + AsyncLocalStorage scope; renderer ids never authorize; close request ids bound to sender | OS sandboxing is not claimed |
| Independent workspace UI | **Implemented and verified** | per-window project, tabs, layouts, panel state, adaptive rail (Node vs Flutter), missing-project status; per-workspace UI state persisted | Library search/pins cover recents; cross-project semantic search is not a library feature |
| Concurrent tasks/build/test/debug | **Implemented and verified** | per-window CodeTaskService, BuildScheduler, TestRunService, IdeService/DAP and terminal pools; real Node build/debug/task E2E in two windows; child crash isolated | Android emulator remains shared; the preview server is now per window (Session I/ADR-016) |
| AI isolation | **Implemented and verified** | per-window chat/context/patch/AI services; exact disclosure; A proposal refused by B (`E-PATCH-WORKSPACE`/not found); A approval writes A only; duplicate-review persistence fixed | Live hosted provider still blocked (no key) |
| Extension isolation | **Implemented and verified** | per-window extension host; config is workspace-scoped and caller-validated; fixture A=Item/B=Other; disable/uninstall stops every window's host | Still not full VS Code compatibility |
| Dirty close / quit | **Implemented and verified** | renderer reports real dirty count; Save All/Discard/Cancel; per-file failure keeps window open; quit uses the same handshake | No global file-history timeline; no auto-save policy |
| Recovery | **Implemented and verified** | migration 32 `code_windows`; two windows/layouts/tabs restored after relaunch; no tasks restarted; explicit close != recovery; missing folders skipped | Recovery is per profile; no cloud/machine sync |
| Performance / cleanup | **Implemented and measured** | renderer process count rises with a new window and returns after close; per-window watchers/PTYs/LSP/DAP/tasks/hosts disposed on close | No formal memory budget certification on other hardware |

## Session I — visual designer, source synchronization and per-window preview (2026-11-02)

Decision: ADR-016. Feasibility: `DESIGNER_FRAMEWORK.md`. Acceptance: `tests/e2e/designer.spec.ts`
and `tests/e2e/preview-multi-window.spec.ts`.

| Area | Status | Evidence | Remaining gap |
|---|---|---|---|
| Per-window preview ownership | **Implemented and verified** | each native window owns `PreviewSession` (server, port, preview window, designer lease); two windows preview simultaneously; closing A leaves B's server/window alive; workspace switch/window dispose stops only its own | No shared preview of the same port; ports are ephemeral |
| Designer framework and detection | **Implemented (web adapter); candidates blocked** | model-erased adapter registry, `designerAdapterForPath`, marker detection + blocker text for WinForms/WPF/Qt/Android; capabilities level is never fabricated | Only `web-html` is registered; shared contract must widen for another adapter |
| Source document model and hierarchy | **Implemented and verified** | source-spanned HTML parser; real element tree; visual selection via id bridge; unsupported/mixed content read-only; diagnostics with lines | No React/JSX/Vue/Svelte component model; max 500 elements; no live Monaco-cursor↔canvas sync (save + reopen designer) |
| Visual editing | **Implemented and verified** | leaf text, allow-listed attributes, bounded inline CSS properties, component insertion; unrelated markup/comments preserved; malformed edits refused | No drag-and-drop, external stylesheet rules, arbitrary CSS or multi-select transactions; Source/Split is read-only display |
| Preview isolation | **Implemented and verified** | script-free reconstructed document, CSP, sandboxed iframe, origin-pinned preview window, no project JS execution | Not a hard OS security boundary; browser rendering is Chromium, not the user's runtime |
| Save, conflict and undo | **Implemented and verified** | revision + base sha256; stale external edit refused; dirty Monaco buffer refused; Save All/native close integration; undo/redo bounded at 100; save reloads clean editor | No multi-file designer transaction journal |
| Professional UI | **Implemented and verified** | adaptive Designer rail/panel, Source/Design/Split, tree, inspector, toolbox, viewports, zoom/fit, undo/redo/save/close/discard, diagnostics, Ctrl+S/Z/Y/Escape, dark/light tokens, CSS breakpoints at ≤1200/≤980 px (tree hidden at ≤980) | No dedicated designer min-window E2E; no formal WCAG audit or visual regression suite |
| Framework feasibility | **Documented, not implemented** | `DESIGNER_FRAMEWORK.md`: required SDKs, source formats, host architecture, licensing/runtime, limitations, smallest honest POC and measured blockers | WinForms/WPF/Qt/Android remain blocked; no preview or source writer claimed |

Not claimed: a universal designer, React/JSX editing, WinForms/WPF/Qt/Android design surfaces, a
browser-accurate canvas, AI-driven designer edits, or a hard security sandbox.


## Session J — extension APIs, secure webviews and professional tooling (2026-11-02)

Decision: ADR-017. Authoritative API table: `EXTENSION_COMPATIBILITY_MATRIX.md`.
Acceptance: `tests/e2e/extension-runtime.spec.ts` (3) and `extension-runtime-perf.spec.ts`.

| Area | Status | Evidence | Remaining gap |
|---|---|---|---|
| Uri subset | **Implemented and verified** | `Uri.file/parse/joinPath/with/toString`; Windows paths; real fixture; sandbox tests | UNC/authority file URIs refused; no `Utils`, `Uri.from`, path normalization beyond joinPath |
| Read-only workspace.fs | **Implemented and verified** | `readFile/stat/readDirectory/isWritableFileSystem`; workspace trust + `workspace-read`; realpath confinement; 1 MB cap; symlink skipping; write/rename/delete refused | No writes, file watcher, workspace edit, multi-root or external files |
| Output channels | **Implemented and verified** | real per-host channels in the bottom Output tab; create/append/appendLine/replace/clear/show/hide/dispose; bounded host/renderer buffers; disposal on stop | No output channel persistence across restarts; no user-level clear API |
| Quick Pick / Input Box | **Implemented and verified** | Modal SXCLAW dialogs; single/multi select, filtering, cancellation; real `validateInput` round-trip; typed IPC per window | `ignoreFocusOut` remains modal; no quick-pick buttons/onDidSelectItem; no progress UI |
| Sidebar webview runtime | **Implemented and verified** | `WebviewViewProvider`, HTML, local CSS/JS through tokenised `asWebviewUri`, two-way messaging, visibility/dispose, blocked external navigation, refused out-of-package resources | No `createWebviewPanel`, no context retention, no webview views outside sidebar containers |
| Webview security | **Implemented and verified** | opaque-origin sandboxed iframe, strict CSP origin, random server token, resource allowlist + realpath confinement, 64 KB / 200-per-10s message limits, main-frame navigation blocking, no Node/preload/IDE API | iframe/vm are not hard OS boundaries; OS-level isolation is not claimed |
| Capability reporting | **Implemented** | per-installed-package supported APIs, unsupported APIs and limitations in the Extensions card; five honest statuses | Static build report, not a Marketplace compatibility database |
| Lifecycle/multi-window | **Implemented and verified** | per-window host/output/prompt/webview ownership; host stop disposes channels and closes server; failed host leaves other extension/IDE alive; two-window output isolation | No cross-window extension command execution by design |
| Performance | **Measured** | install 136–535 ms; tree activation 169–212 ms; bulk 4,000-line output 518–1,042 ms at 101,976 rendered chars; webview startup 434–1,609 ms; two host utility processes removed on stop (8 → 6 processes); working set recorded in `.utim_tmp/perf/session-j.json` | No cross-hardware certification or long soak |

Not claimed: full VS Code compatibility, privileged webviews, unrestricted filesystem access,
automatic extension commands, webview panels, terminals, ESM, or hard OS sandboxing.


## Session K — premium workbench, marketplace and AI interaction (partial, 2026-11-02)

Decision: ADR-018; UX detail: `PROFESSIONAL_WORKBENCH_UX.md`; final report:
`SESSION_K_FINAL_REPORT.md`.

| Area | Status | Evidence | Remaining gap |
|---|---|---|---|
| Neutral design system | **Implemented and verified** | Computed-surface E2E for Code and Agent shell in dark/light/system; Monaco/terminal/trust bar/icon rail/sidebar aligned; neutral accent | No WCAG audit or visual regression baseline |
| AI non-intrusive editing | **Implemented and verified** | Proposal leaves tab/groups/cursor/scroll/selection unchanged, no AI sidebar or Changes overlay; floating disclosure/result; explicit Review Changes | Approval remains whole-file; no hunk-level review |
| Marketplace catalog | **Implemented and verified against a controlled registry** | Pagination/total/sort/category, virtualized rows, icons, detail record, README/changelog/license sanitization, trust/checksum | Live open-vsx.org untested; no 100k-scale measurement |
| Staged install review | **Implemented; update review added in Session L** | Manifest permissions/contributions reviewed before any install; single-use token; atomic installer; unsupported package refused during review; staged update + recoverable rollback | No signature chain or version pinning |
| Language project actions | **Implemented (initial slice)** | Project menu derives Build/Tests/Debug/Android/Designer from the real profile; Node build writes the real artifact; Tests refuses without a runner | No per-language run configuration editor; C#/C++/Android/Flutter execution remains toolchain-blocked |
| Extension authentication/secrets | **Not Implemented** | No API/UI claim; no fake login | Requires provider registration, PKCE/callback/URI-handler architecture, extension-scoped secret store and local IdP fixture |
| `.vscode` configuration | **Partial (Session L: settings only)** | `.vscode/settings.json` JSONC reader applies a bounded editor subset to real Monaco models (`vscode-config.spec.ts`); `.editorconfig` remains functional | `tasks.json` and `launch.json` are not implemented; no shell task execution |

Session K is **Partially Complete**: P0 (AI + design system) and P1's catalog/install flow were
verified; P3 had an initial contextual-action slice; Session L completed the staged update/rollback
and a bounded settings reader, while P2 authentication/secrets, tasks/launch compatibility and P5
certification remain open.
Historical Session K gates: typecheck 0; 413 files / 5,057 unit + 6 skipped; build 0; redaction OK
(108 files, 35,429,832 bytes); calibration INSUFFICIENT-EVIDENCE (19/60); Playwright 122 passed +
6 skipped (15.1m), clean complete run. Current Session L gates are recorded in
`TEST_EVIDENCE.md`.

## Session L — inline AI editing, shared provider registry and Session K completion (partial, 2026-11-02)

Decision: ADR-019; architecture detail: `INLINE_AI_EDITING.md`; final report:
`SESSION_L_FINAL_REPORT.md`.

| Area | Status | Evidence | Remaining gap |
|---|---|---|---|
| Inline AI change preview | **Implemented and verified** | Real MAIN before/after mapped to red removed-line decorations and green read-only Monaco view zones; source model untouched; file-level accept/reject; stale buffer invalidation; multi-file Explorer markers | Hunk-level apply not offered; create/delete previews are file-level only |
| AI proposal non-intrusion | **Maintained** | Proposal still does not open Changes, a group or the dock; P0 journey and inline journey pass | — |
| Shared IDE model registry | **Implemented and verified** | IDE lists every enabled provider and configured/discovered model, including custom Base URL models; unverified entries disabled; two-provider E2E proves the selected server receives the request | No live hosted-provider acceptance; no second credential store |
| AI Chat presentation | **Implemented** | Grouped provider/model selector with locality, capabilities and verification; live first-token/generating status; neutral message/composer styling and reduced-motion handling | No formal WCAG certification |
| Extension staged update + rollback | **Implemented and verified** | Legacy update refused `E-EXT-UPDATE-REVIEW`; staged manifest review; permission delta; persisted recoverable copy; auto-restore on install failure; explicit rollback restores files and record; UI review + test | No package signature chain or update-channel/pinning policy |
| `.vscode/settings.json` | **Implemented, bounded** | JSONC parser applies tabSize/insertSpaces/wordWrap/font/minimap/lineNumbers/autoSave to real Monaco; unsupported keys ignored; E2E saves four-space indentation | `.vscode/tasks.json` and `launch.json` are not implemented |
| Extension authentication/secrets/state | **Not Implemented** | No API/UI claim; no fake login | Requires provider registration, PKCE/callback/URI-handler, OS-backed extension-scoped secrets and state, plus a local IdP fixture |
| P5 certification | **Not complete** | Functional/visual screenshots captured | No WCAG/visual-regression baseline, large-catalog/typing benchmark or long soak |

Session L is **Partially Complete**: the AI-native editor workflow, shared custom-model execution,
staged update/rollback and bounded workspace settings are implemented and verified; extension
authentication/state, tasks/launch compatibility and full certification remain open.

## Session M — secure extension state/auth, workspace tasks/launch and hunk-level AI (partial, 2026-11-03)

Decision: ADR-020; config detail: `VSCODE_WORKSPACE_CONFIG.md`; final report:
`SESSION_M_FINAL_REPORT.md`.

| Area | Status | Evidence | Remaining gap |
|---|---|---|---|
| Extension SecretStorage | **Implemented and verified** | Encrypted store, deterministic per-extension reference, 64 KB cap, index-backed uninstall cleanup, `onDidChange`; cross-extension isolation unit test | No cloud sync |
| `globalState` / `workspaceState` | **Implemented and verified** | Versioned `extension_state` table (migration 33), JSON bounds/limits, restart persistence, separate two-window workspace values; E2E + unit | No concurrent-merge policy beyond last-write-wins |
| Extension authentication | **Local provider verified; external OAuth NOT implemented** | `sxclaw.local` provider, per-extension consent, scopes profile/email, 8h expiry, opaque token in encrypted store, getSession/getAccounts/removeSession/onDidChangeSessions; AUTH consent + sign-out E2E | No PKCE/OIDC callback, no external provider registration, no `registerAuthenticationProvider`, no cloud account integration |
| `.vscode/tasks.json` | **Process subset verified** | `type: process`, argv-only, cwd/env confinement, trust gate, variable allowlist, visible refusal notes; real process task E2E | Shell tasks, dependsOn/order, problem matchers, background readiness |
| `.vscode/launch.json` | **Node subset verified** | Node/pwa-node launch, args/cwd/stopOnEntry, preLaunchTask via managed runner must pass, real breakpoint/variables E2E | Other debugger types, attach, env/runtimeArgs/console/source maps, compounds |
| Hunk-level AI approval | **Implemented and verified** | MAIN hunk identities/status (migration 34), accept/reject current/all, one atomic decision-set write against captured base, staleness refusal, persistence; unit + E2E | Incremental apply/rebased pending hunks not implemented |
| AI Chat grounded activity | **Partial (Session L status)** | Real provider/stream status and context chips | Typed file-read/search/test activity events not added |
| Accessibility/performance certification | **Not complete** | Functional journeys only | No WCAG/visual-regression baseline or measured large/typing workloads |

Session M is **Partially Complete**: scoped secrets/state, local authentication, bounded process
tasks/Node launch and hunk-level AI decisions are implemented and verified. External OAuth/OIDC,
task dependency/shell semantics, non-Node launch configs, incremental hunk rebasing and formal
certification remain incomplete. **M10/VAVD-M5/Flutter M12 remain incomplete.**

## Session N — professional workflow and execution engine (2026-11-03)

| Area | Status | Evidence | Remaining gap |
|---|---|---|---|
| Task dependencies | **Implemented and verified** | `dependsOn`/`dependsOrder` on the existing managed runner; sequence/parallel, memoised one launch per id, missing label and cycle refusal before execution, failure/stop propagation, cancellation, real E2E order `First→Second→All` | `dependsOn` across included files, platform-specific task variants |
| Background readiness | **Implemented and verified** | `isBackground` with `$tsc-watch` or literal `problemMatcher.background.endsPattern`; `runUntilReady`, readiness timeout/death states, graph cleanup; real watch E2E + unit | Readiness based on arbitrary regex/custom matcher semantics |
| Shell tasks | **Implemented with explicit consent** | Trusted workspace required; exact command shown in a modal with `aria-modal`, focus and Escape; `cmd.exe /d /s /c` / `/bin/sh -c`; no argv concatenation; real E2E proves no file is written before approval | Shell-task `args`, platform-specific shell profiles |
| Problem matchers | **Implemented for four built-ins** | `$tsc`, `$tsc-watch`, `$gcc`, `$eslint-stylish`; path confinement, severity/position mapping, stale cleanup, shared Problems panel; unit + real failing task E2E | Arbitrary user regex, multi-line matcher patterns |
| Python launch | **Implemented and verified with real debugpy** | `python`/`debugpy` launch.json mapping, program/args/cwd/env/pythonPath/justMyCode/preLaunchTask; real E2E stops at `app.py:5` and reads `answer=42` | Python attach, remote debugging |
| Node attach | **Implemented and verified** | Exact-one loopback port/`ws://` URL, duplicate-attach refusal, detach never kills; real external inspector E2E | Non-loopback endpoints (deliberately refused) |
| Node launch depth | **Implemented (existing + env)** | Existing launch/preLaunch/breakpoints preserved; `env` is now applied to the debuggee | `runtimeExecutable`/`runtimeArgs`, source maps, compounds |
| Unified project workflow | **Implemented (contextual subset)** | Project menu Run uses `runFile` or a real start task, Build uses BuildScheduler, Tests uses TestRunService, Debug launches the active file; execution states remain in the existing panels | Per-language readiness matrix in the menu itself, build-before-run for compiled languages without toolchains |
| AI grounded activity | **Implemented and verified** | Chat `activity` events for model/context/request/complete/error; agent rows from real tool names/arguments (`file`, `search`, `test`, `patch`, `verify`); E2E asserts context and completion rows | Typed long-running tool progress beyond the existing phases |
| External authentication | **Specification + protocol fixture only** | `EXTERNAL_AUTH_SPEC.md`, `external-auth-pkce.ts` (RFC 7636 vector, state/issuer/redirect/discovery validation) | Registered client, browser consent, token exchange, refresh/revocation |
| Accessibility/performance | **Partial, measured subset** | Escape/focus/aria-modal assertions in the shell review; six-run graph soak with zero active children; full regression gates | WCAG audit, visual-regression baseline, large-catalog/typing benchmark, long soak |
| .NET / C++ / Flutter / Android | **Unchanged, toolchain-blocked** | Real E2E journeys name missing SDK/compiler/adapter/emulator | Real toolchain acceptance; M10/VAVD-M5/Flutter M12 remain incomplete |

Session N is **Partially Complete**: dependency/background/shell task orchestration, problem
matchers, Python launch, Node attach, contextual Run/Debug and grounded AI activity are implemented
and verified. External OAuth, .NET/C++/Flutter launch.json mappings, Python attach, WCAG/visual
regression certification and the unavailable toolchains remain open. **M10/VAVD-M5/Flutter M12
remain incomplete.**

## Session O — professional quality and execution reliability (2026-11-03)

| Area | Status | Evidence | Remaining gap |
|---|---|---|---|
| Python attach | **Implemented and verified with a real debugpy target** | `DapAttachInput`/launch.json attach (`port` or loopback `connect`), direct DAP client, attach response released after `configurationDone`, safe detach (`terminateDebuggee:false`), duplicate/missing-listener refusals; E2E stops at `app.py:5`, reads `answer=42`, heartbeat survives detach | Non-loopback attach, PID injection, path mapping UI |
| Task identity and source registry | **Implemented** | Stable `data-task-id`/`data-source`; exact-id resolution; ambiguous label throws `E-TASK-AMBIGUOUS`; explicit `task:<id>` cross-source dependencies resolved against the detected list; missing ids refuse before execution | Cross-file `dependsOn`, automated cross-project references |
| Toolchain readiness | **Implemented and verified** | Probe-gated readiness model over environment toolchains, IDE/DAP adapters, .NET SDK/runtime/NetCoreDbg, native compiler/build/adapter, Android JDK/SDK/ADB/Gradle/emulator, Flutter SDK/device; runtime-only is partial; card withheld until the probe finishes | Arbitrary installation-path picker; formal WCAG contrast audit |
| Workbench visual audit | **Implemented (bounded)** | 10 deterministic screenshots at 1366/1600/1920, dark/light, tasks, readiness, AI activity, stopped debugger, multi-language readiness; fixed the probe-race false “missing”, AI session DTO failure, activity clipping and toast overlay in the baseline; manifest with SHA-256 policy | Marketplace/extension-webview/multi-window screenshots; perceptual diff gate |
| Accessibility | **Implemented (bounded)** | Command palette `Ctrl+Shift+P` with focused combobox, Escape close; AI composer focus after provider exists; shell dialog `aria-modal`/initial focus/Escape/focus restoration; `data-motion` resolves OS reduced-motion and back | Full WCAG 2.2 AA audit and text-scaling/high-contrast certification |
| Performance and lifecycle | **Measured subset** | Real workload: project open 412 ms, 120-file expand 168 ms, 8 tab switches 4.6 s, task runs 1.0–2.3 s, stop 552 ms, Node debugger 620 ms/12.1 s (outlier recorded), RSS 156→180 MB, processes 5→5, 0 running tasks; JSON evidence | 100-run soak, watcher/buffer series, large-catalog/typing benchmark |
| External OAuth | **Not implemented** | Specification + PKCE/state/issuer/redirect/discovery validators only | Registered client/issuer and browser consent |
| .NET/C++/Android/Flutter | **Unchanged, toolchain-blocked** | Readiness now names each missing component; real journeys remain skipped with exact blockers | Real SDK/compiler/emulator acceptance; M10/VAVD-M5/Flutter M12 incomplete |

Session O is **Partially Complete**: Python attach, task identity/cross-source references,
probe-gated readiness, accessibility journeys, a deterministic visual baseline and bounded resource
measurements are delivered. Registered external OAuth, a full WCAG audit, large/soak workloads,
marketplace/webview/multi-window visual views and the unavailable toolchains remain open. **M10,
VAVD-M5 and Flutter M12 remain incomplete.**

## Session P — quality, performance and visual/accessibility engineering (2026-11-03)

| Area | Status | Evidence | Remaining gap |
|---|---|---|---|
| Monaco performance | **Measured and one defect fixed** | Renderer-internal warm switch median 7.3–7.9 ms/p95 8.6–12.2 ms over 30 models; cold open 11–15 ms median. Removed a per-keystroke all-model rescan (typing 558→487 ms under 30 tabs); single-file typing 69.9 ms | 30-tab typing cost not fully attributed; no 100-tab workload |
| Debugger startup | **Root cause fixed** | Second/third launches repeated at 12.2 s because the initial-stop wait ran even with no stop expected; launches now 562/563 ms. Soak locks <4 s | No phase-level timing inside the inspector adapter itself |
| Soak/resource | **Measured subset** | 3 builds, 5 start/stop cycles, 4 project switches, 3 debug launches; processes 5→5, zero running tasks, RSS 156.9→173.3 MB recorded | No 100-run soak, extension-host repeat, watcher/buffer series |
| Visual regression | **Implemented** | Dependency-free PNG comparator (zlib), dimension validation, per-channel diff, diff images/report, explicit `--approve --reason`; 10/10 views passed, max 0.82% change, approved baseline; stabilized capture state | Marketplace/webview/multi-window/Python/inline-AI views not captured; no perceptual CI wiring |
| Accessibility | **Implemented subset** | Computed WCAG contrast gate caught 3.96/4.36 and passes after `#8A8A8A`/`#6E6E6E`; 125%/150% zoom keeps key regions visible with no horizontal overflow; palette/composer/dialog focus and reduced motion | Full WCAG 2.2 AA, forced-colors, screen-reader and 200% certification |
| Extension/multi-window | **Preserved, not re-baselined** | Existing VSIX install/tree/commands/webview and two-window isolation suites remain green | New screenshots/soak for these surfaces |
| AI coding | **Preserved** | Inline preview/hunk/model-routing suites remain green; activity strip outside transcript with provider/model labels | Streaming-responsiveness benchmark and inline/hunk screenshots |
| Toolchains | **Unchanged, blocked** | Readiness still reports runtime-vs-SDK and missing native/mobile components accurately | .NET/C++/Android/Flutter real acceptance; M10/VAVD-M5/Flutter M12 incomplete |

Session P is **Partially Complete**: the debugger root cause, model-sync rescan, contrast tokens,
perceptual visual gate, text-scaling checks and soak measurements are delivered. The named visual
coverage, full WCAG certification, large-catalog/typing benchmark and external OAuth/toolchains remain
open.

## Session Q — complete visual gate, measured input latency, catalog scale, 100-cycle soak and advanced accessibility (2026-11-03)

| Area | Status | Evidence | Remaining gap |
|---|---|---|---|
| Visual coverage | **Implemented** | 23 approved views (core 10 + Marketplace 5, extension tree/webview/config 3, Python debugger, two windows, inline AI red/green + hunks); scan-based comparator, dimension/RGB/alpha checks, diff PNGs/report, explicit `--approve --reason`; 23/23 pass | No perceptual CI job; limited theme×viewport matrix |
| 30-tab typing + AI stream | **Measured, defect fixed** | Renderer per-key keydown→paint with 30 models; AI-streaming case with a real 100-chunk SSE stream; batch/harness separated. Closing the last tab now disposes Monaco and re-creates it | Not every diagnostic/extension combination; cold first-input warm-up remains |
| Process lifecycle | **Defect fixed** | The soak exposed a Windows PID-reuse kill: an LSP server torn down after project switches could terminate a newly spawned Node debuggee. Shutdown now waits for the real child exit and kills only a still-live child; the duplicate PID kill in `IdeService` is gone | No synthetic PID-reuse fault injection; the soak is the regression evidence |
| Marketplace scale | **Measured on deterministic fixture** | 5,000-record loopback Open VSX-compatible registry; 12 DOM rows; single-record search, load-more, scroll, RSS/process metrics; no stale mixing observed | Not live inventory or a public-registry claim |
| 100-cycle soak | **Executed** | 30 task cycles, 20 editor open/close, 20 project switches, 10 debugger launches, 10 AI session create/delete, 10 edit/save; processes 5 throughout; 0 running tasks; 0 live DAP sessions; RSS recorded | No extension-host/webview/preview-server cycles; RSS growth not classified as a leak |
| Accessibility | **Automated subset** | Computed WCAG contrast, 125%/150%/200% zoom, forced-colors emulation, reduced motion, tree/tab/composer/palette roles and keyboard journeys | No screen-reader vendor pass, WCAG 1.4.11 non-text contrast, 1.4.12 text spacing, or formal certification |
| Extension/multi-window | **Verified and captured** | Real VSIX activity icon/tree/configuration/sandboxed webview; two real windows with independent projects; existing isolation/recovery suites green | No extension/webview/preview cycles in the 100-cycle soak |
| AI coding | **Preserved and measured** | Inline red/green previews, hunk accept/reject, model routing and activity rows remain green; typing during streaming measured | Provider-failure and multi-file indicator screenshots not added |
| Windows secret store | **Hardened** | A load-induced `EPERM` on atomic secret rename now retries transient `EACCES`/`EBUSY`/`EPERM` five times with bounded backoff; permanent errors fail closed; deterministic unit tests | The original failure was observed, not deterministically reproduced |
| Toolchains | **Unchanged, blocked** | Readiness names missing native/mobile components | .NET/C++/Android/Flutter real acceptance; **M10/VAVD-M5/Flutter M12 incomplete** |

Session Q is **Partially Complete**: the expanded visual gate, per-key/streaming measurements,
5,000-record catalog benchmark, real 100-cycle soak, 200%/forced-colors/semantic checks and the editor
lifecycle + Windows secret-store + LSP process-lifecycle fixes are delivered. Full WCAG/screen-reader
certification, extension-host/webview soak repeats, additional theme×viewport captures, registered
OAuth and real compiled/mobile toolchains remain open.

**Full Session Q context:** `docs/implementation/SESSION_Q_CONTEXT_TRANSFER.md`.
**Next-agent prompt:** `GPT6_ASTRA_PROMPT.md`.
