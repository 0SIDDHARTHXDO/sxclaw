# Architecture decision records — Master PRD programme

## ADR-036 — Windows managed tasks own a Job Object before execution (Session AB)

**Status:** Implemented; focused unit83/83 and packaged timing-sweep soak10/10. Final receipt controls
release acceptance. **Date:**2026-11-06. Evidence:windows-job-owner-repair.md, stop-process-failure.json.

Taskkill's process-tree snapshot can miss descendants spawned during cancellation: retained evidence
shows taskkill exit0/root exit1 without stdout pipe close. Managed Windows tasks therefore start through
a project-owned launcher: CreateProcess suspended, AssignProcessToJobObject with kill-on-close,
then ResumeThread. Parent control-pipe EOF terminates the whole job; natural root exit also terminates
remaining descendants. Service terminal events still wait for real launcher/pipe close. No PID-wide
retry, timeout inflation, fake stopped state or unrelated-process kill is used. POSIX is unchanged.

The helper builds from project C# with the already installed .NET Framework compiler and ships with
source/compiler/binary hash provenance. No SDK installation, service registration or elevation.
Missing helper or failed job assignment refuses task execution rather than dropping containment.

**Limits:** Windows .NET Framework availability and job nesting policies require clean-machine
acceptance; this is lifecycle ownership, not an access-control sandbox. Existing reviewed shell and
sanitized environment behavior remain. Real literal-argv and inherited-output child tests are required.

## ADR-035 — Local Windows candidates use packaged resources and separate acceptance (Session AB)

**Status:** Implemented; final gate receipt controls acceptance. **Date:** 2026-11-06.

Retain electron-builder and existing app identity. A candidate-specific config uses the installed
Electron runtime, new versioned output, explicit unsigned/no-publication policy, and per-user NSIS
without elevation or auto-launch. Windows protocol registration belongs to installation, not merely
opening an unpacked executable. Packaged renderer paths ignore development/test overrides.

Native OS-loaded resources (including ONNX dependent DLLs) are unpacked. Maps, test/spec files and
non-target native builds are excluded; tests containing detector canaries may never become shipped
credentials. The local-only build clears hosted sign-in build configuration, preserving the existing
offline path without disabling authentication in production code.

Source gates and actual packaged-executable gates are independent. The latter assert isPackaged,
executable path, ASAR renderer, separate userData and cwd, with no repository app argument or Vite
server. One normal launch also removes E2E variables and verifies native loads and registry stability.
Installer generation is not installer execution; installation/upgrade/uninstall remain blocked without
a separately authorized disposable environment. Full source/input and artifact SHA-256 manifests tie
results to actual bytes; no invented Git SHA for the unborn repository.

**Limits:** no signing, publication, live hosted AI, arbitrary extension compatibility, legal clearance,
full binary SBOM, current advisory scan or clean-machine acceptance implied by passing packaged tests.

## ADR-034 — IPC admission is bounded before schema parsing (Session AA)

**Status:** Implemented and tested. **Date:** 2026-11-06. Evidence: `ipc-payload.ts`, `index.ts`
global handler, `ipc-payload.test.ts`, `session-aa-evidence/ipc-admission-overhead.json`,
`session-aa-evidence/final-gates.json`.

Preload allowlisting constrains *which* channels a renderer can call, not *how much* data it can push.
Every `ipcMain.handle` invocation now passes its raw arguments through one cheap, channel-independent
admission backstop (`assertIpcPayload`) before sender resolution and zod parsing: conservative byte
estimate with a 32 MB default limit, depth cap 24, node cap 100,000, and outright rejection of
functions, `ArrayBuffer` and typed-array views (never legitimate IPC arguments). Invalid limits are
rejected, never silently ignored. **AB correction:** the archived microbenchmark used
`performance.now()` milliseconds but labelled results as microseconds. Its means were 6.7 ms for
approximately 800 KB and 39.4 ms for 4.8 MB; it does not establish negligible overhead.

**Consequences / limits.** Admission happens after Electron deserialization; it cannot cap transport
allocation or guarantee a survivable memory ceiling. It limits subsequent schema/handler work for
supported shapes and is not a replacement for per-channel schemas. Structured-clone types are not
exhaustively covered; no fuzzing has been performed. See `session-ab-evidence/baseline-corrections.md`.

## ADR-033 — Registry discovery cannot bypass manifest/permission review (Session Z)

**Status:** Implemented and tested. **Date:** 2026-11-06. Evidence: `extension-service.ts`,
`CodeExtensionsPanel.tsx`, `CodeMarketplace.tsx`, `extension-service.test.ts`,
`extension-marketplace.spec.ts`, `session-z-evidence/final-gates.json`.

A marketplace search result is discovery data, not install authorization. The renderer's direct
registry install path is removed, and the main service refuses `installFromRegistry` with
`E-EXT-REVIEW-REQUIRED` before any download, staging or package write. The only supported path is
`reviewRegistryInstall` → exact manifest/permission/contribution review → sender-bound single-use
`installReviewed`. Existing staged update/rollback and uninstall host cleanup remain unchanged.

Marketplace details distinguish registry-supplied publisher identity, unavailable Open VSX
verification, archive checksum presence, compatibility review state, approved permission ratio and
runtime activation. No generic verified badge is synthesized from these facts.

**Consequences / limits.** This enforces the existing trust model against renderer/UI bypass; it is not
a signature-verification implementation or a claim of VS Code compatibility. Open VSX signature assets
are not validated as publisher identity, and unsupported APIs remain explicitly listed.

## ADR-032 — Flutter/Dart metadata is passive and runtime is receipt/device-gated (Session Y)

**Status:** Implemented for passive project/dependency metadata, Explorer integration, network-consented
Pub tasks and safety-gated run/debug; Flutter/Dart runtime acceptance remains **BLOCKED**.
**Date:** 2026-11-05. Evidence: `flutter-project.ts`, `flutter-selection.ts`, `flutter.ts`,
`flutter-debug.ts`, `SESSION_Y_ACCEPTANCE.md`, `session-y-evidence/final-gates.json`.

Flutter/Dart discovery parses only bounded, canonical, no-follow YAML/JSON. It distinguishes Flutter
application/package/plugin from standalone Dart package/console project and reports lockfile/package-config
state separately; it never starts Pub, Flutter, Dart, an analyzer or a device process. Unsafe/outside path
dependencies and package roots are withheld rather than resolved.

The renderer persists only workspace-scoped project/target/device view state. Main launch gates revalidate
project kind, declared entry candidate, package-config availability and the exact live device; Android
targets additionally require the same serial online in ADB. Plain `flutter run --machine` and the official
DAP adapter remain mutually exclusive. VM-service data is validated to loopback and stripped of
credentials. `pub get`/`dart pub get` are `network: true` tasks that cannot run without explicit consent.

**Consequences / limits.** Static metadata is not dependency resolution or SDK compatibility. Dart LSP
registration is a filesystem fact, not semantic acceptance. No real Flutter/Dart SDK, device, hot reload,
DAP session or DevTools acceptance is claimed; M10/VAVD-M5/M11/M12 remain incomplete.

## ADR-031 — Android execution uses verified local tools and immutable artifact receipts (Session X)

**Status:** Implemented for passive metadata/readiness/planning and managed execution boundaries;
Gradle/APK/device/emulator runtime acceptance remains **BLOCKED**. **Date:** 2026-11-05. Evidence:
`SESSION_X_ACCEPTANCE.md`, `ANDROID_GRADLE_WORKFLOW.md`, `ANDROID_CAPABILITY_MATRIX.md`,
`SESSION_X_FINAL_REPORT.md`, `session-x-evidence/final-gates.json`.

Android project discovery is a bounded, canonical, no-follow parser of a supported literal Groovy/Kotlin
DSL subset; it never runs Gradle, the wrapper or a version command. It distinguishes an Android app or
library from an ordinary JVM project, preserves project/module-scoped identities and labels dynamic
flavors/settings/conventions as unresolved. It does not claim an evaluated AGP model, merged manifest or
dependency graph.

Readiness is passive and tuple-based. The planner selects supported literal AGP/Gradle/JDK/build-tools
requirements, rejects unknown combinations, and accepts only an exact official HTTPS wrapper URL with a
pinned SHA-256 plus a retained distribution archive whose extracted bytes correspond. It never executes
`gradlew` or bootstraps a distribution. Execution invokes verified Java plus `GradleMain` with typed,
module-qualified tasks through the existing managed `CodeTaskService`; trust, workspace generation,
metadata fingerprint, environment and argv are revalidated before spawn and after queueing. Offline
flags constrain Gradle-managed downloads but are not an OS network sandbox for trusted plugins.

