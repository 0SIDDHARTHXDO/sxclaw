# Session AF — Astra review brief

**2026-11-07 · Final certification. Zero product source changes across AD/AE/AF; this brief covers
the certification claims and their residual limits.**

## Certification claims now on record

- **Packaged-app acceptance:** 93/93 journeys against the real `SXCLAW.exe`, including the AI→
  approval→real-MSVC-build→CTest cycle, crash recovery (renderer auto-reload + hard-kill relaunch),
  toolchain journeys, multi-window isolation and accessibility.
- **Calibration gates EARNED** at 62 declared-oracle cases (precision 1.000, false-completion 0.00%)
  — the verifier's `window_exists`/`element_enabled`/`no_uac`/`http_ok`/conjunction semantics are
  now gate-bearing.
- **Final chain:** 12/12 exits 0 on frozen `a841ca24…2cf0ea`; 114 bundle byte-matches; 326 hashes.

## Residual limits that must survive the verdict

1. Installer execution, upgrade/uninstall acceptance: BLOCKED (no authorized environment).
2. Signing: NotSigned; no update channel; no publisher identity claims.
3. ONNX license text + full binary/transitive/advisory review: OPEN.
4. C++ debug/clangd/.NET/Android/Flutter runtime acceptance: BLOCKED (staged plans, nothing installed).
5. Forged-sender E2E depth; device-ownership journey; multi-hour soak; screen-reader accessibility.
6. Two chain transients (AD bundled-runtime, AF U-PRESET) classified as load-sensitive with
   standalone+clean-rerun evidence retained — review whether any warrants a dedicated guard.

## Review questions

1. Is the CONDITIONAL-GO scope statement (core IDE, local unsigned preview) accurately bounded —
   anything in the 89 PASS rows that over-claims its layer?
2. Does the Job-Object task owner (ADR-036) need any additional hardening before installed-context
   testing (job nesting, breakaway, elevated children)?
3. Is the calibration corpus growth methodology (declared-oracle, half-false pairs) sound for
   continued expansion toward real-toolchain oracle cases?

**Evidence:** `session-af-evidence/final-af/*` (12/12 exits 0), `final-af-attempt1/*` (retained
transient + disposition), `SESSION_AF_SECURITY_SIGNOFF.md`, ADR-034/035/036.
