# Session N — final report (2026-11-03)

## A. Executive summary

**Session N — Partially Complete.**

Dependency-aware task orchestration, real background readiness, reviewed shell execution, bounded
problem matchers, Python debugpy launch from `.vscode/launch.json`, validated Node attach,
contextual Project-menu Run/Build/Test/Debug and grounded AI activity are implemented and verified
with real processes. External OAuth/OIDC remains a specification and protocol fixture only; Python
attach, .NET/C++/Flutter launch.json mappings, shell-task args/platform profiles, arbitrary matcher
regexes and formal accessibility/performance certification remain open.

Nothing was committed, pushed, signed, released, deployed or installed. No dependencies were added.

## B. Baseline audit

- Node 24.20.0, npm 11.19.0, Python 3.12.10 with debugpy 1.8.22 are present and were used by real
  acceptance journeys.
- .NET SDK, C/C++ compiler/CMake, LLDB/GDB/NetCoreDbg, JDK/Android SDK/emulator and Flutter remain
  absent. The toolchain-gated journeys still skip or name the exact blocker; nothing was installed.
- Database migration head remains **35**. Session N required no schema migration.
- The repository remained uncommitted; all pre-existing untracked work was preserved.

## C. Task orchestration

Implemented on the existing managed runner, not a second engine:

- `dependsOn` (label or array, max 16), `dependsOrder: "sequence"`/parallel, duplicate-label refusal,
  missing-dependency refusal with the exact label, cycle refusal before any child starts.
- Sequential dependencies await in declared order; parallel dependencies run under the saved task
  budget; memoised promises launch each id once.
- A failed, stopped or cancelled prerequisite prevents the dependent from starting. Abort propagates.
- Background readiness: `$tsc-watch` → `Watching for file changes.`, or a literal
  `problemMatcher.background.endsPattern`; regex metacharacters are refused. Death/timeout blocks
  dependents; graph-owned watches are stopped when the graph settles; a directly requested watch
  stays running until Stop.
- Six real Node processes in the soak; run list bounded at 24 and `active === 0` after every graph.
- Real E2E `task-orchestration.spec.ts` proved order `First → Second → All` by reading the file the
  processes wrote.

**Shell tasks:** exact command shown in a modal (`aria-modal`, initial focus, Escape), trust
required, then `cmd.exe /d /s /c` (Windows, verbatim argv) or `/bin/sh -c` (POSIX). No command is
assembled from argv. A real E2E proved the marker file did not exist before approval. Shell `args`
are refused; the full command belongs in `command`.

**Problem matchers:** `$tsc`, `$tsc-watch`, `$gcc`, `$eslint-stylish`; paths confined to the
workspace, 1-based output positions converted to 0-based editor positions, severity preserved,
diagnostics bounded and replaced on the task's next run. A real failing task produced one error in
the shared Problems panel.

## D. Debugger integration

| Profile | Result |
|---|---|
| Node/pwa-node launch | Existing real launch + `preLaunchTask` preserved; launch-config `env` now reaches the debuggee |
| Node attach | Exactly one validated loopback port or `ws://` URL; duplicate attach refused; detach does not kill (real inspector kept heartbeating) |
| Python/debugpy launch | Real `.vscode/launch.json` mapping: program/args/cwd/env/pythonPath/justMyCode/stopOnEntry/preLaunchTask; real breakpoint `app.py:5`, `answer=42` |
| Python attach | **Not implemented** (refused with a reason) |
| .NET / C++ / Flutter launch.json | **Not implemented**; dedicated panels/services remain, and their real acceptance stays toolchain-blocked |
| Source maps / runtimeExecutable / runtimeArgs / compounds | **Refused by name** |

## E. Project workflow

- Project menu **Run** starts the active runnable file through `codetasks.runFile`, or a real
  `npm:start`/`npm:dev`/`dotnet:run`/`csc:run` task; it opens Tasks and reports the real typed error.
- **Build** uses BuildScheduler; **Tests** uses TestRunService; **Debug** opens the Debug panel and
  launches the active file through the existing store/adapter path.
- Existing Tasks/Build/Tests/Debug panels remain the single state surfaces: queued/running/passed/
  failed/stopped, exit code, duration, output and cancellation.
- No separate dashboard or inert control was added.

## F. AI activity and UX

- IDE Chat now emits `model`, one `context` row per attached block, `request` and
  `complete`/`error`. Context labels are derived from the real bundle (e.g. `selection: src/app.ts:1-2`).
- Agent rows come from the real tool name and safe arguments: `Reading src/app.ts`,
  `Searching for "…"`, `Running task npm:test`, `Preparing N proposed changes`, `Verifying …`.
  File contents, prompts and hidden reasoning are never echoed.
- New activity rows use the existing graphite tokens; reduced motion is inherited.
- Session L/M behaviour is preserved: inline red/green previews, hunk decisions, no forced
  diff/Changes, shared provider registry, exact endpoint routing.

## G. Security review

- Main owns graph validation, process spawn, shell invocation, debugger launch and matcher parsing.
- Workspace tasks/launch files remain untrusted: bounded JSONC, allowlisted variables, confined cwd,
  validated env, no application credentials, no project execution at parse time.
