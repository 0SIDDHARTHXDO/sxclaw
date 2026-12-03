# Session K — final report (2026-11-02)

> Historical Session K report. Session L later added inline Monaco previews, staged extension
> update/rollback and a bounded `.vscode/settings.json` reader; see `SESSION_L_FINAL_REPORT.md`.

## Verdict

**Session K — Partially Complete.**

P0 (neutral premium workbench + non-intrusive AI) is implemented and verified. P1's real extension
catalog and consent-gated staged **install** flow are implemented and verified; the existing
Extensions-panel **update** path is not yet staged. P3 has a real initial contextual-action slice.
P2 extension authentication/secrets, P4 `.vscode` configuration compatibility and full P5
certification were **not** implemented. Nothing was committed, pushed, signed, released or
deployed, and no dependencies were installed.

## Completed and verified

### P0 — professional neutral workbench

- Replaced the navy/purple shell identity with graphite/charcoal semantic surfaces across the shell,
  Aperture tokens, Monaco, terminal, trust bar, icon rail, sidebars, panels, dialogs and webview
  containers.
- Added persisted `dark | light | system` theme preference; `system` follows the real media query
  live. Light mode no longer leaves a dark chat pane, trust bar, rail or right panel.
- Kept semantic diagnostics/state colours and real syntax hues (dark keyword `#5B9BF0`, string
  `#4FB3A8`; light `#2F5D8C`, `#3E6B58`) so neutral chrome does not erase tokenization.
- `tests/e2e/professional-workbench.spec.ts` reads computed colours from the rendered Code and Agent
  shells in dark, light and live system modes, and captures screenshots.

### P0 — AI proposals never take over the editor

- Removed the `openPanel()` call that opened Changes as soon as a proposal arrived. The proposal
  path refreshes the pending badge only.
- A collapsed AI dock shows a compact non-modal floating card with the real context disclosure,
  progress, answer/proposal summary and explicit Review Changes/Reject actions.
- The active tab, editor-group count, cursor/Ln-Col, Monaco scroll positions, selection and dock
  state remain unchanged. Changes opens only through an explicit user action.
- Approval still uses the existing per-file/base-hash/dirty-buffer/traversal/symlink protections.
- Evidence: the new P0 journey in `tests/e2e/ai-coding.spec.ts`; the previously failing multi-file
  restart and dirty-buffer journeys now explicitly open review and pass.

### P1 — real Open VSX-compatible marketplace

- Paged search with `offset/limit/category/sortBy`, real `total`/`hasMore`, bounded and deduplicated
  results; virtualized result rows; real registry icons and metadata.
- Detail view with real name/version/description/downloads/rating/last-updated/categories/source,
  bounded origin-confined README/changelog/license, and raw HTML/scripts stripped before Markdown
  rendering. Publisher verification is stated as unavailable; checksum is labelled byte consistency,
  not publisher authenticity.
- Installation review stages and extracts the real archive, audits the manifest and shows declared
  permissions, tier, contributions, unsupported entries and compatibility **before any package is
  installed**. Confirm consumes a random, single-use, 10-minute, sender-bound review token (capped
  at three) and runs the existing atomic installer. Unsupported manifests are refused during review.
- Evidence: `tests/e2e/extension-marketplace.spec.ts` against a real loopback registry and a real
  VSIX, plus `extension-service.test.ts`; screenshots of detail, review and installed states.
- **Gap:** updating an already installed extension still uses the existing Extensions-panel
  `extensions.update` action, which downloads and atomically installs without the staged review.
  Update consent, version pinning and rollback are not implemented.

### P3 — contextual language/project actions (initial slice)

- Project menu derives Build, Tests, Run and Debug, Android and Designer from the real adaptive
  workspace profile.
- Verified a real Node build writing `dist/marker.txt` through BuildScheduler, real test discovery
  with start-or-refusal, and routing into the real Debug panel.
- C#/C++/Android/Flutter execution remains toolchain-blocked; the menu does not invent launches.

## Not implemented (explicit continuation)

1. **P2 extension runtime authentication and state.** No `authentication.getSession/removeSession`,
   provider registration, PKCE, system-browser/deep-link callback, extension-scoped secrets or
   `globalState`/`workspaceState`. No fake login surface was added.
2. **P4 `.vscode` compatibility.** No `settings.json`, `tasks.json`, `launch.json` or recommendations
   mapping. `.editorconfig` remains the supported configuration format.
