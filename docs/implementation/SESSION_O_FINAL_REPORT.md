# Session O — final report (2026-11-03)

## A. Executive summary

**Session O — Partially Complete.**

Genuine Python debugpy attach, stable task identity with ambiguity refusal and explicit cross-source
dependencies, probe-gated per-language readiness, keyboard/focus/reduced-motion journeys, a
deterministic 10-view visual baseline and a bounded performance/resource workload are implemented and
verified with real processes. Registered external OAuth/OIDC, a full WCAG 2.2 AA audit, a perceptual
visual-diff gate and the unavailable .NET/C++/Android/Flutter acceptance remain open.

Nothing was committed, pushed, signed, released, deployed or installed.

## B. Initial audit

- Node 24.20.0 and Python 3.12.10/debugpy 1.8.22 are present and were used by real journeys.
- .NET SDK, C/C++ compiler/CMake/LLDB/GDB/NetCoreDbg, JDK/Android SDK/emulator and Flutter remain
  absent; nothing was installed.
- Real defects found during the audit:
  - readiness rendered “Node missing / blocked” before the environment probe completed;
  - `CodeChatService.listSessions()` leaked `workspacePath`, so the strict IPC session schema rejected
    every non-empty session list (“Couldn't load AI sessions”);
  - AI activity rows were above the transcript and disappeared when the transcript auto-scrolled;
  - toasts overlaid the captured workbench and the second debugger launch showed a 12.1 s outlier.
- Reusable services preserved: managed task runner/graph, DAP session manager, environment probes,
  Android/Flutter services, patch engine, extension host, multi-window ownership and Monaco.

## C. Python attach

- `python -m debugpy --listen 127.0.0.1:<port> --wait-for-client` starts the target’s own adapter.
  SXCLAW connects its DAP client directly to that listener and owns the connection, not the target.
- Attach ordering: start `attach`, set breakpoints, send `configurationDone` to release the waiting
  target, then await the attach response. Awaiting first deadlocks (proved by a direct protocol probe).
- `disconnect` sends `terminateDebuggee:false`; no child is killed. Duplicate attach and a missing
  listener are typed refusals.
- Real E2E `python-attach.spec.ts`: breakpoint `app.py:5`, `answer=42`, continue, disconnect, target
  heartbeat continues; duplicate/missing-listener journeys pass.

## D. Task integration

- Stable identity: task rows expose `data-task-id`/`data-source`; run rows expose
  `data-run-id`/`data-task-id`.
- Reference resolution is exact-id first, then label. Two label matches throw `E-TASK-AMBIGUOUS`
  instead of running one arbitrarily.
- Cross-source dependencies use the explicit `task:<detected-id>` form and execute through the same
  managed graph. Missing ids refuse before execution.
- Real E2E proves an npm task runs before a `.vscode` dependent (`npm-dep\nvscode-root\n`); the
  existing sequence/parallel/readiness/failure/cancel journeys remain green.

## E. Toolchain readiness

Per detected kind, the Languages panel consumes real probes: environment toolchains, IDE/LSP/DAP
availability, `dap.dotnetStatus`, `dap.nativeStatus`, `android.status` and `flutter.status`.

- A .NET runtime without an SDK is **partial**, never “ready”.
- Missing essential compiler/SDK is **blocked**; optional debugger/servers show as missing.
- The card is withheld until the environment probe completes and refreshes once per workspace.
- Each card lists components/versions, blocked features, Environment and official setup actions;
  nothing is installed automatically.
- Machine-adaptive E2E covers C# runtime-vs-SDK and missing NetCoreDbg.

## F. Professional workbench

The baseline captured 10 views at 1366/1600/1920 in dark and light: Smart Entry, Node IDE, task
execution, readiness, AI activity, stopped debugger and multi-language readiness. Material fixes from
that pass: probe-race false missing state, AI session validation failure, activity clipping/hidden
reply, toast overlay in the baseline. The activity strip now uses provider/model labels and sits
outside the transcript; the reply stays pinned. No navy palette, no forced AI Changes panel and the
graphite/semantic-syntax hierarchy are preserved.

## G. Accessibility

- `Ctrl+Shift+P` opens the command palette with its combobox focused; Escape closes it.
- The AI composer receives focus when the dock opens with an enabled model; without a model it is
  honestly disabled.
- The shell-review dialog has `aria-modal`, initial focus, Escape close and focus restoration to the
  run control.
- OS `prefers-reduced-motion` now resolves onto `<html data-motion>` immediately and live, and back.
- **Not certified:** full WCAG 2.2 AA, text scaling and high-contrast modes.

## H. Visual regression

- Baseline directory: `docs/visual-baseline/session-o/` (10 PNGs + `manifest.json` with SHA-256,
  bytes, dimensions, view, theme and host/DPI).
- Capture conditions: real Electron build, isolated profile, reduced motion, injected no-animation CSS,
  fixed window sizes, toasts dismissed.
- Policy: checksums are comparable only on the same host/DPI/font environment; a changed baseline needs
  a documented reason, never a blind regeneration. No prior image baseline existed, so this run
  establishes rather than compares. A perceptual-diff gate is not claimed.

## I. Performance

`tests/e2e/performance.spec.ts` + `docs/perf/session-o-measurements.json`:

| Workload | Result |
|---|---|
| Project open | 412 ms |
| 120-file directory expand | 168 ms |
| 8 tab/model switches | 4,576 ms total |
| 3 managed task runs | 1,539 / 2,305 / 1,054 ms |
| Start slow task → Stop | 552 ms |
| Node debugger launch | 620 ms, then 12.1 s (outlier recorded) |
| Input after workload | 864 ms (dominated by Playwright dispatch) |
| Main RSS | 156.1 → 180.3 MB |
| Electron processes | 5 → 5 |
| Tasks after workload | 4 retained, 0 running |

No orphaned task was observed; the process count stayed constant. The 12.1 s second debugger launch is
not hidden; it needs a longer isolation study before attribution. No 100-run soak, watcher/buffer
series, large-catalog or Monaco typing benchmark was run.

## J. Security review

- Python attach accepts loopback only, one validated port/URL, no credentials or remote host.
- Attach owns only its DAP connection; detach never terminates the external debuggee.
- Task references are resolved deterministically; ambiguity refuses rather than executing the wrong
  command. Cross-source ids are workspace-confined.
- Readiness is read-only; official links open externally; no SDK install or licence acceptance.
- AI session responses are projected onto the strict contract; no internal workspace path or token
  crosses IPC. Existing patch/approval, extension permission, process ownership and webview boundaries
  are unchanged.
- `vm`/iframe remain documented as not hard OS boundaries.

## K. Quality gates

| Gate | Result |
|---|---|
| `npm run typecheck` | **exit 0** |
| `npm test` | **426 files / 5,130 passed + 6 skipped**, exit 0 |
| `npm run build` | **exit 0** — main 2,383.62 kB, entry 2,318.21 kB, Code 1,400.15 kB, preload 570.02 kB |
| `npm run redaction-gate` | **OK** — 108 files (35,659,280 bytes), 4/4 canaries |
| `npm run calibration` | exit 0 — **INSUFFICIENT-EVIDENCE** (19/60) |
| `npm run prd:coverage` | **OK** — 115 groups, 30 backlog areas |
| `npx playwright test` | **137 passed + 6 skipped (16.6m), CLEAN COMPLETE RUN**, exit 0 |

## L. Changed files

**Added:** `toolchain-readiness.ts` + tests; `python-attach.spec.ts`, `accessibility.spec.ts`,
`visual-baseline.spec.ts`, `performance.spec.ts`; `docs/visual-baseline/session-o/*`,
`docs/perf/session-o-measurements.json`, `session-o-workloads.md`, `SESSION_O_FINAL_REPORT.md`.

**Modified:** Python attach parser/IDE service/main handler; task service/parser/panel; readiness UI and
locales; AI chat service/activity placement/composer focus; motion attribute; CSS; existing launch,
task, chat, language tests; traceability/roadmap/risk/matrices/handoff/resume/next prompt/memory;
ADR-022.

## M. Remaining limitations

- Registered external OAuth/OIDC with a real client/issuer.
- Full WCAG 2.2 AA, text scaling and high-contrast certification; perceptual visual-diff gate.
- Marketplace/extension-webview/multi-window baseline views; 100-run soak and buffer/watcher series.
- Arbitrary installation-path picker; install still requires the existing consent/catalog flow.
- .NET/C++/Flutter launch.json mappings; real Android/Flutter acceptance.
- **M10, VAVD-M5 and Flutter M12 remain incomplete.**

## N. Next milestone

1. Formal accessibility/visual-regression certification over the established baseline (WCAG 2.2 AA,
   text scaling, perceptual diff) and a 100-run resource/soak series.
2. Registered external OAuth/OIDC under `EXTERNAL_AUTH_SPEC.md` with a real client/issuer.
3. Cross-file task dependencies and a verified Python attach path extension (remote/PID) only if
   authorized and testable.
4. .NET/C++/Flutter launch.json mappings only after the official adapters/toolchains exist.

## O. Repository integrity

- No commit, push, publish, sign, release or deploy; `HEAD` remains unborn.
- No dependency installed/downloaded and no licence accepted.
- No destructive git command; existing user work preserved.
- No credential, token or key was added to source, tests, screenshots or docs.
- **User actions:** authorize a baseline commit when desired; provide registered OAuth details via a
  secure local path; install official toolchains for blocked acceptance; approve a WCAG/visual-diff
  toolchain for formal certification.
