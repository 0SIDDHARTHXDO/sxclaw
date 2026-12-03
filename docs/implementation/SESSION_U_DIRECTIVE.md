# SXCLAW — SESSION U
# PROFESSIONAL PROJECT CONFIGURATION, EDITOR RECOVERY & DEVELOPER WORKFLOW RELIABILITY

## Real CMake Presets, Safe Editor Session Restoration, Project-Aware Execution, Source-State Recovery, Toolchain Consistency, Multi-Window Reliability and Production Acceptance

**PRIMARY CODING MODEL:** DeepSeek V4.1 Flash-1017

**OPTIONAL CRITICAL REVIEW:** GPT-6 Astra — use only for genuinely complex architecture, security, process ownership or unresolved race conditions.

**OPTIONAL FRONTEND SPECIALIST:** GLM-5.3 Flash — use only for isolated visual/interface improvements.

**Repository:** `C:\Users\SIDHU\Documents\NEWAP`

**Canonical Specification:** `docs/SXCLAW_PROFESSIONAL_IDE_MOBILE_PLATFORM_MASTER_PRD.md`

**Previous Milestone:** Session T — Independently Feasible Scope Complete; External Toolchain Acceptance Blocked.

**Engineering Mode:** Autonomous production implementation with real-process acceptance, strict source-integrity safeguards and evidence-backed completion.

---

# 1. MISSION

Act as a Senior IDE Architect, Electron/TypeScript Engineer, CMake Build Systems Engineer, Monaco Editor Engineer, Workspace Persistence Engineer, Windows Process-Lifecycle Specialist and Integration Test Lead.

Session T completed the currently feasible native debugging contracts, compilation-database integration and project-tree persistence.

The latest reports also revealed important reliability issues:

- AI provider fixture verification timing.
- Restored editor tabs not hydrating their source content.
- Workspace restoration races.
- Environment-specific test initialization.
- Multi-window and editor lifecycle interactions.

These defects were corrected and verified.

The purpose of Session U is to strengthen those foundations and deliver a missing professional CMake workflow: **first-class CMake presets**.

A developer should be able to open an existing CMake project, inspect its legitimate presets, choose a configuration, build the selected target, run tests, restore the workspace and continue without losing context.

This must integrate with SXCLAW's existing compiler-kit, task, CMake, project-model and Monaco infrastructure.

## Primary deliverables

1. First-class support for a verified subset of `CMakePresets.json` and `CMakeUserPresets.json`.
2. Reliable configure/build/test preset selection.
3. Safe mapping between project presets and existing selected compiler kits.
4. Accurate CMake target/artifact refresh.
5. Robust editor-tab restoration across reload, project switching and window reopening.
6. Correct dirty-buffer handling and recovery boundaries.
7. Stable workspace session persistence without stale async updates.
8. Deterministic AI provider verification and streaming regression tests.
9. Reliable multi-window project and process ownership.
10. Complete regression, visual and performance verification.

**Do not recreate existing CMake, LSP, DAP, task or editor services.**

Extend the actual implementations.

---

# 2. CURRENT AUTHORITATIVE BASELINE

Session T's final reported gates:

| Gate | Result |
|---|---|
| TypeScript | Passed |
| Unit tests | 5,561 passed, 6 skipped |
| Electron E2E | 156 passed, 6 skipped |
| Production build | Passed |
| Visual comparison | 23/23 passed |
| Redaction | 4/4 canaries passed |
| Calibration | INSUFFICIENT-EVIDENCE, 19/60 |
| PRD structure | Passed |

Verify the actual repository before assuming these results are still accurate.

## Existing verified native capabilities

- MSVC 19.44.35228.
- Real C++ compilation and linking.
- Ninja/CMake Debug and Release builds.
- Genuine executable output.
- CTest execution.
- CMake File API target discovery.
- `compile_commands.json` integration.
- Per-project compiler-kit/generator/configuration/target persistence.
- Existing Project/Solution Explorer.
- Limited `.sln`, `.slnx`, `.csproj`, `.vcxproj` metadata.
- Explicit native debugger readiness.
- Real native EXE/PDB static validation.

