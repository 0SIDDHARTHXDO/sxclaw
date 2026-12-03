## Session AD (2026-11-07)

| Risk | Mitigation / limitation |
|---|---|
| Calibration gate now load-bearing on verifier semantics | 62 declared-oracle cases gate window_exists/element_enabled/no_uac/http_ok/conjunction behavior; any semantic change fails the gate loudly. Labels are fixture-derived, half false by design. |
| New AI->build journey could drift into a test-only backdoor | Uses production selectToolchain IPC, project UI generator/kit/target selects, managed task runner, CMake/CTest services; no test seams beyond OPENASSIST_E2E_TOOLCHAIN_PATH used by established journeys. |
| Load-order transient masked as flake | Attempt-1 bundled-runtime timeout diagnosed (runs after the new compiler-spawning journey), standalone rerun passed, clean full chain passed; evidence retained, not silently retried. |
| Journey wrote into shared visual-baseline dir | Harness defect caught by the comparator itself (new-view); removed; baseline untouched, zero approvals. |

## Session AD (2026-11-07)

| Risk | Mitigation / limitation |
|---|---|
| Calibration gate now load-bearing on verifier semantics | 62 declared-oracle cases gate window_exists/element_enabled/no_uac/http_ok/conjunction behavior; any semantic change fails the gate loudly. Labels are fixture-derived, half false by design. |
| New AI->build journey could drift into a test-only backdoor | Uses production selectToolchain IPC, project UI generator/kit/target selects, managed task runner, CMake/CTest services; no test seams beyond OPENASSIST_E2E_TOOLCHAIN_PATH used by established journeys. |
| Load-order transient masked as flake | Attempt-1 bundled-runtime timeout diagnosed (runs after the new compiler-spawning journey), standalone rerun passed, clean full chain passed; evidence retained, not silently retried. |
| Journey wrote into shared visual-baseline dir | Harness defect caught by the comparator itself (new-view); removed; baseline untouched, zero approvals. |

## Session AD (2026-11-07)

| Risk | Mitigation / limitation |
|---|---|
| Calibration gate now load-bearing on verifier semantics | 62 declared-oracle cases gate window_exists/element_enabled/no_uac/http_ok/conjunction behavior; any semantic change fails the gate loudly. Labels are fixture-derived, half false by design. |
| New AI->build journey could drift into a test-only backdoor | Uses production selectToolchain IPC, project UI generator/kit/target selects, managed task runner, CMake/CTest services; no test seams beyond OPENASSIST_E2E_TOOLCHAIN_PATH used by established journeys. |
| Load-order transient masked as flake | Attempt-1 bundled-runtime timeout diagnosed (runs after the new compiler-spawning journey), standalone rerun passed, clean full chain passed; evidence retained, not silently retried. |
| Journey wrote into shared visual-baseline dir | Harness defect caught by the comparator itself (new-view); removed; baseline untouched, zero approvals. |

## Session AC (2026-11-06)

| Risk | Mitigation / limitation |
|---|---|
| Absent toolchains silently upgraded to "ready" | Inventory verified with versions/paths; refusal journeys (dotnet/native/android/flutter) re-passed; probe-only health law intact; staged plan recorded, nothing installed. |
| Windows LLDB-DAP vs MSVC PDB partial support | Recorded as a caveat in the Stage 1 plan: acceptance may still fail after install; no promise made. |
| Calibration corpus growth shortcuts | 19/60 INSUFFICIENT-EVIDENCE retained; real C++ runs documented as future oracle-labelled candidates only. |
| Package harness drift | Packaged config gained 7 toolchain journeys; source identity froze the new manifest and verified unchanged through the chain (12/12 exits 0). |
| C++ acceptance used the wrong env script initially | vcvars64 absent in BuildTools layout; switched to the VS generator. Failed attempts retained; product path unaffected. |

# Technical risk register

## AH current risk summary — 2026-11-07

Historical sections are not current certification. See SESSION_AH_ARCHITECTURE_AUDIT.md and SESSION_AH_MASTER_CAPABILITY_MATRIX.json.

- Repaired and source/package-tested: unmanaged IPC, audio-only consent, recording lifetime, native-owner approvals. Physical speech remains unverified.
- Repaired: scheduler cancellation/backoff/drain, cron executor wiring, exact provider/model routing, false-positive verification predicates. Existing gateway tests now run.
- OPEN P0 for multi-account privacy: core local repositories remain shared within an OS profile despite namespaced profile fields.
- OPEN browser boundary: post-navigation guards do not establish redirect/subresource pre-request confinement.
- OPEN Windows scope/privacy: display selection, broad UIA enumeration, elevation/lock detection and app-global control need deeper acceptance.
- OPEN P1 voice: no verified physical STT/TTS multilingual duplex or spoken cross-pillar loop.
- Recovery remains scoped: log-only/assisted crash tests are not full recovery; installer/schema rollback untested.
- New AH candidate is NotSigned; ONNX exact text included, native-binary/advisory review open. No installation or publication.
- Evidence: swallowed screenshot catches removed; failed attempts retained; Gradle ZIP timestamp fixture fixed by copying pinned bytes.

## Session AB (2026-11-06)

| Risk | Mitigation / limitation |
|---|---|
| Windows taskkill snapshot misses a late child; root exits but pipes never close | Reproduced process/IPC trace; rc5 creates task suspended and assigns it to kill-on-close Job Object before resume. Stop uses control-pipe EOF; terminal state waits real close.83unit,10x100 timing sweeps and final81package tests pass. New Windows .NET Framework prerequisite and clean-machine policy remain documented. |
| Packaged app accepts inherited development renderer URL/path | Packaged-only resource resolution; source dev/test paths preserved; unit and executable acceptance. |
| Unpacked launch hijacks installed sign-in protocol | Windows registration moved to installer ownership; normal package test checks registry unchanged. |
| Native addon loads but dependent DLL remains in ASAR | ONNX Windows x64 directory unpacked; actual SQLite/ONNX/PTY module load tested. |
| Workspace test canaries and maps ship with runtime dependencies | Actual ASAR scan caught canaries; test/spec/maps excluded; final scan has zero hits, not an allowlist. |
| Source E2E mistakenly called packaged acceptance | Dedicated no-webServer config asserts actual exe/isPackaged/ASAR paths and isolated cwd; separate gate receipts. |
| Installer creation treated as installation | Installer generated and hashed, not executed; install/upgrade/uninstall/clean-machine acceptance BLOCKED. |
| Package signing inferred from builder narration | Windows Authenticode reports NotSigned; explicit signExecutable:false; no public distribution. |
| Inherited hosted sign-in configuration blocks local offline candidate | Internal-candidate build clears hosted auth build vars; no runtime auth bypass; hosted acceptance not claimed. |
| Incomplete notices/advisory review | ONNX texts absent; exact-version lookup timed out; SBOM scope and no current advisory scan disclosed. |
| Earlier AA evidence overstated | Corrected ms/µs benchmark error and post-deserialization IPC limit in baseline-corrections.md and ADR-034. |

## Session AA (2026-11-06)

| Risk | Mitigation / limitation |
|---|---|
| Compromised/buggy renderer exhausts main-process memory via oversized IPC arguments before schema parsing | Global `assertIpcPayload` backstop in the `ipcMain.handle` wrapper: 32 MB default byte limit, depth 24, 100k nodes, functions/typed arrays rejected, invalid limits rejected. Cost was mislabelled: 6.7–39.4 **ms**, not µs, for ~0.8/4.8 MB payloads. Admission is post-deserialization; it cannot guarantee bounded transport/process memory. Per-channel schemas remain required; no fuzzing. |
| Extension host dispose leaves stale commands/hosts, breaking update/rollback/reactivation | New regression pins activate → invoke → deactivate → fresh activate: exact command set re-registered, new invocation served (`extension-sandbox.test.ts`). |
| In-flight AI stream orphaned by app quit/window close writes after shutdown or hangs `streaming` | New regression pins `service.shutdown()` mid-stream: turn ends `stopped`, assistant row persisted `interrupted: true`, no post-shutdown writes (`code-chat-service.test.ts`). |
| Extension package supply-chain risk (no signature verification) | Unchanged Session Z limitation: review-first + permission review + `E-EXT-REVIEW-REQUIRED` refusal, but Open VSX signature assets are still not validated as publisher identity. |
| Visual baseline drift during hardening | No renderer change made in Session AA; comparator expected unchanged (final ratio recorded in `session-aa-evidence/final-gates.json`). |

## Session Z (2026-11-06)

| Risk | Mitigation / limitation |
|---|---|
| Renderer search result bypasses manifest/permission review | `installFromRegistry` refuses direct installs with `E-EXT-REVIEW-REQUIRED`; UI opens detail/review; sender-bound single-use token still required. Unit + E2E. |
| Trust facts collapsed into a generic verified badge | Detail panel separates registry identity, unavailable verification, checksum, compatibility review, permission ratio and runtime activation. No invented verification. |
| Marketplace metadata treated as trusted instructions | README/HTML sanitized, origin-confined registry reads, descriptions do not grant tools or permissions; prompt-injection boundary unchanged. |
| Selected AI provider silently falls back | No fallback exists; unit test proves selected-provider failure sends zero requests to another provider and ends `error`. |
| Custom endpoint/model substitution | Exact `providerId/modelId` resolution; unverified models refused; custom-provider E2E proves second endpoint receives request and first receives none. |
| Unverified extension remains active after update/uninstall | Update rollback restores prior row/files; uninstall stops owned hosts everywhere before deleting package/state/config. Existing tests retained. |
| Extension webview gets ambient authority | Existing opaque-origin sandbox, bounded messages, package-confined resources and no Node/preload/IDE APIs remain unchanged and E2E-tested. |
| AI response or repo content writes source | Proposals remain proposals; source hash/dirty/traversal/symlink guards and explicit approval unchanged; no AI direct-write path added. |
| Cross-window state leakage | Per-window AI/patch/extension services and owner-scoped events retained; multi-window journeys remain in final regression. |
| Visual baseline silently changed for new UI | Baseline comparator still runs; any approved baseline update requires explicit reason and is documented. |