A build publishes an artifact only after a successful task and a fresh AGP v3 single-output association.
Inspection uses AGP metadata, archive bounds and external `aapt dump badging`; filename and surviving old
outputs are not evidence. Installation reserves the inspected receipt, requests a native confirmation,
stages exact private bytes, rechecks source/context/trust/device and only then performs a serial-targeted
ADB install. Launch requires the successful-install receipt. Signature is explicitly unknown unless
verified elsewhere. AVD/name/port ownership is reserved before awaits and retained until confirmed exit;
deletion is limited to AVDs created by the same project session with native confirmation.

**Consequences / limits.** Supported compatibility tuples are a conservative subset, and the parser's
unresolved states are intentional. No Android runtime success is inferred from fixture/protocol tests,
and no SDK/JDK/Gradle/image/emulator is downloaded or licensed by this decision. M10/VAVD-M5 and Flutter
M12 remain incomplete until genuine boot/deploy/debug evidence exists.

## ADR-030 — Workspace-confined .NET SDK resolution and restore-safe project actions (Session W)

**Status:** Implemented and verified for readiness/metadata/planning; real SDK build/run/test/debug and
C# LSP remain environment-blocked. **Date:** 2026-11-05. Evidence: `SESSION_W_ACCEPTANCE.md`,
`DOTNET_SDK_RESOLUTION.md`, `SOLUTION_EXPLORER.md`, `SESSION_W_FINAL_REPORT.md`.

The selected `dotnet` host is probed for launcher/runtimes/SDK installations. `global.json` is read from
the project directory upward **only to the workspace root**; version, supported rollForward and
prerelease policy are resolved locally, with unsupported/invalid values refusing rather than being
overridden. SDK readiness and runtime readiness are separate facts. Every project receives its own
requested/selected SDK and build/run state in the DAP status contract; the renderer never supplies an
SDK path or override.

Passive project metadata is bounded static XML, not MSBuild evaluation. It adds stable
`solution#project` identity, project SDK, package/framework references and a declared test-project
marker. Conditions, imports, `Directory.Build.*`, property functions and custom targets are explicitly
un-evaluated; no build/restore executes during browsing.

Detected .NET tasks use `--no-restore`; Build/Test preflight `obj/project.assets.json` and refuse with
`E-DOTNET-RESTORE-REQUIRED`. `dotnet restore` is an explicit, warned user action only. Test tasks are
generated only for declared test projects. This prevents an opened project from silently contacting a
NuGet feed and avoids presenting any C# project as a test suite.

**Consequences / limits.** The resolver implements a documented subset, not hostfxr's complete
resolution algorithm. SDKs requested above the workspace are not considered. Real compilation, tests
and managed debugging remain blocked without an installed SDK/NetCoreDbg; no static evidence is promoted
to runtime acceptance. The Git working tree remains uncommitted, and its recovery plan is documented
separately.

## ADR-029 — CTest-native test discovery and managed per-test execution (Session V)

**Status:** Implemented and runtime-verified with installed CMake/CTest 3.31.6 + MSVC 19.44/Ninja.
**Date:** 2026-11-05. Evidence: `CTEST_EXPLORER.md`, `SESSION_V_ACCEPTANCE.md`.

Discovery is CTest's own machine-readable JSON (`--show-only=json-v1`), not a project-file parser and
not a second test engine. The main process validates the resolved configure/test preset and build
directory, resolves `ctest` only from the selected toolchain or composed PATH, and parses bounded test
number/name/label/disabled/source metadata. Test ids are the real CTest numbers; duplicate display
names remain distinguishable. A run re-discovers first and refuses any changed project, preset, build
directory, configuration, count, id or name (`E-CTEST-STALE`). Selection uses CTest's exact `-I` test
numbers, never a regex built from user text.

Execution runs through the existing managed task runner, preserving workspace trust, composed
environment, queue/lease/resource limits, output caps, timeout, tree kill and per-window ownership.
CTest writes a JUnit file to a per-run temp directory; JUnit `status`/failure and per-test output are
projected as `passed`/`failed`/`timed-out`/`skipped`/`not-run`. A selected test CTest did not report is
`not-run`, never passed. Disabled tests are `skipped` and never launched. Cancellation marks active and
unstarted selected tests honestly. The old suite-level CTest row remains available only when the real
explorer is not ready, so unsupported JSON/tooling does not remove the existing runner.

**Consequences / limits.** CTest buffers piped stdout, so per-test `Start N:` lines are not guaranteed
live; the managed run state is the reliable process signal. The explorer is bounded to 1,000 tests per
project. No native debugger or clangd integration was changed, and neither is marked runtime-verified.

## ADR-028 — Bounded CMake presets and explicit editor-session recovery (Session U)

**Status:** Implemented for the verified subset; native debugger/clangd runtime still blocked.
**Date:** 2026-11-04. Evidence: `SESSION_U_ACCEPTANCE.md`, `SESSION_U_FINAL_REPORT.md`.

CMake preset **execution** is delegated to the installed CMake/CTest CLI (`cmake --preset`,
`cmake --build --preset`, `ctest --preset`); SXCLAW does not reconstruct preset semantics. Passive
metadata reads only schema versions 1–6 and known fields. Unknown behavior fields, hidden direct
selection, duplicate names, missing/cyclic inheritance, environment-dependent binaryDir macros and
build directories outside the workspace are refused with typed reasons. Selection is persisted per
workspace/project; generator comes from the preset, configuration and compiler are checked against the
selected kit and the post-configure cache. File API, artifacts and compilation databases consume the
resolved preset build directory; a preset change invalidates the owner-scoped clangd session.

Editor restoration hydrates all saved tabs in bounded batches without changing saved active selection,
pins or MRU. Per-tab read failures become actionable Retry states, not permanent blanks. Cursor,
selection and scroll are bounded in the existing per-workspace UI state (no DB migration); pending
reveals take precedence. Workspace generation rejects late reads. Dirty unsaved-content crash recovery
is explicitly not implemented; window/project close keeps the established save/discard flow.

The AI streaming fixture runs in a child process because Playwright's event loop starved its timers;
the product request/stream/UI path and its performance bounds are unchanged.

## ADR-027 — Native evidence levels and validated C++ language configuration (Session T)

**Status:** Implemented; real native debugging/clangd semantics remain environment-blocked.
**Date:** 2026-11-04. Evidence: `SESSION_T_ACCEPTANCE.md` and `SESSION_T_FINAL_REPORT.md`.

Use six explicit native evidence levels. Identity/version, DAP initialize transport and EXE/PDB static
compatibility are separate from actual breakpoint/locals/step acceptance. No current producer invents
Runtime Verified. Missing/invalid/failed-build targets disable Debug and remain typed refusals in main.
LLDB uses default stdio, legacy-compatible environment arrays, and both source-verified LLVM18/23
initialize no-init extension keys. GDB14+ uses its actual Python/DAP interpreter and main-stop field;
version alone cannot enable launch. Both adapters remain external user-approved prerequisites.

DAP framing is UTF-8 byte-based and bounded. Requests, initialized waiters and disconnect/disposal
have lifetimes; launch rejection is observed while initialization/configuration completes. Native and
debugpy launch dispatch precedes the configuration barrier. Existing Node behavior remains tested.

CMake compilation database parsing is passive, bounded and canonical. Nearest project plus selected
configuration owns the entry. Visual Studio generators are not treated like Ninja/Make. Exact recorded
argv/command is preserved; unsafe indirect/plugin/response/VFS inputs refuse. clangd consumes an owned
temporary snapshot of validated entries (canonical metadata paths, unchanged command strings/argv),
not a mutable workspace database. Workspace clangd config and query-driver execution are disabled.
This is a safety boundary, not a hard OS sandbox or proof of correct MSVC semantic interpretation.

Existing IdeService owns the process/configuration fingerprint/watchers/snapshot cleanup. Configuration
changes detach sessions before awaiting cleanup, and renderer generation guards reject late replies.
LSP framing is likewise byte-correct. No parallel LSP/build/debug manager or database migration added.

Explorer state uses bounded workspace-local storage and stable composite IDs, including solution/
project/target identity. Search indexes already-discovered metadata and renders at most 600 files;
filter-time expansion is temporary and does not erase stored collapsed state. Passive navigation
never evaluates builds or restores packages. Full evaluated solution parity remains out of scope.

## ADR-026 — CMake File API, passive solution hierarchy and native artifact preflight (Session S)