## Session T fixes to preserve

- Corrected native launch request contracts.
- DAP sequencing and message framing.
- Timeout and cleanup behavior.
- Workspace-scoped compilation databases.
- Persistent nested Explorer tree state.
- Restored editor tabs loading their content.
- Old-workspace asynchronous read cancellation.
- Non-browser event-listener guards.
- Deterministic AI fixture setup reporting.

## External blockers

Still unavailable according to Session T:

- Compatible LLDB-DAP.
- GDB.
- clangd.
- .NET SDK and NetCoreDbg.
- Official Android SDK/emulator/system images.
- Flutter SDK.

Do not repeatedly rediscover these binaries without new evidence.

Real native breakpoint/variable/stepping, clangd semantic intelligence, .NET debugging, Android device execution and Flutter Hot Reload remain unverified.

M10, VAVD-M5 and Flutter M12 remain incomplete.

---

# 3. MANDATORY REPOSITORY AUDIT

Read:

- Canonical PRD.
- `RESUME_HERE.md`.
- `NEXT_SESSION_PROMPT.md`.
- `SESSION_T_FINAL_REPORT.md`.
- `SESSION_T_ACCEPTANCE.md`.
- Latest session handoff.
- Toolchain selection documentation.
- CMake implementation documents.
- Project/Solution Explorer documentation.
- Native debugger compatibility matrix.
- AI capability matrix.
- Editor/session persistence implementation.
- Workspace settings/state storage.
- Technical risk register.
- Architecture decisions.
- Existing performance evidence.
- Existing visual baseline manifest.

Inspect the actual source code for:

- CMake configuration.
- Build-directory selection.
- CMake File API.
- Compiler-kit selection.
- Task execution.
- CTest execution.
- Workspace profile persistence.
- Editor tabs/models.
- Dirty-buffer tracking.
- Editor view-state storage.
- Project switching.
- Window lifecycle.
- AI provider verification.
- Streaming-response state.
- Playwright provider fixture.
- LSP shutdown.
- Async workspace ownership.

Produce a concise implementation map.

Identify the minimum necessary source modifications.

Proceed into implementation rather than stopping at the audit.

---

# 4. PHASE U1 — FIRST-CLASS CMAKE PRESETS

## 4.1 Goal

SXCLAW must recognize and correctly use supported project-level CMake presets.

Support the existing CMake infrastructure instead of building a second preset-specific execution engine.

The relevant configuration files are:

- `CMakePresets.json`.
- `CMakeUserPresets.json`.

Treat both as untrusted workspace content.

Reading configuration must not trigger compilation, downloads, package restoration or arbitrary command execution.

## 4.2 Preset discovery

Discover presets from the active project's actual root.

Recognize a supported subset of:

- Configure presets.
- Build presets.
- Test presets.
- Display names.
- Descriptions.
- Hidden presets.
- Inheritance.
- Generator.
- Binary directory.
- Cache variables.
- Toolchain-related settings.
- Configuration.
- Environment values.
- Conditions.
- Applicable supported includes.

Support only preset schema versions for which actual parsing/execution semantics have been implemented and verified.

Report unsupported fields and schema versions explicitly.

Do not silently ignore fields that materially affect build behavior.

## 4.3 Authoritative CMake semantics

Prefer invoking the actual installed compatible CMake CLI for supported preset-based configuration and execution.

Do not invent a second interpretation of complex preset semantics.

Use validated commands such as the appropriate supported forms of:

- Configure with a named preset.
- Build using a named build preset.
- Test using a named test preset.

The exact command structure must match the installed CMake version.

Never substitute a manually reconstructed command that silently drops important preset fields.

## 4.4 Inheritance and references

Validate supported references.

Handle:

