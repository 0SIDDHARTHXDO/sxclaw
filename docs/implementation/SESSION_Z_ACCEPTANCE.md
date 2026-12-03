# Session Z — acceptance and evidence map

**Status: independently feasible scope COMPLETE; arbitrary Marketplace compatibility, live hosted AI and
external runtime milestones remain blocked/not claimed.** The final source-level gate passed. A live
Open VSX metadata read is not package installation, and a passing Electron journey is not VS Code parity.

Exact counts, exit codes, skip reasons, baseline approval and frozen hashes:
`session-z-evidence/final-gates.json`. Narrative evidence: `SESSION_Z_FINAL_REPORT.md`.

## Repository protection

| Requirement | Evidence | Acceptance |
|---|---|---|
| Z-REG-08 / source safety | `session-z-evidence/git-source-baseline.json` | **PASS** — read-only unborn HEAD/zero refs/index/source/disk recheck; all 1,472 Session Y hashes unchanged before Session Z changes |
| No cleanup/stage/commit/push/install | Final receipt repository block | **PASS** |

## Marketplace

| Requirement | Evidence | Acceptance |
|---|---|---|
| Z-MKT-01 | Live Open VSX search receipt + production loopback journey | **PASS (live metadata read)** — no package download/install claim |
| Z-MKT-02 | Marketplace pagination/virtualization journey | **PASS** |
| Z-MKT-03 | Real metadata/detail journey | **PASS** |
| Z-MKT-04 | Icon fallback in existing UI/journeys | **PASS** |
| Z-MKT-05 | Publisher verification unavailable + separate trust facts | **PASS** |
| Z-MKT-06 | Typed network/detail errors in store/journeys | **PASS** |
| Z-MKT-07 | Large-catalog virtualization remains | **PASS** |
| Z-MKT-08 | Live receipt clearly separated from deterministic fixture | **PASS** |

## VSIX lifecycle and extension GUI

| Requirement | Evidence | Acceptance |
|---|---|---|
| Z-VSIX-01 | Existing production installer + review-first E2E | **PASS** |
| Z-VSIX-02 | Archive/manifest/path/service tests + unsupported refusal | **PASS** |
| Z-VSIX-03 | Declared permissions review; direct bypass refused | **PASS (strengthened)** |
| Z-VSIX-04 | Real Tier 1 host activation journeys | **PASS** |
| Z-VSIX-05 | Disable/revoke/stop journeys | **PASS** |
| Z-VSIX-06 | Staged update + rollback journeys | **PASS** |
| Z-VSIX-07 | Uninstall contribution cleanup journeys | **PASS** |
| Z-VSIX-08 | Unsupported API typed report/refusal | **PASS** |
| Z-EXT-01..08 | Existing real tree/command/webview/config/auth journeys | **PASS** |
| Z-EXT-09 | Two-window extension isolation journeys | **PASS** |

## AI providers, editing and tools

| Requirement | Evidence | Acceptance |
|---|---|---|
| Z-AI-01 | Shared provider registry listing incl. custom endpoints | **PASS** |
| Z-AI-02/03 | Exact `providerId/modelId` and custom endpoint E2E | **PASS** |
| Z-AI-04/05 | Missing credential/unverified model refusals; visible errors | **PASS** |
| Z-AI-06/07 | New no-fallback unit test; no fallback path exists | **PASS (strengthened)** |
| Z-AI-08/09 | Stream cancellation and redaction tests | **PASS** |
| Z-EDIT-01..10 | Existing inline red/green, hunk, source/conflict/isolation tests | **PASS** |
| Z-TOOL-01..06 | Existing real tool provenance, task gates and prompt-injection boundary | **PASS** |
| Z-WIN-01..05 | Existing per-window AI/extension/proposal/debugger journeys | **PASS** |
| Z-SEC-01..05 | Existing sandbox, package, credential and approval tests; direct install refusal added | **PASS** |

## Final quality gates

The final gate sequence was: clean typecheck/unit/build/Electron; visual comparator exposed five
intentional Marketplace UI changes; the baseline was approved with the explicit documented reason; then
visual/redaction/calibration/PRD were run clean.

| Gate | Exact final result |
|---|---|
| Typecheck | exit 0 |
| Unit | **5,802 passed + 6 skipped**; 457 files passed + 4 skipped (461 total); 179.86 s |
| Build | exit 0; main 2,868,822 B, preload 598,905 B, renderer entry 2,362,830 B, Code 1,531,556 B, Monaco 7,666,972 B |
| Electron/UI | **173 passed, 0 failed, 8 skipped**, 181 total; 21.6 m; no retries/flaky |
| Visual | **23/23** after explicit Marketplace baseline approval; final max changed ratio 0 |
| Redaction | 108 files / 36,390,181 B / 4 canaries; zero matches |
| Calibration | **INSUFFICIENT-EVIDENCE 19/60**; gates not earned |
| PRD structure | 115 groups / 30 backlog; not feature acceptance |
| Source receipt | **1,472 source/test files** SHA-256, unchanged during the gate |

Known eight Electron skips are not passes: real Android device, real virtual device, real Flutter
managed-emulator run, real Flutter DAP journey, real .NET debugger, real native debugger and two
independent missing-ESLint fixture journeys.

## Remaining blockers / not complete

- No live hosted-provider acceptance (no credentials configured).
- No extension package signature-verification/trust-chain implementation.
- Most real VS Code extensions require APIs this build deliberately does not implement.
- No live extension package was downloaded or installed.
- M10, VAVD-M5, M11 and Flutter M12 remain incomplete.

The independently feasible Session Z definition of done is satisfied; these external/compatibility
milestones are not.