- Shell requires trust **plus** explicit per-run command approval; a shell `preLaunchTask` is
  refused because a debugger cannot supply that approval.
- Attach accepts only loopback, no credentials, explicit port and target path.
- Python interpreter is a validated file; missing → `DAP_PYTHON_MISSING`.
- Problem-matcher paths are realpath/relative-confined; user regexes are not executed.
- Diagnostics/activity labels are bounded; no token, key or file content is added to logs/reports.
- `vm`/iframe remain documented as not hard OS boundaries.

## H. Accessibility and performance

**Executed:** shell-review dialog assertions for `aria-modal`, initial focus on Cancel and Escape
close; keyboard-driven task journeys; six-run graph soak; direct-watch persistence; full clean
Playwright suite.

**Not measured / not certified:** WCAG 2.2 AA audit, dark/light visual-regression baseline, RSS or
process-count series, large-catalog/typing benchmark, long soak. Calibration remains
**INSUFFICIENT-EVIDENCE (19/60)**. See `docs/perf/session-n-workloads.md`.

## I. Quality gates

| Gate | Result |
|---|---|
| `npm run typecheck` | **exit 0** |
| `npm test` | **425 files / 5,120 passed + 6 skipped**, exit 0 |
| `npm run build` | **exit 0** — main **2,376.48 kB**, entry **2,317.13 kB**, Code **1,382.49 kB**, preload **570.02 kB**, Monaco 7,666.97 kB |
| `npm run redaction-gate` | **OK** — 108 files (35,631,155 bytes), 4/4 canaries |
| `npm run calibration` | exit 0 — **INSUFFICIENT-EVIDENCE** (19/60; gates not earned) |
| `npm run prd:coverage` | **OK** — 115 groups, 30 backlog areas (structure only) |
| `npx playwright test` | **131 passed + 6 skipped (15.6m), CLEAN COMPLETE RUN**, exit 0 |

The six E2E skips are the established real-toolchain journeys (.NET, native, Android build/device,
VAVD emulator, Flutter run, Flutter debug); they are not acceptance evidence. The six unit skips are
the matching real .NET/native/Android/Flutter tests.

## J. Changed files (categorized)

**Added**

- `apps/desktop/src/main/code-task-problems.ts` + orchestration/matcher tests
- `apps/desktop/src/main/agent-tool-activity.ts` + tests
- `apps/desktop/src/main/external-auth-pkce.ts` + tests
- `apps/renderer/src/code/task-graph.ts` + tests
- `tests/e2e/task-orchestration.spec.ts`, `tests/e2e/python-debug.spec.ts`,
  `tests/e2e/node-attach.spec.ts`
- `docs/implementation/EXTERNAL_AUTH_SPEC.md`, `SESSION_N_FINAL_REPORT.md`,
  `docs/perf/session-n-workloads.md`

**Modified**

- Task contracts/service/parser (`code-tasks.ts`, `code-task-service.ts`, `vscode-tasks.ts`,
  task run ledger), launch parser/IDE service/main IPC for Python + attach + env.
- Renderer Tasks panel (shell review, dependency/shell markers), Problems panel (task diagnostics),
  Project menu (Run/Debug), AI dock/store/agent panel (activity), locales and CSS.
- `code-chat-service.ts` and `code-agent-service.ts` activity emission.
- Existing tests: vscode task/launch/chat/contracts, vscode config E2E, AI E2E.
- Traceability, roadmap, handoff, test evidence, risk register, debugger/language/AI/extension
  matrices, ADR-021, resume/next prompt, memory.

## K. Remaining gaps and named blockers

1. **External OAuth/OIDC:** needs a registered issuer/client id/redirect supplied out-of-band.
   Only PKCE/state/issuer/redirect/discovery validation exists.
2. **Python attach:** not verified; refused.
3. **.NET/C++/Flutter launch.json:** not mapped; their dedicated services remain. Real acceptance
   stays blocked on the missing SDK/compiler/adapters/Flutter SDK.
4. **Task depth:** cross-file `dependsOn`, shell args/platform profiles, arbitrary matcher regexes.
5. **Certification:** WCAG/visual-regression, RSS/process-count workloads, large-catalog/typing.
6. **M10, VAVD-M5 and Flutter M12 remain incomplete.** No emulator boot, Flutter run/hot reload or
   Dart VM session is claimed.

## L. Next milestone

In dependency order:

1. A registered OIDC/OAuth flow following `EXTERNAL_AUTH_SPEC.md` (external input required).
2. Formal WCAG 2.2 AA + deterministic visual baselines and a resource series for task graphs/debug.
3. Cross-file task dependencies and a verified Python attach path.
4. .NET/C++/Flutter launch.json mapping only after real adapters/toolchains exist.

## M. Repository integrity and user actions

- No commit, push, publish, sign, release or deploy; `HEAD` remains unborn.
- No dependency installed/downloaded and no licence accepted.
- No destructive git command; existing tracked/untracked user work preserved.
- No credential, token or key was added to source, tests, screenshots or docs.
- **User actions:** authorize a baseline commit when desired; provide registered OAuth client details
  through a secure local path if external sign-in is required; install official toolchains for the
  blocked .NET/C++/Android/Flutter acceptance; approve a WCAG/visual-regression toolchain for formal
  certification.
