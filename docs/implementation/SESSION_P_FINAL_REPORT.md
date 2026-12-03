# Session P — final report (2026-11-03)

## A. Executive summary

**Session P — Partially Complete.**

The Session O debugger “outlier” was reproduced and fixed at root cause (a 12-second launch wait when
no stop was expected), the per-keystroke model-sync rescan was removed, muted workbench text now
passes WCAG AA computed-contrast checks, a dependency-free perceptual visual gate was built and the
baseline explicitly approved, 125%/150% text scaling is verified, and a bounded task/debug/project
soak is recorded. Missing marketplace/webview/multi-window/Python/inline-AI baseline views and a full
WCAG audit remain open.

Nothing was committed, pushed, signed, released, deployed or installed.

## B. Initial audit

Real defects reproduced from Session O evidence:

- Debugger launches without `stopOnEntry`/breakpoints waited `DAP_STOP_TIMEOUT_MS = 12,000` before
  returning. The second and third launches consistently measured 12.2 s.
- Typing changed `dirty`, a dependency of the model-sync effect; every keystroke rescanned all 30 open
  models and compared full contents.
- Computed contrast was 3.96 (status bar) and 4.36 (trust text) against a 4.5 AA target.
- Session O’s 8-tab number (4,576 ms) was dominated by Playwright actionability, not product switching.
- The visual baseline had no perceptual comparison tool and was being overwritten by each capture run.

## C. Performance root causes

- Warm tab switching inside the renderer: **7.3–7.9 ms median**, p95 8.6–12.2 ms across 30 open models.
- Cold file open: **11–15 ms median**, p95 24–168 ms (includes `codefs.readFile` + model creation).
- Debugger: **12,144 / 12,214 ms** before, caused by the unconditional initial-stop wait.
- Single-file Monaco input: **69.9 ms product**, 109 ms harness.
- Typing with 30 tabs: **558 ms before**, 487 ms after removing the dirty-triggered rescan; harness
  498 ms. The remaining multi-tab cost is recorded, not claimed fixed.
- Soak: 3 build runs, 5 stop cycles, 4 project switches, 3 debugger launches; processes stayed 5,
  zero running tasks, RSS 156.9 → 173.3 MB (recorded, not certified leak-free).

## D. Performance corrections

- `#settleInitialStop` is skipped when `stopOnEntry` is false and no breakpoint exists; a running
  session is returned immediately. Stop/attach waits are 1.2 s when they are genuinely expected.
  Second/third launches dropped from **12.2 s to 562/563 ms**; a soak regression lock asserts <4 s.
- The model-sync effect reads `dirty` through a ref and no longer depends on it, removing the full
  open-model rescan per keystroke.
- No timeout inflation: the 12 s wait was removed for launches that cannot produce a stop.

## E. Visual regression

- `scripts/visual-compare.mjs` decodes 8-bit RGB/RGBA PNGs using only `node:zlib`, checks dimensions,
  compares pixels with a channel tolerance, writes diff PNGs + `report.json`, and exits non-zero above
  the 1% default. It never replaces a baseline implicitly.
- Baseline/current/diff layout: `docs/visual-baseline/session-p/`.
- 10 views initially compared: all passed with a maximum changed ratio of **0.82%**. The baseline was
  then explicitly approved with a reason (`baseline/approval.json`) and a second comparison passes.
- Captures are stabilized: fixed bounds via `setBounds`, isolated profile, reduced motion, no-animation
  CSS, toasts dismissed, mouse parked away from hover targets.
- **Missing coverage:** Marketplace dark/light, contributed extension tree/webview, two-window state,
  Python debugger and inline AI/hunk states. These are named, not replaced with fake images.

## F. Accessibility

- Computed colors are collected from the real DOM and checked against WCAG contrast ratios. Status bar
  and trust text failed; dark tertiary was raised `#7D7D7D → #8A8A8A`, light `#8C8C8C → #6E6E6E`.
  The gate now passes for topbar, active tab, tree row, status bar, trust state, task labels/output and
  Monaco text.
- Text scaling at 125% and 150% keeps the topbar, editor, status bar and bottom tabs visible with no
  horizontal overflow at 1600×900.
- Keyboard/focus: palette focus/Escape, AI composer focus when enabled, shell-dialog focus restoration,
  `data-motion` from the OS. Increased-contrast mode exists but was not certified under a formal tool.
- **Not certified:** full WCAG 2.2 AA, text-scaling at 200%, forced-colors/manual screen-reader audit.

## G. Extension experience

Existing real VSIX install/tree/commands/configuration/webview journeys remain in the full suite and
pass. Extension permission/consent isolation and webview restrictions were not changed. Marketplace
search/install/update/rollback behaviour remains verified by its existing controlled-registry E2E.
Session P did **not** capture Marketplace/webview baseline images; no compatibility claim is upgraded.