3. **P5 certification.** No WCAG/visual-regression certification; no large-catalog, live
   open-vsx.org, image-bandwidth or typing-latency-under-streaming measurement.
4. **Marketplace update/trust depth.** No staged update review, package signature chain, publisher
   authentication, install rollback or version pinning.
5. **Language workspace depth.** C#/C++/Android/Flutter execution remains blocked by the absent
   toolchains; M10, VAVD-M5 and Flutter M12 remain incomplete.

## Real defects found and fixed during verification

- **React #185 / renderer blank on restart:** `CodeMarketplace` selected
  `state.state?.installed ?? []`, returning a fresh array while extension state loaded and giving
  `useSyncExternalStore` a changed snapshot on every check. Both selectors now use a stable
  module-level empty array; the same pattern in `SavedRunConfigDialog` was fixed.
- **Test seam, not product:** the dirty-buffer journey looked up the proposal card after opening
  Changes, but the floating card is intentionally hidden while the overlay is visible. Helpers now
  capture the patch id before opening review.
- **Monochrome syntax regression:** the first neutral Monaco pass made keywords indistinguishable
  from identifiers; the unchanged TextMate journey caught it. Chrome stayed neutral and semantic
  syntax hues were restored.
- **Multi-window journey:** still assumed auto-open; updated to explicitly open review after
  checking the originating window owns the proposal. No assertion was deleted or weakened.

## Final gates (this tree)

| Gate | Command | Result |
|---|---|---|
| Typecheck | `npm run typecheck` | **exit 0** |
| Unit/integration | `npm test` | **413 files / 5,057 passed + 6 skipped**, exit 0 |
| Build | `npm run build` | **exit 0** — main **2,285.01 kB**, entry **2,301.09 kB**, Code workspace **1,331.39 kB**, preload **562.38 kB**, Monaco 7,666.97 kB, lazy onig 630.92 kB |
| Redaction | `npm run redaction-gate` | **OK** — 108 files (35,429,832 bytes), 4/4 canaries |
| Calibration | `npm run calibration` | exit 0 — **INSUFFICIENT-EVIDENCE** (19/60 corpus; precision/recall 1.000; false-completion 0.00%; gates not earned) |
| E2E | `npx playwright test --reporter=line` | **122 passed + 6 skipped (15.1m), CLEAN COMPLETE RUN**, exit 0 |
| Docs structure | `npm run prd:coverage` | **OK** — 115 section groups, 30 backlog areas (structural only; not feature acceptance) |

The first complete Session K run was 120 passed / 2 failed / 6 skipped. Both failures were fixed at
root cause (the React #185 selector and the multi-window test's obsolete auto-open assumption,
plus the syntax-colour regression), and the final complete run was clean. Six unit and six E2E skips
are the pre-existing real .NET/C/C++/Android/VAVD/Flutter journeys; they are not acceptance evidence.

## Screenshots

- `.utim_tmp/shots/session-k/01-ai-before-proposal.png`
- `.utim_tmp/shots/session-k/02-ai-proposal-nonintrusive.png`
- `.utim_tmp/shots/session-k/03-ai-review-closed.png`
- `.utim_tmp/shots/session-k/04-workbench-dark-1366.png`
- `.utim_tmp/shots/session-k/04b-agent-shell-dark-1366.png`
- `.utim_tmp/shots/session-k/05-workbench-light-1366.png`
- `.utim_tmp/shots/session-k/05b-agent-shell-light-1366.png`
- `.utim_tmp/shots/session-k/06-marketplace-detail.png`
- `.utim_tmp/shots/session-k/06b-install-review.png`
- `.utim_tmp/shots/session-k/07-marketplace-installed.png`
- `.utim_tmp/shots/session-k/08-project-actions.png`

## Recommended next work

1. P2 extension authentication/state under a fresh threat model: provider registration, PKCE,
   loopback or registered deep-link callback, OS-backed extension-scoped secrets, a local IdP
   fixture, and explicit deny/cancel/expiry/refresh tests.
2. P4 schema-aware `.vscode` settings/tasks/launch compatibility with trust-gated execution.
3. P5 WCAG/contrast and visual-regression certification plus catalog-scale and typing-latency
   measurements.
4. Staged marketplace update review, then signature chain, rollback and version pinning.

Do not describe Session K as complete until the staged update flow, P2, P4 and the P5 certification
work land.
