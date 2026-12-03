# Session AB — remaining acceptance work

The actual Windows executable and NSIS artifact exist. This document lists **remaining work**,
not missing implementation inferred from an old handoff and not a request to install software.

## Before public distribution

1. Complete exact-version ONNX license texts and third-party binary/transitive notice review.
   Current npm metadata is MIT, but two installed packages do not carry the text. The attempted
   pinned upstream lookup timed out. Do not substitute a guessed version or invent copyright text.
2. Complete a current dependency advisory review with approved network submission policy; the
   local manifest SBOM does not query vulnerability databases. Review runtime reachability of
   any advisory before changing dependencies; installs/updates need separate authorization.
3. Authorize a disposable Windows install/upgrade/uninstall environment. Verify shortcuts,
   registry/protocol associations, taskbar identity/icons, settings/secrets/extension migrations,
   and source preservation. Existing unpacked profile tests do not satisfy this gate.
4. Configure legitimate signing/update trust with explicit owner approval and secure secrets.
   Never paste private keys into chat, disable OS protections, or publish unsigned artifacts as
   a trusted signed update. Current candidate remains local and unsigned.

## Additional independent runtime evidence

- Named packaged malformed-IPC and forged-sender cases; current unit/ownership tests are not an
  exhaustive packaged adversarial matrix.
- Longer-duration mixed-workload soak with explicit duration/sample counts; the current bounded
  fixture does not establish multi-hour leak freedom.
- Cold-OS startup and clean-machine observations; fresh userData on a warm existing host is distinct.
- Full screen-reader journeys and broader keyboard/state coverage beyond five core a11y checks.
- Taskbar/shortcut grouping and icon consistency after a real installation.

## Features still outside this candidate's certification

- Real hosted provider/account authentication (controlled local fixtures are separate).
- Native C++ language/debugger and .NET managed-debugger combinations not present here.
- Android SDK/device/emulator and Flutter/Dart device/debug/hot-reload acceptance.
- M11 Android debugger proof-of-concept/implementation work; SDK installs alone cannot close it.
- Arbitrary VS Code extension compatibility and cryptographic publisher signature verification.
- Calibration corpus growth from 19 toward 60 qualifying cases; no threshold adjustment.

Final matrix statuses and release verdict must reflect these limits even when every selected test
passes. No public release, installation or SDK action is implied by completing local packaging.
