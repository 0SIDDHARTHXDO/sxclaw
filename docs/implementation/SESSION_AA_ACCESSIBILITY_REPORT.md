# Session AA — accessibility report

**2026-11-06 · What is actually verified, at what depth, with no exaggeration.**

Focused receipt: `session-aa-evidence/focused-acceptance.json` · Full-suite receipt:
`session-aa-evidence/final-gates.json`

## A. Verified in the focused accessibility run — 5/5 passed

Real Electron journeys against the production workbench (`tests/e2e/accessibility.spec.ts`):

| # | Journey | What it actually asserts |
|---|---|---|
| 1 | Command palette, AI composer focus and reduced-motion mode work without a mouse | keyboard-only open/Escape/dismiss of the palette, focus restoration to the trigger, AI composer focus handling, reduced-motion mode honored |
| 2 | Computed workbench text and focus indicators meet WCAG contrast ratios | computed styles read from live surfaces; text and focus-indicator contrast checked against WCAG thresholds, not eyeballed |
| 3 | 125%, 150% and 200% text scaling keep the workbench usable without horizontal overflow | three scaling levels applied; layout remains usable, no horizontal overflow |
| 4 | Forced-colors mode keeps essential workbench controls visible and non-color state | forced-colors emulation; essential controls remain visible and state is not color-only |
| 5 | Core surfaces expose roles, accessible names and selected state | semantic roles, accessible names and selection state asserted on core workbench surfaces |

All five passed in the Session AA focused run (2026-11-06, archived receipt above).

## B. Session AA changes and accessibility impact

The three Session AA changes touch main-process admission, extension-host lifecycle pinning and AI
stream shutdown — none renders UI. No visual or interaction change was made, therefore:

- No visual baseline was expected to change (visual comparator result recorded in `final-gates.json`).
- Existing graphite styling, focus behavior and reduced-motion paths are byte-for-byte unchanged in
  the renderer.

This is the honest statement: Session AA *preserved* the verified accessibility state; it did not
advance it.

## C. Known depth limits (not claimed)

- **No screen-reader end-to-end journey.** NVDA/JAWS/VoiceOver interaction is not automated here;
  roles/names/selected-state assertions are structural proxies for screen-reader usability, not proof
  of it.
- **Contrast coverage is surface-scoped**, not exhaustive: computed checks cover the workbench's core
  surfaces, not every panel/dialog state combination.
- **Scaling tested to 200%**, per the existing journeys; higher zoom levels and OS-level DPI
  interactions beyond that are untested.
- **No assistive-tech-specific keyboard map audit** beyond the palette/composer journeys (e.g.,
  full editor command sweep).

## D. Regression protection

These five journeys run inside the final Electron gate each session, so any future renderer change
that breaks palette keyboard flow, contrast, scaling, forced-colors or semantic structure fails the
gate rather than passing silently.
