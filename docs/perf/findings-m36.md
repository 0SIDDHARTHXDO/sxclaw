# Milestone 36 — the zod import-graph hypothesis, tested against the real source

## Outcome in one line

`docs/perf/findings-m33.md` proposed making the renderer's zod dependency lazy on the
assumption that the shared-contracts barrel drags in schema construction for values that
are really just helpers. The audit below shows the assumption does not hold: **the
renderer's most-used helper validates through zod by design (43 call sites), and the
schemas are constructed at module scope inside the modules that define the pure values
too.** Removing zod from the entry therefore requires either dropping runtime validation
or shipping a second, unvalidated implementation of the error mapper. Neither is
acceptable, so **no optimisation was shipped** and the hypothesis is recorded as refuted
rather than "not attempted".

## 36.1 The actual import graph (correcting M33)

M33 counted "30 runtime import sites". That count came from `import` lines and included
type-only imports. A parse of every `import { … } from '@openassist/shared-contracts'`
in `apps/renderer/src` (excluding tests), with `type` specifiers removed:

**17 files import 15 distinct runtime values.** One of them (`isSensitiveEnvKey`) lives
in a zod-free module (`env-secrets.ts`). The other fourteen come from modules that
import zod at their top level:

| Value | Defining module | Renderer files |
|---|---|---|
| `toSxError` | `errors.ts` | 7 |
| `SX_ERROR_CATALOG`, `isKnownSxErrorCode`, `BANNED_ERROR_PHRASES` | `errors.ts` | 4 |
| `defaultAppSettings` | `app-settings.ts` | 1 |
| `defaultCodeSettings` | `code-settings.ts` | 1 |
| `sumSessionUsage` | `code-usage.ts` | 1 |
| `ENV_PIN_TOOLS`, `envToolIdSchema` | `environment.ts` | 2 |
| `memoryItemsExportSchema` | `memory.ts` | 1 |
| `executionModeSchema`, `permissionModeSchema`, `MODE_CAPABILITIES`, `resolveExecutionMode` | `sentinel/modes` via `index.ts` | 4 |

The barrel (`index.ts`) re-exports every schema, so **any** import from it evaluates the
schema graph, regardless of which name is used.

## 36.2 Why the split cannot remove zod without weakening validation

- `toSxError` is the renderer's error mapper: 43 call sites. It returns
  `sxErrorSchema.parse(...)` on **every** branch — it validates the object it produces.
  A zod-free copy would be an unvalidated second implementation of the same contract;
  dropping the `parse` would remove a real check. Both are explicitly forbidden by the
  milestone ("Do not weaken validation or replace schemas with unsafe casts").
- The three schema uses that *could* become zod-free constants are trivial:
  `envToolIdSchema.safeParse` is a membership check, and `executionModeSchema.options`
  builds the `<select>` list. Replacing those saves **zero** zod bytes, because
  `toSxError` still imports the module graph.
- `memoryItemsExportSchema` parses a user-imported JSON file — genuine validation, and it
  lives in a panel that is reachable from the entry chunk.

## 36.3 The cost that remains, re-confirmed

`scripts/profile-entry.mjs` (M33, three runs): 57–62 ms of self time inside the entry
chunk, **82–85 % of it zod module construction**. The profile's per-module breakdown
(`zod/v4/core/util` 17–19 ms, `core/core` 14–17 ms, `core/schemas` 8–11 ms,
`classic/schemas` 5–8 ms) is construction, not validation calls — the app performs no
validation during startup, so this is the price of defining the schemas at import time.

That means the *only* safe lever is **lazy schema construction**, not lazy imports:
build each schema on first use. Every schema is currently `export const X = z.object({…})`
at module scope and consumed both in main-process IPC parsing and in the renderer, so the
change would touch the contract layer's public shape and every consumer, and it would
move the cost onto the first validation instead of removing it. That is a design change
with a real behavioural trade (first-error latency), not a mechanical split, and it is
not something to land at the end of a UI programme.

## 36.4 What was changed

Nothing in production for this milestone. The investigation produced:

- this audit (the corrected 17/15 figure and the module table above);
- the confirmation that the M33 "30 imports" number overstated the surface;
- a precise statement of the blocker, which is what the next attempt needs to design
  around (lazy construction, or an error mapper that returns a plain `SxError` and
  validates only at the IPC boundary where the data actually enters the process).

## 36.5 If a later milestone reopens this

The measurable target is unchanged: entry self time ~60 ms, of which ~50 ms is zod
construction. A valid experiment needs:

1. A schemas-on-first-use wrapper in `shared-contracts` with the same exported names
   (`sxErrorSchema` becomes a getter-backed instance) so no call site changes.
2. Proof that the first validation still validates (unit tests already cover the
   schemas' accept/reject behaviour; they must keep passing unchanged).
3. The M33 profile and the M22 startup baseline re-run with fresh labels, plus the CPU
   control probe, before and after — the same protocol used for every other performance
   claim in this repository.
