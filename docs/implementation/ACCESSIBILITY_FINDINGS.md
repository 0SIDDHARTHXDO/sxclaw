# Accessibility findings — Session Q

**Scope:** automated and interaction-level evidence in the real Electron app. This is **not** a
formal WCAG 2.2 AA certification; no screen-reader vendor evaluation or third-party audit was run.

## Automated / executed checks

| Criterion | Surface | Method | Result |
|---|---|---|---|
| 1.4.3 Contrast (normal text) | topbar, active tab, tree row, status bar, trust state, task labels/output, bottom tab, Monaco | computed `getComputedStyle` foreground + effective ancestor background, WCAG relative luminance | **Pass** after dark `#8A8A8A`, light `#6E6E6E` |
| 1.4.10 Reflow / text scaling | topbar, editor, status, bottom tabs at 125%, 150%, 200% zoom, 1600×900 | `webContents.setZoomFactor`, `scrollWidth <= innerWidth + 1` | **Pass** for sampled regions |
| Forced colors | topbar, editor, status, trust, activity bar, active tab | `page.emulateMedia({forcedColors:'active'})` + role/state checks | **Pass** (regions remain, tab uses `aria-selected`) |
| Reduced motion | whole workbench | OS `prefers-reduced-motion` → `<html data-motion>` and back | **Pass** |
| 4.1.2 Name/role/value | tree, tabs, AI composer, command palette | DOM roles/names/aria assertions | **Pass** for sampled surfaces |
| 2.1.1 / 2.1.2 Keyboard | command palette, AI composer, shell dialog, AI hunk accept | real key events, focus assertions, Escape, Enter | **Pass** for sampled journeys |
| 2.4.3 / 2.4.11 Focus | shell-review dialog | initial focus, Escape, restoration to run control | **Pass** |
| 4.1.3 Status messages | shell/task/AI status surfaces | existing `role="status"`/`aria-live` surfaces remain | **Pass (structural)** |

## Defects corrected

| Defect | Evidence | Fix |
|---|---|---|
| Status text 3.96:1 and trust text 4.36:1 | computed contrast gate | dark tertiary `#7D7D7D → #8A8A8A`, light `#8C8C8C → #6E6E6E` |
| `data-motion` absent at startup | Session O E2E | initialize on module load and on subscription |
| Shell dialog left focus on the run button | Session O E2E | initial focus + Escape + focus restoration |

## Not tested / remaining manual work

- Full screen-reader pass (NVDA/VoiceOver/Narrator) across Explorer, extension tree, AI activity,
  hunk controls, debugger variables and Problems.
- WCAG 1.4.11 non-text contrast for focus rings, breakpoints, inline red/green markers and diff
  glyphs.
- 1.4.12 text spacing overrides.
- 200% scaling for every dialog, Marketplace, extension configuration and inline hunk controls
  (only the core workbench regions are sampled).
- High-contrast OS theme beyond the forced-colors emulation check.
- No claim of WCAG 2.2 AA compliance is made.
