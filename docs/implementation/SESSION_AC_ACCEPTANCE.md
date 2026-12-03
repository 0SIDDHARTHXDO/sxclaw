# Session AC — acceptance matrix

**2026-11-06 · 70 directive IDs. Results: 36 PASS · 33 BLOCKED · 1 NOT TESTED · 0 FAIL · 0 NOT APPLICABLE.
No green status for a blocked prerequisite. Environment identity: Windows 10 19045 x64, Node 24.20.0,
Electron 44.1.1, Playwright 1.58.0; packaged acceptance via rc5 `0.1.0-rc.ab.5` executable; source
identity `3cafac24c2c339879fecc2ffea6512e4c483960730fa9cc691e1921abf7461b7`.**

Machine-readable: `session-ac-evidence/acceptance-matrix.json` (same mapping). Evidence prefixes:
`final-ac/` = session-ac-evidence/final-ac; `ac-ev/` = session-ac-evidence.

## Native C++

| ID | Result | Evidence / blocker |
|---|---|---|
| AC-CPP-01 Real MSVC Debug build | **PASS** | `ac-ev/cpp-real-acceptance.json` build-debug exit 0; packaged S-CMAKE + R-ENV journeys |
| AC-CPP-02 Real MSVC Release build | **PASS** | build-release exit 0; S-CMAKE Release target |
| AC-CPP-03 Real executable stdout | **PASS** | `ac-native-answer=42`; packaged run row `ui-native-answer=42` |
| AC-CPP-04 Genuine CTest execution | **PASS** | ctest −C Debug/Release both pass; V-TEST packaged journeys |
| AC-CPP-05 Matching debug symbols | **PASS** (presence) | `answer.pdb` beside Debug EXE; symbol *runtime* use is AC-CPP-06..09, blocked |
| AC-CPP-06 LLDB-DAP breakpoint | **BLOCKED** | No lldb-dap/gdb on machine (Stage 1 plan) |
| AC-CPP-07 stack trace | **BLOCKED** | same |
| AC-CPP-08 local variables | **BLOCKED** | same |
| AC-CPP-09 stepping | **BLOCKED** | same |
| AC-CPP-10 clangd completion/definition | **BLOCKED** | clangd absent |

## .NET

| ID | Result | Evidence / blocker |
|---|---|---|
| AC-DOTNET-01 Correct SDK resolution | **PASS** | Packaged W-SDK/PROJ journey: runtime-vs-SDK distinction correct; no SDK reported honestly |
| AC-DOTNET-02 global.json compatibility | **PASS** | W-SDK/PROJ + W-WIN journeys (global.json resolution, two windows independent) |
| AC-DOTNET-03 C# compilation | **BLOCKED** | `dotnet --list-sdks` empty (Stage 2) |
| AC-DOTNET-04 console execution | **BLOCKED** | no SDK |
| AC-DOTNET-05 compiler diagnostics | **BLOCKED** | no SDK |
| AC-DOTNET-06 test execution | **BLOCKED** | no SDK |
| AC-DOTNET-07 managed debugger launch | **BLOCKED** | no NetCoreDbg/vsdbg |
| AC-DOTNET-08 managed breakpoint | **BLOCKED** | same |
| AC-DOTNET-09 variable/stack inspection | **BLOCKED** | same |
| AC-DOTNET-10 debugger cleanup | **BLOCKED** | same |

## Android

| ID | Result | Evidence / blocker |
|---|---|---|
| AC-ANDROID-01 JDK/SDK validation | **BLOCKED** | No JDK/SDK installed; X-PROJECT/X-SAFE verify honest refusal only |
| AC-ANDROID-02 Gradle/AGP compatibility | **BLOCKED** | no Gradle/AGP |
| AC-ANDROID-03 APK build | **BLOCKED** | Stage 3 |
| AC-ANDROID-04 artifact inspection | **BLOCKED** | no APK produced |
| AC-ANDROID-05 ADB discovery | **BLOCKED** | no platform-tools |
| AC-ANDROID-06 emulator boot | **BLOCKED** | no emulator/image/AVD (Stage 4) |
| AC-ANDROID-07 APK installation | **BLOCKED** | depends on 03+06 |
| AC-ANDROID-08 app launch | **BLOCKED** | depends on 07 |
| AC-ANDROID-09 runtime/log evidence | **BLOCKED** | depends on 08 |
| AC-ANDROID-10 emulator/device cleanup | **BLOCKED** | no device session possible |

## Flutter/Dart

