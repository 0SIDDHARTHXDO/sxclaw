# Milestone 33 — reproducible baseline and startup attribution

Follows `findings-m32.md`, which established that the 829 → 969 ms warm-start drift was
environmental. This milestone answers the two questions it left open: **what is inside the
115 ms entry-chunk long task, and what is inside the ~100 ms post-mount long task** — and
whether either has a safe, measurable optimisation.

## 1. Baseline commit status

**Not committed. Authorization is required.** The tree has zero commits; `docs/baseline-inventory.md`
lists the proposed contents, the exclusions, and the exact command. That inventory also found
two hazards that were fixed before any commit could happen:

- a **private signing key at `outputs/catalog-multi/sxclaw-private.pem`** that the old ignore
  rules did not cover (a `git add -A` would have staged it) — now covered by `*.pem` and
  `outputs/`;
- the **1.2 GB `release-ship-2/` installer directory** and Playwright `test-results/` were not
  ignored.

Until that commit exists, no true "before" build exists for future comparisons — the same
limitation M32 had to report.

## 2. Files changed

| File | Change |
|---|---|
| `.gitignore` | Private keys anywhere, `release-ship-2/`, `test-results/`, `playwright-report/`, `outputs/`, local tool dirs, session scratch |
| `scripts/measure-baseline.mjs` | CPU control probe beside every sample (recorded per sample, summarised per condition), failed samples recorded with their probe, **no-overwrite guard** (a default label once replaced the M22 baseline files) |
| `scripts/analyze-bundle.config.ts` | New: Rollup `generateBundle` recorder for per-module emitted sizes (no new dependency) |
| `scripts/profile-entry.mjs` | New: CDP CPU profile of a renderer reload, mapped to source modules through the emitted source map |
| `apps/renderer/src/App.tsx` | Gated marks: `app-render`, `app-effects-complete`, `env-init-start`, `env-subscribed`, `env-load-done`, `env-ensure-done`, `settings-init-start`, `settings-requested`, `settings-received` |
| `docs/baseline-inventory.md` | New |
| `docs/perf/findings-m33.md`, `docs/perf/bundle-analysis-2026-10-29.json`, `docs/perf/cpu-profile-2026-10-29.json`, `docs/perf/baseline-2026-10-29-m33-with-control.{json,md}` | New evidence |

No production behaviour changed except the gated marks (no-ops unless
`OPENASSIST_STARTUP_TRACE=1`).

## 3. Current baseline, with a machine control

`scripts/measure-baseline.mjs`, 5 samples + 1 warm-up per condition, probe beside every sample:

| Scenario | Median | Spread | Probe median (range) |
|---|---|---|---|
| A cold — spawn → auth gate | **980.8 ms** | 5.3 % | 8.8 ms (8.7–9.0) |
| A warm | **897.6 ms** | 3.9 % | 8.9 ms (8.7–9.1) |
| B first CODE open | **881.0 ms** | 4.6 % | 8.8 ms (8.7–9.0) |
| B CODE open after 5 s | **280.2 ms** | 4.9 % | 8.7 ms (8.7–8.8) |

No failed samples. The probe is far tighter here (**~3 %**) than in the M32 session (15.6 %),
which is itself the point: the "shift" being argued about moved with the probe, and this run is
a stable window. Raw: `baseline-2026-10-29-m33-with-control.{json,md}`.

**Incident, reported rather than hidden:** the first run of this milestone used the harness's
default label, which collided with `baseline-2026-10-29-first.{json,md}` and overwrote the M22
"first" raw files. The medians from that run survive in `findings-m22.md`, `memory.txt` and the
M22 report; the raw JSON does not. The harness now refuses to overwrite an existing result
without `--force`, and the M33 run was renamed to a unique label.

## 4. Entry chunk — what is in it

`scripts/analyze-bundle.config.ts` records Rollup's own per-module rendered sizes.

Entry chunk `index-*.js`: **1,946,891 B**, 320 modules, Σ rendered 2,071 kB.

| Contributor | kB | Share |
|---|---|---|
| `app:renderer` (our components, stores, locales) | 959 | 46 % |
| `react-dom` | 561 | 27 % |
| `zod` | 246 | 12 % |
| `workspace:shared-contracts` | 184 | 9 % |
| `lucide-react` | 84 | 4 % |
| `react` | 20 | 1 % |
| `scheduler` | 11 | 0.5 % |
| `zustand` | 2 | 0.1 % |

Largest single modules: `react-dom-client.production.js` **553 kB**, `locales/hi.ts` **118 kB**,
`locales/en.ts` **118 kB**, `zod/v4/core/schemas.js` 69 kB, `ChatPane.tsx` 64 kB,
`EnvironmentPanel.tsx` 60 kB, `HomeSettingsPanels.tsx` 50 kB.

## 5. Entry chunk — what it COSTS

