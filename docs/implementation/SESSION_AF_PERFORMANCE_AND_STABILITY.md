# Session AF — Performance and stability certification

**2026-11-07 · All numbers are from real executed journeys on this machine (packaged rc5 and source
suite); no cross-machine comparisons and no invented targets.**

## Measured (packaged journeys, AF chain)

| Measurement | Result | Journey |
|---|---|---|
| Typing (per-key median/p95) | 7.3 / 14.9 ms | typing-benchmark + performance-instrumented |
| 30-tab switching (median/p95) | 6.5 / 7.2 ms | performance-instrumented |
| Typing during AI streaming (median/p95) | 11.7 / 18.7 ms | ai-typing-stream (30 tabs, stream verified active) |
| AI streaming throughput | 100 chunks / ~6.2 s | loopback fixture |
| File open (median/p95) | 11.9 / 146.4 ms | performance-instrumented |
| Marketplace 5,000-row search/pagination | 75/165/213 ms, virtualized | marketplace-scale |
| VSIX install / activation / webview | 161 / 182 / 582 ms | extension-runtime-perf |
| Process ownership after Stop | 8 → 6 (both extension hosts gone) | extension-runtime-perf |
| Soak-100 (mixed 100 cycles) | 5 processes constant; 0 running tasks; 0 live debug sessions; 24 retained runs | soak-100 |
| Soak (bounded task/debug/project cycles) | stops 192–222 ms; switches 28–41 ms | soak |

## Stability certification

- **Multi-window isolation** — concurrent tasks, independent debuggers, no cross-window state (packaged journeys).
- **Crash recovery** — real renderer crash auto-reloads (product-log evidence); hard-kill relaunch restores workspace/tabs/bytes (new in AE, re-run in AF chain).
- **Graceful shutdown** — owned task/adapter/host cleanup journeys; shutdown handshake with unsaved-change guard.
- **No unresolved P0 leak claim** — bounded soak only; RSS reported as observation, ownership as assertion. Multi-hour soak remains a documented open item.

## Known measurement limits

- Fresh-profile startup includes first-run hydration; not a cold-OS or clean-machine number.
- The verification machine's timings are not transferable to other hardware.
- One AF attempt-1 transient (U-PRESET real-MSVC build failed once under full-chain load; standalone
  4/4 + clean chain green) — evidence retained; see `final-af-attempt1/attempt1-record.md`.