## Session Y (2026-11-05)

| Risk | Mitigation / limitation |
|---|---|
| Every pubspec treated as Flutter or as an app | Bounded kind model distinguishes Flutter application/package/plugin and Dart package/console; only a Flutter application with a declared entry candidate can run/debug. |
| Malformed YAML/JSON or dependency metadata crashes discovery | Safe no-alias YAML, bounded JSON, explicit `invalid`/`partial` states and diagnostics; discovery never repairs or executes. |
| Path dependency or package-config root escapes workspace | Canonical no-link paths and workspace containment; unsafe/outside path values are withheld and counted unavailable, never resolved. |
| Lockfile/package-config treated as resolved cache | Lockfile count and package-config roots are separate facts; freshness/cache integrity explicitly unverified; missing declared packages and unavailable roots are reported. |
| Project open starts Pub/Flutter/Dart or downloads packages | Passive parser only; `pub get`/`dart pub get` are network-consent tasks and the managed runner refuses without explicit `allowNetwork`. |
| Renderer supplies an arbitrary Flutter target/device or command | Main revalidates project kind, entry candidates, package state and live device; renderer only sends workspace-relative selection. No free-form argv. |
| Wrong/stale workspace device selection | Workspace-scoped persisted project/target/device; disappeared target/device is not silently replaced; run rechecks the exact live device. |
| VM-service endpoint leaks or is non-loopback | Loopback-only validation, credential stripping and port bounds before UI exposure; events are owner-scoped. |
| Untrusted Dart analysis server executes project code on open | Registry availability is filesystem-only; LSP startup remains existing trust/ownership gates. Semantic Dart acceptance remains BLOCKED. |
| Protocol/process fixtures promoted to Flutter runtime | Y journeys assert metadata, blocked run controls and two-window isolation; no SDK/device/hot-reload/DAP acceptance. M12 remains incomplete. |
| Flutter project mutation via AI proposal auto-reload | Existing source-hash/approval path remains authoritative; approved AI edits do not trigger reload automatically. |
| Git recovery material consumed for provisioning | No install/copy/cleanup; backup remains separately authorized and disk was remeasured read-only. |

## Session X (2026-11-05)

| Risk | Mitigation / limitation |
|---|---|
| Opening an Android project executes untrusted Gradle/plugin code | Passive bounded parser only; no Gradle, wrapper, Java version command or download during discovery. Trust is required before managed execution. |
| Regex metadata presented as an evaluated AGP graph | Literal supported subset plus explicit `unresolved` variant state; candidate flavors are never runnable; no dependency/merged-manifest claim. |
| Metadata path escape, links, malformed/oversized DSL or XML | Canonical no-follow traversal, workspace confinement, byte/token/entry/depth caps, safe XML subset and refusal notes; focused adversarial tests. |
| Wrapper bootstrap or automatic Gradle download | Direct verified Java + `GradleMain`; exact official HTTPS URL, SHA-256, retained archive and extracted-byte correspondence. Version cache/`.zip.ok` alone is refused. |
| “Offline” overclaimed as a network sandbox | Documented that flags constrain Gradle-managed downloads only; trusted project/plugin/JVM code remains full-trust execution after explicit workspace trust. |
| Wrong JDK/Gradle/AGP tuple silently accepted | Versioned compatibility matrix; unknown combinations unresolved; AGP 7.4 JDK 11 vs AGP 8.6/8.7 JDK 17 not generalized. |
| Renderer supplies an arbitrary executable, Gradle task or installDebug | Main derives typed module-qualified argv; renderer sends selection only; generic install bypass refused; queued work replanned. |
| Failed/cancelled build attributed to an old APK | Success, fresh AGP v3 output, task generation and source/config fingerprints required; failed/cancelled/ambiguous builds publish no artifact. |
| Approved APK bytes/identity replaced during confirmation or async device checks | Deployment reservation, exact receipt, immutable private staging and rechecks after every await; launch needs successful-install receipt. |
| APK signature/publisher inferred from name/badging | Signature is `unknown`; `aapt dump badging` and SHA-256 prove inspected bytes, not trusted signing or store provenance. |
| Workspace-local fake SDK/tool turns readiness into code execution | Android resolver excludes workspace executables; probes/device/logcat require trust and owner; poisoned-workspace E2E. |
| Restricted Mode starts ADB or reads a fake repository SDK | Device/logcat/screenshot and AVD/emulator operations require trusted owner; SDK layout confinement and context rechecks. |
| One window observes/stops another window's emulator | Per-window/per-workspace owner maps and sender-scoped events; only the starting window may stop/restart; two-window E2E. |
| Emulator reported stopped while its process survives | Ownership is retained until observed exit; failure reports failure instead of releasing the name/PID; late boot callbacks check exact record/child/phase. |
| AVD deletion destroys an external/unowned device | Delete only session-created AVD in the same workspace, native confirmation, no running emulator transport, live-use recheck. |
| SDK package writes race across windows | Per-canonical-root mutation lock plus per-window manager/cancel ownership and bounded caches; no license auto-accept or passive install. |
| Stale probe/result overwrites a newer workspace or selection | Main root/trust/context checks; renderer generation guards incl. A→B→A; late emulator/flutter events owner-filtered. |
| Missing tools depicted as ready | Explicit blocker states; JDK/SDK/ADB/Gradle/emulator/image are separate; real runtimes remain **BLOCKED**, skipped runtime journeys never count as passes. |
| Fixture/process protocol tests promoted to Android runtime acceptance | Acceptance matrix separates passive/unit E2E from genuine Gradle/APK/device/boot evidence. M10/VAVD-M5/Flutter M12 remain incomplete. |
| Git recovery data deleted to make room for SDK/image | No install/copy/cleanup authorized; independent backup ≥21 GiB required before provisioning; temp objects and `.git` preserved. |

## Session W (2026-11-05)

| Risk | Mitigation / limitation |
|---|---|
| A .NET runtime is reported as SDK-ready | Separate launcher/runtime/SDK states; `runtime-only` has `buildReady=false`; unit + real-app E2E |
| global.json constraint silently overridden | Lookup from project to workspace root only; supported rollForward/prerelease resolver; missing match refuses with requested version/policy |
| global.json above workspace read unexpectedly | Deliberate workspace confinement; documented limitation, no filesystem escape |
| Static XML called evaluated MSBuild graph | Conditions/imports/Choose/Directory.Build/targets/property functions noted unevaluated; no execution during discovery |
| Build/Test implicitly restores from the network | Detected tasks use `--no-restore`; build/test preflight assets and refuse `E-DOTNET-RESTORE-REQUIRED`; only explicit warned Restore runs `dotnet restore` |
| NuGet credentials/feed URLs exposed | Restore state exposes counts only, never values; workspace NuGet.config only; tests assert no URL leakage |
| Every C# project offered as a test suite | Detected `dotnet:test` requires IsTestProject/known test package; project test action disabled otherwise |
| Duplicate solution project names collide | Stable solution-scoped id (`solution#project`) plus existing path-keyed tree identity |
| Wrong framework assembly run/debugged | Artifact resolver supports explicit framework; two built frameworks remain ambiguous without selection |
| Multi-window SDK/global.json bleed | Per-window workspace scope; real two-window E2E with different requests |
| Git working tree lost/disk risk | No commit/prune; audit documents unborn HEAD, 11.03 GiB garbage temp objects, 0 tracked files and an independent backup-first sequence |
| Secret files staged accidentally | `.env`, private PEMs, outputs/releases/test artifacts ignored; baseline plan requires reviewed allowlist, never `git add -A` |
| Missing SDK/debugger faked | Runtime acceptance remains BLOCKED; no build/test/debug/semantic claim |

## Session V (2026-11-05)

| Risk | Mitigation / limitation |
|---|---|
| Stale CTest number runs the wrong test after an edit/reconfigure | Every run re-discovers and compares project/preset/build dir/configuration/count/id/name; any change refuses `E-CTEST-STALE`. Exact `-I` numbers only. |
| Renderer fabricates a command or chooses an arbitrary ctest.exe | Main builds argv; renderer sends project + discovered ids only. CTest resolves from selected toolchain/composed PATH, not project `node_modules/.bin`. |
| Untrusted project definitions execute during discovery | Discovery and execution require workspace trust; untrusted non-C++ workspaces return an empty list without spawning CTest. |
| Disabled/missing test reported as pass | Disabled is `skipped` from CTest metadata; selected tests not reported by CTest are `not-run`; cancellation never maps to pass. |
| Output attribution/secret leakage | JUnit per-test mapping with console fallback; per-test/total caps; same build-profile secret redaction as managed test runs; temp JUnit outside workspace. |
| Project switch/close redirects late results | Per-window service, workspace generation reset, active discard before old completion; unit workspace-switch test and two-window E2E. |
| CTest pipe buffering looks like a hang | Managed task row is the authoritative running signal; UI does not invent live per-test progress; documentation states the limitation. |
| Malformed/large CTest metadata exhausts resources | 512 KiB JSON, 16 MiB JUnit, 1,000 tests/project, 20 project cap, 45 s discovery, 20k/test and 400k total output. |
| Old suite-level CTest UI removed | It is hidden only while the real explorer is ready; unavailable/tooling-incompatible states retain the generic managed suite row. |
| CTest service leaks temp files or processes on close | Temp dir removed on finish, failure, workspace switch and dispose; managed tree kill/shutdown retained. |
| Native/clangd still absent but UI implies working | No promoted readiness; V-DBG-06 and V-LSP-05 are explicitly BLOCKED; no mocked acceptance. |
| Background env `ensure`/`load` overwrites a newer Re-check and blanks rows | Monotonic snapshot request generation; only latest operation writes. Two regression tests and repeated environment E2E. |
| Global/other-workspace environment event replaces the current workspace snapshot | Event filter compares `plan.workspaceRoot`; a null/foreign event is ignored while a workspace snapshot is current. |
| Command palette Escape depends on input focus | Modal-level window keydown listener closes the palette regardless of focus; arrow/Enter/Tab stay input-scoped. Accessibility E2E repeated. |