## H. Multi-window reliability

Existing genuine two-window isolation, task/debug/AI/extension scoping and close/quit recovery tests
remain green. Session P added a repeated project-switch/task/debug soak in one window; a new
multi-window soak screenshot/baseline is not claimed.

## I. Language workflows

- Node: real build/run/debug and breakpoint paths remain green.
- Python: real run, debugpy launch and attach remain green; attach detaches without killing the target.
- C#: runtime-vs-SDK readiness is accurate; no SDK/NetCoreDbg acceptance is claimed.
- C/C++: compiler/CMake/adapter readiness names missing components; no real compilation claimed.
- Android/Flutter: real official SDK/emulator/device prerequisites remain absent. **M10, VAVD-M5 and
  Flutter M12 remain incomplete.**

## J. AI coding UX

Inline red/green Monaco preview, hunk decisions, base-hash refusal and custom Base URL routing remain
covered by the existing AI suites. Session O’s activity strip remains outside the transcript with
provider/model labels. No forced full-screen Changes panel, no automatic second editor group and no
unapproved writes were introduced. A dedicated streaming-responsiveness benchmark and new inline/hunk
baseline screenshots were not completed.

## K. Security

No security boundary was weakened. Main ownership, sender-derived window scopes, workspace trust,
path confinement, task/shell approval, extension permissions, webview origin handling, secret
redaction and atomic AI writes are unchanged. The visual comparator reads screenshots only; the
debugger fix does not alter process ownership or terminate any debuggee. `vm`/iframe remain not hard OS
sandboxes.

## L. Performance workload data

Raw JSON:

- `docs/perf/session-p-performance.json` — 8 cold opens, 30 models, 10 warm switches, typing.
- `docs/perf/session-p-typing.json` — single-file input-to-render.
- `docs/perf/session-p-soak.json` — repeated task/stop/project-switch/debug lifecycles.
- `docs/perf/session-p-workloads.md` — before/after table and limitations.

## M. Quality gates

| Gate | Result |
|---|---|
| `npm run typecheck` | **exit 0** |
| `npm test` | **427 files / 5,133 passed + 6 skipped**, exit 0 |
| `npm run build` | **exit 0** — main 2,384.01 kB, entry 2,318.21 kB, Code 1,400.23 kB, preload 570.02 kB |
| `npm run redaction-gate` | **OK** — 108 files (35,659,750 bytes), 4/4 canaries |
| `npm run calibration` | exit 0 — **INSUFFICIENT-EVIDENCE** (19/60) |
| `npm run prd:coverage` | **OK** — 115 groups, 30 backlog areas |
| `npx playwright test` | **142 passed + 6 skipped (17.1m), CLEAN COMPLETE RUN**, exit 0 |
| `npm run visual:compare` | **10/10 pass** against the approved baseline |

## N. Changed files

**Added:** `scripts/visual-compare.mjs`; `contrast-ratio.ts` + tests; `performance-instrumented.spec.ts`,
`typing-benchmark.spec.ts`, `soak.spec.ts`; `docs/visual-baseline/session-p/*`,
`docs/perf/session-p-*`, this report.

**Modified:** `ide-service.ts` (conditional initial stop), `CodeEditorHost.tsx` (dirty ref),
contrast tokens in `premium.css`/`styles.css`, `visual-baseline.spec.ts`, `accessibility.spec.ts`,
`package.json` (`visual:compare`), and documentation/handoff/memory.

## O. Remaining gaps

- Marketplace, extension-tree/webview, multi-window, Python-debugger and inline-AI visual baselines.
- Full WCAG 2.2 AA / screen-reader / forced-colors / 200% scaling certification.
- Marketplace and large-catalog performance benchmark; extension-host repeated activation soak.
- 100-run soak, watcher/buffer series; 30-tab typing cost not fully attributed.
- Registered external OAuth/OIDC and arbitrary toolchain installation-path selection.
- .NET/C++/Android/Flutter real acceptance. **M10, VAVD-M5 and Flutter M12 remain incomplete.**

## P. Next milestone

1. Expand the approved visual baseline to Marketplace, extension tree/webview, two windows, Python
   debugger and inline AI/hunk states; add a perceptual gate to the full suite.
2. Complete the 30-tab typing/extension-host soak and a WCAG 2.2 AA manual+automated audit.
3. Registered OAuth/OIDC with a real client; .NET/C++/Flutter acceptance only after official toolchains.

## Q. Repository integrity

No commit, push, publish, sign, release or deploy; `HEAD` remains unborn. No dependency was installed
or licence accepted. No destructive git action or user-file deletion. The visual comparator uses
`node:zlib` only; `pngjs` was already present transitively but is not used by the new script.
