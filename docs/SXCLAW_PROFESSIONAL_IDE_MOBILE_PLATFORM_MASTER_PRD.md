SXCLAW PROFESSIONAL IDE & MOBILE DEVELOPMENT PLATFORM
MASTER PRODUCT REQUIREMENTS DOCUMENT
Version 1.0 | Prepared 30 October 2026 | Format: UTF-8 plain text
Status: Proposed product specification; implementation baseline unverified

SESSION AH IMPLEMENTATION ANNOTATION (2026-11-07)
The full product is under Project Titan audit, including Automation and Voice in addition to this IDE/mobile PRD.
Current source-backed inventory: docs/implementation/SESSION_AH_MASTER_CAPABILITY_MATRIX.json (87 feature rows).
AH repaired sender/media/approval/recording boundaries, schedule cancellation/cron/model identity and false-positive
completion verification. Regression-03:5888 unit pass/6 skips;16 targeted source Electron pass;10 new AH packaged
safety tests pass. These are scoped evidence, not full-product completion. Account isolation, browser/desktop scope,
physical speech and cross-pillar acceptance remain open. Full release NO-GO. See SESSION_AH_TITAN_ACCEPTANCE.md.
The normative requirements below remain in force; historical milestone totals do not supersede actual acceptance.

DOCUMENT CONTROL
Product: Professional Development Platform within the existing SXCLAW Electron app.
Requested repository: C:\Users\SIDHU\Documents\NEWAP
Requested canonical repository destination: docs/SXCLAW_PROFESSIONAL_IDE_MOBILE_PLATFORM_MASTER_PRD.md
Delivered format: .txt, as explicitly requested by the user. This document can later be copied into the canonical .md path; no repository file has been modified.
Audience: product owner, desktop platform engineers, language/tooling engineers, mobile engineers, security reviewers, QA, design, and release engineering.
Normative words: MUST is a release requirement; SHOULD may be waived only with a recorded reason; MAY is optional. Proposed module paths are logical boundaries, not claims about current files.
Evidence labels: VERIFIED EXTERNAL = supported by cited official documentation; USER-REPORTED = supplied in the prompt; PROPOSED = a design decision in this PRD; UNVERIFIED = requires repository or runtime inspection.
Research references [R01]-[R30] resolve to official URLs in section 30. Research does not constitute a working integration, redistribution authorization, or a legal clearance.

CONTENTS
01. Executive summary and implementation status
02. Vision, principles, goals, non-goals, and success measures
03. Personas, use cases, and end-to-end journeys
04. Scope, support levels, language and platform matrices
05. Existing-product discovery and migration strategy
06. System architecture, process boundaries, and contracts
07. Universal project system and creation lifecycle
08. Editor, language services, navigation, terminal, and Git
09. Project template catalog and complete baseline file structures
10. C#/.NET and C++ professional development
11. Visual designers and source round-trip specifications
12. Native Android platform
13. Flutter platform
14. Android emulator and physical device management
15. Extension ecosystem and compatibility
16. Toolchain, SDK, dependency, and download management
17. Unified build, run, debug, test, and packaging
18. AI-assisted project development
19. Screen-by-screen UX and accessibility
20. Security, trust, privacy, and recovery
21. Performance, installation, updates, and resource budgets
22. Competitive feature gap analysis
23. Dependency-aware implementation roadmap
24. Verification strategy and acceptance scenarios
25. Release gates and Definition of Done
26. Risks, mitigations, and external dependencies
27. Open questions and decision register
28. Architecture and lifecycle diagrams
29. Implementation-readiness report
30. Research sources and prompt coverage map

======================================================================
01. EXECUTIVE SUMMARY AND IMPLEMENTATION STATUS
======================================================================

SXCLAW will extend its existing Code workspace into a project-oriented development platform. A developer will create or import a real project, select or install a compatible toolchain, edit with language intelligence, build, run, debug, test, and package without leaving SXCLAW for ordinary supported workflows. Android and Flutter development will share SDK, device, process, and artifact infrastructure while retaining their distinct build, debugging, and hot-reload behavior.

The product is not a new shell around unrelated IDE windows. Its own project graph, build orchestration, editor, debugger, test explorer, device manager, and permission model must present a coherent experience. External tools remain legitimate implementation dependencies. An external Qt Designer launch is an explicitly labelled integration and is not equivalent to an embedded SXCLAW designer.

The supplied context reports existing Agent, Computer, Code, Meetings, Settings, authentication, AI providers, SDK management, extensions, editor, and terminal capabilities. None was inspected: only the supplied prompt was available in this workspace; the Windows repository and named development documents were not accessible. Therefore this PRD does not declare any SXCLAW feature complete, infer an editor library, name an existing state framework, or assert an IPC implementation. Every target capability remains UNVERIFIED until milestone M0 produces evidence.

Architecture strategy: retain the existing Electron shell and identity; introduce typed facades around reusable existing services; isolate tool execution from renderer code; implement standards-based language/debug bridges; use ordinary project files and official CLIs; keep SDKs and system images optional. Choose extension-host technology only after an integration spike. Do not replace the entire application merely to gain extension compatibility.

Highest-risk work includes executable VS Code API compatibility, Kotlin/Android semantic tooling and debugging, native designer round-trip editing, and the isolation of untrusted project/extension code. Full Visual Studio, Android Studio, or JetBrains parity is not a release promise. Advanced preview, inspection, profiling, and extension APIs have separate gates.

Deliverable boundaries: this is a detailed PRD and engineering specification, not a tested implementation. CLI sequences below are adapter requirements or examples to validate against pinned versions. No SDK was downloaded, no template was built, and no designer or emulator was run while preparing this document.

======================================================================
02. VISION, PRINCIPLES, GOALS, NON-GOALS, AND SUCCESS MEASURES
======================================================================

2.1 Product principles
P01. Preserve existing SXCLAW workflows and visual identity. Code-area enhancements must not break Agent, Computer, Meetings, login, settings, or provider selection.
P02. Local projects remain usable outside SXCLAW. Build manifests, lockfiles, sources, wrappers, and tests are ordinary ecosystem files.
P03. Capability claims are evidence-based per operation, host, target, and version. Syntax coloring does not imply debugging support.
P04. No mandatory giant toolchain bundle. Install only components selected by the user or already authorized by policy.
P05. A project is ready only after its actual restore/build or interpreted validation succeeds. A folder tree alone is not success.
P06. Human and Agent actions use the same project services, authorization checks, journaling, and observable job results.
P07. Preserve user data on every failure. Never reset a repository, overwrite unknown files, or delete externally managed SDKs as automatic repair.
P08. Show concrete limitations at the point of selection, before download or project creation.

2.2 Goals and proposed measured outcomes
G01. All certified templates pass clean-machine create, validate/build, run, test, reopen, and applicable packaging tests on their listed host/target combinations.
G02. At least 90% of observed first-time users complete the core supported create-to-run journey without another IDE, excluding deliberate license and OS setup steps. Pilot sample: at least 20 participants; report denominator and failure causes.
G03. All destructive, global, privileged, secret-exporting, and externally publishing actions have explicit authorization and auditable scope.
G04. Every certified debugger stops at a source breakpoint, shows variables, steps, resumes, and releases its process on the fixture suite.
G05. All certified mobile flows install and launch on a real official emulator; physical-device certification requires real hardware.
G06. No feature is labelled fully supported solely because a dependency installed or a mocked UI test passed.
G07. Core editing/building can work offline after prerequisites are cached. Cloud AI and uncached package retrieval clearly show network requirements.
G08. Existing workspace smoke tests remain green on every milestone; unacceptable regressions block feature promotion.

2.3 Non-goals for initial releases
Not included in initial certification: arbitrary Visual Studio extension compatibility; unrestricted Microsoft Marketplace access; complete JetBrains plugin compatibility; embedded Android Studio internals; every Compose/XML preview or profiler feature; arbitrary custom WinForms control design-time code; automatic App Store/Play publishing; iOS builds on Windows/Linux; arbitrary cross-compilation; live collaborative editing; remote SSH/container workspaces; kernel/driver debugging; production database administration; automatic code-signing identity procurement.
These are explicit exclusions or later research tracks, not capabilities hidden behind nonfunctional buttons. Adding one requires its own requirements, permissions, licensing, and tests.

======================================================================
03. PERSONAS, USE CASES, AND END-TO-END JOURNEYS
======================================================================

Persona A: student or first-time developer, unfamiliar with PATH and SDK versions. Needs a working template, small downloads, explainable errors, and low-memory settings.
Persona B: professional desktop/backend developer. Imports existing solutions, selects compilers, debugs multi-project code, manages dependencies, and produces artifacts reproducibly.
Persona C: Android/Flutter developer. Needs compatible build tools, fast edit-run cycles, AVD and USB targets, logs, breakpoints, tests, and signing separation.
Persona D: AI-assisted builder. Wants multi-file changes with review, rollback, project context, and bounded execution.
Persona E: maintainer/security administrator. Needs managed registries, provenance, policy overrides, auditability, and deterministic recovery.

J01 — New Python project
User opens Code > New Project > Python Console, selects destination and interpreter. SXCLAW shows detected runtimes and download size if needed, previews files, obtains required consent, creates an isolated environment, restores declared packages, executes a smoke test, and opens main.py. Run uses that interpreter. Reopening restores tabs and interpreter selection; a missing interpreter shows Repair, not a fallback to an unrelated global installation.

J02 — Imported C# solution
User opens a folder containing a solution. Restricted Mode initially displays source without executing project evaluation. On trust, SXCLAW invokes the selected .NET/MSBuild provider, identifies projects/references/configurations, restores dependencies, and reports incompatibilities. User selects startup project, sets a breakpoint, builds Debug, inspects variables, runs tests, and publishes an explicitly selected runtime artifact.

J03 — Native Android first run
User selects Kotlin Compose, application ID, SDK baseline, and directory. A compatibility plan identifies JDK, Gradle wrapper, AGP, Kotlin/Compose, platform and build tools. Device Manager offers a compatible installed physical or virtual device; if absent, user selects an official profile and image. After license/download consent and virtualization validation, SXCLAW creates/starts the AVD, builds Debug APK, installs, launches, opens Logcat, and starts a certified debugger when available. Each stage has its own status and retry scope.

J04 — Flutter iteration
User creates a Material app, selects a target, runs in debug mode, changes a widget, and invokes Hot Reload. The existing state survives when Flutter supports that change. Hot Restart is separately available and warns that application state resets. Native-plugin changes request a full rebuild. Tests and APK/AAB packaging use Flutter's own tooling.

J05 — Visual designer round trip
User opens a supported WinForms form, drags a Button into a layout container, edits text, assigns a Click handler, saves, builds, closes, and reopens. The control tree, properties, event wiring, and user-authored handler survive. Unsupported source constructs show an accurate read-only warning; SXCLAW never silently rewrites them into a lossy model.

J06 — AI build repair
User asks Agent to fix a build failure. Agent receives selected project context and redacted diagnostics, proposes file diffs, and requests scoped approval. SXCLAW checks file versions before applying. The approved build runs, results return to the Agent, and the change summary identifies tests actually run. Rollback restores only Agent-owned edits unless conflicting later edits require reconciliation.

J07 — Interrupted setup
A network drop interrupts an Android image download. The editor remains usable. Downloads shows the failed package, bytes retained, and retry. Compatible cached ranges resume where supported; otherwise the download restarts transparently. No partial install appears in the usable toolchain list. Existing SDKs remain intact.

======================================================================
04. SCOPE, SUPPORT LEVELS, LANGUAGE AND PLATFORM MATRICES
======================================================================

4.1 Support vocabulary
FULL: certified create/import, edit, restore, build/validate, run, debug where meaningful, test, package where meaningful, and reopen for the exact declared combination.
PARTIAL: usable subset with missing operations named individually; e.g. Kotlin build/run without certified semantic refactoring or Android debugging.
UNSUPPORTED: no execution guarantee; source may still be opened as text.
PLANNED is a separate lifecycle value, never a synonym for FULL. All targets in this PRD are planned until evidence exists. SQL does not need an executable debugger to be full for a declared query-workspace scope.

Capability record dimensions: template ID/version, host OS/architecture, target OS/architecture, runtime/compiler/version range, framework, provider, operations, restrictions, evidence build, last verification time, license decision, release channel. UI must show status by operation rather than infer everything from one badge.

4.2 Proposed release waves
Core: safe project foundation, editor, tasks, build/run/test, Git, JS/TS, Python, C/C++, .NET console/library/API, Rust, Go.
Mobile: native Android build/device cycle, Flutter cycle, compatible debugger providers, mobile packaging.
Professional: deeper solution import, Qt, WinForms/WPF designers, expanded Java/Kotlin/PHP/SQL and extension compatibility.
Release waves are prioritization, not omissions. No wave is GA until its promised subset meets section 25.

4.3 Language/framework template matrix
Language | Planned templates | Primary pipeline | Important restrictions
C | console, static/shared library, unit-test; optional GTK desktop | CMake + GCC/Clang/MSVC + CTest | GUI toolkit optional; no universal web/mobile template.
C++ | console, library, Qt Widgets, Win32 desktop, test | CMake; MSBuild import | Win32 Windows-only; Qt separate install/license; ABI-specific dependencies.
C# | console, class library, ASP.NET Core API/web, WinForms, WPF, test | dotnet/NuGet/MSBuild | Windows UI run/design Windows-only; no implied MAUI support.
Python | console/package, FastAPI backend, Tkinter GUI, test | venv + pip + pyproject | Packaging is wheel/sdist by default; optional executable bundler is separate certification.
Java | console/library, JUnit test, Spring Boot backend, JavaFX GUI, Android XML | Gradle/Maven + JDK | JavaFX and backend frameworks optional; Android runtime differs from desktop JVM.
Kotlin | JVM console/library/test, Ktor backend, Android Compose/XML | Gradle + JDK | Android semantic tooling/debugger has independent certification; multiplatform deferred.
Dart/Flutter | Dart console/package/test; Flutter Material/Cupertino app, package, plugin | dart/flutter + pub | Native target toolchains required; no Windows-host iOS build.
JavaScript | Node console/library/API, browser app, Electron desktop, tests | npm-compatible provider | Browser and Node debugger contexts differ; package scripts execute code.
TypeScript | Node CLI/API/library, React web, Electron desktop, tests | package manager + tsc/bundler | Source maps required; template pins framework tooling.
HTML/CSS | static website, responsive multi-page, web-test | local preview + validation | No native EXE output; JS optional.
Rust | binary, library, tests, optional desktop via Tauri | Cargo/rustup | Tauri adds web/native tooling; cross-linkers required for cross-targets.
Go | CLI, module/library, HTTP API, tests | go build/test | CGO and native libs limit cross-compilation; GUI later candidate.
PHP | CLI/library, web/API, tests | PHP + Composer | Server-runtime deployment; no default standalone EXE.
SQL | SQLite query workspace, PostgreSQL migrations, schema/test fixtures | database provider | No compiler or general-purpose executable; queries may mutate external data.
Additional practical candidates | Bash, PowerShell, YAML/JSON/TOML, XML, Markdown; later Swift, Ruby, R, Lua, Zig | language/provider-specific | Config languages in Core; other runtimes after demand, licenses, and integration evidence.

4.4 Host-target policy
Windows x64: initial baseline proposal; C#/WinForms/WPF/Win32, MSVC, JVM, Python, Node, Rust, Go, Android and Flutter Android/web/Windows where upstream tools allow.
macOS arm64: later certification; Clang, .NET non-Windows UI, common runtimes, Android, Flutter Android/web/macOS; iOS requires Xcode and Apple signing. No WinForms/WPF designer.
Linux x64: later certification; GCC/Clang, common runtimes, Android with KVM prerequisites, Flutter Android/web/Linux. MSVC and Windows desktop designer unavailable locally.
Windows ARM64, Linux ARM64, macOS Intel: explicit evaluation tracks, not inherited from x64 certification. Emulator image ABI and host support must be validated independently.
OS minimum versions follow the intersection of the selected Electron, compiler, SDK, debugger and target requirements; M0/M1 freeze the tested build numbers. Do not invent a broad OS guarantee before this validation.
Cross-build support is per provider. Successful cross-compilation is not equivalent to the ability to run or debug the target locally. Flutter support is version-dependent [R12]; .NET artifact targets use explicit runtime identifiers [R19].

======================================================================
05. EXISTING-PRODUCT DISCOVERY AND MIGRATION STRATEGY
======================================================================

BASE-001: Before architectural sign-off, read memory.txt, RESUME_HERE.md, docs/ide-expansion-plan.md, recent session reports, PRDs, architecture notes, package manifests and lockfiles, Electron entry/preload code, routing, state/storage, provider/authentication boundaries, extension service, SDK installer, editor and terminal implementations. Record exact repository commit and file paths. Reports are leads, not proof of completion.
BASE-002: Create a feature audit: reported behavior; implementation location; real execution test; security review; decision (reuse, extend, wrap, replace, defer); owner; migration risk. Missing source is labelled missing, never fabricated.
BASE-003: Preserve current user profiles, auth sessions, providers, editor state, extension records, SDK paths, and workspace settings. Create versioned migration fixtures from anonymized prior formats.
BASE-004: Introduce new functionality behind Code-workspace capability flags. Reuse existing navigation, styling tokens, settings hierarchy, notification center, secrets service, and provider identity where safe.
BASE-005: Use an adapter/strangler approach: existing APIs behind facade interfaces first; one service owner per process/filesystem/terminal/SDK concern. Remove old paths only after callers and migration tests move.
BASE-006: Rollout must support disabling a new subsystem without corrupting workspace files. Downgrade reads last supported schema or opens read-only with recovery guidance; never attempts an undocumented reverse migration.
BASE-007: Existing .vscode settings/tasks/launch files are imported through a documented subset; original files remain unchanged unless explicitly edited. Unknown settings are preserved, not advertised as functional.

Acceptance: open a pre-expansion fixture; preserve auth/provider and navigation behavior; edit/save in old workspace; migrate and reopen in new workspace; disable feature flags; verify files and state checksums. Sign-off requires actual runtime evidence.

======================================================================
06. SYSTEM ARCHITECTURE, PROCESS BOUNDARIES, AND CONTRACTS
======================================================================

6.1 Proposed logical topology
Existing Electron main process: window lifecycle, OS dialogs, app update, secure preload registration and broker startup. It must not parse large workspaces or run compiler logic synchronously.
Renderer: existing shell and Code UI, editor views, command palette, panels, state projections. Node integration disabled; context isolation and sandboxing enabled where supported; no generic execution IPC [R01].
Preload: narrow validated command/event bridge. Expose application actions, not raw ipcRenderer, filesystem objects, or child_process.
Workspace broker: project graph, trust policy, operations, task scheduling, filesystem journals, diagnostics aggregation. Separate utility/service process where compatible with current architecture.
Workers: file search/index, language servers, debug adapters, test adapters, toolchain installer, extension hosts, design hosts. Large or untrusted work never runs inside the UI thread.
External processes: actual CLIs, user apps, PTYs, emulator, ADB, Gradle daemons, native designer. All owned child lifetimes are tracked. ADB/external SDK processes may be shared, so ownership is explicit.
Storage: reuse existing persistence after audit. Proposed portable workspace JSON and lock manifests plus local transactional state/journal store. No needless new database if existing storage meets atomicity/query needs.

6.2 Module boundaries (logical names, not verified repository paths)
platform/bridge: schema versions, caller identity, request cancellation, streams.
platform/policy: trust, consent, extension/Agent grants, administrative policy.
platform/processes: typed execution plans, PTY, process tree tracking, resource accounting.
workspace/projects: graph, imports, roots, references, migration, template orchestration.
workspace/files: canonical paths, file revisions, atomic writes, watcher coalescing, checkpoints.
ide/editor: documents, tabs/splits, view state, diff, conflicts.
ide/languages: grammars, LSP broker, formatter selection, semantic feature routing.
ide/debug: DAP sessions and capability-driven UI.
ide/tests: discovery/results/coverage adapters.
ide/build: plans, artifacts, diagnostics, dependency graph scheduler.
ide/extensions: registry, verification, compatibility, hosts, activation.
toolchains: inventories, manifests, installation transactions, environment composition.
mobile/android: Gradle model, variants/resources/manifests, JDWP integration.
mobile/flutter: tool protocol, sessions, DevTools, reload/restart.
mobile/devices: SDK adapters, AVD inventory, ADB transports, device leases.
designers: document model, serializer, isolated rendering hosts.
agent/ide-tools: existing Agent integration via all the above services.

6.3 Contract conventions
Contract versions use schemaVersion and explicit migrations. IDs are opaque. Requests include requestId, workspaceId where relevant, caller capability identity, deadline, and idempotencyKey for mutations. Broker derives principal identity from the authenticated channel, not caller JSON.
All paths use validated URI or canonical local paths. Resolve symlinks/junctions and check containment at operation time; case sensitivity follows the filesystem. Read-only external roots require separate grants.
Every long operation returns jobId quickly, then progress events. UI reconnect requests a snapshot plus events after sequence N. Streams have sequence numbers, bounded retention, acknowledgement/backpressure, and a gap indicator.
Error shape: {code, message, stage, retryable, remediationActions, redactedDetailsRef, correlationId}. Stable codes include TRUST_REQUIRED, CONSENT_REQUIRED, PATH_COLLISION, FILE_VERSION_CONFLICT, TOOLCHAIN_MISSING, TOOLCHAIN_INCOMPATIBLE, DOWNLOAD_INTEGRITY, DISK_FULL, LICENSE_REQUIRED, DEVICE_OFFLINE, BUILD_FAILED, PROCESS_CRASHED, UNSUPPORTED_CAPABILITY, CANCELLED.
Cancellation is idempotent; completion wins only if committed before cancellation acceptance. No success event may follow a terminal failed/cancelled state for the same job revision.

6.4 Core data models (required fields unless marked optional)
Workspace: id, schemaVersion, roots[{id,uri,displayName}], projectIds, settingsRef, revision. Trust is local and never inferred from a committed file.
Project: id, rootId, relativePath, kind, languageIds, templateRef?, detectedManifests[], buildProviderId, toolchainConstraints, targetMatrix, referenceEdges[], revision.
Template: id, version, digest, publisher, sourceLicense, hostConstraints, inputSchema, fileManifest, generatorRef, toolchainRequirements[], compatibilitySetId, verificationCommands[], smokeFixture, evidenceRef.
Toolchain: id, family, version, hostArch, canonicalRoot, executableMap, provenance, digestEvidence, ownership(managed|external), health, licenseAcceptanceRef?, inUseLeases[], installedBytes.
CompatibilitySet: id, exactComponentVersions, supportedHosts, supportedTargets, evidenceRefs, revoked, replacementId?. Android sets additionally include JDK, Gradle, AGP, Kotlin/Compose plugin, compileSdk, minSdk, targetSdk, build tools, NDK if used.
ExecutionPlan: id, workspaceRevision, executableRef, args[], cwdRootRef, envRefs, networkIntent, writeRoots[], dependencyJobIds[], resourceClass, approvalRef, timeoutMs, redactionRules.
Job: id, type, state, stage, attempt, inputDigest, owner, startedAt?, endedAt?, exitCode?, progress?, logRef, artifactRefs[], cancellationReason?.
Artifact: id, buildJobId, uri, kind, target, variant, sha256, bytes, createdAt, signingState, launchable, provenanceRef.
Diagnostic: id, source, ownerSession, uri, range, severity, code?, message, documentRevision?, related[], fixesRef?.
DebugSession: id, adapterRef, projectId, targetRef, launchOrAttach, state, capabilities, processLease, sourceMapPolicy, breakpointSetRef.
TestCase: stableId, projectId, providerId, label, sourceLocation?, children?, tags[]; TestRun: id, selection, toolchainSet, outcomes[], durations, attachments, cancelled, discoveryRevision.
Device: id, transportSerial, kind(avd|usb|wireless), avdId?, platform, apiLevel?, abi?, authorizationState, lifecycleState, owner, capabilityFlags.
Extension: id(publisher.name), version, source, packageDigest, manifest, licenseDecision, compatibilityReport, hostClass, enabledScopes, permissionsDisclosure, updatePolicy.
ConsentGrant: id, principal, actionClass, exactPlanHash, workspaceIdentity?, allowedRoots, expiresAt?, scope(single|session|workspace|admin), revokedAt?.
ChangeSet: id, agentRunId, baseRevision, fileEdits[{uri,beforeHash,afterHash,patch}], approvals, checkpointRef, applyState, validationJobs[], summary.
DesignerDocument: uri, framework, schemaVersion, sourceRevision, componentIds, supportedSyntaxReport, pendingEdits, roundTripEvidenceRef?.
AuditEvent: eventId, timestamp, actor, action, scope, planHash, outcome, correlationId; secrets and raw file content excluded.

6.5 Public service interfaces
ProjectService.detect(root) -> candidateProjects[]; planCreate(input) -> CreationPlan; create(planId,grantId) -> Job; import(planId) -> Job; migrate(projectId,targetSchema,expectedRevision) -> Job.
FileService.read(uri) -> {text,revision}; previewChangeSet(edits) -> validated diff; applyChangeSet(id,expectedRevisions,grantId) -> Job; restore(checkpointId,conflictPolicy) -> Job.
ToolchainService.discover(families) -> Inventory; resolve(projectId) -> CompatibilityPlan; planInstall(packages) -> InstallPlan; install(planId,grantId) -> Job; repair/uninstall(id,planId) -> Job.
BuildService.plan(projectId,operation,profile) -> ExecutionDAG; start(planId,grantId) -> Job; cancel(jobId); listArtifacts(jobId).
DebugService.configure(input) -> LaunchPlan; start(planId) -> Session; request(sessionId,allowedDAPOperation,payload); stop(sessionId,terminateOwnedTarget).
DeviceService.list(); planCreateAVD(input); create/start/stop/wipe(avdId,grantId); install(serial,artifactId); launch(serial,appId,component); logs(serial,filter) -> Subscription.
ExtensionService.search(query,filters); inspect(package); planInstall(source); install(planId,grantId); enable/disable(scope); rollback(id,version).
AgentIDE.createPlan/taskPlan/changeSet must call the same services rather than directly use filesystem/process APIs.

6.6 IPC method table
workspace.planCreate -> CreationPlan; workspace.create -> jobId; workspace.open -> snapshot.
file.apply -> transactionId; file.changed -> uri/revision/origin.
tools.resolve -> plan; tools.install -> jobId; tools.healthChanged -> inventory revision.
task.start -> jobId; task.cancel -> acknowledgement; task.progress/task.output/task.finished -> ordered events.
debug.start -> sessionId; debug.request -> bounded result; debug.event -> translated adapter event.
device.action -> jobId; device.changed -> inventory delta; device.logChunk -> bounded lines.
extension.action -> jobId; extension.stateChanged -> compatibility and runtime state.
designer.open/edit/save -> model or transaction; designer.preview -> frame handle without privileged object access.
agent.propose/apply/revert -> ChangeSet; agent.validation -> actual job references.
settings.patch -> new revision; audit.query -> filtered authorized records.
Unknown methods, extra privileged fields, oversized payloads and invalid window/session origins fail closed. Defaults: 1 MiB request payload; larger edits use staged blob handles; 64 KiB output chunks. Numbers are proposed product limits, configurable only through validated policy.