## Session U (2026-11-04)

| Risk | Mitigation / limitation |
|---|---|
| Untrusted preset JSON executes builds on open | Passive read only; CMake listing/execution requires trust and explicit action. No file writes during discovery. |
| Preset schema/field semantics invented locally | Only versions 1–6 and known fields are selectable; execution delegates to real CMake. Unknown/include/condition-dependent metadata is reported, not guessed. |
| Preset build directory escapes workspace or mismatches metadata | Bounded macro subset, canonical confinement and required binaryDir; cache source/generator/compiler/config verified after configure. |
| Silent compiler/config substitution | Preset-pinned compiler/toolchain vs selected kit refused, configuration mismatch refused; Windows short/long paths canonicalized. Generator is preset-owned. |
| Old artifact reported for a new preset | File API/artifact lookup uses the resolved preset directory and post-configure cache identity; failed configure does not publish metadata. |
| Stale preset choice after change | Per-workspace persistence plus owner-scoped clangd invalidation; preset change invalidates compilation database session. |
| Restored editor blank/missing silently | Per-tab actionable error + Retry; active-first bounded hydration; no permanent blank model. |
| Late read hydrates another workspace | Monotonic workspace generation discards late results; unit regression. |
| View-state persistence corrupts layout/state | Bounded per-tab cursor/selection/scroll only, pruned to open tabs; pending reveal wins; schema defaults avoid migration. |
| External edit overwritten | Existing base-hash conflict flow retained and E2E-verified; Reload is explicit. |
| AI fixture harness timing misread as product regression | Streaming provider moved to a child process; 100 chunks and UI completion measured separately; production timeout unchanged. |

## Session T (2026-11-04) — current mitigations and remaining limits

| Risk | Mitigation / limitation |
|---|---|
| Initialize/version/PDB mislabeled runtime success | Six evidence levels; runtime flag remains false until genuine native acceptance. Debug disabled without static target+transport checks. |
| Adapter launch deadlock / leaked pending requests | Byte-framed bounded DAP requests; latched initialized barrier; launch error observed immediately; bounded disconnect/dispose. |
| Unsupported LLDB flags / init scripts | Default stdio; source-verified LLVM18/23 no-init initialize extensions. Unknown forks may ignore extensions: no hard sandbox claim. |
| Mutable database bypasses clangd safety scan | Owned snapshot contains validated entries; exact argv/command retained; watcher invalidates original changes. Same-user malicious filesystem attacks are not OS-contained. |
| Compiler plugins/response files/VFS overlays | Conservative refusal, no command execution/query-driver/workspace clangd config. False positives must be fixed without inventing commands. |
| C++ configuration crosses projects/windows | Nearest ancestor ownership, configuration fingerprint and owning IdeService; maps detached before cleanup, renderer late responses rejected. |
| Stale failed output appears debuggable | Recent owner-local CMake build outcome plus source/artifact/symbol checks. Build history is bounded and not a durable full build provenance database. |
| Large tree persistence cost / duplicate labels | Bounded composite identities/local storage, memoized search, 600 rendered files, source deduplication. Not a 100k-node performance certification. |
| Missing external runtime dependencies | Narrow source-backed approval plan. Installed archive footprints/Windows10 package operability remain unmeasured. No native/clangd/.NET/mobile completion. |
| Unicode protocol corruption | DAP and LSP Content-Length reads use bytes; raw OS pipes preserve multibyte boundaries, with scripted Unicode tests. |
| Automated tests overstated | Protocol fixtures, static PE/PDB, genuine MSVC/Node/Python and blocked native/clangd milestones recorded separately. Full final gates do not imply WCAG certification. |

Historical sections below are superseded where they describe absent MSVC/CMake/Ninja or old TCP LLDB
transport. Original R/S evidence is preserved rather than silently rewritten. No install or commit is authorized.

## Session S (2026-11-04)

| Risk | Mitigation / limitation |
|---|---|
| Compiler version mistaken for debugger compatibility | Native candidate state remains unverified; actual DAP breakpoint/locals required. |
| Wrong or stale PDB accepted by filename | RSDS/PDB Info GUID+age and machine checks; real MSVC mutation tests. Identity is not authenticity. |
| CMake target metadata forged to escape workspace | Bounded reply paths plus canonical source/build/artifact confinement; unsafe references refuse. |
| Generator/configuration changes overwrite build dirs | Explicit per-generator/per-configuration dirs; compiler/cache mismatch refusal. |
| Project hierarchy executes build/restore | Passive bounded XML/SLN reader, no process APIs/DTD/entities/import evaluation. |
| Late build/debug uses another project's state | Owning service captured, env snapshot retained, project rechecked; existing cleanup race test retained. |
| Excessive discovery in editor input path | Workspace transition/task-complete refresh only; bounded model readers, no per-key probes. |
| Misleading complete IDE compatibility | Document literal SLNX/XML/CMake subsets, unavailable native DAP/LSP/mobile tools and unimplemented nested expansion persistence. |


## Session R (2026-11-04)

| Risk | Mitigation / remaining gap |
|---|---|
| PATH-only probes label installed MSVC absent | Native picker validates VS BuildTools; real compiler/CMake test passes. Full auto-enumeration still incomplete. |
| Missing explicit tool silently falls back | Fingerprint/canonical validation + exact resolution; typed refusal, reset/revalidation UI remains usable. |
| Task queue or DAP uses another project's env | Owner-bound service callbacks; admission-time task env and one DAP snapshot. |
| Old workspace shutdown disposes a new debugger | Both LSP and DAP maps captured before first await; deterministic regression. Prior Q PID-reuse story unproven. |
| SDK validation triggers unexpected bootstrap/download | Flutter requires initialized local caches, new .NET actions use --no-restore, no installer invoked. Full passive probe policy needs continued review. |
| Device or SDK setting change stops another Flutter run | Active service snapshot retained; state/events/control owner-scoped. Only one plain Flutter run; simultaneous run/device lease design remains open. |
| Generated CMake configuration differs from requested one | Single-config cache mismatch refuses until reconfigure; imported/generated targets and full kit matrix not certified. |
| Metadata or selector treated as compiler acceptance | Real MSVC+CMake evidence separated from blocked .NET/native DAP/Android/Flutter rows. |
| New controls English-only | Full localization remains an explicit UX gap. |


Derived from Master PRD §26 and §17 of the additional specification, with the **local** state of
each risk after the 2026-10-30 audit. Probability/impact are for this product on this machine;
validation is what would actually retire the risk.

