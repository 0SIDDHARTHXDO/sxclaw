# Motion catalog

## Wired surface registry (204 surfaces)

`apps/renderer/src/motion/surfaces.ts` is the single source of truth for every **wired** animation: 204 entries in the ten request categories — startup 20, navigation 20, editor 30, agent 26, terminal 15, chat 20, micro 26, files 16, settings 15, ambient 16. Each entry binds one real renderer selector (verified against component source by `scripts/audit-motion-targets.mjs` — zero unverified targets) to a trigger, duration, easing, kind (keyframe/transition) and a declared reduced-motion behavior. `motion-suite.css` implements every entry, tagged with the marker `/* ms-<category-name> */`; `surfaces.test.ts` enforces the 1:1 registry↔CSS contract, the 90–4000ms duration bounds (hover/press/focus ≤ 200ms, ≤ 300ms when spring-eased) and the gating rule that every `animation:` rule lives inside `html:not([data-motion="reduced"])`.

Mechanics shared by all surfaces:
- Only transform/opacity/filter/box-shadow keyframe; transitions may additionally shift paint-only colors. No width/height/layout animation anywhere.
- State selectors fire on real attribute flips (`data-streaming`, `data-active`, `data-state`, `data-collapsed`, `data-switching`, `data-visible`, `aria-current`, `data-tone`, `data-workspace-kind`, `[open]`); mount surfaces animate element insertion; destination-state transitions implement directional expand/collapse pairs.
- Elements with multiple surfaces (`.app-shell`, `.code-boot`, `.code-project-file-row`, `.activity-atmosphere*`, `.code-copy`, `.message-actions`) combine their markers on one rule or use per-property composition so no cascade rule silently cancels another.
- Editor text, terminal scrollback and streaming tokens are never keyframe targets; Monaco internals are addressed only by their public runtime classes (`.suggest-widget.visible`, `.find-widget.visible`, `.editor-hover`, `.markdown-hover`, `.folding`, `.monaco-minimap`).
- Reduced motion (`html[data-motion="reduced"]`, set by `useMotionMode`) disables every suite animation/transition and forces full opacity on streaming/running indicators so status remains readable without motion.

## 96-preset atmosphere catalog

96 reusable named presets = 12 semantic families × 8 bounded variants. This is a **catalog**, not 96 concurrent or individually wired effects.

Families: menu, selection, panel, dialog, message, context, plan, tool, code, test, completion, ambient.
Variants: soft, rise, slide, settle, pulse, trace, bloom, quiet.

`motionPreset(family,index)` resolves a deterministic descriptor. `ActivityAtmosphere` uses one boundary layer during real Chat/IDE activity and one short accent every 90 seconds, only while active and visible. It has no pointer/focus side effects and no content blur. Reduced motion is static; lowEffects disables animation; visibility changes remove the interval. Existing select/menu entrance/exit transitions use the shared design tokens independently.

Acceptance: no global screen flashes; no animation claims about nonexistent work; inactive surfaces have no ambient interval. Optional consumers should use a single descriptor per event, not start one timer per preset.

## Verification receipts

- `apps/renderer/src/motion/` — 7 test files, 52 tests PASS (registry counts per category, uniqueness + validator, marker 1:1 with CSS, reduced gating, duration table).
- `node scripts/audit-motion-targets.mjs` — parses all 204 `surface(...)` entries, cross-checks every class/aria/data token against renderer source: 0 unverified.
- Full `npm run typecheck` and `npm run check` receipts recorded in `docs/implementation/manual-engineering/CHECKPOINT.md`.
- 60fps frame-timing on specific hardware is NOT claimed; the suite is GPU-friendly by construction (transform/opacity/filter only, no layout animation) but visual smoothness on real hardware remains user-observed.

