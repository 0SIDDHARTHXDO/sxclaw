# Phase 1 text-edit container — rc57

Engineering increment, not phase completion.

- Added text-only WorkspaceEdit descriptions to the opt-in extension sandbox: insert, replace, delete, set, get, has, entries and size. URI value identifies resources; returned edit arrays do not expose internal list storage. Replacing/removing one resource preserves other resources. Invalid entry types are rejected.
- Exposed exact supported capability as WorkspaceEdit (text descriptions only). workspace.applyEdit, file-resource operations, notebooks, metadata edits and live TextDocument/TextEditor integration remain unsupported.
- Updated the actual VSIX fixture to create and inspect a WorkspaceEdit without writing a file.
- Source extension regression: 74 passed; TypeScript node check passed. Includes direct multi-file list semantics and sandbox interoperability.
- Complete typecheck/build and installer packaging: exit 0.
- Exact-candidate packaged runtime verification: **3 passed, 0 failed/skipped/flaky**, exit 0, 46.2 seconds (`rc57-runtime.json`, `.log`, `.exit`). Includes the real VSIX WorkspaceEdit command, existing file reads/output/prompts, webview resources/messages and multi-window isolation.

Installer: `D:/NEWAP/release/manual-engineering-rc57/SXCLAW-0.1.0-rc.manual.57-x64-unsigned.exe`
Bytes: 210987774
SHA-256: `3A382C02E1A70FE825C5E96AC2305FB27C5CABE620C58F710D5B4096203F2D23`

The prior rc56 host fixes and responsive Extensions panel are included. rc56 packaged extension regression: 5 passed, no failed/skipped, exit 0. See DELIVERY-rc56.md. No full Phase 1 acceptance claim follows from these incremental tests.

Official API reference consulted: https://code.visualstudio.com/api/references/vscode-api . This implementation is explicitly a text-description subset.