| ID | Risk | Prob. | Impact | Current mitigations | Validation that retires it |
|---|---|---|---|---|---|
| RISK-01 | Reports overstate implementation | Medium | High | Every claim in this programme names a test/E2E; blockers named | Any future report cites `TEST_EVIDENCE.md` |
| RISK-02 | Universal-IDE scope | High | High | Vertical slices; truthful per-operation matrix | Release scope formally narrowed per wave |
| RISK-03 | VS Code API compatibility underestimated | High | High | Constrained Tier-1 host + explicit API list + `EXTENSION_COMPATIBILITY_MATRIX.md`; five statuses; no "universal" claim | Fixture suite per API/version + activation-failure fixture (next) |
| RISK-04 | Marketplace/debugger/designer licensing | High | High | Marketplace never called; Open VSX only; no proprietary components bundled | Legal review per binary before distribution |
| RISK-05 | WinForms/WPF source loss | High | High | No WinForms/WPF designer is shipped (detection-only blockers). The web designer uses source spans, read-only refusal and base hashes | Framework round-trip corpus + revision checks before any badge |
| RISK-06 | Android semantic/debug gap | High | High | Android refused honestly; no partial badge | Real JDWP POC on device |
| RISK-07 | AGP/Gradle/JDK/Kotlin drift | High | High | Compatibility set not invented; no latest-picking UI | Pinned tuple certified on clean host |
| RISK-08 | Hypervisor/GPU/ABI diversity | High | High | No emulator claims | Hardware matrix receipts |
| RISK-08a | Virtual Android Phone cannot start (virtualization disabled, WHPX/AEHD absent, GPU backend failure) | High | High | No emulator claims; VAVD-A1/A7 require a named diagnosis | Real start on at least two host configurations (Intel + AMD, Hyper-V on/off), receipts recorded |
| RISK-08b | System-image availability/licensing (Google Play vs Google APIs, licence acceptance, region, deprecation) | High | High | Image list must come from the installed SDK repository; no image bundled; licence review required before install | Install matrix per image kind on a clean host; licence text shown and acknowledged in E2E |
| RISK-08c | Multi-gigabyte image download/storage failure leaves a broken AVD | High | Medium | No silent downloads; size/disk review; install only after confirmation; failed install must not register an AVD | Interrupted-download and low-disk fixtures; disk accounting test |
| RISK-08d | Emulator lifecycle leaks (orphan process, ADB serial/port conflict, AVD corruption, two windows targeting one AVD) | Medium | High | Main-process owner, argv-only spawn, per-device lock, tree kill, orphan sweep on quit | Start/stop/restart/quit E2E asserting no surviving PIDs and a booted device after restart |
| RISK-08e | Virtual-device work regresses physical devices | Medium | High | Shared ADB/device-selection layer; physical and virtual are distinct device kinds; no silent substitution | VAVD-A8 physical-device E2E after the virtual path lands |
| RISK-09 | Extension/build code escapes restrictions | Medium | High | Separate process, minimal env, per-permission grants, timeouts; `vm` limit documented | OS-isolation profile + adversarial tests |
| RISK-10 | Renderer/IPC compromise | Low-Med | High | Context isolation, narrow preload, zod, no generic shell IPC | Fuzz/path/forged-identity tests (exist) |
| RISK-11 | Supply-chain downloads | Medium | High | HTTPS, sha256 when provided, signed catalog, staging | Schema-validated catalog + revocation feed |
| RISK-12 | Duplicate SDK/cache copies | High | Medium | Managed store + ownership checks | Disk accounting + duplicate detection |
| RISK-13 | Shared Gradle/ADB conflicts | Medium | Medium | No Gradle/ADB launches yet; tasks are argv-only | Provider-specific cancellation before enabling |
| RISK-14 | AI overwrites/fake success | High | High | Approvals, checkpoints, run ledger with real exit codes | Hunk-level approval + rollback conflict E2E |
| RISK-15 | Prompt injection/context leakage | High | High | Tool authorization independent of model; redaction gate; local provider fixture | Malicious-repo fixture suite |
| RISK-16 | Signing key mishandling | Med-High | High | No signing broker yet; secret store exists | Key never reaches renderer/model test suite |
| RISK-17 | Large-workspace responsiveness | Med-High | High | Search caps, lazy services, bounded logs | 100k-file fixture + p95 receipts |
| RISK-18 | Incorrect cross-platform claims | High | High | Windows-only shipping target stated; matrix marks gaps | Per-host certification records |
| RISK-19 | Designer/extension host crashes | High | High | Separate hosts; Tier-1 crash isolation tested | Crash budget + Safe Mode |
| RISK-20 | Dependency scripts / SQL side effects | Med-High | High | Trust gate, explicit tasks, no silent installs | Approval-plan fixtures |
| RISK-21 | Licensing/API terms change | Medium | High | Sources recorded in PRD §30; no redistribution | Release-time review per component |
| RISK-22 | Migration/downgrade loss | Medium | High | Checkpoints; schema v1 only | Old-profile migration fixtures |
| RISK-23 | Node inspector attach hazards (remote endpoint, non-Node service, second client displacing ours, killing an externally owned process) | Medium | High | Loopback-only validation with a real `/json/version` Node identity probe; duplicate-endpoint refusal; detach sends `terminateDebuggee:false` and never kills a child it did not spawn; a lost attached connection is reported as Disconnected, never as a false exit | Real-process attach/detach-survival, non-Node refusal, duplicate-attach and displacement tests + pure endpoint-validation tests |
| RISK-24 | Debugger expression surfaces (conditions, logpoints, watch/console) enlarge the input surface | Medium | Medium | Conditions/logpoint expressions are compiled by V8 before binding and can never edit source; evaluate exists only on a user-owned live session in a trusted workspace; output is bounded and sensitive values are scrubbed from the child environment | Real-process invalid/throwing-condition tests; source bytes compared before/after a logpoint run |
| RISK-25 | Managed-debugger licensing/distribution (NetCoreDbg MIT; SDK/runtime binaries) | Medium | High | NetCoreDbg is NOT bundled or downloaded; SXCLAW expects a user-installed `netcoredbg` on PATH and the install hint names the official releases page. If it is ever bundled, the MIT copyright/permission notice and a release-time legal review are required | Licence text checked at source; release-time review gate before any bundling (ADR-011) |
| RISK-26 | .NET toolchain/runtime drift and stale or ambiguous build output | High | High | Readiness separates launcher/runtime/SDK/adapter; the target TFM comes from the `.csproj`; missing/ambiguous/stale DLLs and missing PDBs are REFUSED with the exact path or candidates; the build runs through the managed task with real exit/output | Unit tests for every refusal (missing/ambiguous/stale/no PDB) + the environment-gated real POC once an SDK exists |
| RISK-27 | Native toolchain/ABI/symbol drift (MSVC vs MinGW, PDB vs DWARF, Debug vs Release, missing runtime DLLs) | High | High | Compiler/build-system/adapter probes with versions; CMake target + configuration explicit; a configured `build/` is required; missing/ambiguous/stale executables are refused; the symbol indicator is honest (`pdb`/`dwarf`/`unknown`) and `unknown` warns instead of claiming symbols | Unit tests per refusal + a real POC per compiler on a provisioned host |
| RISK-28 | Native adapter licensing and lifecycle (LLDB NCSA, GDB GPLv3; adapter crashes, orphans, stdio teardown) | Medium | High | No adapter is bundled or downloaded; LLDB-DAP runs over TCP and GDB over a stdio transport that ends stdin, grants a 1.5 s grace and only then kills; adapters are owned children with crash detection and tree cleanup | Release-time review before any bundling; real gated POC and adapter-crash tests |

## Local external dependencies (blocking)

- **DEP-01** Repository/build access — satisfied (this repo).
- **DEP-02** Compilers/runtimes/SDKs — absent: MSVC/GCC/Clang, JDK, Go, Rust, Android SDK, Flutter, **.NET SDK**. Present: the .NET 9.0.7 launcher/runtime, **Visual Studio 2022 without the C++ workload** (`vswhere -requires VCTools` finds none; no `cl.exe`), Windows SDK 10.0.26100 headers/libs. **No CMake/Make/Ninja.**
- **DEP-03** Language servers/debug adapters — tsserver/python/debugpy/Node work; **NetCoreDbg, lldb-dap and gdb are absent**, so the implemented .NET and native debugger integrations have no real sessions here. Others need installs.
- **DEP-04** Open VSX — reachable; per-extension licence untested.
- **DEP-05** Android SDK/CLI/images — absent. Blocks the mandatory Virtual Android Phone
  (VAVD-M1…M5) and every Android/Flutter device acceptance test.
- **DEP-06** Virtualization/GPU/USB devices — not validated on this host. The AVD manager must
  diagnose this instead of assuming it works.
- **DEP-07** Flutter/Dart — absent.
- **DEP-08** OS credential store — available and in use.
- **DEP-09** AI provider credentials — **absent** (only Supabase keys in `.env`).
- **DEP-10** Legal approval for distributed binaries — pending, blocks binary redistribution only.

## Residual-risk statement

The product currently executes project/extension code with the user's OS account after explicit
trust/permission grants. Where no verified OS sandbox is enforced, the UI and docs say so. No
claim of kernel-level containment is made.

## Android SDK/Java/Kotlin milestone (this session)

| ID | Risk | Likelihood | Impact | Mitigation in this repository | Verification |
|---|---|---|---|---|---|
| RISK-AND-01 | A discovered "JDK" is a JRE, or `JAVA_HOME`/SDK paths are stale or hostile (env poisoning) | High | High | Readiness requires BOTH `java` and `javac`; a JRE is kept only as a fallback and stays not-ready; paths are probed on disk and versions come from real `-version` output; no env value is executed as a shell string | Unit tests for JRE-only, env/`local.properties` resolution, path traversal; real-host honesty test |
| RISK-AND-02 | SDK install downloads unwanted packages or accepts a licence on the user's behalf | Medium | High | Listing is read-only; install requires a server-side plan (`planId`, 5-minute TTL, max 10 ids) AND `approved: true` in the schema; `sdkmanager` runs with stdin not connected, so a licence prompt fails and the message names `sdkmanager --licenses`; one install at a time, cancellable, 15-minute cap | Real fake-`sdkmanager` success/licence-failure/cancel tests; contract test rejects `approved: false` |
| RISK-AND-03 | Build executes untrusted project code, or a shell metacharacter in a path/argument changes the command | Medium | High | Gradle runs only in a TRUSTED workspace and only when the project's real wrapper exists; argv-only spawn with no shell; batch wrappers use a strict charset and quoted, double-wrapped `cmd /c`; 15-minute timeout + tree kill in `spawnTool` | Trust-refusal test path, unsafe-argument refusal test, real `.cmd` execution test, timeout-kill test |
| RISK-AND-04 | Renderer-trusted device/APK inputs reach arbitrary paths or commands | Medium | High | Serial/package/activity/variant are pattern-validated; the APK is confined to the workspace with `realpath` (symlink escape refused) and must be a `.apk` file; project/module paths are normalized and re-read from disk; main ignores renderer-supplied commands | Confinement/validation code paths + typed refusals; device service validates serial/package/activity |
| RISK-AND-05 | A build/install is reported as successful when it did not run (missing wrapper/SDK/device) | Medium | High | Exit code and raw output come from the real child; missing wrapper/adapter/device are typed failures; no APK is shown unless `resolveAndroidApk` finds a real file; timeout/abort now reports `exitCode: null` (never a fabricated exit code) | Build/gated tests + refusal E2E; timeout regression test |
| RISK-AND-06 | The app overclaims the Virtual Android Phone | Low | High | The panel states the managed device is the NEXT milestone; `ready.virtualDevice` requires emulator AND image AND AVD; no create/boot/Flutter claim exists | Panel copy + `android.spec.ts` asserts the scope text; readiness is unit-tested |

## Virtual Android Phone milestone (session 17)