6.7 Cross-cutting lifecycle
Workspace state: closed -> opening -> restricted/ready -> degraded -> closing. Trust revocation terminates workspace-executable services after a visible cancellation sequence, without deleting source.
Process ownership: register before spawn, retain executable and PID identity, acquire leases, capture exit, release locks, reconcile after app restart. Never kill by process name alone.
Testing: schema fuzzing, unauthorized IPC, path escapes, stream overflow, worker death, app restart mid-transaction, and compatibility downgrade. Acceptance: renderer compromise cannot use the approved bridge as an arbitrary shell or read unrelated secrets.

======================================================================
07. UNIVERSAL PROJECT SYSTEM AND CREATION LIFECYCLE
======================================================================

Purpose/story: a user creates or imports an actual ecosystem project and can reopen it consistently. The project system owns identity and graph; adapters own native build-file interpretation.

PRJ-001 Wizard: choose language, framework, application type, targets, template version, name, namespace/package ID, location, SDK/runtime, optional dependencies, Git initialization, and post-create action. Filter choices by host and capabilities without hiding unsupported reasons.
PRJ-002 Validation: reject empty/invalid names, OS-reserved filenames, unsafe relative paths, invalid package identifiers, conflicting output paths, excessive path lengths for the selected toolchain, case collisions, and symlink escapes. Show a preview tree and total estimated download/disk cost.
PRJ-003 Reproducibility: pin template and generator versions plus compatibility set; do not execute unversioned remote generators. Store provenance and resolution results. Template files have explicit source licensing.
PRJ-004 Transaction: reserve target; generate in same-filesystem staging; validate file manifest; obtain execution consent; restore dependencies; verify build/validation/tests; commit by rename; register project. Native generated state may contain absolute paths: adapters must run final-path checks or generate path-sensitive files after commit. A failed committed verification retains a repairable project labelled Incomplete.
PRJ-005 Existing directory: empty by default. Nonempty targets require a collision-aware plan; never overwrite files based solely on matching names. Import is the preferred flow. Race check occurs again before commit.
PRJ-006 Status stages: planned, waitingForConsent, acquiringTools, generating, restoring, validating, committing, ready, failed, cancelled. Persist stage results for retry. Retrying restore never regenerates user-edited source.
PRJ-007 Import: detect .sln/.slnx/.csproj, CMakeLists/presets, package.json, pyproject, requirements, build.gradle(.kts)/settings, pom.xml, pubspec, Cargo.toml, go.mod, composer.json, and SQL workspace metadata. Multiple candidates produce a graph selection. Never execute arbitrary build scripts during passive detection.
PRJ-008 Project graph: explicit references, build dependencies, startup target, shared folders, test association, per-project configuration. Detect cycles, show the edge chain, and stop invalid scheduling. Preserve native reference semantics instead of manufacturing cross-language linking.
PRJ-009 Persistence: portable .sxclaw/workspace.json stores nonsecret identities/settings and relative roots. Local absolute tool paths, trust grants, terminals, window geometry, and secret references stay in local user state. A moved workspace re-resolves roots and toolchains.
PRJ-010 Migration: show schema and native toolchain changes separately; preview diffs; create backup/checkpoint; validate; commit; permit recovery. Imported build files are never auto-upgraded on open.
PRJ-011 Reopening: recover dirty buffers, selected profile, breakpoint sets, tabs, and project graph. Do not auto-execute startup tasks or restore live terminals without policy authorization. Invalidated provider references show targeted repair.

Architecture: ProjectService coordinates TemplateRegistry, ToolchainResolver, FileTransaction, BuildService and WorkspaceStore. Templates are immutable records; workspace/project graphs use versioned snapshots. Events: project.planReady, creation.stageChanged, project.created, project.ready, project.degraded, graph.changed, migration.finished.
Error handling: retain stage diagnostics and staging owner ID; allow Retry, Open Incomplete, Change Toolchain, or Remove Staging. Delete only paths recorded as owned and unmodified by the user. Preserve native stderr for inspection after secret redaction.
Security: template hooks count as executable code; external registries require source/license verification; project trust and download consent are independent.
Performance: passive detection cancels within 500 ms target; scan depth/exclusions configurable; no recursive node_modules/.git/build traversal by default.
Tests/acceptance: each certified template creates on a clean host, passes real verify commands, opens main file, runs expected smoke behavior, and reopens. Include offline/cached paths, Unicode/spaces, nonempty target, disk-full, interruption, cyclic references, stale versions, and read-only roots.

======================================================================
08. EDITOR, LANGUAGE SERVICES, NAVIGATION, TERMINAL, AND GIT
======================================================================

8.1 Editor/document subsystem
Purpose/story: edit large and small projects without losing changes or blocking on tool services.
EDT-001: tabs, pinning, preview tabs, dirty indicators, MRU switch, split horizontal/vertical groups, drag reorder, breadcrumbs, sticky file identity, keyboard navigation, and independent per-group scroll/cursor state.
EDT-002: encoding/EOL detection, explicit conversion, read-only/binary modes, large-file mode, indentation detection, whitespace controls, multi-cursor, folding, bracket matching, snippets, undo/redo, diff and conflict views. Saving is atomic where the filesystem permits; interrupted writes retain recoverable backups.
EDT-003: model is canonical by URI with monotonic revision. Multiple views share one text model. External modification while dirty opens conflict choices (compare, reload discarding local with confirmation, save local copy, merge). Never silently replace dirty text.
EDT-004: Save All identifies partial failures; bulk rename/refactor stages a workspace edit with base revisions and a preview. Undo crosses multiple files as one transaction while checking subsequent edits.
EDT-005: File Explorer is physical; Solution Explorer is project/build-aware; Symbol Explorer comes from provider symbols. Each has explicit context actions and cannot imply nonexistent native-project semantics.
Architecture: adapt current editor behind EditorAdapter; retain existing engine if sufficient. Implement DocumentStore, ViewLayoutStore and FileService bridge. No assumption that current engine is Monaco. If Monaco is present, its editor functionality alone is not VS Code extension support.
Interfaces/events: openDocument, saveDocument(expectedRevision), applyWorkspaceEdit, splitView; document.changed/saved/conflict, editor.selectionChanged, layout.changed. UI state is view-local; document content is shared; filesystem authority lives in broker.
Failure/performance/security: incremental rendering, off-thread syntax work, no execution of file content or markdown scripts. Default large-file threshold 20 MiB or 200,000 lines; explain disabled semantic features and allow override. Typing target appears in section 21.
Acceptance: two splits edit one file consistently; crash recovery restores unsaved edits; external-file conflict retains both versions; accessibility operations complete without mouse.

8.2 Language intelligence
LANG-001: register grammars, TextMate scopes/themes and language configuration separately from semantic services. Load grammars lazily; enforce regex/tokenization budgets to avoid UI hangs.
LANG-002: integrate language servers through a broker with initialization/capability negotiation, document revisions, request cancellation, diagnostics, hover, completion, signature help, definition, references, rename, symbols, code actions, formatting and semantic tokens where supported [R02]. Missing server capability disables the command with explanation.
LANG-003: one authoritative provider per document feature by default; users can override formatter/server at language/project scope. Do not duplicate diagnostics from two competing analyzers.
LANG-004: honor project roots, compiler flags, generated sources, compile databases, SDK selection and workspace folders. Restart/reconfigure on relevant toolchain changes; discard stale diagnostic/edit results.
LANG-005: server code can execute project build logic. Only start it after appropriate workspace trust; restricted mode offers grammar-only editing and safe static parsing.
LANG-006: format-on-save has an adjustable time budget, cancellation and visible failure; never save a late formatter result over newer edits. Semantic rename applies a reviewed atomic workspace edit.
Architecture: LanguageRegistry -> LanguageSession per root/server -> LSP transport -> existing EditorAdapter. Session states stopped/starting/initializing/ready/degraded/restarting/failed. Retry crash at most twice within five minutes, then require explicit restart.
Data/events: LanguageProvider manifest, server executable, license decision, supported versions, capabilities; language.statusChanged and diagnostics.updated tagged with URI and revision.
Candidate integrations requiring binary/license certification: clangd for C/C++; Roslyn-compatible or other openly distributable C# server; Python language server; Eclipse JDT LS for Java; Kotlin provider selected after Android model spike; Dart analysis server; TypeScript service/LSP adapter; rust-analyzer; gopls; PHP/SQL community providers. Candidate names are not endorsements or guarantees of compatibility.
Acceptance: on fixture projects, completion resolves an imported symbol; definition/references are correct; rename compiles; formatter round-trip is stable; stale server responses cannot overwrite later edits.

8.3 Search, commands, tasks, and layout
NAV-001: CommandRegistry has stable command IDs, context conditions, arguments schema, keyboard bindings, provenance and capability checks. Palette searches commands/files/symbols with cancelable async providers.
NAV-002: workspace text search supports glob exclusions, regex/literal, case/whole-word, symlink policy, results pagination, cancel and replacement preview. Replace uses file revisions and reports skipped conflicts.
NAV-003: Problems aggregates deduplicated diagnostics with source/owner and click navigation; Output separates channels; Build panel shows stages/artifacts; Debug Console evaluates only in the selected session; Test Explorer shows discovery and run separately.
NAV-004: Tasks declare execution plans and dependencies, inputs, profiles, environment references, background readiness matchers and cancellation. User-editable shell tasks show the exact shell command; generated tasks prefer executable plus argument arrays.
NAV-005: layouts persist per workspace, support reset, panel relocation, zen/focus modes and settings sync only for explicitly supported nonsecret values.
Acceptance: search can cancel during large scan; replacement conflicts skip safely; shortcut conflicts are visible; a keyboard-only user can create, run, inspect error and navigate back.

8.4 Terminal and process subsystem
TERM-001: reuse audited existing PTY implementation; tabs, split terminals, shell selection, cwd, environment profile, copy/paste, search, resize, exit status and reconnect-to-known-session behavior. Platform backends must be tested with Windows ConPTY and selected Unix PTYs.
TERM-002: terminal launch from project receives its composed toolchain environment without changing global PATH. Shell integration is optional and versioned. Treat OSC links/clipboard sequences as untrusted; clipboard write requires consent or disabled default.
TERM-003: command execution and interactive terminals are distinct. A terminal transcript is not a reliable structured build result. Tasks capture exit status and normalized diagnostics independently.
TERM-004: on window close, show running jobs/terminals with Stop, Leave Running if supported, or Cancel Close. No orphaning by accident; detached processes retain a managed record.
Architecture/data/events: TerminalService -> ProcessSupervisor -> PTY; TerminalSession{id,cwd,envProfile,owner,pidIdentity,state}; terminal.data/exit/resized. Bound scrollback to configurable memory and disk quotas.
Acceptance: Ctrl+C stops a foreground task; resize redraws; nested child process cancellation works; secrets are excluded from exported logs under configured redaction, without claiming perfect detection.

8.5 Git subsystem
GIT-001: inspect status/diff/log/branches, stage/unstage hunks, commit, branch checkout, stash, fetch/pull/push and conflict resolution using audited Git CLI or an equivalent proven provider. Display submodules/worktrees explicitly.
GIT-002: clone URL validation and credential helper reuse; credentials never enter workspace files. Network and destructive actions follow policy. Hard reset, clean, forced checkout/push require precise warning and explicit authorization.
GIT-003: repo hooks, filters and external diff tools can execute code; restricted mode limits commands accordingly. Never disable hooks silently to create the appearance of success.
Architecture/data/events: GitService with repo locks; RepositoryState revision; git.statusChanged, operation.finished, conflict.detected. Watcher refresh is debounced.
Acceptance: stage selected lines and commit correct diff; resolve conflict without losing content; pull cancellation preserves repository; Agent rollback never uses an unconditional git reset.
 
======================================================================
09. PROJECT TEMPLATE CATALOG AND BASELINE FILE STRUCTURES
======================================================================

9.1 Template release contract
Each listed tree is the complete minimal authored baseline for that template family; generated caches, binaries, dependency folders and platform generator internals are identified separately. Indentation denotes containment. Items in parentheses describe responsibility, not literal filename characters. No template may be promoted until every referenced file has real content, pinned dependency resolution, and a clean-host execution receipt.
Every template also includes README.md (requirements and commands), .gitignore (native caches, local settings and secrets), .editorconfig (format conventions), and .sxclaw/project.json (template identity, nonsecret profiles/provider references). A language-native manifest remains authoritative over IDE metadata. A LICENSE file is generated only after the user selects a license; never presume rights to apply a project license.
Native generators may supply additional files. The certified template manifest must enumerate their exact output for its pinned generator version. The following baseline is the product requirement, not an invented output listing for every upstream release.

9.2 C and C++ console/library/test
Project/
  CMakeLists.txt — root targets, language standard, test registration, install rules.
  CMakePresets.json — version-compatible Debug/Release configure/build/test presets.
  cmake/
    ToolchainOptions.cmake — compiler warning policy and selected project options.
  include/
    project/core.h — public C API; C++ variant uses core.hpp.
  src/
    core.c — reusable implementation; C++ variant core.cpp.
    main.c — console entry; C++ variant main.cpp; omitted for library-only variant.
  tests/
    CMakeLists.txt — test executable and add_test registration.
    core_test.c — deterministic assertion smoke test; C++ variant core_test.cpp.
  .sxclaw/
    project.json — build/debug provider references.
Generated: build/<preset>/ contains CMake cache, compile_commands.json when supported, object files, binaries and CTest results. Never commit this directory.
Library template requires export visibility policy, static/shared option, install/export configuration and a consumer smoke test. Linker and compiler flags are target-scoped, not injected globally. A generated C sample uses no accidental C++ syntax. Validation: cmake --preset <name>; cmake --build --preset <name>; ctest --preset <name>; run console output or compile/link consumer.

9.3 C++ Qt Widgets
QtApp/
  CMakeLists.txt — find_package(Qt6 ... Widgets), AUTOUIC/AUTOMOC as appropriate.
  CMakePresets.json — compatible compiler and Qt kit selection via local resolution.
  src/
    main.cpp — QApplication and window startup.
    MainWindow.cpp — behavior, setupUi call, application signal/slot connections.
    MainWindow.h — window class and typed slots.
  ui/
    MainWindow.ui — canonical Qt Designer XML.
  resources/
    resources.qrc — resource mapping.
    app.svg — original or properly licensed app asset.
  tests/
    MainWindowTest.cpp — Qt Test window behavior fixture.
Generated ui_*.h and moc output stay in build/. Code-behind is never replaced by designer save. Packaging must include platform plugins and approved runtime libraries for the exact Qt/compiler/OS kit. No mixing MSVC and MinGW binaries.

9.4 .NET solution with console, library and tests
Solution/
  Solution.sln OR Solution.slnx — format supported by the selected SDK; one chosen format.
  global.json — SDK selection and explicit roll-forward policy.
  Directory.Build.props — common nonsecret build/analyzer settings.
  NuGet.Config — approved package sources; no embedded credentials.
  src/
    App/
      App.csproj — executable project and Core reference.
      Program.cs — real runnable entry point.
    Core/
      Core.csproj — class library target framework.
      Calculator.cs — minimal tested behavior.
  tests/
    Core.Tests/
      Core.Tests.csproj — chosen test SDK/framework/runner and Core reference.
      CalculatorTests.cs — positive and failure behavior tests.
Where configured, package lockfiles are committed. obj/ and bin/ are generated. Restore, build, test and publish use the pinned SDK. SDK-style MSBuild evaluation can execute custom targets, so trust is required.

ASP.NET Core variant replaces App with Api/ containing Api.csproj, Program.cs, appsettings.json, appsettings.Development.json, Properties/launchSettings.json, Endpoints/HealthEndpoints.cs. Tests include an actual HTTP integration fixture. Bind local development to loopback by default; production credentials belong to user secrets/environment, not appsettings.

WinForms variant:
  src/Desktop/Desktop.csproj — Windows target plus UseWindowsForms.
  src/Desktop/Program.cs — STA startup and application initialization.
  src/Desktop/MainForm.cs — user-authored logic and event handlers.
  src/Desktop/MainForm.Designer.cs — designer-owned initialization subset.
  src/Desktop/MainForm.resx — noncode resources and supported properties.
WPF variant:
  src/Desktop/Desktop.csproj — Windows target plus UseWPF.
  src/Desktop/App.xaml and App.xaml.cs — application resources/startup.
  src/Desktop/MainWindow.xaml and MainWindow.xaml.cs — view and behavior.
  src/Desktop/ViewModels/MainViewModel.cs — binding example with change notifications.
  src/Desktop/Resources/Styles.xaml — reusable styles.
Both variants retain solution, SDK pin, test project and shared settings. GUI smoke tests must launch a real window on Windows.

9.5 Python console/package/API/GUI
PythonApp/
  pyproject.toml — build backend, project metadata, dependencies, test configuration.
  requirements-dev.txt OR selected tool lockfile — exactly one documented resolution approach.
  src/
    sample_app/
      __init__.py — package surface.
      __main__.py — python -m sample_app entry.
      core.py — testable behavior.
  tests/
    test_core.py — deterministic unit tests.
API variant adds api.py with a loopback development server command and tests/test_api.py. Tkinter variant adds ui.py with a real root window; wizard verifies tkinter availability rather than assuming every Python distribution includes it. Generated .venv/ is local, ignored and recreated using the selected interpreter. Install editable package in the venv, run tests, build wheel/sdist with the selected build frontend. Executable bundlers are optional separately validated dependencies, not ordinary Python compilation.

9.6 Java/Kotlin JVM Gradle
JvmApp/
  settings.gradle.kts — project identity and included modules.
  build.gradle.kts — pinned plugin declarations/shared policy.
  gradle.properties — project JVM/build settings without credentials.
  gradlew and gradlew.bat — verified wrapper launchers.
  gradle/wrapper/gradle-wrapper.jar — authentic wrapper artifact, not placeholder text.
  gradle/wrapper/gradle-wrapper.properties — pinned distribution and verification digest.
  gradle/libs.versions.toml — dependency and plugin version catalog.
  app/build.gradle.kts — application/library plugin and dependencies.
  app/src/main/java/com/example/app/Main.java — Java entry.
  app/src/test/java/com/example/app/MainTest.java — JUnit test.
Kotlin substitutes src/main/kotlin/.../Main.kt and src/test/kotlin/.../MainTest.kt, plus compatible Kotlin plugin configuration. Library variant removes application entry and configures API publication. Maven variant uses pom.xml, src/main and src/test plus verified Maven Wrapper assets if selected, not both build systems by default.
Spring Boot API and Ktor API variants add application configuration, routes/controllers, and local HTTP integration tests. JavaFX adds module-info.java where applicable, MainView.fxml, controller and resources; pin JavaFX platform artifacts and test actual stage launch. JAR packaging must distinguish thin JAR plus classpath from runnable bundled JAR/native app image.

9.7 JavaScript/TypeScript Node and web
NodeApp/
  package.json — scripts, engines, dependencies and package metadata.
  package-lock.json — for npm-selected template; another manager uses its own lockfile.
  src/index.js — runnable entry; TypeScript variant src/index.ts.
  src/core.js — shared logic; TypeScript variant core.ts.
  test/core.test.js — tests or selected TS runner equivalent.
  tsconfig.json — TypeScript variant only, output/source map settings.
  eslint.config.js — selected, pinned lint configuration.
API variant adds routes/health and HTTP integration tests. Library variant defines exports/types and excludes secrets/dev output from package tarball. npm pack creates a local artifact; publish is a separate authorized action.

ReactWeb/
  package.json and package-lock.json — pinned scripts and dependency graph.
  index.html — browser entry and mount node.
  vite.config.ts — local development/build configuration for chosen bundler.
  tsconfig.json — typed compilation settings.
  src/main.tsx — application bootstrap.
  src/App.tsx — default functional screen.
  src/styles.css — accessible baseline styles.
  src/App.test.tsx — selected component-test fixture.
  public/favicon.svg — licensed/original asset.
  tests/smoke.spec.ts — browser smoke test if browser test tools are selected.
Generated dist/ is static deployment output; it is not an EXE. Preview must isolate project JavaScript from SXCLAW privileges.

StaticWeb/
  index.html — semantic page.
  pages/about.html — second-page route fixture.
  assets/styles.css — responsive layout and focus states.
  assets/app.js — optional enhancement.
  package.json and package-lock.json — pinned preview/validation/test tooling when selected.
  tests/smoke.spec.js — page/navigation checks.
Baseline preview uses an audited loopback static server; no dependency install is needed if bundled preview and built-in validators suffice. The template manifest declares which variant it provides.

Electron desktop child-project variant adds main/index.ts, preload/index.ts, renderer/index.html, renderer/src/App.tsx, build configuration and packaging assets. It is a user-created app, not a second implementation of the SXCLAW shell. Its default preload is narrow and nodeIntegration is off.

9.8 Rust
RustApp/
  Cargo.toml — package, binary/library, dependencies and profiles.
  Cargo.lock — application dependency resolution; library policy explicit.
  rust-toolchain.toml — selected channel/version and components.
  src/main.rs — binary entry; absent for library-only.
  src/lib.rs — reusable API and unit tests.
  tests/integration.rs — public API test.
Generated target/ contains artifacts. cargo check/build/test and cargo package --no-verify or normal verification are selected deliberately; production certification should prefer normal package verification. Native executable names depend on target. Tauri is an optional separate template with web and native build prerequisites; it does not inherit core Rust FULL status.

9.9 Go
GoApp/
  go.mod — module path and toolchain/go version policy.
  go.sum — resolved dependency checksums when external modules exist.
  cmd/app/main.go — CLI/HTTP server entry.
  internal/core/core.go — application logic.
  internal/core/core_test.go — unit tests.
  api/health_test.go — HTTP behavior fixture for API variant.
Library variant exposes package at an appropriate module path rather than exclusively internal/. Build artifacts go to bin/. go test ./... and go build must complete with the declared toolchain. No empty fictitious go.sum is required when there are no dependencies.

9.10 PHP
PhpApp/
  composer.json — autoload map, runtime constraint, dependencies and scripts.
  composer.lock — application resolution.
  src/Application.php — app behavior.
  bin/console — CLI entry for console variant.
  public/index.php — HTTP entry for web/API variant.
  tests/ApplicationTest.php — selected test framework fixtures.
  phpunit.xml — when PHPUnit selected; no production secrets.
Generated vendor/ is excluded from source. Development server is loopback and labelled development-only. Composer scripts/plugins require execution consent. Packaging yields a deployable archive or library package, not a claimed native executable.

9.11 SQL
SqlWorkspace/
  schema/001_initial.sql — declarative baseline or migration.
  migrations/002_example.sql — sample versioned change only in migration variant.
  queries/example.sql — read-only example query.
  seeds/test_data.sql — deterministic development data.
  tests/assertions.sql — schema/data assertions.
  .sxclaw/database.json — engine type and secret-reference keys, never passwords.
SQLite variant creates an ignored local data/dev.sqlite only after execution approval. PostgreSQL variant requires an explicit connection, marks production connections, previews mutations and supports transaction rollback where the operation permits. SQL dialect, result-row cap, query timeout and cancellation are connection capabilities.

9.12 Native Android complete authored baseline
AndroidApp/
  settings.gradle.kts — plugin repositories, dependency repositories, rootProject.name, include app.
  build.gradle.kts — versioned Android/Kotlin/Compose plugin declarations as required by selected set.
  gradle.properties — memory budget, AndroidX and supported build options.
  gradlew — Unix executable wrapper.
  gradlew.bat — Windows wrapper.
  gradle/
    libs.versions.toml — all selected plugin/library versions, aliases and BOM references.
    wrapper/
      gradle-wrapper.jar — verified actual wrapper binary.
      gradle-wrapper.properties — pinned URL, checksum, distribution/cache settings.
  app/
    build.gradle.kts — namespace, applicationId, SDK levels, versionCode/name, variants, dependencies, tests, packaging rules.
    proguard-rules.pro — explicit project shrinker rules, initially minimal.
    src/
      main/
        AndroidManifest.xml — app/activity declarations and required exported value.
        java/com/example/app/
          MainActivity.kt — lifecycle entry and Compose setContent.
          ui/App.kt — app composition and navigation entry.
          ui/theme/Color.kt — color definitions.
          ui/theme/Theme.kt — Material theme.
          ui/theme/Type.kt — typography.
        res/
          values/strings.xml — user-visible localized strings.
          values/themes.xml — platform launch/window theme.
          drawable/ic_launcher_foreground.xml — original vector launcher foreground.
          drawable/ic_launcher_background.xml — launcher background.
          mipmap-anydpi-v26/ic_launcher.xml — adaptive launcher mapping when API baseline requires.
          mipmap-anydpi-v26/ic_launcher_round.xml — round adaptive mapping if declared.
          mipmap-mdpi/ic_launcher.png — density asset or equivalent certified fallback.
          mipmap-hdpi/ic_launcher.png
          mipmap-xhdpi/ic_launcher.png
          mipmap-xxhdpi/ic_launcher.png
          mipmap-xxxhdpi/ic_launcher.png
      test/java/com/example/app/ExampleUnitTest.kt — real JVM unit test.
      androidTest/java/com/example/app/ExampleInstrumentedTest.kt — real device test.
  .sxclaw/project.json — selected compatibility set, safe run/build profiles.
Root also contains standard README/.gitignore/.editorconfig. local.properties is generated locally with sdk.dir and is ignored. Signing properties are local secret references and are not generated with actual release passwords. .gradle/, app/build/, build/ and IDE caches are generated.
Java XML variant substitutes MainActivity.java and Java tests; adds res/layout/activity_main.xml and values/colors.xml. Kotlin XML uses Kotlin activity/tests with the same XML layout. Compose-specific plugin/dependencies and ui/theme Kotlin files are omitted for XML-only variants. Optional Room/navigation samples add only the selected dependencies, DAO/entity/database or route files, migration tests and processor configuration for the pinned set.
The Android catalog MUST validate every resource reference and manifest component. Missing launcher assets, wrapper binaries, exported declarations or plugin aliases fail template certification.

