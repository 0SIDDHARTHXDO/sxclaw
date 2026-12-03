# Session P — performance root-cause and lifecycle measurements

**Date:** 2026-11-03. **Host:** Windows 10 x64, Node 24.20.0. These are host-specific
measurements, not universal latency guarantees.

## 1. Monaco tab switching — Session O's 4.6 s was mostly harness overhead

Instrumented inside the renderer: a DOM click starts the clock and a `MutationObserver` stops it
when the active tab/model changes.

| Workload | count | median | p95 | max |
|---|---|---|---|---|
| Cold file open (`codefs.readFile` + model creation), 8 files | 8 | 11–15 ms | 24–168 ms | 168 ms |
| Warm tab switch, 30 open models | 10 | 7.3–7.9 ms | 8.6–12.2 ms | 12.2 ms |

The Session O number (4,576 ms for 8 Playwright-driven clicks) included Playwright actionability and
assertion dispatch. The product path is single-digit milliseconds warm. No editor/model recreation was
found.

**Real fix found:** typing changed `dirty`, which was a dependency of the model-sync effect; every
keystroke rescanned all 30 models and compared full file contents. The effect now reads dirty through
a ref and no longer re-runs on each keystroke. Typing under 30 tabs improved from **558 ms → 487 ms**
(4-character input, renderer-measured). A single-file, 80-line editor measured **69.9 ms** product /
109 ms harness; the remaining multi-tab cost is not fully attributed and is recorded as a follow-up.

## 2. Debugger startup “outlier” — reproduced and fixed

| Launch | Before | After |
|---|---|---|
| 1 | 620 ms | 668 ms |
| 2 | 12,144 ms | 562 ms |
| 3 | 12,214 ms | 563 ms |

Root cause: when `stopOnEntry` was false and no breakpoint was set, `#settleInitialStop` still waited
the full **12-second** stop timeout before returning the launch reply. The debugger was already
usable, but the IPC/launch response blocked. The wait is now skipped when no stop is expected;
`DAP_STOP_TIMEOUT_MS`/attach timeout are 1.2 s for the cases that do wait. This is a real product
defect and a real before/after remediation, not a timeout inflation.

## 3. Soak — repeated real lifecycles

`tests/e2e/soak.spec.ts`: 3 build runs, 5 slow-task start/stop cycles, 4 project switches, 3 debugger
launch/disconnect cycles.

| Measurement | Result |
|---|---|
| Task runs | 943 / 929 / 933 ms (one first-run 1,502 ms) |
| Task stops | 210–1,164 ms |
| Project switches | 21–40 ms |
| Debugger launches | 668 / 562 / 563 ms |
| Main RSS before/mid/after | 156.9 → 159.8 → 173.3 MB |
| Electron processes | 5 → 5 → 5 |
| Tasks retained / running | 8 / **0** |

No orphaned task or growing process count was observed. The RSS rise is recorded, not classified as
a leak; only bounded lifecycle and process-count assertions are made.

## 4. Accessibility measurements

- Computed-color contrast gate: status bar and trust text failed at **3.96** and **4.36**; dark
  tertiary was raised to `#8A8A8A` and light to `#6E6E6E`, and the gate now passes for topbar, active
  tab, tree row, status bar, trust state, task labels, output text, bottom tab and Monaco text.
- Text scaling: 125% and 150% zoom keep topbar/editor/status/bottom tabs visible with no horizontal
  overflow at 1600×900.

## 5. Visual regression

`scripts/visual-compare.mjs` decodes the captured PNGs without new dependencies, validates
dimensions, compares with a per-channel tolerance, writes diff images and a JSON report, and never
replaces the baseline implicitly. The 10 Session P views passed `10/10`; the maximum changed ratio
was **0.82%**. The baseline was then explicitly approved with a reason (contrast tokens plus
stabilized capture state); a second comparison is `10/10` with the new baseline.

## Reproduce

```bash
npx playwright test tests/e2e/performance-instrumented.spec.ts
npx playwright test tests/e2e/typing-benchmark.spec.ts
npx playwright test tests/e2e/performance.spec.ts
npx playwright test tests/e2e/soak.spec.ts
npx playwright test tests/e2e/visual-baseline.spec.ts
npm run visual:compare
```

Artifacts: `session-p-performance.json`, `session-p-soak.json`, `session-p-typing.json`,
`docs/visual-baseline/session-p/{current,baseline,diff}`.

## Limits

- One Windows host; no universal latency target.
- The 30-tab typing cost and the RSS rise need a longer isolation study.
- No 100-run soak, watcher/buffer series, large catalog or extension-host repeated activation in this
  set. Marketplace/webview/multi-window screenshots are not captured.