- Missing parent preset.
- Duplicate name.
- Inheritance cycle.
- Hidden base preset.
- Unsupported include.
- Invalid condition.
- Unsupported macro.
- Conflicting configuration.
- Invalid binary directory.

Do not allow unbounded recursive inheritance resolution.

Where CMake itself provides reliable validation, preserve its actual error rather than claiming SXCLAW successfully resolved unsupported semantics.

## 4.5 Security

Preset content may include paths, environment variables, includes and build configuration.

Enforce:

- Workspace trust.
- Main-process authority.
- Typed IPC.
- Bounded file sizes.
- Canonical path validation.
- Explicit command execution.
- Restricted sensitive environment handling.
- Appropriate logging redaction.
- No passive build execution.
- No unexpected file overwrites.

Do not blindly expand environment variables or execute command-like macros through a shell.

Do not expose secrets in preset details or diagnostics.

## 4.6 Project-specific persistence

Persist:

- Active configure preset.
- Active build preset.
- Active test preset.
- Selected compiler kit.
- Selected target.
- Active build configuration.
- Associated build directory.

Use stable project identity.

Do not rely only on a display name.

Workspace A and B must preserve independent selections.

Changing a preset must invalidate stale target metadata and trigger the appropriate explicit reconfiguration workflow.

---

# 5. PHASE U2 — PRESET AND COMPILER-KIT COMPATIBILITY

## 5.1 Goal

CMake preset selection and SXCLAW compiler-kit selection must not silently contradict one another.

Determine the selected preset's relevant generator, compiler/toolchain and build-directory constraints.

## 5.2 Conflict handling

Possible conflicts include:

- Preset requests a different generator.
- Preset specifies compiler variables inconsistent with the selected kit.
- Selected configuration belongs to another build directory.
- Build preset references an unavailable configure preset.
- Required toolchain path is missing.
- Target architecture differs.
- CMake cache was generated by a different toolchain.

Show the actual conflict.

Do not silently substitute a different compiler.

## 5.3 Resolution

Where valid, allow the user to:

- Keep the preset selection.
- Select a compatible compiler kit.
- Use the existing validated build directory.
- Reconfigure in an appropriate separate directory.
- Cancel without changing the project.

Never delete an existing user's build directory merely because a configuration changed.

## 5.4 Configuration identity

Track a stable association between:

- Project.
- Preset.
- Generator.
- Compiler kit.
- Build directory.
- Configuration.
- Target.

Use it to identify stale artifacts.

Do not report an old executable as the newly configured target's output.

---

# 6. PHASE U3 — GENUINE CMAKE PRESET EXECUTION

## 6.1 Configure

When the user selects Configure:

1. Validate workspace.
2. Validate preset.
3. Validate selected kit.
4. Validate paths.
5. Validate trust.
6. Start the existing managed task runner.
7. Execute actual CMake configuration.
8. Capture real output.
9. Record actual exit status.
10. Refresh CMake File API metadata.

No fake success.

## 6.2 Build

Support a verified build preset or the existing build workflow.

Ensure:

- Correct binary directory.
- Correct generator.
- Correct target.
- Correct configuration.
- Real build invocation.
- Accurate diagnostics.
- Cancellation.
- Artifact verification.

## 6.3 Test

Where supported, execute genuine CTest through the selected test preset.

Capture:

- Test discovery.
- Actual execution.
- Passed/failed status.
- Output.
- Exit code.

A configured test preset is not proof that tests actually ran.

## 6.4 CMake File API integration

After configuration, refresh:

- Targets.
- Target types.
- Sources.
- Artifacts.
- Build configurations.
- Dependencies where available.

Preserve existing CMake File API parsing.

Avoid stale target state after changing presets.

## 6.5 Compilation databases

Preserve the existing validated compilation database integration.

For generators that support `compile_commands.json`, associate the correct database with the selected configuration.

Do not claim that all CMake generators export compilation databases identically.

Do not claim real clangd semantic intelligence while clangd is absent.

---

