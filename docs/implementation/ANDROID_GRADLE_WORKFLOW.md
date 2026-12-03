# Android Gradle workflow — Session X supported subset

**2026-11-05 · Session X final gates passed; real Android execution remains environment-blocked.** This describes the source-level path and its limits, not a command to install/run tools or a runtime acceptance receipt.

## 1. Ownership and data flow

`android-project.ts` supplies passive project/module facts to the existing development model and `CodeProjectHierarchy.tsx`. `android-selection.ts` persists workspace-scoped project/module/variant/serial selection. `CodeAndroidPanel.tsx` requests readiness and typed actions through preload/IPC; main resolves the sender's `AndroidBuildSession`, which delegates execution to **the existing** `CodeTaskService.runAndroidToCompletion`.

There is no second terminal/build runner. Task IDs, genuine stdout/stderr, queue state, cancellation and process-tree cleanup belong to the existing task service. Android's panel links to Tasks for live output and does not invent progress percentages. UI generation guards discard responses after source/selection/workspace changes, including A→B→A; privileged checks must independently enforce the same boundary.

## 2. Passive discovery and honest variants

Supported metadata includes literal Groovy/Kotlin DSL Android plugin/module declarations, project-directory mappings, namespace/application ID, SDK levels, conventional source/resource/asset/manifest roots and generated-source labels. Static declarations are not an evaluated AGP graph. Comments/strings must not create declarations; malformed/oversized/linked paths are bounded/refused.

`ANDROID_MODEL_LIMITS` currently caps one metadata file at 512 KiB, a scan at 4 MiB, tokens at 24,000, directory depth at 6, directory entries at 2,000/12,000 total, projects at 10 and modules at 30. Truncation/unsupported syntax is surfaced as partial/unresolved information rather than silently producing full capability.

Unflavoured literal build types may be offered as static targets. Product flavors/dimensions, dynamic filtering/control flow, conventions, unresolved aliases/version catalogs, composite builds and custom source-set evaluation remain unresolved. Candidate names are for display only; do not generate a guessed executable flavor matrix.

## 3. Readiness is not build success

`android-gradle.ts::planAndroidGradleExecution` is passive: it must not run Java, Gradle, wrapper scripts or downloaders. It derives:

1. Canonical workspace/project/module identity and a currently supported variant/action.
2. Explicit JDK installation from `JAVA_HOME`, release metadata, native `java` and `javac` presence. No arbitrary PATH Java is executed by this planner.
3. A supported AGP/Gradle/JDK tuple and separate compile platform/Build Tools requirements.
4. SDK selection consistency with supported `local.properties`; a conflicting `sdk.dir` does not validate one SDK while Gradle uses another.
5. Exact local Gradle distribution provenance from retained archive plus extracted files.
6. Typed argv, actual project working directory, sanitized environment, blockers/notes and a configuration fingerprint.

Current compatibility is AGP 7.4.x → Gradle 7.5/JDK 11 minimum/Build Tools 30.0.3; AGP 8.6.x → Gradle 8.7/JDK 17 minimum/Build Tools 34.0.0; AGP 8.7.x → Gradle 8.9/JDK 17 minimum/Build Tools 34.0.0. Exact JVM ranges and API limits are in [ANDROID_CAPABILITY_MATRIX.md](ANDROID_CAPABILITY_MATRIX.md). Unknown combinations are unresolved; **JDK 17 is not universal**.

