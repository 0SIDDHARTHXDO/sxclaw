# rc76 motion and designer qualification — superseded by rc77

This candidate repairs the animation scheduler, persists the real application's Motion setting, aligns CSS media-query behavior with that setting, and connects whole-icon animation selectors to their SVG glyphs. Full motion overrides the OS reduction preference; Reduced motion remains available. Designer operations now reject stale responses across workspace changes and preserve unsaved documents when close/save fails. Capability discovery uses a bounded directory traversal.

## Executed checks

- Motion and designer regression: 103 tests passed across 14 files (`.local/rc76-final-regression.log`). Earlier focused HTML adapter and contract checks are also retained in `.local/rc76-designer-unit.log`.
- Full workspace typecheck, build, packaged runtime smoke and unsigned NSIS packaging passed (`.local/rc76-final-package.log`). The [artifact receipt](rc76-artifact.json) binds the installer to its main, extension host and renderer output.
- [Packaged acceptance](rc76-acceptance.json): six passed, one failed, no skips or retries. Five designer journeys cover HTML editing/selection/styles/save/undo/redo, external edit and dirty-buffer refusal, malformed-source preservation, independent windows and native-window Save All. Motion passes persistence across a new process, OS reduction overridden by Full, actual advancing animation clocks, Reduced stopping visible infinite animations, and Full resuming them.
- Measured animation clocks advanced about 117 ms for the ambient background, streaming row, running arc, logo and status indicator. Evidence is attached to the motion result; this is runtime movement, not an inference from a still image.
- The live Numes test initially failed because the isolated profile copied ciphertext without Chromium's DPAPI-wrapped profile encryption envelope. The harness now copies only that envelope and the selected encrypted provider secret; it never prints or returns the API key. The corrected [live test](rc76-live-ai.json) reached the provider but failed generation verification.
- A direct bounded [provider diagnostic](rc76-numes-diagnostic.json) established that the 8-token verification budget was exhausted by reasoning before visible text (`finish_reason: length`). A subsequent request returned HTTP 429 / provider capacity exhausted. rc77 fixes the bounded verification retry; rc76 is not the final delivery.
- Android tests using rc75 as the baseline failed with the existing and a newly created AVD. The fresh AVD reached Flutter started, but Android System UI's ANR covered the app. [Fresh-device report](rc76-android-fresh.json) and guest diagnostics are retained. No screenshot/rotation/refresh acceptance is claimed for these failed runs. Emulator acceleration reported AEHD usable; 19 emulator and five Dart files matched their publisher archives in [runtime integrity](rc76-runtime-integrity.json).

## Limits

These checks do not establish universal VSIX compatibility, native Visual Studio/Android Studio designer parity, all-device support or production certification. See [IDE compatibility](IDE-COMPATIBILITY.md). User-profile upgrade and final live-provider/device results belong to the successor delivery report.
