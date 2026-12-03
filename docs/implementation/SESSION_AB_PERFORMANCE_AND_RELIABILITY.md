# Session AB — performance and reliability

## Final rc5 acceptance — supersedes initial rc4 samples below

Final-attempt3 passed **81/81 packaged tests** in **1,305,085.602 ms (21.75min)** with zero failures,
skips or flaky tests. Source Electron173/0/9 and visual23/23 also passed. Exact raw durations and
samples are in `session-ab-evidence/final-gates.json` and `final-packaged-performance/`.

| Final packaged measurement | Observed |
|---|---|
| First window / usable editor | 827.64 /12,559.21ms (fresh profile, warm host; includes setup/navigation) |
| File open median/p95 | 13.1 /167.2ms,8 samples |
| 30-tab switch median/p95 | 7.2 /7.9ms,10 samples |
| Per-key typing median/p95 | 10 /17.8ms,8 samples |
| Streaming typing median/p95 | 12.4 /24.9ms,5 samples |
| VSIX install /activation /webview | 209 /499 /477ms |
| Extension ownership cleanup | 8→6 processes; both named hosts gone |
| Final100-cycle soak | 100cycles,5processes throughout,0running tasks,0live debuggers,24retained runs |
| Separate cancellation stress | 10×100-cycle timing sweeps,0failures (1,000 mixed cycles) |

The rc4 expanded soak found a real taskkill snapshot race. rc5 fixes it with suspended Job Object
assignment and control-pipe EOF termination; completion still waits for real close. This is an actual
lifecycle repair, not a timing threshold change. The new helper's Windows .NET Framework prerequisite
requires clean-machine acceptance. Bounded100/1,000 cycles are not multi-hour leak certification.

Measurements below are **historical packaged rc4 executable observations**, not development-mode
results. The first full packaged run passed 74/74 in 1,010,874.812 ms, without retries/flaky outcomes.
Final frozen-run counts and repeat measurements are recorded separately in the final receipt.

## Initial packaged measurements

Receipts copied before subsequent gates overwrite the suite's live outputs:
`session-ab-evidence/packaged-perf-attempt1/` and `packaged-full-attempt1.json`.

| Measurement | Observed | Scope |
|---|---:|---|
| First window | 744.96 ms | Fresh user profile, warm OS cache; not cold-machine certification |
| Usable editor | 7,873.28 ms | Includes bundled runtime hydration, offline entry, project/file navigation |
| File open | median 11.9 ms / p95 146.4 ms | 8 renderer-measured samples |
| Warm tab switch | median 6.5 ms / p95 7.2 ms | 10 samples, 30 tabs |
| Per-key typing | median 7.3 ms / p95 14.9 ms | 8 samples |
| Typing during AI streaming | median 11.7 ms / p95 18.7 ms | 5 samples; 30 tabs; streaming verified active |
| AI stream completion | 100 chunks, 6,225 ms provider span | Loopback fixture, one verification + one chat request |
| 5,000-record Marketplace first paint | 97 ms / 12 DOM rows | Deterministic fixture, not live inventory |
| Marketplace search / load more / scroll | 75 / 165 / 213 ms | Virtualized list remained bounded |
| VSIX install / tree activation | 161 / 182 ms | Compatible local fixture |
| Bulk output | 597 ms / 101,976 chars | Real extension output channel |
| Webview startup | 582 ms | Packaged host + local sandboxed resources |

## Ownership and bounded soak

Two named extension utility processes appeared while hosts ran and disappeared after Stop:
8 processes → 6. Working set 739,500 → 1,142,112 → 904,896 KB is an observation, not a leak proof.

The bounded task/debugger/project soak recorded 5 processes before/mid/after, zero running tasks,
8 retained runs, task stops 192–222 ms, four project switches 28–41 ms, and debugger operations
352–530 ms. RSS 399,491,072 → 402,403,328 → 240,189,440 bytes is not evidence of leak freedom.
No multi-hour soak, cold-boot benchmark or clean-machine timing was performed.

## Reliability acceptance scope

Packaged journeys cover native module loads, normal first run, restart/tab/layout restoration,
missing project history, stale/dirty-source refusals, inline hunk and multi-file approvals,
extension host crash/permission isolation, independent windows/tasks/debuggers, real CTest/native
build where installed, and graceful cleanup in existing service journeys. A test harness can still
have defects: the initial setup-dialog and dynamic-import failures are preserved in the attempt log.

## Accessibility

Five core journeys passed in the first packaged run: keyboard/focus/reduced-motion, computed contrast,
125/150/200% scaling, forced colors, and semantic roles/names/selected state. These are scoped checks,
not a screen-reader end-to-end audit or WCAG certification. No renderer styling was changed.

## Measurement correction from AA

The earlier IPC admission benchmark results were mislabelled: they are **6.7 and 39.4 milliseconds**,
not microseconds. Its smaller request was about 800 KB. No improvement is claimed here and no
performance threshold was weakened. See `session-ab-evidence/baseline-corrections.md`.
