# Session X — acceptance and evidence map

**Status: independently feasible scope COMPLETE; Android runtime acceptance ENVIRONMENT-BLOCKED.** The
complete final source-level gate passed. Real Android Gradle/APK compilation, JVM/instrumented testing,
device deployment, official emulator boot and Java/Kotlin/native Android debugging remain blocked because
the official prerequisites are absent. A real Electron journey or scripted protocol test is not Android
runtime acceptance.

Exact final counts, exit codes, skip reasons and frozen hashes: `session-x-evidence/final-gates.json`.
Narrative evidence: `SESSION_X_FINAL_REPORT.md`, `ANDROID_CAPABILITY_MATRIX.md`,
`ANDROID_GRADLE_WORKFLOW.md`.

## Repository protection

| Requirement | Evidence | Acceptance |
|---|---|---|
| X-GIT-01/02 | `SESSION_X_GIT_RECOVERY.md`, `session-x-evidence/git-disk-audit.json` | **PASS** — read-only root/gitdir/HEAD/ref/index/file/object/disk inventory; pack/object recoverability not certified |
| X-GIT-03 | No gc/prune/clean/reset/reflog expiry/staging/commit was executed | **PASS** — all temp objects and unknown recovery material preserved |
| X-GIT-04 | Names/counts only for `.env`, keys and session-profile paths | **PASS** — no credential values or arbitrary Git blobs read |
| X-GIT-05 | Independent full source+Git backup plan, ≥21 GiB destination | **PASS (plan)** — no backup/baseline/cleanup performed or authorized |

## Android project and Explorer

| Requirement | Evidence | Acceptance |
|---|---|---|
| X-PROJ-01/02 | `android-project.ts`, `android-project.test.ts`, `android-metadata.test.ts` | **PASS** — bounded literal Android app/library modules, scoped ids, multi-module and safe directory mappings; non-Android Gradle distinguished |
| X-PROJ-03/07 | `CodeProjectHierarchy.tsx`, `android-selection.ts`, `session-x-android.spec.ts` | **PASS** — real Electron opened Java/Kotlin/resource/asset/manifest/Gradle/unit/instrumented sources; module/release selection survived restart |
| X-PROJ-04 | `variantState`, `variantCandidates`, notes | **PASS** — flavors/dynamic settings/conventions are unresolved; candidates are not runnable variants |
| X-PROJ-05/06 | Canonical no-link bounded descriptor/DSL/XML tests, poisoned-workspace E2E | **PASS** — malformed/oversized/escaping/linked metadata refuses; passive discovery runs no Gradle/Java/wrapper |

## SDK/JDK/Gradle

| Requirement | Evidence | Acceptance |
|---|---|---|
| X-SDK-01..04/06 | `android-toolchain.ts`, focused tests, passive host/UI states | **PASS (readiness)** — JDK, platform, Build Tools, Platform Tools/ADB, emulator, image and AVD are separate; missing tools have precise blockers, not fabricated values |
| X-SDK-05 | `android-gradle.ts` versioned matrix/tests | **PASS** — AGP 7.4/8.6/8.7 conservative tuples; unknown/incompatible combinations blocked; not universal compatibility |
| X-SDK-07 | No external acquisition/license/system changes | **PASS** — informational plan only |
| X-GRADLE-01/02 | Strict URL/checksum/cache/distribution/extracted-byte tests | **PASS** — missing distribution never invokes wrapper/bootstrap; offline flags are not an OS sandbox |
| X-GRADLE-03/04 | `runAndroidToCompletion`, queued trust/environment/metadata revalidation | **PASS** — typed module-qualified actions through existing managed runner; generic installDebug bypass refused |
| X-GRADLE-05/06 | Genuine Gradle Android build/compile failure | **BLOCKED** — no runnable JDK/SDK/verified Gradle; planner fixtures are not runtime acceptance |
| X-GRADLE-07 | `android-build-session.test.ts`, `android-artifact.test.ts` | **PASS (source-level)** — failed/cancelled builds publish no APK; fresh AGP association, source fingerprints, receipt/hash/staged identity and cancellation guards tested |

## APK and device mutation boundaries

APK metadata comes from one bounded fresh AGP v3 output plus external `aapt dump badging`, never a
filename. Signature remains **unknown**. Installation is reserved, native-confirmed, staged as immutable
private bytes and rechecked after every await; launch requires the successful-install receipt. These
paths are unit/process/E2E verified but **not exercised against a real APK/device**.

| Requirement | Evidence | Acceptance |
|---|---|---|
| X-ADB-01/03 | `android-device.ts` + malformed/unauthorized/offline/boot/API tests | **PASS (refusal/readiness)** — no automatic replacement serial; no physical device paired/deployed |
| X-ADB-02 | Real ADB enumeration | **BLOCKED** — ADB absent |
| X-AVD-01/02/03 | Existing AVD parser/host readiness + final-gate ownership tests | **PASS (fixture/readiness)** — real installed AVD/acceleration acceptance absent |
| X-AVD-04 | Emulator service waits for observed boot; late events/stops guarded | **PASS (process/protocol)**; real official boot **BLOCKED** |
| X-AVD-05 | Genuine APK install/launch | **BLOCKED** — no real artifact/device |
| X-AVD-06 | No decorative phone substituted | **PASS** — M10/VAVD-M5 remain incomplete |

