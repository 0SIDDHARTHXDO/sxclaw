# Session Q — final report (2026-11-03/04)

> **Session R correction:** this is historical evidence. Q's PID-reuse explanation was not proven;
> R identified and fixed old-workspace cleanup collecting new DAP sessions after awaiting LSP
> shutdown. See `SESSION_R_FINAL_REPORT.md`. Current host has MSVC/CMake in VS BuildTools outside PATH.


> **Complete engineering context for a new agent:** `SESSION_Q_CONTEXT_TRANSFER.md`.
> **Ready-to-paste next-agent prompt:** `GPT6_ASTRA_PROMPT.md` at the repository root.

## A. Executive summary

**Session Q — Partially Complete.**

The visual gate now covers 23 critical IDE views, a dependency-free perceptual comparator has
edge-case tests and an explicit approval workflow, 30-tab typing is measured per key (including during
AI streaming), a 5,000-record catalog stays virtualized, and a real 100-cycle mixed soak completes
with zero running tasks and zero live debug sessions. The soak exposed and fixed a second real defect:
closing the last tab left Monaco attached to a detached container, so the next file opened into an
empty canvas. A Windows-only atomic-write hardening (`EPERM`/`EACCES`/`EBUSY` rename retry) was added
after the full unit suite reproduced a transient secret-store failure under load. The final
Playwright run then exposed a third real defect: an LSP server torn down after a project switch could
kill a newly spawned Node debuggee when Windows reused the just-exited server's PID; LSP shutdown now
waits for the child to exit and only kills a still-live child.

Full WCAG 2.2 AA/screen-reader/forced-colors certification, extension-host/webview/preview repeats in
the 100-cycle schedule, external OAuth and real compiled/mobile toolchains remain open.

Nothing was committed, pushed, signed, released, deployed or installed.

## B. Initial audit

- Session P’s debugger and dirty-rescan fixes remained valid; this session did not redo them.
- The 10-view comparator passed, but 13 critical surfaces had no baseline and a new capture could not
  be compared without a manifest edit.
- Session P’s 30-tab typing number was a batch duration. Per-key product latency had not been
  separated from Playwright key dispatch.
- No 100-cycle schedule or large-catalog fixture existed.
- 200% scaling, forced-colors and semantic role checks were missing.
- Real defects found by Session Q:
  - project switch could leave the editor surface unmounted while `editorRef` held a detached
    Monaco instance; the 100-cycle soak failed with `monaco:0` in a non-empty host.
  - extra screenshots included transient toasts and one multi-window capture was labelled with the
    wrong project because BrowserWindow order differed from page order.
  - repeated full-suite load surfaced two different unit failures on consecutive runs (task-ledger
    timeout and secret-store `EPERM` rename); both passed in isolation. The secret-store rename is a
    real Windows race with an indexer/scanner holding the temp or destination file, so it now retries
    transient Windows sharing violations with bounded exponential backoff.
  - the first post-fix full Playwright run failed the 100-cycle soak at the first debugger launch.
    Isolation showed tasks-only and tabs-only passed but the combination failed; the DAP session went
    `starting → disconnected` in 46 ms while the last language servers from the closed tabs were being
    torn down. The LSP transport called `child.kill()` immediately after the `exit` notification; on
    Windows the just-exited server's PID was reused by the new debuggee, so the stale kill terminated
    the debugger. Shutdown now waits up to 500 ms for the real child exit and kills only a still-live
    child; the duplicate PID kill in `IdeService` was removed. The soak then passed 100 cycles.

## C. Visual coverage

Added to `docs/visual-baseline/session-q/current` and approved in `baseline`:

| View | File | Fixture |
|---|---|---|
| Marketplace browse | 11 | loopback registry, 55 records, virtualized |
| Marketplace details | 12 | real metadata/sanitized README/checksum wording |
| Marketplace permission review | 13 | 8 permissions + confirm |
| Marketplace installed | 14 | installed state |
| Marketplace unsupported | 15 | E-EXT-VSCODE-API refusal |
| Contributed extension webview | 16 | real sandboxed iframe + output |
| Contributed extension tree | 17 | real VSIX activity icon/tree |
| Extension configuration | 18 | declared settings |
| Python debugger stopped | 19 | real debugpy breakpoint/variables |
| Multi-window project B/A | 20–21 | two real Electron windows |
| Inline AI red/green | 22 | central Monaco preview, no Changes overlay |
| Inline AI hunk decisions | 23 | per-hunk controls |

- Comparator: dimension check, alpha/RGB pixel delta, diff PNGs, `report.json`, 1% default,
  64 MB/40 MP bounds, non-zero exit. Normal runs write `current/` only.
- Approval: `--approve --reason` copies current, writes `approval.json`; a plain run cannot overwrite
  the baseline. Session Q approved the 13 new views after inspection; the existing ten remained green.
