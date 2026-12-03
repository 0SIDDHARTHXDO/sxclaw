# Milestone 22 — performance baseline and the one experiment it justified

Machine: Intel i5-7500 (4 cores), 23.4 GB RAM, Windows 10 Pro 19045, Node 24.20.0,
Electron 44.1.1. Build: `electron-vite build` output run through the unpacked dev Electron
binary (not the NSIS installer). Every sample is a real process launch with an isolated
`--user-data-dir` and `OPENASSIST_E2E=1` (offline). Five recorded samples per condition
plus one discarded warm-up. Harness: `scripts/measure-baseline.mjs` (re-runnable; it writes
these JSON/MD files itself and never adjusts a number).

## Results

| Scenario | Samples (ms) | Median | Spread | Source |
|---|---|---|---|---|
| A cold — process spawn → auth gate interactive | 932.3 · 987.3 · 1000.7 · 932.3 · 943.7 | **943.7** | 7.2% | `baseline-2026-10-29-prefetch-off.json` |
| A cold — click "Continue offline" → shell visible | 167.8 · 201.8 · 179.4 · 192.5 · 175.7 | **179.4** | 18.9% | same |
| A warm — same definition, profile reused | 854.6 · 834.3 · 848.4 · 841.6 · 857.2 | **848.4** | 2.7% | same |
| A warm — click → shell | 190.9 · 173.9 · 178.7 · 178.2 · 186.8 | **178.7** | 9.4% | same |
| B — CODE click → `src/main.js` rendered in Monaco | 933.1 · 919.8 · 910.2 · 919.2 · 943.8 | **919.8** | 3.7% | same |
| B — reopen the workspace (chunk already evaluated) | 324.1 · 321.2 · 366.6 · 320.3 · 334.5 | **324.1** | 14.3% | same |
| B — CODE click after a 5 s pause on the shell | 288.7 · 305.3 · 296 · 256.3 · 307 | **296** | 17.1% | same |

In-app counter-check (`logs/startup.jsonl`, `app_ready → renderer_loaded`, warm profile):
414–497 ms across runs — the same internal interval Session 10 reported as 488–517 ms
(dev) and 537–745 ms (after the CODE split). This run is therefore comparable with that
baseline, and slightly faster.

## The bottleneck, and why no change shipped

The first CODE open after startup costs ~920 ms, but **the same click after five seconds of
settling costs ~296 ms**, and a reopen with the chunk already evaluated costs ~324 ms. The
Monaco chunk alone can therefore account for at most ~30–170 ms of the first-open cost. The
rest is startup CPU/memory contention in the renderer: the first click lands while the shell
is still doing its initial work (environment ensure, settings, session restore, extension
scan, Git watcher).

An experiment was implemented and measured rather than assumed:

- **Change (temporary):** warm the lazy CODE chunk from a `requestIdleCallback` in the shell.
- **A/B on the same code, same fixture, five samples each**
  (`baseline-2026-10-29-prefetch-on.json` vs `baseline-2026-10-29-prefetch-off.json`):
  - B immediate: 941.6 ms vs 919.8 ms — no improvement (the click precedes any idle window).
  - B after 5 s: 268.5 ms vs 296 ms — 27.5 ms (9.3%) median improvement, and it pays for
    parsing a 7.67 MB bundle for every user who never opens CODE.
- **Decision:** reverted. A ~28 ms gain on the late path, with no effect on the immediate
  path and a real idle cost, does not meet the "smallest high-value change" bar. The measured
  finding (startup contention, not chunk parsing, dominates the first open) is recorded here
  for the follow-up in Milestone 26.

No other subsystem was optimized: the startup number has a 40.7% spread in the very first
run and 6–11% in later runs, so its composition is not separable with the current
instrumentation. Guessing there would be speculative.

## What would change the answer

- Renderer main-thread profiling during startup (named long tasks with attribution) to split
  the A metric; the in-app log only brackets `app_ready → renderer_loaded`.
- Reducing the Monaco bundle (selective `editor.api` + per-language contributions) would cut
  the 7.67 MB chunk, but it also drops bundled grammars for languages the capability matrix
  currently claims — a product decision, not a silent optimization.

## Reproduce

```
npm run build
node scripts/measure-baseline.mjs                       # A, B, B-late; writes docs/perf/*.json|md
SXCLAW_PERF_LABEL=my-change node scripts/measure-baseline.mjs
```

Numbers from different machines are not comparable; the harness records the CPU, OS, Node
and Electron versions in every result file for exactly that reason.
