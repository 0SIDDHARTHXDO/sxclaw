# Debugger compatibility matrix — rc68 update (2026-11-24)

Flutter3.47.9 Windows application debugging now has real source and exact packaged-UI evidence: breakpoint5, stack/locals, evaluation, edited source, hot reload, restart counter7→8, disconnect. Process ownership test verifies the app/daemon descendants exit. Fixed configuration handshake, late-stop frame refresh, SDK/cache readiness, root-project picker, malformed package config gating, and Windows process containment. Real Android APK compilation and Flutter Dart breakpoint/reload/restart/app-PID cleanup pass locally. Emulator System UI ANR and an earlier ADB package-service failure prevent a clean mobile stability claim. The final rc68 package passed9/9 selected Python/Node/C++/C#/Flutter UI debugger journeys. See `session-quality/DELIVERY-rc68.md`.

## rc67 evidence

Portable official .NET SDK10.0.404 and NetCoreDbg3.2.0-1092 now have real managed-debugger evidence. Windows TCP closed after initialize; stdio plus initialized/configuration launch handshake corrected the integration. Two real service tests pass; the exact rc67 packaged C# restore/build/debug/step/continue/disconnect journey passes (native restore confirmation response pinned at the OS dialog boundary). This is console/portable-PDB evidence, not all .NET workloads or WinForms/WPF designers. See `session-quality/DELIVERY-rc67.md`.

## rc66 evidence

The older absence statements below are historical. Portable MinGW/GDB 18.1 now passes real C++ breakpoint, arguments/locals, stepping, continuation and cleanup through IdeService, and one exact rc66 packaged executable-debugging UI journey. Pending breakpoint line/ID handling was corrected. This is GCC/DWARF/GDB evidence, not MSVC/PDB/LLDB or every C++ workload. Flutter 3.47.9 discovery and Android emulator boot/screenshot/shutdown also pass; Flutter application debugging and native Android source debugging remain unqualified. See `session-quality/DELIVERY-rc66.md` for receipts and failed runs.

# Historical Session AC update (2026-11-06)

## Session AC — inventory-verified; C++/managed adapters remain absent

Verified inventory (`SESSION_AC_TOOLCHAIN_MATRIX.md`): no LLDB-DAP, GDB or NetCoreDbg/vsdbg exists on
this host; C++ (AC-CPP-06..09) and managed (AC-DOTNET-07..10) debugger acceptance remain **BLOCKED**,
with a staged official-installation plan and the recorded Windows LLDB-DAP+PDB compatibility caveat.
Node (built-in inspector) and Python (debugpy) real debugger journeys re-passed in the final source
(173/9skip) and packaged (90/90) suites, including two-window debugger ownership. The Dart/Flutter DAP
adapter remains gated by the Session Y project model; no SDK exists, so it stays unverified — no
behavior change this session.

# Debugger compatibility matrix (Session Y update 2026-11-05)

## Session Y — Dart/Flutter separation

The official Flutter DAP adapter remains the only Dart/Flutter debugger path. Its launch is now
additionally gated by the bounded Flutter project model: a Flutter application, an existing declared
entry candidate, present package-config roots with no missing declared packages, and the exact device
from Flutter's live list (Android devices must also be online in ADB). The plain managed run and DAP
debugger remain mutually exclusive.

