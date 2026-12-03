# IDE and extension compatibility audit

Updated 2026-11-28. The extension table describes the original SXCLAW editor. Windows rc86 adds a bundled VSCodium workspace for standard runtime extensions. Microsoft Python and Code Runner passed a packaged Python project workflow there. [rc86 workbench details](DELIVERY-rc86.md)

AI editor updates through rc84: pre-request file baselines prevent concurrent edits from being overwritten; stale context/workspace changes are refused. Streaming activity resets silence deadlines, with a ten-minute total bound. Editor output budgets are explicit and truncated responses cannot become patches. Deterministic apply/test/undo checks pass; see `DELIVERY-rc84.md` for the separate live-provider outcome and installed receipt.

## Extensions

| Extension feature | Current behavior |
| --- | --- |
| VSIX / Open VSX discovery | Supported installation/review workflows; Microsoft Marketplace is not the configured registry |
| Language configuration, snippets, TextMate grammars, themes | Supported declarative contributions |
| Selected commands, tree views, configuration, keybindings, output, prompts, status items, webview views | Supported subset; runtime packages explicitly opt into SXCLAW Tier 1 and require permission grants |
| Multi-file runtime packages | rc70: relative CommonJS/JSON files, directory main/index, singleton caching, cycles and package-local filename/dirname. Bounded to the installed package; no ambient npm or Node resolver |
| Arbitrary existing VS Code JavaScript/Node packages | Not supported; packages with a main entry are refused unless they opt into the supported runtime |
| Extension API languages.*, debug.*, tasks.*, arbitrary Node dependencies | Not implemented by the extension host; built-in LSP/DAP/task support is a separate system |
| workspace.applyEdit | rc62: up to 16 already-open documents, separate workspace-edit grant, captured version/text checks, full batch validation and rollback, per-document undo; closed-file/resource/EOL operations and workspace-wide undo unsupported |
| Workspace family separation | VSIX marketplace, containers, commands, keybindings and declarative activation belong to the general editor workspace. Android/Flutter and C/C++/.NET primary projects exclude them, including persisted show overrides. Android tooling requires a detected Android/Flutter project. This supersedes the earlier mobile-extension preference. |

Evidence: apps/desktop/src/main/extension-service.ts capabilityReport, extension-package-modules.ts confined reader, extension-sandbox.ts scoped require, extension-service.test.ts refusal and lifecycle checks. Native IDE functionality does not imply that third-party extensions implementing the same function can execute.

The official VS Code API covers a substantially wider surface: https://code.visualstudio.com/api/extension-capabilities/overview . Full general compatibility requires a broader host/runtime architecture and qualification against real extension packages; it cannot be achieved by changing a badge or permitting unimplemented APIs.

## Phase 1 extension increment

Position, Range, Selection, TextEdit, EndOfLine and text-only WorkspaceEdit descriptions are exposed in the extension sandbox. rc59 adds document reads including unsaved Monaco buffers. rc60–62 add permission-controlled edits/save and bounded multi-open-document edits with rollback. rc63 adds stable observed documents and open/change/save/close events; rc64–65 add read-only primary-editor selection and active-editor events with stable editor references and duplicate-selection suppression. Changes/selections are coalesced; selection setters, secondary split-editor focus, automatic discovery of all documents and untitled/resource operations remain unsupported. The three-phase programme is tracked in ../IDE-THREE-PHASES.md.

## Workspace families

rc71 repairs existing developer workflows: focused-editor save/Run, split auto-save/selection/breakpoint/close behavior, file-navigation ordering and static-preview URL/lifecycle handling. These repairs do not expand the extension API or native/mobile workload compatibility below. Exact acceptance is recorded in DELIVERY-rc71.md.

rc72 preserves edits during conflict resolution/formatting, sends live unsaved AI file context, and synchronizes secondary/background models with language servers. rc73 adds secondary-pane Format/Lint controls and formatting shortcut; lint results are revision/request/workspace guarded and cleared on editing/closing. Packaged editor acceptance and bounded 30-tab responsiveness measurements are recorded in DELIVERY-rc73.md. These updates do not provide universal extension APIs or full native/mobile designers.

- General coding: left explorer/activity rail, central editor, terminal/tasks and extension tools.
- C++/.NET: new Desktop layout places the project explorer on the right, with central editor and Build panel below. Existing project hierarchy, CMake/.NET controls and debug surfaces remain the functional implementation. The layout is saved per workspace and can be selected from Layouts.
- Android: dedicated Android panel and Build layout with module/device/SDK controls; general VSIX surfaces are excluded from this workspace family.
- Flutter: dedicated debug/device and Build layout with project/target controls; general VSIX surfaces are excluded from this workspace family.

These are SXCLAW workspaces with familiar arrangements, not embedded Visual Studio or Android Studio. WinForms/WPF designers, every Visual Studio workload, Android Studio Compose/XML visual designers and the complete VS Code extension API are not implemented by these layout changes.

## Release qualification

rc74 repairs AI review request/workspace ownership, concurrent patch decisions, dirty-buffer Undo refusal, rollback/retry after a failed multi-file Undo, persisted-workspace path resolution and Changes modal layering/Escape. Qualified local-provider, real npm-task, extension and preview workflows are recorded in [DELIVERY-rc74.md](DELIVERY-rc74.md). The scripted provider proves integration, not live-model coding quality or competitive autonomy.

Real native/.NET debugger and physical/emulated mobile deployment qualification depends on available adapters, SDKs and devices. Signing and clean-machine qualification remain outside the passed test receipts. See each DELIVERY report for exact-candidate results. Do not label these gaps completed without implementation and executable evidence.

rc75 addresses a measured main-process bottleneck when opening this app's own monorepo: environment fingerprinting now inspects each visited directory once instead of probing every possible manifest name separately. Existing traversal bounds, generated-directory exclusions and symlink exclusions remain enforced; adding a nested manifest is still observed immediately. This improves the implementation without implying a general large-repository performance guarantee. Exact before/after qualification is recorded in [DELIVERY-rc75.md](DELIVERY-rc75.md).

rc76–79 repair motion preference persistence/CSS resolution/shared scheduler and activity glyph wiring, workspace-scoped HTML designer operations, reasoning-model verification budgets and long-history composer layout. Packaged motion and five HTML designer workflows passed on the documented intermediate candidates. Numes DeepSeek generation verification passed, but two production coding actions timed out before returning a proposal; this does not qualify autonomous live coding. Fresh and isolated Android AVD runs still failed with guest ANRs/startup timeouts. See DELIVERY-rc76.md, DELIVERY-rc77.md, DELIVERY-rc78.md and the final rc79 receipts for exact tested scope. Native designers and arbitrary VSIX APIs remain unimplemented.

rc80 also fixes destroyed-WebContents access during native-window detach. Final motion/layout/disposal acceptance and installed-profile verification are documented in [DELIVERY-rc80.md](DELIVERY-rc80.md).

