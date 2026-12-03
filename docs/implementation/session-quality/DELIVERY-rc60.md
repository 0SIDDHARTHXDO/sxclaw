# Versioned extension editor edits — rc60

Date: 2026-11-16. Phase 1 engineering increment; full IDE programme remains incomplete.

- Added separate `workspace-edit` permission in the manifest/runtime contracts and English/Hindi permission UI. Edit-only packages also require workspace trust. The utility process now filters permissions with the shared sandbox predicate, removing its duplicate list.
- Added a deliberately bounded `workspace.applyEdit` implementation: one already-open file, text replacements/inserts/deletes only, after the extension reads the document. The captured version and original text must both match the current Monaco model. The content check also protects against a closed/reopened model reusing a version number. The sandbox retains at most 32 captured document versions.
- Requests use the existing per-window document bridge. Main checks the actual session's edit grant, confines the URI to the workspace and checks trust; renderer checks trust, workspace, expiry, sensitive paths and model presence. Requests expire after five seconds. No direct filesystem write occurs.
- The renderer validates the entire edit batch before mutation, rejects invalid/reversed/overlapping ranges and output over 1 MiB, and applies accepted edits in one Monaco undo group. User's normal Ctrl+S continues through existing editor save/conflict handling. Extension `TextDocument.save()` remains unsupported.
- Multi-file edits, closed files, resource operations, EOL edits, live document events/collection, active editor/selection and arbitrary VS Code runtime compatibility remain unsupported. Multi-file transactions must not be simulated with partial sequential writes.

Validation:

- Targeted source suite 38 passed; broad extension source suite **109 passed** (17 files), including separate permission denial, stale text/version, overlap/invalid range refusal, undo grouping, trust revocation and workspace confinement. These suites overlap.
- First real-app run exposed the child process's obsolete permission allowlist: approved workspace-edit was dropped before sandbox activation. It correctly refused mutation. Fixed by using `isExtensionPermission`; failed evidence retained in `.local/edit-e2e.log`.
- Corrected real-app runtime suite: **3 passed**, 2.4 minutes. First journey verifies actual VSIX edit, stale second apply=false, unchanged disk before save, undo preserving pre-existing user edits, reapply and normal Ctrl+S writing to disk. Existing webview and multi-window isolation journeys also pass. Full release build/typecheck passed. Packaged results recorded below after completion.

General coding phase is still active; C++/C# and Android/Flutter remain queued per the user's requested sequence. A passing fixture does not establish arbitrary extension compatibility or third-party login/signup.

Installer: `D:/NEWAP/release/manual-engineering-rc60/SXCLAW-0.1.0-rc.manual.60-x64-unsigned.exe`, 210991978 bytes. SHA-256: `A81DE5442258B0A31B16787B46025EF4385BC853DB35229804708B995A8DC380`. Full typecheck/build and packaging passed; unsigned local candidate, not published or installed over the user's app.

Initial exact-package suite: 5 passed / 1 failed, 2.0m (`rc60-edits.json/log/exit`). Runtime edit/read/undo/user-save, webview, multi-window isolation, contributed sidebar and review enforcement passed. Marketplace review test still expected 8 permission rows while the fixture now correctly declares 9 including workspace-edit. Updated the assertion to 9 with an explicit workspace-edit check; the original failure remains recorded. No production code change was required for this test correction.

The first marketplace rerun reached successful installation, then found the same outdated 8-count assertion in the installed card (`rc60-marketplace.*`). Updated that second assertion. Final same-binary marketplace suite: **2 passed**, 27.4s (`rc60-marketplace-final.json/log/exit`). All six selected packaged scenarios now have passing evidence, with both prior test failures preserved; this is not a claim that the initial batch passed cleanly.