9.13 Flutter app/package/plugin
FlutterApp/
  pubspec.yaml — SDK range, dependencies, assets, fonts and app metadata.
  pubspec.lock — application resolution.
  analysis_options.yaml — lint baseline.
  .metadata — preserved native Flutter project metadata.
  lib/
    main.dart — entry and runApp.
    app.dart — MaterialApp or CupertinoApp, theme and routing.
    features/home/home_page.dart — visible example and state.
  test/
    home_page_test.dart — actual widget test.
  integration_test/
    app_test.dart — device integration test when integration capability selected.
  assets/README.md — asset declaration convention, no unused asset references.
  android/
    settings.gradle.kts — generator-specific plugin integration.
    build.gradle.kts — generator-specific shared configuration.
    gradle.properties — Android build settings.
    gradlew and gradlew.bat — verified wrapper scripts.
    gradle/wrapper/gradle-wrapper.jar
    gradle/wrapper/gradle-wrapper.properties
    app/build.gradle.kts — Flutter application Android target and signing hooks.
    app/src/main/AndroidManifest.xml — application/activity declarations.
    app/src/main/kotlin/com/example/app/MainActivity.kt — Flutter host activity.
    app/src/main/res/ — complete launch themes, background and icon resources from pinned generator.
    app/src/debug/AndroidManifest.xml — debug-only permissions when generated.
    app/src/profile/AndroidManifest.xml — profile-only configuration when generated.
  web/ — index.html, manifest.json, favicon and icons when web selected.
  windows/ — CMake files, flutter integration and runner when Windows selected.
  linux/ — CMake files, flutter integration and runner when Linux selected.
  macos/ — Runner, Xcode project/workspace and Flutter configuration when macOS selected.
  ios/ — Runner, Xcode project/workspace, Flutter configuration and native package integration when iOS selected.
The exact platform subtrees MUST be produced by the pinned official flutter create generator and recorded recursively in the template manifest; do not hand-maintain guessed Xcode or Flutter runner files. Gradle Groovy versus Kotlin DSL follows that generator; the adapter must not assume all versions produce identical filenames. Include only selected targets.
Generated .dart_tool/, build/, platform ephemeral files and machine paths are ignored. App/package/plugin are separate template IDs: package uses lib/<package>.dart and API tests; plugin additionally includes example/ and selected native implementation/test files generated by Flutter. State-management packages are opt-in and pinned, not imposed on a minimal app.

======================================================================
10. C#/.NET AND C++ PROFESSIONAL DEVELOPMENT
======================================================================

10.1 .NET solution provider
Purpose/story: manage real multi-project solutions, edit project dependencies, choose Debug/Release and target architecture, debug application code, test and publish.
DOT-001: discover SDKs/runtimes and global.json; display effective SDK and target framework compatibility. Separate SDK installation from runtime installation and workload requirements.
DOT-002: load SDK-style projects through a version-compatible model provider. Distinguish solution folders, project references, package references, frameworks and configurations. Legacy .NET Framework/MSBuild imports are PARTIAL until full MSBuild/targeting-pack tests pass on Windows.
DOT-003: NuGet search/add/remove/update shows source, version constraints, transitive impact and lockfile changes. Private-feed credentials use secure credential provider/storage. Restore jobs support cancellation and actionable authentication failures.
DOT-004: build selected project or solution; map configuration/platform correctly. x86/x64/ARM64 and AnyCPU are not interchangeable. A runtime identifier controls deployment target; validate native dependencies and application type before offering it [R19].
DOT-005: console, library, ASP.NET Core, Windows Forms, WPF and test workflows each have a fixture. Launch settings import is a supported subset with redacted environment. Web apps use an approved local URL; HTTPS development certificate actions require consent.
DOT-006: managed debugger choice is a license and technical gate. Do not assume Microsoft's debugger or C# Dev Kit is usable in SXCLAW. Evaluate NetCoreDbg as a candidate through actual target/runtime tests [R20, R21]. Mixed native/managed debugging and Hot Reload are separate unsupported capabilities until certified.
DOT-007: publishing supports framework-dependent, self-contained and single-file profiles only where the selected .NET target allows. Trimming and Native AOT are opt-in and capability-specific; no promise that WPF/WinForms or reflection-heavy apps support every option.
Architecture: DotnetProjectProvider -> Build/Test adapters -> ToolchainResolver; optional isolated MSBuild/model helper. Models include SolutionConfiguration, ProjectReference and PublishProfile. Events include solution.loaded, restore.completed, configuration.changed and publish.artifactReady.
Lifecycle/failure: imported evaluation is trusted code; unavailable workloads yield Degraded with exact missing dependency. Preserve user .csproj changes and XML comments where possible; no complete rewrite of unfamiliar project files.
Security/performance: never expose NuGet tokens in logs; model queries in worker with deadlines; cache by project/props/targets/toolchain digest, not only .csproj timestamp.
Tests/acceptance: two-project solution references work; test discovery and failure navigation work; breakpoint hits library code; Debug/Release differ correctly; Windows GUI launches; published artifact runs on a separate appropriate target machine with declared runtime expectations.

10.2 C/C++ provider
CPP-001: select compiler kit containing compiler, target triple, debugger, generator, Windows SDK/sysroot where applicable, runtime ABI and environment. Detect MSVC through supported installed tooling and vendor setup mechanisms; do not hard-code installation paths.
CPP-002: CMake provider supports configure/build/test/package presets, build directories per kit/configuration, compile database and cache variable UI. Version-gate preset schema. Project presets are portable; user presets remain local [R18].
CPP-003: compiler flags, includes, macros, language standard, linker inputs, library directories, runtime linkage and warnings are explicit target-scoped configuration. Show the effective command and source of inherited values.
CPP-004: support GCC/Clang on certified platforms and MSVC on Windows. Support imported .vcxproj/MSBuild as a distinct Windows provider; do not pretend conversion to CMake is lossless.
CPP-005: debugger adapter must match compiler symbols and ABI. GDB/LLDB-based and Windows-specific paths require separate evidence. An LLDB DAP label does not automatically establish every MSVC/PDB scenario.
CPP-006: testing supports CTest and selected framework adapters. Build outputs include EXE/native binary, static archive and shared library with dependency/runtime disclosure. Qt/Win32 GUI templates require actual window tests and packaging validation.
CPP-007: optional vcpkg/Conan integration is provider-specific: pin configuration, show install size, triplet/profile, toolchain-file changes and license metadata; no global package installation without authorization.
Architecture/state: CppProjectProvider/KitRegistry/CMakeModelCache/DebugResolver; states unconfigured/configuring/configured/building/stale/failed. Compiler change invalidates build directory rather than reusing incompatible objects.
Failure/security/performance: malformed compile databases are data; configure and build scripts execute with project permissions. Cache diagnostics retain exact failed command. Limit parallelism and let the user tune it.
Acceptance: C and C++ templates build with every claimed kit, header rename updates references, CTest runs, breakpoint binds, library consumer links, and output runtime dependencies are identified. Verify clean reconfigure after switching incompatible compilers.

======================================================================
11. VISUAL DESIGNERS AND SOURCE ROUND-TRIP SPECIFICATIONS
======================================================================

11.1 Support and integration decision
Designer capability levels: Source Only; Preview Only; External Designer Integration; Embedded Round-Trip Designer. Display the precise level per framework/document. None implies another.
Microsoft documents an out-of-process Windows Forms designer architecture, but documentation and a control-designer SDK are not evidence of a redistributable standalone Visual Studio designer [R07]. Proposed direction: build a constrained SXCLAW designer on Windows or obtain a supported licensed integration. Do not extract DesignToolsServer or Visual Studio assets into SXCLAW.
Qt Widgets Designer is a genuine external design tool [R08]. Preferred early integration launches the user's licensed installed tool and watches .ui changes. Qt tooling and modules have differing licenses; bundled redistribution requires a component-level review [R09]. WPF preview requires a Windows rendering host and does not imply full Visual Studio XAML designer parity.

11.2 Common designer subsystem contract
Purpose/story: visually edit supported UI documents while preserving program behavior and source ownership.
DES-001: Toolbox, component tree, property grid, selection inspector, canvas/preview, zoom, align/snap, tab order, undo/redo, source toggle, event navigation, save/reopen and errors panel. All actions have keyboard alternatives.
DES-002: designer edits produce a model ChangeSet, serialized to native source only after base-revision comparison. Preview revision and source revision are displayed when out of sync. Switching to source cannot silently discard pending designer changes.
DES-003: no arbitrary regex regeneration of handwritten C#/XAML/UI XML. Parse syntax with appropriate parsers; preserve unsupported regions, formatting ownership, comments and user handlers. Unsupported transformations block visual editing with an exact diagnostic.
DES-004: designer hosts run separately, with bounded startup/render time, crash detection and restricted access. Loading a custom control, converter, markup extension or initializer may execute arbitrary project code; explicit trust is required. Process separation alone is not a security sandbox.
DES-005: host APIs: open(document,revision), inspectSupportedSyntax, applyModelEdit(command,baseRevision), preview(viewport), serialize(expectedRevision), dispose. Events: selectionChanged, propertiesChanged, previewReady, sourceConflict, hostCrashed.
Data/state: DesignerDocument, stable component IDs, property descriptors, event binding descriptors, undo transactions, source-span mapping; unopened/loading/sourceOnly/ready/dirty/conflict/failed.
Performance: lazy host startup; debounce render after valid edits; cancel obsolete renders; close hosts after idle timeout or low-memory signal. Preview errors never block ordinary source editing.
Acceptance: create -> visual edit -> source edit -> save -> build -> close -> reopen -> visual edit -> rebuild with preserved behavior and no unrelated diff. Screenshot resemblance alone is insufficient.

11.3 Windows Forms constrained first release
DES-WF-001: Windows-only .NET SDK-style projects; initial controls Form, Panel, FlowLayoutPanel, TableLayoutPanel, Label, Button, TextBox, CheckBox, ComboBox and ListBox. Unsupported custom/inherited forms are source-only until separately certified.
DES-WF-002: support position/size, dock/anchor, margins/padding, text/name, enabled/visible, font/color, tab order and supported collections. Property changes validate type/range and referential identity before applying.
DES-WF-003: use a Windows-native render host matching target framework/architecture; design model generates only a specified InitializeComponent subset, fields and .resx values. User logic remains in MainForm.cs. Designer ownership markers and syntax analysis prevent accidental replacement.
DES-WF-004: event action creates a typed handler in code-behind and a single binding in generated initialization. Repeated clicks navigate existing handler; renaming handler updates binding through semantic transformation. Removal disconnects event and offers to retain the handler.
DES-WF-005: container drag/drop validates parent hierarchy; layout managers use actual native layout calculations. DPI scaling, resource strings and localization have explicit supported subset tests.
DES-WF-006: serialization rejects unrecognized executable initialization without modifying it. Preview uses a safe generated model where possible, not construction of arbitrary user classes by default.
Acceptance: nested panels, anchored controls, layout rows, changed properties and button event survive ten edit/save/reopen cycles; project compiles; click changes visible state; user comments and extra methods survive byte-for-byte outside edited spans where possible.

11.4 WPF
DES-WPF-001: XAML highlighting, schema completion, resource navigation, binding-expression support where provider permits, code-behind navigation and diagnostics.
DES-WPF-002: Windows preview host renders a safe supported subset; design-time data is explicit and isolated. Missing resources, failed converters and binding errors map to XAML source positions.
DES-WPF-003: initial scope Preview Only, with optional constrained visual editing for standard panels/controls after round-trip tests. Arbitrary MVVM frameworks, third-party controls, custom markup extensions and live application service calls are unsupported in first preview.
DES-WPF-004: host binding logs are redacted; a runtime binding error is distinct from static completion diagnostics. Drag/drop is not labelled ready until XAML preserves namespaces, resources, styles, attached properties and bindings.
Acceptance: edit XAML and see updated preview; invalid binding generates actionable diagnostic; save/reopen preserves namespaces/resources; malformed XAML leaves last valid preview clearly labelled stale.

11.5 Qt
DES-QT-001: find a compatible installed Qt Designer binary, record version/kit/license decision, launch a selected .ui file, and monitor external save events. Resolve simultaneous source edits via conflict UI.
DES-QT-002: expose widget palette/properties/signals-slots via the external tool initially; SXCLAW shows the source, component metadata where supported, and build integration. Do not claim these panels are natively embedded.
DES-QT-003: .ui remains authoritative; CMake AUTOUIC generates headers; user C++ handles behavior. Custom widget plugins require trust and matching ABI; disable by default in unknown workspaces.
DES-QT-004: later embedded tooling requires a documented supported API and license decision. Foreign-window reparenting hacks are not a supported cross-platform architecture.
Acceptance: open .ui externally, change layout/property, save, rebuild in SXCLAW, run and observe change; signals/slots compile and execute; code-behind survives; missing Qt plugin reports a recoverable error.

======================================================================
12. NATIVE ANDROID PLATFORM
======================================================================

12.1 Purpose and architecture
Story: create or import Kotlin/Java Android apps, edit resources and code, choose a variant, build/test/package, install/launch on a selected target, debug supported code and inspect logs within SXCLAW.
Boundaries: AndroidProjectProvider understands Gradle modules and Android-specific models; AndroidBuildAdapter produces tasks; AndroidDebugProvider maps source/debug metadata; DeviceService owns targets/ADB; ToolchainService owns installations; SigningService owns key references. No Android adapter may bypass these shared services.
AndroidProject model: Gradle root, included modules, module types, namespace, applicationId per variant, min/target/compile SDK, variant graph, source sets, resource roots, manifests, dependency graph, generated source roots and test variants. Flavor/build-type combinations are discovered, not guessed by concatenating names.
State: detected -> trustRequired -> resolving -> syncing -> ready/degraded; per-variant build/run state is independent. Events: android.modelChanged, variant.selected, sync.failed, resource.diagnostics, android.installProgress and android.launchResult.

12.2 Build compatibility and model import
AND-001: choose a tested compatibility set. JDK used to run Gradle, Java source language level, Kotlin JVM target and Android API availability are separate constraints [R10]. The wizard must not independently select latest values for every component.
AND-002: prefer the project's verified Gradle Wrapper; verify wrapper JAR provenance and distribution checksum. Wrapper execution is project code. Pin network endpoints/versions in certified templates; show custom repository risks and honor approved private mirrors.
AND-003: generate/import actual plugin configuration, repositories, version catalog and dependencies. Resolve models using supported Gradle/AGP APIs or a version-pinned helper; do not assume console text alone provides a complete IDE model. Sync may execute arbitrary build logic and requires trust.
AND-004: model helpers must be version-specific and tested. Unsupported AGP versions remain Build/Run Partial with explicit semantic-model limitations, rather than misleading success with an empty explorer.
AND-005: identify main, test and androidTest source sets; debug/release/flavor resources and manifest overlays; generated R/build configuration/source processor output. Read-only generated files are labelled.
AND-006: build graph supports app and Android library modules, project references, selected variants, resource compilation, manifest merge, Kotlin/Java compilation, DEX, shrinking where configured and packaging. Let Gradle own task internals; SXCLAW represents stage progress without fabricating percentages.

12.3 Editing, resources, frameworks and lifecycle
AND-007: Kotlin and Java code assistance is separately evaluated against Android classpaths, generated symbols and variant dependencies. Generic JVM syntax support does not establish Compose completion or Android refactoring.
AND-008: Android Manifest editing supports structured fields plus raw XML, component navigation, permissions, intent filters and actionable merge diagnostics. Show merged manifest where a validated provider produces it; never overwrite source with merged output.
AND-009: resource explorer groups layouts, drawable/mipmap, values, fonts and raw assets by qualifier. Add resource validates names; rename updates references through a reliable provider or previews explicit supported edits. Display duplicate/missing resource diagnostics.
AND-010: Compose and XML layouts are real source formats. Initial XML supports editing and runtime preview on device. Compose source and runtime rendering are supported before any static designer claim. Current official Android CLI documents preview facilities [R26]; evaluate these through a pinned adapter, with actual rendering tests, instead of embedding unsupported Android Studio internals. Preview is not a round-trip visual designer.
AND-011: template UI must demonstrate activity lifecycle safely, state survival across configuration changes where intended, resource localization, Material theme and accessible labels. Navigation/Room additions are optional template modules with compatible dependencies and migration tests.
AND-012: ordinary lifecycle checks include cold launch, background/foreground, rotation/configuration change, process termination/recreation, permissions denied, and activity recreation. SXCLAW labels app lifecycle actions separately from emulator lifecycle actions.
AND-013: common-library support means dependency declaration, resolution, indexing and tests; it does not imply proprietary visual inspectors for every library. Room example uses a repository/DAO boundary, deterministic tests, and migration validation for schema changes.

12.4 Build/test/run/package workflow
AND-014: offer Restore/Sync, Build, Clean, Rebuild, Run, Debug, Unit Tests, Instrumentation Tests, APK and AAB. Enable actions only when compatible tools and device state permit. Build can proceed without a device; instrumentation tests require one.
AND-015: adapter examples for a simple app module: wrapper :app:assembleDebug; :app:testDebugUnitTest; :app:connectedDebugAndroidTest; :app:bundleRelease. Imported modules/variants use resolved task names. Command arguments are typed; selected wrapper paths are validated.
AND-016: Run chain = save decision -> build chosen variant -> verify artifact provenance -> device compatibility -> installation -> resolve launch component -> launch -> attach logs. AAB cannot be passed directly to adb install; use APK for local run or a separately installed verified bundletool flow for device APK sets.
AND-017: distinguish app namespace, application ID and activity component, including applicationIdSuffix. Resolve the actual launchable component from artifact/model/device metadata; do not hard-code .MainActivity for imports.
AND-018: install errors show signature mismatch, insufficient space, incompatible SDK/ABI, unauthorized device and downgrade restrictions. Uninstalling an existing app may erase its data and requires an explicit confirmation; never use it as silent repair.
AND-019: APK/AAB release configuration stores keystore references and signing metadata, not passwords in committed files. Distinguish local debug signing, upload signing and store-managed app signing [R11]. After packaging, show signed/unsigned state and verify artifact with the appropriate tool. Package success is not store acceptance.
AND-020: unit tests consume actual framework reports; instrumentation test results use a versioned parser/provider, with device ID, API and test runner recorded. Retain failure logs/screenshots only under chosen privacy policy.

12.5 Debugging — explicit high-risk integration
AND-DBG-001: native Android Kotlin/Java debugging requires a real ART/JDWP-compatible provider, source mapping and library/source resolution. A desktop Java debugger must not be assumed to work unchanged.
AND-DBG-002: plan a licensed compatible adapter or a dedicated DAP-to-JDWP helper. Use ADB-selected transport, identify the debuggable app process, forward a localhost debug connection with a lease, attach, configure breakpoints, and clean up only owned forwarding.
AND-DBG-003: support launch-for-debug and attach; line/exception breakpoints, call stack, threads, locals/watch, step/resume/stop. Kotlin inline functions/coroutines and optimized builds require explicit limitations; release builds are not presumed debuggable.
AND-DBG-004: code source checksum, build variant and installed artifact identity must match. Unbound breakpoints show reasons. Native C/C++ Android NDK debugging is a later adapter with separate symbol and ABI certification.
AND-DBG-005: if debugger gate fails, ship labelled Android Build/Run/Test Partial; do not remove the entire useful device workflow or claim full Android development parity.
Security: JDWP/ADB ports stay local, project/device consent applies, debug logs redact identifiers as configured. Disconnection ends or suspends the session safely.
Performance: Gradle model cache by manifest/toolchain/version inputs; avoid triggering sync on every keystroke; prevent concurrent writes to one Gradle root; cap worker/daemon resources per project profile.
Acceptance: Java XML and Kotlin Compose fixtures build on clean host, unit tests pass, APK launches and responds, instrumentation test passes, real breakpoint/variables work for certified debugger, logs show chosen app, release artifact passes signature checks, reopening reproduces selected variant.

======================================================================
13. FLUTTER PLATFORM
======================================================================

Purpose/story: independently create/run Flutter projects with Flutter-specific tools, Dart analysis, reload/restart, DevTools, tests, devices and target-aware packaging.
Architecture: FlutterProjectProvider -> FlutterToolSession -> selected Flutter SDK; Dart language/debug provider; shared BuildService/DeviceService/ToolchainService. Use the tool's machine interface and daemon/session messages where documented; avoid writing arbitrary single-key stdin commands to an unrelated PTY. Protocol compatibility is pinned and tested [R13].
Model: FlutterProject{sdkRef,templateKind,selectedPlatforms,packageGraph,entrypoint,flavor?,dartDefinesRefs}; FlutterSession{appId,deviceId,mode,vmServiceRef,state,reloadGeneration,processLease}; DevToolsEndpoint{loopbackUrl,sessionRef,authRef}.
States: idle, resolving, starting, running, reloading, restarting, stopping, disconnected, failed. Events: deviceAdded/Removed, appStarted/Stopped, progress, reloadResult, restartResult, debugServiceAvailable.

FLT-001: discover and select Flutter SDK; report bundled Dart version; do not mix an arbitrary external Dart runtime with that Flutter session. Run diagnostics through a parsed and version-tested doctor flow; display actionable missing native prerequisites.
FLT-002: generate app, package and plugin through pinned flutter create; choose organization, project name, platforms and language options supported by that generator. Verify generated platform trees before ready state.
FLT-003: Material and Cupertino are template choices. Widgets, navigation and state are ordinary Dart source. Initial state uses minimal built-in constructs; optional Riverpod/Bloc/other integrations require maintained template versions and explicit dependency selection.
FLT-004: pub.dev search/details show package version, compatibility, publisher/provenance when available and license link; install modifies pubspec, runs pub resolution, displays lockfile changes and rebuild implications. Private package sources respect credentials. Never interpret popularity as a security guarantee.
FLT-005: Hot Reload sends a request for the active debug session, waits for actual success/failure, and shows compiler errors. Hot Restart is separate. Some changes require restart or native rebuild; UI explains this rather than claiming universal state preservation [R14]. Release/profile controls must reflect actual tool support.
FLT-006: debug integration must provide real Dart breakpoints, exceptions, scopes and variables via a certified provider. DevTools launches on localhost with protected endpoint information, preferably in a safely isolated window or external browser if embedding is unsupported. Endpoint secrets never appear in project files or Agent context.
FLT-007: tests include dart/flutter unit, widget, golden where selected, and integration_test on actual target devices. Golden tests pin fonts, platform and renderer assumptions; failures are not silently updated.
FLT-008: build outputs use flutter build apk/appbundle/web and native target commands only for host-compatible targets. Android signing passes through the shared signing model. iOS/macOS need Apple toolchains; Windows/Linux desktop need native prerequisites. Never advertise one-host universal binaries [R12].
FLT-009: Flutter device IDs map to DeviceService inventory with explicit identity reconciliation. Do not treat a Flutter daemon ID and ADB serial as interchangeable strings. Run must target the chosen device when multiple are connected.
FLT-010: app flavor, entrypoint and --dart-define configuration are explicit profiles. Sensitive defines may be compiled into the app; warn that build-time embedding does not protect secrets.
Failure handling: invalid SDK, stale daemon, device removal, pub resolution error, unsupported reload change, lost debug connection and native build failure each have separate remediation. Restart the tool session without discarding source; never erase pub caches as first repair.
Performance: one necessary daemon per SDK/session group, bounded logs, restart throttling, debounce reload-on-save and serialize reloads; no overlapping reload storm.
Security: Flutter plugins may execute native/build code. Trust and installation consent apply; DevTools and VM endpoints remain local; project output is treated as untrusted.
Acceptance: create Material and Cupertino fixtures; tests run; state counter survives supported hot reload and resets on hot restart; native change triggers rebuild guidance; Android APK/AAB builds; selected desktop/web targets run; debugger stops at Dart line; reconnect and reopen work.

======================================================================
14. ANDROID EMULATOR AND PHYSICAL DEVICE MANAGEMENT
======================================================================

14.1 Architecture and official tooling strategy
Purpose/story: manage real optional Android virtual devices and authorized physical devices, then use them from native Android and Flutter projects.
DeviceService owns inventory, leases and identity; AndroidSDKAdapter owns SDK tool invocations; AVDStore owns SXCLAW-created configuration/provenance; ADBTransport handles discovery/log/install/launch; ProcessSupervisor tracks owned emulator processes. Device management is available without opening a project, but app install/launch references an explicit artifact and target.
Research update: official sdkmanager and avdmanager pages now mark those tools deprecated and direct users to Android CLI alternatives [R15, R16, R25]. Support a versioned adapter for existing installed command-line tools and evaluate the current Android CLI as preferred for newly certified installations. Do not remove compatibility with older SDKs or blindly substitute incompatible command syntax. Capability detection and golden-output fixtures choose the adapter.
The emulator remains optional; no image/emulator binaries are force-bundled. The default experience offers one appropriate profile after user selection, not a pre-created multi-gigabyte device.

14.2 Inventory, installation and profile creation
DEV-001: discover SDK roots from explicit project/global selection and known installations; validate platform-tools, emulator, CLI/command-line tools and available packages. Reuse healthy installed components before proposing downloads.
DEV-002: display official available system image/package metadata, host compatibility, ABI, API level, vendor image type, license, download bytes, installed estimate and free-space requirement. Google APIs and Play-enabled images are distinct; do not claim every profile supports every image.
DEV-003: obtain named device profiles from installed official tools/catalog. Pixel profiles appear only when actually available. Custom compatible profiles allow name, screen dimensions/density, RAM, storage and supported hardware options. Pixel naming is not a guarantee of all physical hardware behavior.
DEV-004: AVD creation validates unique name, writable data directory, valid package/profile combination and resource budget. Persist config and SDK/image identity, not just a label. Imported AVDs remain externally owned unless the user explicitly adopts them.
DEV-005: selected current CLI uses explicit SDK path and validated subcommands. Legacy examples, only for compatible installations: sdkmanager --sdk_root=<root> --list; sdkmanager --sdk_root=<root> <packageIds>; avdmanager list device; avdmanager create avd -n <name> -k <imageId> -d <profileId>. Exact argv/flags are certified against the pinned version; package IDs are data and never shell fragments.
DEV-006: license acceptance is visible, per applicable package/license revision, and attributable to user/admin policy. No unattended yes-pipe accepting licenses the user has not reviewed/authorized. SDK license terms are distinct from AOSP licenses [R17].