The new `dart-language-server` registry entry uses Dart's documented `dart language-server
--protocol=lsp` command. Registry availability is only a filesystem fact; no Dart LSP initialize,
completion, diagnostics or navigation acceptance exists on this host. VM-service URIs are validated to
loopback and stripped of credentials before exposure. No Flutter/Dart SDK, device, VM service or debug
adapter exists here; M11/M12 remain incomplete.

## Session X — Android capability separation

Android debugging is **not** inferred from ADB, an emulator process, logcat, a desktop Java DAP adapter or
the Flutter debugger. This host has no JDK, Android SDK/platform-tools/ADB, verified Gradle distribution,
emulator, system image or AVD, so Java/Kotlin Android source debugging remains **BLOCKED**; no ART/JDWP or
Android DAP provider is advertised as ready. The Android panel exposes only genuine build/variant,
readiness, device/logcat and owned-emulator actions.

ADB device discovery, logcat/screenshot and emulator lifecycle are device-management capabilities, not
breakpoint/stack/locals evidence. Fixture/process protocol tests cover ownership and failure handling but
do not promote runtime acceptance. Flutter's separately implemented DAP path remains blocked on a real
Flutter SDK/emulator and is not counted toward M12 or Android debugging.

Android APK inspection/installation is likewise separate: badging/hash identify inspected bytes but do
not certify signature. No fake source breakpoint, variable or on-device session is claimed. See
`ANDROID_CAPABILITY_MATRIX.md` and `SESSION_X_FINAL_REPORT.md`.

## Session W — managed .NET boundary

- `dotnet` host/runtime **9.0.7** exists; **no SDK** (`--list-sdks` empty).
- **No NetCoreDbg**, vsdbg, MSBuild, Roslyn/OmniSharp or `csc` on PATH.
- The existing NetCoreDbg DAP integration remains implemented but **not runtime-verified**.
- Launch now preflights the selected project's `global.json` SDK resolution and restore assets; a
  missing SDK/`global.json` match refuses before build. Real breakpoint/stack/locals/step acceptance is
  **BLOCKED**. Static DAP/protocol tests are not runtime acceptance.
- Smallest official debugger candidate: NetCoreDbg `3.2.0-1092`, `netcoredbg-win64.zip` (3,524,161 B,
  SHA-256 recorded), MIT, loopback TCP DAP. Nothing downloaded. See
  `SESSION_W_INSTALLATION_APPROVAL.md`.

## Session V — targeted inventory refresh

A bounded recheck of PATH, `vswhere`, both Visual Studio LLVM roots, `%ProgramFiles%\LLVM`,
`C:\LLVM`, MSYS/MinGW, Chocolatey and user VS Code extensions found **no `lldb-dap`, LLDB or GDB**.
The Build Tools LLVM directory contains only `clang-format.exe` and `clang-tidy.exe`; it is not a
debugger or language-server installation. No whole-drive search or installation was performed.

Real MSVC/CMake/Ninja and genuine CTest execution remain verified. CTest test-case execution is not a
debugger and does not promote native breakpoint/stack/locals/step. The smallest official approval
candidate is LLVM 20.1.8 Windows x64 portable archive (`clang+llvm-20.1.8-x86_64-pc-windows-msvc.tar.xz`,
939,541,912 bytes, Apache-2.0 WITH LLVM-exception); package contents must be verified before extraction
and selection. See `SESSION_V_TOOLCHAIN_APPROVAL.md`. Runtime verification remains **BLOCKED**.

## Session T — authoritative native boundary

MSVC/CMake/Ninja are installed and real native compilation/CTest passes. Native debugging remains
**environment-blocked** without LLDB-DAP/GDB; clangd is a separate missing language-server prerequisite.
LLDB uses stdio and the Apache-2.0 WITH LLVM-exception license, not the obsolete TCP/NCSA assumptions.
GDB14+ must complete an actual initialize-only DAP probe; its version does not prove Python/DAP support.

Six readiness levels distinguish not installed, detected, configured, statically compatible, runtime
verified and unsupported. No current native producer promotes static evidence to Runtime Verified.
Recent failed builds and incompatible/missing symbols/adapter disable Debug. Exact adapter selection
never substitutes Node or another native debugger. Native logpoints/attach/source maps remain unsupported.

DAP and LSP use bounded UTF-8 byte framing. Native/debugpy launch waits for initialized/configuration
before requiring launch response; request and cleanup deadlines reject rather than silently continuing.
Native evidence: protocol tests are scripted; genuine MSVC PE/PDB tests are static identity only.
Genuine Node/debugpy launch/variables/attach/detach/restart tests are retained. See SESSION_T_ACCEPTANCE.md.

## Current native debugging boundary

Session S bounded PATH/standard/VS LLVM/MSYS/MinGW/user search found no LLDB-DAP, GDB or clangd.
MSVC/CMake remain verified compile/run tools, not debugging evidence. Native candidate records now
include version/architecture/readiness and explicit unverified capabilities. Native launch.json types
`lldb-dap` and `gdb` are parsed and routed to the existing DAP; missing adapter and failed prebuild
refuse without a session. Arbitrary debuggerPath/MI commands/source maps/native attach are unsupported.

Windows target preflight verifies PE machine and RSDS/PDB Info GUID+age, with bounded confined reads.
78 tests include real MSVC EXE/PDB matching/tampering. This is NOT proof of LLDB symbol loading;
S-NDBG-04..10 remain environment-blocked. New CMake File API preferences select the actual target
configuration for build-before-debug. R's ownership-race correction remains intact. See
SESSION_S_AUDIT.md, SESSION_S_ACCEPTANCE.md and SESSION_S_FINAL_REPORT.md.


**R correction:** MSVC/CMake/Ninja/MSBuild exist in VS BuildTools outside PATH; real native compile/run
now passes. This does NOT mean native debugging works: LLDB-DAP/GDB remain unavailable in the bounded
inventory. .NET SDK/NetCoreDbg and Android/Flutter real acceptance are still blocked. R adds explicit
installed adapter/toolchain selection and a single DAP launch environment snapshot. Existing Node and
Python launch mappings are unchanged; .NET/C++/Flutter launch.json mappings are still not implemented.

**Lifecycle correction:** Q's PID-reuse claim was not proven. R found and fixed `disposeForWorkspaceChange`
snapshotting DAP after awaiting old LSP teardown, which could dispose a new debugger. Both ownership
sets are now detached before the await; deterministic regression starts a real Node target during
old-server shutdown. No OS PID-reuse guarantee is claimed.


Evidence-based audit of the debugger surface. **Supported** means a working end-to-end POC in
this repository; everything else states the missing piece. No row is "supported" because a
language server exists.

| Ecosystem | Adapter / protocol | Required external tools | Launch | Attach | Breakpoints | Stack | Variables / watches | Exceptions | State & limitations | POC evidence |
|---|---|---|---|---|---|---|---|---|---|---|
| JavaScript / TypeScript (Node) | First-party CDP→DAP bridge (`packages/computer-use/src/node-inspector-adapter.ts`) | Node (bundled 24) | **Yes** (`--inspect-brk`) | **Yes** — port or full loopback `ws://` URL; target must report `node.js/<version>`; detach never kills | **Yes** — line + **conditional** (V8 evaluates the condition) + **logpoints** (side-effecting condition, no pause; `{expr}` interpolation) | **Yes** | **Yes** — selectable scopes → variables, watch expressions and a Debug Console (`evaluateOnCallFrame` while paused, `Runtime.evaluate` while running) | **No** exception filters | Source maps NOT applied (TypeScript is debugged through Node's type stripping, line-faithful; transpiled JS reports generated locations); Node permits one inspector client, so attaching from elsewhere displaces ours (reported as Disconnected, never "exited"); no child-process debugging; no hit-count breakpoints | 14 real-process integration tests (`ide-service.real-node-debugger.test.ts`) + 5 Playwright journeys |
| Python | DAP to `debugpy.adapter` (TCP loopback) | `debugpy` 1.8.22 (registry install) | **Yes** — including `.vscode/launch.json` (program/args/cwd/env/pythonPath/justMyCode/preLaunchTask) | **Yes** — validated loopback port/`connect`; direct DAP client to the debugpy listener; detach leaves the target alive | **Yes** — line breakpoint bound at the intended line; condition/logpoint fields are forwarded but not yet verified for debugpy | **Yes** | **Yes** (watch/console are exposed for any DAP adapter); real `answer=42` read in E2E | **No** exception filters | Interpreter comes from the launch config `pythonPath`/`python` (validated file) or the composed env; `justMyCode` is supported by the mapping | **Real `tests/e2e/python-debug.spec.ts`** (debugpy, breakpoint `app.py:5`, `answer=42`) + `ide-service` real-adapter tests |
| C# / .NET | NetCoreDbg 3.2.0 (MIT), DAP over loopback TCP (`--server=<port> --interpreter=vscode`) via the existing DAP client. OmniSharp LSP is registered for editing only and is a separate dependency | .NET SDK (to build), compatible .NET runtime, `netcoredbg` on PATH (not bundled, never downloaded) | **Implemented — NOT verified here (BLOCKED)** | **No** product attach path for NetCoreDbg | Line + conditional implemented; adapter binding not verified (no SDK/adapter). Logpoints refused because NetCoreDbg does not advertise them | **Implemented — not verified** | Implemented via DAP; not verified | Adapter advertises exception filters; UI does not expose them | Launcher/runtime/SDK/adapter reported separately; this machine has runtime 9.0.7 + launcher but **no SDK and no netcoredbg**, so no real session is possible or claimed. Managed CoreCLR only; legacy `csc`/.NET Framework is not a NetCoreDbg target | Unit 25/25, protocol payload tests, refusal E2E passed; real POC environment-gated and skipped with both blockers (see §C#/.NET below) |
| C# / .NET (legacy csc) | No managed adapter can debug a .NET Framework app on CoreCLR tooling | .NET Framework + a Framework-capable debugger | **No** | **No** | **No** | **No** | **No** | **No** | The Windows `csc.exe` build workflow produces a Framework executable; NetCoreDbg cannot attach to it. Not a debug target | — |
| C / C++ | LLDB-DAP stdio (Apache-2.0 WITH LLVM-exception); GDB14+ native Python/DAP stdio (`--interpreter=dap -nx -nh --quiet`) | Existing MSVC/CMake/Ninja build tools; separately approved installed compatible native adapter | Implemented, runtime BLOCKED | No native attach | Static mapping only; genuine binding blocked | Implemented, unverified | Implemented, unverified | Not exposed | MSVC19.44/Ninja Debug/Release/CTest and PE/PDB identity verified; no native adapter installed. Never infer PDB interpretation from matching GUID/age. | Session T protocol/refusal tests plus retained genuine MSVC static tests; real native debugger journey remains skipped/blocked |
| Java / Kotlin / Android | No JDWP. Java/Kotlin LSP registry only (server not installed) | JDK, Android SDK, ART/JDWP adapter | **No** | **No** | **No** | **No** | **No** | **No** | **Debugging unchanged: no JDWP and no real device.** Build/run/device infrastructure now exists (see Android capability breakdown); high-risk POC (AND-DBG) still needs a device | None |
| Rust | No debugger. rust-analyzer LSP only | Rust toolchain, lldb/gdb + DAP bridge | **No** | **No** | **No** | **No** | **No** | **No** | No toolchain installed | None |
| Go | No debugger. gopls LSP only | Go toolchain, Delve (`dlv dap`) | **No** | **No** | **No** | **No** | **No** | **No** | Delve not installed; adapter not registered | None |
| Flutter / Dart | **Official `flutter debug-adapter`** (DAP over stdio), which runs `flutter run --machine` and connects to the Dart VM service. The adapter is BSD-3-Clause Flutter tooling, never bundled | Flutter/Dart SDK, a booted Android device/emulator, Dart VM service | **Implemented — NOT verified** (launch with `toolArgs: ['-d', <serial>]`) | **No** (attach/VM-service URI not exposed) | **Implemented — not verified** (DAP `setBreakpoints`) | **Implemented — not verified** | **Implemented — not verified** (scopes/variables/evaluate through DAP) | **No** | No Flutter SDK/emulator here, so no Dart VM session was executed. Hot reload/restart use the adapter custom requests; the Debug panel says unverified. Do not present this as proven Dart debugging | Scripted real-child DAP protocol test through the production IdeService (not acceptance); Flutter-mode refusal E2E; gated real emulator journey SKIPPED |

