# rc78 motion and live-provider qualification — superseded by rc79 layout repair

## Changes and checks

- Animation scheduler, SVG glyph selectors and saved Full/Reduced/System settings repaired. CSS and imperative motion use the same resolved preference.
- Designer async operations are workspace/request scoped; failed saves/closes preserve state, and capability scans are bounded.
- Model verification now allocates 256 output tokens, including reasoning, on the first generation and tool probes. The combined deadline is 45 seconds. Timeout is reported as a timeout rather than user cancellation. Real Numes evidence showed the original eight-token cap ended before visible text.
- 103 motion/settings/designer regression tests passed across 14 files; 28 focused designer tests passed in the earlier run. Final provider regression: 50 tests passed across three files. These suites overlap and must not be added into an invented unique total.
- Full typecheck, build, verified Electron runtime and packaging passed. [Artifact receipt](rc78-artifact.json): installer SHA-256 `04AE490A5F17DBAFFBC3B42908749F935422A8A57220A6EAAD961A0E0D4E565A`, 211,211,509 bytes; main, extension host and renderer matched build output.
- [Packaged acceptance](rc78-acceptance.json): three passed (real local SSE rendering, Stop, persisted Full/Reduced motion), one failed (live coding), no skips. Five designer journeys also passed twice on rc76/rc77 before the provider-only changes.

## Numes live check

The user's configured `deepseek/deepseek-v4.1-flash:free` at Numes was used; no model substitution or fake completion. Provider verification passed in 5.56 seconds and returned generation/streaming/tools metadata. The coding action used a disposable allocation project, explicit file disclosure and the production Code AI IPC. The initial broken project ran through Tasks. The model did not produce a completed reviewable proposal within 120 seconds, on either [initial acceptance](rc78-acceptance.json) or [controlled retry](rc78-live-retry.json). The eight project tests therefore did not pass after an AI fix. This remains a failed live coding qualification, not a claim of autonomous coding quality.

Only the selected provider row, encrypted secret and Chromium DPAPI-wrapped profile key were copied into disposable test profiles. No plaintext key was printed; no user project/conversation was sent.

## Installed app and remaining issues

The unsigned NSIS installer stalled without updating files and was stopped. The verified packaged runtime replaced the closed installed runtime reversibly; old installation and profile backups were preserved. This is a runtime replacement, not successful NSIS installation qualification. [Runtime update receipt](rc78-runtime-update.json), [installed version/settings receipt](rc78-installed.json), [profile backup](rc77-profile-backup.json). Existing uninstaller metadata was retained.

Installed rc78 was observed with saved Full motion and the requested Numes model selected. Actual restored-profile geometry then exposed an additional layout bug: long history expanded the internal grid row from 850 to 938 pixels and pushed the composer below the footer. rc79 constrains that row and adds a long-history/zoom/collapse packaged regression. The replacement and settings checks did not edit user conversations.

Android remains unresolved: fresh and existing AVDs encountered guest ANRs/startup failure; the isolated rc77 run rebuilt/installed the APK but timed out before Flutter started. Diagnostics are retained in [rc77](DELIVERY-rc77.md). The test-specific Gradle daemon check reports none running. Universal VSIX compatibility and native designer/workload parity are still outside implemented support; see [compatibility inventory](IDE-COMPATIBILITY.md).
