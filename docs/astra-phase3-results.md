# Astra 6.3 · Android build and delivery checks

16 December 2026 · Windows 10 x64 · Local development build

## 28 · Android variants and packaging

Warehouse combines a Kotlin activity and Java inventory calculation. It uses AGP 8.7.3, Gradle 8.9, Kotlin 2.0.20, JDK 17, API 35 and Build Tools 34.0.0. The test uses cached tools and dependencies offline. The app declares the region flavors before the tier flavors to catch ordering mistakes. The scanner must still follow the declared dimension order of tier, then region, then build type.

The scanner and task service found eight variants. Static discovery accepts literal Kotlin and Groovy declarations with up to four dimensions and 24 resulting variants. Dynamic expressions and filters need evaluated Gradle metadata. Static discovery does not execute build scripts.

| Output | Observed result |
|---|---|
| freeEastDebug | 813,717-byte APK, package org.sxclaw.warehouse.free.east |
| proWestDebug | 813,713-byte APK, package org.sxclaw.warehouse.pro.west |
| proWestDebug bundle | 719,415 bytes, bundle configuration, manifest and DEX present |
| proEastDebug bundle in Electron | 719,418 bytes. The fresh project produced the same SHA-256 as the previously built project. The card matched an independent read. Switching variants removed the previous result. |
| SDK repair review | The alternate SDK had Build Tools 36.0.0. The UI requested only build-tools;34.0.0. Installation remained disabled pending approval. No SDK download was performed. |

A bundle card requires a single fresh output with a readable archive directory, configuration and base manifest. It shows the relative path, size, entry count and SHA-256. The check does not establish signing, Play eligibility or the runtime behavior of a split APK. Bundles have no direct APK install action. Stale, ambiguous and incomplete artifacts and stopped or failed builds are covered by negative tests.

An initial Electron run produced a valid bundle but dropped the result while Kotlin created temporary session files. The file watcher now identifies generated directory changes separately. A batch that includes a source edit still invalidates readiness. A second failure on a clean project exposed overflow from more than 23 watcher events. The combined event now preserves the hint only if every coalesced change is generated. A 48-directory test verifies that output bursts leave the source status intact and a subsequent build.gradle.kts edit invalidates it. The main process retains its independent source, workspace, trust and file identity checks.

The wrapper status also checks for the parsed Gradle distribution version. A project with usable wrapper properties and no launcher script no longer receives a contradictory warning that all builds are disabled.

## 29–30 · Emulator and APK delivery

A dedicated Pixel 6 Android 15 emulator booted. ADB installed and launched both distinct APKs on this emulator. UI Automator verified the foreground package and the text **Inventory: 1008** for each launch. This checks the Java calculation of 42 × 24 and the Kotlin activity that displays it. The test used ADB for deployment. It did not exercise a physical phone, release signing or Play distribution.

## Windows solution scan follow-up

On the same machine, a generated 102-project .slnx was scanned seven times by each production worker. Each sample starts a new worker. The measurement includes imports, parsing and returning the result. The test alternates the target framework of one project and verifies the change.

| Worker | Samples in milliseconds | Median |
|---|---|---|
| Before separating project declarations | 810, 788, 788, 790, 790, 796, 805 | 790 ms |
| After separating project declarations | 619, 599, 605, 604, 598, 602, 603 | 603 ms |

The 187 ms median reduction is 23.7% for this worker. Whole-IDE startup, compilation and comparisons with other IDEs require separate measurements.

## Test records

- Production compilation, including workspace TypeScript checks, succeeded. A concurrent compilation attempt encountered a locked Windows task helper. The subsequent build ran after the active Gradle task released it.
- The independent offline Gradle matrix passed in 150 seconds. It generated two APKs and one AAB and checked both package names, the activity, bundle entries and size.
- Both production Electron tests passed in two minutes using fresh projects. The repair test stopped before approving any download.
- Concurrent system load exposed an intermittent failure in the task concurrency lease test. One run passed and a subsequent run reported four failed workers. No timeout or concurrency assertion was relaxed. The final isolated run of all 15 selected suites passed 442/442 in 130.81 seconds with native compiler, evaluation and analysis checks enabled. The cause under heavy load remains unconfirmed.