## C# / .NET capability breakdown (DOT-006)

Each capability is separate; none is generalized from Node/Python.

| Capability | Status | Evidence / blocker |
|---|---|---|
| Editor support | LSP registered (OmniSharp), not installed here | Registry entry; not exercised |
| Project detection | **Yes** | `detectProjects` finds `.csproj`; `discoverDotnetProjects` tested (nested, skips bin/obj/node_modules) |
| SDK detection | **Yes** | Real `dotnet --version/--list-sdks/--list-runtimes` probes; this machine: launcher/runtime 9.0.7, **SDK empty** |
| Build support | **Implemented, gated on SDK** | Reuses the detected `dotnet build` managed task (Debug/Release, cwd-matched); a missing SDK refuses before launching |
| Debug adapter availability | **Implemented, adapter absent** | NetCoreDbg 3.2.0 (MIT) registry entry; availability resolved from PATH; install hint names the official releases page |
| Real launch | **Not verified — blocked** | Requires SDK + `netcoredbg`; real process test skipped with both reasons |
| Breakpoint binding | **Not verified — blocked** | Implementation sends source breakpoints through the same DAP path; no real binding evidence without the adapter |
| Stepping | **Not verified — blocked** | UI/DAP wired; no real session |
| Variable inspection | **Not verified — blocked** | UI/DAP wired; no real session |
| Attach | **No** | No product attach path for NetCoreDbg even though the adapter supports it |
| Conditional breakpoints | **Not verified** | Adapter advertises support and the field is forwarded; no real session |
| Logpoints | **Refused** | NetCoreDbg does not advertise `supportsLogPoints`; main refuses with the exact file:line |
| Exception handling | **Not exposed** | Adapter advertises filters; no UI |
| Restart | **Not verified** | Generic relaunch path exists; not exercised for NetCoreDbg |
| Real-process acceptance | **Blocked** | POC-01..10 gated test skips: `no .NET SDK (dotnet --list-sdks is empty); netcoredbg is not on PATH` |

