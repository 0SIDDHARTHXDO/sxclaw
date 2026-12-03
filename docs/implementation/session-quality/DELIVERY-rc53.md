# rc53 verification checkpoint

2026-11-15. Superseded for final delivery by rc54, which adds the Kotlin-script language mapping found during visual inspection.

- C++/.NET right-side workspace preset; persisted sidebar placement; correct pointer and keyboard resizing; legacy saved states default to left.
- Android/Flutter retain Extensions. Extension compatibility counting includes active themes, snippets, grammars and keybindings.
- Complete typecheck/build/package exit 0.
- Focused extension/workspace source tests: 108 passed across 13 files (`rc53-unit-full.log`).
- Exact packaged regression: 19 passed, 0 failed/skipped/flaky, exit 0, 6 minutes (`rc53-acceptance.json`, `.log`, `.exit`). Covers layout restoration/resizing, extension installation/lifecycle/contributions/runtime/webview/isolation, and real Python/C++/C#/Android/Flutter/web project creation.
- Screenshots inspected: rc53-desktop-workspace.png, rc53-cpp-cmake-workspace.png, rc53-android-kotlin-workspace.png. The Android screenshot exposed .kts being detected as plaintext; fixed in rc54.
- Installer SHA-256: FD97BB31390BC2421452E52E23C423AF8C94C465F01384A6C55C5106042C962E; 210977439 bytes.

See IDE-COMPATIBILITY.md for exact compatibility limits. No full VS Code API / Visual Studio / Android Studio parity is claimed.

Screenshot provenance: the screenshot paths in the tests were reused during rc54 verification and now contain rc54 captures; final copies use rc54-* names. The original rc53 image was visually inspected before being overwritten, but is not retained. JSON/log receipts for each candidate remain separate.
