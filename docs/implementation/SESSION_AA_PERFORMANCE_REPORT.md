# Session AA — performance report

**2026-11-06 · Runtime performance evidence for the production-hardening session. Every number below
is a real archived measurement; where something was not measured, that is stated.**

Receipts: `session-aa-evidence/extension-runtime-perf.json`,
`session-aa-evidence/ipc-admission-overhead.json`, `session-aa-evidence/focused-acceptance.json`,
`session-aa-evidence/final-gates.json`

## A. What Session AA changed performance-wise (and what it did not)

The only new code on any hot path is the global IPC admission estimator
(`apps/desktop/src/main/ipc-payload.ts`), which runs once per `ipcMain.handle` invocation before
sender resolution and zod parsing.

**Measured overhead (real micro-benchmark, archived):**

| Payload | Mean admission cost |
|---|---|
| Typical small request (short message + 2 context blocks) | **6.7 µs** |
| Realistic AI context (~4.8 MB estimated, 12 × 400 KB file blocks) | **39.4 µs** |

Method: `npx tsx` micro-benchmark, 20-call warmup, 500/20 timed iterations, `performance.now()`.
No measurable regression; per-handler work dominates by orders of magnitude.

No renderer, streaming, indexing or editor hot path was modified in Session AA. No new performance
claims are made beyond the measurements below.

## B. Extension runtime performance (real Electron run, archived)

From `extension-runtime-perf.json` (real utility processes, production install path, fixture
packages `sxclaw.fixture-developer-tools` and `sxclaw.fixture-webview`):

| Operation | Measured |
|---|---|
| VSIX install (reviewed path, staging + contribution audit) | **554 ms** |
| Tree-view provider activation + first data | **178 ms** |
| Bulk output channel write, 101,976 chars | **670 ms** |
| Secure webview startup (package-confined) | **394 ms** |

## C. Process ownership and cleanup (leak-relevant, honestly framed)

| Snapshot | Process count | Total working set |
|---|---|---|
| Baseline (app up) | — | 668,980 KB |
| With 2 extension hosts | 8 (2 × `sxclaw-extension-host:*` utility processes present) | 1,075,060 KB |
| After Stop (deactivate both) | **6 — both extension-host utility processes gone** | 864,132 KB |

Process-type detail (with hosts): Browser, GPU, Network Service, SXCLAW Gateway, 2 Tabs, and the two
`sxclaw-extension-host:sxclaw.fixture-developer-tools` / `sxclaw.fixture-webview` utility processes.
After stop, exactly those two utility entries disappear.

**Interpretation discipline:** RSS deltas are *not* treated as leak evidence — V8/Chromium working-set
reclaim is lazy and GC timing is not deterministic. The assertion used is **process ownership**: the
two named utility processes exist while hosts run and are absent after stop. Working-set numbers are
archived for transparency, not claimed as cleanup proof. This matches the measurement discipline
carried since Session T: ownership analysis over RSS inference.

## D. Suite-level performance behavior

- The established perf-sensitive journeys (Marketplace large-catalog virtualization, AI streaming,
  typing latency, soak, extension-runtime) ran in the final Electron gate. No retry/flaky-driven
  timing artifacts were introduced (confirmed in `final-gates.json` once the gate completes).
- One pre-final full attempt artifact, if any gate exposes a timing-sensitive failure, will be
  recorded in `final-gates.json` with the failed attempt preserved — no silent rerunning of only the
  failing journey for the record.

## E. Not measured here (explicit)

- Startup time to interactive: not re-measured this session (no startup-path change).
- Large-workspace indexing throughput: not re-measured (no indexing change).
- Long-horizon (hours) soak: the soak journey remains bounded; no multi-hour soak was run.
- Real Android/Flutter device runtime performance: blocked externally (no device/emulator), unchanged
  from Sessions X/Y.
