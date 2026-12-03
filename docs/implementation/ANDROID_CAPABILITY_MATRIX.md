# Android capability matrix — rc68 update (2026-11-24)

Real Flutter Android APK creation and Dart source debugging now have local evidence: `.local/rc68-flutter-android-build.*` built the SDK-generated fixture, and `.local/rc68-flutter-android-updated.*` passed emulator boot, launch, verified line-5 breakpoint, counter evaluation, source edit, hot reload/restart with counter 7→8, disconnect and emulator shutdown (271.67s). The installed emulator failed Windows initialization until official SDK Manager updated it to 37.3.10. Existing SDK licences were used; none were automatically accepted.

The strengthened lifecycle retry (`.local/rc68-flutter-android-lifecycle-retry.*`) passed171.54s: waits for a post-frame counter8 marker, verifies the app PID while paused and its absence after disconnect before shutting down the emulator. Source was restored and ADB has no remaining emulator. The initial stronger run failed during APK installation with an Android package-service broken pipe. Messages was manually force-stopped in the disposable emulator during retry; the viewed final screenshot still has a System UI ANR dialog over Flutter8. This is not clean mobile visual/stability acceptance. Native Android Java/Kotlin debugging and Compose/XML designers remain unqualified. Flutter Dart debugging does not imply those capabilities. See `session-quality/DELIVERY-rc68.md` for current package evidence.

## Historical rc66 update (2026-11-19)

An installed SDK, platform-tools, emulator and SXCLAW_Pixel AVD are now present. The production emulator service passed real boot, ADB readiness, PNG screenshot and owned shutdown (`.local/rc66-real-emulator.log/exit`, 93.96s). This supersedes historical tool-absence statements below only for those capabilities; Android application build, deploy and Java/Kotlin source debugging remain unqualified. Flutter 3.47.9 discovery separately reports Windows/Chrome targets, not mobile application acceptance. See `session-quality/DELIVERY-rc66.md`.

# Historical Session AC update (2026-11-06)

## Session AC — still no toolchain; honest refusals re-verified

Bounded inventory confirms no JDK, Android SDK (platform/build-tools/cmdline-tools), ADB, Gradle,
emulator, system image or AVD exists on this host. AC-ANDROID-01..10 remain **BLOCKED**
(`SESSION_AC_INSTALLATION_APPROVAL.md` Stages 3–4; nothing installed). The X-PROJECT/X-SAFE/X-WIN
journeys re-passed in the final source and packaged suites: metadata readiness, offline refusals,
poisoned-probe refusal and window ownership are honest. M10/VAVD-M5/M11 incomplete; M11 needs
debugger POC/implementation, not just an SDK install.

# Android capability matrix — Session X

**2026-11-05 · Session X independently feasible scope delivered; complete final regression passed.** Official Android runtime prerequisites are absent/unverified; no native Android build, device or emulator result is claimed. Final source hashes, exact gate counts and skip identities are in `session-x-evidence/final-gates.json` and `SESSION_X_FINAL_REPORT.md`. Scope follows `SESSION_X_DIRECTIVE.md` and Master PRD sections 12, 14, 16, 17 and 20.

## Status vocabulary

- **IMPLEMENTED SUBSET:** source path and deterministic unit/process/Electron coverage passed in the final gate; does not imply Android runtime success.
- **IMPLEMENTED SUBSET; runtime BLOCKED:** integration and non-runtime evidence passed, but the genuine official-tool journey cannot run on this host.
- **BLOCKED:** required real SDK/JDK/device/adapter is unavailable.
- **NOT IMPLEMENTED / NOT CLAIMED:** outside the current supported behavior; never a simulated pass.

## Project and editing

