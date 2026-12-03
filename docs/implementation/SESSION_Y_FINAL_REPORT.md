# Session Y — final engineering report

**Date:** 2026-11-06  
**Status:** **COMPLETE for the independently feasible scope; FLUTTER/DART RUNTIME ENVIRONMENT-BLOCKED.**  
**Directive:** `SESSION_Y_DIRECTIVE.md`  
**Machine-readable gate receipt:** `session-y-evidence/final-gates.json`  
**Frozen source receipt:** `session-y-evidence/final-source-hashes.json`

No Flutter/Dart SDK, Pub package, browser tool, Android component or license was downloaded, installed or
accepted. No Git object was cleaned, no file staged or committed, and no app was signed, published or
deployed. Bounded metadata, deterministic process fixtures and Electron journeys are not Flutter runtime
acceptance.

## A. Executive summary

Session Y extends the existing production services rather than adding a duplicate runner, registry or
tree. It delivers a bounded passive Flutter/Dart project and dependency model; Flutter
application/package/plugin and standalone Dart package/console distinction; Explorer integration with
workspace-scoped persisted selection; truthful lockfile versus package-config state; explicit
network-consented Pub restore; Dart analysis-server registration with honest blocked semantics; stronger
Flutter run/debug/VM-service safety; bounded per-file Flutter/Dart test tasks; DevTools/VM-service
security boundaries; and real two-window isolation.

Real Dart/Flutter SDK analysis, Pub resolution, device run/debug, hot reload/restart, genuine tests and
DevTools remain **BLOCKED**. The independently feasible definition of done is met; M10, VAVD-M5, M11 and
Flutter M12 remain incomplete.

## B. Baseline and Git safety

The read-only recheck (`session-y-evidence/git-source-baseline.json`) found unborn `master`, zero refs,
zero tracked/staged entries, a 32-byte index and no index lock. Current source-volume free space was
**28,431,478,784 bytes / 26.47 GiB**, down from Session X's earlier 34.19 GiB observation. All **1,466**
Session X source/test hashes were unchanged before Session Y implementation.

No gc/prune/clean/reset/reflog expiry/reinitialization, staging, commit, push, backup or deletion
occurred. A preferred full source+`.git` backup still requires **≥21 GiB** on an independently approved
destination and verified counts/hashes/readability. The ≥21 GiB requirement and separate cleanup
authorization remain in force.

## C. Flutter/Dart project model

`apps/desktop/src/main/flutter-project.ts` parses only bounded canonical YAML/JSON:

- Flutter application, Flutter package, Flutter plugin, standalone Dart package and Dart console package;
- project name/version/description, Dart and Flutter SDK constraints;
- regular/dev dependencies by source (`sdk`, `hosted`, `path`, `git`, unknown), without exposing hosted
  URLs or credentials;
- pubspec.lock presence/parse/package count/SDK facts and declared packages missing lock entries;
- `.dart_tool/package_config.json` version/package count, missing declared packages and unavailable roots;
- assets, fonts, plugin platforms, present platform directories, `.metadata`, analysis includes;
- `lib`, `test` and `integration_test` source roots, Dart files and declared/existing entry candidates.

Limits: 512 KiB/file, 2 MiB total, 2,000 entries/directory and 12,000 total, 10 projects, 200 deps,
200 assets, 2,000 lock entries, 500 configured package roots and 500 Dart files. Paths reject links in
every ancestor and workspace escape. Package-config `rootUri` values may begin `../`, so canonical
containment is the actual boundary. Malformed metadata is `invalid`; partial scans are `partial`.

## D. Project Explorer

`CodeProjectHierarchy.tsx` now renders Flutter/Dart project nodes with configuration files, entry points,
Dart source, tests, declared assets/fonts, platform directories and dependencies. Existing open/copy/
reveal/search/filter/scroll persistence is retained. `flutter-selection.ts` persists workspace-scoped
project/target/device view state; project changes clear target, and disappeared choices are not silently
replaced. The Y-PROJECT journey opened real Dart, test, asset, pubspec, lock and package-config files and
restored selection after restart. This is metadata/editor evidence, not dependency or SDK evaluation.

## E. SDK readiness

