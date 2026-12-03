# Session U — final engineering report

**Status: COMPLETE for Session U's independently feasible scope.** Native debugger and clangd runtime
acceptance remain separately **ENVIRONMENT-BLOCKED**; .NET, Android and Flutter remain blocked.
No application source changed after the clean full gate run.

## A. Executive summary

Session U adds first-class, verified CMake presets to the existing project tools and hardens editor
session recovery. Preset execution is delegated to the installed CMake/CTest CLI; SXCLAW supplies only
bounded metadata and safety checks. Real MSVC/Ninja **Debug and Release** preset configure/build/run,
real CTest, a genuine compiler failure, 30-tab content/state restoration, missing-file retry and
external-conflict handling all passed. The full final gate chain exited 0.

## B. Baseline audit

Session T's reported tree was verified: 5,561 unit tests passed, 156 Electron passed, 23/23 visual,
DB head35, unborn master/zero tracked files. No preset support existed and `developmentCommand`
reconstructed configure arguments. The editor restored contents but had one error slot and no view
state. The AI 100-chunk fixture ran in the Playwright process. Details: `SESSION_U_AUDIT.md`.

## C. CMake preset support

Passive, bounded reading of `CMakePresets.json`/`CMakeUserPresets.json` supports schema versions 1–6 and
known configure/build/test fields. Hidden direct selection, duplicates, missing/cyclic inheritance,
unknown behavior fields, environment-dependent build paths, unsupported macros and out-of-workspace
build directories are reported and not selectable. `README`/`CMAKE_PRESETS.md` records the exact
subset. No preset file is written. Passive reading spawns nothing; explicit refresh requires trust.

## D. Real preset execution

`cmakePresets.real.test.ts` ran the installed MSVC 19.44/Ninja toolchain:

- `build/dev` configure and Debug build; executable printed `preset-answer=42`.
- `ctest --preset dev-test --no-tests=error` executed a genuine test (`100% tests passed`).
- Intentional `#error` produced a real failed build and a failed owner-local build outcome.
- `build/rel` Release configure/build/run also printed `preset-answer=42`.
- File API target/artifact/compile-command metadata read from the preset build directory.

Installed CMake 3.31 rejects `--format=json` for `--list-presets`; the supported plain listing is used.
Configure is awaited to completion before cache verification and metadata trust.

## E. Compiler-kit compatibility

The preset owns generator/binary directory/configuration; the manual generator selector is disabled
while a preset is active. A preset-pinned compiler or toolchain file contradicts an explicit
Environment kit → typed refusal with no execution and no substitution. Windows 8.3 short/long compiler
paths are canonicalized through `realpath`. Post-configure cache verification checks source, generator,
compiler, single/multi configuration and Debug/Release selection. Unit and E2E conflict cases pass.

## F. Project/target UI

Existing graphite project tools gained a compact preset section with Configure/Build/Test selectors,
Refresh presets, resolved generator/configuration/directory, build targets, refresh errors and a
limitations disclosure. Configure/Build/Run/Test remain real task rows; target metadata and Build/Debug
readiness refresh after tasks. Disabled actions explain their blocker. Visual evidence:
`session-u-evidence/preset-controls.png`, `cmake-presets.png`.

## G. Editor session restoration

30 tabs restore real source, order, active and pinned tabs; cursor, selection and viewport restore.
The active file can be edited and saved through the real service. A deleted restored file shows an
actionable error and Retry (verified across a real app restart with the same profile). External disk
changes open the existing conflict dialog; Reload replaces the buffer without silently overwriting.
Controlled-IPC tests prove active-first hydration, stale-workspace rejection and bounded view-state
persistence. Unsaved-content crash recovery is explicitly **not** claimed.

## H. AI provider reliability

The deterministic provider moved to `tests/e2e/fixtures/streaming-provider.mjs`. Measured:
1 verification request and 1 chat request to `/v1/chat/completions`, model `stream-fixture`; 100 chunks
emitted in 7.797 s and rendered to completion. During typing, 5 per-key samples: median 14 ms, p95
23.4 ms. The production provider timeout was not changed. The earlier in-process fixture emitted only
36 chunks in 5.7 s because the Playwright event loop starved its timer; the UI had rendered every
emitted chunk.

## I. Multi-window ownership

`U-WIN` used two actual windows with independent configure/build/test preset selections; one reloaded
and later closed while the other preserved its selection. Existing native-build-window-close vs live
Node-debugger and development-ownership tests passed in the full suite.

## J. Performance

Final snapshots are in `session-u-evidence/final-*.json`:

- 30-tab restore active content: **1,168 ms** harness timing.
- Warm tab switch (10): median 7.1 ms, sample p95 7.8 ms.
- Cold open (8): median 21.2 ms, sample p95 151.2 ms.
- Per-key typing (8): median 6.4 ms, sample p95 15.6 ms.
- Typing during 100-chunk AI stream (5): median 14 ms, p95 23.4 ms.
- 100 mixed cycles: 5 processes throughout, 0 running tasks/0 live DAP at end, RSS
  159,105,024 → 186,806,272 bytes.

