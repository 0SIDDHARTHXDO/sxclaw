# Optional real portable JDK21 acceptance

This is a **network acceptance test**, not an ordinary unit test. `apps/desktop/src/main/project-setup-acceptance.real.test.ts` is skipped unless **`SXCLAW_REAL_JDK21_ACCEPTANCE=1`** is explicitly set for the test process. Never add that flag to routine suite/CI defaults. Windows x64 only; test retries/repeats are disabled. Allow up to 10 minutes for the command.

## Explicit opt-in command (Git Bash)

```bash
SXCLAW_REAL_JDK21_ACCEPTANCE=1 C:/Users/SIDHU/.sxclaw-build-node/node.exe D:/NEWAP/node_modules/vitest/vitest.mjs run apps/desktop/src/main/project-setup-acceptance.real.test.ts --root D:/NEWAP --config D:/NEWAP/vitest.config.ts --configLoader runner --no-cache --no-file-parallelism --maxWorkers 1 --retry 0 --reporter verbose
```

Without the environment flag, the same command only checks collection and reports the test skipped; it does not download.

## Boundaries and assertions

- Uses the real `ProjectSetupService` and `ProvisioningService`, real `openDatabase` in a new temporary directory, real fetch/download/extraction/hash checks, and real native `java.exe`/`javac.exe` probes. Observers call through without substituting responses/results.
- Java-only detection and `discoverExisting: () => null` prevent borrowing an installed JDK. `currentScope` returns only the fixed trusted fixture workspace/user/owner. A minimal Android manifest makes separate Android license consent visible, but **only JDK21 is approved**, with **no Android license accepted**.
- Planning and decline must leave the fixture inventory unchanged, with zero network/provision/probe calls and no store. The explicitly asserted SQLite decline decision is the sole expected decline write.
- Records explicit fixture decisions in `permission_decisions` (`project-setup:real-jdk21-fixture`), not a fictitious production UI interaction or remembered global grant. Retains the exact decision rows in the receipt.
- Consumes the unchanged vetted Temurin 21.0.13 manifest, exact official release URL, pinned SHA-256, expected 205,421,281 bytes, and existing trusted-host/redirect checks. The publisher checksum-sidecar URL is preserved as provenance, not fetched to redefine trust. No network workaround or checksum retry.
- Requires staged native Java and javac probes from scratch outside the archive/staged tree; checks committed `JAVA_HOME`, metadata and native versions again. Re-review must remain ready with one installation/one GET and no repeated download or probe. Owner invalidation must empty environment/toolchain snapshots.
- Requires the bundled-runtime manifest to contain no JDK. Does not hydrate bundled runtimes or upload any archive/data.
- All installation, extraction, probe, database and runtime-state files stay under one newly owned temp directory. Only worker-local temp/home environment values are changed and restored; no global environment, registry, existing current-user store, package manager, system installation, app launch, UI or key operations.
- Saves timestamped `jdk-acceptance-*.json` receipts **before** removing only its owned temp directory. A cleanup failure is reported with the retained path. CDN query credentials are omitted; release source, host/path, HTTP result, exact exception/cause, actual byte count, checksum, native output, decisions and checks remain in evidence.

## Result

The single authorized run **passed** on 2026-11-10 (13:49:06–13:50:14 UTC), using stable Node v24.22.1. Test duration: 67.762 seconds; command duration: 71.02 seconds. No retries.

- Authoritative receipt: `jdk-acceptance-2026-11-10T13-49-06-672Z.json`; raw runner output: `jdk-acceptance-run.log`.
- Default-off collection: one skipped test (`jdk-acceptance-default-skip.log`). Node TypeScript check also passed (`tsc --noEmit -p D:/NEWAP/tsconfig.node.json`).
- All nine receipt checks passed. Planning/decline made zero network/install/probe calls; SQLite retained separate denied/confirmed fixture decisions. Only JDK21 was selected, with no Android license acceptance.
- One GET downloaded **205,421,281 bytes**, SHA-256 **`a4dbaa05fca4bd89d84584e58c459bd732efebb1722af80ab13c6516832004f9`**. Two HEAD requests resolved the unchanged official GitHub source to its approved release CDN. Both staged and committed native Java/javac probes returned **21.0.13**, exit 0.
- Re-review stayed ready without another install/download/probe. Owner invalidation produced empty environment/toolchain snapshots. Worker environment was restored. No bundled JDK or external upload.
- Receipts were saved before deleting only `C:\Users\SIDHU\AppData\Local\Temp\sxclaw-jdk21-mLDxRK`; cleanup succeeded.
- Non-fatal observation retained in the raw log: `MaxListenersExceededWarning: ... 11 error listeners added to [WriteStream]`. No source modification or warning suppression was made. The downloader's drain-wait path registers repeated error listeners; this is a separate follow-up, not an integrity failure.

A future network failure must remain a failed/unverified acceptance, never a pass or proof that the JDK was installed.