| ID | Risk | Likelihood | Impact | Mitigation in this repository | Verification |
|---|---|---|---|---|---|
| RISK-VAVD-01 | "Verified acceleration" is claimed from WMI flags that are false under Hyper-V, or from an uninstalled emulator | High | High | `hypervisor.verified` is true ONLY when the official `emulator -accel-check` reports usable; WMI false flags are reported with the Hyper-V caveat, never as "virtualization disabled"; no emulator = null accel, and the UI says it could not be verified | Unit tests for WHPX/AEHD/HAXM/KVM/HVF parsing + a real-host probe test; the E2E asserts the unverified state |
| RISK-VAVD-02 | A fabricated/stale AVD row or a device shown without a live process | Medium | High | A row comes from a real `.ini` registration and/or `avdmanager list avd`; `running` requires a live owned child AND `adb get-state=device` AND `sys.boot_completed=1`; start refuses an unknown AVD; boot timeout kills the process and reports failed | Parser tests, lifecycle tests (never running while getprop≠1), real-child harness, refusal E2E |
| RISK-VAVD-03 | Orphan emulator processes, cross-device kill, or corruption from two windows | Medium | High | One main-process manager owns every process; per-AVD phase lock refuses a second start/stop; stop uses `adb emu kill` then kills the OWNED pid tree; `will-quit` awaits shutdown; delete refuses a running AVD; ports are allocated around ADB-visible and managed serials | Lifecycle/stop tests, real child-tree harness asserting the pid is gone, `isRunning` delete refusal, quit handler review |
| RISK-VAVD-04 | Large image downloads without size/licence information | High | Medium | `sdkmanager` does not expose download sizes, so the plan states that explicitly and shows real free disk and real licence files; install still needs a server plan + `approved: true` and never accepts a licence (stdin closed); AVD create also checks installed image bytes + 2 GiB headroom | Plan fields tests; existing real fake-sdkmanager licence/cancel tests; no silent download path exists |
| RISK-VAVD-05 | Emulator ABI/GPU/RAM/disk mismatch produces a confusing failure | Medium | Medium | Host ABI gates image compatibility; RAM/disk minimums and GPU adapters are measured; AVD create refuses low disk; boot timeout names the last ADB state and kills the process; restart is available from failed/crashed rows | Host evaluation tests, image compatibility tests, boot-timeout test |
| RISK-VAVD-06 | Flutter protocol is implemented from documentation but untested, or debug is overclaimed | High | High | The session is only "started" after `app.started`, reload/restart success only after code 0, and the UI/docs state NOT VERIFIED; the VM service URI is data only; no Dart VM debugger exists; gated real journey is skipped | Real-child documented-frame harness (not acceptance); gated Playwright test; explicit "M12 incomplete" in UI/docs |

## Flutter/Dart debugger + E2E reliability (session 18)

| ID | Risk | Likelihood | Impact | Mitigation in this repository | Verification |
|---|---|---|---|---|---|
| RISK-FLT-01 | Flutter DAP adapter protocol/launch shape drifts (toolArgs, program/cwd, custom requests, stdio framing) | Medium | High | Registry entry uses the official `flutter debug-adapter` (stdio); launch config sends `program`, `cwd`, `toolArgs: ['-d', serial]`; hot reload/restart use only the documented `hotReload`/`hotRestart` custom requests; the scripted DAP child asserts the exact frames | Protocol test through the production IdeService; gated real journey still required before any claim |
| RISK-FLT-02 | Adapter owns a `flutter run` child that leaks on disconnect/crash | Medium | High | The adapter is spawned as an owned stdio child; disconnect kills the adapter's tree through the existing DAP lifecycle; session/program context is retained for restart; app quit disposes all adapters | Scripted child disconnect test; existing DAP shutdown tests; real Flutter leak test remains gated |
| RISK-FLT-03 | Wrong device is targeted or a physical device is destabilised | Medium | High | `deviceId` must be in Flutter's LIVE `devices --machine` list at launch; the adapter receives `-d <serial>`; no fallback device is ever chosen | Refusal E2E, protocol test asserting toolArgs; gated emulator + physical acceptance |
| RISK-FLT-04 | A missing Flutter SDK is presented as a working Dart debugger | Medium | High | Registry availability is a filesystem probe; the debug launch refuses before spawn with the install hint; the Flutter mode states "Not verified in this build"; gated journey is skipped, not replaced by the scripted harness | Refusal Playwright; docs/matrix statuses; completion rule recorded |
| RISK-E2E-01 | Full-suite load flakes mask real UI races (composer overlap, install trust, restart button) | High | Medium | Composer now re-pins from measured scroll geometry in the post-layout frame (not a React state ref); install tests assert the trust verdict and report last-run/output on failure; Restart waits for the settled row and an enabled control before clicking | Repeated stress: streaming 5/5, installs 6/6, Restart 4/4; mandatory clean full run recorded in TEST_EVIDENCE |

## Ultimate Adaptive IDE slice (2026-11-01)

| ID | Risk | Likelihood | Impact | Mitigation in this repository | Verification |
|---|---|---|---|---|---|
| RISK-ADP-01 | Adaptive tool visibility hides a tool the user needs (or leaves an empty sidebar) | Medium | Medium | Auto rules only hide Android outside Android/Flutter; the customization popover can always show/hide any tool; a hidden current tab falls back to Explorer; "Use adaptive defaults" resets | `workspace-profile.test.ts` + adaptive E2E (hide/show/reset) |
| RISK-ADP-02 | Layout presets overwrite user layout or lie after manual changes | Medium | Medium | Presets only set existing panel fields; applying persists immediately; any manual resize/tab/toggle clears the preset label to "Custom" | `layout-presets.test.ts` + E2E preset → reload restore |
| RISK-ADP-03 | Switching/creating projects discards unsaved editor buffers | Medium | High | `openFolder`, `createProject` and `cloneRepository` refuse while any tab is dirty; the switcher disables rows and shows the reason; no silent discard | Dirty-switch E2E assertion |
| RISK-ADP-04 | Pinned projects disappear or point at deleted folders | Low | Medium | Pins are ids into the DB recents, capped/validated on read; missing recents stay visible with a badge and are not opened; Continue picks the first non-missing | `project-library.test.ts` + pin/reload E2E |
| RISK-ADP-05 | Smart Entry claims a workflow that is not real (e.g. Quick Code/Flutter) | Medium | High | Every goal maps to an existing real template or action; Flutter writes a real scaffold but README/UI state that build/run needs the SDK; no toolchain claim | `entry-goals.test.ts` + Flutter scaffold E2E (files on disk) |
| RISK-ADP-06 | The shell becomes prettier but hides missing extension/AI functionality | Medium | High | Contributed extension views are explicitly NOT implemented; docs and traceability say so; no fake extension icons/views | Traceability/roadmap status + refusal copy |

## Genuine VSIX contribution UI (session 20)

| ID | Risk | Likelihood | Impact | Mitigation in this repository | Verification |
|---|---|---|---|---|---|
| RISK-EXT-01 | A malicious manifest escapes the package via icon paths or injects HTML/script into the sidebar | Medium | High | Icons must be package-relative, `realpath`-confined, PNG/SVG/JPEG/WebP, ≤256 KB; served as `data:` URLs and rendered only through `<img>` under `img-src 'self' data:`; tree nodes are bounded values, never HTML; renderer never executes extension code | `extension-contributions.test.ts`, `extension-service.test.ts` (traversal/non-image), sandbox serialization tests, E2E asserts the data URL |
| RISK-EXT-02 | A tree provider returns huge/cyclic/function-bearing payloads or hangs | Medium | High | 500 nodes/level, 500-element handle cap, label/description/tooltip/context bounds, JSON-clone args (≤4 KB), 8 s tree timeout returns an error without killing the host, schema validation in manager and preload | Sandbox tree tests, manager schema parse, fixture async tree E2E |
| RISK-EXT-03 | One extension crashes/hangs and takes down others or the app | Medium | High | One utility process per extension, max 4 live (LRU), 10 s command budget kills only that host, activation timeout; per-session pending maps; renderer shows the failed state and retry | Host design tests remain limited; fixture E2E proves isolation from the app; a multi-host crash E2E is a next step |
| RISK-EXT-04 | Workspace switch leaves a host reading the old root | Medium | High | Workspace changes stop all hosts before the renderer sees the new root; sessions carry their own root; start/stop serialized; stale-child messages/exits ignored; `workspace-read` requires trust at launch and per read | Workspace switch/return E2E (config isolation + hash); trust unit tests |
| RISK-EXT-05 | Configuration writes poison storage or leak across projects | Medium | High | Only declared keys in the package namespace; type/enum/range validated before write and re-validated on read; rows keyed by extension id + workspace; removed on uninstall | Service config tests, E2E workspace/user scoping |
| RISK-EXT-06 | A manifest hijacks a built-in shortcut or another extension's command | Medium | Medium | Keybindings must target the package's own contributed command; reserved IDE chords skipped; duplicates skipped; CODE-only while not typing; tree/menu commands executed by extension id and only if that host registered them | `extension-ui.test.ts`, `extension-contributions.test.ts`, sandbox scoped `executeCommand` |
| RISK-EXT-07 | The UI overclaims compatibility or hides unsupported contributions | High | High | Five explicit statuses; per-kind audit at install; matrix documents every partial/unsupported API; declarative-only executable contributions refused; webviews audited | Status tests, matrix, E2E status pill |
| RISK-EXT-08 | Icon cache/memory or status rows accumulate after uninstall/LRU | Low | Medium | Icon cache cleared when an extension leaves the enabled set; tree state reset; manager retains at most 10 statuses; 4 live hosts | Code review + E2E uninstall; no long-soak measurement |
| RISK-EXT-09 | `vm` is mistaken for a hard security boundary | Medium | High | Documented in sandbox, matrix and ADR-013; compensating controls are the separate process, explicit permissions, trust check, no inherited secrets, bounded API | Documentation + ambient-authority tests; OS isolation remains future work |

## AI-native coding and safe proposals (Session G)

