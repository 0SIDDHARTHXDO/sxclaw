# rc79 — installed motion and composer-layout repair

Recorded 2026-11-28. This delivery repairs the reported motion problems and a layout defect reproduced in the user's restored profile. It does not complete universal IDE parity.

## Delivered behavior

- Persisted System/Full/Reduced motion controls in the actual Settings UI. Full overrides OS reduction; Reduced stops visible continuous animations. CSS and imperative animation use the same resolved setting.
- Shared animation scheduler recovers from an individual callback failure, avoids duplicate loops and resumes correctly after visibility changes. Activity SVG glyphs now expose the attributes their whole-icon choreography requires.
- Long history scrolls inside the available workspace height; it no longer stretches the grid and hides model selection beneath the footer. Collapsing the sidebar gives the chat pane the full workspace column.
- Designer operations guard workspace/request races, retain documents on failed save/close and use bounded capability discovery. Five real packaged designer journeys passed on rc76 and rc77.
- Reasoning-model verification has a 256-token budget and 45-second bounded deadline, with honest timeout reporting. The previous eight-token probe was proven insufficient by a real Numes response.

## Verification

- Motion/settings/designer regression: 103 passed across 14 files (`.local/rc76-final-regression.log`). Focused designer regression: 28 passed in the earlier run (`.local/rc76-designer-unit.log`). These overlap; counts are not additive.
- Final provider regression: 50 passed across three files (`.local/rc78-provider-regression.log`).
- Full workspace typecheck, build, verified Electron packaging runtime and unsigned package creation passed (`.local/rc79-package.log`).
- New 80-session, zoomed-window layout test failed on rc78: composer outside footer bounds and history not scrollable. [Baseline report](rc79-layout-baseline.json).
- Final rc79 packaged acceptance: **4/4 passed**, no skips/retries, 109.61 seconds. Real local-provider streaming/Stop; history mouse scrolling, reachable model setup and sidebar collapse; persisted motion setting across a new process, OS override, advancing real animation clocks, Reduced stopping and Full resuming. [Report](rc79-acceptance.json), [visually inspected layout screenshot](rc79-acceptance-results/chat-history-layout-long-c-2e715-ring-the-composer-or-footer/history-composer-visible.png).
- Final installer: `release/manual-engineering-rc79-final/SXCLAW-0.1.0-rc.manual.79-x64-unsigned.exe`, **211,202,889 bytes**. SHA-256 **521140B6FA222FA93E0A34D661644E9FD647F2136E61C1A87C1D79EB9213A883**. [Artifact receipt](rc79-artifact.json) matches packaged main, extension host and renderer to compiled output.

## Installed application

The verified runtime was placed at the existing installed path, preserving the previous runtime as a sibling backup and leaving the user profile intact. [Runtime replacement receipt](rc79-runtime-update.json). The earlier rc78 silent installer stalled and was stopped; this is not a successful NSIS upgrade qualification. Existing uninstaller metadata was preserved. The profile database, encrypted credentials and Local State have a pre-update backup recorded in [backup receipt](rc77-profile-backup.json).

## Unresolved qualification

- Numes `deepseek/deepseek-v4.1-flash:free`: live generation verification passed in 5.56 seconds on rc78. Two real coding actions on a disclosed disposable project timed out at 120 seconds before a reviewable proposal; the subsequent eight-assertion project pass was not obtained. [Initial report](rc78-acceptance.json), [controlled retry](rc78-live-retry.json). No user code/conversations or plaintext key were logged/sent. This is not proven live autonomous coding quality.
- Android: fresh/existing AVD and isolated runs failed with guest ANRs or Flutter startup timeout. The isolated run built/installed the APK, but device-preview acceptance did not pass. [Details](DELIVERY-rc77.md). The dedicated Gradle cleanup found no running daemons.
- Arbitrary VSIX/Node APIs, native WinForms/WPF/Compose designers, all languages/devices and signed clean-machine deployment are not implemented or qualified by these changes. [Compatibility inventory](IDE-COMPATIBILITY.md).

The passed checks are evidence for the named workflows, not a zero-defect or complete replacement claim.

## Post-acceptance installed check

rc79 packaged layout/motion checks passed, and its runtime was installed. The subsequent installed-profile harness reloaded while initial navigation was still resolving, aborting that load and entering recovery. Cleanup then exposed a real destroyed-WebContents access in the native-window detach path, producing an uncaught exception. rc80 retains the WebContents ID before destruction and adds real native-window destruction acceptance. The installed-check harness now waits for load rather than issuing an early reload. rc79 is superseded; its installed check is not claimed as passed.
