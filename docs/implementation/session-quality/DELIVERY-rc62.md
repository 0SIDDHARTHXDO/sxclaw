# Multi-document extension editing — rc62

2026-11-16. Phase 1 remains active; this increment is not full IDE completion.

`workspace.applyEdit` now supports up to 16 already-open documents in one bounded request (4 MiB total captured/input text). Each document must have been read by the extension and still match its captured version and content. The existing workspace-edit grant is required. Main resolves every URI against the trusted workspace and refuses duplicate real paths, including Windows case aliases. The renderer rejects missing/closed/sensitive documents and validates every document/range before committing any changes.

Validation and commit run synchronously without awaiting between model writes. Edits use Monaco undo groups per document. If a later model commit throws, inverse operations restore earlier models within the existing group, preventing Undo from resurrecting the failed edits. Undo remains per document, not a workspace-wide undo action. No files are written to disk by applyEdit; existing save permission/conflict checks remain separate.

Closed-file, create/delete/rename, EOL operations, live document events/collection, active editor/selection and general third-party runtime compatibility remain open. Limits and supported APIs are explicitly reported; do not present this as complete VS Code compatibility.

Source regression: 123 passed across 19 extension/editor-store files. New cases cover stale later document (no earlier mutation), rollback on injected later commit failure, duplicate model rejection, a single batch carrying independent captured versions, and host permission denial. Build and real VSIX results recorded after completion.

Complete build/typecheck passed. Built Electron runtime suite: 3 passed. Actual VSIX requests a two-file batch with the second file closed (false, first unchanged), then opens both models and applies the batch (true); stale repeat returns false, both live texts change and neither disk file is written. Existing read/edit/undo/save/conflict/webview/multi-window checks also pass. Host permission regression rerun: 6 passed.

Exact packaged rc62: **6 passed, 0 failed/skipped**, 2.5 minutes, exit 0 (`rc62-batch.json/log/exit`). Includes marketplace installation/review, document batch/refusal/stale retry, prior editor/save/conflict flows, contributed sidebar, webviews and multi-window isolation.

Installer: `D:/NEWAP/release/manual-engineering-rc62/SXCLAW-0.1.0-rc.manual.62-x64-unsigned.exe`, 210989956 bytes; SHA-256 `9722C158CE587684DD702393E1B9B16E2E93A7448D2D5EA6025362EE19FFBFA2`. Packaging passed; unsigned local candidate, not published or installed over the user's current app.
