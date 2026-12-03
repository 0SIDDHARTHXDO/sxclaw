# Stable observed editor references — rc65

2026-11-16. Phase 1 remains in progress.

Read-only primary editor objects now retain identity for the same observed document across cursor movement and tab switches. Held references read updated selection values through frozen getters; the selection array remains frozen. Repeated identical selection snapshots do not emit duplicate selection events. Selecting a document beyond the 32-document observation limit clears the previous active editor instead of retaining stale state.

Source extension/save/restore regression: 126 passed, 19 files (`.local/editor-identity-unit.log`). Actual sandbox assertions cover reference identity, live selected text, frozen objects/arrays, duplicate-event suppression, unavailable selection and capacity recovery. Real VSIX journey additionally checks a held reference after switching to an oversized file and back and selecting a single character.

Full build/typecheck/package passed. Exact rc65 packaged extension suite: **6 passed / 0 failed / 0 skipped**, exit0,2.1m (`rc65-identity.json/log/exit`). rc64's broader 31-test workspace receipt remains separate historical evidence; not rerun on rc65.

Full repository unit regression: **6376 passed / 13 skipped**, 505 passed files and 8 skipped files (513 total), exit0,206.79s. Receipt `.local/rc65-full-unit.log/exit`. Skipped environment-gated tests are not passing evidence for real SDK/device/debugger availability.

Unsigned local installer `release/manual-engineering-rc65/SXCLAW-0.1.0-rc.manual.65-x64-unsigned.exe`, 210986185 bytes. SHA256 `4A69F3BCD4CBA03719AB519CB8CAFE79D6CC23907046E229601B2E7DEFF3BA4B`. No publish/install over user state or signed clean-machine qualification.

This is still a bounded primary-editor read-only API. Setters, secondary split focus, decorations, resource/untitled operations, arbitrary extension runtime/API dependencies, external provider auth and full native/mobile qualification remain open. No full-programme completion claimed.