**Status:** Implemented/tested subset; real native DAP acceptance blocked. **Date:** 2026-11-04.

Persist project generator/configuration/kit/target in existing settings. Automatic mode keeps R's
build directory; explicit generators use separated Debug/Release directories. User-initiated
Configure adds codemodel-v2/cache-v2 queries. Reads validate reply source/build identity, bound JSON/
target counts and confine artifact/source paths. Real Ninja builds produce actual targets/compile
commands/CTest data; passive reads do not create queries or evaluate project scripts.

Read solutions/projects with a bounded no-entity XML/SLN parser, not MSBuild execution. The existing
Explorer adds hierarchy, search/open/copy; filesystem authority remains codefs. Literal metadata,
not evaluated imports/wildcards/full SLNX, is the explicit supported scope.

Native profiles name lldb-dap/gdb, not arbitrary shell/debugger commands. Main retains exact adapter
and owning service; build-before-debug cannot launch old output after failure. PE/PDB preflight
compares RSDS and PDB Info-stream GUID/age with architecture/confinement/limits. This is identity
validation, not proof of LLDB/PDB behavior, symbol authenticity or successful DAP.

No native debugger/clangd in bounded search; proprietary VS debugger components were not invoked.
All real native DAP/semantic acceptance remains blocked. See SESSION_S_AUDIT/ACCEPTANCE/FINAL_REPORT.


## ADR-025 — Explicit installed-toolchain selection and owned execution snapshots (Session R)

**Status:** Implemented subset. **Date:** 2026-11-04.

Extend the existing EnvironmentService with main-owned selections persisted in the existing settings
table. Precedence is workspace > user > existing automatic discovery. Native pickers accept only a
tool/scope request; selected paths are canonicalized and validated with expected executable/layout,
real bounded version probes and architecture evidence. Changed explicit binaries fail closed.

Selected PATH/variables are part of the recorded composed plan. Exact executable hints override
workspace binary discovery; project task/launch env cannot set those reserved keys. Task admission
copies the environment, and DAP resolves/spawns from one snapshot. Per-window providers are bound to
the actual service owner. No machine-wide environment change or installer is involved.

Language project tools read static bounded metadata and delegate execution to CodeTaskService.
Native x64 MSVC/CMake compile/run is proven; .NET build/test uses --no-restore. .NET SDK/native DAP/
Android/Flutter real acceptance stays blocked. The native environment recipe is an x64 subset rather
than full vcvarsall compatibility.

**Corrected diagnosis:** old workspace cleanup sampled DAP after an LSP await; capture and clear both
maps before awaiting. A deterministic test proves new DAP survives. Q's PID-reuse explanation remains
unproven; do not use it as architecture evidence.

**Limits:** legacy per-run pins/global defaults are not fully unified, fingerprints are not signatures,
all tool roles/architectures are not certified, and one plain Flutter run is supported at a time.
See SESSION_R_ACCEPTANCE.md and SESSION_R_INSTALLATION_PLAN.md.


The PRD asks for ADR-001..ADR-010. Records 0001–0004 already exist in `docs/decisions/`. This
file records the decisions the programme actually made, with the evidence that supports them.
A record whose decision is still open says so and names the blocking input.

---

## ADR-001 — Reuse the existing services behind facades
**Status:** Accepted (ongoing). **Date:** 2026-10-30.

**Context.** SXCLAW already has a working Electron/React/Monaco shell with typed IPC, trust
gates, a managed task runner, LSP/DAP adapters, an environment/toolchain service, an extension
service, auth and providers.
**Decision.** Extend those services; do not introduce parallel shells. New capabilities enter as
services with contracts in `packages/shared-contracts`, handlers in main, a narrow preload
method, and a renderer surface.
**Evidence.** Every feature in Sessions 39–43 followed this path; the full regression suite
stayed green while the app gained cloud, TextMate and Tier-1 host support.
**Consequences.** One process-per-concern ownership stays visible; no second editor or task
system. Rollback: feature flags and adapters isolate each subsystem.

## ADR-002 — Editor and extension architecture: constrained Tier-1 host
**Status:** Accepted; broader API breadth deferred. **Date:** 2026-10-30.

**Context.** The PRD forbids equating "VSIX loads" with VS Code compatibility and requires a
truthful API subset or an explicitly licensed host.
**Decision.** Keep Monaco. Keep declarative contributions (languages, snippets, themes, TextMate
grammars). Run code only for packages that opt in with `sxclaw.tier: 1`, inside a separate
utility process, with per-permission grants, no inherited environment, and bounded API
(`commands`, `notifications`, `workspace-read`, `status`). No Marketplace access.
**Evidence.** `tier1-host.spec.ts`, `extension-sandbox.test.ts`, `textmate.spec.ts`.
**Consequences / limit.** `vm` is not a hard security boundary; the compensating controls are
documented. A future OS-isolation profile is a separate decision before widening the API.

## ADR-003 — Trust, grants and execution policy
**Status:** Accepted (partial implementation). **Date:** 2026-10-30.

**Context.** Imported projects, extensions and dependency scripts execute code.
**Decision.** Restricted mode by default; explicit trust per canonical workspace; extension
permissions persisted and approved only from the declared set; argv-only spawn; Windows `.cmd`
shims routed through the real Node script; no credentials in child environments.
**Evidence.** Trust E2E, shim tests, Tier-1 env test (no secrets), redaction gate.
**Open.** A unified permission-class store (SEC-002) and Safe Mode toggle are still missing.

## ADR-004 — Workspace schema: portable metadata vs local state
**Status:** Accepted (portable part shipped). **Date:** 2026-10-30.

**Decision.** Committed projects carry `.sxclaw/project.json` with schemaVersion, template id +
version, project name and provider HINTS — never absolute paths, secrets or machine state. Trust,
tool paths, terminals and secret references stay in local user state.
**Evidence.** `project-metadata.ts` schema; every template emits it; unit + E2E validation.
**Consequences.** A moved workspace re-resolves tools from detection, not from the file.
**Next.** A workspace-level graph file (multi-project references) must extend this schema, not
replace it.

## ADR-005 — Toolchain provenance and resolution
**Status:** Accepted (catalog partially implemented). **Date:** 2026-10-30.

**Decision.** Discovery → inventory → health probe → composed environment. External installs are
referenced and never deleted. Managed installs require a signed catalog record with an owner
artifact; no silent downloads; the Node runtime is bundled only as the existing installer payload.
Resolution order: explicit project pin → workspace choice → user default → compatible existing
install → proposed download.
**Evidence.** Environment service tests + E2E; SDK manager list/install/cancel.
**Blocked.** No catalog artifacts are configured here; compiled toolchains are absent.

## ADR-006 — Android model and debug strategy
**Status:** Open (blocked). **Decision recorded:** build/run first, debugging separately gated.
**Blocking input:** JDK + Android SDK + Gradle + an emulator/device. **No** Studio internals are
embedded; no JDWP/DAP adapter is claimed. Until then the app detects projects, generates tasks,
and refuses by name (`compiled-refusal.spec.ts`).

## ADR-007 — Flutter tool session and device identity
**Status:** Open (blocked). **Decision recorded:** use the Flutter tool's machine interface, not
keystrokes into a PTY; reconcile Flutter device ids with ADB serials explicitly; never mix a
standalone Dart runtime with a Flutter SDK.
**Blocking input:** Flutter/Dart SDK and a target device.

## ADR-008 — Designer model/source ownership
**Status:** Open (no implementation). **Decision recorded:** a designer must serialize only a
supported subset, compare base revisions, and never regex-rewrite handwritten source. WinForms is
the first constrained candidate; WPF starts preview-only; Qt starts as external-tool integration.
**Blocking input:** Windows design-time host, .NET SDK, Qt licence decision, parser spikes.

## ADR-009 — Artifact and signing provenance
**Status:** Open. **Decision recorded:** artifacts must carry type, target, revision, digest and
signing state; keys live in OS storage and never reach the renderer, logs or models; packaging is
not release. **Blocker:** no signing broker or packaging adapter exists yet.

## ADR-010 — Agent context, approval and rollback
**Status:** Accepted (partial). **Date:** 2026-10-30.

**Decision.** The Agent is a client of the same services, not a bypass. Multi-file changes are
proposed against a base revision; approvals are explicit; checkpoints enable rollback; tool
authorization is independent of model instructions; validation reports actual job outcomes.
**Evidence.** Agent tools, approvals, checkpoint store, run ledger, local provider streaming E2E.
**Open.** Hunk-level approval, a bounded repair loop and prompt-injection fixtures.