| ID | Result | Evidence / blocker |
|---|---|---|
| AC-FLUTTER-01 Flutter SDK validation | **BLOCKED** | no SDK (Stage 5) |
| AC-FLUTTER-02 Dart SDK validation | **BLOCKED** | no bundled Dart |
| AC-FLUTTER-03 Pub resolution | **BLOCKED** | no SDK; network consent exists but tool absent |
| AC-FLUTTER-04 Dart LSP | **BLOCKED** | no SDK |
| AC-FLUTTER-05 Flutter run | **BLOCKED** | no SDK/device |
| AC-FLUTTER-06 Dart/Flutter debugging | **BLOCKED** | no session |
| AC-FLUTTER-07 breakpoint/variables | **BLOCKED** | no session |
| AC-FLUTTER-08 Hot Reload | **BLOCKED** | requires real running app |
| AC-FLUTTER-09 Hot Restart | **BLOCKED** | requires real running app |
| AC-FLUTTER-10 Flutter tests | **BLOCKED** | no SDK |

## Packaged application (rc5 executable)

| ID | Result | Evidence |
|---|---|---|
| AC-PKG-01 launches | **PASS** | final-ac/packaged.json 90/90; packaged-startup journey |
| AC-PKG-02 Monaco loads | **PASS** | packaged editor journeys; worker handshakes |
| AC-PKG-03 real file save | **PASS** | J1/J8 disk-byte assertions in packaged run |
| AC-PKG-04 settings persist | **PASS** | J9 restart restore; U-PRESET persistence; editor-restore journeys |
| AC-PKG-05 toolchain paths resolve | **PASS** | packaged R-ENV MSVC validation/persistence |
| AC-PKG-06 real available language workflow | **PASS** | packaged S-CMAKE/V-TEST/build-run + Node/Python debug journeys |
| AC-PKG-07 extension host loads | **PASS** | packaged extension journeys (install/activate/webview/uninstall) |
| AC-PKG-08 AI provider routing | **PASS** | packaged custom-provider journey asserts exact endpoint+model |
| AC-PKG-09 inline edit approval | **PASS** | packaged red/green, hunk, multi-file, stale-refusal journeys |
| AC-PKG-10 shutdown cleans owned processes | **PASS** | extension-runtime-perf (8→6 hosts gone), soak journeys, shutdown journeys |

## AI and extensions

| ID | Result | Evidence |
|---|---|---|
| AC-AI-01 endpoint/model verified | **PASS** | custom-provider journey (second endpoint receives nothing) |
| AC-AI-02 streaming + cancellation | **PASS** | STREAM-COMPLETE 100 chunks; Stop journey ends `stopped` |
| AC-AI-03 inline red/green correct | **PASS** | inline preview journey (reject keeps bytes) |
| AC-AI-04 unapproved edits never write | **PASS** | stale/dirty/traversal/symlink refusal journeys |
| AC-AI-05 approved hunks exact source | **PASS** | hunk-level journey (one accepted, one rejected) |
| AC-EXT-01 VSIX activates | **PASS** | extensions install→enable journey |
| AC-EXT-02 sidebar view works | **PASS** | extension-ui activity-bar journey |
| AC-EXT-03 real command works | **PASS** | command/output/prompt journeys |
| AC-EXT-04 webview isolation | **PASS** | webview journey (resources, messages, sandbox) |
| AC-EXT-05 uninstall cleans resources | **PASS** | uninstall/contribution-cleanup journeys |

## Security

| ID | Result | Evidence |
|---|---|---|
| AC-SEC-01 cross-window source access refused | **PASS** | multi-window journey: B cannot read/apply A's patch |
| AC-SEC-02 stale process cleanup refused | **PASS** | X-WIN/Y-WIN/V-TEST/native-multi-window ownership journeys |
| AC-SEC-03 secret redaction passes | **PASS** | redaction gate (108 files, 0 matches); sanitiseEnv unit family tests |
| AC-SEC-04 unauthorized SDK installation never occurs | **PASS** | session receipts: no install/download/license action; catalog/install journeys assert consent gates |
| AC-SEC-05 no unapproved source writes | **PASS** | AI refusal journeys + editor conflict journeys |

## Multi-window

| ID | Result | Evidence |
|---|---|---|
| AC-WIN-01 two independent projects | **PASS** | native-multi-window + multi-window suites |
| AC-WIN-02 closing one preserves another debugger | **PASS** | S-WIN / X-WIN / Y-WIN journeys (real running Node debugger preserved) |
| AC-WIN-03 AI contexts stay separate | **PASS** | multi-window AI journey |
| AC-WIN-04 toolchain selections stay separate | **PASS** | R-WIN + U-WIN journeys |
| AC-WIN-05 device/emulator ownership | **NOT TESTED** | no device/emulator exists; ownership logic unverified with real devices |

## Honest reading

PASS = the named scenario ran for real in the stated environment. BLOCKED = prerequisite tool absent;
the product's honest-refusal journeys for those runtimes all pass, but that is refusal correctness,
not the capability. AC-CPP-05 verifies symbol presence only; runtime symbol use needs a working
adapter. The one NOT TESTED row cannot be exercised until Stage 4 authorization produces a device.