AVD start reserves name/port before awaits. Unconfirmed exit retains child/PID ownership and reports
failure. Per-window authority controls Stop/restart; context changes cannot stop another SDK's process.
Deletion is restricted to session-created AVDs with native confirmation, no live emulator transport and
conservative external-use refusal. No existing AVD was deleted.

## Tests, debugging and multi-window

| Requirement | Evidence | Acceptance |
|---|---|---|
| X-TEST-01 | Separate actual `test` and `androidTest` source groups | **PASS (metadata)** — source roots are not executable test cases |
| X-TEST-02/03 | Typed local JVM task planning, explicit instrumented blocker | Real Android/JVM/device test execution **BLOCKED**; no missing test called passed |
| X-DEBUG-01/02 | No Java/Kotlin Android DAP advertised | **PASS (honesty)** — ADB/logcat, native and Flutter debuggers are separate; no fake breakpoint/locals |
| X-WIN-01..04 | `session-x-android.spec.ts`, Android selection/generation tests, require owner scoping | **PASS** — Android A closure preserves Node B's real debugger, AI/file context and chat; poisoned probes refused |

## Regression and final quality gates

The final chain ran `npm run typecheck`, `npm test`, `npm run build`, all Playwright Electron/UI tests, then
`visual:compare`, `redaction-gate`, `calibration` and `prd:coverage`.

| Gate | Exact final result |
|---|---|
| Typecheck | exit 0 |
| Unit | **5,790 passed + 6 skipped**; 455 files passed + 4 skipped (459 total); 358.85 s |
| Build | exit 0; main 2,838,431 B, preload 594,772 B, renderer entry 2,358,122 B, Code 1,514,024 B, Monaco 7,666,972 B |
| Electron/UI | **169 passed, 0 failed, 8 skipped**, 177 total; 27.4 m; no retries/flaky |
| Visual | **23/23**, max changed ratio **0.00421**, approved baseline unchanged |
| Redaction | 108 files / 36,329,214 B / 4 canaries; zero matches |
| Calibration | **INSUFFICIENT-EVIDENCE 19/60**; gates not earned |
| PRD structure | 115 groups / 30 backlog; not feature acceptance |

Source receipt: **1,466 TS/TSX/CSS/HTML/JSON/MJS/JS source/test files**, SHA-256, unchanged between the
pre-gate snapshot and final verification. Exact counts and skip identities are in
`session-x-evidence/final-gates.json`; raw logs and failed-attempt evidence are retained beside it.

Known eight Electron skips are **not passes**:

| Test | Reason |
|---|---|
| `android.spec.ts` real device build/install/launch/logcat | no Java/ADB/Android SDK |
| `android.spec.ts` virtual device create/boot/screenshot/stop/delete | no Java/ADB/Android SDK |
| `android.spec.ts` Flutter managed-emulator journey | no Java/ADB/Android SDK/Flutter |
| `flutter-debug.spec.ts` real Flutter DAP on emulator | same |
| `dotnet-debug.spec.ts` real .NET debugger | no .NET SDK/NetCoreDbg |
| `native-debug.spec.ts` real native debugger | no compiler/cmake/lldb-dap/GDB |
| `lint.spec.ts` real ESLint journey | missing ESLint fixture |
| `diagnostics-ownership.spec.ts` ESLint/LSP ownership | same missing ESLint fixture |

Attempt 1 failed two test-fixture/measurement checks: the compiled-refusal Android fixture lacked the
module build file required by the stricter parser, and the inline performance measurement sampled the
Explorer during a transient remount. Targeted rerun was 2/2. Attempt 2 then failed a checkpoint review
test race (the external write preceded the reopened review token, so the product correctly used the new
bytes as its baseline) and one soak Stop transition under accumulated suite load. The checkpoint test now
waits for the new token; the unchanged soak passed four consecutive isolated/repeated runs. Attempt 2's raw
log/JSON are retained; attempt 1's exact failure text and repair are recorded because its raw output was
overwritten by the mandated rerun.

Attempt 3's Electron run was clean (169/8) but its auxiliary visual view 23 was captured at a remembered
wrong window size. The shared auxiliary capture now fixes the exact 1440×812 outer/1424×773 content
baseline and uses BrowserWindow capture rather than a stalling redundant CDP screenshot. Targeted visual
comparison is 23/23 with no baseline approval. Because this changed test source, a new complete gate was
required; only the final rerun on the unchanged final tree is accepted.

X-REG-01..08 are covered by the existing real MSVC/CMake/CTest, Node/Python, .NET readiness, AI,
extension, visual and two-window regressions in that same complete run. No Android target was compiled.

## Remaining blockers / not complete

- Real Gradle configuration/build/compiler diagnostics and local Android JVM tests.
- Real APK artifact, signature, install/launch, logcat/screenshot on a device.
- Official emulator acceleration check, cold boot, boot-complete evidence and deployment.
- Java/Kotlin Android debugging; evaluated AGP model/dependency graph; Android semantic LSP.
- Instrumented test runner/test-case explorer.
- M10, VAVD-M5, M11 and Flutter M12 remain incomplete.
- Independent Git backup, baseline commit and any object cleanup remain unauthorized.

The independently feasible Session X definition of done is satisfied; the mobile runtime gates are not.