Bundle size is not execution cost, so the renderer was profiled directly: CDP `Profiler` at a
100 µs sampling interval over a `page.reload()` of the production build, with every sample
position mapped back through the emitted source map to the original module. Three runs:

| Run | Profiled window | Self time inside the entry chunk | zod share |
|---|---|---|---|
| 1 | 1779 ms | 62 ms | 53 ms (85 %) |
| 2 | 1731 ms | 61 ms | 50 ms (82 %) |
| 3 | 1741 ms | 57 ms | 47 ms (82 %) |

Per-module self time (run 3, ms): `zod/v4/core/util` 19.1, `zod/v4/core/core` 14.7,
`zod/v4/core/schemas` 8.4, `react-dom-client.production` 4.6, remainder < 2 each.

**Confirmed:** the executed cost inside the entry chunk is dominated by **zod's module-level
schema construction** (~82–85 %), not by React DOM (whose cost is render work, not module init)
and not by the 236 kB of locale data (which evaluates as plain object literals and never appears
in the profile).

**Inference, labelled:** the cold long task is 112–133 ms while the warm-reload profile accounts
for ~60 ms of execution; the remainder is parse/compile of the 1.94 MB chunk, which sampling
cannot attribute per module. Reload caches make the reload cheaper, so the ~60 ms is a lower
bound for a cold load.

## 6. Post-mount long task — attribution

Three traced launches, marks added in §2 (all times ms after the renderer time origin):

| Run | `auth-gate-interactive` | `app-render` | `app-effects-complete` | Second long task |
|---|---|---|---|---|
| 1 | 475.1 | **593.9** | 681.9 | **591.7 + 104** |
| 2 | 502.9 | **626.4** | 716.0 | **624.0 + 106** |
| 3 | 474.8 | **596.0** | 682.8 | **593.8 + 102** |

The long task **starts 2–3 ms before `app-render` and ends after `app-effects-complete`**: it is
the authenticated shell's first render, bracketed by its own marks rather than inferred from
overlap.

- **Confirmed:** the ~100 ms post-mount task is the shell render (App tree), not the settings or
  environment IPC. `env-init-start` at ~682 sits at the task's tail, and `env-load-done` /
  `settings-received` land at ~717, i.e. **after** the task has ended. Those two IPC round trips
  cost ~35 ms each, outside the long task.
- **Confirmed:** first long task (112–133 ms at 250–277 ms) is the entry chunk parsing and
  evaluating before any of our own mark runs (`trace-start` is at ~390 ms).
- **Resolved in M37** (`docs/perf/findings-m37.md`): that gap is 73–97 ms of Playwright
  click-dispatch latency plus 2.3 ms of app work. It was never an unattributed app phase.

## 7. Optimisation

**None shipped.** Two credible targets now exist with numbers, and both are too invasive to
change safely inside this milestone:

1. **zod (~50 ms of entry execution).** The renderer makes 30 runtime imports from the
   `@openassist/shared-contracts` barrel, so the whole zod schema graph is constructed at load.
   A fix means a zod-free barrel for the pure helpers plus moving the three schema consumers
   (`sdk-catalog`, `ChatPane` mode selects, `executionModeSchema`/`permissionModeSchema`) to
   lazy imports — an audit of 30 import sites with IPC-validation semantics at stake.
2. **Shell first render (~102–106 ms).** Splitting the authenticated shell is a structural
   refactor of the exact tree every E2E journey drives.

Neither is a "smallest high-value change", and neither can be validated without its own
before/after protocol. Per the milestone rule, production behaviour is unchanged.

Cheap alternatives were checked against the same profile and rejected on evidence: the 236 kB of
locale data does not appear in the executed profile at all, and `react-dom`'s 553 kB is parse
cost already covered by the chunk analysis.

## 8. Raw references

- `docs/perf/baseline-2026-10-29-m33-with-control.{json,md}` — startup medians + per-sample probe
- `docs/perf/bundle-analysis-2026-10-29.json` — per-module emitted bytes, per-package aggregation
- `docs/perf/cpu-profile-2026-10-29.json` — profiled source shares (three runs summarised in §5)
- `docs/perf/findings-m32.md` — the A/B that established the shift was environmental
- `docs/baseline-inventory.md` — commit payload proposal

## 9. Remaining limitations

- No commit yet, so the "before" side of any future comparison is still a derived variant.
- The reload profile cannot see first-load cost; parse/compile attribution per module is not
  available without a trace taken before the first script evaluates.
- The 118 ms gate→render gap is unmeasured.
- Only Windows has been exercised.

## 10. Next experiment

1. Commit the baseline (needs authorization) so future work has a real reference.
2. Implement the zod split behind its own before/after measurement: profile the entry chunk with
   the same tool, then the startup baseline with the probe. Target: entry self time ~60 → ~10 ms.
3. Mark the gate→render gap (onboarding/auth resolution) to close the last unattributed interval.
