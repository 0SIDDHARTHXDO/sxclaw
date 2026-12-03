# Observed extension document lifecycle — rc63

2026-11-16. Phase 1 engineering increment, not full IDE completion.

Extensions now retain a stable document object when repeatedly opening the same URI. Explicitly opened documents appear in workspace.textDocuments (up to 32) and expose open/change/save/close events. Existing held objects update their text, version, language and dirty state when renderer events arrive; close marks isClosed and removes the document from the collection. Older version updates are ignored. Saves use the held object's current version/text rather than its initial snapshot.

Renderer content changes are coalesced over 60ms and sent through schema-validated per-window IPC. Main serializes events, rechecks trusted workspace ownership and realpath confinement, then sends them only to running workspace-read hosts in that workspace. Sandbox only updates documents that extension explicitly opened. Content-change events currently describe a full-text replacement, not incremental per-keystroke changes; reason is unspecified. Sensitive paths and text above 1 MiB are omitted. Automatic discovery of all editor documents, active editor/selection and untitled documents remain unsupported. Versioned applyEdit still requires a fresh explicit read; lifecycle events do not silently refresh its edit baseline.

Source extension/save/restore regression: 124 passed (19 files). New actual-sandbox test verifies identity, collection, text changes, stale-event rejection, save and close. Typecheck/build and real VSIX acceptance recorded below after completion.

Real-app validation found two issues before delivery. First, the new capability explanation exceeded the 300-character response contract and blocked VSIX installation; shortened the explanation and added an installedExtensionSchema regression assertion (22 service tests pass). Second, the last-tab editor-disposal path skipped model cleanup and the close event; moved cleanup into that path and retained the close/reopen acceptance check. Initial failed runs remain in `.local/lifecycle-e2e.log` and `.local/lifecycle-e2e-fixed.log`.

Save events are emitted by successful store save operations, not inferred from a dirty flag clearing (which can also mean reload/discard). Host event tests cover trusted owner routing and refusal for another workspace, untrusted state and path traversal.

Corrected complete build/typecheck passed. Built Electron runtime suite: **3 passed**, 56.4s. Real VSIX holds one document while the user types/saves/closes its last tab, verifies updated text/dirty/save/closed state without reopening it, then reopens the file and continues the existing multi-file edit/save/conflict workflow. Existing webviews and multi-window isolation also pass. Final source regression remains 124 passed; schema-focused service suite 22 passed (overlapping).

Exact rc63 packaged candidate: **6 passed, 0 failed/skipped**, 1.9 minutes, exit 0 (`rc63-lifecycle.json/log/exit`). Includes marketplace/install review, held-object lifecycle/last-tab close/reopen, edits/save/conflict, webview, contributed sidebar and multi-window isolation.

Installer: `D:/NEWAP/release/manual-engineering-rc63/SXCLAW-0.1.0-rc.manual.63-x64-unsigned.exe`, 210994526 bytes. SHA-256: `9B9D9A41D1EDBD8347CCF4C4429BEFEFCACB5E196DAAB550664F7F8A59A3D794`. Packaging passed; unsigned local candidate, not published or installed over the user's app.
