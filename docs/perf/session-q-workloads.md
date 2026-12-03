# Session Q — editor, catalog, AI-streaming and 100-cycle evidence

**Date:** 2026-11-03. **Host:** Windows 10 x64, Node 24.20.0. Host-specific; not universal targets.

## 1. Monaco with 30 open models

Definitions:

- **Per-key product latency** — actual keydown to the first painted view-line containing the
  cumulative marker, measured inside the renderer. No Playwright actionability in the sample.
- **Batch duration** — the full `keyboard.type` call; includes harness dispatch and is reported
  separately, never as per-key latency.

| Workload | Result |
|---|---|
| Warm tab switch, 30 models (10 samples) | median **7.5 ms**, p95 **28.7 ms** |
| Cold file open (8 samples) | median **10.9 ms**, p95 173.2 ms (IPC read + model creation) |
| Per-key render, 30 models (6 samples) | median **7.9 ms**, p95 **12.5 ms**, max 12.5 ms |
| Cold first batch (4 chars) | product **323 ms**; harness 330 ms (includes first-input warm-up) |
| Warmed batch (4 chars) | product **137.1 ms**, harness 171 ms |
| Per-key render while AI streams (30 tabs, 5 samples) | median **16.2 ms**, p95 **21.5 ms**, stream still active |
| Single-file, 80 lines (Session P) | product **69.9 ms** for a 4-char cold batch |

The Session P “30-tab 487 ms” was a batch number, not a per-key latency. Per-key product latency is
well under the batch duration; the warmed batch still carries Playwright dispatch overhead.

A real defect was found by the 100-cycle soak: closing the **last** tab unmounted the editor surface,
but `editorRef` kept the detached instance, so the next file opened into an empty canvas. The editor
is now disposed and re-created when the last tab closes; `soak-100.spec.ts` proves 100 mixed cycles
finish with a live editor.

## 2. 5,000-record Marketplace fixture

`tests/e2e/marketplace-scale.spec.ts`, deterministic loopback registry (not live inventory):

| Measurement | Result |
|---|---|
| First result paint | 107 ms |
| Initial DOM rows | **12** of 5,000 |
| Search for one record | 113 ms; 1 result, 1 row |
| Load more | 86 ms; DOM still **12** rows |
| Scroll | 235 ms |
| Main RSS / processes | **159.6 MB** / 5 |

Virtualization keeps the DOM bounded; no stale/duplicate results were observed. Icons are loaded
per visible row only. This is a scale fixture, not a claim about Open VSX inventory.

## 3. 100-cycle soak

`tests/e2e/soak-100.spec.ts`: 30 task cycles (10 build, 10 slow start/stop, 10 Python process tasks),
20 editor-model open/close, 20 project switches, 10 debugger launch/disconnect, 10 AI session
create/delete, 10 edit+save cycles.

| Checkpoint | Cycle | RSS | Electron processes |
|---|---|---|---|
| start | 0 | 160.8 MB | 5 |
| after tasks | 15 | 172.5 MB | 5 |
| after switches | 70 | 181.6 MB | 5 |
| after debugger | 80 | 185.0 MB | 5 |
| final | 100 | 187.1 MB | 5 |

Final task runs retained 24 (bound), **0 running**; **0 live DAP sessions**. RSS rose ~26 MB over
100 cycles; process count stayed constant and no orphaned task/debugger was observed. The growth is
recorded, not classified as a leak. Extension-host/webview and preview-server repeats are not in this
schedule and remain a named soak gap.

## 4. Debugger

The Session P fix remains: launches without a possible stop return promptly (562–563 ms in Session P;
the Q soak completes 10 launch/disconnect cycles without the 12 s wait).

## Reproduce

```bash
npx playwright test tests/e2e/performance-instrumented.spec.ts
npx playwright test tests/e2e/typing-benchmark.spec.ts
npx playwright test tests/e2e/ai-typing-stream.spec.ts
npx playwright test tests/e2e/marketplace-scale.spec.ts
npx playwright test tests/e2e/soak-100.spec.ts
npx playwright test tests/e2e/soak.spec.ts
```

Artifacts: `session-p-performance.json`, `session-p-typing.json`, `session-q-ai-typing.json`,
`session-q-marketplace.json`, `session-q-soak-100.json`, `session-p-soak.json`.
