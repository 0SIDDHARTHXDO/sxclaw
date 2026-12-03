# Milestone 32 — startup performance investigation

**Question.** Between the M26 baseline and the M27–30 work, the warm first-surface median
moved 829.5 → 912.3 → 969.2 ms (two post-change runs). Was that caused by the code, by the
machine, or by the measurement?

**Answer.** There is no reproducible evidence that the M27–30 code caused it. An interleaved
A/B against a build with the entire M27–M30 startup-path delta removed shows a 48 ms median
difference with 20–44 % spread and the opposite sign in 4 of 12 paired samples; the two builds
share a **byte-identical renderer entry** (same sha256). Independent attribution shows the
startup budget is spent in phases the milestone work never touched: Electron boot (303 ms),
pre-existing main-process initialisation (136 ms, mostly SQLite open 70 ms and memory init
39 ms), and window load (≈365 ms, containing one 115 ms entry-chunk evaluation long task).
The larger signal — the whole session running 130–200 ms slower than earlier sessions for
**both** builds — is machine drift.

## 1. What could and could not be reconstructed

| Item | Status |
|---|---|
| Pre-M27 source (M26 tree) | **Unavailable.** `master` has zero commits, no stashes, no tags; the worktree is entirely untracked. |
| Pre-M27 build output | **Unavailable.** `out/` is overwritten by each build; it was last rebuilt by M31. |
| `release/`, `release-ship/`, `release-ship-2/`, `release-verify/` | Present, dated 2026-10-27/28 — sessions 4–5. Several milestones (task queue, extensions, LSP, debug, preview) are missing from them, so they are **not** the M26 baseline and were not used as one. |

Because the original build is gone, the comparison below uses a **derived variant**, and it is
labelled as such everywhere: the current tree with the M27–M30 *startup-path* delta removed,
built from the same `node_modules`, same Electron binary, same config.

| | Root | Renderer entry | Entry bytes | sha256 (16) | Main bundle | Preload |
|---|---|---|---|---|---|---|
| A (current) | repo | `index-BF98WHBq.js` | 2,042,135 | `0f968c29dbdc9e12` | 1,678,844 B | 449,113 B |
| B (variant) | temp copy | `index-BF98WHBq.js` | 2,042,135 | `0f968c29dbdc9e12` | 1,667,738 B (−11,106) | 448,028 B (−1,085) |

What the variant removes, precisely: the `PreviewService` construction and the preview IPC
handlers / window helper in main, and the `preview` block in the preload. Nothing else differs.
**The renderer bundles are byte-identical**, so the variant isolates main/preload code only.

Not removed (and therefore *inside* both builds): the LSP provider registration (lazy CODE
chunk, not loaded at startup), the Node inspector adapter class (main bundle, a class
definition), the C# template/task code (only runs on demand), and the startup tracer itself.

## 2. Protocol

- Harness: `scripts/measure-startup-ab.mjs` (new). Balanced ABBA order: sample *i* even runs
  A→B, odd runs B→A, so no build is measured only in one part of the session.
- One discarded warm-up per build; isolated `--user-data-dir` per run; `OPENASSIST_E2E=1`;
  identical Electron binary (`node_modules/electron/dist/electron.exe`).
- Boundaries unchanged from M22: t0 = immediately before `electron.launch()`; t1 = the auth
  gate's "Continue offline" is actionable; second interval = that click → `.app-shell` visible.
- A fixed CPU probe (PBKDF2-SHA256, 20k iterations) runs beside every sample as the machine
  control. It is identical work in every run and both builds.
- Raw data: `startup-ab-2026-10-29-code-vs-variant.{json,md}` (12 samples/build, trace off),
  `startup-ab-2026-10-29-traced-attribution-2.{json,md}` (6 samples/build, trace on).

## 3. Results

### 3.1 Interleaved A/B, 12 samples per build (trace off)

| Build | Samples (ms) | Median | Min–max | Spread |
|---|---|---|---|---|
| A current | 975.5 · 1181.4 · 1128.9 · 1077.6 · 1194.1 · 1141.8 · 1063.8 · 1059.2 · 1020.1 · 1040.5 · 1014 · 1024.4 | **1061.5** | 975.5–1194.1 | 20.6 % |
| B variant | 994.7 · 972.6 · 1028.7 · 1056.9 · 1054.9 · 1416.6 · 1109.4 · 1200.2 · 974.4 · 995.6 · 998.3 · 988.8 | **1013.5** | 972.6–1416.6 | 43.8 % |

- Difference of medians: **48 ms (A − B)**.
- Paired medians (same pair, seconds apart, so drift cancels): **+28 ms**, B faster in
  8 of 12 pairs.
- CPU probe during the same runs: 8.5–9.9 ms, spread 15.6 %.

An 11 KB difference in the main bundle has no mechanism to cost 28–48 ms, and the paired signs
disagree across samples. **Conclusion: no measurable code effect.** The 48 ms is not claimed as
a regression, and the 28 ms is not claimed as an improvement.

### 3.2 The level shift is environmental

Every run in this session is 130–200 ms above the M31 numbers, for **both** builds:

| Session | A cold median | A warm median | CPU probe |
|---|---|---|---|
| M26 run | 933.3 | 829.5 | not measured |
| M31 run A | 1080 | 912.3 | not measured |
| M31 run B | 985.5 | 969.2 | not measured |
| **M32 (this)** | — | **1013.5 / 1061.5** | 8.5–9.9 ms |