# 7. PHASE U4 — PROFESSIONAL CMAKE UI

Integrate presets into the existing Code/Languages and project tooling surfaces.

Do not create another giant dashboard.

Show:

- Active Project.
- Configure Preset.
- Build Preset.
- Test Preset.
- Generator.
- Compiler Kit.
- Build Configuration.
- Selected Target.
- Build Directory.
- Configure Status.
- Build Status.
- Debugger Readiness.

Use compact developer-oriented controls.

Expose real actions:

- Configure.
- Build.
- Rebuild.
- Run.
- Test.
- Clean.
- Refresh Presets.
- View CMake Output.
- View Configuration Errors.

A disabled action must explain the actual reason.

## Visual correctness

Do not display:

- "Not configured" after successful configuration.
- A different compiler from the selected toolchain.
- An old target after preset switching.
- An available Debug action when the native debugger is missing.

Maintain the existing graphite design.

Preserve keyboard navigation and reduced-motion behavior.

---

# 8. PHASE U5 — ROBUST EDITOR SESSION RESTORATION

## 8.1 Mission

Session T fixed blank restored tabs.

Extend acceptance and harden the implementation under realistic user activity.

The editor must reliably restore files without unexpectedly overwriting unsaved content.

## 8.2 Tab restoration

Verify:

- One file.
- Multiple files.
- Thirty open tabs.
- Multiple editor groups.
- Pinned tabs.
- Preview tabs.
- Active tab.
- Tab ordering.
- Closed files.
- Renamed files.
- Missing files.
- Files with Unicode paths.
- Large files.

Use actual Monaco models and real workspace state.

## 8.3 Hydration

Ensure restored models load source content correctly.

Requirements:

- Bounded concurrency.
- No excessive duplicate reads.
- Correct active-tab priority.
- Proper cancellation.
- No stale workspace updates.
- No accidental editor disposal race.
- Correct loading indicators.
- Correct error state for missing files.

A tab should not become permanently blank because its file read failed.

Provide a retry or actionable error where appropriate.

## 8.4 Dirty-buffer integrity

Determine what the existing architecture genuinely supports.

If unsaved editor content is persisted for recovery:

- Preserve it through the existing authorized storage architecture.
- Record associated source revision.
- Detect external file changes.
- Avoid overwriting newer disk content.
- Restore only the appropriate workspace/session.
- Ensure secure handling of local project content.

If unsaved content cannot be recovered safely, do not claim it can.

At minimum, ensure that window/project closure cannot silently discard dirty content without the established user decision flow.

Never save recovered changes to disk without appropriate consent and conflict validation.

## 8.5 Editor view state

Restore supported:

- Active file.
- Cursor.
- Selection.
- Scroll position.
- Editor group.
- Tab ordering.
- Pins.
- Relevant open navigation state.

Do not cause another editor group to open automatically because of AI proposals.

## 8.6 Async ownership

A file read started for Workspace A must never hydrate Workspace B after switching.

Use stable workspace identity and appropriate cancellation/generation checks.

Test:

- Rapid project switch.
- Window close during load.
- File rename during restore.
- Multiple reopen operations.
- Slow filesystem response.
- Failed read.
- Restored active file followed immediately by another user action.

Do not fix races using arbitrary delays.

---

# 9. PHASE U6 — PERSISTENCE AND SOURCE-INTEGRITY RELIABILITY

## 9.1 Workspace state

Audit consistency among:

- Open projects.
- Active workspace.
- Project-specific settings.
- Editor tabs.
- Build configuration.
- CMake preset.
- Compiler kit.
- Project Explorer state.
- Running task ownership.
- AI conversation selection.

Maintain a clear single source of truth.

## 9.2 Storage robustness

Verify:

- Atomic persistence where appropriate.
- Schema validation.
- Corrupt-state handling.
- Versioned migrations when needed.
- No loss of unrelated user state.
- No duplicate restoration.
- No cross-window state leak.

Do not introduce unnecessary schema changes.

