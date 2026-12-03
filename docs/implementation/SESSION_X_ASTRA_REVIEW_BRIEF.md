# Session X — critical architecture review brief

**2026-11-05 · Final security review; all identified source-level findings closed and final-gate verified; Android runtime acceptance remains BLOCKED.** This brief contains only high-risk Git, toolchain, Gradle, deployment and emulator findings. It is not the final report, a new model-selection instruction or Android runtime acceptance. No arbitrary provider/model changes were made by this review.

## Closure summary

| Finding | Final source status | Evidence boundary |
|---|---|---|
| APK identity across asynchronous boundaries | Reservation/exact receipt/immutable staging/post-await rechecks implemented | Unit/process/E2E final gates; no real ADB install |
| Restricted-mode ADB/SDK/tool execution | Trust/owner gates, host-only resolver and post-await context checks implemented | Poisoned-workspace Electron journey; no installed ADB |
| Emulator/AVD ownership and confirmed exit | Atomic reservations, retained ownership, late-callback guards, native deletion consent implemented | Process/protocol tests; no official emulator boot |
| SDK manager lifecycle/cross-window mutation | Owner-addressable cancel, canonical-root lock, bounded caches and cleanup implemented | Final unit/E2E gates; no SDK download/install authorized |
| Gradle download/trust/sandbox boundary | No wrapper bootstrap; retained digest/extracted-byte verification and typed managed execution retained | Final gates; no runnable distribution or genuine build |
| Git recovery material | Read-only audit/backup plan only; nothing cleaned or committed | Historical observation, not a current consistent snapshot |

The final exact counts, skip identities and frozen hashes are in `session-x-evidence/final-gates.json` and
`SESSION_X_FINAL_REPORT.md`. No Android runtime pass is implied by these source-level closures.

## P0 — preserve repository recovery material before large provisioning

`SESSION_X_GIT_RECOVERY.md` and `session-x-evidence/git-disk-audit.json` govern the accepted observations. Unborn HEAD/no refs does not establish that historical recovery is impossible; Git's 179 temporary/garbage entries are not proven disposable. Full source-plus-Git backup requires an independently approved destination with **at least 21 GiB available**, then protected counts/hashes/readability verification. Source-volume free space was **34.19 GiB** at observation and must be remeasured. No backup, cleanup, commit, repair or installation is approved here.

**Required closure:** record separately authorized verified independent backup before provisioning the emulator/image; retain all `.git` and ignored sensitive/recovery material. Do not reclaim Git objects as an installation prerequisite.

## P1 — approved APK identity must survive every asynchronous boundary

Reviewed integration locations: `apps/desktop/src/main/index.ts` Android install/launch handlers; `android-build-session.ts::artifactForInstall/build/installed`; `android-artifact.ts::inspectBuiltAndroidApk/androidArtifactHash`.

The inspected version captured receipt A for native confirmation, then called a second artifact lookup without checking that its returned identity was still A. A concurrent build could validate/install B under A's approval, with mismatch detected only after mutation. Hashing before a potentially long online/API/boot probe left another mutable-file window. Main has accepted the issue and is integrating expected-receipt checks, an action reservation, immutable verified APK staging and source/configuration fingerprinting.

**Pending closure tests:** replace artifact/build while the dialog is open; change root/trust/SDK during hashing or online checks; cancel during inspection; replace/relink/grow the file; replay receipt; concurrent install/build. All denied/stale cases must create **zero ADB install/launch**, not merely return an error after mutation. Final guards must include generation, cancellation, trust and exact approved hash immediately before spawn. Launch receipts must bind actual successful installation, not current filenames or static source-manifest guesses.

**Bounds follow-up:** size-check plus `readFileSync` is not a hard bounded metadata read; output directory `readdirSync` can allocate unbounded entries. Approved staging/inspection should use bounded descriptor reads, canonical no-link checks and capped enumeration. An unchanged APK hash alone does not prove freshness after source changes or a successful no-op build.

Status: **RESOLVED IN FINAL SOURCE; SOURCE-LEVEL GATES VERIFIED**. No real APK/device journey exists.

## P1 — Restricted-mode outward calls require broker gates

Reviewed locations: `index.ts` `androidLogcat`, `androidScreenshot`, emulator start/stop/restart and SDK selection helpers; `android-toolchain.ts::findAndroidSdkRoot`.

Logcat/screenshots still execute ADB and can start its server. The inspected handlers lacked trust/owner checks, while SDK layout could consume workspace `local.properties` and supply `layout.adbPath` without the PATH resolver's workspace-executable exclusion. Without an environment override, a repository-local fake SDK can turn a nominal read into process execution from Restricted Mode.

