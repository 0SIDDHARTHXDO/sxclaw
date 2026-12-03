# Milestones 27–31 — performance follow-up

Same harness, same machine, same scenarios as `docs/perf/findings-m22.md`. The point
of this file is only to answer: did the M27–M30 work (LSP features, Node debug bridge,
static preview, C# workflow) make startup or CODE readiness worse?

Environment (recorded in every JSON): Intel i5-7500, 23.4 GB, Windows 10 Pro 19045,
Node 24.20.0, Electron 44.1.1, `electron-vite build` output run through the unpacked
dev Electron binary, isolated `--user-data-dir`, `OPENASSIST_E2E=1`. Five recorded
samples + one discarded warm-up per condition.

## Bundle sizes

| Chunk | Before M27 | After M30 |
|---|---|---|
| Renderer entry | 2,037.37 kB | 2,040.05 kB (+2.7 kB: preview API surface + 6 locale strings) |
| CODE lazy chunk | 949.17 kB | 953.22 kB (+4.1 kB: LSP provider cancellation, F12 handler, preview action) |
| Monaco chunk | 7,666.97 kB | 7,666.97 kB (unchanged) |

## Samples

| Scenario | Pre-M27 (M26 run) | After M27–M30 run A | After M27–M30 run B |
|---|---|---|---|
| A cold — first surface | 913.1 · 932.8 · 933.3 · 940.3 · 952.7 (median **933.3**) | 1047.2 · 1051.4 · 1080 · 1208 · 1262.9 (**1080**) | 964.5 · 968.2 · 985.5 · 988.3 · 1015.3 (**985.5**) |
| A cold — click → shell | 161.5 · 162.7 · 189.8 · 190.5 · 212.5 (**189.8**) | 173.4 · 194.6 · 206.6 · 227.9 · 247.8 (**206.6**) | 169.6 · 172.2 · 173.2 · 176.6 · 180.5 (**173.2**) |
| A warm — first surface | 818.8 · 827.6 · 829.5 · 831.4 · 835.5 (**829.5**) | 896.4 · 909.7 · 912.3 · 932.5 · 1070.7 (**912.3**) | 878.6 · 891.2 · 969.2 · 986.9 · 1053 (**969.2**) |
| B first CODE open | 771.9 · 828 · 848.1 · 850.9 · 870.6 (**848.1**) | 842.3 · 957.8 · 964.7 · 1095.3 · 1136.5 (**964.7**) | 838.5 · 848.6 · 854 · 858.8 · 867.3 (**854**) |
| B reopen | 241.7 · 254.7 · 255 · 265.3 · 270.1 (**255**) | 249.4 · 255.7 · 265.3 · 281.5 · 302.6 (**265.3**) | 223.1 · 247.4 · 260.5 · 270.6 · 273 (**260.5**) |
| B late (5 s pause) | 269.8 · 273.3 · 276.2 · 280.7 · 298.4 (**276.2**) | 243.6 · 249 · 273.6 · 280.5 · 326.8 (**273.6**) | 269.8 · 272.9 · 274.3 · 291 · 308.8 (**274.3**) |

Raw files: `baseline-2026-10-29-m31-after-m27-30.json` and `baseline-2026-10-29-m31-repeat.json`
alongside the earlier runs.

## Honest reading

- **No startup code changed.** The only additions on that path are ~2.7 kB of
  locale/API surface in the entry chunk; the preview server is constructed but does
  not listen until used, and every new LSP/DAP path only runs after a session or an
  editor exists.
- **A cold and A warm moved up** in both post-change runs (A warm 830 → 912 → 969 ms;
  a +10–17% shift). The two post-change runs differ from each other by 6%, and the
  same harness has produced 933→1270 ms spreads on this box (see the first baseline).
  With the evidence available this **cannot be separated from machine drift**
  (the box had been building and running Electron suites for hours). It is recorded
  as an open question, **not** claimed as a regression and **not** dismissed as noise.
- **B first CODE open and reopen did not regress** (854/260 ms vs 848/255 ms), and the
  late-open path is unchanged (~274 ms).
- No optimisation is claimed in either direction.

## Follow-up (Milestone 32)

`docs/perf/findings-m32.md` answers this: an interleaved A/B against a build with the whole
M27–M30 startup-path delta removed shows no measurable code effect (48 ms median difference,
20–44 % spread, opposite signs across paired samples, byte-identical renderer bundles), while a
CPU control probe taken beside every sample varies ~15 % — the same order as the shift. The
A-warm movement was machine drift; attribution now shows the budget is Electron boot (~290 ms),
main init (~135 ms) and window load (~365 ms), none of which M27–M30 touched.

## What would settle the A question

Interleave the two builds (old/new) within one session, or measure with the app's
main-thread long-task attribution enabled so the startup interval can be split. Both
are instrumentation work, not guesses; until then the A-warm shift stays unexplained.