## 9.3 File-change conflicts

If a file changed externally while the user had an editor model open:

- Detect the actual divergence.
- Do not silently discard user edits.
- Do not silently overwrite disk.
- Provide clear conflict resolution.
- Preserve previous recoverable state.

## 9.4 AI proposal safety

Preserve existing:

- Main-owned patch review.
- Red/green inline decorations.
- Base-hash validation.
- Dirty-buffer guard.
- Hunk decisions.
- Atomic writes.
- Undo/recovery.

Restoring tabs must not accidentally apply, reject or invalidate an AI proposal unless the underlying source revision genuinely requires it.

---

# 10. PHASE U7 — DETERMINISTIC AI PROVIDER AND STREAMING TESTS

## 10.1 Background

Session T encountered a provider-fixture verification timeout before a typing benchmark.

The fix made the fixture's short verification response immediate while preserving the actual measured 100-chunk stream.

Preserve that distinction.

Do not modify the production timeout merely to make fixture tests pass.

## 10.2 Test architecture

Separate:

- Provider setup.
- Verification.
- Model selection.
- Request dispatch.
- Streaming.
- Completion.
- Cancellation.
- Error handling.

Each phase must report its own actual failure.

## 10.3 Required tests

Verify:

- Correct configured provider selected.
- Exact Base URL receives request.
- Exact model ID used.
- Verification completes under controlled fixture conditions.
- Streaming continues for the intended number of chunks.
- Monaco remains responsive during streaming.
- Provider cancellation releases resources.
- Stale responses do not enter another workspace.
- Secrets remain redacted.

No fabricated file reads or tool activity.

## 10.4 Test reliability

Use deterministic readiness signals.

Avoid hardcoded arbitrary sleeps.

Do not disable performance assertions.

Do not increase test timeouts without evidence.

Do not turn a production failure into a fixture-only success claim.

---

# 11. PHASE U8 — MULTI-WINDOW AND PROCESS LIFECYCLE

## 11.1 Existing risks

Previous sessions found genuine ownership and cleanup races.

Preserve those fixes.

## 11.2 Concurrency acceptance

Use two actual Electron windows.

Window A:

- CMake project.
- Selected preset.
- MSVC build.
- Project Explorer state.

Window B:

- Node or Python project.
- Independent editor tabs.
- Independent task/debugger session.
- Independent AI context.

Run both concurrently where safe.

## 11.3 Ownership

Verify:

- Window A build does not modify B.
- Window A preset does not alter B's toolchain.
- Window A closing does not terminate B's debugger.
- Old editor reads do not hydrate a new workspace.
- Old LSP cleanup cannot kill a new process.
- Stale task events cannot update another window.
- AI proposal state remains project-scoped.

Do not use a global active-project variable as a shortcut.

## 11.4 Lifecycle evidence

Record:

- Process start.
- Process owner.
- Termination.
- Exit status.
- Active debugger count.
- Pending task count.
- Window identity.

Avoid PID-only cleanup assumptions.

---

# 12. PHASE U9 — PERFORMANCE VALIDATION

## 12.1 Editor recovery performance

Measure:

- Single-tab restoration.
- Eight-tab restoration.
- Thirty-tab restoration.
- Active-file readiness.
- Total hydration completion.
- Project-switch cancellation.
- Memory/model retention.

Do not make every restored tab read sequentially if safe bounded parallelism is already available.

## 12.2 CMake configuration

Measure:

- Preset discovery.
- Preset selection.
- Configure startup.
- File API refresh.
- Target list rendering.
- Project Explorer refresh.

Avoid synchronous UI blocking from large project metadata.

## 12.3 Typing regression

Preserve the existing benchmark for:

- Thirty open tabs.
- Normal typing.
- Typing during AI streaming.

Do not regress the previously measured interactive performance.

Investigate statistically meaningful differences before claiming improvement or regression.

## 12.4 Resource cleanup

Use bounded repeated runs.

