# Session V — optional GPT-6 Astra review brief

**Scope:** one high-risk area: real CTest Explorer and its managed-execution integration. Native
debugger/clangd are unchanged and remain blocked; this brief does not duplicate the full report.

## High-risk changes

1. **CTest identity is numeric and configuration-bound.**
   `apps/desktop/src/main/ctest-service.ts` uses `ctest:<number>` for a discovery snapshot and CTest
   `-I <first>,<first>,1,<rest...>` for exact selection. Before every run it re-discovers and compares
   project, configure preset, test preset, build directory, configuration, count, id and name; any
   mismatch refuses `E-CTEST-STALE`. Review question: is this sufficient against `add_test` reordering,
   duplicate names, `RANDOM_ORDER`, or a test number changing without any compared property changing?

2. **Managed runner hooks were added.**
   `apps/desktop/src/main/code-task-service.ts::runDevelopmentToCompletion` now accepts optional
   `onStart`/`onOutput`. They attach after launch, replay any already-captured output once, and do not
   alter trust, queue, timeout, output cap or tree kill. Review question: can a fast child exit or a
   queued launch lose the start/output correlation? Existing managed-run tests and the real CTest E2E
   pass.

3. **CTest executable resolution.**
   `ctestPlan()` resolves `ctest` with `resolveExecutable('ctest', { env })`, deliberately excluding
   the workspace `node_modules/.bin` preference. It therefore uses the selected toolchain key (e.g.
   MSVC's `ctest.exe`) or the composed PATH. Review question: is any remaining PATH entry
   workspace-controlled through the Environment composer or build profile?

4. **Workspace switch while a run is active.**
   `CtestService.#root()` calls `#discardActive()`: cancel managed run, clear timer, mark inactive,
   remove temp JUnit directory, clear discoveries/runs. Late completion is ignored by
   `#finish`/`#finishFailure`. Review question: is there any interleaving where a late event can still
   reach the new workspace or leak the child?

5. **JUnit attribution.**
   Duplicate names are matched in order from the JUnit testcase sequence to discovery tests; console
   parsing is only a fallback. A selected test without a JUnit/console result becomes `not-run`, never
   `passed`. Review question: can CTest emit testcase entries in a different order than discovery for
   the same `-I` selection?

6. **UI fallback.**
   `apps/renderer/src/code/CtestExplorer.tsx` is workspace-keyed and generation-guarded. The generic
   CTest suite row remains visible unless the real explorer is `ready`, so unsupported JSON/tooling
   does not remove the prior runner. Review question: is the `ready` signal too coarse when a
   multi-project workspace mixes ready and unavailable projects?

## Unresolved / explicitly not verified

- **Native debugging: BLOCKED.** No `lldb-dap`, LLDB or GDB exists; no breakpoint/stack/locals/step
  acceptance was run.
- **clangd semantics: BLOCKED.** No clangd exists; no completion/definition/diagnostics acceptance.
- CTest stdout is block-buffered through a pipe; per-test `Start N:` may appear only at process end.
  The managed run row is the reliable process-alive signal. Do not treat missing live test names as a
  failed test.
- CTest Explorer is bounded to 1,000 tests/project, 512 KiB JSON, 16 MiB JUnit.
- No native test-attach, test coverage, test debugging or arbitrary CTest label execution was added.
- .NET SDK, Android/emulator and Flutter remain absent.

## Code locations

- `apps/desktop/src/main/ctest-service.ts` — plan, discovery parser, JUnit/console parser, service,
  stale check, cancellation, workspace discard.
- `apps/desktop/src/main/code-task-service.ts` — optional development-run hooks.
- `apps/desktop/src/main/index.ts` — trust-gated IPC, per-window service, secret redaction, disposal.
- `apps/desktop/src/preload/index.ts` — typed CTest API and event subscription.
- `packages/shared-contracts/src/ctest.ts` — bounded contracts.
- `apps/renderer/src/code/CtestExplorer.tsx`, `CodeTestsPanel.tsx` — UI and legacy fallback.
- `apps/renderer/src/styles/refinement.css` — compact CTest surface.

## Supporting tests

- `apps/desktop/src/main/ctest-service.test.ts` — 15 tests: JSON/JUnit/console parsers, duplicate names,
  out-of-workspace source, exact `-I`, stale/disabled refusal, missing CTest, cancellation, workspace
  switch isolation.
- `tests/e2e/session-v-ctest.spec.ts` — 3 real MSVC/Ninja/CTest tests: run-all/rerun/selected/output/
  source navigation; untrusted refusal; managed cancellation plus two-window isolation.
- `apps/desktop/src/main/cmake-presets.real.test.ts` — real Debug/Release preset build/run/CTest.
- Full unit and Playwright gates are recorded in `session-v-evidence/`.

## Reviewer decision requested

Prioritise any concrete interleaving or identity proof that would make `-I`/JUnit attribution unsafe.
Do not propose installing debuggers, clangd or SDKs without a separate explicit user authorization.
