# Session AB — acceptance matrix construction rules

The directive defines exactly **100 IDs**. The final machine-readable matrix must include all IDs
with requirement text, result, test/evidence, environment, source/build identity, blocker, severity
and next owner/action. Allowed results: PASS, FAIL, BLOCKED, NOT TESTED, NOT APPLICABLE.

Do not map all IDs to the overall green suite. Per-ID scope limits to retain:

- AB-PKG-01..08: actual executable/build/scan/manifest/resource tests; PKG-04 requires the new five
  worker handshake results, not an empty ResourceTiming list.
- AB-PKG-09: executable/package/installer metadata recorded, but taskbar/Start Menu/shortcut identity
  and icon consistency are not fully verified; do not label the entire requirement passed.
- AB-PKG-10: inventory exists, but ONNX notice texts/legal review unresolved.
- AB-INST-01/02: artifact generation and file metadata can pass. INST-03..07 are BLOCKED; a profile
  restart in an unpacked package does not prove installed-app persistence or upgrade/uninstall.
- AB-INST-08 and SEC-10: record no installer execution/side effects performed, but actual installer
  side-effect acceptance remains BLOCKED rather than a vacuous pass.
- AB-INST-09/10: truthful NotSigned/no-update-feed statements can pass; signing/update operation is
  not tested or certified.
- AI routing/editing/extension IDs require their named packaged journeys. Hosted-provider results
  remain separate from controlled loopback responses. No-fallback existing policy is not an explicit
  fallback implementation; record this distinction for AI-09.
- SEC-01/02 require actual invalid-payload/forged-identity evidence. Existing source unit tests do
  not become packaged forged-sender tests; label any gap rather than projecting the suite result.
- SEC-09 includes webview/debug/preview endpoint scope; packaged webviews alone do not certify all
  local endpoints.
- REL-01: fresh profile with warm OS cache is not cold-boot certification. REL-09: bounded lifecycle
  soak is not a long-session/multi-hour soak. Mark the broader unmeasured portions NOT TESTED.
- UX IDs are scoped automated keyboard/contrast/scaling checks, not WCAG/screen-reader certification.
- PERF IDs are measured fixture scenarios with sample counts; cold file-open is not cold OS startup.

Only final frozen receipts certify the final tree. The pre-final 74/74 package run remains a real
result, but it predates the final test snapshot and is not a substitute for the final chain.