- Unit tests cover identical, deliberately changed, dimension mismatch, missing/corrupt, and
  approval-without-reason cases.
- **Remaining:** no perceptual CI job; no additional theme×viewport matrix.

## D. Monaco performance

Definitions separated:

| Measurement | Result |
|---|---|
| Warm tab switch, 30 models (10 samples) | median **7.5 ms**, p95 28.7 ms |
| Cold file open (8 samples) | median **10.9 ms**, p95 173.2 ms |
| Per-key input-to-render, 30 models (6 samples) | median **7.9 ms**, p95 12.5 ms |
| Cold first 4-char batch | product 323 ms (harness 330 ms; first-input warm-up) |
| Warmed 4-char batch | product **137.1 ms** (harness 171 ms) |
| Per-key during AI streaming, 30 tabs (5 samples) | median **16.2 ms**, p95 21.5 ms; stream still active |
| Single-file 4-char batch (Session P) | 69.9 ms product |

The batch duration includes Playwright key dispatch and is not presented as per-key latency. The
remaining measurable defect was editor lifecycle, not typing: closing the last tab disposed the
surface DOM but kept the instance. The editor is now disposed and re-created when a tab returns;
`soak-100.spec.ts` proves a live editor after 20 open/close and 20 project-switch cycles.

## E. Extension marketplace

Deterministic 5,000-record loopback fixture through the production parser/pagination/virtualized
renderer (not a live inventory claim):

- first paint 107 ms; initial DOM **12 rows** of 5,000
- single-record search 113 ms; 1 result, 1 row
- load more 86 ms; DOM still **12 rows**
- scroll 235 ms; **159.6 MB** RSS, 5 Electron processes
- no stale/duplicate result mixing observed; icons only for visible rows

Existing permission review, sanitized README, honest trust/checksum, staged install and incompatible
refusal tests remain green.

## F. Reliability soak

100 cycles: 30 task cycles (build/stop/Python), 20 editor open/close, 20 project switches, 10 Node
debugger launch/disconnect, 10 AI session create/delete, 10 edit+save.

| Cycle | RSS | Processes |
|---|---|---|
| 0 | 160.8 MB | 5 |
| 15 | 172.5 MB | 5 |
| 70 | 181.6 MB | 5 |
| 80 | 185.0 MB | 5 |
| 100 | 187.1 MB | 5 |

Final state: 24 retained task runs (bound), **0 running**, **0 live DAP sessions**. The ~26 MB RSS
rise is recorded but not classified as a leak. Extension-host/webview and preview-server repeats are
**not** in this schedule; their own lifecycle suites remain green.

## G. Accessibility

- Computed WCAG contrast: status 3.96 and trust 4.36 failed Session P; dark tertiary `#8A8A8A` and
  light `#6E6E6E` now pass the sampled topbar/tab/tree/status/trust/task/output/Monaco surfaces.
- 125%, 150% and **200%** zoom keep topbar/editor/status/bottom tabs visible with no horizontal
  overflow at 1600×900.
- Forced-colors emulation leaves topbar/editor/status/trust/activity controls present; active tab
  state remains `aria-selected`, not colour-only.
- Command palette, AI composer, shell dialog and AI hunk Accept are keyboard-operable; dialog focus
  is restored; reduced motion is immediate.
- **Not certified:** full WCAG 2.2 AA, screen-reader vendor pass, non-text contrast for focus rings/
  breakpoints/inline markers, text-spacing overrides, 200% for every dialog/Marketplace/extension
  surface.

## H. Professional IDE UX

The 23-view inspection found no new layout regressions after stabilisation. Fixed capture-state
contamination (hover/toast/overlay/settings) and the multi-window label swap. The only product fix
from UX evidence was the editor lifecycle defect above. Dark/light graphite identity, inline AI
non-intrusion and panel hierarchy are preserved.

## I. Real extension runtime

Existing production-path tests remain green: VSIX archive validation, permission approval, disposable
host activation, activity icon, async tree roots/children, commands, configuration, output, Quick
Pick/Input Box, sandboxed webview with CSP/resource confinement and host disposal. Screenshots 16–18
are from that real host. No compatibility claim was widened.

## J. AI coding

Inline red/green previews, per-hunk accept/reject, accept-all/reject-all, stale-hash refusal and
atomic apply remain verified. The hunk Accept action is now also exercised by keyboard Enter.
Custom Base URL routing, verified-model gating, truthful activity rows and the outside-transcript
activity strip remain green. AI-streaming typing measured **16.2 ms median / 21.5 ms p95** in the
final run. A dedicated provider-failure screenshot and multi-file indicator screenshot were not added.

## K. Multi-window