| Capability | Current status | Implementation / limitation |
|---|---|---|
| Detect Android versus ordinary JVM Gradle | IMPLEMENTED SUBSET | `apps/desktop/src/main/android-project.ts`; literal application/library plugin declarations in supported Groovy/Kotlin DSL |
| Multiple/nested modules and stable identities | IMPLEMENTED SUBSET | Literal settings includes and supported project-directory remaps; project/module IDs are scoped; dynamic settings/composite builds unresolved |
| Namespace, application ID, min/target/compile SDK, AGP | IMPLEMENTED SUBSET | Literal declarations only; property expressions, convention plugins and unresolved catalog aliases are not evaluated |
| Sources, resources, assets and manifests | IMPLEMENTED SUBSET | Existing conventional main/test/androidTest/variant directories; custom sourceSets and merged build inputs unresolved |
| Generated source nodes | IMPLEMENTED SUBSET | Labeled generated/read-only in Projects Explorer; no editable shortcut from that tree, not a filesystem-wide write prohibition |
| Explorer open/copy/reveal/filter/state | IMPLEMENTED SUBSET | Existing `CodeProjectHierarchy.tsx` infrastructure; Android module link selects Android tools through `android-selection.ts` |
| Build variants | IMPLEMENTED SUBSET | Unflavoured static targets only; flavor candidates/dimension ordering/dynamic filtering require evaluated AGP metadata and cannot be launched as proven variants |
| Evaluated Gradle/AGP project model | NOT IMPLEMENTED | No versioned evaluated-model helper or authoritative dependency/variant graph claimed |
| Kotlin/Java Android semantic intelligence | BLOCKED / NOT CLAIMED | Source editing/syntax is not Android classpath completion, generated-symbol navigation or semantic rename |
| Compose/XML designer, merged manifest preview | NOT CLAIMED | Source/resource navigation is not rendering or round-trip design |

## Toolchain, execution and device

| Capability | Current status | Implementation / limitation |
|---|---|---|
| JDK release/native executable inspection | IMPLEMENTED SUBSET | `android-toolchain.ts::readJdkRelease`; metadata/readiness does not prove compilation or binary publisher identity |
| SDK components distinguished | IMPLEMENTED SUBSET | Platform `android.jar`, Build Tools, Platform Tools/ADB, command-line tools, emulator and images are separate |
| AGP/Gradle/JDK compatibility | IMPLEMENTED SUBSET | Conservative versioned tuples below; unknown combinations remain unresolved |
| Gradle wrapper metadata policy | IMPLEMENTED SUBSET | Exact official HTTPS distribution URL, SHA-256 and supported wrapper properties; no automatic wrapper execution/bootstrap |
| Local Gradle distribution verification | IMPLEMENTED SUBSET | Retained ZIP hash plus extracted-file correspondence; cache directory/version/`.zip.ok` alone insufficient |
| Build/Clean/Rebuild/local JVM test task | IMPLEMENTED SUBSET; runtime BLOCKED | `AndroidBuildSession` → existing `CodeTaskService`; typed module/variant actions, offline flags, queue/pre-spawn revalidation and managed Stop |
| Live output/diagnostic presentation | IMPLEMENTED SUBSET | Existing Tasks output and bounded Android diagnostic parsing; no real compiler diagnostic acceptance on absent tools |
| Local test discovery/per-test result explorer | NOT CLAIMED | Typed Gradle unit-test task is not JUnit report discovery or individual test-result acceptance |
| Instrumented tests | NOT IMPLEMENTED / BLOCKED | UI disabled, main refuses the action; requires separately verified app/device/runner |
| APK output association and package identity | IMPLEMENTED SUBSET; final gates passed | Fresh single AGP v3 output + bounded archive/SHA-256 + external aapt badging; source/config fingerprints, fresh-generation association and receipt identity; signature remains unknown |
| APK signature certification/AAB release/signing | NOT CLAIMED | Badging and SHA-256 do not prove trusted signature, store acceptance or release provenance |
| APK installation and launch | IMPLEMENTED SUBSET; final gates passed; runtime BLOCKED | Deployment/launch reservations, native confirmation, private immutable byte staging, online selected serial/API/boot checks and post-await owner/receipt revalidation; real device journey absent |
| ADB devices / offline / unauthorized | IMPLEMENTED SUBSET; runtime BLOCKED | `android-device.ts`; no automatic substitution of another serial; physical devices remain first-class |
| Logcat/screenshot | Existing adapters + final gates passed; runtime BLOCKED | Bounded snapshots, not continuous process-filtered Logcat; trusted project-window owner gate; no personal-log export/upload claim |
| Official AVD inventory/profile/create/delete | Existing adapters + final gates passed; runtime BLOCKED | `android-avd.ts` / `android-virtual-manager.ts`; session-created ownership, native deletion confirmation, no-running-transport check and host-only tool resolution |
| Emulator start/boot/stop/restart | Existing adapters + final gates passed; runtime BLOCKED | Atomic name/port reservations, owned process/ADB boot state, confirmed-exit retention, late-callback guards and per-window stop/restart; protocol/process tests, not real boot |
| Host acceleration readiness | Partial inspection; runtime BLOCKED | Host flags are not an emulator acceleration test; BIOS/Windows features/drivers never changed implicitly |
| Embedded phone display/input | NOT CLAIMED | External official emulator window is the intended baseline; PNG screenshot is not interactive emulation |
| Native Android Kotlin/Java debugging | NOT IMPLEMENTED / BLOCKED | No certified ART/JDWP provider; desktop Java DAP and Flutter debugger do not establish Android source debugging |
| Flutter run/reload/debug | Separate BLOCKED milestone | Existing Flutter adapters retained; no Flutter SDK/emulator acceptance attributed to Session X |
| SDK download/install/cancel | Existing adapter + final gates passed; no install authorized | Server-side plan and explicit review, per-window manager/cancel ownership, bounded caches and canonical-root mutation lock; no license auto-accept/download in this session |