14.3 Host readiness and resource policy
DEV-007: run a supported acceleration diagnostic and inspect host architecture, RAM, available disk and GPU compatibility. Windows preferred hypervisor path is WHPX where supported; macOS uses Hypervisor.Framework; Linux requires usable KVM. Current Android documentation announces AEHD sunset at 31 December 2026 [R23]. Do not build a new default around a deprecated driver.
DEV-008: BIOS virtualization, Windows features/reboot, Linux permissions or drivers require user-admin action or a separately approved installer; do not silently alter OS security settings. Software GPU fallback is different from CPU virtualization fallback. Never promise usable performance without a supported CPU/hypervisor combination.
DEV-009: proposed UX tiers, not vendor minimum specifications: under 8 GiB RAM warn and recommend a physical device; 8–15 GiB offer one small compatible AVD and reduced build parallelism; 16+ GiB use measured budget recommendations. Validate actual image minimums before applying values. Never allocate more RAM than safe available capacity.
DEV-010: show download and expanded image estimates from metadata where available. Peak disk estimate = compressed downloads retained + extracted packages + AVD data/snapshots + temporary extraction + safety margin; reserve at least 15% or 2 GiB headroom, whichever is larger, as a proposed default. Sparse files and snapshot growth must be disclosed; estimates are not fixed download-size claims.

14.4 Start, interact, install, launch and stop
DEV-011: lifecycle absent -> defined -> starting -> booting -> ready -> stopping -> stopped; error/degraded states retain last known phase. ADB seeing an emulator is not sufficient readiness; wait for boot completion and package manager responsiveness with bounded timeout.
DEV-012: allocate ports without collisions and record actual serial; acquire lease before launch; adopt already-running devices only after identity validation. External emulator window is the baseline interactive surface. An embedded streaming view is optional after supported API/security/input/latency testing; screenshots alone are not interactive emulation.
DEV-013: select explicit serial for every ADB action. ADB is a client/server/device-daemon system [R24]; do not restart the global ADB server or kill other users' devices as default repair. Detect shared server/version conflicts and offer a clear repair plan.
DEV-014: install verified APK via selected device; wait for completion; resolve and start launch activity; force-stop only selected app. Device disconnect cancels dependent steps and retains built artifact. Native and Flutter jobs coordinate through device leases.
DEV-015: Logcat provides device/app/process/tag/level/text filters, pause, bounded buffer, export and clear semantics. App process restarts update PID filtering. Device logs can contain personal data; export and Agent access use redaction/selection.
DEV-016: screenshot captures exact selected device with timestamp and orientation. Save to user-selected path after permission; never upload automatically. Port forward/reverse exposes purpose, local endpoint and owning session, and removes only owned mappings.
DEV-017: Stop uses supported graceful emulator controls then terminates only the owned process if necessary. Wipe explains removal of app/user data and snapshot effects; requires explicit confirmation. Delete AVD removes only that AVD's owned configuration/data, not shared system image packages.
DEV-018: AVD edit while running either modifies permitted live settings or requires stop/restart. Snapshot compatibility is checked after image/emulator updates; offer cold boot before destructive reset.

14.5 Physical devices
DEV-019: discover USB devices and distinguish authorized, unauthorized, offline and missing. Provide instructions for developer options, USB debugging, accepting the device prompt, cable mode and official driver prerequisites. SXCLAW never bypasses on-device authorization.
DEV-020: display serial, model, API, ABI and connection type; user chooses target. Wireless pairing is optional and separate, showing network exposure and requiring actual device confirmation. Default ADB control remains local.
DEV-021: app signature mismatch and data-removal implications are identical to emulator rules. Hardware-dependent tests explicitly record device/model/API and cannot be substituted by mocks.

14.6 Failure/recovery and acceptance
Install state is transactional via ToolchainService. Interrupted image download resumes only when validators match; extraction failure rolls back staging; full disk offers cleanup of owned cache with preview. Emulator crash retains sanitized logs, acceleration result, GPU mode, image identity, ports and exit status.
Common errors: virtualization disabled; unsupported ABI; missing system image; stale snapshot; read-only AVD directory; ADB unauthorized/offline; port collision; insufficient disk; unsupported GPU backend. Each maps to a targeted action. Do not suggest disabling security software as routine repair.
Tests: no-emulator core install, existing SDK reuse, package install/verification, create Pixel when present/custom profile, cold boot, app install/launch/input, stop/restart, wipe, multi-device targeting, USB unplug, unauthorized USB, corrupt image and failed acceleration. Acceptance requires the full ten-step project-to-debug/log/repeat journey on a real official emulator for each certified host; debugger can remain explicitly Partial until its own gate passes.

======================================================================
15. EXTENSION ECOSYSTEM AND COMPATIBILITY
======================================================================

15.1 Product/legal policy and architecture choice
EXT-001: Open VSX is the default registry candidate plus local VSIX and approved enterprise registries [R04]. Registry availability does not establish license, provenance or compatibility for every package.
EXT-002: no unrestricted Microsoft Visual Studio Marketplace endpoint access, product impersonation, or extraction of restricted proprietary extensions. Microsoft's FAQ restricts Marketplace access and certain Microsoft-distributed extensions outside its product family [R05]. Open source code licensing and compiled Marketplace package use rights are separate questions.
EXT-003: evaluate current extension infrastructure before choosing: (A) preserve/extend existing constrained host; (B) integrate an appropriately licensed, maintained compatibility host/workbench component; (C) larger Code-OSS-derived architecture only after a documented migration/business decision. A bare editor plus VSIX unzip is not a VS Code runtime.
EXT-004: default recommendation is a constrained compatibility layer only for a published subset unless the spike proves a maintainable broader host. Preserve SXCLAW navigation/auth/provider identity. Selecting a workbench replacement is an M2 architecture gate, not an invisible implementation choice.

15.2 Compatibility tiers and API coverage
Declarative tier: themes, icons, grammars, language configuration and snippets; validation and safe rendering required, no executable extension code.
Executable tier 1: commands, basic window notifications/quick picks, settings, workspace documents/edits, language providers, diagnostics and output channels.
Executable tier 2: tasks, debugger contribution/adapter launch, test API, SCM, tree views and webviews after separate UI/security implementation.
Deferred/unsupported initially: proposed APIs, remote workspace hosts, native modules without signed platform builds, notebook APIs, proprietary authentication/service dependencies, arbitrary product-specific internals and workbench DOM access.
Each method in the supported API subset needs version signature, behavior fixture and unsupported-call diagnostic. An engines.vscode version check alone is insufficient [R06].

EXT-005: FULLY COMPATIBLE = exact extension version/host/API set has passed declared activation and workflow tests and licensing approval. PARTIALLY COMPATIBLE = installed functions and broken/unsupported functions listed. UNSUPPORTED = blocked or no executable support. Untested packages are UNVERIFIED, never automatically FULL.
EXT-006: compatibility inspection checks manifest, contribution points, activation events, engine range, extensionKind, native binaries/ABI, dependent extensions, proposed APIs, downloads, license and service dependencies. Static inspection is incomplete; runtime testing is mandatory for a full label.

15.3 Installation, lifecycle and discovery
EXT-007: search by language/task/category, registry and compatibility; show publisher, origin, version, license, capabilities, test status and download size. Recommendations live at project scope; they never auto-install or activate.
EXT-008: VSIX install uses staging, digest/provenance checks, safe ZIP extraction, manifest validation, dependency resolution and a transaction. Reject path traversal, symlink escapes, decompression bombs and ambiguous package identity.
EXT-009: activation is lazy by supported events; dependencies have a DAG and version constraints; detect cycles. Enable at global or workspace scope. Disable/reload/uninstall must remove commands/listeners and terminate owned servers.
EXT-010: lifecycle discovered -> inspected -> consentPending -> downloaded -> verified -> installed -> enabled -> activating -> active; failed/quarantined/disabled/updatePending states are explicit. Persist prior working version for rollback; updates are staged and never activate mid-debug/build without safe handover.
EXT-011: offline VSIX installs can work with dependencies already present; no network assumption. Unsupported API calls produce visible extension-specific diagnostics, not silent no-ops that imply correct behavior.
Architecture: RegistryClient, PackageVerifier, CompatibilityRegistry, InstallStore, ActivationManager, HostSupervisor and APIBridge. ExtensionHost communicates via bounded typed RPC; UI contributions are owned by IDs and disposed on host death.
Events: extension.installStage, compatibility.changed, host.started/crashed, activation.completed/failed, update.available, extension.disabled. Models extend section 6 with activation timing, host grouping and resource measurements.

15.4 Security and performance limits
EXT-012: separate process improves crash containment but does not sandbox Node filesystem/network access. Broad VS Code Node compatibility is not compatible with claiming complete per-API filesystem enforcement.
EXT-013: default untrusted mode permits only validated declarative assets. Executable extensions either run under a verified OS isolation profile with brokered access, or require explicit full-trust disclosure of user-account-level risks. Administrator policy may disallow full-trust hosts. Do not emulate permissions with a cosmetic manifest alone.
EXT-014: webviews isolate origin/session, use restrictive CSP, sanitize messages, restrict local resources to granted roots, and disable Node. Package docs/images cannot execute privileged code.
EXT-015: measure activation time/CPU/memory. Lazy-start hosts, cap logs, use crash backoff and an extension-bisect/disable recovery path. Per-extension attribution is only promised when the chosen host can measure it; shared-host memory is otherwise attributed to the host.
Acceptance: theme, grammar, formatter, language provider, debugger, task, tree-view and webview fixtures pass within supported tier; incompatible extension displays reasons; malicious archive rejected; crash leaves editor alive; disable removes callbacks; update failure rolls back; license-blocked package remains blocked regardless of technical compatibility.

======================================================================
16. TOOLCHAIN, SDK, DEPENDENCY, AND DOWNLOAD MANAGEMENT
======================================================================

Purpose/story: use existing tools or install the minimum required versions without global configuration surprises.
Architecture: DiscoveryProviders -> Inventory -> CompatibilityResolver -> InstallPlanner -> Download/Verification -> transactional Installer -> HealthProbe. Reuse audited existing SDK work behind this facade. Project env composition is centralized; package ecosystem restoration remains in each build adapter.
State: unknown, discovered, probing, healthy, incompatible, installPlanned, awaitingConsent, downloading, verifying, extracting, configuring, healthy, repairRequired, uninstalling. Events include toolchain.discovered, plan.ready, download.progress, verification.failed, inventory.changed and environment.changed.

SDK-001: discover explicit overrides, known directories, environment and platform-installed metadata; do not recursively crawl entire disks or execute unknown binaries found in random workspaces. Probes are bounded, record path/version/arch and require trust if provenance is uncertain.
SDK-002: resolution order: explicit project pin -> workspace choice -> approved user default -> compatible existing installation -> proposed download. If a pin is unavailable, show a repair/upgrade decision rather than silently using latest.
SDK-003: compose environment for child processes from allowed base variables, toolchain paths, project settings and secret refs. Show effective PATH/JAVA_HOME/etc. Do not change user/system PATH, registry or shell startup files without separate consent.
SDK-004: use side-by-side managed directories by family/version/architecture; canonical-path and binary-identity checks avoid duplicates. External installs are referenced and health-checked; never uninstalled by SXCLAW.
SDK-005: download plan shows vendor, exact version, official URL/domain, license, download/installed/peak bytes, dependencies, privileged steps, PATH changes and rollback limitations. Consent binds the plan hash; changed payload/version requires renewed approval.
SDK-006: use HTTPS with normal certificate validation, approved proxy support and no silent insecure fallback. Verify official signatures/checksums where provided, document checksum provenance and store observed digest. A computed checksum alone is not independent authenticity proof. Signed SXCLAW catalog records may pin vendor artifacts after review.
SDK-007: reject archives escaping destination, unsafe symlinks, oversized expansion and unexpected executable paths. Stage then health-check before activating. Preserve prior versions until no leases/references require them.
SDK-008: downloads support pause/resume, concurrency limits and bounded retry/backoff. Resume only for unchanged ETag/length/validator and verified final content; otherwise restart. Lock concurrent installs of the same package; dependency DAG deduplicates shared downloads.
SDK-009: updates are explicit per channel and never mutate project pins silently. Validate new installation separately; rollback selects prior installed version. Repair redownloads verified corrupted components, not all SDKs by default.
SDK-010: uninstall lists dependents and active leases; block removal while in use or schedule for later. Delete only owned paths. Shared download cache is separate from installed packages and project dependency caches.
SDK-011: health panel distinguishes executable found, version compatible, build prerequisites complete, network accessible and test succeeded. A successful --version does not prove compilation.

16.1 Official acquisition policy
Family | Allowed starting source | Installation/reuse rules
C/C++ MSVC/Windows SDK | Microsoft Visual Studio Build Tools/download and license directories | user-selected components and explicit installer rights; do not bundle proprietary tools without authorization.
LLVM/Clang/LLDB | llvm.org and official LLVM release channels | verify platform package; native system libraries remain prerequisites.
GCC | gcc.gnu.org and signed OS distribution repositories or vetted Windows distribution | GCC does not provide one universal official binary installer; identify actual distributor and license/provenance.
.NET | dotnet.microsoft.com/download and learn.microsoft.com/dotnet | SDK/runtime distinction; pin architecture and supported framework/workloads.
JDK | an approved vendor such as adoptium.net or the user's licensed JDK vendor | record distribution and terms; do not assume every vendor/version has identical rights.
Python | python.org/downloads or signed distro packages | isolated venvs; do not replace system Python.
Node.js | nodejs.org official release channels | isolated version selection; package manager version recorded.
Rust | rust-lang.org and rustup.rs official distribution | review bootstrap script or verified installer; toolchain profile minimal by default.
Go | go.dev/dl | verify published download metadata; target compiler policy explicit.
Android | developer.android.com official downloads/package metadata | SDK/image licenses; optional CLI, emulator and image components; no unofficial mirrors by default.
Flutter/Dart | docs.flutter.dev/install, official archive; dart.dev for standalone Dart | Flutter-bundled Dart paired with Flutter SDK; standalone Dart is distinct.
Gradle | gradle.org/releases, verified wrapper distributions | prefer project wrapper; verify wrapper and distribution.
CMake/Ninja | cmake.org/download and official ninja-build/ninja releases | verify versions compatible with presets/generator.
PHP/Composer | php.net and getcomposer.org | signature/hash checks per vendor; platform builds have distinct prerequisites.
Debuggers | actual upstream/vendor release and license for each selected adapter | license and host/runtime/symbol compatibility separately certified.
Qt | qt.io official distribution or user's licensed installation | kit/module/tool licenses and runtime redistribution reviewed individually.
These are acquisition policies, not a claim that every package or version was downloaded or verified during this PRD. Release manifests must contain exact artifact URLs, digests, size and evidence; rolling homepages are insufficient install manifests.

16.2 Dependency restoration
Dependency managers: NuGet, npm/pnpm/yarn selected explicitly, pip/selected Python tool, Gradle/Maven, pub, Cargo, Go modules and Composer. Preserve native lockfiles and source configuration. Installation scripts/plugins can execute code, and network/package-source consent is part of the execution plan. Existing project managers are detected; do not produce competing lockfiles automatically.
Offline mode reports exactly which dependency is absent. Hash mismatch stops execution. Private credentials use existing secure provider integration. Audit/vulnerability results are advisory evidence with timestamp and source, not a guarantee of safety.
Acceptance: existing compatible SDK reused; incompatible pin fails predictably; two versions coexist; environment scopes stay local; failed download/extraction never marks usable; uninstall cannot remove externally owned or in-use toolchains; repair retains project source and prior working SDK.

======================================================================
17. UNIFIED BUILD, RUN, DEBUG, TEST, AND PACKAGING
======================================================================

17.1 Build orchestration subsystem
Purpose/story: one predictable toolbar and job model across languages while retaining native tool behavior and diagnostics.
BLD-001: BuildProfile contains project/target, configuration, architecture, toolchain set, native preset/variant, environment refs, working directory, dependency policy, output policy and required permissions. Debug/Release labels map to real native options or are marked not applicable.
BLD-002: operations are Resolve/Restore, Configure where needed, Build/Validate, Clean, Rebuild, Run, Debug, Test and Package. For interpreted projects, Validate may type-check/compile bytecode/run import smoke checks; it must not falsely claim native compilation.
BLD-003: build provider emits a typed DAG with inputs, outputs, dependency relationships, locks and execution plans. UI presents stages and actual progress; unknown duration uses indeterminate progress. Dependencies run before consumers; independent projects can run within resource limits.
BLD-004: incremental behavior delegates to the native build system, plus safe orchestration caches keyed by source/manifests/toolchain/configuration. Never declare cache hit based only on an artifact filename. Imported projects may have opaque dependencies; document reduced orchestration-cache support.
BLD-005: cancellation sends graceful interrupt, waits a configurable grace period (default five seconds for owned tasks), then stops only owned process trees where safe. Shared daemons require provider-specific cancellation; do not kill unrelated Gradle/ADB instances. Mark partial artifacts unverified.
BLD-006: Build panel shows command/program, arguments with secret redaction, selected environment profile, stage, duration, exit code, logs and artifact links. Problems navigation prefers structured diagnostics; text parsing is version-tested and stores unparsed lines.
BLD-007: Clean removes only output roots declared by the provider, with path containment validation; custom clean commands require task approval. Rebuild = clean + configure/restore where needed + build, not deletion of arbitrary workspace folders.
BLD-008: save-before-build policy offers save all, build current saved files with clear indication, or cancel. File content changes during build mark result builtFromRevision and potentially stale; never imply output contains later edits.
BLD-009: build failure actions include open diagnostic, retry failed stage, inspect toolchain, change profile and ask Agent with selected redacted context. Automatic retries must not repeat non-idempotent package/publish commands.
Interfaces/data: BuildProvider.detect, describeCapabilities, resolveGraph, createPlan, parseDiagnostics, locateArtifacts, validateArtifact; ExecutionDAG and Job from section 6. Events: build.queued/stage/output/diagnostic/artifact/finished.
States: idle -> planning -> awaitingConsent -> queued -> running -> succeeded/failed/cancelled. Each task has its own terminal status; an overall build cannot succeed with a required failed task.
Security/performance: sandbox where verified; trusted builds still execute project/package code with disclosed scope. Bounded log stream and CPU/memory scheduling; fairness prevents one project starving interactive services.
Acceptance: two independent projects build concurrently within limits, dependent project waits, failed prerequisite blocks dependent, cancellation stops owned children, a stale artifact is not offered as freshly built and errors navigate to source.

17.2 Run subsystem
RUN-001: launch only a selected target with compatible artifact/runtime/device; support cwd, argv, environment, stdin/PTY, local browser URL and post-run cleanup. Run configuration secrets use refs.
RUN-002: compound runs specify service dependencies and readiness conditions, such as an HTTP health check or structured ready event. A process existing is not proof its API is listening.
RUN-003: choose local port or request conflict resolution; do not kill the conflicting process. Browser preview uses a restricted origin/profile, never the privileged app renderer.
RUN-004: restart stops the owned prior target then starts the new one. Detach is explicit and supported only when ownership/recovery semantics are documented.
Model/events: RunSession{profile,buildJob,artifactRevision,process/deviceLease,state,readiness}; run.starting/ready/exited/failed. Failure navigation distinguishes build, process spawn, port readiness and app crash.
Acceptance: args/env/cwd fixture works; local server readiness gates browser launch; wrong-target artifact is rejected; stop/restart leaves no owned orphan.

17.3 Debug subsystem
Purpose/story: consistent breakpoint, stepping, variable and stack UI using adapter capabilities.
DBG-001: implement a DAP client with initialize/capability negotiation, launch/attach, breakpoint synchronization, configuration completion, threads, stack/scopes/variables, stepping, pause/continue, evaluate and disconnect [R03]. Version-specific optional requests are gated.
DBG-002: breakpoints persist by canonical source URI; states pending/bound/unverified/disabled display reason. Conditional, hit-count, function, data, exception and log breakpoints appear only if provider supports them.
DBG-003: launch plan resolves adapter executable, license, target architecture, source maps/symbols and artifact provenance. Adapter ports bind loopback and use transport protections when available.
DBG-004: stack frame navigation uses source checksums/mappings; generated/minified and remote-source mapping are provider-specific. JavaScript source maps and C++ debug symbols are independent prerequisites.
DBG-005: evaluation can execute code in the target. Watch auto-evaluation obeys provider safety controls; disclose side effects and avoid automatic evaluation of arbitrary properties when unsupported.
DBG-006: debug session state initializing/configuring/running/stopped/terminating/terminated/failed; stopped is a paused target, not session completion. Multi-session UI selects active thread/frame explicitly. Stop of an attached process defaults to detach unless user chooses termination and adapter allows it.
DBG-007: adapter crash produces a recoverable error; preserve breakpoints and documents; clean leases and offers to terminate only owned target. Session start timeout is configurable with diagnostic evidence.
Architecture: DebugService, AdapterRegistry, SessionTransport, BreakpointStore, VariablePager and DebugConsole. Events retain session ID, request correlation and ordering; late adapter messages cannot resurrect a terminated session.
Performance: lazy variable expansion, pagination, bounded evaluations and cancellation. Tests include malformed adapters, event reordering, unbound breakpoints and disconnect during pause.
Acceptance: real supported-language fixtures stop, show local value, step across function, continue and end. Debug mode button must remain unavailable for unsupported runtime/provider combinations.

17.4 Test subsystem
TST-001: Test Explorer distinguishes undiscovered, discovered, queued, running, passed, failed, skipped, errored and cancelled. Zero discovered tests is not a pass unless the user intentionally ran an empty selection.
TST-002: adapters support project-scoped discovery, individual/group/all run, filtering, parametrized identities, rerun failed, logs, durations, stack navigation and debug-test where certified. Stable IDs survive refresh where source semantics permit.
TST-003: adapters include dotnet test, CTest, Python selected runner, JVM JUnit via Gradle/Maven, JS selected runner, flutter test/integration_test, cargo test, go test and PHP selected runner. SQL assertions run only against explicitly chosen test database.
TST-004: coverage is optional and provider-specific; report format/source-map conversion is validated. Unit, integration and hardware-dependent results are labelled separately. Mocked device tests cannot satisfy hardware certification.
Models/events: TestProvider, TestCase, DiscoveryRun, TestRun, ResultAttachment; test.discovered/started/output/result/completed. Lifecycle parser failures show Error, not Pass.
Security/performance: tests execute code under same trust policy; row/log/attachment caps; cancel through ProcessSupervisor; test discovery that imports project code also requires trust.
Acceptance: test pass/fail/skip/cancel fixtures correctly reported; parameterized test navigation works; hidden subprocess failures do not become false passes; device metadata retained for mobile tests.

17.5 Artifact, packaging and signing subsystem
PKG-001: artifact explorer lists only discovered/verified files with type, platform, architecture, configuration, source revision, size, digest, build time and signing state. Locate outputs through native metadata/providers, not one hard-coded output path.
PKG-002: packaging profile selects output type, version, runtime strategy, resources, license notices, symbol policy, compression and signing. Preview affected files; no automatic publication/upload.
PKG-003: signing keys live in OS keystore or user-controlled files with secure permission practices and secret refs. Never copy keys into project templates, logs, Agent context or crash dumps. Signing consent is scoped to artifact/identity; export/backup is separate.
PKG-004: failure leaves unsigned/intermediate artifact labelled accurately; no success badge from compiler alone. Verify final signed artifact where the toolchain provides verification.
PKG-005: deterministic build mode is per provider; record timestamps/toolchain/dependency inputs and explain unavoidable nondeterminism. SBOM/license notices and artifact provenance are release-profile outputs when supported.
Output matrix:
  C/C++: native executable, static/shared library; platform runtime dependencies must be packaged or documented.
  C#: DLL, apphost/native executable shape, framework-dependent/self-contained/single-file as supported; .NET library package via NuGet.
  Java/Kotlin JVM: JAR and optional native launcher/app image through certified tooling; JVM/native platform dependencies remain.
  Android: APK for installation; AAB for distribution workflows, not directly installable by ADB.
  Flutter: APK/AAB, web directory, host-compatible desktop bundles, Apple outputs on eligible macOS/toolchain.
  JS/TS: npm tarball, server package, static bundle, optional Electron installer; Node/browser runtime requirements explicit.
  Python: wheel/sdist; optional per-platform frozen application with bundled runtime where selected.
  Rust/Go: native binary/library and ecosystem package forms; CGO/linker/target constraints apply.
  PHP: source/dependency deployment archive or library package; runtime and server configuration required.
  HTML/CSS: static site directory/archive; SQL: migrations/schema/export, not executable app.
Architecture: ArtifactStore, PackagerRegistry and SigningBroker; package.planned/started/signed/verified/failed; state planned/building/assembling/signing/verifying/ready. Acceptance requires executing/installing output on an appropriate clean target, checking omitted runtime dependencies and confirming no source secrets leak into artifact.

======================================================================
18. AI-ASSISTED PROJECT DEVELOPMENT
======================================================================

Purpose/story: existing SXCLAW Agent understands project context and can create, modify, diagnose, test and explain complete projects through controlled services.
Architecture: reuse existing provider/auth/session stack after audit. Add ProjectContextBuilder, IDEToolGateway, ChangeSetManager and ValidationLoop. Agent is a client of the workspace broker; it is not a trusted bypass channel. Model output and repository instructions are untrusted proposals.
Context model: project graph, selected files with revisions, symbol index snippets, toolchain/capabilities, chosen build/test logs and user-approved instructions. Track origin for each item; exclude secret files, unrelated workspaces and binary caches by default. Context summaries state omitted/truncated material.

AI-001: supported tools: inspect project, plan/create project, read/search authorized files, propose create/edit/delete/rename, preview/apply approved ChangeSet, resolve dependencies, plan/run approved build/test, inspect redacted errors, generate tests, refactor, propose designer model edits and summarize actual evidence.
AI-002: multi-file edits have a base snapshot/hash, declared intent and file-level diff. User may approve all selected files, individual files or hunks. Dependent edits warn when partial approval would break invariants; Agent revises plan or marks incomplete rather than silently applying rejected pieces.
AI-003: before apply, recheck on-disk and dirty editor revisions. Conflicts route to three-way merge/reproposal. An Agent may not overwrite unsaved user work or apply a patch against stale content.
AI-004: transaction creates a checkpoint and journals operations. Rollback restores only exact Agent-produced content when current hash matches; later user changes require merge or manual selection. Deletions go through recoverable transaction storage where feasible, not permanent wipe.
AI-005: commands carry exact executable/args/cwd/env/network/write scope. Read-only requests, project edits and task execution have separate policy. Dangerous commands, system configuration, package publication, force Git operations, key export and broad filesystem access need explicit authorization. A consent grant cannot be extended by prompt text.
AI-006: build/test loop is bounded: default at most three repair iterations and a configured time/token/command budget; show progress and allow stop. After exhaustion or repeated same error, summarize evidence and request direction. No endless install/build retry.
AI-007: use real results only. Distinguish proposed code, applied files, build succeeded, tests passed/failed/not run, and manual checks outstanding. Compilers returning exit zero do not establish security or product correctness.
AI-008: secret redaction combines known secret refs, configured paths, patterns and entropy heuristics. It is defense in depth, not a perfect guarantee. Show cloud-provider destination and selected context before transmission under applicable user policy. Local providers may be offered through existing architecture.
AI-009: logs, dependency README text, website content, comments and tool outputs cannot authorize new actions or change trust policy. Tool gateway validates permissions independently of model instructions. Test prompt-injection fixtures that ask to exfiltrate keys or alter app settings.
AI-010: UI design output is either reviewed source edits or supported DesignerDocument operations. A generated picture is not a functional designer or compiled application.
AI-011: dependency changes require manifests/lockfile diffs and resolution. Agent cannot silently replace pinned framework/toolchain versions to hide an error. Migration is a separate visible plan.
AI-012: AI security review produces findings with file locations and reasoning; it is not a formal certification or a replacement for actual scanners/manual review. Generated tests are checked for meaningful assertions rather than implementation mirroring.
AI-013: cancel stops new actions, cancels owned pending/running jobs where safe and leaves partial work visible. Provider timeout preserves drafts/diffs and supports retry without duplicate file application.
State/events: planning -> contextReview -> proposing -> awaitingFileApproval -> applying -> validating -> complete/needsInput/failed/cancelled; agent.contextBuilt, changeSet.proposed/applied/conflicted/reverted, validation.completed. State is persisted per run.
Performance/security dependencies: existing provider auth and secure storage; bounded context retrieval, cancellable indexing, file revision service and trustworthy ProcessSupervisor must exist before autonomous execution.
Acceptance: a three-file change is reviewed/applied, tests actually run, conflict prevents overwrite, rollback preserves later user edits, denied shell command never executes, injected repo instructions cannot grant permissions, and provider failure does not corrupt project state.