[Repeat the checks](../scripts/astra-bench/README.md#android-variant-checks). This is a subset of the mobile scorecard. No overall IDE ranking or release approval follows from these runs.

## Android inspection and two-device follow-up

16 December 2026, local production build, Windows 10 x64. Both virtual devices used Android 15 API 35 x86_64. AstraWarehouse used a Pixel 6 profile on emulator-5584 and AstraCompact used a Pixel 3a profile on emulator-5586.

| Workflow | What ran | Result and limits |
|---|---|---|
| 31. XML | Rendered stock widgets, a compiled custom OrderBadge and an unsaved night-mode XML edit with an included layout. | Different PNGs for each render. Temporary preview package list restored. Device size and theme coverage is limited to these cases. |
| 32. Compose | Inspected OrderCounter, selected its label on the map, closed the inspector, tapped the interactive preview once and inspected again. | Orders 0 changed to Orders 1. The snapshot itself did not trigger a tap. Rotation and interactive refresh latency were outside this check. |
| 33. JNI | Rendered InvoiceView with two linked native libraries. Ran a separate native probe on AstraCompact. | Native loading required explicit selection. The probe displayed subtotal 42 and removed its APK. No ARM device or managed-to-native breakpoint transition was tested. |
| 34. Layout inspector | Searched the running XML app for id/hello. Located an intentionally small, unlabeled Warehouse ImageButton. | Found the TextView and highlighted the button at 63 by 63 px, 24 by 24 dp. Both the size and label warnings appeared. The accessibility tree can merge nodes. Visible bounds can differ from the effective touch area. |
| 35. Performance | Collected short main-process CPU, memory and frame samples from both emulators. Repeated with Warehouse absent from AstraCompact. | Both samples had valid CPU and memory. The missing app produced an install diagnostic and blank counters only for AstraCompact. A single frame per sample in the first run is insufficient to compare speed. Battery attribution and controlled regression benchmarks remain open. |
| 36. Parallel tests | Used the SXCLAW dialog to run the installed sample instrumentation on both emulators. | Both runners returned OK (2 tests). Individual durations were 3.4 s and 2.8 s. The result dialog kept separate expandable output for each device. |

### Verification record

- npm run build passed the workspace type checks and production compilation. No installer was packaged or uploaded.
- The selected ten Android suites passed 106/106 in 100.29 s with the emulator and both compiled layout fixtures enabled. Each separate device-check run also passed 11/11. These suites overlap.
- The final production Electron walkthrough in tests/e2e/android-inspector.spec.ts passed in 58.8 s. The harness matched both AVD names and automated approval only for the exact pair of sample runners. The app used its real IPC, ADB, installed test APKs and emulator processes. The native confirmation click itself was simulated.
- Both dedicated emulators were stopped after the run. No physical phone was tested. These checks cover specific mobile workflows and do not certify a public release.

[Android walkthrough](../examples/phase3/README.md). The local evidence folder beside report.txt contains xml.png, compose.png, warning.png, pair.png, performance.png, isolation.png and four layout renderings. The hierarchy filters sensitive fields. Screenshots can still show visible screen contents, so only use disposable sample data for shared captures.

## Kotlin formatting comparison

The SXCLAW formatter service invoked ktfmt 0.65.1 with Kotlin style. Android Studio Rabbit 3 (AI-262.10968.63.2623.17128235) invoked format.bat with -allowDefaults. Each pass read the same generated 120-method source file. Every first pass had to change the file and preserve its non-whitespace characters. The repeat pass had to keep the exact first result. Five rounds alternated order. Both passed. [Raw samples](astra-phase3-kotlin.json).

| File-to-file operation | SXCLAW median [range], ms | Android Studio CLI median [range], ms |
|---|---|---|
| Format | 83 [64-107] | 23947 [18440-26976] |
| Repeat on formatted file | 85 [58-115] | 20150 [14334-28869] |

This measures two automation paths. The SXCLAW service was loaded in the test process. Android Studio launched a JVM per invocation. Other development jobs overlapped this run. The IDE logged an index fallback warning. A preliminary invocation without a style skipped the file and failed verification. Another preliminary run failed on Windows command quoting. Neither failed run contributes a sample. The benchmark has no open-editor or build-speed comparison and does not test compiler correctness.

### Comparison across three products

- VS Code. The earlier five-round follow-up found a lower median for repeat completion in SXCLAW (3.0 vs 13.9 ms). VS Code resolved first cross-file definitions sooner (1805.9 vs 2920.3 ms) and repeated references sooner (47.4 vs 85 ms).
- Visual Studio. The launch-through-build baseline favored Visual Studio. Even the later SXCLAW follow-up medians of 16.015 s for first build and 15.165 s for rebuild were above the prior Visual Studio results of 7.409 s and 4.190 s. The SXCLAW route included extra workspace and trust steps.
- Android Studio. The command-line formatting comparison above does not establish a faster mobile IDE. Device inspection and profiling have only been exercised in SXCLAW.
- Conclusion. These measurements show specific strengths and specific deficits. There is no overall victory across the 39 workflows. Keep the earlier raw samples separate from this run.

## 35 and 37 follow-up. Battery measurements and device reconnect

SXCLAW now shows per-UID battery estimates, app CPU time, foreground time, device charge level and time on battery in the performance dialog. The app reads the selected device without resetting its counters. A per-device baseline survives closing the dialog and is checked against package, UID and accounting window on the next sample. An unavailable or ambiguous estimate stays blank. Physical sampling requires an explicit confirmation and a running debug app on an authorized device. The touch and paired test controls retain their emulator-only restrictions.

A new PowerLab project built its debug APK offline in 55 seconds with 31 Gradle tasks. It allocates 16 MiB and runs a bounded foreground loop. During the Electron walkthrough on AstraWarehouse, SXCLAW launched the app, set a baseline, closed the dialog, tapped the workload button in the preview, measured again, and cleared the baseline.

| Main process | Before | During workload |
|---|---|---|
| CPU | 0% | 38% |
| PSS | 28.3 MiB | 49.1 MiB |
| Java heap | 8.1 MiB | 24.1 MiB |

Android reported a simulated difference of 0.00055 mAh over 13.1 s of discharge time. This tests collection and presentation on an API 35 x86_64 virtual device. The value cannot predict a physical phone's energy use. Android may delay attribution. A longer hardware run would be needed to attribute an energy regression.

The first attempt was obstructed by an Android startup ANR for the sample app. The focus guard refused to send input while the dialog covered the target. After restarting the sample, a full 1.1-minute production Electron test passed with the numerical changes above, plus XML inspection, Compose interaction and the missing-label diagnostic. The production build and 16 targeted tests passed. Mock device tests covered a blocked unauthorized serial, selected hardware routing and reconnection. Only virtual hardware was available for live tests. No phone install, USB disconnect or hardware debugger session has been counted as verified.

Local evidence includes android-evidence/battery.png and android-evidence/load.png. For reproduction, follow [Power Lab](../examples/phase3/README.md#power-lab). See [Android dumpsys](https://developer.android.com/tools/dumpsys) and [command-line formatting](https://www.jetbrains.com/help/idea/command-line-formatter.html).

For a second test, ADB reconnected only the dedicated emulator. The serial disappeared from the device list and returned with a new transport. After stopping both sample apps, the complete Electron test passed again in 1.1 minutes. CPU rose from 0% to 39%, PSS from 27.5 to 48.2 MiB and Java heap from 8.1 to 24.1 MiB. Android estimated 0.00058 mAh over 13.7 seconds of simulated discharge. See android-evidence/reconnect-battery.png. The two passes are functional checks, not a hardware benchmark. The emulator reported high frame delays in both runs.
