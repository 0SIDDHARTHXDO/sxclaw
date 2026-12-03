# Session Y — acceptance and evidence map

**Status: independently feasible scope COMPLETE; Flutter/Dart runtime acceptance ENVIRONMENT-BLOCKED.**
The final source-level gate passed. Real Dart/Flutter SDK analysis, Pub resolution, device run/debug, hot
reload/restart, real tests and DevTools remain blocked because the official prerequisites are absent. A
real Electron metadata journey or scripted protocol test is not Flutter runtime acceptance.

Exact counts, exit codes, skip reasons and frozen hashes: `session-y-evidence/final-gates.json`.
Narrative evidence: `SESSION_Y_FINAL_REPORT.md`, `FLUTTER_CAPABILITY_MATRIX.md`,
`SESSION_Y_INSTALLATION_APPROVAL.md`.

## Repository protection

| Requirement | Evidence | Acceptance |
|---|---|---|
| Y-GIT-01/02 | `session-y-evidence/git-source-baseline.json`, `SESSION_X_GIT_RECOVERY.md` | **PASS** — read-only unborn HEAD/ref/index/source/disk recheck; Git object risk preserved |
| Y-GIT-03 | Backup/cleanup authorization plan retained | **PASS (plan)** — ≥21 GiB independent backup still required |
| Y-GIT-04 | No gc/prune/clean/reset/stage/commit/push/backup | **PASS** — all Git/user/recovery files preserved |

## Flutter/Dart project model and Explorer

| Requirement | Evidence | Acceptance |
|---|---|---|
| Y-PROJ-01/02/03 | `flutter-project.ts`, unit fixtures, Y-PROJECT/Y-DART E2E | **PASS** — Flutter application/package/plugin and Dart package/console are distinct |
| Y-PROJ-04/05 | pubspec environment/dependency parser and tests | **PASS** — bounded declared constraints/deps; no resolution claim |
| Y-PROJ-06 | lock/package-config parser and tests | **PASS** — lockfile and package-config roots are separate; unavailable/missing reported |
| Y-PROJ-07 | Explorer groups for config/entry/Dart/tests/assets/fonts/platforms/deps | **PASS** — real Electron navigation and files |
| Y-PROJ-08 | malformed YAML/JSON, oversized, escaping, link tests | **PASS** — invalid/partial diagnostics; no crash or repair |
| Y-PROJ-09 | passive discovery tests + E2E | **PASS** — no Pub/Flutter/Dart/analyzer/device process on open |
| Y-PROJ-10 | workspace-scoped selection persistence | **PASS** — project/target survive restart; disappeared choices not silently replaced |

## SDK readiness and Pub safety

| Requirement | Evidence | Acceptance |
|---|---|---|
| Y-SDK-01/02 | Existing Flutter toolchain validation + bundled Dart identity | **PASS (selection)** — no installed SDK; bootstrap/download refused |
| Y-SDK-03 | Constraint metadata and existing readiness | **PASS (readiness)** — actual compatibility BLOCKED without SDK |
| Y-SDK-04 | Missing runtime UI / Y journeys | **PASS** — missing Flutter never appears Ready |
| Y-SDK-05/06/07 | Existing Android, Windows and web separate prerequisites | **PASS (readiness)** — no target is claimed ready from Flutter alone |
| Y-SDK-08 | workspace/user scoped toolchain selection | Preserved |
| Y-SDK-09 | No install/download/license/PATH change | **PASS** |
| Y-PUB-01..03/06 | Dependency/lock/package-config parser + tests | **PASS (metadata)** |
| Y-PUB-04 | Tasks UI network consent + managed `allowNetwork` | **PASS (boundary)**; actual restore runtime BLOCKED |
| Y-PUB-05/07 | No automatic network action; no URL/credential exposure | **PASS** |

## Dart intelligence and runtime