======================================================================
19. SCREEN-BY-SCREEN UX AND ACCESSIBILITY
======================================================================

General interaction contract: preserve existing SXCLAW global navigation and design tokens after repository audit. Code is the primary workspace entry; subviews use shared spacing, typography, surfaces, icons, command patterns and notifications. Do not invent a new brand system. Advanced controls progressively disclose details while keeping failures actionable.
Every asynchronous screen needs loading, empty, success, partial/degraded, error, offline and cancelled states when relevant. Focus returns to the invoking control after dialogs. Notifications link to the owning job; errors remain inspectable after dismissal.

UX-01 Project dashboard
Shows recent/pinned projects, path, language, last-opened time, missing tools and capability status. Actions New, Open Folder/Solution, Clone and Remove from Recent. Removing recent entry never deletes project files. Missing path offers Locate; cloned projects open restricted.

UX-02 New project wizard
Step 1 language/type/framework; step 2 targets/template version; step 3 name/package/location; step 4 toolchain/dependency plan; step 5 tree/download/license review. Back preserves input. Create is disabled with specific inline validation. Progress supports cancel and later resume; success opens entry source and actionable Run. Offline failure preserves plan.

UX-03 Code editor
Top command area shows active project, configuration, target/device and Run/Debug controls. Left explorer can switch physical/solution/symbol views. Center editor supports splits. Bottom has Problems, Output, Terminal, Build, Debug Console and Tests. Agent panel is integrated with existing Agent identity and can collapse without stopping jobs. Status bar shows trust, toolchain, language provider and background work.

UX-04 Solution/project settings
Tree shows native projects/references and errors without hiding unloaded projects. Properties expose startup target, SDK, frameworks, compiler options, references and output settings with effective-value origin. Raw native file editing remains possible. Apply previews generated native-file changes and supports revert before commit.

UX-05 Designer
Mode badge Source/Preview/External/Round-Trip, Toolbox, canvas, component tree, properties and event panel. Source toggle shows synchronization state; unsupported controls show reason. Native-host crash leaves source editor usable. No decorative drag/drop affordance when persistence is unimplemented.

UX-06 Debugger
Toolbar launch/pause/resume/step/stop; side panes breakpoints, call stack, variables, watches. Disabled adapter-specific controls explain why. Paused line highlight is distinguishable without color alone. Attach session Stop semantics show Detach or Terminate correctly.

UX-07 Build and artifacts
Timeline/DAG stage list, elapsed time, logs, errors and final outputs. Clicking error opens file/range; output opens directory or valid install/run action. Failed/cancelled build preserves logs. Artifact card identifies stale, unsigned, incompatible or unverified state.

UX-08 Test explorer
Discovery progress and counts separate from run outcome; filter/scope/rerun/debug where supported. Failures show assertion details/source; attachments open safely. Hardware tests show selected device. Cancelled tests retain completed results and unfinished status.

UX-09 Extensions
Search/Installed/Recommended/Updates tabs; compatibility badge with expandable evidence/limitations; origin/license, dependency downloads and full-trust disclosure visible before install. Per-workspace enable, disable, uninstall and version rollback. Empty registry result does not imply internet failure; network errors have separate state.

UX-10 Toolchains
Installed/Available/Downloads views; detected external installs vs managed ones; per-project pin; exact effective environment. Install plan shows size, components/license, privilege changes and reuse. Repair scopes are clear. Uninstall shows dependent projects and never offers removal of externally managed folders as though owned.

UX-11 Android Device Manager
Virtual/Physical tabs; readiness, API/ABI, image, RAM/disk and ownership. Create AVD opens profile/image/resources/summary steps. Start/Stop/Wipe/Delete differentiated; running tasks hold leases. Physical-device authorization status and targeted help stay visible. Selected device indicator follows run profiles.

UX-12 Emulator and mobile preview
Baseline opens official interactive emulator window with Focus Device action. Optional embedded view is labelled only after input/resize/latency certification. Logcat beside device view filters selected app. Screenshot, rotate, cold boot and app force-stop act on named target, not generic defaults. Preview-only images cannot masquerade as a live emulator.

UX-13 AI review
Task intent, context sources, plan, changed files and diffs; file/hunk approval; exact command approvals; live validation evidence; stop and rollback. Show stale/conflicting files before apply. Never replace user-readable explanation with raw tool plumbing.

UX-14 Settings and diagnostics
Global/workspace/project scope, effective value and override source, searchable controls, reset options and policy locks. IDE settings are integrated into existing Settings; provider/auth pages retain existing ownership. Diagnostic export previews categories and redacts secrets; user opts into logs/content separately.

Accessibility requirements
UX-A01: keyboard access for all primary flows, visible focus, logical tab order, screen-reader labels/announcements and resizable panels.
UX-A02: high-contrast themes, sufficient contrast targets aligned to WCAG 2.2 AA, status icons plus text, reduced motion and scalable typography. This is a test target, not a current conformance claim.
UX-A03: native OS shortcut conventions with customizable mappings; shortcuts do not trap assistive technology. Touch/mouse targets at least 24 CSS px where applicable, with larger primary actions.
UX-A04: test at 100/150/200% scaling, narrow window, high DPI, screen readers on certified OSes and IME/multilingual input. Terminal, code completion, split panes and modal focus require manual verification.
Acceptance: representative users perform create, edit, build-error navigation, debug and device selection using keyboard; assistive technology announces changing job/error states without excessive verbosity; no clipping at supported scaling/window sizes.

======================================================================
20. SECURITY, TRUST, PRIVACY, AND RECOVERY
======================================================================

20.1 Threat model and policy boundary
Assets: source code, credentials, signing keys, user files, toolchain integrity, app permissions, connected devices and project history. Attackers may control a cloned repository, extension/VSIX, dependency, template, webview, log output, AI prompt content or compromised download source.
Trust zones: unprivileged renderer; verified preload; privileged broker; full-trust or sandboxed extension/build processes; external tools/devices; optional cloud provider. A project marked trusted is authorized to execute within the disclosed execution profile; it is not declared harmless.

SEC-001: default newly imported projects to Restricted Mode. Allow reading/editing, safe syntax and passive manifest detection; block build scripts, task auto-run, executable extensions, dynamic designer code and language servers that evaluate projects. Trust change binds canonical root identity and project location; moved/cloned workspaces need reevaluation.
SEC-002: expose separate permissions for project read/write, external filesystem, process execution, network/download, SDK install, OS/global changes, devices, secret access, signing and publication. User/admin grants persist only at chosen scope; administrative deny rules take precedence.
SEC-003: validate IPC sender/frame, schema, enum values, path scope, capability and plan hash. Main process never accepts arbitrary code/command strings through generic APIs. Electron remote content is isolated with restrictive navigation and URL handling [R01].
SEC-004: process execution defaults to executable plus argv without shell interpolation. The Windows .bat/.cmd wrapper case uses a dedicated quoting/tested invocation strategy; do not incorrectly assume shell:false makes all wrapper arguments safe. Package IDs, paths, branch names and app IDs are treated as data.
SEC-005: OS sandbox profiles are platform-specific. Where verified enforcement is absent, disclose ordinary user-account execution and require project trust. Do not claim the broker confines a spawned compiler that can independently access the filesystem/network. Enterprise mode may require sandbox support or prohibit execution.
SEC-006: filesystem authorization canonicalizes and rechecks paths at use; guard symlink/junction swaps and case collisions; prevent ZIP slip and arbitrary cleanup roots. Where TOCTOU cannot be completely eliminated, restrict writable staging/roots and document residual risk.
SEC-007: use OS-supported secure storage for secrets; if unavailable, keep in memory or require explicit supported setup, never silently fall back to plaintext. Tokens/keys are dereferenced only by authorized service, with least lifetime and redacted logs.
SEC-008: dependency/package signatures and hashes are verified when available; pin provenance and license records. Updates to the app/catalog are authenticated and support rollback/revocation; revoked packages are disabled with recovery guidance.
SEC-009: extension security follows section 15; avoid combining hostile executable extensions in a shared trusted host with credentials. Project-local executable overrides require explicit trust.
SEC-010: signing key creation/import/export and production database mutation are distinct consent flows. Credentials never go to an LLM by default. User-selected context can still contain secrets; preview/redaction and clear policy reduce risk without promising perfect detection.
SEC-011: device actions identify serial/app/artifact. Unauthorized USB access cannot be bypassed. Emulator wipe and app uninstall explain data loss. Debug/listening ports remain localhost unless user explicitly grants remote exposure.
SEC-012: security-sensitive audit records include actor, action class, scope, plan hash, result and correlation, but no tokens/source contents. Local logs are tamper-evident only if an actual hash/signing scheme is implemented; local administrators can otherwise alter them. Remote managed audit is a future policy integration, not assumed.
SEC-013: crash dumps and diagnostics opt in by category; personal paths can be sanitized; source uploads require separate selection. SDK/third-party telemetry controls are exposed where available. New Android CLI supports a no-metrics flag in official documentation [R26]; integrate according to selected user policy without modifying global configuration silently.

20.2 Recovery and data durability
REC-001: journal multi-file edits, project generation, SDK activation, extension install and settings migration with prepared/committed markers. On restart reconcile incomplete transactions deterministically.
REC-002: preserve unsaved editor content in encrypted storage where the existing secure design supports it; otherwise disclose local recovery storage and restrict file permissions. Purge on explicit user action, not immediately after crash recovery.
REC-003: recovery actions never run arbitrary project hooks automatically. Safe Mode disables executable extensions and dynamic designer/language services while retaining editor and diagnostic access.
REC-004: backups are scoped, size-limited and visible. Default proposed retention: ten project checkpoints or seven days, whichever limit is reached first, with user-configurable preservation; never delete user-designated retained checkpoints automatically.
REC-005: app uninstall preserves projects and externally owned SDKs. Managed tools, caches, local settings and recovery data are separate optional removal categories with size preview.
Testing: hostile VSIX, path traversal, oversized JSON, forged IPC identity, environment injection, prompt injection, malicious workspace task, swapped symlink, key leakage fixtures and unauthorized device commands. Acceptance: no high/critical unresolved product-boundary issue; every required permission denied test causes zero side effect; recovery preserves baseline project content.

======================================================================
21. PERFORMANCE, INSTALLATION, UPDATES, AND RESOURCE BUDGETS
======================================================================

All numbers below are PROPOSED measurable targets, not observed SXCLAW performance. M0 records baseline and M1 freezes hardware/OS/Electron/build configuration. Report cold/warm cache and package/build versions separately.

Benchmark host profiles
B1: Windows x64, 4 physical CPU cores or documented equivalent, 16 GiB RAM, NVMe SSD, supported stable OS build; no emulator active for core numbers.
B2: 8 GiB RAM entry profile; reduced services/parallelism, primarily editor + one language service or physical device.
B3: mobile profile 16–32 GiB RAM, supported virtualization/GPU, one official emulator image and an Android/Flutter fixture; report exact image and allocated RAM.
Cross-platform targets use comparable recorded hardware, not assumed equivalent laptop branding.

PERF-001: core cold launch to interactive shell p95 <= 4 seconds; warm <= 2 seconds on B1, measured over at least 30 runs. Existing regression beyond 10% requires review even if absolute target passes.
PERF-002: ordinary typing-to-paint p95 <= 50 ms on a 10,000-line file; command palette opens <= 150 ms; file open p95 <= 300 ms for 1 MiB local source; background indexing cannot block input.
PERF-003: empty Code workspace total SXCLAW process memory <= 700 MiB target on B1, excluding optional SDK/build/emulator/Agent-model processes. Report each excluded process separately, never hide its system impact.
PERF-004: 100,000-file workspace discovery shows first usable tree <= 2 seconds, continues incrementally; first local search results <= 1 second p95 for benchmark fixture. Exclude generated/dependency directories by default; verify both cold and warm caches.
PERF-005: idle CPU average < 2% of one logical core over five minutes on B1 after indexing settles. Watchers coalesce bursts; no constant full scans.
PERF-006: bounded logs 10 MiB in memory per busy session by default, rolling disk cap 100 MiB per job with explicit truncation marker; user can export/raise limits. Device Logcat UI batches updates and pauses rendering while retaining bounded capture.
PERF-007: interactive acknowledgement of long action <= 100 ms; cancellation acknowledgement <= 500 ms; process termination uses provider grace policy. No UI wait on synchronous compiler/SDK probes.
PERF-008: download concurrency default 3, install/extract concurrency 1 per destination root, heavy build concurrency default 1 on B2 and at most 2 on B1 subject to memory budget. Native build worker count is separate and configurable.
PERF-009: lazy-start language servers, designer hosts, debug adapters, extension hosts and mobile daemons. Suspend idle unused services where safe; do not terminate active debug/run sessions automatically.
PERF-010: core installer size growth target <= 25% versus audited baseline, excluding justified required runtime upgrades; absolute budget established in M0 because current size is unknown. No Android image, Flutter SDK, JDK, MSVC or broad compiler bundle in core installer.
PERF-011: extension/toolchain/component updates use staging, integrity checks and version rollback; app update requests safe restart after save/active job review. Compatibility registries are versioned with the app and can revoke unsafe items.
PERF-012: reuse compatible existing SDK/Gradle/pub/package caches when ownership and permission allow. Show each cache owner and cleanup impact. Do not create duplicate Android SDK roots merely because Flutter also needs Android.
PERF-013: emulator startup/build times depend on image, project, hardware and caches. Record median/p95 for fixed fixtures and gate regressions >15%; do not promise one universal boot/build duration.
PERF-014: 8-hour edit/build/debug soak on B1 plus mobile soak on B3 must show no unbounded handle/process/log growth. Provisional leak gate: settled core memory growth <=10% after repeating 100 open/close sessions, excluding intentional caches documented and bounded.
Acceptance: benchmark receipts include fixture hash, host, app/SDK versions, samples, p50/p95, peak memory/disk and active processes. Product UI exposes resource consumption and allows disabling optional heavy components.

======================================================================
22. COMPETITIVE FEATURE GAP ANALYSIS
======================================================================

This is a requirements benchmark against product categories and documented integration surfaces, not a claim that SXCLAW currently matches these products. SXCLAW's present implementation remains UNVERIFIED. Reference editions, subscriptions, installed plugins, platform and version affect available capabilities. JetBrains IDEs are a family of specialized products; their combined feature set is not one free universal IDE [R22].

Feature | Reference product | SXCLAW target | Strategy | Difficulty | Dependencies | Platform limitations | Verification
Multi-project .NET solutions | Visual Studio Community | certified SDK-style graph/build/debug/test | native model provider and dotnet/MSBuild adapters | High | .NET SDK, model helper, permitted debugger | Windows UI targets need Windows | multi-project fixture and breakpoint/test/publish receipts.
C++ kits/configurations | Visual Studio Community, JetBrains C++ tools | explicit compiler kits, presets and outputs | CMake/MSBuild providers plus symbol-aware debugger | High | compilers, SDK/sysroot, debugger | MSVC/Win32 Windows-only; ABI-specific outputs | build/run/test per compiler kit.
WinForms visual design | Visual Studio Community | constrained embedded round trip | native host plus owned-source serializer | Very high | Windows, .NET, parser, design model | Windows only; custom controls gated | repeated design/code/build/reopen test.
WPF/XAML design | Visual Studio Community | source and preview first, visual subset later | isolated Windows renderer and XAML model | Very high | WPF runtime, resources, bindings | Windows only | preview diagnostics and lossless round-trip subset.
Editing/navigation | VS Code, JetBrains IDEs | consistent editor with actual semantic providers | current editor facade, LSP/native services | High | document revisions, language services | provider/version-dependent | completion/reference/rename fixture compiles.
Extension ecosystem | VS Code | truthful supported API subset and registry integration | Open VSX/VSIX plus certified host | Very high | API bridge, lifecycle, license review | native binaries/remote/proprietary APIs limited | version-specific compatibility suite.
Refactoring depth | JetBrains IDEs | defined per-language transformations | semantic provider edits with review | Very high for parity | complete project model and analysis | no universal refactoring guarantee | semantic correctness tests after transformation.
Android project/build | Android Studio | native Kotlin/Java real Gradle workflows | Gradle model and build adapters | High | JDK/AGP/Gradle/Android SDK set | version and host compatibility | actual project sync/build/test/APK.
Compose/XML preview | Android Studio | source/runtime preview plus tested optional static preview | evaluate official CLI and supported rendering path | Very high | preview tool/API, project resources | version-specific; no implicit designer | real render with error/source mapping.
Android debugger | Android Studio | supported Kotlin/Java breakpoint workflow | certified ART/JDWP integration | Very high | adapter, ADB, source/symbol mapping | NDK/coroutines/optimized code separate | breakpoint/step/locals on real device.
AVD/device management | Android Studio | official AVD/image/USB cycle | official SDK/CLI/emulator/ADB adapters | High | virtualization, images, drivers | host ABI/hypervisor/GPU constraints | create, boot, install, launch, input, logs.
Flutter cycle | Flutter tools and supported IDE integrations | create, Dart debug, reload/restart, DevTools, test/package | Flutter protocols and shared devices | High | Flutter/Dart SDK, target toolchains | Apple/desktop host constraints | live stateful reload and package checks.
Test exploration | VS/VS Code/JetBrains | consistent results with adapter-specific capabilities | discovery/run/report adapters | High | native test frameworks and parsers | device tests need hardware/emulator | pass/fail/skip/cancel fixtures.
Package/signing | Visual Studio, Android Studio, Flutter | verified artifact profiles and key isolation | native packagers and signing broker | High | platform tools, user identities | cannot cross-sign/build every platform | install/run final artifact on clean target.
AI project editing | Modern AI IDEs | reviewed, reversible, project-aware multi-file edits | existing Agent with shared tools and checkpoints | High | provider, permissions, revision store | cloud/offline provider limitations | conflict, rollback and real build loop.
IDE profiling/inspection | Android Studio, JetBrains, Visual Studio | limited later integrations | supported external profiler outputs/tools | Very high | platform-specific tooling | not included in initial full-workflow claims | explicit profiler-specific evidence before promotion.

Product differentiation proposed for SXCLAW: one existing AI workspace integrated with explicit toolchain setup, transparent capability status, safe multi-file changes and native mobile workflows. This is a product direction, not verified commercial differentiation or performance superiority.

======================================================================
23. DEPENDENCY-AWARE IMPLEMENTATION ROADMAP
======================================================================

Milestone ordering is dependency-based. Complexity describes technical uncertainty and integration breadth, not fixed sessions or calendar promises. Actual estimates require repository audit, staffing, licensing decisions and spikes. Every milestone includes the common Done criteria: reviewed code, documented contracts, automated regression checks, real integration evidence for claimed behaviors, migration/recovery coverage, accessibility checks for new UI, and no unresolved release-blocking security/data-loss issues.
Paths below are proposed logical module locations from section 6. M0 must map them to real repository paths before implementation tickets are finalized.

M0 — Existing-product evidence and baseline
Objective: establish what SXCLAW actually implements and preserve working behavior.
Prerequisites: repository access and ability to run its current build.
Tasks: read specified memory/resume/plans/reports; map processes/IPC/state; run editor/terminal/provider/auth/workspace smoke tests; inventory dependencies/licenses; measure installer/startup/memory; capture real module ownership.
Dependencies: owner access to source and representative supported host.
Likely modules: existing Electron main/preload, workspace routes, settings, providers, auth, editor, terminal, SDK and extension services; docs/baseline and migration fixtures.
Risks: reported features incomplete, unsafe inherited APIs, undocumented data formats.
Tests: actual app launch and regression fixtures for every reported workspace.
Acceptance: audit table links each claim to code and execution evidence; unimplemented behavior is explicit; baseline metrics recorded.
Definition of Done: signed baseline and reuse/extend/replace decisions, with a first vertical slice selected.
Complexity: Medium investigation, potentially high remediation; no feature-parity promises.

M1 — Secure platform foundation
Objective: shared IPC, policy, process ownership, filesystem transactions and jobs.
Prerequisites: M0 architecture map.
Tasks: introduce validated bridge; centralize process/file services; implement trust and grants; persistent operation journal; bounded output streams; cancellation; secure secret references; Safe Mode and recovery.
Dependencies: current storage, secure credential service and supported Electron process APIs.
Likely modules: platform/bridge, policy, processes, workspace/files and shared schema packages.
Risks: breaking existing consumers or claiming sandboxing not actually enforced.
Tests: permission-denial side effects, IPC fuzz/path escape, process-tree cancellation and crash replay.
Acceptance: real approved task streams and cancels; denied task never spawns; stale file edit is rejected; app recovers an interrupted transaction.
Definition of Done: old workspaces remain usable behind adapters and M1 security gates pass.
Complexity: High; prerequisite for all executable integrations.

M2 — Extension and editor architecture spike
Objective: select maintainable extension-host and editor integration strategy before broad language work.
Prerequisites: M0; M1 broker prototype for executable trials.
Tasks: inspect existing editor/extension infrastructure; test declarative themes/grammars and one command/language/debug contribution; inventory APIs; evaluate licensed host components versus constrained compatibility; record ADR and estimated migration cost.
Dependencies: extension license access, fixture packages and candidate host code.
Likely modules: ide/editor, ide/extensions, platform bridge, architecture ADRs.
Risks: full workbench replacement, incompatible native modules, prohibited Marketplace dependencies.
Tests: real activation, disposal, unsupported API report, renderer responsiveness and host crash.
Acceptance: chosen architecture works with named fixtures; unsupported API list and licensing decisions published internally.
Definition of Done: approved decision and compatibility scope; no assumption that VSIX loading alone is success.
Complexity: Very high uncertainty; spike is bounded by evidence, not forced parity.

M3 — Project system and first vertical slice
Objective: real create/import/build/run/test/reopen path within existing Code workspace.
Prerequisites: M1; existing editor facade from M0/M2 as applicable.
Tasks: project/workspace schema; template registry and staging; graph/reference model; wizard; collision handling; selected toolchain resolution; initial Python or TypeScript template; migration/reopen.
Dependencies: audited existing runtime/terminal services and one known toolchain.
Likely modules: workspace/projects, workspace/files, toolchains facade, ide/build, Code dashboard/wizard.
Risks: path-sensitive generation, overwrites, duplicate project ownership.
Tests: clean creation, Unicode/spaces, disk-full, restart mid-create, existing directory/import and real smoke run/test.
Acceptance: one fixture completes full journey using actual installed tool and survives reopen; no global PATH modification.
Definition of Done: reusable template contract plus documented first complete workflow.
Complexity: High.

M4 — Toolchain and download platform
Objective: optional verified installs, side-by-side versions, environment composition and repair.
Prerequisites: M1/M3 contracts.
Tasks: inventory/discovery providers; signed/versioned catalog; install planner; consent/license record; resumable downloads; safe extraction; managed/external ownership; update/uninstall/repair UI; disk accounting.
Dependencies: vendor distribution terms, exact metadata/digests, platform installer behaviors.
Likely modules: toolchains, platform/processes/policy, Settings/Downloads.
Risks: privilege requirements, supply-chain compromise, duplicate SDKs, partial installs.
Tests: interrupted/corrupt download, failed checksum, disk-full, concurrent install, external SDK reuse and in-use uninstall denial.
Acceptance: two versions coexist, correct project env is selected, previous healthy install survives failed upgrade.
Definition of Done: certified initial tool families and ownership-safe lifecycle.
Complexity: High.

M5 — IDE core, language services and Git
Objective: professional editing/navigation with safe language-service lifecycle.
Prerequisites: M1-M3; M2 host decision for extension-backed providers.
Tasks: tabs/splits/recovery, explorers, palette/search/replace, LSP broker, diagnostics, formatting/refactoring previews, terminal enhancements, Git, layout/keybindings/accessibility.
Dependencies: selected editor API and licensed language providers.
Likely modules: ide/editor/languages, GitService, TerminalService, workbench panels.
Risks: stale edits, duplicated analyzers, UI stalls, Git hook execution.
Tests: editor conflict/recovery, LSP crash/stale response, rename compile, search cancellation, Git staging/merge and keyboard flows.
Acceptance: real completion/definition/refactor/format fixture passes; terminal process cancellation and Git transactions preserve data.
Definition of Done: documented capability matrix, core performance and accessibility thresholds met.
Complexity: High.

M6 — Unified build/debug/test/package infrastructure
Objective: typed DAG jobs, debugger/test explorer and verified artifact model.
Prerequisites: M1/M3/M5; M4 for optional tool acquisition.
Tasks: profiles and scheduler, parsers, build logs, DAP sessions, test discovery/results, artifacts, signing references and package plans.
Dependencies: provider contracts and at least two genuinely different toolchains.
Likely modules: ide/build/debug/tests, ArtifactStore, SigningBroker.
Risks: shared daemon termination, false-positive test success, incorrect source mapping.
Tests: real build and breakpoint in two languages, cancelled tests, stale artifacts, signed/unsigned outcomes and clean-target run.
Acceptance: consistent UI drives actual provider behavior and accurate failure states; no mocked debugger counted.
Definition of Done: adapter certification harness and at least two certified vertical slices.
Complexity: High.