| ID | Risk | Likelihood | Impact | Mitigation in this repository | Verification |
|---|---|---|---|---|---|
| RISK-AI-01 | Prompt injection in repository content drives an unsafe action | High | High | System prompt marks code/comments/diagnostics/build output as untrusted data; model has no IPC/tool access in direct action mode; edits only become proposals; approval is the write boundary | `code-ai-service.test.ts` (sensitive/proposal refusal), E2E traversal/symlink/stale |
| RISK-AI-02 | Sensitive files or secrets are sent to a provider | Medium | High | Sensitive path regex + workspace service's `secretGuarded`, exclusion even for explicit mentions; shared `SecretRedactor` on packed content; disclosure lists exactly what is sent and what was excluded | Unit sensitive exclusion; E2E disclosure + no-provider state |
| RISK-AI-03 | A stale AI proposal overwrites newer user edits | High | High | sha256 base hashes per file; preview and apply re-check; conflicts mark files `conflicted` and write nothing; dirty-buffer paths refused | `code-patch-service.test.ts`; E2E stale/dirty journeys |
| RISK-AI-04 | Partial multi-file apply leaves half-written state | Medium | High | Pre-write snapshots, temp-file + rename writes, rollback on any mid-sequence failure; per-file status persisted | Unit rollback test; per-file E2E |
| RISK-AI-05 | Path traversal or symlink escape writes outside the workspace | Medium | High | `resolveWorkspacePath` + component `lstat`/realpath checks; absolute/`..` refused; symlink components refused before read/write | Unit junction tests; E2E traversal/symlink |
| RISK-AI-06 | AI conversation or proposal crosses projects | Medium | High | Migration 31 `workspace_path` on chat sessions and patches; service refuses other workspace; renderer resets context on switch | `code-chat-service.test.ts`, `code-patch-service.test.ts`, E2E isolation |
| RISK-AI-07 | Context collection leaks or blows the model budget | Medium | Medium | 12-block cap, per-source char caps, 60%-of-window/user budget, overflow reported; no silent full-repo crawl | `code-ai-service.test.ts` budget test |
| RISK-AI-08 | Undo restores over a file changed after apply | Medium | High | Every applied file's after-hash is re-checked before any restore; mismatch refuses the whole undo | Unit undo-conflict test |
| RISK-AI-09 | The UI overclaims live AI/provider capability | High | High | Matrix distinguishes verified deterministic provider, implemented-but-blocked hosted providers, partial and unsupported behaviour; no-provider state is tested | `AI_CAPABILITY_MATRIX.md`, E2E no-provider |
| RISK-AI-10 | A malformed model answer is partially applied or crashes the action | Medium | Medium | Strict JSON extraction/schema, op/path bounds, malformed/prose-only refusal before patch creation | `code-ai-proposal.test.ts`; malformed-answer path |
| RISK-AI-11 | AI-runtime compromise is mistaken for an OS sandbox | Medium | High | The AI layer runs in the normal Electron main process with the existing provider/secret store; no hard boundary is claimed | Matrix + ADR-014 |

## Cross-surface async state (Session G full-suite finding)

| ID | Risk | Likelihood | Impact | Mitigation in this repository | Verification |
|---|---|---|---|---|---|
| RISK-UI-01 | A newer refresh event is dropped while an older provider fetch is in flight, leaving stale rows while storage already holds the new value | Medium | Medium | Every extension-tree refresh chains behind the previous load instead of returning the pending promise; a failed earlier load does not block the tail | `extension-tree-store.test.ts` holds the first fetch open, fires a second refresh, resolves the first with the old label, and asserts the newer label wins; complete Playwright suite |

## Native multi-window isolation (Session H)

| ID | Risk | Likelihood | Impact | Mitigation in this repository | Verification |
|---|---|---|---|---|---|
| RISK-WIN-01 | A handler uses a global active workspace and acts on the wrong project | Medium | High | One IPC wrapper resolves the sender's window and runs every handler inside its AsyncLocalStorage workspace scope; service access goes through per-window proxies | `window-context.test.ts`; two-window isolation/adaptive E2E |
| RISK-WIN-02 | A renderer forges a window id to control another window | Low | High | Window ids are display data; authorization uses the actual `WebContents` sender and request ids issued to it | Handler wrapper and close-response sender checks |
| RISK-WIN-03 | Two windows edit the same project with last-writer-wins | Medium | High | One-window-per-project policy: `openNew` focuses the owner, `openFolder` refuses a cross-window switch, DB unique open-path index is the final guard | multi-window same-project E2E, window repository test |
| RISK-WIN-04 | Closing one window kills or leaks another window's work | Medium | High | Per-window task/build/test/terminal/LSP/DAP/extension-host ownership; close disposes only that session; app quit disposes all | concurrent task/build/debug E2E, child crash, renderer-count cleanup |
| RISK-WIN-05 | Window state restoration restarts privileged work or reopens deleted projects | Medium | High | Only installed views/tabs/layouts are restored; rows missing on disk/duplicate/project-less are skipped; no task/terminal/debugger is auto-launched | restart recovery E2E, missing project E2E |
| RISK-WIN-06 | Closing with unsaved changes loses data | Medium | High | Main asks the renderer for a real dirty count; explicit Save All/Discard/Cancel; per-file failures keep the window open; quit uses the same gate | dirty close E2E (cancel/discard/save) |
| RISK-WIN-07 | Extension/workspace settings leak across projects | Medium | Medium | Per-window extension host and tree state; workspace-scoped configuration ids checked against the sender's project row; per-path trust map | VSIX A/B settings E2E |

## Visual designer and per-window preview (Session I)

| ID | Risk | Likelihood | Impact | Mitigation in this repository | Verification |
|---|---|---|---|---|---|
| RISK-DES-01 | A stale designer save overwrites newer external edits or an unsaved editor buffer | High | High | Every edit names a base revision; save names expected revision and checks the original file sha256 via `writeWorkspaceFile({expectedHash})`; dirty Monaco paths are refused; a failed save keeps dirty state | `designer.spec.ts` external-edit and dirty-buffer journeys; parser/registry tests |
| RISK-DES-02 | Regex/whole-document regeneration corrupts unrelated source | High | High | Source-spanned parser; operations splice only the targeted text/attribute/style/close-tag span; malformed documents are read-only; unknown constructs keep their reason | `designer-html.test.ts` preservation/refusal; E2E save/reopen compares disk |
| RISK-DES-03 | The designer preview executes project scripts or exfiltrates data | High | High | Preview is reconstructed from the parsed source: scripts/iframes/objects/embeds/noscript/event handlers/unsafe URLs removed; CSP blocks connections/frames/objects; iframe sandbox has `allow-scripts` only; preview window is sandboxed and origin-pinned | `designer-html.test.ts` sanitization; `designer.spec.ts` asserts the script payload is absent and the preview does not execute it |
| RISK-DES-04 | One window's preview server/window interferes with another window | Medium | High | Per-window `PreviewSession` owns its server, ephemeral port, preview window and designer lease; close/dispose/workspace switch stop only that session | `preview-multi-window.spec.ts` two independent servers, close A/B survival, renderer crash isolation |
| RISK-DES-05 | A malicious page spoofs designer selection messages | Low | Medium | Messages are accepted only from the exact iframe `contentWindow` and tagged with the designer source; the iframe origin is opaque (`sandbox` without `allow-same-origin`) and the document is script-free except the loopback bridge | Bridge checks in `CodeDesignerCanvas.tsx`; sanitization tests |
| RISK-DES-06 | Designer dirty state is missed by native close/quit | Medium | High | Renderer registers designer save/dirty functions in the shared window-close registries; native close asks for the combined count; Save All saves editor and designer documents | `designer.spec.ts` native close Save All journey |
| RISK-DES-07 | Unsupported frameworks are presented as implemented designers | High | High | Detection produces only named blockers; capabilities framework/level are not fabricated; feasibility doc states not implemented; there is no fake canvas | `designer-adapters.test.ts`; UI/blocker inspection; ADR-016 |
| RISK-DES-08 | A crashed preview renderer leaves an orphan server/window | Medium | Medium | `render-process-gone` records a redacted local diagnostic, destroys the dead window, stops its server and notifies the owner; owner disposal remains idempotent | `preview-multi-window.spec.ts` real `forcefullyCrashRenderer` journey; two-window cleanup journey |
| RISK-DES-09 | Designer capability claims exceed the supported subset | Medium | High | Contract/docs name the exact subset; unsupported properties/attributes/markup are refused with reasons; no React/JSX/external-CSS claim; framework candidates are blocked | Parser/operation refusal tests; traceability + `DESIGNER_FRAMEWORK.md` |

## Extension APIs, prompts, output and webviews (Session J)

