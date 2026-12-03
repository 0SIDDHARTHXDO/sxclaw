# Milestone 37 — the gate→render interval, attributed

## The interval is the test harness, not the app

M33 reported ~118 ms between the auth gate becoming interactive and the shell's first
render, with no marks inside it. Two marks close that gap: a capture-phase
`pointerdown` mark in the startup tracer (and `keydown`, for the same reason).

Three traced launches (renderer time origin, ms):

| Run | `auth-gate-interactive` | `first-pointerdown` | `app-render` | Long task |
|---|---|---|---|---|
| 1 | 435.9 | 508.6 | 510.9 | 103 ms @ 507.5 |
| 2 | 429.0 | 525.9 | 527.2 | 102 ms @ 525.0 |

- **`auth-gate-interactive` → `first-pointerdown` is 73–97 ms with no app work and no long
  task in it.** That is Playwright's click dispatch latency (actionability checks plus
  input delivery), not a product phase.
- **`first-pointerdown` → `app-render` is 2.3 ms.** The application's own work between the
  user's click and the authenticated shell starting to render is negligible.
- The ~100 ms long task begins ~1 ms *before* the pointerdown mark: it is the task that
  dispatches the click and then mounts the shell, which is why M33's boundary (starts just
  before `app-render`, ends after `app-effects-complete`) still describes it correctly —
  now with the input event as its real start.

**Correction to M33:** the interval it could not attribute is harness latency. No
production change is implied, and none was made for this.

## What was fixed instead — a real minimum-size layout defect

At the 1104×700 window minimum, measuring the DOM showed `.app-shell` at 1104 px inside a
1088 px content area: the shell's own `min-width: 1104px` was 16 px wider than the window
can provide, so the Stop control and a status toggle rendered 4 px outside the viewport.
The window already enforces its own minimum, so the shell's redundant floor was lowered to
1024 px. After the change the shell measures 1088 = innerWidth and **zero controls are
clipped**.

A second defect appeared in the same check: at that height the centred empty state was
taller than the space between the header and the floating composer, so the starter cards
painted underneath the composer. A `max-height: 780px` rule lets the empty state scroll
from the top with room reserved for the composer. Both were found by measuring boxes and
reading screenshots, not by eye alone.

## Validation performed (M37.2)

- `tests/e2e/workspaces.spec.ts` — workspace ownership, moved controls, keyboard toggle.
- `tests/e2e/checkpoint-review.spec.ts` — roving right-panel tabs (updated to the five-tab
  strip) and the run-ledger review flow.
- `tests/ui/screens.spec.ts` — mounted response surface (markdown, table, code block, tool
  row separation).
- Existing editor/lint/LSP/debug/build/preview journeys run in the M38 battery below.
- Minimum-size layout checked by measurement (`clipped: []` after the fix) and screenshot.

## Addendum (second pass) — the resize check is now automated

`tests/e2e/workspaces.spec.ts` gained "the layout stays coherent at the minimum window
size": it resizes the real window to 1104×700, measures that the shell fits the content
area (no body scroll, no button outside the viewport), then enters Computer, Code and
Agent at that size. The manual measurement that found the two defects is now a gate.