Verify no reproducible orphaned task, DAP, LSP or editor resources remain after the owning workspace closes.

Document actual measurements.

---

# 13. MANDATORY ACCEPTANCE MATRIX

## CMake presets

**U-PRESET-01:** Valid configure preset discovered.

**U-PRESET-02:** Build preset discovered.

**U-PRESET-03:** Test preset discovered.

**U-PRESET-04:** Supported inheritance handled correctly.

**U-PRESET-05:** Missing or cyclic references refused.

**U-PRESET-06:** Hidden presets excluded from direct selection.

**U-PRESET-07:** Unsupported schema/fields reported accurately.

**U-PRESET-08:** User preset does not overwrite shared project presets.

**U-PRESET-09:** Preset selection persists across restart.

**U-PRESET-10:** Different workspaces retain different presets.

**U-PRESET-11:** Toolchain/preset mismatch cannot silently substitute compiler.

**U-PRESET-12:** Untrusted presets do not execute build commands on project open.

## Real CMake

**U-CMAKE-01:** Real MSVC/Ninja configure succeeds.

**U-CMAKE-02:** Real Debug build succeeds.

**U-CMAKE-03:** Real Release build succeeds.

**U-CMAKE-04:** Selected executable runs with expected stdout.

**U-CMAKE-05:** Selected CTest preset runs actual tests.

**U-CMAKE-06:** Configuration errors produce real failure.

**U-CMAKE-07:** File API target metadata refreshes correctly.

**U-CMAKE-08:** Wrong build directory or stale artifact is detected.

## Editor recovery

**U-EDIT-01:** Single tab restores content.

**U-EDIT-02:** Multiple tabs restore content.

**U-EDIT-03:** Active tab and ordering remain correct.

**U-EDIT-04:** Pinned tabs remain pinned.

**U-EDIT-05:** Cursor/selection/scroll restore correctly.

**U-EDIT-06:** Missing file produces actionable error, not blank editor.

**U-EDIT-07:** Rapid workspace switch discards stale file reads.

**U-EDIT-08:** Window close during hydration cleans up safely.

**U-EDIT-09:** Dirty buffers are not silently overwritten.

**U-EDIT-10:** External file conflict is handled safely.

**U-EDIT-11:** Thirty-tab restore remains responsive.

**U-EDIT-12:** Restored files remain editable and save through the real source service.

## Provider and AI

**U-AI-01:** Custom provider verification uses correct endpoint.

**U-AI-02:** Actual selected model receives requests.

**U-AI-03:** One hundred streaming chunks complete in controlled test.

**U-AI-04:** Editor remains responsive during streaming.

**U-AI-05:** Provider errors identify actual failing stage.

**U-AI-06:** No API keys appear in logs.

**U-AI-07:** Inline red/green proposal remains central to Monaco.

**U-AI-08:** Hunk approval remains source-safe.

## Multi-window

**U-WIN-01:** Two project windows are independent.

**U-WIN-02:** Independent compiler/preset selections.

**U-WIN-03:** Closing one window preserves another's debugger.

**U-WIN-04:** Stale editor reads cannot cross workspaces.

**U-WIN-05:** Task, LSP and DAP cleanup remains correctly scoped.

## Existing functionality

**U-REG-01:** Node debugging still works.

**U-REG-02:** Python launch/attach still works.

**U-REG-03:** C++ real compile/run/CTest still works.

**U-REG-04:** Extension sidebar/webview still works.

**U-REG-05:** Project/Solution Explorer state persists.

**U-REG-06:** AI provider routing still works.

**U-REG-07:** Visual baseline remains intact.

**U-REG-08:** No unauthorized SDK install occurs.

---

# 14. EXTERNAL TOOLCHAIN BOUNDARIES

Do not install:

- LLDB-DAP.
- clangd.
- GDB.
- .NET SDK.
- NetCoreDbg.
- Android SDK/emulator.
- Flutter SDK.

Without explicit user authorization.

Do not alter global PATH or system virtualization settings.

