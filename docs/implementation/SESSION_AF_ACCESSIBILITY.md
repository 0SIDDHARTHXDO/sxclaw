# Session AF — Accessibility certification

**2026-11-07 · Scope: automated accessibility journeys executed against the packaged rc5 executable.
This is NOT a WCAG certification or screen-reader audit — see honesty section.**

## Verified (5/5 journeys, packaged suite)

| Area | What is asserted |
|---|---|
| Keyboard navigation | command palette open/navigate/Escape, AI composer focus, mouse-free operation |
| Focus | focus restoration after palette/dialog dismissal; no modal traps |
| Reduced motion | reduced-motion preference honored across workbench animations |
| Contrast | computed WCAG contrast ratios on workbench text and focus indicators (not eyeballed) |
| Scaling | 125%, 150%, 200% text scaling without horizontal overflow |
| Forced colors | forced-colors mode keeps essential controls visible and non-color state |
| Semantics | core surfaces expose roles, accessible names and selected state |
| **Inline AI proposals (non-color)** | red/green hunks carry structural markers — removed-line elements and inserted zones are distinct DOM structures, so approval state does not rely on color alone |

## Explicitly NOT certified

- Screen-reader end-to-end journeys (NVDA/JAWS/VoiceOver) — not performed.
- Full WCAG 2.x conformance — no certification claim.
- Every panel/dialog state combination for contrast — surface-scoped checks only.
- Non-text contrast and text-spacing criteria beyond the existing journeys.
- Keyboard coverage of every editor command (palette + core flows verified).

## UI consistency

The graphite/near-black workbench, compact developer density and accurate syntax colors are
preserved unchanged across the certification chains (visual comparator 23/23 with zero baseline
approvals — no styling changed in AD/AE/AF).