**Licensing decision:** NetCoreDbg is MIT (Copyright 2017 Samsung Electronics). It is
**not bundled, downloaded or installed by SXCLAW**. Integration expects a user-provided
installation on PATH; if it is ever bundled, the MIT copyright and permission notice must ship
with it and a release-time review is required (ADR-011).

## C / C++ capability breakdown (CPP-005)

| Capability | Status | Evidence / blocker |
|---|---|---|
| Editor support | Optional selected clangd and project-specific validated database plumbing; runtime blocked | No genuine clangd currently installed; no semantic acceptance |
| Toolchain detection | Existing selected MSVC/CMake/Ninja verified | Native adapter identity/transport separate; no repeated disk-wide scan |
| Project model | Actual CMake codemodel/configuration plus passive solution hierarchy | Bounded literal subset, not evaluated MSBuild compatibility |
| Build with symbols | Real MSVC/Ninja Debug/Release builds pass | Managed runner, configured directory and exact compiler retained |
| Executable resolution | Actual selected target/configuration artifact | Missing/ambiguous/stale outputs refused |
| Symbol preflight | PE architecture and EXE/PDB GUID+age validation | Identity is not adapter PDB interpretation or authenticity |
| Debug adapter availability | LLDB-DAP/GDB absent; initialize-only probes implemented | Both stdio; GDB14 version alone cannot enable launch |
| Real launch / breakpoints / stepping / variables / termination | **Not verified — blocked** | Requires a compiler + CMake + adapter; the real POC and UI journey are environment-gated and skipped |
| Attach | **No** | Not implemented for native adapters |
| Conditional breakpoints | **Not verified** | Forwarded through DAP; no real session |
| Logpoints | **Refused** | Not exposed by these adapters in SXCLAW; main refuses with the exact file:line |
| Restart | **Not verified** | Generic relaunch path exists; not exercised natively |
| Real-process acceptance | **Blocked** | `ide-service.real-native.test.ts` skips: `no C/C++ compiler on PATH; cmake is not on PATH; no lldb-dap and no GDB 14+ on PATH` |

