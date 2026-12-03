# Flutter/Dart capability matrix — rc68/rc69 update (2026-11-24)

Historical missing-SDK statements below no longer describe this qualification host. Flutter3.47.9/Dart3.13.7 and the Android SDK are installed locally. rc68 verified real Windows and Android Dart breakpoints, locals, edited-source hot reload/restart and owned cleanup; the exact packaged Windows UI journey passed. Android captures showed emulator system-app ANRs, so mobile visual stability was not qualified. See `session-quality/DELIVERY-rc68.md`.

rc69 adds a selected-device screenshot preview with bounded auto-refresh and consistent Flutter Run package/entry readiness. Final packaged Android acceptance passed on a fresh Android35 Google APIs Pixel6 test AVD: actual foreground Flutter app, real decoded PNG, auto-refresh/pause/view rotation, application PID exit before emulator shutdown, preview clearing after disconnect. The saved device frame was visually inspected without an ANR dialog. The old test AVD remained unstable and is not covered by that clean result. Final packaged Windows debugger/edit/hot-reload/restart also passed. Exact receipts and repaired SDK/cache details are in `session-quality/DELIVERY-rc69.md`. These results do not establish native Android Java/Kotlin debugging, every Flutter platform, DevTools inspector or physical devices.

## Historical Session AC update (2026-11-06)

## Session AC — still no SDK; metadata honesty re-verified

No Flutter/Dart SDK, device, analyzer or Pub resolution exists (verified inventory). AC-FLUTTER-01..10
remain **BLOCKED** (Stage 5 plan; nothing installed). Y-PROJECT/Y-DART/Y-WIN re-passed in the final
source and packaged suites: Flutter-vs-Dart distinction, standalone-Dart offering no Flutter runtime
actions, and window ownership are honest. Flutter M12 stays incomplete.

# Flutter/Dart capability matrix — Session Y

**2026-11-05 · Independently feasible scope delivered; real Flutter/Dart runtime BLOCKED.** No Flutter or
Dart SDK, device, VM service, analyzer session or Pub resolution exists on this host. Static metadata and
safety boundaries are not runtime acceptance. M10, VAVD-M5, M11 and Flutter M12 remain incomplete.

## Status vocabulary

- **IMPLEMENTED SUBSET:** source path and deterministic unit/process/Electron coverage passed the final
  gate; no genuine Flutter/Dart SDK result is implied.
- **IMPLEMENTED SUBSET; runtime BLOCKED:** the boundary is implemented but the genuine SDK/device journey
  cannot run here.
- **BLOCKED / NOT CLAIMED:** required real SDK/device/adapter/service is absent; never a simulated pass.

## Project and navigation

| Capability | Status | Evidence / boundary |
|---|---|---|
| Flutter application/package/plugin recognition | IMPLEMENTED SUBSET | `flutter-project.ts`; literal pubspec metadata and plugin declarations; no evaluated Pub graph |
| Standalone Dart package/console distinction | IMPLEMENTED SUBSET | Dart kind plus console executable candidates; console run is not claimed without an SDK |
| Pubspec environment/dependency parsing | IMPLEMENTED SUBSET | Name/scope/source/version facts; hosted URLs and secrets are not exposed |
| pubspec.lock metadata | IMPLEMENTED SUBSET | Count/SDK constraints and missing declared entries; cache integrity not verified |
| package_config state | IMPLEMENTED SUBSET | Bounded root existence, missing packages and unavailable roots; freshness not verified |
| Assets/fonts/platform/source/entry metadata | IMPLEMENTED SUBSET | Declared/actual bounded paths; no platform build evaluation |
| Explorer hierarchy and selection | IMPLEMENTED SUBSET | `CodeProjectHierarchy.tsx`, `flutter-selection.ts`; project/target/device state is view data |
| Malformed/unsafe metadata handling | IMPLEMENTED SUBSET | No-alias YAML, bounded JSON, canonical no-link paths, `invalid`/`partial` states |
| Passive discovery without command execution | IMPLEMENTED SUBSET | Unit tests and E2E; no Pub/Flutter/Dart/analyzer process on open |