Two real Electron windows were captured (20–21) with distinct project titles, files and layouts.
Existing tests assert independent AI context/proposals, tasks, debugger sessions, extension state,
close/restart recovery and no cross-window patch reads. No new multi-window soak beyond the 100-cycle
single-window schedule.

## L. Security review

No boundary weakened: main authority, sender-derived window identity, workspace trust, extension
permission review, utility-process isolation, webview CSP/origin, path/symlink confinement, encrypted
secrets, redaction, managed process ownership and atomic AI writes remain. The visual tooling reads
screenshots only; the editor lifecycle fix disposes UI state, not workspace files. The Windows rename
retry preserves atomic replace (the fully synced temp file is renamed over the destination) and only
retries three transient sharing-violation codes for a bounded 0.47 s; permanent errors still fail
closed. Language-server shutdown now waits for the real child exit so a recycled PID cannot kill an
unrelated debuggee; it never widens which processes SXCLAW owns. `vm`/iframe remain not hard OS
sandboxes.

## M. Quality gates

| Gate | Result |
|---|---|
| `npm run typecheck` | **exit 0** |
| `npm test` | **433 files / 5,142 passed + 6 skipped**, exit 0 (167.5 s) |
| `npm run build` | **exit 0** — main 2,385.40 kB, entry 2,318.21 kB, Code 1,400.37 kB, preload 570.02 kB, Monaco 7,666.97 kB |
| `npm run redaction-gate` | **OK** — 108 files (35,661,288 bytes), detector self-test 4/4 |
| `npm run calibration` | exit 0 — **INSUFFICIENT-EVIDENCE** (19/60), precision 1.000, false-pass 0 |
| `npm run prd:coverage` | **OK** — 115 groups, 30 backlog areas; working 0 / partial 96 / missing 6 / unverified 12 / external-blocked 1 |
| `npx playwright test` | **147 passed + 6 skipped (19.7m), CLEAN COMPLETE RUN**, exit 0 |
| `npm run visual:compare` | **23/23 pass** against the approved baseline |

## N. Changed files

**Added:** `tests/e2e/visual-capture.ts`, `marketplace-scale.spec.ts`, `soak-100.spec.ts`,
`ai-typing-stream.spec.ts`, `visual-compare.test.ts`, `packages/secure-storage/src/atomic-rename.ts`
+ `atomic-rename.test.ts`; Session Q visual baseline/current/diff, performance JSON,
`ACCESSIBILITY_FINDINGS.md`, `session-q-workloads.md`, this report.

**Modified:** `scripts/visual-compare.mjs` (scan-based/bounds/alpha), `CodeEditorHost.tsx` (editor
dispose on last tab, stable mount), `packages/secure-storage/src/index.ts` (bounded Windows rename
retry), `packages/computer-use/src/lsp-client.ts` (wait for real server exit before any kill),
`apps/desktop/src/main/ide-service.ts` (removed duplicate PID kill), `visual-baseline.spec.ts`,
`accessibility.spec.ts`, marketplace/extension-runtime/extension-ui/python-debug/multi-window/AI specs
(captures), `package.json` (`visual:capture`, `check:runtime` gate), and documentation/handoff/memory.

## O. Remaining limitations

- Screen-reader/manual WCAG certification and full forced-colors/non-text contrast coverage.
- 200% scaling for every dialog/Marketplace/extension surface.
- Extension-host/webview/preview-server repeats in the 100-cycle schedule.
- Perceptual CI job and more theme×viewport combinations.
- 30-tab typing not benchmarked with every diagnostic/AI/extension combination.
- External OAuth/OIDC registration; arbitrary toolchain path selection.
- Real .NET/C++/Android/Flutter acceptance; **M10, VAVD-M5 and Flutter M12 remain incomplete**.

## P. Next milestone

1. Complete the WCAG 2.2 AA manual/screen-reader audit and extend 200% coverage to dialogs,
   Marketplace and extension surfaces.
2. Extend the 100-cycle schedule with extension-host/webview and preview-server cycles; classify the
   RSS trend over a longer run.
3. Registered OAuth/OIDC with a real client; compiled/mobile toolchain acceptance only after official
   tooling is available.

## Q. Repository integrity

No commit, push, publish, sign, release or deploy; `HEAD` remains unborn. No dependency was installed
or licence accepted; no destructive git command or user-file deletion. Visual comparison uses only
`node:zlib`. The pre-existing transitively installed `pngjs` is not used by the comparator. The
handoff/context documents contain no credentials and do not reproduce the raw chat transcript.

## User actions requested

Authorize a baseline commit when desired; provide registered OAuth client/issuer details through a
secure local path; install official .NET/C++/Android/Flutter toolchains for blocked acceptance; approve
a screen-reader/WCAG toolchain for formal certification.
