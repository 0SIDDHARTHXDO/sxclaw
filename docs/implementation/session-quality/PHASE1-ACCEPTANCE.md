# Phase 1 acceptance ledger

Scope owner: user's three-phase request, 2026-11-15. Status: IN PROGRESS. Passing the baseline below does not complete all VS Code features.

| Workstream | Current executable evidence | Remaining qualification / implementation |
| --- | --- | --- |
| Extension editor coordinates | Position, Range, Selection, TextEdit and EndOfLine; source + VM tests; packaged fixture command | Broader runtime compatibility and editor mutation APIs |
| Extension editor documents | rc59 unsaved Monaco reads; rc63 stable observed documents and events | Untitled documents; closed initial snapshots currently plaintext/version 1 |
| Extension editor edits | rc62 bounded multi-open-document applyEdit with separate grant, original version/text checks, batch validation/rollback and per-document undo; real VSIX journey | Closed-file/resource/EOL operations, workspace-wide undo |
| Extension document save | rc61 separate workspace-save grant; rc63 live document save through editor hash-conflict path; real save/conflict journey and save-race regression | Untitled documents, broader multi-file transaction/save semantics |
| Observed document lifecycle | rc63 stable observed document objects, collection, change/save/close events; actual typing/save/last-tab close/reopen journey | Automatic discovery of every editor document, untitled documents; changes are coalesced full-text replacements |
| Active editor and selection | rc64 read-only primary activeTextEditor, directional/multiple selections, active/selection events; sandbox and real VSIX tests | Selection setters, secondary split focus, reveal/showTextDocument and decorations; coalesced events have unspecified kind |
| Extension host | VSIX installation, opt-in runtime commands/views/output/prompts/webviews, isolation | Arbitrary third-party VS Code API/Node extensions, module dependencies, language/debug/task extension APIs |
| Java | Actual JDK/JDI compilation, breakpoint, stack/locals, stepping tests | Complete editor-side Java project matrix and advanced refactor/tooling coverage |
| TypeScript | Actual language server diagnostics, hover, definition, references and outline | Exhaustive framework and language-tool option matrix |
| Python | Project environment service tests; packaged debugger journey | All environment/package-management and formatter combinations |
| HTML/CSS | Actual language-service tests; packaged static preview | Framework dev-server previews and full design tooling inventory |
| AI coding | Provider-protocol fixture, context, streaming, file/hunk review, reject/apply, stale/dirty isolation | This is not a quality evaluation of every external model/provider |
| Files/Git/terminal/tasks | Existing baseline journeys and rc51 full receipt | Refresh option-level inventory against user A-to-Z scope |
| UX | rc52–54 graphite/layout/keyboard/responsive work | Entire feature inventory and complete general-editor UX review |

The TextEdit type describes edits. rc60 applies a bounded single-open-document subset through Monaco; rc61 adds separately granted snapshot save through the editor's existing hash-conflict path. The existing AI patch/rename systems have their own application paths and protections.

API semantics checked against the official reference: https://code.visualstudio.com/api/references/vscode-api . Compatibility must be qualified per API and real package, not inferred from similar appearance.

Historical rc55 run: rc55-phase1.json/log/exit: 25 passed / 1 failed / 0 skipped, exit 1. Multi-window activation exceeded 6 seconds. Same-binary isolated rerun passed 1/1, exit 0; subsequent startup/deadlock corrections are recorded below. Source receipts: phase1-text-types.log (25), phase1-extension-regression.log (68), phase1-language-services.log (8). Counts overlap; do not sum them as distinct tests. Latest candidate receipts are in DELIVERY-rc64.md.

## Subsequent increments

rc56: ready-handshake startup deadline separated from activation; fifth-host eviction deadlock fixed; Extensions narrow-panel overflow/readability corrected. Source extension regression 73 passed; browser 3 passed; packaged extension regression 5 passed. rc55 failed-batch evidence remains historical, not erased.

rc57: text-only WorkspaceEdit container implemented; 74 extension source tests pass. Packaged runtime qualification 3 passed, 0 failed/skipped, exit 0 on rc57. Editor-side application/undo/live documents still open.