**Licensing decision (corrected in T):** LLVM/LLDB uses Apache-2.0 WITH LLVM-exception;
GDB uses GPLv3-or-later. Neither is bundled/downloaded. Exact package notices and source-level
archive-content evidence are in SESSION_T_INSTALLATION_APPROVAL_PLAN.md. No installation authorized.

## Non-implications

- A language server (`clangd`, `gopls`, `rust-analyzer`, JDT, OmniSharp) provides editing
  intelligence, **not** debugging.
- A task runner or test runner does not imply a debugger for that runtime (Phase 3 Debug Test
  is therefore unsupported for every suite in this build).
- No stepping, variables or exception UI is shown for an unsupported language; the Debug
  panel only offers adapters the registry reports as available for the file's language.

## Next debugger work (dependency order)

1. ~~Node attach + conditional breakpoints~~ — **done**: attach (loopback only), conditions,
   logpoints, watch/console, restart, and detach-without-kill are implemented and proven
   against real processes.
2. **.NET managed debugger POC** — the integration, project/artifact pipeline and UI exist and
   are tested; the REAL session is blocked on a .NET SDK plus `netcoredbg` on PATH. Install both
   and run `ide-service.real-dotnet.test.ts` (POC-01..10) before promoting DOT-006.
3. **C/C++ native debugger POC** — existing MSVC/CMake/Ninja build path is verified. Obtain explicit
   authorization for a compatible LLDB-DAP or GCC/DWARF GDB route, then run the gated native test.
   Do not install a compiler unnecessarily or promote CPP-005 from static/transport evidence.
