# Extension editor document bridge — rc59

Date: 2026-11-16. Phase 1 remains active; this is not completion of the three IDE phases.

Added `workspace.openTextDocument(fileUri | absoluteFileName)` to the opt-in extension sandbox as an explicitly read-only snapshot API. Each request crosses the utility host, owning window's main-process manager, validated preload IPC, and actual Monaco model map. Open files return current unsaved text, model version, language and dirty state. Closed files return disk text after workspace realpath confinement. A missing/timed-out editor response is an error, not permission to return stale disk contents. The document bridge does not mutate or save files.

The document supports `getText`, `lineAt`, `lineCount`, `positionAt`, `offsetAt`, `validatePosition`, `validateRange`, URI/fileName, languageId, version, isDirty, isUntitled/isClosed and EOL. UTF-16 offsets, CRLF, trailing empty lines and clamping have direct tests. `save()` explicitly rejects. Snapshots do not update themselves: live TextDocument events, textDocuments collection, active TextEditor/selection, untitled/content overloads, save and applyEdit remain outstanding. Closed disk snapshots currently use plaintext language and version 1.

Requests are confined to the activation workspace; the current workspace and trust are checked again after the renderer response. Realpath traversal outside the workspace is refused, pending requests are bounded (32), each has a 5-second deadline, and window disposal rejects remaining requests. Renderer sensitive-file paths and oversized buffers are refused. API capability reporting identifies the subset and its limitations.

Validation:

- Targeted source suite: 47 passed across document, host-manager, sandbox/runtime and extension-service tests. Includes editor response versus disk fallback, trust revocation while waiting, outside-workspace URI refusal and actual sandbox calls.
- Complete production build/typecheck passed. An initial typecheck found a missing extensionId in the new test fixture; corrected before final build.
- Built Electron runtime suite: 3 passed, 1.2 minutes. A real VSIX read unsaved README text with dirty=true and markdown language while the disk file remained unchanged; existing webview and multi-window isolation checks passed.
- Exact rc59 packaged app: **4 passed, 0 failed/skipped**, 1.6 minutes, exit 0. Includes both closed-file fallback and unsaved document reads, real contributed sidebar GUI/tree/commands/configuration/keybinding, webviews and multi-window isolation. Receipts: `rc59-documents.json`, `.log`, `.exit`.

Installer: `D:/NEWAP/release/manual-engineering-rc59/SXCLAW-0.1.0-rc.manual.59-x64-unsigned.exe` (210985824 bytes). SHA-256: `FE9531068DF5B2E43BA49B600DA1C9687F516910FE8E00BD1999D4A4589432CC`. Packaging passed; unsigned local candidate, not published or installed over the user's current app.

The user requires general coding completion before C++/C# and Android/Flutter. None of those phases is declared complete by this increment. Broad VSIX compatibility and third-party login remain unresolved; a working fixture is not proof of arbitrary extension compatibility.
