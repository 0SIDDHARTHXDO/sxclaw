# Extension document save and save races — rc61

Date: 2026-11-16. Engineering increment; the three IDE phases remain incomplete.

- Added separately reviewed `workspace-save` permission, distinct from editing unsaved buffers. Shared contracts, English/Hindi permission UI, sandbox/utility host and workspace trust recognize it.
- `TextDocument.save()` on a supported open document snapshot calls the owning editor window's normal `saveFile` path, with original text/version checks, expiry, trust, workspace and sensitive-path checks. It does not bypass expected disk hashes or automatically choose overwrite on conflicts. Stale/closed documents and missing grants are refused. Re-read after edits before saving.
- Fixed renderer save completion races: typing while a save is pending no longer clears the new dirty state; responses from a previous workspace or replaced file cache cannot overwrite current state. Concurrent saves of the same workspace/path are refused, and rejected transport requests release the save lock. Successful writes still update the saved baseline/hash while newer content stays dirty.
- Document objects remain explicit request-time snapshots. Live document events/collection, multi-file atomic edits, active editor/selection, untitled/resource operations and broad VSIX compatibility remain unfinished. This does not complete Phase 1 or authorize claiming third-party login works universally.

Validation: source extension + code-store save/restore regression **119 passed**, 19 files. Includes permission denial, captured save version/text, trust, dirty-during-save, workspace switch, overlapping saves, transport failure/retry, and disk conflicts. Complete build/typecheck passed. Built Electron runtime suite: **3 passed**; actual VSIX save writes unsaved content, reports clean state on re-read, and an external disk change causes save=false/conflict UI while preserving dirty editor content and the external disk bytes. Existing webviews and multi-window isolation also pass. Packaged receipts recorded below after completion.

Exact rc61 packaged candidate: **6 passed, 0 failed/skipped**, 2.2 minutes, exit 0 (`rc61-save.json/log/exit`). Covers catalogue/install review with all 10 fixture grants, actual installation, read/edit/undo/user-save/extension-save/conflict, webviews, multi-window isolation and contributed sidebar GUI/configuration/keybindings.

Installer: `D:/NEWAP/release/manual-engineering-rc61/SXCLAW-0.1.0-rc.manual.61-x64-unsigned.exe`, 210984507 bytes. SHA-256: `F6F75B0183E5E0D37D456EC38F1E919BF65783EBAF3C390A789340A90BBCCA24`. Packaging passed. Unsigned local candidate; not published or installed over the user's app.