4. Delve (`dlv dap`) registration and a real Go debug POC once the toolchain exists.
5. Android JDWP only after the emulator/device prerequisites from the PRD (VAVD-M3).

## Android SDK / build / device capability breakdown (AND-001..020)

These are build/run capabilities, deliberately NOT debugger claims.

| Capability | Status | Evidence / blocker |
|---|---|---|
| JDK discovery | **Yes** | `JAVA_HOME`, PATH (`java` + `javac`), Android Studio JBR, `~/.jdks`, Program Files/JDK roots; a JRE alone is `ready: false`; `java -version` parsed |
| Android SDK discovery | **Yes** | `ANDROID_HOME`, `ANDROID_SDK_ROOT`, workspace `local.properties` (`sdk.dir` unescaped), user/common paths; real layout scan (platforms, build-tools, cmdline-tools, platform-tools, emulator, system-images, licences) |
| Gradle / Kotlin / ADB inventory | **Yes** | Real `gradle --version`, `kotlinc -version`, `adb version`; absent tools are `null` plus an actionable gap |
| SDK package listing | **Implemented, gated** | Official `sdkmanager --list`; typed failure when cmdline-tools are absent |
| SDK package install | **Implemented, consent-gated, NOT verified here** | Server-side plan + `approved: true`; one at a time; cancellable; stdin closed so a licence prompt fails instead of being auto-accepted. No `sdkmanager` here |
| Project model | **Yes** | Kotlin/Groovy Gradle DSL: namespace/applicationId/compileSdk/min/target, buildTypes, productFlavors + dimensions, AGP variant naming, manifest launcher, module includes, wrapper presence/version |
| Project creation | **Yes** | 13th template `android-kotlin`: Kotlin-DSL Gradle files, manifest, `MainActivity.kt` (fully qualified platform names), layout/strings, standards; the binary wrapper JAR is NOT fabricated |
| Build variants | **Yes** | Root `gradle:build`, `gradle:test`, `installDebug`, plus one managed task per REAL parsed variant except `debug` (e.g. `assembleFreeRelease`); requires a real wrapper |
| Build execution | **Implemented, gated on trust + wrapper** | `gradlew assemble<Variant>` argv-only, 15-minute timeout, composed `JAVA_HOME`/`ANDROID_HOME`, output cap, real exit code; Build refuses on an untrusted workspace or missing wrapper |
| Build diagnostics | **Yes** | Kotlin `file://…:line:col`, javac, resource and Gradle failure parsing, ANSI stripped, capped/deduped |
| APK resolution | **Yes** | `module/build/outputs/apk/<variant>/`, newest signed preferred, `-unsigned` reported explicitly; missing → typed error |
| ADB devices | **Implemented, requires adb** | Real `adb devices -l`; daemon noise ignored; state/fields parsed; no device here |
| Install / launch / logcat | **Implemented, requires adb + device** | Validated serial/package/activity; `install -r`, `am start` or monkey launcher, `logcat -d -t`; bounded output and timeouts. Real acceptance skipped |
| Physical devices | **Preserved** | Every device path uses adb and works without an emulator; the UI says so |
| Virtual Android Phone (VAVD) | **NOT IMPLEMENTED** | Readiness only: emulator binary + system image + real AVD. No AVD is created or booted |
| Real acceptance | **Blocked** | No JDK, SDK, cmdline-tools, platform-tools, Gradle, wrapper or device on this host; the gated Playwright journey skips with those blockers |