The CPU control confirms the machine itself is variable at the ~15 % level, which is the same
order as the shifts being debated. Without a control taken at the time, a shift of that size
cannot be attributed to a build.

### 3.3 Attribution (build A, 6 traced runs, medians)

| Phase | Median | Range |
|---|---|---|
| Process spawn → `app_ready` (Electron boot) | **289.5 ms** | 287–298 |
| `app_ready` → `window_creating` (main init) | **135 ms** | 132–691 (one stall) |
| `window_creating` → `renderer_loaded` (window + renderer load) | **365 ms** | 350–376 |
| `renderer_loaded` → `window_ready_to_show` | **0.5 ms** | 0–71 |
| `app_ready` → `window_ready_to_show` | **505 ms** | 485–1128 |
| End-to-end (spawn → auth gate actionable) | **961.8 ms** | 928.9–1540 |

Main-process init, split from one real `startup.jsonl`:

| Step | ms |
|---|---|
| spawn → app_ready | 303 |
| → `database_opened` (open + migrations) | **70** |
| → `secure_storage_initialized` | 1 |
| → `memory_initialized` | **39** |
| → `skills_seeded` | 7 |
| → supabase / auth / telegram / gateway / ipc | 4 / 1 / 2 / 3 / 8 |
| → `window_creating` | 1 |
| `window_creating` → `renderer_loaded` | ≈365 |

Renderer internals (ms after the renderer's own time origin, median of 6):

| Mark | Median |
|---|---|
| module eval begins (`trace-start`) | 347.8 |
| React `render()` called | 349.0 |
| first frame | 349.9 |
| auth splash | 355.4 |
| second frame | 415.1 |
| **auth gate interactive** | **427.0** |

Long tasks: two per run — **≈110 ms at ≈240 ms** (entry chunk parse/eval, before any app
module runs) and **≈100 ms at ≈515 ms** (post-mount work: settings/environment/activity
initialisation). No other long task ≥50 ms appears in the traced window.

### 3.4 Composition of a ~960 ms startup

1. **≈300 ms — Electron process boot.** Before `app_ready`; no application code involved.
2. **≈136 ms — main init.** Dominated by SQLite open/migrations (70 ms) and memory (39 ms).
3. **≈365 ms — window creation and renderer load.** Contains a 115 ms long task that is the
   2.04 MB entry chunk's evaluation, plus ~240 ms of HTML/CSS/chunk fetch and parse.
4. **≈70 ms — auth gate.** The gate renders a splash at 355 ms and becomes interactive at
   427 ms, i.e. the auth-status IPC plus one more render.
5. The small remainder is harness observation latency (Playwright's poll interval).

**None of these phases contains M27–M30 code**, except a constructor call and IPC registration
inside (2) — which the A/B shows is not measurable.

## 4. Confirmed causes vs hypotheses

**Confirmed**
- The measured level shift affects both builds and is accompanied by a 15 % swing in an
  independent CPU probe → environmental, not code.
- The renderer bundle is byte-identical between the two builds; the only delta is 11 KB of
  main/preload preview code with no measurable cost.
- Startup is dominated by Electron boot (≈300 ms), pre-existing main init (≈136 ms) and window
  load (≈365 ms); the IDE features added in M27–M30 are not on that path.

**Hypotheses (not established)**
- The 100 ms post-mount long task is probably settings/environment/activity initialisation at
  App mount; the long-task attribution available in this build (`self`, no container) cannot
  name it. Deferring it is *plausible* but unproven, and would change when environment state
  appears — not done.
- The 115 ms entry-chunk evaluation is presumably dominated by a few large modules; bundle
  attribution (per-module cost) has not been done, so no split was attempted.

## 5. Optimisation

**None implemented.** No cause with a credible mechanism was established for the shift, and the
two credible targets (entry-chunk evaluation, post-mount initialisation) are pre-existing
behaviour whose cost is not yet attributed to a specific module. Per the milestone rule, the
production behaviour is unchanged.

## 6. Instrumentation (added, and its cost)

- `apps/renderer/src/startup-trace.ts` — renderer marks + `PerformanceObserver` long tasks,
  **gated by `OPENASSIST_STARTUP_TRACE=1`** (read once in the preload; the renderer cannot
  enable it). Reports once, 2 s after load, then disconnects. Off: a single boolean read and
  no-op function calls.
- Main: `perf:renderer-timeline` handler (zod-validated, logged through the redacted startup
  channel), and `uptimeMs` on `app_ready` so spawn → app_ready is derivable without a shared
  clock. A mislabeled `window_created` mark added during the work was removed after it proved
  redundant with the existing `window_creating`/`ready-to-show` pair.
- Overhead: with the flag unset, nothing runs. With it set, 7 array pushes and one observer for
  2 s. Traced and untraced runs come from different sessions (961.8 vs 1061.5 ms) and were not
  compared as if identical; no overhead is claimed beyond "below the noise floor".

## 7. Remaining uncertainty and the next experiment

1. **Interleave against a genuinely old build.** The M26 build no longer exists. The next
   session should first `git init/add/commit` (with the user's authorization) so future
   baselines are reconstructible — this milestone could not do that because committing is
   forbidden.
2. **Attribute the two long tasks.** Vite/Rollup module-size reporting for the entry chunk, and
   explicit `performance.mark` calls around environment/settings/activity initialisation in
   `App.tsx`. That turns both hypotheses into either a target or a dismissal.
3. **Control the control.** Export the CPU probe's series into the same report as the M22
   harness so future comparisons always carry an environment reading taken at the same moment.