| ID | Risk | Likelihood | Impact | Mitigation in this repository | Verification |
|---|---|---|---|---|---|
| RISK-EXT-10 | A webview escapes into the SXCLAW renderer or gains privileged APIs | Medium | High | Webview HTML is a separate loopback document framed by `<iframe sandbox="allow-scripts">` with no `allow-same-origin`; CSP blocks connections/frames/objects/forms/base; no Node/preload/IDE IPC is reachable; resource URLs are tokenised and package-confined | E2E evaluates `require`, `process`, `desktopApi` inside the frame; unit CSP/bridge-ordering tests; ADR-017 |
| RISK-EXT-11 | A webview resource reads outside its extension package | Medium | High | Tokenised `/resource/<token>/<viewId>/<path>` only; allowlisted MIME; `realpath` prefix check every request; 5 MB cap; executable/unknown types 404 | `extension-webview.test.ts` traversal/other-token/EXE refusals; `asWebviewUri` package check test |
| RISK-EXT-12 | A webview floods the renderer/host with messages or giant payloads | Medium | Medium | JSON-serialisable payload cap 64 KB; 200 messages per 10 s in both directions; per-instance mounted only while the view is open; message events are not persisted | Unit preload/contract limits; sandbox/E2E messaging; code review of both directions |
| RISK-EXT-13 | A webview navigates to the public network or a `data:` document, bypassing the served CSP | Medium | High | Main `will-frame-navigate` permits only loopback/`about:blank`; bridge intercepts external anchor clicks and reports them; target windows denied | E2E external link/direct location escape; no `example.com` frame in the page |
| RISK-EXT-14 | An extension prompt overwrites or answers a prompt in another window | Low | High | One manager per window; random UUID request ids; the response must resolve a pending request in the sender's manager; host request ids are correlated separately | Three-window/multi-host E2E; pending map is per session; ADR-017 |
| RISK-EXT-15 | A legitimate command is killed because it waits for user input | Medium | High | The 10 s command watchdog is re-armed while a real prompt is pending or within 15 s of prompt activity; a synchronous loop has no UI activity and is still killed | Developer-tools Quick Pick/Input Box journey + failure-fixture hang journey |
| RISK-EXT-16 | Output buffers grow without bound or survive a stopped host | Medium | Medium | Host channels capped at 20, 2,000 lines/256 KB; renderer mirrors the caps and adds a truncation marker; stop/disable/workspace switch/window close emit disposal | Bulk-output measurement (101,976 chars, truncation marker); stop journey removes `.code-output`; channel unit test |
| RISK-EXT-17 | `workspace.fs` escapes the workspace via symlink/junction, absolute path or a stale trust verdict | Medium | High | `workspace-read` permission + trust checked per request; `Uri` file only; realpath confinement; traversal/absolute refusal; directory listings skip symlinks; 1 MB read cap; no writes | Sandbox tests for URI/FS; real fixture reads; refusal code in manager; trust tests |
| RISK-EXT-18 | A crashed/hung extension takes down the IDE or another extension | Medium | High | One disposable utility process per extension; host kill on synchronous overrun; pending requests rejected; output/webview server cleanup; other hosts unaffected | Failure-fixture hang journey shows host failed while IDE and tools host remain running; metrics show both hosts removed on stop |
| RISK-EXT-19 | Capability reporting overclaims Marketplace compatibility | High | High | Five honest statuses; per-package supported/unsupported/limitations lists; matrix names every partial/unsupported API; no "VS Code compatible" claim | `extension-runtime` E2E denies an unapproved permission, reports unsupported APIs and asserts the capability report; matrix review |

## Premium workbench, marketplace and AI interaction (Session K)

| ID | Risk | Likelihood | Impact | Mitigation in this repository | Verification |
|---|---|---|---|---|---|
| RISK-UX-01 | An AI proposal takes over the editor/diff and loses user context | High | High | Proposal creation calls only `refreshCount`; the AI dock is not opened for edit actions; a compact non-modal floating card shows disclosure/result; Changes opens only from explicit Review Changes | `ai-coding.spec.ts` P0 test asserts unchanged tab, group count, Ln/Col, Monaco scroll, selected text, no overlay/AI sidebar, and restoration after review |
| RISK-UX-02 | Neutral theme still leaks dark/navy surfaces in light/system mode | High | Medium | Shared semantic tokens plus explicit light overrides for Aperture, chat pane/header, composer, starters, right panel, trust bar and icon rail; system follows matchMedia | `professional-workbench.spec.ts` computes colors for Code/Agent shell in dark, light and live system; screenshots inspected |
| RISK-UX-03 | Remote marketplace Markdown/HTML executes or exfiltrates | High | High | Readme/HTML rendered through the plain Markdown renderer after stripping script/style/HTML; remote docs fetched only from the configured registry origin; links use validated `app.openExternal`; images use no-referrer | Marketplace E2E injects a script payload into README and asserts it is absent/unexecuted; origin-confined catalog fetch in unit tests |
| RISK-UX-04 | A malicious registry redirects documentation/assets to an internal service (SSRF) | Medium | High | `#registryUrl` accepts relative/absolute URLs only on the configured registry origin; scheme/credentials checked; read caps/timeouts | Unit tests exercise same-origin metadata/docs; code review of `#readCatalogFile` |
| RISK-UX-05 | Marketplace installs unreviewed code or lies about permissions | High | High | Install now stages the real archive, audits manifest permissions/contributions/compatibility, and requires a second explicit Confirm; token single-use/TTL/cap/window-bound; unsupported manifests refuse before any write | `extension-marketplace.spec.ts` review rows + install; incompatible package refusal; `extension-service.test.ts` staging/token expiry semantics |
| RISK-UX-06 | Publisher/checksum is presented as authenticity | Medium | High | UI explicitly says publisher verification is unavailable; checksum is labelled registry-provided/verified during installation, never a signature or malware scan | Marketplace UI/E2E asserts “Not provided by Open VSX” and checksum wording |
| RISK-UX-07 | Contextual project actions claim capabilities the toolchain lacks | High | High | Rows derive from real profile capabilities; Build calls the real scheduler; Tests discovers real suites and refuses without a runner; Debug/Android open real panels; missing tools remain named blockers | Professional-workbench test starts a real Node build and checks the artifact + debugger route; existing toolchain refusal tests remain |
| RISK-UX-08 | Theme/UI changes regress existing surfaces | Medium | High | Selectors/structure preserved; computed colors read from rendered DOM; screenshots inspected; full Playwright suite required | Full gate run (see TEST_EVIDENCE.md) |
| RISK-UX-09 | OAuth or `.vscode` execution is implied without an implementation | High | High | No login/config UI/API was added; traceability, roadmap, UX doc and final report explicitly mark P2/P4 not implemented | Documentation + absence of authentication contracts; no fake login fixture |
| RISK-UX-10 | An installed extension update applies newly declared permissions without a staged review | Medium | High | Session L refuses the legacy `extensions.update` path and stages the real manifest/permission delta before Confirm; the previous package is retained for rollback | `extension-service.test.ts` staged update/rollback; `extensions.spec.ts` check → review → confirm + rollback affordance |

## Inline AI editing, shared providers and Session L update/settings

| ID | Risk | Likelihood | Impact | Mitigation in this repository | Verification |
|---|---|---|---|---|---|
| RISK-AI-20 | Inline preview shows text that differs from the bytes that will be written | Medium | High | Preview is computed only from MAIN's `codepatch.review` before/after; source model untouched; any buffer/model mismatch invalidates the map; apply re-validates hashes | Inline E2E asserts unchanged disk bytes before approval and exact accepted content; stale/dirty safety journeys remain |
| RISK-AI-21 | View zones/decorations drift across tabs, edits or stream updates | Medium | Medium | Per-model decoration ownership and cleanup, `heightInPx` from live line height, model-change nonce, stale invalidation, decided-file filtering | Multi-file/tab-switch E2E, inline-diff tests, visual screenshots |
| RISK-AI-22 | Unverified/custom models appear usable or silently route elsewhere | High | High | Registry lists all enabled models but marks unverified disabled; send re-checks verification and provider id; no fallback routing; selected endpoint proven by two-provider E2E | `code-chat-service.test.ts` unverified refusal; custom-provider E2E request counts |
| RISK-EXT-20 | Staged update backup leaks or rollback restores the wrong package | Medium | High | Backup only under managed extensions root with persisted record, one retained copy per id, bounded by package limit, path confinement; uninstall/next update prunes; rollback removes new path first and restores row last | `extension-service.test.ts` old/new directory assertions and explicit rollback |
| RISK-CFG-20 | Untrusted `.vscode/settings.json` changes editor behavior or executes code | Medium | Medium | Read-only JSONC parser with bounded supported types; no script/task execution; unknown keys untouched; values range-checked | `vscode-settings.test.ts` invalid values; `vscode-config.spec.ts` real editor behavior |

## Extension identity/state and workspace execution (Session M)

| ID | Risk | Likelihood | Impact | Mitigation in this repository | Verification |
|---|---|---|---|---|---|
| RISK-EXT-21 | One extension reads another extension's secrets/session | Medium | High | Secret reference is hashed from extension id + key; MAIN passes only the calling host's id; auth rows are queried by extension id and removal re-checks ownership | `extension-runtime-state.test.ts`, `extension-auth-service.test.ts`, sandbox state test |
| RISK-EXT-22 | A local auth token leaks to renderer/logs/other extensions | Medium | High | Token only in encrypted store and the owning host's getSession result; DB stores a reference; no token in renderer events/logs; consent per extension | Auth unit + extension-runtime E2E assert token boolean only and sign-out |
| RISK-EXT-23 | Workspace state leaks across projects | Medium | High | State primary key includes scope and workspace id; host snapshot is per window; E2E runs two real windows with different workspace values | two-window extension-runtime test |
| RISK-EXEC-21 | A malicious tasks.json runs shell strings or escapes the workspace | Medium | High | Only `type: process` with static argv; shell/dependency/platform entries refused; cwd/env/variables validated and confined; managed trust gate and sanitized env | parser tests + real task E2E with refusal notes |
| RISK-EXEC-22 | launch.json starts a debugger after a failed/missing preLaunchTask | Medium | High | preLaunchTask resolved through detected tasks, run to completion, must be `passed`; otherwise typed error and no DAP session | `vscode-launch.spec.ts` failed-pre-launch assertions |
| RISK-AI-23 | Hunk decisions apply stale offsets after an earlier write | Medium | High | Decisions are applied as one atomic set against the captured before hash/current hash; all hunks must be decided; changed file rejects with `E-PATCH-HUNK-STALE`; no incremental offsets | patch-service hunk tests + hunk E2E |
| RISK-EXT-24 | Contributed language activation misses an already-open model | Medium | Medium | Activation retags existing `/sxclaw-workspace/` models and the editor publishes model language changes | unchanged TextMate E2E passes after the fix |

## Dependency-aware tasks, Python launch and grounded activity (Session N)

