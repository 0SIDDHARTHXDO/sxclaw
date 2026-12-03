# rc80 — motion, layout and window-lifecycle repairs

Delivered 2026-11-28. This is the final candidate for the motion/qualification work documented through rc76–80. It does not establish complete IDE replacement parity.

## Implemented

- The actual Settings UI persists System/Full/Reduced motion. CSS media-query behavior and imperative animation now resolve the same preference; Full overrides OS reduction and Reduced stops continuous animation.
- Shared frame scheduling survives an individual subscriber error, avoids duplicate loops and handles window visibility. Activity glyph SVGs now expose the selectors needed by whole-icon animation.
- Long conversation history scrolls inside the workspace instead of stretching its grid and hiding the composer beneath the footer. Sidebar collapse fills the available column.
- HTML designer operations reject stale workspace/request results, serialize save mutations and preserve dirty documents on failures. Capability scans have bounded filesystem traversal.
- Reasoning-model verification provides 256 tokens on its first generation/tool probes and a bounded 45-second deadline. Verification timeout is reported distinctly from user cancellation.
- Window detach uses the WebContents ID captured while the native object exists. Destroying a window no longer accesses destroyed Electron state or skips the remaining cleanup.

## Evidence

- 103 motion/settings/designer regression tests passed across 14 files; 28 focused designer tests passed earlier. The suites overlap. Provider regression: 50 tests across three files passed on the unchanged rc78 provider implementation.
- Full workspace typecheck, production build, checksum-verified Electron preparation, packaged runtime smoke and unsigned package creation passed (`.local/rc80-package.log`).
- rc80 final [packaged acceptance](rc80-acceptance.json): **3/3 passed**, no skips/retries, **99.83 seconds**. Covers 80-session zoomed layout, real mouse history scrolling and model setup, sidebar collapse, persisted Full/Reduced motion and actual advancing animation clocks, and real native-window destruction with registry/error-log checks.
- rc79 [acceptance](rc79-acceptance.json): four passed, including provider streaming/rendering and Stop. Only native-window detach changed afterward. Five HTML designer journeys passed on both rc76 and rc77. Exact earlier evidence remains in their delivery reports.
- The long-history test [failed on rc78](rc79-layout-baseline.json), reporting composer outside bounds and history not scrollable; it passes on rc79/rc80. Installed-profile measurements independently located the original oversized grid row.
- [Artifact receipt](rc80-artifact.json): **211,202,355 bytes**, SHA-256 **05171C0B2184042661DC2C8950CDD6E79F1D5957E5D20A1B0C52D3415E98D087**. Packaged main, extension host and all non-map renderer files match compiled output. Installer: `release/manual-engineering-rc80-final/SXCLAW-0.1.0-rc.manual.80-x64-unsigned.exe`.

## Installed runtime

The runtime update preserves the existing executable path, profile, encrypted credentials and uninstaller metadata. Previous runtimes are retained as sibling backups; a pre-update profile backup is documented in [rc77-profile-backup.json](rc77-profile-backup.json). Installed rc80 was launched against the real existing profile: Full motion persisted, the requested Numes DeepSeek model was selected through its normal clickable menu, and the composer ended 19.99 pixels above the footer. The chat pane and workspace both measured 850.08 pixels high. No new uncaught cleanup exception was logged during that launch/close. See [runtime update](rc80-runtime-update.json), [installed checks](rc80-installed.json), [geometry](rc80-installed-geometry.json) and [visually inspected installed screenshot](rc80-installed.png). This is a verified runtime replacement: the earlier silent NSIS upgrade stalled and was stopped, so successful NSIS upgrade is not claimed.

## Outstanding qualification

- The configured Numes model `deepseek/deepseek-v4.1-flash:free` passed real generation verification in 5.56 seconds. Two real production Code AI actions on a disclosed disposable project timed out after 120 seconds without a completed proposal. The post-fix eight-assertion project pass was not obtained. [Initial run](rc78-acceptance.json), [controlled retry](rc78-live-retry.json). Live autonomous coding quality remains unqualified.
- Android tests using existing and fresh AVDs failed with guest ANRs/startup timeouts. An isolated run built and installed the APK but Flutter did not reach started; preview refresh/rotation acceptance did not pass. [Android evidence](DELIVERY-rc77.md). The dedicated Gradle daemon check found none running.
- Arbitrary VSIX/Node APIs and every extension login flow, native WinForms/WPF/Compose designers, every language/device and signed clean-machine installation are not implemented or qualified by these repairs. [Compatibility inventory](IDE-COMPATIBILITY.md).

No credentials were printed. Live tests used only the selected provider's encrypted configuration and disposable sample code. User projects/conversations were not sent. The named passing workflows are not a zero-defect or full competitor-replacement claim.