## ADR-011 — Managed .NET debug adapter: NetCoreDbg
**Status:** Accepted (integration implemented; real acceptance blocked on external tools). **Date:** 2026-11-01.

**Context.** DOT-006 needs a managed debugger that can be independently distributed. Visual
Studio's `vsdbg` is proprietary and cannot be redistributed; OmniSharp is a language server, not
a debugger; writing an ICorDebug-based adapter from scratch is a multi-month project.
**Decision.** Use **NetCoreDbg 3.2.0** (Samsung, MIT) as an external, user-provided adapter. It
speaks DAP over TCP with `--server=<port> --interpreter=vscode`, so the existing DAP client and
session service are reused unchanged. SXCLAW does not bundle, download or install it; it resolves
`netcoredbg` from the composed PATH and refuses with the official releases URL when absent. The
target must be a Debug build with a portable PDB; legacy `csc`/.NET Framework output is not a
NetCoreDbg target. C# logpoints are refused because the adapter does not advertise them.
**Evidence.** Registry/protocol/launch-config unit tests; 25 foundation tests; UI refusal E2E;
environment-gated POC-01..10 skipped on this machine (`no .NET SDK; netcoredbg is not on PATH`).
**Consequences / distribution.** MIT permits redistribution, but any future bundling must ship
the copyright/permission notice and pass release-time review. NetCoreDbg is CoreCLR-only; the
.NET SDK is separately required to build, and this machine has only the 9.0.7 runtime.
**Blocked input.** A .NET SDK and a NetCoreDbg binary on PATH; then run the gated POC before
promoting DOT-006.

## ADR-012 — Native C/C++ debug adapters: LLDB-DAP primary, GDB 14+ fallback
**Status:** Accepted (integration implemented; real acceptance blocked on external tools). **Date:** 2026-11-01.