| ID | Risk | Likelihood | Impact | Mitigation in this repository | Verification |
|---|---|---|---|---|---|
| RISK-EXEC-25 | A dependency cycle or missing label launches unintended tasks | Medium | High | Graph is validated before any child starts; cycles name the path; missing labels name the dependency; parser also rejects them; no root row is created on refusal | `vscode-tasks.test.ts` + `code-task-orchestration.test.ts` (files untouched after refusal) |
| RISK-EXEC-26 | A failing/stopped prerequisite still lets the dependent run | Medium | High | Every dependency result must be `passed` or genuinely ready; otherwise `E-TASK-DEPENDENCY-FAILED`/`E-TASK-ABORTED` and the root is never launched | real sequential/parallel/failure/cancel orchestration tests + E2E |
| RISK-EXEC-27 | A background watch is treated as ready when the process merely spawned | High | High | Readiness requires the declared literal marker through `runUntilReady`; death/timeout blocks dependents; graph cleanup stops owned watches | real watch ready/death tests + E2E |
| RISK-EXEC-28 | Shell tasks become an unreviewed command-injection path | High | High | Shell requires trust **and** exact-command approval; one command line (no args concatenation); platform shell invocation with verbatim argv; output bounded | shell refusal-before-approval and approved-run E2E; parser refusal for shell args |
| RISK-EXEC-29 | A workspace-supplied matcher regex causes ReDoS | Medium | High | Only four built-in matchers are parsed; custom `endsPattern` is accepted only as a literal fragment; no user regex is executed | parser marker tests + matcher path/confinement tests |
| RISK-EXEC-30 | Matcher diagnostics point outside the workspace or persist after a fix | Medium | Medium | Every path is resolved and confined; task diagnostics are replaced on each run and cleared at run start; cap 200/500 | `code-task-problems` path case; clean-rerun test |
| RISK-DBG-30 | Python launch maps to the wrong interpreter or a non-existent file | Medium | High | `pythonPath` is an explicit file validated in MAIN; program must be `.py`; a missing interpreter returns `DAP_PYTHON_MISSING`; no shell string | `vscode-launch.test.ts` + real debugpy E2E |
| RISK-DBG-31 | Node attach targets a remote/credentialed endpoint or kills the external process | Medium | High | Exactly one loopback port/`ws://` URL is accepted; credentials/remote hosts/pathless URLs refused; duplicate attach refused; detach never signals terminate | attach validation tests + real external-process E2E (heartbeat survives) |
| RISK-AI-24 | AI activity rows fabricate tool calls or leak file content | High | High | Chat activity is emitted only by the service path; agent rows use the real tool name plus safe fields (path/query/task id/count); no reasoning/content echo | service activity assertions + `agent-tool-activity.test.ts` + E2E context/complete rows |
| RISK-CFG-30 | A preLaunchTask shell task is silently auto-approved by a debugger | Medium | High | `preLaunchTask` uses `runToCompletion` without shell approval, so a shell task returns `E-TASK-SHELL-APPROVAL` and no debugger starts | parser/service behavior; documented in workspace config |
| RISK-SEC-30 | External-auth groundwork is mistaken for a working sign-in | High | High | No provider registration, client id or token exists; the module is protocol validation only; the specification says not implemented; local `sxclaw.local` remains the only auth | `external-auth-pkce.test.ts` (pure protocol); docs/roadmap/traceability status |

## Python attach, readiness and quality engineering (Session O)

| ID | Risk | Likelihood | Impact | Mitigation in this repository | Verification |
|---|---|---|---|---|---|
| RISK-DBG-32 | Awaiting debugpy's attach response before releasing the target deadlocks | High | High | Start `attach`, set breakpoints, send `configurationDone`, then await the attach response with a timeout | Real Python attach E2E; timeout returns `DAP_ATTACH_TIMEOUT` |
| RISK-DBG-33 | Detach kills an externally owned Python process | High | High | SXCLAW owns only its DAP socket, not the target adapter; `terminateDebuggee:false`; no child kill for attach | Heartbeat continues after detach in the real E2E |
| RISK-EXEC-31 | A label resolves to the wrong task across sources | Medium | High | Exact id first; multiple label matches throw `E-TASK-AMBIGUOUS`; cross-source references require explicit `task:<id>` | Unit ambiguity test; cross-source real E2E |
| RISK-TOOL-31 | Readiness says “missing” before any probe ran | High | Medium | Readiness card is withheld until the environment snapshot exists and the one-time workspace refresh finishes | Visual baseline waits for `data-level="ready"`; unit readiness model |
| RISK-TOOL-32 | A runtime is presented as a development SDK | Medium | High | .NET SDK comes from `dotnet --list-sdks`; a runtime-only state is `partial`; NetCoreDbg is a separate component | Readiness unit test + machine-adaptive C# E2E |
| RISK-AI-25 | AI session DTO leaks an internal field and breaks list validation | High | High | `CodeChatService` projects rows onto the strict session contract; unit test asserts exact keys | Real AI E2E + session DTO unit test |
| RISK-AI-26 | Activity rows clip the reply or hide it above the viewport | Medium | Medium | Activity is a bounded strip outside the transcript; transcript re-pins on activity/layout changes | Visual baseline screenshot inspection |
| RISK-UX-31 | A “deterministic” screenshot differs due to animations/toasts/theme | High | Medium | Reduced motion, injected no-animation CSS, toast dismissal, fixed window sizes, isolated profile, SHA-256 manifest and host/DPI policy | Visual baseline spec + manifest |
| RISK-PERF-31 | A measurement is presented as a universal target | Medium | Medium | Numbers are labelled host-specific; only lifecycle bounds are asserted; second debugger outlier recorded | `session-o-workloads.md` + JSON |

## Performance and visual regression engineering (Session P)

| ID | Risk | Likelihood | Impact | Mitigation in this repository | Verification |
|---|---|---|---|---|---|
| RISK-DBG-34 | A launch with no possible stop blocks on the stop timeout | High | High | Skip `#settleInitialStop` unless `stopOnEntry` or breakpoints; later events still update state; timeout 1.2 s when used | Soak before 12.2 s → after 562/563 ms; regression lock <4 s |
| RISK-PERF-32 | Dirty changes rescan every open model on each keystroke | High | Medium | Dirty read through a ref; model-sync effect no longer depends on `dirty` | 30-tab typing 558→487 ms; single-file 69.9 ms |
| RISK-PERF-33 | A harness-driven number is reported as product latency | High | High | Renderer-internal DOM/MutationObserver measurements; separate harness duration; host-specific caveats | `session-p-performance.json`, `session-p-typing.json` |
| RISK-VIS-31 | A byte hash or regenerated screenshot hides a regression | High | High | Perceptual pixel diff, dimension check, diff images, explicit approval with reason, baseline never auto-updated | `visual:compare` 10/10 pass; approval.json |
| RISK-VIS-32 | Non-deterministic hover/toast/theme contaminates a baseline | High | Medium | Parked mouse, dismissed toasts, fixed bounds via `setBounds`, reduced motion/no-animation CSS, isolated profile | Stabilized visual captures; diff report |
| RISK-A11Y-31 | Muted text misses WCAG AA | High | Medium | Computed-color contrast gate; dark tertiary #8A8A8A, light #6E6E6E | Status/trust failures fixed; contrast suite passes |
| RISK-A11Y-32 | Increased text scaling clips the workbench | Medium | Medium | Real 125%/150% zoom checks of topbar/editor/status/tabs and horizontal overflow | Scaling E2E passes at 1600×900 |
| RISK-PERF-34 | Soak RSS growth is misreported as a leak | Medium | Medium | Record RSS; assert only process-count/lifecycle bounds; label the growth unexplained | `session-p-soak.json` |

## Visual coverage, catalog scale and 100-cycle reliability (Session Q)

| ID | Risk | Likelihood | Impact | Mitigation in this repository | Verification |
|---|---|---|---|---|---|
| RISK-VIS-33 | A new critical view is never compared because it is absent from a hand-maintained manifest | High | High | Comparator scans all current/baseline PNGs; a new view is `new-view` until approved | 23/23 views pass; comparator unit tests |
| RISK-VIS-34 | A 1% pixel tolerance hides a missing control | Medium | High | Each view also has semantic assertions in its production spec (titles, controls, states); diff images inspected | Marketplace/extension/debug/AI/multi-window E2E |
| RISK-EDIT-31 | Closing the last tab leaves Monaco attached to a detached container | High | High | Dispose editor and clear `editorRef` when the last tab closes; create effect re-runs on the next tab | 100-cycle soak previously failed; now completes with a live editor |
| RISK-PERF-35 | Batch typing duration is presented as per-key latency | High | High | Renderer per-key keydown→paint samples; batch/harness recorded separately | 30-tab per-key median 7.4–11.5 ms; AI-stream median 11.1 ms |
| RISK-CAT-31 | Large catalogs render every row or mix stale searches | High | High | Virtualized rows, paged loopback registry, DOM row bound and result uniqueness checks | 5,000-record fixture: 12 DOM rows, 1-result search |
| RISK-SOAK-31 | A short soak is presented as leak-free certification | High | Medium | Explicit 100-cycle schedule, checkpoints, process-count bound, RSS recorded but not classified | `session-q-soak-100.json`; 0 running tasks/live DAP |
| RISK-IO-31 | Windows indexer/scanner makes an atomic secret rename fail transiently with EPERM | Medium | High | Windows-only bounded retry of EACCES/EBUSY/EPERM around the same synced-temp rename; permanent errors fail closed | `atomic-rename.test.ts`; full unit run on the final tree is clean |
| RISK-PROC-31 | A just-exited language server's recycled Windows PID is killed as a new debuggee | Low | High | LSP shutdown waits for the real child exit (bounded 500 ms) and kills only a child still reporting no exit/signal; no duplicate PID kill in IdeService | `soak-100.spec.ts` failed before the fix and passed 100 cycles after it |