Keep the existing native debugger and clangd compatibility status honest.

Where an actual compatible tool becomes available through existing authorized configuration, run the corresponding real acceptance tests.

Do not count protocol fixtures as genuine runtime debugger or language-server acceptance.

Do not spend extensive time repeatedly searching for binaries already confirmed absent.

---

# 15. QUALITY GATES

Run on the final tree:

- `npm run typecheck`
- `npm test`
- `npm run build`
- `npm run redaction-gate`
- `npx playwright test --reporter=line`
- `npm run visual:compare`
- `npm run calibration`
- `npm run prd:coverage`

Add focused real CMake preset and editor-restoration tests.

Record:

- Exact test totals.
- Exit codes.
- Failed attempts.
- Root-cause fixes.
- Genuine compiler output.
- Genuine test output.
- Visual results.
- Environment blockers.
- Performance measurements.

Do not:

- Delete tests.
- Weaken assertions.
- Inflate timeouts without evidence.
- Reapprove baselines silently.
- Fabricate execution results.
- Report skipped external tests as passed.
- Manipulate calibration data.

Calibration remains INSUFFICIENT-EVIDENCE until the existing required corpus is genuinely satisfied.

---

# 16. IMPLEMENTATION ORDER

**U0 — Audit and baseline verification**

Confirm actual Session T tree.

**U1 — Preset data model**

Implement bounded, accurate CMake preset discovery and validation.

**U2 — Preset execution integration**

Connect selected configure/build/test presets to the existing managed runner.

**U3 — Compiler-kit and target consistency**

Prevent stale cache, generator and compiler mismatches.

**U4 — Professional UI**

Integrate presets into existing compact developer controls.

**U5 — Editor restoration hardening**

Verify loading, active tab, dirty-buffer safety and old-workspace cancellation.

**U6 — Provider fixture and streaming reliability**

Retain real verification and performance requirements.

**U7 — Multi-window lifecycle**

Prove independent projects and cleanup.

**U8 — Performance and accessibility**

Measure and fix actual issues.

**U9 — Full verification**

Run complete final regression gates.

**U10 — Documentation and handoff**

Produce accurate evidence and continuation plan.

Work autonomously through every feasible phase.

Do not stop at an implementation plan or parser-only prototype.

---

# 17. REQUIRED FINAL REPORT

Return:

**A. Executive Summary**

Complete, Partially Complete or Blocked.

**B. Baseline Audit**

Actual repository findings.

**C. CMake Preset Support**

Supported schemas, fields, inheritance and limitations.

**D. Real Preset Execution**

Actual configure/build/test results.

**E. Compiler-Kit Compatibility**

Generator, toolchain and build-directory validation.

**F. Project/Target UI**

Actual user experience and visual evidence.

**G. Editor Session Restoration**

Hydration, tabs, dirty buffers, conflicts and recovery.

**H. AI Provider Reliability**

Verification, streaming and regression evidence.

**I. Multi-Window Ownership**

Project, task, LSP, DAP and source-state isolation.

**J. Performance**

Actual measurements and root causes.

**K. Security**

Workspace, filesystem, process, credential and approval boundaries.

**L. Quality Gates**

Exact final counts and exit codes.

**M. Changed Files**

Categorized complete inventory.

**N. Remaining Gaps**

Specific unsupported or blocked capabilities.

**O. Next Milestone**

Evidence-based recommended continuation.

**P. Repository Integrity**

Confirm no unauthorized installs, commits, pushes or deployment.

Update:

- PRD traceability.
- Implementation roadmap.
- Technical risk register.
- Architecture decisions.
- CMake documentation.
- Editor persistence documentation.
- Debugger/language compatibility matrices where affected.
- AI capability matrix where affected.
- Test evidence.
- Latest session handoff.
- `RESUME_HERE.md`.
- `NEXT_SESSION_PROMPT.md`.
- `memory.txt`.

---

# 18. SESSION U DEFINITION OF DONE

