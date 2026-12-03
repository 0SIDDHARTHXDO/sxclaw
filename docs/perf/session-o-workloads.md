# Session O — measured workloads

**Date:** 2026-11-03. **Host:** Windows 10 x64, Node 24.20.0, Python 3.12.10/debugpy 1.8.22.
**Status:** bounded measurements from the real Electron build; **not** a universal performance
guarantee.

## Executed workload

`tests/e2e/performance.spec.ts` creates a 120-file source tree plus `build`/`slow` npm scripts and a
long-lived Node debug fixture, then measures the real product:

| Workload | Measurement |
|---|---|
| Project open (folder → ready IDE) | **412 ms** |
| Expand 120-file directory | **168 ms** |
| 8 real editor-model switches + crumb assertions | **4,576 ms total** |
| 3 managed task runs (node build) | **1,539 / 2,305 / 1,054 ms** |
| Start slow task → Stop → stopped | **552 ms** |
| Node debugger launch #1 | **620 ms** |
| Node debugger launch #2 | **12,144 ms** |
| Input latency after the workload | **864 ms** (includes Playwright click dispatch) |
| Main-process RSS before → after | **156.1 MB → 180.3 MB** (+24.2 MB) |
| Electron app processes before → after | **5 → 5** |
| Renderer JS heap after workload | **72.2 MB** |
| Task state after workload | 4 runs retained, **0 running** |

The second debugger launch is reported as observed, not hidden: the first session had just
disconnected and the second includes adapter teardown/relaunch under the same app. This run does not
establish whether it is a warm-up or a teardown race; it is recorded as an outlier for follow-up.

## Assertions (not just numbers)

- No task run remains `running`; the run list stays bounded (≤24).
- The renderer still accepts a click and typing after the workload (<5 s bound; measured 864 ms,
  which is dominated by Playwright's input dispatch).
- The process count does not grow across the workload on this host.
- Real screenshots and the Python attach/debug journeys separately cover functional rendering and
  process ownership.

## Not measured

- RSS/process-count series over 100 graph runs or 50 debug launches.
- Long soak, file-watcher counts, output-buffer growth series.
- Large extension-catalog search or typing-latency benchmark inside Monaco.
- Formal WCAG/visual-regression certification; the visual baseline is checksum-recorded, not a
  perceptual-diff gate.

These gaps are named so a green unit count is never presented as performance certification.