Existing Flutter selection still requires an initialized SDK with native Flutter/Dart executables and
`flutter_tools.snapshot`; no bootstrap/download runs. The existing `FlutterDiscoveryService` reports real
SDK/device state only when tools exist. New readiness separates Flutter SDK, Dart availability, dependency
state, LSP, adapters and Android/Windows/web targets. The environment has **no Flutter/Dart SDK**, so
every runtime/LSP capability remains blocked. `dart-language-server` registration is a filesystem fact,
not semantic readiness.

## F. Pub dependencies

The model reports declared, locked and configured package state separately; a lockfile alone never proves
package files exist. `pub get` and standalone `dart pub get` are `network: true` tasks. The managed runner
refuses them without explicit `allowNetwork`; the Tasks UI displays exact argv and requires “Approve and
run”. No automatic restore occurs on open/restart/selection change. Missing package config entries and
unavailable roots block Flutter run/debug instead of being repaired. No package resolution ran.

## G. Language intelligence

`dart-language-server` uses Dart's documented `dart language-server --protocol=lsp` command and stdio
transport. Availability means only that `dart` resolved from the composed environment. Existing LSP trust,
ownership, generation and process-lifecycle boundaries are preserved. No Dart/Flutter SDK or server exists,
so completion, diagnostics, definition, references, symbols, rename, formatting and semantic-token
acceptance are **BLOCKED**.

## H. Device selection

Flutter device rows continue to come from the real `flutter devices --machine` service. Selection is
workspace-scoped and separate from Android ADB selection; Android targets additionally require that exact
serial to be online in ADB. A missing or disconnected device is never substituted. No device exists on
this host.

## I. Run/debug

Before launch, main revalidates bounded Flutter application identity, a declared entry candidate, package
config presence with no missing declared package and no unavailable root, the exact live device, trusted
owning window and no competing plain-run/debug session. The managed `flutter run --machine` service and
official Flutter DAP adapter remain mutually exclusive. No launch was executed.

## J. Hot reload/restart

Hot reload and hot restart remain distinct adapter/daemon operations. UI controls stay disabled without an
observed `app.started` owned session. Request, active session, source revision, completion event,
success/failure and output are tracked by the existing service. No real reload/restart acceptance exists;
M12 remains incomplete.

## K. Flutter tests

Existing Test Explorer discovery is preserved and now has bounded per-file `flutter test <file>` tasks;
standalone Dart gets `dart pub get`, `dart test` and per-file `dart test <file>` tasks. Static file
discovery is not executable-test enumeration; integration/device tests require a verified device runner.
No test ran, so no pass/fail/skip result is claimed.

## L. DevTools

No imitation Inspector was added. VM-service data in the existing run state is validated to loopback,
stripped of credentials and port-bounded before UI exposure; events remain owner-scoped. Real DevTools,
Inspector, logging and performance tooling require a genuine compatible runtime/service and remain
blocked.

## M. Multi-window reliability

Y-WIN opened Flutter window A and Node window B, ran a real Node debugger and grounded AI/file context in
B, then closed A. B's debugger, conversation, editor and source bytes remained live. A's Flutter status
honestly reported unavailable; B had no Flutter model. Existing generation/ownership guards and the
workspace-cleanup ownership race fix are preserved.

## N. Performance

No new Android/Flutter compile or runtime performance is claimed. The final renderer performance receipt
is in `session-y-evidence/final-performance.json` (from the existing performance journey): 30 tabs,
cold open median 52.0 ms / p95 124.9 ms, warm switch median 7.2 ms / p95 7.9 ms, per-key typing median
6.9 ms / p95 17.2 ms. The 100-cycle soak completed with five processes throughout, zero running tasks and
zero live debugger sessions. Discovery is bounded and passive; no per-keystroke rescan was added.

## O. Security

Canonical no-link paths and workspace ownership; no-alias YAML; bounded JSON/entry/file budgets; no
execution during discovery; exact argv/network consent for Pub; main-process target/device validation;
sender/window ownership; loopback-only VM-service data; no hosted URL/credential exposure; existing trust,
extension, AI and source-write boundaries unchanged.

## P. Quality gates

The final clean chain ran on source frozen before the gate (1,472 files; unchanged during the gate):