**Closure implemented:** each outward device/tool operation is gated before any process/probe; canonical host tool identity, caller window/workspace and selected device are bound; context is rechecked after awaits; events are owner-scoped. UI disablement is not treated as consent.

Status: **RESOLVED IN FINAL SOURCE**. Poisoned-workspace refusal and owner-scoped device controls passed the final Electron gate.

## P1 — emulator ownership persists until confirmed exit; AVD deletion is not registration lookup

Reviewed locations: `android-emulator.ts::stop/shutdown/#watchBoot`; `android-virtual-manager.ts::#emulatorService/#mutate/deleteAvd`; `android-avd.ts::remove`.

- The inspected stop/shutdown code cleared PID/child and reported stopped even if termination/exit waits failed. This drops ownership and lets replacement/deletion proceed while the process may live.
- Boot polling needs post-await record-generation/phase checks; a late response must not change `stopping` back to `running`.
- Choosing a service through current environment can make an owner unable to Stop its old context after SDK/AVD environment change. Capture the owner service/lease independently of current selection.
- Delete checked only managed running records and whether a name was registered. That does not prove an AVD is owned/adopted or unused by an external emulator. A renderer `confirmed:true` is not a native destructive-action approval.

**Closure tests now in final source:** failed tree-kill/exit wait retains live ownership; stale boot callback after stop/restart; two windows sharing SDK/name; owner close and environment switch; external registered/running AVD; changed `.ini` path; pending create/delete across trust/root change. Deletion requires session ownership, native data-loss confirmation and no live emulator transport. No global ADB/unrelated emulator process is killed as repair.

Status: **OWNERSHIP/LIFECYCLE FIXES IMPLEMENTED AND FINAL-GATE VERIFIED**. No official emulator boot/stop acceptance exists on the host.

## P1 — SDK install ownership, cancellation and shared-root serialization

Reviewed locations: `index.ts` `androidSdkCaches/androidSdkManager` and window/workspace disposal; `android-sdk.ts::install/cancel/shutdown`.

Per-window caches prevent one window from trivially borrowing another plan, but a cache alone does not provide lifecycle ownership. In the reviewed version, old managers remained until app quit; environment changes made the current manager lookup reject before reaching cancellation. Separate managers could mutate the same canonical SDK root concurrently because `#active` is per instance. Unbounded retained managers/plans also need caps and expiry/cleanup.

**Closure implemented:** cancellation is owner-addressable independently of current environment; owner departure cleans up; a canonical SDK-root mutation lease is shared across windows; caches are bounded. Native plan identity is scoped to exact packages/root/owner. No download, license acceptance or install occurs from passive readiness.

Status: **IMPLEMENTED AND FINAL-GATE VERIFIED**. No download, license acceptance or install occurs from readiness.

## Gradle boundary that must not be weakened

`android-gradle.ts` uses typed module/variant tasks, project trust, canonical paths, exact supported AGP/Gradle/JDK tuples, retained ZIP hash/extracted-byte verification and pre-spawn revalidation through the existing task owner. Keep these boundaries; deterministic protocol fixtures must not masquerade as genuine tools.

- `~/.gradle/caches/<version>`/`.zip.ok` is not an installed verified Gradle distribution.
- A checksum supplied by a trusted project is not independent publisher authenticity. Approved acquisition must retain official provenance/digest evidence.
- `--offline`, disabled toolchain auto-download and disabled AGP SDK download are **not a hard network or filesystem sandbox for arbitrary Gradle/plugin/JVM code**. Full-trust project execution must be disclosed.
- AGP 7.4 uses JDK 11 minimum/default, unlike AGP 8.6/8.7's JDK 17 minimum/default. Unknown tuple/dynamic metadata remains unresolved, not guessed.
- Queue cancellation prevents a later spawn and bounded/cancelled archive verification avoids unbounded abandoned inspections. Final performance/soak evidence is recorded in `final-performance.json` and `final-soak-100.json` (100 cycles, 5 processes, 0 running tasks, 0 live DAP sessions).

## Review evidence and exit condition

This was a bounded source review, not real mobile runtime testing. Main subsequently completed the identified guards and ran the complete final gate, including the Android navigation/restart, poisoned-probe and two-window journeys. Frozen hashes, exact counts, retries and skip reasons are in `session-x-evidence/final-gates.json`; overlapping focused subsets are not summed. Remaining mobile environment blockers are not passes. The main-owned final report and acceptance matrix are `SESSION_X_FINAL_REPORT.md` and `SESSION_X_ACCEPTANCE.md`.