M7 — Broad language/template expansion
Objective: cover all required language families with truthful operation-level support.
Prerequisites: M4-M6.
Tasks: implement catalog in section 9; Java/Kotlin JVM, Rust, Go, PHP, SQL and static web adapters; native package/dependency handling; per-language test/debug/package policies; versioned fixture manifests.
Dependencies: approved runtime/server/debugger packages and test framework versions.
Likely modules: workspace/templates, language providers, build/test/package adapters, database provider.
Risks: excessive breadth, undermaintained providers, database writes, misleading generic Full status.
Tests: clean create/run/test/reopen per template; package consumer checks; SQL isolated test database; cross-host matrix.
Acceptance: every required language has a documented working supported subset or explicit blocker; only completed subsets are promoted.
Definition of Done: catalog entries have exact files/toolchain set/evidence and owners; untested templates are unavailable in stable channel.
Complexity: Very high aggregate; split by independent provider families.

M8 — C# and C++ professional workflows
Objective: real solution, kit, references, GUI builds and packaging.
Prerequisites: M4-M6; relevant M7 templates.
Tasks: .NET model/solution graph/NuGet/publish; CMake presets/compile database; MSBuild import; kits; managed/native debugger licensing and runtime tests; Qt/Win32 build paths.
Dependencies: Windows test host, compiler SDKs and lawful debugger distribution.
Likely modules: DotnetProjectProvider, CppProjectProvider, KitRegistry, debug/test/package adapters.
Risks: legacy project evaluation, proprietary components, PDB/ABI differences and cross-target confusion.
Tests: multi-project .NET, multiple C++ kits, real GUI launch, unit tests, debugging and clean-target deployment.
Acceptance: documented combinations pass and unsupported legacy/mixed-mode cases are visible.
Definition of Done: professional build/run/debug/test workflows certified independently of designers.
Complexity: Very high.

M9 — Native Android foundation
Objective: Kotlin/Java project model, Gradle variants, build/tests and artifacts.
Prerequisites: M4-M6; JVM foundations.
Tasks: compatibility set registry, wrapper verification, model helper, source/resources/manifests, Compose/XML templates, unit tests and APK/AAB packaging.
Dependencies: JDK/AGP/Gradle/Kotlin compatibility evidence and Android SDK packages.
Likely modules: mobile/android, Gradle model helper, templates, build/tests/signing.
Risks: AGP API changes, incomplete semantic provider, generated-source mapping.
Tests: clean Kotlin Compose and Java XML builds, variant/flavor discovery, resource failure navigation and unit tests.
Acceptance: real APK/AAB outputs and accurate model/diagnostics; no claim that build alone establishes Android debug parity.
Definition of Done: Android build/test/package subset certified with dependency pins.
Complexity: Very high.

M10 — Emulator and device manager
Objective: complete official AVD/USB target lifecycle.
Prerequisites: M4; M1 process/policy; M9 artifact integration for app cycle.
Tasks: SDK adapters for current/legacy tools; profiles/images; acceleration/disk checks; create/start/stop/wipe; ADB inventory/leases; installation/launch/logs/screenshots/forwarding.
Dependencies: official image licenses, virtualization-enabled hosts and physical test devices.
Likely modules: mobile/devices, toolchains/android, ADB transport and Device Manager UI.
Risks: hypervisor incompatibility, shared ADB conflicts, wrong-device actions and data-loss resets.
Tests: actual image install, cold boot, app interaction, multi-device/USB authorization/disconnect and owned cleanup.
Acceptance: user completes device create-to-app-run flow with accurate diagnostics and no force-bundled image.
Definition of Done: hardware matrix receipts and recovery paths; embedded emulator view remains separately gated.
Complexity: High with hardware variability.

M11 — Android debugging and deeper mobile tooling
Objective: real Kotlin/Java debug/instrumentation workflow and evaluated previews.
Prerequisites: M9/M10 and M6 debug framework.
Tasks: ART/JDWP adapter spike and implementation, source mapping, breakpoints/locals/threads, instrumentation reports, Room/navigation templates, supported static preview evaluation.
Dependencies: legally distributable debugger components and supported Android runtime metadata.
Likely modules: AndroidDebugProvider, DAP/JDWP helper, Android test adapter, preview provider.
Risks: Kotlin transformations, coroutine mapping, unsupported ART differences and preview internals.
Tests: source breakpoint/step/locals in Java and Kotlin; instrumentation on emulator/USB; preview failure mapping.
Acceptance: certified subset debug test passes; unproven advanced features remain partial/unsupported.
Definition of Done: exact debug/preview support matrix and no Android Studio-only dependency hidden from users.
Complexity: Very high; stop/go integration gate.

M12 — Flutter platform
Objective: create, Dart debug, hot reload/restart, DevTools, tests and packages.
Prerequisites: M4/M6; M10 for Android device integration; does not require native Android JDWP M11.
Tasks: Flutter SDK/doctor; official generator; daemon/run protocol; Dart services; device identity mapping; reload/restart; DevTools; widget/integration tests; target-specific packaging.
Dependencies: Flutter/Dart versions and native target tooling.
Likely modules: mobile/flutter, FlutterProjectProvider, Dart provider and shared devices/artifacts.
Risks: protocol drift, target toolchain gaps, stale sessions and incorrect reload claims.
Tests: live counter reload/restart, Dart breakpoint, package restore failure, device loss and real target build.
Acceptance: Android workflow passes plus each additional selected target separately; host restrictions visible.
Definition of Done: pinned protocol fixtures and authentic end-to-end evidence.
Complexity: High.

M13 — Visual designers
Objective: safe source/design persistence for scoped Windows Forms, WPF and Qt flows.
Prerequisites: M5/M8 and designer architecture/legal spikes.
Tasks: common model/source transactions; Windows native host; supported WinForms parser/serializer/toolbox; WPF preview/binding diagnostics; Qt external .ui integration; conflict/recovery/accessibility.
Dependencies: Windows hosts, native parsers/framework runtimes and approved external-tool terms.
Likely modules: designers, native design helper, EditorAdapter custom views, build integration.
Risks: arbitrary source round-trip, custom control execution, DPI/resource differences and licensing.
Tests: repeated save/reopen/build, handwritten code preservation, invalid syntax fallback, malicious custom control and designer host crash.
Acceptance: only tested subset earns Round-Trip badge; WPF preview and Qt external mode labelled accurately.
Definition of Done: round-trip fixture corpus and source-loss prevention gate.
Complexity: Very high; may span several independently deliverable framework increments.

M14 — Extension production lifecycle
Objective: complete registry/install/update/trust/compatibility path for chosen API subset.
Prerequisites: M1/M2/M5/M6.
Tasks: Open VSX/VSIX discovery, package verification, dependency graph, activation/disposal, settings/contributions, webview isolation, compatibility reports, rollback and Safe Mode.
Dependencies: registry APIs, approved license policy, host decision and certified fixture extensions.
Likely modules: ide/extensions, platform/policy, registry and host packages.
Risks: unsupported APIs, unconfined Node code, native ABI breakage, malicious updates.
Tests: real activation/use/disposal by tier, hostile package, update rollback and host crash without editor loss.
Acceptance: full/partial/unsupported labels match evidence for exact versions; blocked packages cannot bypass policy via VSIX.
Definition of Done: publishable API support list, revocation and compatibility regression suite.
Complexity: Very high.

M15 — Agent project integration
Objective: reviewed multi-file project operations with actual validation feedback.
Prerequisites: M1/M3/M5/M6; other subsystem tools exposed only when certified.
Tasks: context builder, file/hunk diff review, version checks, checkpoints/rollback, command plan approval, budgeted repair loop, redaction and evidence summaries.
Dependencies: existing Agent/provider/auth integration and stable broker services.
Likely modules: agent/ide-tools, ChangeSetManager, context/index service and review UI.
Risks: prompt injection, overwrites, secret leakage, endless loops and fake validation claims.
Tests: three-file edits, partial approvals, simultaneous user changes, safe rollback, denied commands and injected log instructions.
Acceptance: authorized build loop succeeds or reports actual limits; no bypass of file/process/device permissions.
Definition of Done: clear human review and cancellation/recovery across all exposed tools.
Complexity: High.

M16 — Performance, security and final end-to-end release
Objective: release only verified supported workflows with safe installation/update/recovery.
Prerequisites: completed milestones selected for release; deferred scope explicitly removed from promises.
Tasks: benchmarks/soak; OS/CPU matrix; clean machine installations; threat-model review; license/SBOM notices; accessibility study; upgrade/downgrade recovery; docs and support matrix.
Dependencies: hardware lab, signing infrastructure and reviewed distribution artifacts.
Likely modules: cross-cutting runtime/UI, installer/updater, CI/E2E fixtures and release documentation.
Risks: integration regressions, broad resource footprint and incomplete platform claims.
Tests: section 24 real integrations and failure injection; existing Agent/Computer/Meetings/auth regression suite.
Acceptance: section 25 gates pass for exact release scope; incomplete features remain visibly excluded/partial.
Definition of Done: immutable evidence manifest, signed release artifacts where required, rollback plan and accountable owners.
Complexity: High; hardening occurs throughout, not only at M16.

Recommended dependency path: M0 -> M1 -> M3 -> M4/M5 -> M6 -> useful core release. Run M2 before committing extension architecture. Mobile build and devices M9/M10 enable Flutter M12 and Android debugger M11 as separate tracks. Designers M13 and executable extension breadth M14 must not block a truthful narrower core release.

======================================================================
24. VERIFICATION STRATEGY AND ACCEPTANCE SCENARIOS
======================================================================

24.1 Evidence and test categories
A = automated unit/contract/property/fuzz tests; I = real process/toolchain integration; E = desktop end-to-end automation; M = manual UX/accessibility; H = hardware/virtualization/device dependent. A mocked provider is useful for error-state unit tests but never counts as I/H evidence.
Each certification record stores requirement IDs, fixture commit/digest, app build, exact tool/extension versions, OS/arch/hardware, network/cache state, command/operation outcomes, artifacts/digests, screenshots where useful, logs after redaction, tester/runner and timestamp. Failed and skipped steps remain visible.
Default fixture suite: one minimal and one multi-project/reference fixture per applicable language; malformed manifests; dependencies requiring credentials; paths with spaces/Unicode; read-only roots; large workspaces; malicious tasks/extensions; offline cache; device disconnect; corrupted downloads. Performance fixtures are separate from small correctness fixtures.

24.2 Objective acceptance scenarios
AC-01 [A/I/E; PRJ-001..004]: create each certified template into an empty directory on clean host; compare authored manifest; restore; native build/validation and smoke test succeed. Missing referenced file is failure.
AC-02 [A/I; PRJ-002/005]: create into conflicting/nonempty path; existing sentinel file hash remains unchanged; user receives collision plan or import option.
AC-03 [I/E; PRJ-006]: interrupt after generation and during restore; resume without overwriting edited source; final readiness reflects actual verification.
AC-04 [I/E; PRJ-007..011]: import two-project solution, preserve native manifests, select startup target, close/reopen and resolve references/configuration consistently.
AC-05 [A/I; BASE-003..006]: migrate prior settings/workspace fixture; no auth/provider/token loss; unsupported downgrade is read-only or safely recoverable.
AC-06 [A/E; EDT-001..004]: edit same file in two splits; save, crash and recover dirty changes; external modification conflict retains both versions.
AC-07 [I/E; LANG-002..004]: completion, definition, references and rename on imported symbol work; transformed project compiles; stale server response does not edit newer revision.
AC-08 [I/E; LANG-006]: formatter times out or returns late while user types; latest user text remains intact and failure is visible.
AC-09 [A/E; NAV-002]: search/replace across fixture with one changed file; correct replacements applied; conflicting file skipped with reason; cancellation stays responsive.
AC-10 [I/E; TERM-001..004]: PTY input/output/resize and Ctrl+C work on certified hosts; closing task cleans owned child tree; unrelated process survives.
AC-11 [I/E; GIT-001..003]: stage hunk, commit, branch, merge conflict and recovery; user content preserved; destructive operation denied without explicit grant.
AC-12 [I; SDK-001..004]: two installed runtime versions and one external SDK discovered; project pin selects correct executable; parent/global environment remains unchanged.
AC-13 [I; SDK-005..008]: revoked consent, checksum mismatch and interrupted archive each prevent activation; prior healthy install still works.
AC-14 [I; SDK-008]: resumable download validator changes; implementation restarts rather than concatenating incompatible ranges; final digest verifies.
AC-15 [I; SDK-009..011]: repair corrupted managed binary; block in-use uninstall; external SDK cannot be deleted through managed uninstall.
AC-16 [A/I; BLD-001..004]: DAG with shared dependency builds prerequisite once, schedules independent targets correctly and invalidates cache after relevant input/toolchain change.
AC-17 [I/E; BLD-005..009]: cancel real long build; no falsely Ready artifact; error line navigates correctly; changed source marks result stale.
AC-18 [I/E; RUN-001..004]: app receives configured arguments/cwd/env; readiness gate waits for service; port collision reports owner-independent recovery without killing another process.
AC-19 [I/E; DBG-001..006]: real breakpoint binds, stop occurs at expected line, local value matches fixture, step and continue succeed, session ends with correct ownership cleanup.
AC-20 [I; DBG-007]: debug adapter crashes while paused; source remains usable, breakpoint store persists and attached external process is not blindly killed.
AC-21 [I/E; TST-001..004]: pass/fail/skip/cancel/zero-test fixtures map to distinct states; assertion source navigation and real report counts match runner output.
AC-22 [I/H; PKG-001..005]: package each claimed output, verify digest/signature status, install/run on clean appropriate target; absent runtime dependency produces a failed certification.
AC-23 [I/E; DOT-001..007]: .NET solution/library/test/API workflow passes; RID/configuration change selects valid outputs; prohibited debugger package is not installed.
AC-24 [I/H; CPP-001..007]: C/C++ console/library/Qt or Win32 variant compiles with each certified kit; library consumer links; native breakpoint hits; incompatible kit change does not reuse old cache.
AC-25 [I/H/M; DES-WF]: create nested layout and event; save/build/run/reopen ten times; properties/control IDs/event count remain correct; unrelated handwritten methods survive.
AC-26 [I/H/M; DES-WPF]: valid XAML renders; binding error maps to source; malformed XAML preserves last valid preview marked stale; source remains editable.
AC-27 [I/H; DES-QT]: external Qt Designer saves .ui; SXCLAW rebuild reflects property/layout; code-behind remains; concurrent edit causes conflict UI.
AC-28 [I/H; AND-001..006]: create Java XML/Kotlin Compose with pinned set; real wrapper runs; sync identifies variants/resources; mismatched JDK fails with targeted repair.
AC-29 [I/H; AND-007..013]: resource/manifest error maps correctly; optional Room/navigation sample runs; cold launch/rotation/background behavior matches fixture expectations.
AC-30 [I/H; AND-014..020]: unit and instrumentation tests run; correct APK installed; application ID suffix launches correct component; AAB never sent to adb install.
AC-31 [I/H; AND-DBG]: actual Java and Kotlin breakpoint/locals/step on official emulator; source/artifact mismatch is visible; detach cleans owned forward.
AC-32 [I/H; FLT-001..004]: real Flutter generator creates declared selected platforms; pub resolution and analyzer/tests pass; bundled Dart SDK selected.
AC-33 [I/H/E; FLT-005]: change visible widget while counter state is nonzero; supported Hot Reload updates UI and preserves state; Hot Restart resets; compilation failure reports failure.
AC-34 [I/H; FLT-006..010]: Dart debugger works; DevTools connects locally; target-specific build outputs run; unsupported host target disabled; native change requires rebuild.
AC-35 [I/H; DEV-001..006]: fresh SDK/image plan shows source/license/disk; install verifies; AVD profile is actually present; interrupted install recovers safely.
AC-36 [H/M; DEV-007..010]: virtualization-disabled/unsupported ABI/low-disk hosts receive accurate preflight; no silent privileged/global change; physical target remains an alternative.
AC-37 [H/E; DEV-011..014]: AVD cold boots to actual readiness, installs/launches app and accepts input; two connected targets prove serial-specific action.
AC-38 [H/E; DEV-015..018]: chosen app logs, screenshot and port mapping work; Stop removes only owned processes; Wipe requires confirmation and affects only selected AVD.
AC-39 [H/M; DEV-019..021]: USB unauthorized/offline/disconnected states correctly detected; on-device authorization required; app uninstall data loss disclosed.
AC-40 [A/I/E; EXT-005..011]: exact extension fixture versions install/activate/use/dispose; partial API limitations shown; dependencies/cycles handled; disabled commands no longer exist.
AC-41 [A/I; EXT-008/012..015]: malicious archive/webview/unsupported native binary blocked; host crash does not close editor; update failure rolls back package.
AC-42 [A/I/E; AI-001..004]: Agent proposes three related files; file-level approval applied; stale base rejected; rollback preserves later user modifications.
AC-43 [A/I; AI-005..009]: denied command never executes; repo/log prompt injection cannot access secrets/change policy; repair loop stops at configured budget.
AC-44 [I/E; AI-010..013]: actual failing build feeds bounded repair; final response distinguishes tests run from not run; provider timeout leaves recoverable diff.
AC-45 [A/I; SEC/REC]: forged IPC, path escape, secret export and untrusted project auto-run denied; restart replays journal without duplicate actions or source loss.
AC-46 [M/H; UX-A]: keyboard and screen-reader journeys pass across supported hosts; 200% scale, IME and high contrast remain usable.
AC-47 [I/H; PERF]: recorded benchmarks meet frozen limits and regression policy; eight-hour soak shows bounded process/handle/log growth.
AC-48 [I/H/E; BASE/REC]: upgrade existing app/profile, operate all workspaces, fail update and recover; uninstall preserves user projects/external SDKs.

24.3 Release coverage rules
Stable channel requires all mandatory scenarios for its declared scope. A skipped hardware test blocks FULL status for that hardware combination. Optional extension/framework integrations can remain experimental with a precise known-limits page. Flaky tests are investigated; repeated reruns do not erase evidence of instability.
Automation runs unit/contracts on every relevant change; provider integration on changed toolchain/adapter/template versions; full clean-machine/hardware suite before certification and release. Broader testing is triggered by affected dependencies and risk, not indiscriminate repetition after unrelated documentation edits.

======================================================================
25. RELEASE GATES AND DEFINITION OF DONE
======================================================================

Gate G0 — Repository reality: current commit, actual module map and regression baseline recorded. Unverified reports are not used as acceptance evidence.
Gate G1 — Platform safety: typed IPC/policy, ownership-safe process management, secure credentials, file-conflict protection and crash recovery pass adversarial tests.
Gate G2 — Real project: each exposed stable template has valid file manifest, exact compatibility set and successful real create/restore/build-or-validate/run/test/reopen result.
Gate G3 — Tooling truth: language/debug/test/extension capabilities are reported per operation/version/platform. Unsupported commands are disabled with explanation.
Gate G4 — Mobile reality: actual official emulator and physical-device receipts for claimed flows; no mock boot/install/log/debug results counted.
Gate G5 — Designer reality: a Round-Trip badge requires real edit/source/save/build/reopen evidence; preview and external integration remain distinct.
Gate G6 — Supply chain/legal: package origin, component licenses/notices, redistribution decisions and registry access reviewed; proprietary restricted dependencies not silently bundled.
Gate G7 — Nonfunctional quality: measured performance, accessibility, log/secret redaction and clean-machine installer/update/uninstall behavior meet approved thresholds.
Gate G8 — Existing-product continuity: Agent, Computer, Meetings, auth/provider settings, existing editor/terminal and user profiles retain required behavior.
Gate G9 — Operational support: troubleshooting, known limitations, rollback/safe mode, diagnostic export and ownership of each shipped provider documented.

Feature Definition of Done
1. Normative requirements have linked implementation and test IDs.
2. User-visible flow works against real tools and files on each claimed combination.
3. No placeholder action, fake progress/success or hard-coded sample output remains.
4. Happy path, denial, cancellation, offline, crash and retry behavior is specified and tested where applicable.
5. UI uses existing design system, keyboard navigation and accessible status text.
6. Security review matches actual isolation strength; no unsupported sandbox or license claim.
7. Data migration and rollback preserve user work; secrets are not stored in shared manifests.
8. Documentation identifies external downloads, host restrictions and optional versus required components.
9. Artifact/version/provenance and compatibility evidence is retained.
10. A reviewer unfamiliar with the implementation can reproduce the documented workflow.

Whole-platform completion means all requested mandatory subsystems have their promised scope delivered or explicitly re-scoped by product decision. Shipping a limited core release does not mean the entire Master PRD has been implemented. Scope changes require updated requirements, UI claims and acceptance matrix.

======================================================================
26. RISKS, MITIGATIONS, AND EXTERNAL DEPENDENCIES
======================================================================

Risk | Impact | Likelihood before audit | Mitigation and release trigger | Owner role
RISK-01 Existing implementation differs from reports | major rework/regression | High | M0 runtime audit; wrap/reuse only evidenced code; block sign-off without baseline | Desktop architecture.
RISK-02 Universal-IDE scope outgrows resources | incomplete/unstable breadth | High | certify vertical slices, maintain per-operation matrix, fund each provider owner | Product/engineering lead.
RISK-03 VS Code API compatibility underestimated | extensions install but fail in projects | High | M2 real fixture spike and explicit API subset; no universal compatibility promise | Extension platform.
RISK-04 Restricted marketplace/debugger/designer use | blocked distribution or unusable feature | High | official license review per binary/source/channel; approved alternatives or explicit exclusion | Legal/release architecture.
RISK-05 WinForms/WPF source loss | irreversible user damage | High | owned syntax subset, revision checks, checkpoints, source-only fallback and round-trip corpus | Designer team.
RISK-06 Android semantic/debug tooling gap | build works but professional workflow incomplete | High | separate JDWP/model spikes; Partial status until real tests pass | Mobile tooling.
RISK-07 AGP/Gradle/JDK/Kotlin/Flutter version drift | setup/build failures | High | tested compatibility sets, pinned generators/protocols, no independent latest selection | Toolchain maintainers.
RISK-08 Hypervisor/GPU/ABI diversity | emulator fails or is unusable | High | preflight, host matrix, explicit supported backend; physical-device option | Device platform.
RISK-09 Extension/build code escapes claimed restrictions | file/secret compromise | High | truthful isolation labels, restricted mode, tested OS isolation where offered, full-trust disclosure otherwise | Security.
RISK-10 Renderer or IPC compromise | privileged action execution | Medium/high | narrow bridge, origin/schema/capability validation, no arbitrary shell API | Desktop security.
RISK-11 Corrupt/supply-chain downloads | code execution or broken installation | Medium | vendor signature/checksum/provenance, staging, revocation, safe archive extraction | Release/toolchains.
RISK-12 Multiple SDK/cache copies | excessive disk consumption | High | canonical inventory, leases, shared cache accounting, explicit ownership cleanup | Toolchains.
RISK-13 Gradle/ADB/shared process conflicts | disruption of other tools/projects | Medium | provider-specific cancellation, process identity, no kill-by-name/global restart default | Process/mobile platform.
RISK-14 AI overwrites or fabricated success | data loss and loss of trust | High | base revisions, file approvals, journaled changes, actual job evidence, bounded loops | Agent integration.
RISK-15 Prompt injection and context leakage | credential/source exfiltration | High | independent tool authorization, redaction, context scope/destination control, malicious fixtures | AI security.
RISK-16 Signing key mishandling | compromised releases | Medium/high | OS secure storage, secret refs, no model access, scoped signing/export authorization | Security/release.
RISK-17 Large workspace responsiveness | unusable editor | Medium/high | lazy services, bounded queues, incremental indexing, benchmark/soak gates | Performance owner.
RISK-18 Incorrect cross-platform claims | broken builds/packaging | High | host-target-specific records, clean-target tests, disabled invalid choices | QA/release.
RISK-19 Native designer/extension custom code crashes | UI instability | High | separate hosts, crash budgets, safe mode and source editing fallback | Desktop platform.
RISK-20 Dependency manager scripts and SQL actions | unauthorized side effects | Medium/high | trust policy, explicit connection/task plans and sandbox disclosures | Security/data adapters.
RISK-21 Licensing or official API terms change | revoked integration | Medium | periodic release-time review, provenance timestamps, kill-switch/revocation and alternative providers | Release management.
RISK-22 Schema migration/downgrade failure | user state loss | Medium | real old-version fixtures, transactional migration, backups and read-only fallback | Persistence owner.

External dependency register
DEP-01 Current SXCLAW source/docs/build access: required for M0 and final module-path decisions; unavailable during PRD preparation.
DEP-02 Official compiler/runtime/SDK distributions: required per selected language; no assumed right to mirror/rebundle.
DEP-03 Language servers/debug adapters: provider-specific quality, licensing, maintenance, native architecture and runtime support.
DEP-04 Open VSX/enterprise registry availability and extension author terms: required for discovery; local certified VSIX can provide offline fallback.
DEP-05 Android official SDK/CLI/images, Gradle repositories and compatible JDK: required for mobile setup; versions pinned after validation.
DEP-06 Virtualization, GPU drivers, USB drivers and physical devices: external host dependencies outside ordinary app privileges.
DEP-07 Flutter/Dart and host-native toolchains: required per target; Xcode and Apple signing for eligible Apple workflows.
DEP-08 OS credential store, app signing certificates and update distribution: required for production desktop delivery; local development uses explicit nonproduction handling.
DEP-09 Existing SXCLAW AI providers/auth infrastructure: reused only after auditing data handling and tool boundaries.
DEP-10 Legal/security approval for exact distributed binaries: blocks affected integration, not unrelated editing features.
Every dependency record must gain version, source, license decision, owner, update policy, fallback and last verified evidence before release.

======================================================================
27. OPEN QUESTIONS AND DECISION REGISTER
======================================================================

Open questions are not concealed assumptions. Defaults below let low-risk design proceed; decisions that materially affect compatibility, legal rights or security block only the dependent implementation until resolved.

