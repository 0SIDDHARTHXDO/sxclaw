# Session N — measured workloads and what is not measured

**Date:** 2026-11-03. **Status:** bounded functional/reliability measurements only.
This is **not** a performance certification, and no WCAG/visual-regression claim is made.

## Executed measurements

| Workload | Method | Result |
|---|---|---|
| Dependency graph (sequence, 3 real processes) | `tests/e2e/task-orchestration.spec.ts` | order file exactly `First\nSecond\nAll\n`; full journey (graph + watch + matcher + shell) 7.9 s |
| Background readiness (real watch, 200 ms marker) + dependent | same journey | dependent ran only after `READY`; watch reported `stopped` after graph cleanup |
| Problem matcher (real failing task) | same journey | 1 error row with correct path/message in shared Problems |
| Shell approval | same journey | no marker file before approval; approved run produced it |
| Python debug launch | `tests/e2e/python-debug.spec.ts` | 27.7 s cold journey; breakpoint `app.py:5`, `answer=42` |
| Node attach / detach survival | `tests/e2e/node-attach.spec.ts` | 5.6 s; heartbeat continued after detach |
| Six consecutive graph runs | `code-task-orchestration.test.ts` | run list ≤24, `active === 0`, no `running` rows left |
| Direct background run | same suite | stays `running` after 350 ms; Stop releases the slot |
| Full unit suite | `npm test` | 425 files / 5,119 passed + 6 skipped, 179.7 s |
| Full E2E suite | `npx playwright test` | 131 passed + 6 skipped, 15.6 min, exit 0 (final tree) |

## Observed and deliberately not claimed

- No memory RSS, process-count, listener-count or output-buffer growth series was captured for
  task graphs or debugger sessions. `effectiveBudget().active` and run-list bounds are the only
  lifecycle counters recorded here.
- No large-catalog marketplace, many-tab, multi-window soak or typing-latency benchmark was run in
  this session.
- No WCAG audit or approval from an accessibility tool; only the shell-review dialog has explicit
  automated `aria-modal`, initial-focus and Escape assertions.
- The calibration corpus remains **INSUFFICIENT-EVIDENCE (19/60)**; thresholds were not lowered.

## Next measurement work

1. Instrument child-process count and RSS across 100 graph runs and 50 debug launches.
2. Capture a deterministic dark/light visual baseline for Tasks, Problems, Debug and AI activity.
3. Run a WCAG 2.2 AA audit on the new dialog/activity rows and fix findings.