Session U can be marked complete for its independent scope only when:

1. Supported CMake presets are correctly discovered.
2. Presets use verified actual CMake execution.
3. Compiler-kit conflicts are handled safely.
4. Build configurations and target metadata remain accurate.
5. Actual Debug/Release/CTest workflows pass.
6. Editor tabs restore correct source contents.
7. Dirty-buffer/source-conflict protection remains intact.
8. Rapid project switching cannot corrupt restored state.
9. AI provider fixture reliability is verified.
10. Existing inline AI review remains source-safe.
11. Multi-window processes remain isolated.
12. Performance and resource checks are recorded.
13. Full established regression gates pass.
14. Documentation matches actual capabilities.

If the independent scope is incomplete, report Partially Complete.

Native debugger/clangd runtime acceptance, .NET compilation, Android Emulator and Flutter remain separate environment-blocked objectives until their required tooling is authorized and verified.

---

# 19. FINAL MANDATORY SXCLAW PRODUCT-EXPERIENCE DIRECTIVE

The following requirements are permanent and must remain functional.

## A. Central Monaco live red/green AI editing

When AI proposes changes, the genuine validated edits must appear directly in the central Monaco editor.

Removed or replaced code is red.

Inserted or replacement code is green.

The original source model remains unchanged until approved.

Do not force a full-screen Changes panel.

Do not create an automatic side-by-side editor group.

Do not hijack active tabs, selection, scroll or workspace layout.

Preserve safe hunk-level Accept/Reject, exact revision validation, atomic writes and recovery.

Do not simulate unvalidated streaming code changes.

## B. All supported configured AI models in IDE Chat

The default IDE Chat must display the user's legitimately configured supported AI providers and models.

Include official APIs, third-party services, local OpenAI-compatible endpoints, custom Base URLs, API keys where required and custom model identifiers.

Use one shared provider registry.

Do not demand duplicate configuration.

The actually selected endpoint/model must receive requests.

Do not silently substitute providers or expose credentials.

## C. Premium near-black/graphite developer aesthetic

Maintain:

- Near-black.
- Charcoal.
- Graphite.
- Differentiated dark-grey surfaces.
- Clean typography.
- Subtle borders.
- Controlled elevation and lighting.
- Accurate semantic syntax highlighting.

Maintain authentic professional IDE density.

No dominant navy-blue styling or excessive generic dashboard visuals.

## D. Beautiful, truthful AI Chat

Use attractive compact indicators for genuine file reads, project searches, source-edit preparation, task execution and test results.

Show real file names and verified operation status where appropriate.

Use a high-level analyzing indicator without exposing hidden model reasoning.

Never fabricate tool activity.

Keep the composer, messages, context chips, file references and model selector coherent.

## E. Smooth but restrained interaction

Provide purposeful visual feedback for:

- Tabs.
- File navigation.
- Preset selection.
- Build configurations.
- Project switching.
- Model selection.
- AI streaming.
- Hunk approval.
- Extension views.
- Dialogs and menus.

Respect reduced-motion settings.

Preserve typing responsiveness and accessibility.

## F. Genuine development capability

C++ must continue using real MSVC/CMake build and test tools.

Actual native debugging requires an installed compatible debugger.

C# must preserve accurate project metadata and SDK readiness.

Android must use official Android SDK/Gradle/ADB/Emulator services.

Flutter must use genuine Flutter/Dart/device integrations.

Extensions must operate through real supported APIs.

Multiple project windows must remain isolated.

Never represent unsupported language tooling as fully functional.

# FINAL COMMAND

Audit Session T's actual repository.

Implement real CMake preset integration, robust editor restoration, safe configuration persistence and reliable multi-project execution.

Preserve all existing security, AI, extension and performance behavior.

Do not install external software without authorization.

Run the complete regression suite.

Report actual completed functionality, evidence and remaining blockers.

**Make SXCLAW more dependable for everyday software development, without inventing capabilities or repeating completed work.**