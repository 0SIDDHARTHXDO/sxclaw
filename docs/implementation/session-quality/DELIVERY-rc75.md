# rc75 — large-workspace environment scanning and AI recovery

Date: 2026-11-27. Current Windows candidate; the selected qualification is complete. This is not a declaration of universal IDE or coding-agent parity.

## Implemented

Includes the workspace-scoped AI review, serialized decisions, dirty-buffer Undo refusal, atomic multi-file recovery, persisted workspace paths and accessible Changes modal described in [rc74](DELIVERY-rc74.md).

Opening the actual app checkout exposed a separate main-process bottleneck. The rc74 CPU profile repeatedly sampled `GitService` → child environment composition → environment fingerprinting → project-root collection → synchronous manifest existence checks. Moving test output outside the checkout did not remove the stall.

The collector now reads directory entries once per visited folder and recognizes manifest filenames from those entries. Previously it probed every possible manifest filename separately in each folder. The existing traversal bounds, symlink exclusions and generated-directory exclusions remain; no stale time-based cache was introduced. Nested manifest additions remain visible on the next analysis.

## Verification

- Environment regression: **58/58 passed**, four files, 7.66s (`.local/rc75-environment-unit.log`). Includes a resource regression adding 200 unrelated folders without multiplying missing-file probes, followed by a newly added nested manifest that must be detected immediately.
- AI review/recovery regression on the unchanged rc74 implementation: **68/68 passed**, five files, 14.52s (`.local/rc74-unit-final.log`). Includes real filesystem/SQLite tests, injected partial Undo failure and rollback/retry, unsaved buffers, concurrent decisions and cross-workspace races.
- Full typecheck, build, verified Electron runtime preparation, packaged runtime smoke and unsigned NSIS package passed (`.local/rc75-package.log`, exit 0).
- First rc75 monorepo run reached a responsive, trusted workspace, then failed the fixture's assumption that trust-bar approval opens dependency review. Screenshot and state capture confirmed no dialog and a completed trust dismissal. The fixture now explicitly clicks Project setup before declining dependency installation. That failed attempt is retained in [rc75-monorepo/report.json](rc75-monorepo/report.json); it is not a passed typecheck.
- Corrected real monorepo: **1/1 passed**, zero skips/retries, **308.98s** total ([report](rc75-monorepo-qualified/report.json)). Opened `D:/NEWAP`, reviewed trust/setup, edited no source, opened the root manifest and ran the actual root `npm run typecheck` through the IDE Tasks panel. The task itself completed in **175.7s**, including the final `@openassist/gateway` workspace. [Visually inspected passing screenshot](rc75-monorepo-qualified/results/monorepo-qualification-rea-9fd9a-ts-full-workspace-typecheck/monorepo-typecheck-passed.png). This qualifies that workflow; it is not a latency target or a statistically controlled performance comparison. Read-only diagnostic capture and main-process profile are preserved in the same evidence directory.
- Final packaged acceptance: **10/10 passed**, zero failures/skips/retries, **362.54s** ([report](rc75-acceptance.json)). Covers real provider streaming/Stop; selective hunk application; multi-file decisions persisting across restart; dirty-buffer refusal/project isolation; three-file checkout refactor and recovery; supported VSIX filesystem/tree/output/Quick Pick/Input Box; isolated webview resources/messages; actual Vite build preview; and static CSS/JS preview with folder confinement and port lifecycle. Together with the monorepo run, **11 distinct packaged journeys passed on this exact candidate**.
- Checkout journey passed in 39.68s, with all 13 project assertions green after approval and full recovery verified afterward. [Visually inspected final-build screenshot](rc75-acceptance-results/ai-coding-checkout-refacto-3c8f8-o-refusal-and-full-recovery/checkout-tests-passed.png).

The checkout journey uses a scripted local HTTP/SSE provider, real reviewed file changes, real npm execution and 13 project assertions. It covers modification, creation and deletion; failures before approval; passing tests after approval; dirty-buffer Undo refusal; and restored failures after complete Undo. This tests integration and recovery, not a live model's ability to solve an unfamiliar task.

## Candidate

- Installer: `release/manual-engineering-rc75-final/SXCLAW-0.1.0-rc.manual.75-x64-unsigned.exe`.
- Size: **211,201,250 bytes**.
- SHA-256: `CB2B4FCB8714B35119BF86E90501DA220329E222F03CC9BA027F36D5141A9E42`.
- [Artifact receipt](rc75-artifact.json) was regenerated after all tests: installer hash unchanged; packaged main, extension host and all 108 non-map renderer files match the compiled output. Final process inventory found no SXCLAW, task-job owner, selected Playwright run or fixture-owned Node processes. Unrelated pre-existing Node processes were not terminated.

## Competitive readiness and remaining scope

The application has functioning, tested parts of a coding workbench. These results do not establish replacement-level parity with Codex, Claude Code, VS Code, Visual Studio or Android Studio. Universal VSIX/Node/API compatibility and all extension login flows, native visual designers and every workload, all languages/devices, live-model autonomous coding quality, signed clean-machine installation and broad performance/reliability qualification remain unproven or unimplemented. Android guest ANR/preview stability remains unresolved in [rc73 diagnostics](DELIVERY-rc73.md). See the [compatibility inventory](IDE-COMPATIBILITY.md) for the supported extension subset and workspace families.