Q01 What editor, UI framework, IPC and persistence actually exist? Default: preserve current proven choices. Owner: architecture. Gate: M0 before concrete file-level refactor.
Q02 Which host/architecture ships first? Proposed: Windows x64 because supplied project path and Windows desktop requirements dominate. Owner: product. Gate: M1 certification scope.
Q03 What does existing extension infrastructure really execute? Default: no claimed VS Code compatibility until tested. Owner: extensions. Gate: M2.
Q04 Is broad compatibility valuable enough to justify a workbench migration? Default: retain shell and implement published subset. Owner: product/platform. Gate: M2 ADR with cost and regression impact.
Q05 Which exact .NET language/debug providers are legally distributable and work with chosen runtime? Default: evaluate open alternatives; no restricted debugger fallback. Owner: .NET platform/legal. Gate: M8 debugger certification.
Q06 Which Kotlin language/model and Android debug provider will be used? Default: build/run first; separate semantic/debug gate. Owner: mobile. Gate: M9/M11.
Q07 Can current Android CLI preview/device capabilities satisfy requirements without Android Studio? Default: evaluate exact commands and dependencies, no assumed Studio embedding. Owner: mobile. Gate: M9/M11 preview spike.
Q08 What initial WinForms syntax/control subset is commercially sufficient? Proposed: section 11 standard controls; user-authored custom controls source-only. Owner: product/designers. Gate: M13 scope freeze.
Q09 Is WPF full visual editing required for first professional release? Proposed: source plus reliable preview first; full round trip remains planned. Owner: product. Gate: M13 release label.
Q10 Will Qt tools be user-installed or bundled? Proposed: discover/user-install first; redistribution only after component review. Owner: release/legal. Gate: Qt integration packaging.
Q11 Which exact stable toolchain/version sets are certified? Default: no hard-coded latest; create sets from clean-host tests. Owner: each provider. Gate: template promotion.
Q12 What are supported offline/enterprise proxy policies? Proposed: offline local workflows after caching, per-user proxy settings and approved registries. Owner: enterprise/security. Gate: M4.
Q13 What telemetry is already collected? Default: inspect and preserve documented consent boundaries; no new source upload. Owner: privacy/platform. Gate: M0/M1.
Q14 Does existing auth permit local editing when offline or signed out? Proposed: core local project access should not need a cloud request; entitlement details need product decision. Owner: product/auth. Gate: M0 baseline.
Q15 Which runtime process isolation is enforceable per OS? Default: Restricted Mode plus truthful full-trust execution; sandbox badge only after adversarial tests. Owner: security. Gate: M1/M14.
Q16 What staffing, budget and release dates apply? Unknown. No date/session commitments inferred. Owner: product/engineering. Gate: planning after spikes.
Q17 What exact legal/business distribution model applies to SXCLAW? Unknown. Affects copyleft/commercial component decisions and notices. Owner: product/legal. Gate: distributed native tooling decisions.
Q18 Is iOS part of initial Flutter delivery? Proposed: later macOS-only certification, with existing host SDK setup requirements; never Windows-local iOS build. Owner: product/mobile. Gate: target matrix.

Architecture decision records to create in the actual repository
ADR-001 Existing service reuse and facade boundaries.
ADR-002 Editor/workbench/extension-host strategy and supported APIs.
ADR-003 Trust, grants, OS isolation and executable extension policy.
ADR-004 Workspace schema, portable/local split and migration.
ADR-005 Toolchain provenance, ownership, version resolution and environment.
ADR-006 Android model/debug provider and CLI-version strategy.
ADR-007 Flutter tool session and device-identity reconciliation.
ADR-008 Designer model/source ownership and native-host integration.
ADR-009 Artifact/signing provenance and release workflow.
ADR-010 Agent context, transaction approval and rollback model.
Each ADR records problem, considered options, selected option, evidence, license implications, consequences, rollback and review trigger.

27.1 Additional practical language investigation
PowerShell: official PowerShell Editor Services provides language and debugging services via standard editor protocols [R27]. Proposed first additional executable language because Windows-oriented workflows benefit. Start with script/module/test templates; independently certify host/version/execution policy. Do not install a restricted Marketplace package merely because upstream service source is available.
Swift: official tooling includes SourceKit-LSP integration [R28]. Candidate console/package template using Swift Package Manager; platform-specific Apple app development remains tied to Apple toolchains. Swift language support on another host does not imply iOS app build/sign support.
Ruby: official installation guidance identifies different platform installation paths [R29]. Candidate CLI/gem/test, later Rails API; require version manager/runtime selection, native gem build dependencies and a certified semantic/debug provider before FULL status.
Zig: upstream documentation describes a native build system and package mechanisms [R30]. Candidate console/library/test templates; pin compiler/build API version and certify debugger/language service separately. Do not infer stable editor APIs from a successful compile.
Bash/configuration languages: prioritize syntax, schema validation and trusted task integration. Bash availability on Windows is explicit. R/Lua remain demand-driven candidates without researched integration selection in this PRD.

27.2 Minimum machine-readable catalog contracts
The following is illustrative contract shape; actual published entries require exact, tested values. Symbolic placeholders here are specification variables, not shipped template data.

Template contract:
{
  "schemaVersion": 1,
  "id": "sxclaw.android.kotlin-compose",
  "version": "<certified-template-version>",
  "contentDigest": "<verified-digest>",
  "compatibilitySetId": "<tested-android-set-id>",
  "generator": {"kind": "bundled-template", "entry": "<validated-entry>"},
  "inputs": ["name", "applicationId", "location", "minSdk", "targetProfile"],
  "operations": ["restore", "build", "run", "test", "package"],
  "verification": {"fixtureId": "<fixture>", "evidenceId": "<real-run>"},
  "licenseDecisionRef": "<reviewed-record>"
}

Compatibility report contract:
{
  "subject": "publisher.extension@exact-version",
  "host": {"os": "windows", "arch": "x64", "sxclawBuild": "<tested-build>"},
  "status": "partial",
  "supportedOperations": ["theme", "grammar"],
  "unsupportedOperations": [{"name": "debug", "reason": "adapter not certified"}],
  "evidenceRefs": ["<fixture-run-id>"],
  "licenseState": "approved-for-selected-channel",
  "verifiedAt": "<timestamp>"
}

Schema validation rejects unknown execution fields and unresolved placeholders in production catalogs. Evidence IDs must refer to retained actual results; a UI or Agent cannot self-assign verified status. Provider-specific schemas extend these records through versioned namespaces, not arbitrary executable JSON.

======================================================================
28. ARCHITECTURE AND LIFECYCLE DIAGRAMS
======================================================================

These Mermaid source blocks are intentionally included in the .txt deliverable. They can be rendered when the document is imported into a Markdown/Mermaid-capable editor. Diagrams describe the proposed architecture, not observed existing implementation.

28.1 High-level architecture and trust boundary
```mermaid
flowchart TD
  UI["Existing SXCLAW shell and Code UI"] --> Bridge["Validated preload bridge"]
  Bridge --> Broker["Workspace broker and policy"]
  Broker --> Files["Files, projects and journals"]
  Broker --> Jobs["Process and job supervisor"]
  Broker --> Agent["Existing Agent tool gateway"]
  Jobs --> Language["Language and debug providers"]
  Jobs --> Hosts["Extension and designer hosts"]
  Jobs --> Mobile["Android and Flutter adapters"]
  Mobile --> Tools["SDK tools, ADB and emulator"]
  Hosts --> Policy["Sandbox or disclosed full trust"]
  Language --> Policy
  Files --> State["Portable metadata and local state"]
```

28.2 Project creation lifecycle
```mermaid
flowchart TD
  Input["Wizard input"] --> Plan["Validate and preview plan"]
  Plan --> Consent{"Tools and execution authorized?"}
  Consent -->|No| Hold["Save plan or cancel"]
  Consent -->|Yes| Stage["Acquire tools and stage files"]
  Stage --> Verify["Restore and verify"]
  Verify --> Pass{"Checks pass?"}
  Pass -->|Yes| Commit["Commit and verify final paths"]
  Commit --> Ready["Register ready project"]
  Pass -->|No| Recover["Retain repairable state"]
  Recover -->|Retry failed stage| Verify
```

28.3 Toolchain installation transaction
```mermaid
flowchart TD
  Resolve["Resolve project constraints"] --> Existing{"Healthy compatible install?"}
  Existing -->|Yes| Lease["Reuse with lease"]
  Existing -->|No| Plan["Show source, license and disk plan"]
  Plan --> Approve{"Approved?"}
  Approve -->|No| Pending["Keep project pending"]
  Approve -->|Yes| Download["Download or resume"]
  Download --> Integrity{"Provenance and digest valid?"}
  Integrity -->|No| Reject["Reject and retain prior version"]
  Integrity -->|Yes| Stage["Extract and health-check staging"]
  Stage --> Healthy{"Probe passes?"}
  Healthy -->|No| Reject
  Healthy -->|Yes| Activate["Atomically activate and register"]
```

28.4 Unified build pipeline
```mermaid
flowchart TD
  Request["Build profile and source revision"] --> Plan["Resolve tools and task DAG"]
  Plan --> Trust{"Execution authorized?"}
  Trust -->|No| Pending["Await authorization"]
  Trust -->|Yes| Restore["Restore and configure"]
  Restore --> Schedule["Schedule ready tasks"]
  Schedule --> Execute["Execute with bounded resources"]
  Execute --> Result{"Required tasks passed?"}
  Result -->|No| Failed["Diagnostics and failed state"]
  Result -->|Yes| Verify["Discover and verify artifacts"]
  Verify --> Complete["Record provenance and completion"]
  Execute -->|Cancel| Stop["Stop owned work and mark partial"]
```

28.5 Debugging lifecycle
```mermaid
stateDiagram-v2
  [*] --> Resolving
  Resolving --> Unsupported: missing capability
  Resolving --> Initializing: provider verified
  Initializing --> Configuring: adapter ready
  Configuring --> Running: launch or attach complete
  Running --> Paused: breakpoint or pause
  Paused --> Running: step or continue
  Running --> Terminating: stop or exit
  Paused --> Terminating: stop or detach
  Initializing --> Failed: adapter error
  Running --> Failed: connection lost
  Failed --> Terminating: cleanup owned resources
  Terminating --> [*]
  Unsupported --> [*]
```

28.6 Extension installation and activation
```mermaid
flowchart TD
  Discover["Registry or local VSIX"] --> Inspect["License and compatibility inspection"]
  Inspect --> Allowed{"Allowed and supported subset?"}
  Allowed -->|No| Block["Show unsupported or blocked reason"]
  Allowed -->|Yes| Consent["Review permissions and dependencies"]
  Consent --> Install["Verify and install transaction"]
  Install --> Idle["Enabled, awaiting activation event"]
  Idle --> Host["Launch selected host profile"]
  Host --> Active["Register supported contributions"]
  Active --> Disable["Dispose and disable"]
  Active --> Update["Stage compatible update"]
  Update --> Check{"Activation checks pass?"}
  Check -->|Yes| Active
  Check -->|No| Rollback["Restore previous version"]
```

28.7 Android project and emulator workflow
```mermaid
flowchart TD
  Project["Create Kotlin or Java project"] --> Tools["Resolve compatible Android tools"]
  Tools --> Select{"Usable device selected?"}
  Select -->|Physical| Authorize["Verify USB authorization"]
  Select -->|Virtual absent| Image["Approve image and create AVD"]
  Image --> Boot["Check acceleration and boot"]
  Select -->|Virtual present| Boot
  Authorize --> Ready["Verify target readiness"]
  Boot --> Ready
  Ready --> Build["Build selected debug APK"]
  Build --> Install["Install on explicit serial"]
  Install --> Launch["Resolve component and launch"]
  Launch --> Observe["Logs and certified debugger"]
  Observe --> Edit["Edit source"]
  Edit --> Build
```

28.8 AI-assisted coding transaction
```mermaid
flowchart TD
  Intent["User task and scoped context"] --> Plan["Agent proposes plan and diffs"]
  Plan --> Review{"Files approved?"}
  Review -->|No| Revise["Revise or stop"]
  Revise --> Plan
  Review -->|Yes| Compare{"Base revisions still match?"}
  Compare -->|No| Conflict["Reconcile without overwrite"]
  Conflict --> Plan
  Compare -->|Yes| Apply["Checkpoint and apply transaction"]
  Apply --> Tasks["Run approved validation jobs"]
  Tasks --> Outcome{"Evidence meets goal?"}
  Outcome -->|Yes| Report["Summarize actual changes and tests"]
  Outcome -->|No, budget remains| Plan
  Outcome -->|No, budget exhausted| Report
  Apply -->|User rollback| Revert["Restore with conflict checks"]
```

======================================================================
29. IMPLEMENTATION-READINESS REPORT
======================================================================

Readiness verdict: ready for repository discovery, architecture decisions and a constrained first implementation slice. Not ready to assert present feature completeness, lock concrete existing file paths, certify binary licenses, or promise whole-platform delivery dates. The missing repository is an explicit evidence limitation, not a reason to omit the requested architecture.

Architectural prerequisites
1. Audited reuse of existing shell, providers, auth, editor, terminal, SDK and extension services.
2. Validated IPC and central authorization/process/file transaction infrastructure.
3. Versioned workspace/project/template/capability models and provider contracts.
4. Toolchain ownership/provenance/resolution with optional user-approved installation.
5. Real build/debug/test/artifact adapter harness before broad language claims.
6. Windows and mobile hardware test capacity plus legal clearance for selected integrations.

Highest-risk components
Executable VS Code API compatibility and Node-host isolation; Android semantic model and ART/JDWP debugging; source-preserving WinForms/WPF visual design; native debugger/marketplace/designer licensing; cross-platform emulator and toolchain behavior. These require early proof through real fixtures, not UI-first implementation alone.

Recommended first implementation milestone
Execute M0, then deliver M1 plus one M3 vertical slice. The concrete first user outcome is: open existing SXCLAW -> Code -> create one audited Python or TypeScript template -> select an already installed compatible runtime -> inspect generated files -> run actual validation/test and application -> edit -> close/reopen -> recover from an intentionally interrupted operation. Choose whichever existing provider is most complete after audit; do not arbitrarily rewrite it.
Required evidence: repository commit and service map, baseline regressions, exact generated manifest, executed command/results, no global environment change, correct file/version conflict behavior, process cancellation, and preserved existing Agent/Computer/Meetings/auth workflows.

Next go/no-go decisions
After that slice, select extension-host strategy (M2), approve the optional SDK install system (M4), and validate two real debug adapters (M6). Run independent Android model/debug and designer feasibility spikes before committing parity language in UI or marketing. An Android build/run release and a Flutter release can progress while native Android debug and Windows designers remain accurately scoped research tracks.

Not performed during this PRD
No access to C:\Users\SIDHU\Documents\NEWAP; no reading of its named memory/session documents; no repository modification; no compile/run/test of SXCLAW or template output; no SDK/emulator installation; no license approval for redistribution; no hardware benchmark. The detailed verification steps above define how implementation teams must establish those facts.

======================================================================
30. RESEARCH SOURCES AND PROMPT COVERAGE MAP
======================================================================

Research reviewed on 30 October 2026. Official documentation is used for external integration facts; architecture, UX, budgets, permission flows, test cases and milestones are proposed SXCLAW requirements. Rolling documentation can change: retain exact versioned references and license copies when implementing. No unsupported claim of legal clearance is made.

R01 — Electron security guidance
https://www.electronjs.org/docs/latest/tutorial/security
Basis: renderer isolation, constrained privilege exposure and secure application boundaries. SXCLAW-specific policy/journal designs are proposals.

R02 — Language Server Protocol specification
https://microsoft.github.io/language-server-protocol/specifications/lsp/3.17/specification/
Basis: language-service protocol and capability-oriented integration. Selected protocol version and server features require testing.

R03 — Debug Adapter Protocol overview
https://microsoft.github.io/debug-adapter-protocol/overview.html
Basis: standardized debugger/client separation. DAP support alone does not certify a particular target runtime.

R04 — Eclipse Open VSX official project
https://github.com/eclipse-openvsx/openvsx
Basis: vendor-neutral extension registry alternative. Registry and individual extension licensing are distinct.

R05 — Visual Studio Code FAQ, licensing and Marketplace access
https://code.visualstudio.com/docs/supporting/faq
Basis: restrictions on Marketplace use and Microsoft-distributed extensions outside the identified product family. Exact package/source/channel terms still require review.

R06 — VS Code extension capabilities and extension hosts
https://code.visualstudio.com/api/extension-capabilities/overview
https://code.visualstudio.com/api/advanced-topics/extension-host
Basis: contribution categories, API expectations, host types and activation lifecycle. SXCLAW API coverage is a proposed subset, not verified compatibility.

R07 — Microsoft Windows Forms designer architecture differences
https://learn.microsoft.com/en-us/dotnet/desktop/winforms/controls-design/designer-differences-framework
Basis: out-of-process designer complexity and custom-control design APIs. Not evidence of a freely embeddable standalone Visual Studio designer.

R08 — Qt Widgets Designer manual
https://doc.qt.io/qt-6/qtdesigner-manual.html
Basis: UI forms, properties and signals/slots design workflow; proposed external integration must be tested.

R09 — Qt licensing
https://doc.qt.io/qt-6/licensing.html
Basis: differing commercial/open-source licenses, modules and tool terms. Redistribution review remains component-specific.

R10 — Android Java/JDK build version relationships
https://developer.android.com/build/jdks
Basis: Gradle runtime JDK, source level and Android API constraints are separate; compatibility follows selected AGP/toolchain set.

R11 — Android app signing
https://developer.android.com/studio/publish/app-signing
Basis: APK signing and upload/app-signing distinction for bundle distribution. SXCLAW signing broker is proposed.

R12 — Flutter supported deployment platforms
https://docs.flutter.dev/reference/supported-platforms
Basis: Flutter target support varies by SDK/platform version. This document intentionally does not freeze a moving upstream version matrix as a tested SXCLAW guarantee.

R13 — Flutter tool daemon protocol documentation
https://github.com/flutter/flutter/blob/master/packages/flutter_tools/doc/daemon.md
Basis: machine-oriented tool/device/app integration. Pin protocol behavior to a tested SDK revision.

R14 — Flutter hot reload
https://docs.flutter.dev/tools/hot-reload
Basis: debug-session reload/restart behavior and cases requiring additional restart/rebuild.

R15 — Android sdkmanager documentation
https://developer.android.com/tools/sdkmanager
Basis: existing command-line package management and current documentation directing migration to Android CLI.

R16 — Android avdmanager documentation
https://developer.android.com/tools/avdmanager
Basis: existing AVD command interface and current documentation directing migration to Android CLI.

R17 — Android SDK license agreement
https://developer.android.com/studio/terms
Basis: SDK/system/API package licensing distinct from generic assumptions about Android open source. User/vendor terms must be handled per component.

R18 — CMake presets manual
https://cmake.org/cmake/help/latest/manual/cmake-presets.7.html
Basis: configure/build/test/package presets and project/user preset distinction. Match schema to installed CMake version.

R19 — .NET publishing and runtime identifiers
https://learn.microsoft.com/en-us/dotnet/articles/core/deploying/
https://learn.microsoft.com/en-us/dotnet/core/rid-catalog
Basis: deployment modes and target runtime identifiers; provider-specific constraints still apply.

R20 — NetCoreDbg upstream project
https://github.com/Samsung/netcoredbg
Basis: candidate managed debugger with DAP interface. Exact binary, notices and runtime/platform compatibility require inspection before selection.

R21 — Microsoft .NET Core Debugger component terms
https://visualstudio.microsoft.com/license-terms/mt644895/
https://visualstudio.microsoft.com/license-terms/
Basis: the retrieved component license has product-limited use rights; do not infer an unrestricted SXCLAW integration. This historical/pre-release terms page is a risk signal; review the actual chosen binary's current license, not only this page.

R22 — JetBrains IntelliJ IDEA overview and framework availability
https://www.jetbrains.com/help/idea/discover-intellij-idea.html
https://www.jetbrains.com/help/idea/adding-support-for-frameworks-and-technologies.html
Basis: product/framework capabilities and subscription-dependent differences. The comparative matrix is a design benchmark, not an exhaustive edition audit.

R23 — Android emulator acceleration and command-line operation
https://developer.android.com/studio/run/emulator-acceleration
https://developer.android.com/studio/run/emulator-commandline
Basis: platform-specific acceleration, emulator controls and current AEHD transition notice. Recheck exact installed emulator version before generating flags.

R24 — Android Debug Bridge documentation
https://developer.android.com/tools/adb
Basis: ADB architecture and selected-device operations. SXCLAW lease/ownership/recovery behavior is a proposed safety design.

R25 — Current Android CLI SDK commands
https://developer.android.com/tools/agents/android-cli/commands/sdk
Basis: current SDK list/install/update/remove interface and package-path representation. Legacy adapter remains version-gated.

R26 — Current Android CLI overview
https://developer.android.com/tools/agents/android-cli
Basis: official tooling for project/device/preview workflows and telemetry controls. No claim that these capabilities are already integrated in SXCLAW.

R27 — PowerShell Editor Services upstream
https://github.com/PowerShell/PowerShellEditorServices
Basis: candidate language/debug service for additional PowerShell support.

R28 — Swift official editor integration and tools
https://www.swift.org/documentation/articles/getting-started-with-vscode-swift.html
https://www.swift.org/tools/
Basis: SourceKit-LSP/Swift tooling path; candidate language support is distinct from Apple app targeting.

R29 — Ruby official installation guidance
https://www.ruby-lang.org/en/documentation/installation/
Basis: platform-specific runtime acquisition; native dependencies/provider selection remain implementation gates.

R30 — Zig official build system and overview
https://ziglang.org/learn/build-system/
https://ziglang.org/learn/overview/
Basis: practical compiler/build integration candidate; no universal debugger/editor claim.

Research limitations
Some requested Android AGP release-note URLs did not return accessible content in this research session. Therefore this PRD deliberately does not invent a precise JDK/AGP/Gradle/Kotlin version tuple. Official JDK guidance was available; exact tuple selection is a mandatory implementation validation item. Official registry pages confirm registry purpose, not the availability/license/compatibility of every desired extension. Platform comparison is scoped to feature requirements and architecture rather than an exhaustive live competitor trial.

Prompt coverage map
Executive summary/vision/goals -> sections 1-2.
Personas/use cases/journeys -> section 3.
Full inventory/support/language-platform matrices -> sections 4 and 7-18.
Existing application extension and required repository audit -> sections 1, 5, 23/M0 and 29.
Universal project creation/import/references/migration/persistence -> sections 7 and 9.
Editor/IDE/LSP/TextMate/Git/terminal/panels/accessibility -> sections 8 and 19.
Visual Studio-style C#/C++ professional workflows -> section 10.
Real visual designers and library/legal investigation -> section 11.
Android native lifecycle/templates/build/debug/test/signing -> sections 9.12 and 12.
Flutter templates/protocols/hot reload/DevTools/targets -> sections 9.13 and 13.
Official AVD/emulator/SDK/device/USB/download/recovery -> sections 14 and 16.
Open VSX/VSIX/extension APIs/Marketplace restrictions -> section 15.
Toolchain discovery/install/versions/environment/consent -> section 16.
Unified build/run/debug/test/artifact/package -> section 17.
AI context/permissions/diffs/rollback/feedback -> section 18.
Screen-by-screen behavior and existing design identity -> section 19.
Security/trust/IPC/signing/secret/audit/recovery -> section 20.
Performance/lazy loading/disk/install/update/uninstall -> section 21.
Competitive feature/difficulty/dependencies/OS/verification matrix -> section 22.
Subsystem architecture/models/contracts/events/state/errors/testing -> shared section 6 plus detailed sections 7-18; security/performance contracts in 20-21 apply to every subsystem.
Dependency-aware roadmap/tasks/modules/risks/tests/DoD/complexity -> section 23.
Automated/integration/manual/hardware tests and objective acceptance -> section 24.
Release criteria and definition of complete -> section 25.
Risks/external dependencies -> section 26.
Open questions/decisions/additional languages -> section 27.
Eight requested Mermaid diagrams -> section 28.
Concise implementation-readiness report -> section 29.
Official technical/licensing sources and research limits -> section 30.
# ADDITIONAL MASTER PRD SPECIFICATIONS
## Advanced Engineering, Professional IDE Experience & Platform Completeness

---

# 1. PROFESSIONAL IDE USER EXPERIENCE SPECIFICATION

## 1.1 Unified Development Workspace

SXCLAW shall provide a professional, highly configurable development workspace that combines the productivity patterns of modern IDEs with a consistent application experience.

The workspace shall include:

- Activity Bar
- Workspace Navigation
- Project Explorer
- Solution Explorer
- Editor Tabs
- Multi-Editor Groups
- Breadcrumb Navigation
- Command Palette
- Global Search
- Problems Panel
- Output Panel
- Integrated Terminal
- Debug Console
- Status Bar
- Notifications Center
- Context Menus
- Keyboard Shortcut Manager
- Workspace Layout Manager

Users shall be able to resize, collapse, expand, reposition and restore supported panels.

The application shall preserve workspace state, including open projects, editor tabs, panel positions, selected files and active development targets.

## 1.2 Workspace State Management

The platform shall support:

- Automatic workspace restoration.
- Multiple named workspace layouts.
- Per-project editor preferences.
- Per-language editor configurations.
- Recently opened projects.
- Recently opened files.
- Session recovery after unexpected shutdown.
- Unsaved document recovery.
- Workspace-level settings.
- Global settings.
- Import/export of workspace configurations.

Changes to workspace configuration shall not modify unrelated project files.

## 1.3 Professional Editor Requirements

The editor shall support:

- Syntax highlighting.
- Semantic highlighting where supported.
- IntelliSense.
- Auto-completion.
- Parameter hints.
- Signature help.
- Go to Definition.
- Go to Declaration.
- Find References.
- Rename Symbol.
- Code Actions.
- Diagnostics.
- Formatting.
- Code Folding.
- Multiple Cursors.
- Multi-Selection.
- Bracket Matching.
- Breadcrumbs.
- Minimap.
- Diff Editor.
- Side-by-Side Editing.
- Find and Replace.
- Regex Search.
- File Comparison.
- Document Outline.
- Symbol Navigation.
- Keyboard-First Navigation.

Advanced features shall be enabled according to actual language-server and toolchain capabilities.

---

# 2. PROJECT GENERATION AND TEMPLATE ENGINE

## 2.1 Full Project Generation

SXCLAW shall implement a template-driven project generation engine.

Creating a project must generate a complete, buildable project structure rather than a single demonstration source file.

Each template shall define:

- Project metadata.
- Directory structure.
- Source files.
- Configuration files.
- Dependency declarations.
- Resource directories.
- Asset directories.
- Test directories.
- Build scripts.
- Debug configurations.
- Launch configurations.
- Environment examples.
- Documentation.
- Version requirements.
- Required SDKs and compilers.

## 2.2 Project Template Categories

The platform shall provide templates for:

### C# and .NET
- Console Application
- Class Library
- Windows Forms Application
- WPF Application
- ASP.NET Core Web Application
- ASP.NET Core Web API
- Worker Service
- Unit Test Project

### C++
- Console Application
- CMake Project
- Static Library
- Dynamic Library
- Qt Application
- Qt Widgets Application
- Native Windows Application

### Android
- Kotlin Android Application
- Java Android Application
- Jetpack Compose Application
- XML Views Application
- Android Library
- Basic Activity
- Empty Activity

### Flutter and Dart
- Flutter Application
- Flutter Module
- Flutter Package
- Dart Console Application
- Dart Library

### Other Languages
- Python
- Java
- JavaScript
- TypeScript
- Rust
- Go
- HTML/CSS
- Node.js