## Toolchain, dependencies and language services

| Capability | Status | Evidence / boundary |
|---|---|---|
| Selected Flutter SDK validation | Existing selection; IMPLEMENTED SUBSET | Initialized SDK, Dart/Flutter executables, cache tools; no bootstrap/download |
| Flutter/Dart version compatibility | BLOCKED | No installed SDK; constraints are metadata, not resolved compatibility |
| Dart analysis server registration | IMPLEMENTED SUBSET; LSP BLOCKED | Documented `dart language-server --protocol=lsp`; filesystem availability only |
| Dart semantic completion/navigation | BLOCKED / NOT CLAIMED | No real Dart LSP session or SDK |
| Pub dependency inspection | IMPLEMENTED SUBSET | Lockfile/package-config facts; no resolution |
| Explicit Pub restore | IMPLEMENTED SUBSET; runtime BLOCKED | `network: true` task + UI consent + managed runner `allowNetwork` gate |
| Offline/dependency errors | IMPLEMENTED SUBSET | Missing package/unavailable root reported; no cache repair |

## Run, debug, reload, tests and DevTools

| Capability | Status | Evidence / boundary |
|---|---|---|
| Run configuration validation | IMPLEMENTED SUBSET | Bounded app identity, entry candidate, package roots, exact live device, ADB online for Android |
| Real Flutter run | Existing protocol; runtime BLOCKED | `flutter run --machine` service and owner-scoped events; no SDK/device |
| Official Flutter DAP debugging | Existing adapter; runtime BLOCKED | Official adapter with exact `-d`; no real breakpoint/stack/variables acceptance |
| Launched/attached ownership | IMPLEMENTED SUBSET | Plain run and DAP are mutually exclusive; external targets are not killed on detach |
| Hot reload | Existing protocol; runtime BLOCKED | Requires observed `app.started` and successful adapter/daemon result; not a file refresh |
| Hot restart | Existing protocol; runtime BLOCKED | Separate full-restart request; no state-preservation claim |
| VM-service security | IMPLEMENTED SUBSET | Loopback-only, credential-stripped, port-bounded data; owner-scoped events |
| Flutter/Dart tests | IMPLEMENTED SUBSET; runtime BLOCKED | All-suite plus bounded per-file tasks; no real test result claimed |
| Integration/device tests | BLOCKED | Require a verified device/runner; no test is counted passed without running |
| DevTools/Flutter Inspector | BLOCKED / NOT CLAIMED | No runtime/VM service; no imitation inspector |

## Multi-window, security and repository

| Capability | Status | Evidence / boundary |
|---|---|---|
| Two-window isolation | IMPLEMENTED SUBSET | Flutter A closes without stopping Node debugger/AI/file state in B |
| Stale callbacks/workspace generation | IMPLEMENTED SUBSET | Existing scope/generation guards and owner-filtered Flutter events |
| Renderer command injection prevention | IMPLEMENTED SUBSET | Main validates project/target/device; no free-form argv |
| Secret/endpoint exposure | IMPLEMENTED SUBSET | Hosted URLs/credentials not exposed; VM endpoint loopback only |
| AI patch safety | Preserved | Approval/source-hash path unchanged; approved edits do not auto-reload |
| Git/source protection | IMPLEMENTED SUBSET | Read-only recheck; no cleanup/commit/install; backup remains separate authorization |

## Provisioning boundary

[SESSION_Y_INSTALLATION_APPROVAL.md](SESSION_Y_INSTALLATION_APPROVAL.md) is plan only. It separates
Dart/Flutter SDK selection, networked Pub resolution, Dart LSP acceptance, tests and target-specific
Android/Windows/web provisioning. Current free space was **26.47 GiB** and must be remeasured; the ≥21 GiB
independent source+`.git` backup still precedes destructive recovery work. No installation occurred.