## Virtual Android Phone capability breakdown (VAVD-001..012, M1–M5)

Build/device capabilities only; none of this is a debugger claim.

| Capability | Status | Evidence / blocker |
|---|---|---|
| Host virtualization diagnosis | **Implemented and executed on this host** | Windows CIM (`HypervisorPresent`, firmware/SLAT/VMM flags) with a `systeminfo` fallback; Linux `/dev/kvm` access; macOS `kern.hv_support`; official `emulator -accel-check` when the emulator exists. This host: Hyper-V present, WMI firmware flags false, no emulator → **verified=false**, explained without claiming virtualization is broken |
| RAM / disk / GPU diagnostics | **Implemented and measured** | Real `os` memory, `statfs` free disk at the AVD/SDK home, Windows video adapters; 4 GiB RAM and 8 GiB disk thresholds. This host: ~23.4 GiB total, ~42 GiB free, adapters reported |
| System-image inventory | **Implemented** | Real SDK `system-images` layout + config, ABI compatibility per host arch, installed bytes, Google APIs/Play/default licence kind. No image installed here |
| Pixel-style profile | **Implemented** | `avdmanager list device` parsed; Pixel ids preferred (`pixel_9`…`pixel`), real profile names shown; no profile invented if avdmanager lacks one |
| AVD create | **Implemented, consent-gated, NOT executed here** | Server re-validates installed image + live profile, unique name, disk headroom, length cap; `avdmanager create avd` argv-only (no `--force`); post-create registration verified. Real-child harness only |
| AVD delete | **Implemented, confirmation-gated, NOT executed here** | Confirmation literal, refuses a running AVD, verifies removal, never touches the system image. Real-child harness proves files/registration removal |
| Emulator start/stop/restart | **Implemented, REAL EMULATOR BLOCKED** | Owned official process, free even port 5554–5682, `adb get-state` + `sys.boot_completed=1`, per-AVD busy lock, `adb emu kill` + owned tree kill, crash/timeout states, restart, quit shutdown. Real-child harness proves process ownership only |
| Boot detection | **Implemented** | "running" requires a live owned child AND ADB state `device` AND boot property `1`; otherwise failed with the last state |
| Screenshots | **Implemented** | `adb exec-out screencap -p`, PNG signature checked, 12 MB cap, truncated output refused; Android panel renders the returned data URI |
| Logcat / install / launch | **Implemented** | Existing ADB service, targeted only at the selected serial; physical devices unchanged |
| Device selection | **Implemented in the Android panel** | ADB devices merged with managed emulator serials; the selected serial is used for install/launch/logcat/screenshot and Flutter `-d`. The separate Debug panel has no device picker (debugging is blocked anyway) |
| Licensing / download size | **Honest, not fabricated** | SDK plan shows real free disk and real licence files, and states that `sdkmanager` does not report download sizes; install needs plan + `approved: true` and never accepts a licence |
| Physical devices | **Preserved** | Same ADB path and serial selector; no emulator requirement |
| Flutter run / hot reload / hot restart | **Implemented, NOT VERIFIED** | Documented machine protocol; real-child harness only; UI says unverified; gated E2E skipped |
| Dart VM debugging | **Implemented through the official Flutter DAP adapter, NOT VERIFIED** | `flutter debug-adapter` (stdio) registered and launched with the selected device; breakpoints, stepping, stack, scopes/variables, evaluate and lifecycle go through the existing DAP client. A scripted real child proves framing/config only; no Flutter SDK/emulator executed it. VAVD-007/M12 remain incomplete |
| Real emulator acceptance | **Blocked** | No JDK/SDK/avdmanager/adb/emulator/image/AVD/Flutter. Gated service + Playwright journeys skip with those exact reasons |