Template availability shall be determined by the installed or downloadable dependencies.

## 2.3 Template Validation

Every official template shall pass automated validation.

Validation shall include:

1. Template generation.
2. Directory structure verification.
3. Configuration validation.
4. Dependency resolution.
5. Build verification.
6. Application execution.
7. Debug configuration verification where supported.
8. Test execution where applicable.
9. Artifact generation where applicable.

A template shall not be marked production-ready until its required validation suite passes.

---

# 3. LANGUAGE SUPPORT CAPABILITY CONTRACT

## 3.1 Capability Classification

SXCLAW shall maintain a language capability registry.

Every language and framework shall independently declare support for:

| Capability | Description |
|---|---|
| Syntax | Syntax highlighting |
| LSP | Language Server Protocol |
| IntelliSense | Context-aware completion |
| Navigation | Definition and reference navigation |
| Refactoring | Rename and code transformations |
| Diagnostics | Errors and warnings |
| Formatting | Automatic formatting |
| Build | Compilation or project building |
| Run | Application execution |
| Debug | Debug Adapter Protocol or native debugging |
| Testing | Test discovery and execution |
| Packaging | Executable or application packaging |
| Designer | Visual editing where supported |

## 3.2 Support Levels

Each capability shall have one of the following statuses:

- Production Ready
- Supported
- Partial
- Experimental
- Planned
- Unsupported

SXCLAW shall never advertise full language support merely because syntax highlighting is available.

## 3.3 Capability Transparency

The user shall be able to inspect the support level of each language and framework.

The platform shall display:

- Installed dependencies.
- Missing dependencies.
- Available functionality.
- Unsupported functionality.
- Required setup.
- Compatibility warnings.
- Documentation links.

---

# 4. VISUAL DESIGNER ARCHITECTURE

## 4.1 Designer Framework

SXCLAW shall provide framework-specific visual design capabilities through independent designer integrations.

The architecture shall support:

- Windows Forms Designer.
- WPF Designer.
- Qt Designer.
- Android XML Layout Preview.
- Jetpack Compose Preview.
- Flutter Widget Preview.

These integrations shall not be falsely presented as one universal designer engine. Each framework shall use the appropriate parsing, rendering, serialization and synchronization mechanisms.

## 4.2 Designer Interface

A visual designer shall provide:

- Component Toolbox.
- Component Tree.
- Design Surface.
- Properties Inspector.
- Events Inspector.
- Layout Controls.
- Alignment Tools.
- Spacing Controls.
- Selection Tools.
- Zoom Controls.
- Preview Mode.
- Source Code Mode.
- Undo/Redo.
- Error and Validation Panel.

## 4.3 Bidirectional Synchronization

The visual designer and source code editor shall maintain synchronization wherever the framework supports it.

Requirements:

- Designer changes shall update the corresponding source representation.
- Supported source changes shall update the visual designer.
- Unrelated user-written code shall remain intact.
- Unsupported source constructs shall be reported.
- Serialization shall preserve supported properties.
- Conflicting modifications shall trigger conflict resolution.
- Undo/redo shall cover designer operations.
- Failed designer operations shall not corrupt source files.

## 4.4 Non-Destructive Editing

The designer shall never silently replace entire source files when a smaller targeted modification is sufficient.

The system shall maintain:

- Change tracking.
- Source backups where appropriate.
- Diff previews.
- Conflict detection.
- Recovery mechanisms.
- Serialization validation.
- User confirmation for potentially destructive operations.

---

# 5. C# AND .NET PROFESSIONAL DEVELOPMENT ENVIRONMENT

## 5.1 Solution and Project Management

The C# workspace shall support:

- Solution files.
- Project files.
- Multiple projects.
- Project references.
- Build configurations.
- Target frameworks.
- NuGet dependencies.
- Build output.
- Test projects.
- Launch profiles.

The Solution Explorer shall provide hierarchical project navigation.

## 5.2 C# Language Intelligence

Where supported by the selected .NET SDK and language server, the platform shall provide:

- IntelliSense.
- Diagnostics.
- Code Actions.
- Refactoring.
- Symbol Navigation.
- Documentation Hints.
- Semantic Analysis.
- Formatting.
- Code Completion.

## 5.3 .NET Debugger

The debugger shall support:

- Breakpoints.
- Conditional Breakpoints where supported.
- Step Over.
- Step Into.
- Step Out.
- Continue.
- Pause.
- Variable Inspection.
- Watch Expressions.
- Locals.
- Call Stack.
- Exception Inspection.
- Debug Console.

## 5.4 Windows Forms and WPF

Windows Forms and WPF shall have dedicated designer workflows.

WinForms shall support control placement, properties, event handlers and designer serialization.

WPF shall support XAML editing, visual preview, resources, controls, bindings and synchronization.

Designer capabilities shall be classified according to the actual integration available.

---

# 6. C++ AND NATIVE DEVELOPMENT ENVIRONMENT

## 6.1 C++ Project Infrastructure

SXCLAW shall support:

- CMake Projects.
- Compiler Detection.
- Build Configuration.
- Include Directories.
- Header and Source Navigation.
- Library Linking.
- Build Targets.
- Compiler Diagnostics.
- Native Debugging.
- Project Configuration.

## 6.2 Compiler Integration

The platform shall detect supported compiler installations, including applicable MSVC, Clang and GCC environments.

Compiler selection shall be configurable at project level.

The system shall clearly distinguish between installed, detected, downloadable and unsupported compiler configurations.

## 6.3 Qt Integration

Qt development shall include, where technically supported:

- Qt SDK Detection.
- Qt Project Creation.
- Qt Designer Integration.
- `.ui` File Editing.
- Resource Management.
- MOC/UIC/RCC Build Integration.
- CMake Integration.
- Build and Run.
- Debugging.

---

# 7. ANDROID DEVELOPMENT PLATFORM

## 7.1 Android SDK Infrastructure

SXCLAW shall provide a dedicated Android SDK Manager.

It shall manage:

- Android SDK Platforms.
- Android SDK Build Tools.
- Android Platform Tools.
- Android Command-Line Tools.
- Gradle.
- Android Gradle Plugin compatibility.
- Java Development Kit.
- Kotlin Tooling.
- SDK Licenses.
- Environment Configuration.

SDK installations shall be version-aware and reusable across projects.

## 7.2 Android Project Development

The platform shall support:

- Kotlin.
- Java.
- Jetpack Compose.
- XML Layouts.
- Gradle Projects.
- Android Manifest.
- Resource Management.
- Build Variants.
- App Configuration.
- Dependency Management.
- Build Diagnostics.

## 7.3 Android Virtual Device Manager — Virtual Android Phone (MANDATORY)

### 7.3.1 Product requirement

SXCLAW shall provide a **Virtual Android Phone**: a genuine, installable and runnable
Android virtual device that the user can configure on their own computer and manage from
inside the IDE.

This is a real emulator, not a simulated UI. A rendered phone mock-up, a static screenshot,
or any "device" that is not an actual Android Emulator process attached to ADB shall never
be presented as a virtual device. The feature is a **mandatory part of the Flutter/Android
milestone**, not an optional enhancement: without a device, Flutter's build → deploy →
hot reload → debug loop cannot be completed on a host that has no physical phone.

### 7.3.2 Functional requirements (VAVD-001 … VAVD-012)

| ID | Requirement |
|---|---|
| VAVD-001 | Users can install/configure an Android virtual device on their own computer, including the required SDK packages and a system image. |
| VAVD-002 | The IDE provides an integrated virtual-device manager surface (create, list, inspect). |
| VAVD-003 | A Google Pixel-style phone hardware profile is included (Pixel-class resolution, density, ABI, RAM defaults) and identified by name. |
| VAVD-004 | Compatible Android system images are supported, including Google APIs and Google Play images where officially available and licensing permits; availability is read from the real SDK repository rather than assumed. |
| VAVD-005 | Users can create, start, stop, restart and remove virtual devices. |
| VAVD-006 | Integration with the Android SDK, ADB and the Android Emulator (official tools and their real CLI contracts). |
| VAVD-007 | Flutter projects can install, launch, hot reload and debug on the virtual phone. |
| VAVD-008 | Android application logs (logcat), screenshots and device status are available from the device surface. |
| VAVD-009 | The virtual device is selectable in the project Run/Debug workflow, alongside physical devices. |
| VAVD-010 | Missing SDK components, virtualization prerequisites (Hyper-V/WHPX/AEHD, VT-x/AMD-V), hardware limitations (RAM, disk, GPU/ABI) and incompatible configurations are detected and named. |
| VAVD-011 | Clear installation and troubleshooting workflows are provided, including the exact package list, expected download size, licence prompts and recovery from a failed start. |
| VAVD-012 | Physical Android devices remain fully supported; the virtual phone reuses the same ADB/device-selection layer and never replaces real-device workflows. |

### 7.3.3 Architecture requirements

- **Official tooling wherever possible.** Device creation and lifecycle use `avdmanager`,
  `sdkmanager`, `emulator` and `adb` from the installed Android SDK. No private Google APIs
  and no undocumented emulator control channels are assumed.
- **Never pretend a device exists.** When the emulator package, the system image, the AVD or
  the hypervisor is missing, the manager reports that exact state with the install step that
  fixes it. A device row exists only when the AVD is actually registered on disk; "running"
  requires a live emulator process and an ADB-visible serial.
- **Licensing respected.** Google Play images are offered only when the installed SDK
  repository reports them, and installation requires the user to review and accept the
  applicable Android SDK licence terms. No image is redistributed with SXCLAW.
- **Lifecycle isolated from the renderer.** Emulator processes are owned by a main-process
  service. The renderer receives serialisable status over typed IPC; it never spawns a
  process, builds a shell string, or touches AVD directories. Spawns are argv-only, with
  per-device cancellation and process-tree termination on stop/quit.
- **No silent large downloads.** System images can be several gigabytes. The UI states the
  package ids, download size and disk usage, and installation starts only after explicit
  confirmation. Partial downloads are resumable or cleanly discardable; a failed install
  never leaves a half-registered AVD.
- **Hardware-aware.** The manager probes virtualization support, available RAM and disk, and
  GPU backends, then offers only modes the host can actually run (with a named fallback).
- **Concurrency-safe.** ADB and emulator operations are serialised per device; two IDE
  windows cannot start, wipe or delete the same AVD at once; stopping one device never
  touches another.

### 7.3.4 Dependencies

- JDK (for `avdmanager`/Gradle), Android SDK Command-Line Tools, Platform Tools, the
  Emulator package and a system image (Google APIs or Google Play), plus a compatible ABI.
- Host virtualization: Windows Hypervisor Platform / Hyper-V or AEHD, with VT-x/AMD-V
  enabled in firmware.
- Sufficient RAM and free disk for the image plus the AVD's data partition.
- The Android build foundation (SDK Manager, Gradle compatibility set) precedes the device
  manager; the Flutter run/debug path depends on both.

### 7.3.5 Acceptance tests

| ID | Scenario | Pass criterion |
|---|---|---|
| VAVD-A1 | Host without SDK/emulator | Manager lists the missing components by exact package id; create/start are disabled with the install step; no device is shown as existing. |
| VAVD-A2 | Install Pixel-style profile + image | User reviews ids/size/licence, installation runs, the AVD is registered with the chosen image and Pixel-class hardware profile. |
| VAVD-A3 | Start/stop/restart | `emulator` is spawned by the main process; ADB reports the serial; stop terminates the tree; restart returns the same AVD to a booted state; no orphan process survives. |
| VAVD-A4 | Remove/wipe | Deleting an AVD removes its registration and data, refuses while running, and never deletes unrelated AVDs or the system image. |
| VAVD-A5 | Flutter end-to-end | A Flutter project installs, launches, hot reloads and debugs on the virtual phone; logcat and a screenshot are available; the debug session stops cleanly. |
| VAVD-A6 | Device selection | Run/Debug offers the virtual phone and any physical device; choosing one targets only that serial; disconnecting it produces a named error, not a silent switch. |
| VAVD-A7 | Missing prerequisites | Disabled virtualization, insufficient disk or an incompatible image produce a specific diagnosis and remediation link; nothing claims to be running. |
| VAVD-A8 | Physical-device compatibility | The same project installs and launches on a USB device with authorization; virtual-device code paths do not regress real devices. |

### 7.3.6 Implementation milestones

1. **VAVD-M1 — SDK/emulator presence and inventory.** Detect SDK root, `avdmanager`,
   `emulator`, `adb`; list installed packages, images and existing AVDs; report missing
   prerequisites. No lifecycle actions yet.
2. **VAVD-M2 — Device creation with Pixel profile.** Reviewable package/image selection,
   licence acknowledgement, create/delete AVDs through official tooling, disk accounting.
3. **VAVD-M3 — Lifecycle service.** Start/stop/restart, boot-readiness detection via ADB,
   status streaming to the renderer, cancellation, orphan prevention on quit.
4. **VAVD-M4 — Device surface.** Manager UI, logcat, screenshots, status, troubleshooting
   and the Run/Debug device selector shared with physical devices.
5. **VAVD-M5 — Flutter integration.** Install/launch/hot reload/debug on the virtual phone
   with the Flutter tool's machine interface; acceptance tests VAVD-A5/A6.

Each milestone is complete only when its service path, UI path, tests and honest failure
states exist (Master PRD §18).

## 7.4 Real Device Deployment

SXCLAW shall support ADB-based device workflows:

- USB Device Detection.
- Device Authorization.
- Application Installation.
- Application Launch.
- Application Uninstallation.
- Logcat.
- Debugging.
- Device Selection.
- Device Disconnection Recovery.

## 7.5 Android Debugging

The Android debugger shall support:

- Breakpoints.
- Step Execution.
- Variable Inspection.
- Call Stack.
- Debug Sessions.
- Logcat Integration.
- Application Process Selection.

Kotlin, Java, Compose and XML-based projects shall be validated independently.

## 7.6 Android Packaging

The build system shall support:

- Debug APK.
- Release APK.
- Android App Bundle.
- Build Variants.
- Version Configuration.
- Signing Configuration.
- Build Artifacts.
- Build Logs.
- Build Diagnostics.

Private signing keys and passwords shall remain protected and shall never be exposed in logs or renderer processes.

---

# 8. FLUTTER AND DART DEVELOPMENT PLATFORM

## 8.1 Flutter SDK Management

SXCLAW shall support Flutter SDK detection and installation, version management, channel selection where supported, and dependency validation.

## 8.2 Flutter Development Tools

The workspace shall provide:

- Dart Language Intelligence.
- Flutter Project Explorer.
- Widget Navigation.
- Widget Inspector.
- Flutter DevTools.
- Device Selection.
- Debugging.
- Hot Reload.
- Hot Restart.
- Build Diagnostics.
- Dependency Management.

## 8.3 Flutter Deployment

The platform shall support applicable targets according to host OS and installed dependencies.

On Windows, Android deployment and Windows desktop deployment shall be distinguished from iOS development, which requires supported Apple tooling and a compatible environment.

The **Virtual Android Phone (§7.3) is a required Flutter target**: when no physical device is
attached, a Flutter project shall be installable, launchable, hot-reloadable and debuggable on
the managed virtual device. Device discovery, selection and disconnection handling are shared
with physical devices; a virtual device is never substituted silently for a missing one.

## 8.4 Flutter Packaging

Support:

- Debug Builds.
- Release Builds.
- Android APK.
- Android AAB.
- Windows Desktop Output where supported.
- Build Configuration.
- Artifact Management.

---

# 9. EXTENSION HOST AND MARKETPLACE PLATFORM

## 9.1 Extension Architecture

SXCLAW shall implement an extension host separated from the main application process.

The extension system shall define:

- Extension Lifecycle.
- Manifest Parsing.
- Activation Events.
- Command Registration.
- Menu Contributions.
- Keybindings.
- Configuration Contributions.
- Language Contributions.
- Debugger Contributions.
- Webviews.
- Storage.
- Logging.
- Error Handling.

## 9.2 Extension Compatibility

Extension compatibility shall be evaluated by actual API requirements.

The system shall classify extensions as:

- Fully Compatible.
- Partially Compatible.
- Requires Adaptation.
- Incompatible.

Marketplace availability shall never imply that every extension is compatible.

## 9.3 Extension Installation

The extension manager shall support:

- Marketplace Search.
- Extension Details.
- Version Selection.
- Installation.
- Updates.
- Uninstallation.
- Enable/Disable.
- Local VSIX Installation.
- Dependency Resolution.
- Extension Logs.
- Crash Recovery.

## 9.4 Extension Security

The extension host shall enforce an appropriate permission and isolation model.

Permissions shall cover filesystem access, network access, terminal access, process execution and workspace modifications.

The user shall be informed about sensitive extension permissions.

---

# 10. TECHNICAL PROOF-OF-CONCEPT REQUIREMENTS

Before declaring the following integrations production-ready, SXCLAW shall validate them through independent technical prototypes.

| POC | Required proof |
|---|---|
| WPF Designer | Visual editing and XAML round-trip synchronization |
| WinForms Designer | Drag-and-drop editing and code synchronization |
| Qt Designer | Real Qt UI editing and build integration |
| Extension Host | Activation and representative API compatibility |
| Android Debugger | Breakpoints, stepping and variable inspection |
| Flutter | Hot reload and real device/emulator execution |
| AI Designer | Bidirectional AI/source/designer synchronization |
| Large Projects | Indexing and editor performance |
| Android Emulator | Hardware compatibility and resource usage |

Each POC shall document:

- Architecture.
- Dependencies.
- Environment.
- Test scenarios.
- Expected results.
- Actual results.
- Performance measurements.
- Known limitations.
- Failure cases.
- Acceptance decision.

No integration shall be marked production-ready solely on the basis of a proposed design or a successful UI demonstration.

---

# 11. HARDWARE-AWARE PERFORMANCE MANAGEMENT

## 11.1 Hardware Detection

SXCLAW shall detect:

- CPU Architecture.
- CPU Cores.
- Available RAM.
- Available Storage.
- Operating System.
- Virtualization Capability.
- Relevant Graphics Capabilities.
- Installed SDKs.
- Installed Compilers.
- Emulator Acceleration Availability.

## 11.2 Performance Profiles

Provide three configurable performance profiles:

### Low Resource
Prioritize stable editing and essential background services.

### Balanced
Balance indexing, analysis, build concurrency and background workloads.

### High Performance
Allow higher background concurrency and resource utilization within user-defined limits.

## 11.3 Resource Management

The platform shall implement:

- Configurable Indexing.
- Background Task Scheduling.
- Memory Management.
- Cache Management.
- SDK Storage Management.
- Duplicate Dependency Prevention.
- Download Resumption.
- Disk Space Warnings.
- Process Cleanup.
- Crash Recovery.

Emulator and compiler workloads shall display resource expectations before execution when appropriate.

## 11.4 Performance Benchmarks

Performance shall be measured against defined hardware profiles and reproducible workloads.

Measure:

- Application Startup.
- Workspace Loading.
- Initial Indexing.
- Search Latency.
- IntelliSense Latency.
- Editor Responsiveness.
- Memory Usage.
- CPU Usage.
- Build Startup.
- Emulator Startup.

Do not publish performance claims without reproducible evidence.

---

# 12. OPERATING SYSTEM COMPATIBILITY

SXCLAW shall maintain an explicit compatibility matrix for Windows, Linux and macOS wherever each platform is supported.

Every feature shall document:

- Minimum OS Requirements.
- External Dependencies.
- SDK Compatibility.
- Toolchain Compatibility.
- Hardware Requirements.
- Known Limitations.
- Unsupported Configurations.
- Fallback Workflow.

Windows 10 and Windows 11 compatibility shall be evaluated separately.

The application shall detect unsupported SDK and toolchain combinations and provide accurate diagnostics rather than failing silently.

---

# 13. AI-ASSISTED DEVELOPMENT SAFETY

## 13.1 AI Permission Levels

AI operations shall support distinct permission levels:

- Read-Only.
- Suggest Changes.
- Apply Reviewed Changes.
- Execute Approved Commands.
- Autonomous Execution Within Approved Boundaries.

## 13.2 Multi-File Editing

Before applying significant modifications, the system shall provide:

- Change Summary.
- File-Level Diff.
- Risk Information.
- Related File Information.
- Approval Controls.
- Rollback Support.

## 13.3 Agent Safety

AI agents shall not silently:

- Delete unrelated files.
- Replace user data.
- Expose secrets.
- Execute untrusted scripts.
- Change signing configurations.
- Publish applications.
- Modify files outside the approved workspace.

The platform shall support cancellation, operation tracking, failure recovery and audit history.

---

# 14. IMPLEMENTATION BACKLOG AND ENGINEERING DEPENDENCIES

Implementation shall be divided into epics and independently testable features.

Every implementation ticket shall include:

- Unique Identifier.
- User Story.
- Technical Requirements.
- Dependencies.
- Implementation Steps.
- Expected Files or Modules.
- Security Requirements.
- Error Handling.
- Unit Tests.
- Integration Tests.
- E2E Tests.
- Acceptance Criteria.
- Definition of Done.
- Complexity.
- Priority.
- Risk.

## 14.1 Dependency Ordering

The engineering roadmap shall respect technical dependencies.

Examples:

- Project System → Project Templates.
- Toolchain Detection → Build and Run.
- Language Server Integration → Advanced Language Intelligence.
- Debug Adapter Integration → Debugger Experience.
- SDK Manager → Android Project Build.
- Android SDK Manager (platform/build-tools/platform-tools/emulator) → **Virtual Android Phone
  (VAVD-M1…M2)** → Android Emulator Deployment → Flutter Android run/debug
  (VAVD-M3…M5). The virtual device milestone may not be deferred behind designers or the
  extension marketplace: it is on the critical path for Flutter.
- Extension Host → Marketplace Extension Execution.
- Designer Serialization → Reliable Visual Editing.
- AI Diff System → Safe Multi-File Editing.

The canonical order for the mobile wave is therefore:

1. Finish test execution infrastructure (scheduler, live output, bounded parallel runs).
2. Node.js/TypeScript debugger expansion.
3. .NET debugger POC.
4. C/C++ debugger POC.
5. Android SDK, Java/Kotlin and Android development integration.
6. Flutter/Dart integration **including the mandatory Virtual Android Phone**.
7. Visual designers and project workflows.
8. Extension ecosystem and SDK/toolchain management.
9. Cross-workspace integration, performance and compatibility.
10. Final regression and release-readiness audit.

Reorder only when an actual technical dependency justifies it, and record the reason in the
implementation roadmap.

## 14.2 Delivery Stages

Every feature shall be classified into:

1. Foundation.
2. Functional MVP.
3. Production-Ready.
4. Advanced.
5. Future Enhancement.

The roadmap shall identify critical dependencies and high-risk technical work before dependent features are considered complete.

---

# 15. END-TO-END ACCEPTANCE TESTS

The platform shall include complete lifecycle tests.

### Test A — C# WinForms
Create → Generate → Open Designer → Add Controls → Modify Properties → Synchronize Code → Build → Run → Debug → Generate Executable.

### Test B — WPF
Create → Generate → Edit XAML → Visual Preview → Synchronize → Build → Run → Debug.

### Test C — C++
Create → Configure Compiler → Generate CMake Project → Build → Run → Debug → Inspect Variables.

### Test D — Qt
Create → Configure Qt SDK → Open Designer → Edit UI → Build → Run.

### Test E — Android Kotlin
Create → Configure SDK → Resolve Gradle → Build → Launch the Virtual Android Phone (§7.3) → Deploy → Debug → Generate APK/AAB.

### Test F — Jetpack Compose
Create → Edit UI → Preview → Build → Run → Debug.

### Test G — Flutter
Create → Install Dependencies → Launch Device (physical or the Virtual Android Phone) → Hot Reload → Debug → Generate APK.

### Test H — Extensions
Browse → Inspect Compatibility → Install → Activate → Use → Update → Disable → Uninstall.

### Test I — AI Development
Analyze Project → Generate Plan → Modify Multiple Files → Review Diff → Approve → Run Tests → Rollback.

### Test J — Missing Toolchain
Create Project → Detect Missing SDK → Show Diagnostics → Install Dependencies → Revalidate → Build.

Each test shall define preconditions, execution steps, expected outputs, failure handling and measurable acceptance criteria.

---

# 16. QUALITY, RELIABILITY AND OBSERVABILITY

SXCLAW shall include:

- Structured Logging.
- Error Categorization.
- Crash Recovery.
- Diagnostic Reports.
- User-Controlled Telemetry.
- Log Redaction.
- Support Bundle Export.
- Performance Monitoring.
- Background Task Visibility.
- Download Failure Recovery.
- Installation Recovery.

Telemetry shall respect user consent and privacy.

Source code, secrets and personal project contents shall not be transmitted through telemetry without explicit authorization.

---

# 17. TECHNICAL RISK REGISTER

Maintain a risk register for:

- WPF Designer Integration.
- WinForms Designer Integration.
- Qt Integration.
- Native C++ Debugging.
- Android Emulator Compatibility (virtualization disabled/absent, GPU backend failures,
  ABI/image mismatch, host RAM or disk exhaustion).
- Android System Image Availability and Licensing (Google Play images, region/SDK licence
  acceptance, image deprecation, multi-gigabyte download failure).
- Android Emulator Lifecycle (orphaned emulator processes, ADB port/serial conflicts, AVD
  corruption on stop/wipe, concurrent IDE windows targeting one device).
- Android Debugging.
- Flutter Tooling.
- Extension Host Compatibility.
- Marketplace Licensing.
- Large Project Performance.
- AI Multi-File Editing.
- SDK Storage.
- Cross-Platform Dependencies.
- Operating System Compatibility.
- Extension Security.
- Installer Reliability.

Every risk shall document probability, impact, mitigation, validation method, fallback and remaining uncertainty.

---

# 18. FINAL PRODUCT ACCEPTANCE AND DEFINITION OF DONE

A feature shall not be considered complete merely because its interface exists.

A feature is complete only when:

1. The user-facing workflow is functional.
2. Required backend or native integrations work.
3. Required external dependencies are correctly detected.
4. Error states are handled.
5. Loading and cancellation states work.
6. Relevant tests pass.
7. Security requirements are met.
8. Documentation is updated.
9. Compatibility is verified.
10. Acceptance criteria are satisfied.

For major development workflows, actual generated projects and build artifacts must be tested.

A visual mockup, placeholder, static preview or simulated success state shall not count as functional implementation.

All product capability claims must match verified implementation status.

**Final product objective:** SXCLAW shall evolve into a unified professional development environment for desktop, native application, Android, Flutter and multi-language development, combining deep project understanding, genuine compiler and debugger integrations, extensible tooling, visual development capabilities and safe AI-assisted engineering within one coherent desktop platform.

END OF MASTER PRD