| Requirement | Evidence | Acceptance |
|---|---|---|
| Y-LSP-01 | `dart-language-server` uses documented `dart language-server --protocol=lsp` | **PASS (configuration)** |
| Y-LSP-02 | Missing SDK blocker / readiness | **PASS** |
| Y-LSP-03/04 | Genuine LSP completion/diagnostics/definition | **BLOCKED** — no Dart/Flutter SDK/server |
| Y-LSP-05 | Existing trust/ownership/generation lifecycle | Preserved |
| Y-RUN-01..03 | Main launch gates and Y E2E disabled controls | **PASS (refusal/readiness)** |
| Y-RUN-04 / Y-DAP-01..04 | Existing protocol/adapter/ownership + stronger gates | Protocol/process tested; real run/debug **BLOCKED** |
| Y-HOT-01..06 | Existing owner/session/device gates and disabled UI | Boundary implemented; real hot reload/restart **BLOCKED** |
| Y-TEST-01/02/04/05/06 | Existing Test Explorer + bounded per-file Flutter/Dart tasks | Static discovery and managed execution boundary implemented; real tests **BLOCKED** |
| Y-TEST-03 | Genuine Flutter test execution | **BLOCKED** |

## Multi-window and regression

The final Electron run includes Y-WIN: Flutter window A closes while a real running Node debugger, AI
context and file state remain live in B. Stale Flutter events remain owner-filtered. Y-REG-01..09 are
covered by the same complete CMake/CTest, Node/Python, .NET, Android, AI, extension and visual gates; no
Flutter target was compiled.

## Final quality gates

The accepted chain ran typecheck, unit tests, production build, all Electron/UI tests, visual comparison,
redaction, calibration and PRD structure.

| Gate | Exact final result |
|---|---|
| Typecheck | exit 0 |
| Unit | **5,801 passed + 6 skipped**; 457 files passed + 4 skipped (461 total); 203.00 s |
| Build | exit 0; main 2,868,891 B, preload 598,905 B, renderer entry 2,362,273 B, Code 1,530,392 B, Monaco 7,666,972 B |
| Electron/UI | **172 passed, 0 failed, 8 skipped**, 180 total; 22.5 m; no retries/flaky |
| Visual | **23/23**, max changed ratio **0.005738**, approved baseline unchanged |
| Redaction | 108 files / 36,388,647 B / 4 canaries; zero matches |
| Calibration | **INSUFFICIENT-EVIDENCE 19/60**; gates not earned |
| PRD structure | 115 groups / 30 backlog; not feature acceptance |

Source receipt: **1,472 TS/TSX/CSS/HTML/JSON/MJS/JS source/test files**, SHA-256, unchanged between the
pre-gate snapshot and final verification. Exact counts and skip identities are in
`session-y-evidence/final-gates.json`; raw logs and the prior failed attempt are retained beside it.

The first complete Electron attempt was 171/1/8 because the old compiled/mobile journey had not learned
that `flutter pub get` now requires explicit network approval. It now approves the exact argv and still
asserts the missing-tool failure/output; targeted rerun 1/1. Raw attempt/retry evidence is retained; the
clean complete rerun is the accepted final gate.

Known Electron skips are environment/fixture blockers, not passes: real Android device, real virtual
device, real Flutter managed-emulator run, real Flutter DAP journey, real .NET debugger, real native
debugger, and two missing-ESLint fixture journeys.

## Remaining blockers / not complete

- No Flutter/Dart SDK or real package cache; no real `pub get`.
- No Dart analysis server session, completion, diagnostics or navigation.
- No real Flutter run, DAP breakpoint/stack/variables, hot reload/restart or DevTools.
- No real Flutter test, integration test or device evidence.
- No verified independent Git backup/baseline; no cleanup/commit authorization.
- M10, VAVD-M5, M11 and Flutter M12 remain incomplete.

The independently feasible Session Y definition of done is satisfied; mobile runtime milestones are not.