## Versioned compatibility subset

These are the current planner defaults/limits, not a promise that every patch/plugin/project in a release family has passed real integration. Patch-specific AGP selection must be pinned before provisioning. A different Gradle release or unknown AGP stays **unresolved**, even if it might work externally.

| AGP release family | Planner Gradle | JDK to run Gradle | Default Build Tools | Planner maximum compile API | Official source |
|---|---:|---|---:|---:|---|
| 7.4.x stable | 7.5 | Minimum/default 11; planner permits 11–18 for this Gradle | 30.0.3 | 33 | [AGP 7.4 release notes](https://developer.android.com/build/releases/past-releases/agp-7-4-0-release-notes) |
| 8.6.x stable | 8.7 | Minimum/default 17; planner permits 17–21 | 34.0.0 | 35 | [AGP 8.6 release notes](https://developer.android.com/build/releases/past-releases/agp-8-6-0-release-notes) |
| 8.7.x stable | 8.9 | Minimum/default 17; planner permits 17–22 | 34.0.0 | 35 | [AGP 8.7 release notes](https://developer.android.com/build/releases/past-releases/agp-8-7-0-release-notes) |

The JDK upper bounds derive from the selected Gradle runtime compatibility, not a universal AGP ceiling: [Gradle Java compatibility](https://docs.gradle.org/current/userguide/compatibility.html). JDK used to run Gradle, Java source/target compatibility, Kotlin `jvmTarget` and Android API availability are distinct. **Do not prescribe JDK 17 universally.** For the current API-35 AGP-8.7 fixture, a pinned JDK 17 vendor/patch is the conservative proposed choice, not an installed tool.

## Evidence and remaining gates

- The complete final gate passed on the frozen Session X source: typecheck/build exit 0; the exact unit,
  Electron, visual, redaction, calibration and PRD counts and skip reasons are in
  `session-x-evidence/final-gates.json` and `SESSION_X_FINAL_REPORT.md`.
- Three Session X Electron journeys passed: real Android source/resource/manifest/Gradle navigation and
  restart selection; poisoned workspace-tool refusal; and Android window A closing while a real Node
  debugger/AI/file context continues in window B. The existing Android refusal/flavor journey was
  updated to the stricter unresolved-variant contract without weakening refusals.
- Deterministic Gradle/JDK/APK/emulator fixtures and process tests are **not** executable official
  distributions or real Android runtime acceptance. Eight final Electron skips are six genuine mobile/
  debugger environment blockers plus two independent missing-ESLint fixture journeys.
- No Android Studio parity, real APK/device success, official emulator boot, ART/JDWP debugging, verified
  independent backup or installation is earned by this matrix. M10/VAVD-M5 and Flutter M12 remain open.