| Gate | Exact final result |
|---|---|
| Typecheck | exit 0 |
| Unit | **5,801 passed + 6 skipped**; **457 files passed + 4 skipped** (461 total); 203.00 s |
| Build | exit 0; main 2,868,891 B, preload 598,905 B, renderer entry 2,362,273 B, Code 1,530,392 B, Monaco 7,666,972 B |
| Electron/UI | **172 passed, 0 failed, 8 skipped**, 180 total; **22.5 m**; no retries/flaky |
| Visual | **23/23**, max changed ratio **0.005738**, approved baseline unchanged |
| Redaction | **108 files / 36,388,647 B / 4 canaries**, zero matches |
| Calibration | exit 0, **INSUFFICIENT-EVIDENCE 19/60**, gates not earned |
| PRD structure | exit 0, **115 groups / 30 backlog areas**, not feature acceptance |

The first complete Electron attempt was 171/1/8: the old compiled/mobile journey had not learned that
`flutter pub get` now requires explicit network approval. The test now approves the exact argv and still
asserts the missing-tool failure; targeted rerun 1/1. Raw failed evidence and repair are retained; only
the clean rerun is acceptance. Eight final skips are six mobile/.NET/native environment blockers plus two
independent missing-ESLint fixture journeys.

## Q. Changed files

Implementation (25): `flutter-project.ts`, `flutter.ts`, `development-workspace.ts`,
`code-workspace-service.ts`, `code-task-service.ts`, `index.ts`, `CodeAndroidPanel.tsx`,
`CodeDebugPanel.tsx`, `CodeProjectHierarchy.tsx`, `CodeTasksPanel.tsx`, `CodeWorkspaceSwitcher.tsx`,
`DevelopmentProjectsPanel.tsx`, `flutter-selection.ts`, `language-capabilities.ts`, `language-tool.ts`,
`toolchain-readiness.ts`, `workspace-profile.ts`, `server-registry.ts`, `project-detection.ts`,
`test-discovery.ts`, shared `code-tasks.ts`, `code-workspace.ts`, `development-workspace.ts`,
`flutter.ts`, shared `index.ts`.

Tests (4): `flutter-project.test.ts`, `flutter-selection.test.ts`, `flutter.test.ts`,
`code-task-service.test.ts`.

Electron (2): `session-y-flutter.spec.ts`, updated `compiled-refusal.spec.ts`.

Documentation/evidence: this report, `SESSION_Y_ACCEPTANCE.md`, `SESSION_Y_ASTRA_REVIEW_BRIEF.md`,
`SESSION_Y_INSTALLATION_APPROVAL.md`, `FLUTTER_CAPABILITY_MATRIX.md`, ADR-032, roadmap/risk/traceability/
debugger/language/toolchain/test-evidence/handoff updates, `RESUME_HERE.md`, `NEXT_SESSION_PROMPT.md`,
`memory.txt`, and `session-y-evidence/` receipts, screenshots and text captures. Generated visual outputs
were refreshed by their tests; no approved baseline was replaced.

## R. Missing prerequisites

Official Flutter or standalone Dart SDK; resolved Pub dependency cache; Dart analysis server; compatible
device/emulator or Windows desktop/web tooling; real Dart/Flutter debugger session; verified hot
reload/restart; real Flutter tests; DevTools. Exact staged requirements are in
`SESSION_Y_INSTALLATION_APPROVAL.md`.

## S. Remaining roadmap

With separate authorization: verify independent Git backup, install one exact SDK, explicitly resolve
dependencies, verify real Dart LSP, run real Dart/Flutter tests, provision one target, then run the
genuine run/debug/hot-reload acceptance. Only then may M12 be considered; Android M10/VAVD-M5 and debugger
M11 retain their own gates. Without authorization, continue only independently testable reliability/UX
work.

## T. Repository integrity

No unauthorized installation, download, license acceptance, PATH/virtualization change, Git maintenance,
staging, commit, push, signing, release or deployment. No user-owned source, untracked file, ignored
secret or Git object was deleted. No approved visual baseline was replaced. Real Flutter/Dart runtime
acceptance remains the next separately authorized gate.