Official references: [AGP 7.4](https://developer.android.com/build/releases/past-releases/agp-7-4-0-release-notes), [AGP 8.6](https://developer.android.com/build/releases/past-releases/agp-8-6-0-release-notes), [AGP 8.7](https://developer.android.com/build/releases/past-releases/agp-8-7-0-release-notes), [Gradle Java runtime compatibility](https://docs.gradle.org/current/userguide/compatibility.html).

## 4. Wrapper/distribution policy

The checked-in wrapper properties describe the intended distribution; SXCLAW does **not** blindly execute `gradlew`, `gradlew.bat` or an unverified wrapper JAR.

- Only an exact supported HTTPS `services.gradle.org/distributions/gradle-<version>-bin.zip` or `downloads.gradle.org/...` URL (or `-all.zip`) and `distributionSha256Sum` are accepted. Credentials, query/fragment overrides, duplicate/unsupported properties and escaping cache settings are refused.
- A complete existing `GRADLE_HOME` or wrapper-cache extraction must retain the corresponding ZIP. Its SHA-256 must match the reviewed wrapper pin; extracted files are checked against the archive, including required launcher/core/plugin files. Unexpected extra files/init scripts, changed bytes, unsafe paths and incomplete distributions are refused.
- `~/.gradle/caches/9.3.1`, another version-named directory or `.zip.ok` marker is **not an installation or provenance receipt**. The application does not bootstrap a missing distribution automatically.
- Archive verification limits currently include 768 MiB compressed input, 2 GiB total expanded data, 128 MiB per entry and 30,000 entries. These are implementation caps, **not official package sizes or a disk budget**.
- Matching a workspace-provided checksum proves correspondence to that pin, not independent vendor authenticity. A future approved acquisition must verify the vendor checksum/provenance independently and retain that evidence. See [SESSION_X_INSTALLATION_APPROVAL.md](SESSION_X_INSTALLATION_APPROVAL.md).

## 5. Typed actions and execution

For a selected module Gradle path `:app` and static variant `debug`:

| User action | Planned Gradle tasks | Acceptance boundary |
|---|---|---|
| Build variant / assemble | `:app:assembleDebug` | Build only; no implicit device deployment |
| Rebuild | `:app:clean`, `:app:assembleDebug` | Cleans selected module build outputs; not a cache/Git cleanup |
| Clean | `:app:clean` | No successful artifact receipt produced |
| Local JVM tests | `:app:testDebugUnitTest` | Genuine task result required; no device, no per-test explorer claim |
| Instrumented tests | Refused/disabled | Verified device/runner workflow not implemented |
| Install / launch | Separate device handlers | Never accepted as generic Gradle build task strings |

Main derives a native Java executable and invokes the verified local Gradle launcher class with explicit argv and project cwd. The renderer does not submit an executable, free-form command or arbitrary Gradle task. The child receives a composed environment, not a global PATH change. Inherited Java/Gradle agent/options injection is stripped; unsupported daemon-JVM criteria, ambiguous SDK configuration and unreviewed user-home init scripts block planning.

The managed runner replans before spawn, including after queueing; workspace trust, root, environment, target identity, argv and metadata fingerprint must still match. Failed/cancelled builds do not inspect or return surviving APKs. Window close/workspace change aborts the owned Android run and discards its late result. Cancellation, source change, receipt replacement, replay, relink/growth and concurrent build/install races are covered by the final unit/process and Electron gates.

### Network boundary — do not overclaim

Planned flags include `--offline`, `--no-daemon`, `-Dorg.gradle.java.installations.auto-download=false` and `-Pandroid.builder.sdkDownload=false`. They prevent supported **Gradle-managed** dependency/toolchain bootstrap paths; they are **not an OS network sandbox**. A trusted Gradle script, plugin, JVM initializer or child process can perform arbitrary user-account filesystem/network actions. Workspace trust authorizes disclosed project execution, not independent SDK installation, license acceptance, signing or publication. Offline dependency incompleteness must fail honestly, not trigger a repair download.

## 6. APK → device boundary (implemented; runtime blocked)

The current inspection path associates one APK with AGP `output-metadata.json`, requires archive structure, uses official `aapt dump badging` for package/launcher/minimum API, and records SHA-256. A filename, exit zero or surviving old APK is not by itself fresh build evidence. Badging/hash does not certify an APK's signature or publisher.

The implemented sequence is:

1. Bind successful build to current source/configuration generation and exact inspected receipt.
2. Reserve that deployment action; reject a concurrent build/receipt replacement and late canceled callbacks.
3. Show native confirmation for the exact artifact/package and selected serial; cancellation causes zero device mutation.
4. Stage an immutable verified APK copy without following links, using bounded descriptor reads/hash checks. Keep the staged bytes tied to the approved receipt.
5. Verify the explicitly selected device is online/authorized; for emulator wait for boot, and verify minimum API compatibility. Recheck window/root/trust/context/receipt after asynchronous probes immediately before install.
6. Run serial-targeted ADB installation, retain a receipt only for the actual successfully installed artifact, and use its launcher identity. A changed/disconnected target is not replaced automatically.
7. Dispose staging and owned processes safely. Preserve the source/build artifacts on failure; never uninstall another app or wipe data as automatic repair.

Security findings and their closure status are in [SESSION_X_ASTRA_REVIEW_BRIEF.md](SESSION_X_ASTRA_REVIEW_BRIEF.md). Per-window AVD/SDK mutation gates are implemented and covered by final gates. No real APK install, official emulator boot or ART/JDWP debugging has been accepted on this host.

## 7. Validation required before promotion

Parser/planner tests use explicitly non-runtime fixtures. `session-x-android.spec.ts` passed in the final Electron run, exercising real navigation/restart selection, blocked actions/poisoned probe refusal and cross-window regression, not real mobile compilation. The complete final gate and exact skip identities are recorded in `session-x-evidence/final-gates.json`; overlapping focused runs are not additive and screenshots are not test receipts.