## `.vscode/launch.json` integration (Session N)

Two adapter families are mapped and verified end-to-end:

- **Node/pwa-node launch**: `program`, `args`, `cwd`, `env`, `stopOnEntry`, `preLaunchTask`
  and workspace variables. The first-party `node-inspector` adapter receives the real breakpoints.
- **Node attach**: `request: "attach"` with exactly one validated loopback port or `ws://` URL.
  `tests/e2e/node-attach.spec.ts` starts a real external inspector, attaches, disconnects, and
  proves the external process is still alive and writing its heartbeat.
- **Python attach**: `request: "attach"` with an explicit loopback debugpy port (or
  `connect: {host, port}` with a loopback host). `tests/e2e/python-attach.spec.ts` starts a real
  external `python -m debugpy --listen ... --wait-for-client` target, attaches, stops at `app.py:5`,
  reads `answer=42`, continues, detaches, and proves the heartbeat continues. Missing listener and
  duplicate attach are refused.
- **Python/debugpy launch**: `type` `python`/`debugpy`, `.py` program, `args`, `cwd`, `env`,
  `pythonPath`/`python`, `stopOnEntry`, `justMyCode`, `preLaunchTask`.
  `tests/e2e/python-debug.spec.ts` starts real debugpy, stops at `app.py:5`, and reads `answer=42`.

`preLaunchTask` runs through the real managed task runner and must pass before any adapter starts;
a failure returns a typed error and creates no session. A shell-backed `preLaunchTask` is refused
because a debugger cannot supply the per-run shell approval.

Evidence: `tests/e2e/vscode-launch.spec.ts` (real Node launch with pre-launch build, breakpoint
`app.js:3`, `answer=42`, failed pre-launch blocks startup), `tests/e2e/python-debug.spec.ts`,
`tests/e2e/node-attach.spec.ts`, `tests/e2e/vscode-config.spec.ts`.

**Not supported:** .NET/C++/Flutter launch.json mappings (dedicated panels/services remain), Python
attach, attach for other adapters, source maps, `runtimeExecutable`/`runtimeArgs`, compounds and
platform overrides. Unknown types/configs are listed as skipped with a reason; they never launch
another adapter.