**Context.** CPP-005 needs a native DAP adapter that can be independently distributed. Visual
Studio's C++ debugger (`cppdbg`/`vsdbg`) is proprietary; clangd is a language server, not a
debugger. LLVM ships `lldb-dap` as an official standalone DAP adapter, and GDB 14 introduced
built-in DAP support.
**Decision.** Use **LLDB-DAP** as primary: it speaks DAP over TCP with
`--connection listen://127.0.0.1:<port>`, reusing the existing transport. Use **GDB 14+**
(`--interpreter=dap`) as a fallback over a new stdio DAP transport that ends stdin, grants a
1.5 s grace, then kills its owned child. Neither is bundled or downloaded; both are resolved
from the composed PATH and refused by name. GDB older than 14 is refused because it has no DAP
mode. Project builds are CMake-only (`cmake --build build`, configured cache required);
an explicit executable path is supported for prebuilt targets. Logpoints are refused (not
advertised); attach is not implemented. The symbol check is an honest indicator (`.`pdb` or a
DWARF section scan), and `unknown` warns rather than claiming symbols.
**Evidence.** 20 foundation unit tests; 2 real child-process stdio transport tests; refusal E2E;
the real POC (`ide-service.real-native.test.ts`) is environment-gated and skipped on this
machine (`no C/C++ compiler; cmake is not on PATH; no lldb-dap and no GDB 14+`).
**Consequences / distribution.** LLDB is UIUC/NCSA permissive (per LLVM `LICENSE.TXT`); GDB is
GPLv3. Any future bundling must ship the applicable notices and pass release-time review.
No MSBuild/vcxproj import, per-target flag model, or Make-target project flow yet.
**Blocked input.** A compiler (MSVC C++ workload / MinGW / Clang), CMake, and `lldb-dap` or
GDB 14+ on PATH; then run the gated native POC before promoting CPP-005.

## ADR-013 — Scoped extension contributions: one host per package

**Status:** Accepted. **Date:** 2026-11-01. **Supersedes part of ADR-002 (API breadth only).**

**Context.** Session F required genuine VSIX activity-bar containers, a working tree view, commands,
menus, validated configuration and safe keybindings. The earlier Tier-1 host exposed only
commands/notifications/status/workspace-read and ran one extension at a time. Widening the API
without a bound would turn the sandbox into an unbounded VS Code emulation.

**Decision.**
1. Parse and validate contributions at install into a typed registry (`viewsContainers`, `views`,
   `commands`, `menus`, `configuration`, `keybindings`, activation events). Anything outside the
   supported subset is audited, never silently ignored.
2. Expose a deliberately scoped `vscode` module via a one-specifier `require` allowlist; the
   renderer only receives serialized values (no code, HTML or privileged operations).
3. One disposable utility process **per extension** (max 4), because contributed views from
   different packages must coexist and a crash/hang must not cross packages.
4. Tree providers are pulled on demand (`getTree`), lazily expanded, timeout-bounded and limited to
   500 nodes/level. Stable `TreeItem.id` values preserve expansion across refresh.
5. Configuration is declared-only, type/enum/range checked, stored per extension id at user and
   workspace scope, and pushed live to the running host.
6. Workspace changes stop all hosts before the renderer sees the new workspace; start/stop are
   serialized so a stop cannot kill its replacement. `workspace-read` also requires workspace trust.
7. Compatibility is reported as five explicit classifications; the matrix documents every partial
   and unsupported API.

**Evidence.** `extension-contributions.test.ts`, `extension-when.test.ts`,
`extension-sandbox.test.ts`, `extension-service.test.ts` (registry/config/assets),
`extension-ui.test.ts`, `extension-workspace-trust.test.ts`, and the real fixture journey
`tests/e2e/extension-ui.spec.ts` (install→approve→activate→tree→commands→refresh→config→switch→
disable→re-enable→uninstall). `docs/implementation/EXTENSION_COMPATIBILITY_MATRIX.md` is the
authoritative support table.

**Consequences / limits.** No webviews, terminals, editors, language APIs, debug/task/terminal
contributions, ESM or arbitrary modules. `createTreeView` is partial; `when` is a restricted
grammar. The `vm` sandbox is not a hard OS boundary; process isolation plus explicit grants and a
trusted workspace are compensating controls. Widening any of these needs a new ADR and acceptance
evidence.

## ADR-014 — AI coding context, editor actions and reviewable proposals

**Status:** Accepted. **Date:** 2026-11-01.

**Context.** The existing CODE AI dock could stream chat and the agent could propose patches through
a tool loop, but editor actions were not first-class, context was assembled from renderer-cached
content, proposals were whole-patch only, and chat sessions/patches were not scoped to a workspace.

**Decision.**
1. **Context is collected in MAIN** from the real workspace, LSP, build and test services. The
   renderer may name a selection range/path, active file, tabs, mentions, source toggles and a search
   query; it cannot supply file bytes as trusted context. The shared budgeted context packer enforces
   priority, token caps and redaction; sensitive files are excluded even when explicit.
2. **Disclosure is a precondition.** The exact bundle plus a stable fingerprint is shown before the
   call; the action runner refuses if the rebuilt bundle's fingerprint differs. Chat uses the same
   review step.
3. **One verified provider path.** Editor actions call `CodeChatService.complete`, which uses the
   same provider registry, model verification and credential vault as chat/agent. No second key
   store and no provider-specific action code.
4. **Edit actions return proposals, never edits.** A strict JSON contract is parsed into
   `CREATE_FILE`/`REPLACE_FILE`/`DELETE_FILE` ops; malformed/prose answers are refused. The patch
   engine confines paths, rejects symlink/junction components, checks base hashes and dirty paths,
   snapshots before writing, rolls back on mid-sequence failure, persists per-file status and stores
   undo backups.
5. **Proposal state is durable and workspace-scoped.** Migration 31 adds `workspace_path`,
   per-file status JSON and `code_patch_backups`; chat sessions gain `workspace_path`. List/get/apply/
   reject/delete refuse another folder.
6. **A model answer is never an approval.** Files are written only by explicit per-file/Accept All
   actions; the model cannot invoke IPC or privileged main operations.

**Evidence.** `code-ai-service.test.ts`, `code-ai-proposal.test.ts`, `code-patch-service.test.ts`,
`code-chat-service.test.ts`, `patch-store.test.ts`, and the 10-journey
`tests/e2e/ai-coding.spec.ts` with a real local OpenAI-compatible provider. Matrix:
`AI_CAPABILITY_MATRIX.md`.

**Consequences / limits.** No live hosted-provider acceptance without a user key; no embeddings or
automatic dependency installs; no automatic application; prompt-injection mitigation is
data/instruction separation plus approval, not a hard model-security boundary. Widen context sources
or provider behaviour only with a new ADR and acceptance evidence.

## ADR-015 — Native multi-window ownership and per-window workspace services

**Status:** Accepted. **Date:** 2026-11-02.

**Context.** SXCLAW was built around one global `workspace.state` pointer. Every CODE service read
that pointer, event fan-out went to every BrowserWindow, and task/build/test/debug/LSP/terminal
state was singleton. A second native window would therefore have shared one project, leaked output
and replaced the first window's running work. The directive requires genuine independent project
windows, safe recovery and no cross-window file or privilege leakage.

**Decision.**
1. **One service bundle per native window.** `CodeWorkspaceService`, terminal, Git, tasks, LSP/DAP,
   formatter/linter, chat, context, patch, agent, AI actions, build scheduler, test runner and the
   extension host are constructed for the window that owns the project. Shared services are
   explicit and process-wide: SQLite, provider registry/credential vault, approvals, environment
   probing/composition, extension registry/configuration, app settings and the task ledger.
2. **Sender-derived identity, never renderer authority.** Every IPC handler is registered through
   one wrapper that resolves the `WebContents` sender to a managed window and runs the handler in
   that window's `AsyncLocalStorage` scope. `readWorkspace`, workspace trust, and service proxies
   resolve from that scope. A renderer-provided window id is display/focus data only; close
   responses are bound to the request id issued for that sender.
3. **Workspace trust is per project path.** The old single trust row is replaced by a bounded map
   (`workspace.trust.map.v1`) with a legacy-row fallback. Two windows cannot inherit each other's
   trust decision.
4. **One window per project by default.** `windows.openNew` focuses an existing window for the same
   realpath; `codefs.openFolder` refuses an explicit switch to a project owned by another window
   (`E-WINDOW-PROJECT-OPEN`) and focuses the owner. Concurrent editing of the same files is
   deliberately not claimed.
5. **Durable window records.** Migration 32 adds `code_windows` (`open`/`closed`, absolute project,
   bounds, timestamps, unique open project index). Normal quit leaves rows `open`; an explicit
   window close marks its row `closed`. Startup restores only open project rows whose folder still
   exists, skips project-less/duplicate/missing rows, and creates one blank window if nothing can be
   restored. Editor tabs/layout remain in the existing per-workspace UI state.
6. **Close is a save boundary.** Main asks the renderer for its real dirty count. Save All discards
   nothing and reports per-file failures; Cancel keeps the window; Discard is explicit. The same
   handshake gates app quit. Recovery restores views/state only, never tasks, terminals, debuggers
   or extension processes.
7. **Resource ownership.** Closing a window stops only its build/test runs, tasks, PTYs, language
   servers, debug adapters and extension hosts; a global app quit disposes every session before the
   database closes. No process is silently reattached after restart.

**Evidence.** `window-repository.test.ts`, `window-context.test.ts`, `code-patch-service.test.ts`
(review-without-duplicate), and `tests/e2e/multi-window.spec.ts` (11 journeys: isolation, layouts,
adaptive tools, concurrent tasks/builds/debug, AI proposal scoping, dirty close, VSIX settings,
create-in-new-window, light theme, missing project, restart recovery).

**Consequences / limits.** One window per project, so same-project concurrent editing is not a
supported policy. Some app-wide services remain explicitly shared (Android emulator,
cloud/gateway); preview servers are now per window (ADR-016). The service bundles duplicate
per-window LSP/extension hosts; bounded
process limits per window remain (4 extension hosts, task budget, LSP/DAP timeouts). OS-level
isolation is unchanged; this is process ownership and IPC authorization, not a security sandbox.

## ADR-016 — Per-window preview ownership and source-synchronized designer adapters

**Status:** Accepted (Session I). **Date:** 2026-11-02. **Supersedes** the shared-static-preview
consequence noted in ADR-015.

**Context.** The preview server was process-global and its `stop` was global, so a second project
window either shared the first window's server or stopped it. The directive requires independent
simultaneous previews, lifecycle tied to the owning workspace, sender-derived authorization, and a
real visual designer whose edits change source. It also forbids fake canvases or regex source
regeneration.

**Decision.**

1. **One `PreviewSession` per native window.** Each session owns its loopback `PreviewService`,
   preview `BrowserWindow`, port and optional designer document. The preview window is parented to
   its owner, sandboxed, origin-pinned (navigation and window-open denied outside the loopback
   origin) and closed with the owner. Closing one window stops only its server and preview; the
   other window's server keeps running. Workspace switch and window dispose stop the owning
   session's preview and clear its designer.
2. **Sender-derived preview authorization.** Preview start/stop/state IPC resolve the sending
   `WebContents` to its managed window through the ADR-015 `AsyncLocalStorage` scope. No renderer
   supplied window id selects a server.
3. **Designer previews are reconstructed, not executed.** The designer document is generated from
   the parsed source with scripts, iframes, objects, embeds, noscript, event handlers and unsafe
   URLs removed; it carries a restrictive CSP and a bounded bridge script. Project source is never
   loaded as a live page in the designer canvas.
4. **Adapter registry, source spans, constrained operations.** `designer-adapters.ts` registers
   format adapters behind a model-erased contract. The only round-trip adapter is `web-html`, using
   a source-spanned parser and text/attribute/inline-style/insert operations. Unsupported or
   malformed markup is read-only. No regex source regeneration and no DOM-to-source serialization
   of unrelated markup.
5. **Revisioned edits and stale/dirty refusal.** Documents carry a sha256 revision and the hash of
   the last disk content. An edit names its base revision; save names the expected revision plus the
   renderer's dirty Monaco paths, and writes through `CodeWorkspaceService.writeWorkspaceFile` with
   `expectedHash`. External edits, stale revisions and dirty buffers are refused rather than
   overwritten. Undo/redo snapshots are bounded to 100.
6. **Designer is part of save/quit semantics.** The native close handshake counts designer dirty
   state together with editor dirty state; Save All saves both. A designer save reloads the clean
   editor file and notifies the explorer.
7. **Unsupported frameworks are detection + blockers.** WinForms, WPF, Qt and Android markers
   produce named SDK/licence/host blockers and never a document, preview or capability level.
   `docs/implementation/DESIGNER_FRAMEWORK.md` records the required toolchains and smallest honest
   POC for each.

**Evidence.** `designer-adapters.test.ts` (registry selection and blocker detection),
`designer-html.test.ts` (spans, source preservation, sanitization, malformed read-only),
`tests/e2e/designer.spec.ts` (tree, script-free preview, visual selection, edits, undo, split/
viewport, save/reopen, external conflict, dirty Monaco refusal, malformed read-only, two-window
designers, native close Save All) and `tests/e2e/preview-multi-window.spec.ts` (two independent
preview servers; closing one leaves the other alive).

**Consequences / limits.** The web adapter is intentionally a constrained subset (no JSX/React,
external CSS rules, drag-and-drop or pixel-faithful browser rendering). The preview bridge is not a
hard security boundary; the compensating controls are script removal, CSP, sandboxing and loopback
origin confinement. Framework designers remain blocked until their native hosts/SDKs and licence
decisions exist. Preview crash diagnostics are local, redacted and bounded (`preview_renderer_gone`,
`renderer_process_gone` with the managed window id); no source or secrets are logged.

## ADR-017 — Bounded extension APIs and a secure sidebar webview runtime

**Status:** Accepted (Session J). **Date:** 2026-11-02. **Extends ADR-013; does not widen it beyond
this record.**

**Context.** Session F proved a scoped Tier-1 host with tree views, commands, configuration and
keybindings. Session J required genuine Uri/workspace.fs, output channels, Quick Pick/Input Box and
an isolated webview sidebar while preserving the extension boundary, multi-window ownership,
workspace trust and the Session F refresh fix. The risk is that "support more APIs" becomes an
unsafe workbench emulation, or that a webview becomes a privileged browser.

**Decision.**

1. **Permissions remain explicit and additive.** `output`, `ui` and `webviews` join the declared
   permission set. Only declared permissions can be approved; revoking stops the host first.
   Workspace filesystem access remains behind `workspace-read` **and** workspace trust, re-checked
   on every request.
2. **Uri is a bounded value type.** `Uri.file`, `Uri.parse`, `Uri.joinPath`, `with`, `toString` and
   `toJSON` support `file`, `http`, `https` and `untitled`; Windows drive paths and percent encoding
   are handled. `workspace.fs` accepts only `file:` and validates every path in main with realpath
   confinement, absolute/`..` refusal, symlink escape refusal and a 1 MB file cap. Write, rename and
   delete APIs exist only to return a named read-only refusal.
3. **Output channels are host-owned and window-owned.** The manager owns per-host channels and
   buffers (20 channels, 2,000 lines/256 KB each); the renderer mirrors those caps. `show` focuses
   the real Output bottom tab; `hide` collapses it when that channel is active; host stop, disable,
   workspace switch and window disposal emit disposal and clear the renderer. No channel is a fake
   log viewer.
4. **Prompts are real round-trips.** Quick Pick and Input Box requests cross typed IPC, appear in a
   modal SXCLAW dialog, and resolve the host's pending promise with the real selection/value or
   `undefined` on cancel. Input validation calls the extension's actual `validateInput` callback
   through a host RPC. Request ids are random UUIDs; the window that owns the manager is the only
   one that can answer. A command waiting on a prompt receives a bounded UI grace instead of being
   mistaken for a synchronous hang; a real infinite loop is still killed.
5. **Webviews are isolated edge documents, not renderer components.** A contributed sidebar view
   with `type: "webview"` gets a real `WebviewViewProvider`. Each host owns an ephemeral loopback
   HTTP server with a random path token; the document is served with a strict CSP, framed by
   `<iframe sandbox="allow-scripts">` without same-origin, and never receives Node, preload,
   Electron or IDE IPC. A tiny bridge provides `acquireVsCodeApi`, validated `postMessage` and
   message dispatch. Extension resources are served only from the package after an allowlist,
   size check and realpath confinement. Main blocks subframe navigation outside the loopback
   origin (including `data:` and public HTTP(S)); external link clicks are intercepted and reported.
   Messages are JSON-safe, ≤64 KB and at most 200 per 10 seconds in either direction.
6. **No second host.** The existing one-process-per-extension manager, sender-derived window scope,
   start/stop serialization, LRU host cap, tree refresh chaining and permission review stay
   authoritative. The new RPCs only add routes; they do not create a parallel extension runtime.
7. **Capability reporting is explicit.** Every installed package gets a capability report listing
   supported APIs, unsupported APIs and limitations. Status remains the five honest
   classifications; installation never implies compatibility.

**Evidence.** `extension-runtime-sandbox.test.ts` (Uri/fs/output/prompt/webview sandbox),
`extension-webview.test.ts` (token routes, CSP, bridge ordering, resource/traversal refusal),
`extension-contributions.test.ts` (typed tree/webview views), and three real-VSIX journeys in
`tests/e2e/extension-runtime.spec.ts` plus the measurement journey
`tests/e2e/extension-runtime-perf.spec.ts`. Screenshots are under
`.utim_tmp/shots/extension-session-j/`; measurements are in `.utim_tmp/perf/session-j.json`.
`EXTENSION_COMPATIBILITY_MATRIX.md` is the authoritative API table.

**Consequences / limits.** No webview panels, terminals, language/debug/task APIs, workspace edits,
file watchers, ESM, multi-root or cross-extension commands. `webview.retainContextWhenHidden` is not
implemented; switching away disposes the view. `localResourceRoots` cannot widen beyond the package.
`ignoreFocusOut` is accepted but dialogs stay modal. The `vm` sandbox and iframe are not hard OS
security boundaries; the compensating controls are process/host isolation, explicit grants,
workspace trust, the opaque-origin sandbox, CSP, tokenised resources, navigation blocking and
bounded messages. Widening any of these needs a new ADR, a real fixture and a complete Playwright
run.

## ADR-018 — Neutral workbench, intent-separated AI review and staged marketplace installs

**Status:** Accepted (Session K). **Date:** 2026-11-02.

**Context.** Session K required a professional developer workbench rather than a feature collection:
neutral dark/light/system themes, no forced AI diff takeover, real marketplace discovery and
trustworthy installation, and contextual project commands. The existing implementation had a navy
`.app-shell`/Aperture identity, an editor action that called `openPanel()` as soon as a proposal
existed, an Open VSX search with only 24 undifferentiated results and no detail/trust view, and a
registry install that wrote the package before any manifest-level permission review.

**Decision.**

1. **One semantic neutral system.** Charcoal/graphite/white surfaces, text and lines are defined in
   the centralized tokens; semantic hues remain only for error, warning, success, selection and
   diagnostics. `.app-shell`, Aperture tokens, Monaco, terminal, trust bar, icon rail, sidebars,
   dialogs and extension frames follow the same active theme. Dark, light and system preferences
   are persisted; system follows `prefers-color-scheme` live. Decorative navy gradients and
   purple/blue identity washes were removed.
2. **AI proposal existence is not diff visibility.** An editor action opens a compact floating
   disclosure/result card when the AI dock is collapsed; it never opens a second editor group,
   changes the active tab, or changes the Changes overlay. `openPanel()` is called only by an
   explicit Review Changes/Changes action. The proposal path refreshes the top-bar pending badge
   instead. Cursor, scroll, selection, tab and editor-group count are asserted unchanged in E2E.
3. **Marketplace is a real catalog client, not a fixture UI.** Open VSX-compatible search is
   paginated (`offset/limit`, real total, sort and category), bounded, deduplicated and rendered
   through a windowed result list. Details fetch the registry record and bounded README/changelog/
   license text from the registry origin; Markdown is rendered without raw HTML/scripts. Publisher
   verification is explicitly "Not provided by Open VSX"; ratings/downloads/versions are shown only
   when the registry supplies them; checksum presence is reported honestly.
4. **Installation has a manifest-level review boundary.** Clicking Review install downloads and
   extracts the archive into a short-lived, single-use staging directory, audits the real manifest,
   and returns declared permissions, tier, contributions, unsupported entries and compatibility.
   No package row or managed install is written yet. Confirm install consumes the token and moves
   the reviewed package through the existing atomic installer. Unsupported code manifests are
   refused during review. Tokens are random, single-use, expire after 10 minutes, are capped at
   three, and are bound to the requesting window in main.
5. **Contextual project commands use existing services.** A compact Project menu derives Build,
   Tests, Debug, Android and Designer actions from the real adaptive profile. Build calls the real
   build scheduler; Tests discovers real suites and refuses when no runner task exists; Debug/
   Android/Designer switch to their real panels. No row invents a task or a toolchain.
6. **Explicit non-scope.** Session K did not add OAuth/authentication providers, extension scoped
   secrets/state, or a `.vscode` settings/tasks/launch compatibility layer. Those require their own
   threat model and tests; no login UI or claim is present.

**Evidence.** `tests/e2e/professional-workbench.spec.ts` (neutral dark/light/system computed
surfaces; AI non-intrusion; real Node build + debugger routing), `tests/e2e/ai-coding.spec.ts`
(P0 proposal test), `tests/e2e/extension-marketplace.spec.ts` (pagination/virtualization, detail
metadata, sanitization, trust/checksum, staged permission review, real install, unsupported
refusal), `extension-service.test.ts` (catalog detail and staged install), and screenshots under
`.utim_tmp/shots/session-k/`.

**Consequences / limits.** Live `open-vsx.org` behavior was not exercised in this offline build;
the controlled registry proves the protocol and UI path. Code-signing/publisher authenticity is not
verified by a checksum. Session L later extended the staged boundary to updates with rollback;
package signatures, update channels and pinning remain open. Extension OAuth, secrets/state and
`.vscode` task/launch execution remain gaps (Session L added a bounded settings reader). The
workbench is neutral but not a visual-regression-certified or WCAG-audited design system.

## ADR-019 — Inline AI change presentation, one model registry and staged updates

**Status:** Accepted (Session L). **Date:** 2026-11-02.

**Context.** Session K removed automatic Changes opening but the only place to inspect a proposal was
still the large overlay. The IDE model menu also hid configured providers that had not completed a
generation probe, and an installed extension could still be updated through a one-click path that
skipped the staged manifest review. `.vscode/settings.json` was ignored.

**Decision.**

1. **Inline preview is a presentation layer over MAIN's real diff.** `codepatch.review` remains the
   source of before/after. The renderer computes only a bounded line map for display, paints removed
   lines red, renders exact proposed lines in read-only green Monaco view zones, and never edits the
   model. The source file is written only through the existing per-file apply guard. A buffer edit or
   model/disk mismatch invalidates the preview immediately. Multi-file proposals mark Explorer and
   each file shows its own preview when opened; navigation is never automatic. Hunk-level apply is
   not offered because the security boundary is per-file.
2. **The provider registry is the only model source.** IDE chat lists every enabled provider and its
   configured/discovered models; unverified models are visible but disabled and cannot be sent to
   (`E-CHAT-MODEL-UNVERIFIED`). A custom Base URL provider configured in Settings is therefore
   available without re-entering credentials. No second credential store or network model discovery
   is introduced.
3. **Updates use the install-review boundary.** The legacy `extensions.update` path refuses with
   `E-EXT-UPDATE-REVIEW`. `reviewRegistryUpdate` stages the registry archive, returns the real
   permission delta and compatibility, and copies the installed package plus record to a recoverable
   rollback location. Confirm uses the existing single-use/sender-bound token; an install failure
   restores the previous version automatically; explicit rollback restores files, row, enabled state
   and approved permissions. No package signature chain is claimed.
4. **Workspace settings are read-only and bounded.** `.vscode/settings.json` is parsed as JSONC and
   only the documented editor subset is applied to Monaco. Unknown keys are never rewritten; no
   project code/config is executed. `.vscode/tasks.json` and `launch.json` are explicitly out of
   scope until a trust-gated execution mapping exists.
5. **AI Chat polish is grounded.** Provider-grouped model selection, local/remote and capability
   indicators, verification state, and a live first-token/generating status come from real registry
   and stream state. No tool activity is invented for a plain completion.

**Evidence.** `inline-diff.test.ts`, the inline/multi-file/provider-switch journeys in
`ai-coding.spec.ts`, `vscode-config.spec.ts`, `extensions.spec.ts` review/rollback UI, and
`extension-service.test.ts` staged update/rollback. Screenshots under
`.utim_tmp/shots/session-l/`.

**Consequences / limits.** Hunk-level acceptance, extension authentication/providers/secrets/state,
`.vscode` tasks/launch, live open-vsx.org and hosted-provider acceptance, package signatures and
formal WCAG/visual-regression certification remain open. The VM/iframe and renderer are not OS
security boundaries.

## ADR-020 — Scoped extension identity/state, local auth, bounded workspace execution and hunk transactions

**Status:** Accepted (Session M). **Date:** 2026-11-03.

**Context.** Session L left extension authentication/secrets/state, `.vscode` tasks/launch and
hunk-level AI approval open. The extension host already runs in a disposable utility process with
typed parent RPC and no app secrets; the patch engine already owns source integrity.

**Decision.**

1. **State and secrets are extension-scoped at the MAIN boundary.** Secrets use the existing
   encrypted store under a deterministic reference hashed from extension id + key; SQLite keeps only
   an index for uninstall cleanup. Mementos are JSON in `extension_state`, keyed by extension,
   scope and workspace id, with size/key caps. The host receives only its own snapshot and writes
   through typed RPC; secrets never enter renderer state or logs.
2. **One real local auth provider, no fabricated external one.** `sxclaw.local` implements
   authentication.getSession/getAccounts/removeSession/onDidChangeSessions behind a new
   `authentication` permission. A per-extension consent decision is required, scopes are limited to
   `profile`/`email`, tokens are opaque 256-bit values in the encrypted store, metadata contains only
   a token reference, sessions expire after 8 hours, and another extension cannot read or remove
   them. Production uses a native consent dialog; E2E uses an explicit decision seam. External OAuth
   registration/PKCE is not claimed.
3. **Workspace tasks are argv-only and trust-gated.** `.vscode/tasks.json` `type: process` entries
   become detected tasks through the existing runner; cwd/env/variables are validated in MAIN,
   env stays out of renderer state, and unsupported tasks are refused with notes. Shell tasks,
   dependencies and background readiness are not silently approximated.
4. **Launch configurations map only where a real adapter exists.** Node/pwa-node launch configs map
   to `node-inspector`; preLaunchTask runs through the managed runner and must pass before DAP launch.
   Other types/requests are skipped by name. No fallback debugger is selected.
5. **Hunk decisions are one reviewed transaction.** MAIN computes stable hunk ids from the real
   before/after, persists captured source/hash and decisions, requires every hunk to be decided, and
   applies accepted hunks to the original source in one atomic write through the existing
   backup/undo path. Pending hunks are never implicitly accepted; a changed source refuses with
   `E-PATCH-HUNK-STALE`. Incremental apply/rebasing is deliberately not offered.

**Evidence.** `extension-runtime-state.test.ts`, `extension-sandbox-state.test.ts`,
`extension-auth-service.test.ts`, extension-runtime E2E (state/secret/auth/restart/two-window),
`vscode-tasks.test.ts` + config E2E, `vscode-launch.test.ts` + launch E2E with failed pre-launch,
`code-hunk-diff.test.ts` + patch-service hunk tests + AI hunk E2E.

**Consequences / limits.** External OAuth/OIDC/PKCE, provider registration, cloud state sync,
shell/dependency/background tasks, non-Node launch mappings, incremental hunk rebasing and P5
certification remain open. `vm`/iframe are not hard OS boundaries.

## ADR-021 — Dependency graphs on the managed runner, reviewed shell execution, Python launch and grounded AI activity

**Status:** Accepted (Session N). **Date:** 2026-11-03.

**Context.** Session M shipped process tasks, Node launch and hunk-level AI, but no task
dependencies/readiness, shell tasks, problem matchers, Python launch mapping, Node attach or typed
chat activity. The environment gained Node 24 and Python 3.12 with debugpy 1.8.22; .NET/C++/Android/
Flutter toolchains remain absent.

**Decision.**

1. **One runner, no second dependency engine.** `.vscode/tasks.json` dependencies are metadata on
   the existing `CodeTask` and `CodeTaskService` executes the graph through the same `#launch`
   lifecycle, budget, queue, output caps, cancellation and history. Sequence order awaits each
   prerequisite; parallel dependencies use `Promise.all` under the existing budget. Memoised node
   promises guarantee one launch per id. Missing labels and cycles are refused before a child starts;
   a failed/stopped prerequisite prevents the dependent from starting.
2. **Readiness is a declared marker, not a spawn event.** `$tsc-watch` maps to its documented
   marker; a custom `problemMatcher.background.endsPattern` is accepted only as a literal fragment
   (anchors/escaped slashes tolerated, regex metacharacters refused). `runUntilReady` owns the
   process; dependent work starts only after the marker. Background processes started by a graph are
   stopped when the graph settles.
3. **Shell execution has a separate consent boundary.** Shell tasks are displayed but refused unless
   the user approves the exact command in an in-app dialog. Workspace trust is still required. MAIN
   executes `cmd.exe /d /s /c` (Windows, verbatim argv) or `/bin/sh -c` (POSIX) through the same
   process owner; no command is concatenated from model/user input, and `args` on shell tasks are
   refused in favour of one reviewed command line.
4. **Problem matchers are a closed set.** Only `$tsc`, `$tsc-watch`, `$gcc` and `$eslint-stylish`
   are parsed. Workspace JSON cannot supply a regex. Diagnostics are path-confined, bounded,
   position-converted and published to the shared Problems panel; a new run clears that task's old
   diagnostics.
5. **Python and Node attach map to real adapters.** `python`/`debugpy` launch configs map to the
   registered debugpy adapter with a validated interpreter, env, cwd, args and preLaunchTask.
   Node attach accepts exactly one validated loopback inspector endpoint and detaches without
   killing. Other types/configs are skipped by name.
6. **AI activity is emitted only for real operations.** Chat emits model/context/request/complete
   events from the actual service path; agent tool rows are derived from the real tool name and
   parsed safe fields (path, query, task id, change count), never file contents or hidden reasoning.

**Evidence.** `code-task-orchestration.test.ts` (real processes: sequence, failure, cycle, background
readiness/death, shell approval, diagnostics, cancellation, six-run soak), `code-task-problems.test.ts`
path/matcher cases in the same suite, `vscode-tasks.test.ts`, `vscode-launch.test.ts`,
`agent-tool-activity.test.ts`, `external-auth-pkce.test.ts`, `code-chat-service.test.ts` activity
assertions, and real E2E `task-orchestration.spec.ts`, `python-debug.spec.ts`,
`node-attach.spec.ts`, `ai-coding.spec.ts` activity rows.

**Consequences / limits.** Task `dependsOn` across included files, platform overrides, shell args,
arbitrary matcher regexes, Python attach, non-Node launch mappings, source maps/runtimeExecutable,
external OAuth and formal certification remain open. .NET/C++/Android/Flutter acceptance remains
toolchain-blocked.

## ADR-022 — Python attach ownership, task identity and probe-gated readiness

**Status:** Accepted (Session O). **Date:** 2026-11-03.

**Context.** Session N mapped Python launch but deliberately refused attach. Task labels were unique
per source but references could be ambiguous across sources. The Languages panel exposed toolchain
health but could render a readiness card before the environment probe ran, and AI chat activity
could be clipped by the floating layout.

**Decision.**

1. **Python attach connects to the target's own debugpy adapter.** `python -m debugpy --listen`
   starts the adapter/listener; SXCLAW opens its DAP client directly to the validated loopback port.
   It owns the DAP connection, not the adapter or debuggee. The attach request is started, breakpoints
   configured, `configurationDone` sent to release the waiting target, then the attach response is
   awaited (awaiting first deadlocks). Disconnect sends `terminateDebuggee:false`; no child is killed
   because none is owned. Duplicate and missing-listener cases are typed refusals.
2. **Task identity is source-qualified, and references must be unambiguous.** `CodeTask.id` remains
   the stable identity. Human label references resolve by exact id, then by label; two matches throw
   `E-TASK-AMBIGUOUS`. Cross-source dependencies use the explicit `task:<detected-id>` form and are
   resolved against the full detected list; missing ids refuse before execution.
3. **Readiness is withheld until real probes answer.** The readiness model consumes environment,
   IDE/LSP, .NET, native, Android and Flutter probes. A missing essential tool is `blocked`; a runtime
   without an SDK is `partial`; discovery-only is never `ready`. The card is not shown while the
   environment probe is in flight, so “missing” cannot be an artifact of an unrun probe.
4. **AI activity is a compact strip outside the transcript.** Chat activity rows stay visible without
   pushing the reply out of the scroll area; the transcript re-pins after the strip changes height.
   Labels use the provider label + model id, never the internal UUID ref.

**Evidence.** `python-attach.spec.ts` (real target, breakpoint, variable, continue, safe detach,
missing listener, duplicate), `vscode-launch.test.ts`, `code-task-orchestration.test.ts` (qualified
dependency, ambiguous label), `task-graph.test.ts`, `toolchain-readiness.test.ts`, `visual-baseline`
(10 deterministic screenshots), `accessibility.spec.ts`, `performance.spec.ts`.

**Consequences / limits.** Python attach is loopback-only. Cross-file `dependsOn` and arbitrary
matcher regexes remain unsupported. Readiness reports existing probes; it does not add an arbitrary
path-picker or install anything. The visual baseline is checksum-recorded, not a perceptual-diff
certification. Formal WCAG certification is not claimed.

## ADR-023 — Perceptual visual gate and non-blocking debugger launch

**Status:** Accepted (Session P). **Date:** 2026-11-03.

**Context.** Session O established a ten-image baseline but no comparison gate, and its own
screenshots were overwritten by each capture. Separately, repeated debugger launches measured 12.2 s,
suspected to be environment variance. Instrumentation proved it was the `DAP_STOP_TIMEOUT_MS` wait.

**Decision.**

1. **A debugger launch only waits for an initial stop when a stop is possible.** If
   `stopOnEntry` is false and no breakpoint was supplied, the session is returned `running`
   immediately; later DAP `stopped` events still update the session. The wait remains for entry
   stops and breakpoint launches and is bounded at 1.2 s, not 12 s. No timeout was inflated.
2. **The model-sync effect no longer depends on `dirty`.** Typing updates dirty; reading it through a
   ref prevents an all-open-model content comparison on every keystroke.
3. **Visual regression uses a dependency-free perceptual comparator.** `scripts/visual-compare.mjs`
   decodes the 8-bit RGB/RGBA PNGs with `node:zlib`, validates dimensions, compares per-channel with
   a tolerance, and writes diff PNGs plus a JSON report. It fails above 1% changed pixels.
4. **Baselines change only by explicit approval.** `--approve --reason` is required and writes an
   `approval.json` containing the comparison result and reason. A normal run writes `current/` and
   never touches `baseline/`.
5. **Captures are stabilized** at fixed bounds, isolated profile, reduced motion, no-animation CSS,
   dismissed toasts and a parked mouse. Session P approved the intentional contrast-token change after
   all ten views passed (max 0.82% changed).

**Evidence.** `soak.spec.ts` (debugger 668/562/563 ms; lock <4 s), `performance-instrumented.spec.ts`,
`typing-benchmark.spec.ts`, `accessibility.spec.ts` (contrast/scaling), `visual-baseline.spec.ts` +
`visual-compare` report/approval, `docs/perf/session-p-*`.

**Consequences / limits.** Marketplace/webview/multi-window/Python/inline-AI images are still missing;
the 30-tab typing cost is only partially attributed; no perceptual CI job is wired; full WCAG
certification is not claimed. `node:zlib` decoding supports the app's non-interlaced 8-bit captures,
not arbitrary PNGs.

## ADR-024 — Visual coverage expansion, editor lifecycle and measurable input latency

**Status:** Accepted (Session Q). **Date:** 2026-11-03.

**Context.** Session P left thirteen critical views uncaptured, defined typing only as a batch
duration, and had no 100-cycle soak. The Q soak exposed a real editor lifecycle defect.

**Decision.**

1. **The visual gate scans current PNGs and compares every view.** Additional captures write a PNG
   plus a sidecar (`view`, `theme`, `fixture`, `expected`, dimensions, SHA-256). The comparator no
   longer depends on a hand-maintained manifest; a new view fails until explicitly approved.
2. **Baseline approval remains explicit.** `--approve --reason` copies current PNGs and records the
   pre-approval result. Session Q added Marketplace (browse/detail/permission/installed/unsupported),
   extension tree/configuration/webview, Python debugger, two real windows, and inline AI red/green
   plus hunk decisions. The original ten remain byte-comparable and protected.
3. **Typing is reported as per-key input-to-render, not batch duration.** The renderer measures keydown
   to the first painted view line; Playwright's full `keyboard.type` duration is recorded separately.
   The AI-streaming case repeats the per-key measurement with 30 models and an active stream.
4. **Close the last tab, dispose the Monaco instance.** The editor surface is conditionally unmounted
   when `activeTab` becomes null; keeping `editorRef` caused the next file to attach to a detached
   canvas. The instance is disposed and the ref cleared, and the create effect re-runs when a tab
   returns.
5. **The 100-cycle soak is an explicit schedule.** 30 task cycles, 20 editor open/close, 20 project
   switches, 10 debugger launch/disconnect, 10 AI session create/delete and 10 edit/save cycles; real
   resources are recreated/cleaned at checkpoints. Extension-host/webview and preview-server repeats
   remain a named gap.
6. **Marketplace scale uses a deterministic 5,000-record fixture** through the production parser,
   pagination and virtualized renderer; it is never presented as live inventory.
7. **Windows secret writes retry transient sharing violations.** A full-suite load reproduced
   `EPERM` on the temp-file rename used by `EncryptedFileSecretStore`. `atomicRename` retries
   `EACCES`/`EBUSY`/`EPERM` on Windows only, five attempts with 30 ms exponential backoff
   (0.47 s total), while every other platform/error fails immediately. Atomic replace semantics are
   unchanged: the synced temp file is renamed over the destination.
8. **LSP shutdown waits for the real child before any kill.** The final Playwright run's soak
   reproduced a newly spawned Node debuggee dying 46 ms after `starting`. The last language servers
   from closed tabs were shutting down at that moment; `child.kill()` on a just-exited server can
   target a recycled Windows PID. The stdio transport now waits up to 500 ms for the child's own
   exit (after the LSP `exit` notification) and kills only a child whose `exitCode`/`signalCode` is
   still null. `IdeService` no longer issues a second PID kill.

**Evidence.** `visual-compare.test.ts` (identical, changed, dimension, corrupt, missing, approval
reason), `visual-baseline.spec.ts` + additional production E2E captures, `visual:compare` 23/23,
`performance-instrumented.spec.ts`, `typing-benchmark.spec.ts`, `ai-typing-stream.spec.ts`,
`marketplace-scale.spec.ts`, `soak-100.spec.ts` (failed before the LSP fix, passed after),
`atomic-rename.test.ts` (retry/backoff/permanent/non-Windows), `docs/perf/session-q-*`,
`ACCESSIBILITY_FINDINGS.md`.

**Consequences / limits.** Perceptual comparison is still a pixel-count gate (1% tolerance, channel
12), not a human semantic audit; the supported PNG subset is 8-bit non-interlaced RGB/RGBA. The editor
lifecycle fix disposes/recreates Monaco when the last tab closes (a small cost, bounded by tab churn).
The 100-cycle RSS rise is recorded, not classified as a leak. The rename retry adds at most 0.47 s on
a transient Windows failure and does not hide permanent I/O errors. LSP shutdown can add up to 500 ms
per unresponsive server, run in parallel across the workspace's sessions.
