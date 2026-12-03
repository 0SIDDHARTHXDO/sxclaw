# SXCLAW — Known Limitations

CURRENT AH: PARTIAL / NO-GO. See final-gates.json: unit5888/6skip; latest source185pass/1fail/9skip (LNK1168 unresolved); rc3 targeted package11/11, full current package not run. Earlier rc1 full gates are historical.


**AH `0.1.0-rc.ah.1`: unsigned local engineering candidate. This is an honest current list, not a claim of exhaustive discovery.**

## Open product/security work

- Core local data is not demonstrated account-isolated within one OS profile. Do not treat app-account switching as a private user boundary.
- Browser post-navigation checks do not establish request-level redirect/subresource confinement. Full untrusted-web acceptance remains open.
- Windows host scope, display selection, elevation/secure-desktop detection and global Computer Use control require deeper security review.
- No accepted physical STT/TTS/Hindi/Hinglish/duplex conversation or spoken cross-pillar task loop. Synthetic recording/encoding tests are not real speech accuracy.
- Browser dictation may process audio remotely. A local AI model does not guarantee local speech processing.
- Recorded-file transcription and automatic meeting summarization are not supplied by the current recording path.
- Scheduled tasks currently run isolated chat without arbitrary tools; a successful text response is not a completed computer workflow.
- Native/compiled/mobile support requires real installed tools. Missing .NET SDK, native DAP/clangd, Android and Flutter runtime/device acceptance must not be simulated. Some designer/debug milestones also require implementation, not only installations.
- Extension APIs are a supported subset, not universal VS Code compatibility. Publisher signature verification remains limited.

## Recovery and distribution

- AH candidate is NotSigned. No security-warning bypass is recommended.
- AH created an unpacked directory candidate, not an installed application. Installer/upgrade/uninstall/version-pair rollback remain unverified and separately authorized.
- No production signed auto-update chain is configured.
- Hosted account sign-in is not configured in this local candidate; live provider/account tests are not claimed.
- Exact ONNX license text is included in AH resources; broader binary/transitive notices and vulnerability review remain open.
- SBOM is manifest-oriented plus build inputs, not exhaustive vendored/binary provenance.
- Historical renderer-crash tests establish reload request/assisted profile restart, not universal automatic recovery. Unsaved source recovery is not guaranteed.
- Do not delete checkpoint/git-discard blobs as caches. Do not downgrade a real profile without a tested recovery procedure.

## Evidence limits

- Calibration has 62 synthetic fixture cases. Its observed rate passes current gates; precision lower bound 0.879 does not establish 98% confidence or production accuracy.
- Automated accessibility is not full WCAG/screen-reader certification.
- Bounded 100-cycle soak is not a multi-hour mixed-pillar certification.
- No macOS/Linux acceptance in this Windows session.
- Claims of zero telemetry/automatic downloads require a complete data-flow audit; do not infer them from a few tests.
- Full source and packaged results are reported separately in AH receipts; never reuse historical totals as current proof.

Central Monaco review remains approval-gated; no forced fullscreen diff or silent provider fallback was added.