These are small-sample, workload-specific observations, not population percentiles or a
performance-improvement claim.

## K. Security

Passive preset reads are bounded (512 KiB, 100/kind) and do not spawn tools or write files. Refresh and
execution require workspace trust. Canonical workspace confinement, typed IPC, main-process authority,
existing managed task cleanup/environment composition and reserved executable hints are preserved.
Preset cache/environment values are not exposed (environment values never; only bounded cache variable
names). Compiler substitution and stale cache artifacts are refused. Full redaction passed 4/4 canaries.

## L. Quality gates

Final source/command chain: **exit 0**.

| Gate | Final result |
|---|---|
| typecheck | Exit 0 |
| Unit | **5,577 passed +6 skipped**; **445 files passed +4 skipped**, 449 total; 180.74 s |
| Build | Exit 0; main **2,650,402 B**, preload **584,167 B**, entry **2,343,456 B**, Code **1,454,265 B**, Monaco **7,666,972 B** |
| Full Electron | **163 passed, 0 failed, 6 skipped**, 169 total; **20.5 m**, no retries |
| Visual | **23/23**, max changed ratio **0.005788** < 0.01; baseline hashes match, no approval change |
| Redaction | **108 files / 36,041,034 bytes / 4 canaries**, zero credential matches |
| Calibration | Exit 0, **INSUFFICIENT-EVIDENCE 19/60**, gates not earned |
| PRD structure | Exit 0, **115 groups / 30 backlog**, not feature acceptance |

Unit skips are the four external-platform real tests; Electron skips are the six external runtime
journeys. They are not passed functionality.

A prior complete Electron run had **161 passed / 2 failed / 6 skipped** after 22.3 m: palette Escape and
checkpoint conflict alert under suite load. Both passed **6/6 in isolation**, and the fresh complete run
above is clean. No test/threshold/baseline was changed to obtain green; evidence for both runs is
retained.

## M. Changed files

- `apps/desktop/src/main/cmake-presets.ts`, `cmake-presets.test.ts`, `cmake-presets.real.test.ts` (new)
- `apps/desktop/src/main/cmake-file-api.ts`, `development-workspace.ts`, `code-task-service.ts`
- `apps/desktop/src/main/index.ts`, `apps/desktop/src/preload/index.ts`
- `packages/shared-contracts/src/development-workspace.ts`, `code-workspace.ts`, `index.ts`
- `apps/renderer/src/code/DevelopmentProjectsPanel.tsx`, `CodeEditorHost.tsx`, `code-store.ts`
- `apps/renderer/src/styles/toolchain-selections.css`, `apps/renderer/src/styles/inline-ai.css`
- `tests/e2e/session-u-presets.spec.ts`, `session-u-editor-restore.spec.ts`
- `tests/e2e/fixtures/streaming-provider.mjs` (new), `tests/e2e/ai-typing-stream.spec.ts`
- `apps/renderer/src/code/code-store.restore.test.ts` (new), `apps/desktop/src/main/code-workspace-service.test.ts`
- New `SESSION_U_DIRECTIVE/AUDIT/ACCEPTANCE/FINAL_REPORT.md`, `CMAKE_PRESETS.md`,
  `EDITOR_SESSION_RESTORATION.md`, `session-u-evidence/`
- Existing `ADR_INDEX`, `PRD_TRACEABILITY`, `IMPLEMENTATION_ROADMAP`, `TECHNICAL_RISK_REGISTER`,
  `TOOLCHAIN_SELECTION`, language capability matrix, `SESSION_HANDOFF`, `TEST_EVIDENCE`
- Root `memory.txt`, `RESUME_HERE.md`, `NEXT_SESSION_PROMPT.md`; generated perf/visual evidence

## N. Remaining gaps

Real native LLDB/GDB breakpoint/stack/locals/step; genuine clangd completion/definition/diagnostics;
.NET SDK/NetCoreDbg; Android SDK/emulator/image/AVD; Flutter run/debug/reload. M10/VAVD-M5/Flutter M12
remain incomplete. Included CMake preset files, conditions, environment macros, build dirs outside the
workspace, package/workflow presets and Visual Studio compilation-database behavior remain outside the
verified/selectable subset. Unsaved editor crash recovery is not implemented. No full WCAG or universal
platform certification is claimed.

## O. Next milestone

The highest-value next step is explicit authorization to select an installed compatible LLDB-DAP and/or
clangd, then run the existing real runtime acceptance gates. No new SDK/compiler installation is needed
for the verified CMake/editor work. If external tools remain unavailable, continue bounded workflow
reliability work rather than repeatedly scanning for absent binaries.

## P. Repository integrity

No external toolchain/SDK installation, license acceptance, global PATH/virtualization change,
proprietary debugger extraction, staging, commit, push, signing, release or deployment. Only existing
project dependencies and local deterministic fixtures were used. All user/untracked work preserved.
Git remains unborn `master` with zero tracked files; database migration head35. The directive's model
names did not change the session/host model; no model switch is claimed.
