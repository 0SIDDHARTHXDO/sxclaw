# Extension catalogue reachability — rc58

Engineering increment; the three IDE phases remain incomplete.

- Removed the renderer's 120-result truncation and the IPC search schema's 2,000-offset ceiling. Pagination follows the registry response's page size, deduplicates package identities, and stops on empty pages. Visible rows remain virtualized.
- Search transport errors release loading state and permit retry. Starting a replacement search clears loading-more state. Detail responses are request-versioned: old requests cannot replace the current selection or reopen a closed panel.
- Catalogue icons retain their aspect ratio; a failed URL no longer suppresses a different icon. Detail logos are 56px with no rounded corner clipping. Sidebar contributed icons already use contained package assets.
- Four new store tests pass, including traversal of every entry in an 18,000-record fixture with a server page size different from the request. This is deterministic test data, not a live-registry count or compatibility claim.
- Targeted service/auth/store regression: 30 passed. Complete typecheck and production build passed.
- Completed-build Electron marketplace checks: 3 passed (27.0s): description/details/install review and real VSIX installation, review enforcement, and 18,000-record virtualized catalogue with wide image loading, final-record search, and browsing beyond 120 results. Screenshot `.local/marketplace-18000.png` visually inspected.
- Exact rc58 packaged-app checks: **7 passed, no failures/skips**, 1.8 minutes, exit 0 (`rc58-extensions.json`, `.log`, `.exit`). Covers marketplace/installation, catalogue scale, contributed sidebar icon/view/tree/commands/configuration/keybinding, sandbox runtime, webview resources/messages, local authentication fixture, and multi-window isolation. Does not validate third-party provider login.
- The first UI run started before the renderer build finished and loaded the previous renderer; its scale test hit the old 120-result ceiling. That result is retained in `.local/marketplace-e2e.log`; the completed-build result is `.local/marketplace-e2e-built.log`.

## Compatibility boundary

Installer: `D:/NEWAP/release/manual-engineering-rc58/SXCLAW-0.1.0-rc.manual.58-x64-unsigned.exe` (210980147 bytes).
SHA-256: `7BB4D646CCEF25D8395AA4D1CB626DA26F4299AE336FDC685CC38F5B168D544C`.
Packaging completed successfully; this candidate is unsigned and was not published or installed over the user's app.

Catalogue availability does not imply execution compatibility. This app uses an Open VSX-compatible registry and an opt-in sandbox with a subset of the VS Code API. Ordinary VS Code extensions requiring unsupported runtime APIs/Node modules are not generally runnable. Supported contributed sidebar views/webviews and local authentication fixtures do not prove third-party OAuth login/signup. README availability also depends on the registry and existing bounded document-fetch limits. Do not represent these as full VS Code extension support, all-provider login, or completion of the IDE programme.
