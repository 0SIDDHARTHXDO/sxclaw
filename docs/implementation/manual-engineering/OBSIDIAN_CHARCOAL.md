# OBSIDIAN CHARCOAL — final colour integration

## Scope

This is a presentation-only pass. Existing layouts, component handlers, navigation, permissions, providers, data and editor syntax semantics remain in place. The Windows installer is unsigned and local-only. Existing installed SXCLAW and older candidate artifacts are not replaced.

## Colour authority

`apps/renderer/src/styles/tokens.css` is the shared colour source. Existing `--ink-*`, `--volt-*`, `--surface-*`, `--bg-*`, `--text-*`, `--accent-*` and operational-state names remain compatible aliases. The dark values implement the requested OBSIDIAN palette. Light mode uses contrast-safe paper/ink equivalents with the same semantic roles.

Earlier scoped palettes in `styles/premium.css`, `styles/neutral-workbench.css`, `styles.css` and `primitives/select-menu.css` overrode the new root values. These overrides have been removed or converted to shared tokens. This matters: checking only a root variable or searching the bundle for a hex string did not prove the final component used that colour.

- Shell, sidebar, inspector, composer and cards inherit the active theme.
- Select/Menu portals now inherit light/dark theme instead of forcing dark colours inside the light shell.
- Command palette and floating controls use elevated/shared selection tokens.
- Primary actions use soft indigo; destructive surfaces use red; informational callouts use blue rather than success green.
- Operational status/trust labels use secondary text for readable small text. The requested muted colour remains available for nonessential metadata.
- Checkbox marks and toggle thumbs use on-accent text so they remain distinct on the light-indigo active fill.
- Increased-contrast states derive from the same semantic palette rather than the previous blue ramp.
- Monaco chrome, suggestion/hover backgrounds and diagnostics follow OBSIDIAN; existing syntax highlighting remains. Terminal canvas/background/cursor/selection use matching dark chrome, preserving ANSI output semantics and light theme.

## Verification

The new `tests/e2e/obsidian-theme.spec.ts` checks **computed colours on the actual application**, not only fixture CSS. It exercises shell, sidebar, inspector, primary action, composer, open portal listbox, global Installer dialog, Monaco background and open editor command palette in both themes, and samples text contrast. It is included in the packaged suite.

The UI fixture visual test now checks both dark and light portal colours. Screen tests wait for DOM readiness and retain their original mounted-control assertions instead of depending on unrelated subresource load completion.

### Receipts available before final package acceptance

- `obsidian-final-check.log`: full `npm run check` exit 0; 6,290 unit tests passed / 20 skipped; all workspace typechecks, build, redaction and calibration pass.
- `obsidian-rendered-3.log`: actual-app colour/contrast test passed on source build.
- `obsidian-final-gui-3.log`: 13 GUI tests passed on a fresh test server. Earlier server/navigation timeouts remain in the previous logs, not erased or counted as passes.
- `rc33-gate.log`: preserved failed candidate acceptance. Found real small-text contrast failures in status/trust chrome (4.09/4.40 against 4.5), corrected by using the secondary text token. Also recorded a project-switcher interaction timeout; no cause is asserted without further evidence.
- `candidate-build-rc34/commands.json`: final production-build and package-win both exit 0.
- `rc34-gate.log`: 6/6 focused packaged theme/accessibility tests pass.
- `rc34-full.log`: first full packaged pass attempt recorded 87 passed / 2 failed / 11 skipped. The failures were a Windows EBUSY temp-profile deletion and an obsolete marketplace hover assertion expecting #262626 instead of the new secondary surface #202328. The test-owned profile cleanup now has bounded retries (exhaustion still fails); the explicit palette expectation was updated. No application source changed after the rc34 build for these two fixes.
- `rc34-rerun.log`: both affected specs pass, 7/7, on the identical rc34 executable.
- **Environment prerequisites resolved (rc40):** the user explicitly authorized machine-level installs. Installed on this machine: VS 2022 Build Tools with the MSVC x64 workload (winget, log `msvc-install.log`), CMake 4.4.4 and Ninja 1.12.1 (`cmake-install.log`/`ninja-install.log`), and debugpy 1.8.22 for Python (`debugpy-install.log`). This unblocked all eleven previously-skipped journeys.
- `rc35-acceptance.log`: first run with the prerequisites present — 95 passed / 5 failed. All five were first-run issues of newly-enabled journeys plus palette expectations: two stale colour assertions (marketplace hover, theme map), the toolchain journey missing the Runtimes tab click, the AI-build journey asserting a pre-configure target name, and the pinned-preset journey asserting an application state that the improved refusal no longer produces. Fixed as test-expectation updates plus one real product fix (below). No application regression was involved.
- **Product fix found by the newly-enabled journeys:** trusting a workspace whose dependency plan cannot be auto-resolved raised the setup disclosure again after every dismissal — the defer IPC re-staged the plan and its review event re-opened the dialog before the session receipt was consulted, nag-looping forever. Fix: the session receipt is written synchronously at dismissal (before the defer IPC), and every auto-reopen path (staged-review push, trust-changed, forced re-check) now honours it. Explicit "Review install plan" requests still open it.
- `rc40-acceptance.log` / `rc40-final.json`: **the definitive full packaged acceptance on this exact rc40 binary — 100 passed / 0 failed / 0 skipped (20.6 m), zero unexpected, zero flaky.** Every previously-skipped journey ran for real: the AI→MSVC-build→CTest cycle, real preset configure/build/run/test with compiler-refusal semantics, toolchain-selection validation against the real 19.44 compiler, and the two Python/debugpy journeys. The stale-proposal test passes with the readiness fix (it waits for the original review to settle before mutating disk; its apply-time stale-file refusal, "changed on disk" issue and unchanged-bytes assertions are intact).

Final packaged acceptance is complete: `rc40-acceptance.log` / `rc40-final.json` — **100 passed / 0 failed / 0 skipped** on this exact rc40 binary. Note: the earlier OBSIDIAN indigo primary was superseded mid-stream by the Cursor/Windsurf neutral directive — `--primary` is now neutral `#CCCCCC` (dark) / `#3A3A3A` (light), enforced by `identity-guard.test.ts` which scans renderer sources for the retired blue/indigo literals and asserts the accent token is near-neutral. Passing automated tests is not a guarantee of zero defects on every PC.

## rc42 continuity (2026-11-13)

The neutral identity is unchanged and the retired Meetings section's CSS left with it. rc42 adds the **Motion Atelier** (`styles/motion-atelier.css` + `motion/atelier-catalog.ts` + `motion/ActivityGlyph.tsx`): 146 hand-built motion-graphic keyframes in 12 scenes, 1,314 concrete variant classes, and multi-part animated activity glyphs (brain/magnifier/page/pen/flask/shield/seal/laurel) that ride the real AI activity stream in the chat transcript, the AI dock and the IDE agent panel. Every colour in the atelier reads the shared tokens (`--agent`, `--green`, `--border`, …) — no new hexes, no blue accents; the retired-Meetings classes are gone. `identity-guard.test.ts`, the packaged rendered-theme test and the new `layout-overflow.spec.ts` (English + Hindi, no horizontal overflow) all guard the rc42 bundle.
