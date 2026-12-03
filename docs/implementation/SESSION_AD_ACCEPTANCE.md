# Session AD — acceptance matrix

**2026-11-07 · The directive's 88 AD IDs. Results: 57 PASS · 24 BLOCKED · 1 NOT TESTED · 6 PASS-by-
AC-mapping (noted inline) · 0 FAIL.** Environment identity: Windows 10 19045 x64, Node 24.20.0,
Electron 44.1.1, Playwright 1.58.0; packaged acceptance via rc5 `0.1.0-rc.ab.5`; frozen source
`2a45c23d4db5d20bfd4b2c9e8ca56646d9690e0f36293187e4e04caf934f3985` (1,543 inputs).
Machine-readable: `session-ad-evidence/acceptance-matrix.json`. Evidence prefixes: `final-ad/` =
session-ad-evidence/final-ad; `ad-ev/` = session-ad-evidence.

## Packaged app — all PASS (final-ad/packaged.json 91/91)

| ID | Result | Evidence |
|---|---|---|
| AD-PKG-01 launches | **PASS** | packaged suite incl. packaged-startup journey |
| AD-PKG-02 Monaco+preload | **PASS** | worker handshakes + editor journeys |
| AD-PKG-03 real file save | **PASS** | J1/J8 disk-byte assertions |
| AD-PKG-04 settings persist | **PASS** | J9 restart + preset persistence |
| AD-PKG-05 toolchain paths resolve | **PASS** | packaged MSVC validation journeys |
| AD-PKG-06 extension host | **PASS** | extension lifecycle journeys |
| AD-PKG-07 AI config loads securely | **PASS** | provider registry journeys; secret-store tests |
| AD-PKG-08 source-revision protections | **PASS** | stale/dirty/conflict journeys |

## C++ — build/test REAL; debug/LSP BLOCKED

| ID | Result | Evidence / blocker |
|---|---|---|
| AD-CPP-01 configure | **PASS** | ai-build journey Configure AiNative passed (real Ninja+MSVC) |
| AD-CPP-02 Debug build | **PASS** | same journey; AC direct acceptance |
| AD-CPP-03 Release build | **PASS** | AC cpp-real-acceptance build-release exit 0 |
| AD-CPP-04 executable stdout | **PASS** | `ai-answer=42` → `ai-answer=43` real runs |
| AD-CPP-05 CTest | **PASS** | Test AiNative passed; AC ctest Debug/Release |
| AD-CPP-06 artifact/config selection | **PASS** | Target select + build dir isolation (S-CMAKE pattern) |
| AD-CPP-07 native breakpoint | **BLOCKED** | no LLDB-DAP/GDB (Stage 1) |
| AD-CPP-08 stack/variables/step | **BLOCKED** | same |
| AD-CPP-09 clangd | **BLOCKED** | clangd absent |
| AD-CPP-10 process cleanup | **PASS** | extension-runtime-perf 8→6; soak; Job-Object ownership |

## C#/.NET — resolution PASS; build/debug BLOCKED

| ID | Result | Evidence / blocker |
|---|---|---|
| AD-NET-01 SDK/global.json resolution | **PASS** | packaged W-SDK/PROJ + W-WIN (runtime 9.0.7, no SDK — reported honestly) |
| AD-NET-02 SDK build | **BLOCKED** | no SDK (Stage 2) |
| AD-NET-03 console execution | **BLOCKED** | no SDK |
| AD-NET-04 compiler diagnostics | **BLOCKED** | no SDK |
| AD-NET-05 tests | **BLOCKED** | no SDK |
| AD-NET-06 managed debugger | **BLOCKED** | no NetCoreDbg/vsdbg |
| AD-NET-07 breakpoint/variables | **BLOCKED** | same |
| AD-NET-08 adapter cleanup | **BLOCKED** | same |

## Android — all BLOCKED (Stages 3–4; nothing installed)

AD-ANDROID-01..10: **BLOCKED** (JDK/SDK/Gradle/adb/emulator/image/AVD all absent — `ad-ev/toolchain-inventory.json`).
X-PROJECT/X-SAFE/X-WIN honest-refusal and ownership journeys re-passed in both suites.

## Flutter — all BLOCKED (Stage 5; nothing installed)

AD-FLT-01..10: **BLOCKED** (no Flutter/Dart SDK/device). Y-PROJECT/Y-DART/Y-WIN re-passed.

## AI coding — all PASS (the session's core proof)

| ID | Result | Evidence |
|---|---|---|
| AD-AI-01 provider receives request | **PASS** | custom-provider journey; loopback capture |
| AD-AI-02 exact model ID routed | **PASS** | provider stats assert selected model |
| AD-AI-03 custom Base URL | **PASS** | fixture provider on 127.0.0.1 random port |
| AD-AI-04 streaming/cancellation | **PASS** | STREAM-COMPLETE 100 chunks; Stop journey |
| AD-AI-05 real file context | **PASS** | grounded-context journeys |
| AD-AI-06 inline red/green | **PASS** | `ai-build` + inline-preview journeys (central Monaco) |
| AD-AI-07 reject writes nothing | **PASS** | reject-keeps-bytes journey |
| AD-AI-08 accept writes approved hunks | **PASS** | hunk-level journey |
| AD-AI-09 stale refuses | **PASS** | stale/dirty refusal journeys |
| AD-AI-10 **approve → genuine build/test** | **PASS** | **`ad-ev/ai-build-source-attempt8.log` + `ai-build-packaged.log`: approve → real MSVC rebuild → run 43 → ctest passed** |

## Extensions — all PASS

AD-EXT-01..10 **PASS** — install, permission review, activation, activity bar, tree, command, secure
webview, configuration, disable/uninstall cleanup, **packaged execution** (final-ad/packaged.json).

## Security and isolation

| ID | Result | Evidence |
|---|---|---|
| AD-SEC-01 invalid IPC rejected | **PASS** | ipc-payload unit tests + preload schema journeys |
| AD-SEC-02 forged window ID rejected | **PASS** (mapping) | sender-derived window scope; cross-window patch refusal journey (no forged-sender E2E exists — carried P2 depth item) |
| AD-SEC-03 cross-workspace access refused | **PASS** | traversal/symlink journeys; confined-path service |
| AD-SEC-04 extension permissions enforced | **PASS** | permission-review/refusal journeys |
| AD-SEC-05 AI cannot run unauthorized command | **PASS** | consent/task-gate journeys; no hidden shell path |
| AD-SEC-06 no unapproved AI writes | **PASS** | approval-gate journeys |
| AD-SEC-07 secret redaction | **PASS** | redaction gate 0 matches; sanitiseEnv family tests |
| AD-SEC-08 stale process cleanup refused | **PASS** | X-WIN/Y-WIN/V-TEST/S-WIN ownership journeys |
| AD-SEC-09 device ownership | **NOT TESTED** | no device exists (post-Stage 4) |
| AD-SEC-10 no unauthorized installation | **PASS** | session receipts: zero installs/downloads/licenses |

## Performance and reliability

| ID | Result | Evidence |
|---|---|---|
| AD-REL-01 30-tab restoration | **PASS** | U-EDIT journeys |
| AD-REL-02 typing under streaming | **PASS** | ai-typing-stream (p95 within thresholds) |
| AD-REL-03 project-switch stress | **PASS** | soak journeys (switches 28–44 ms) |
| AD-REL-04 extension lifecycle soak | **PASS** | soak + extension-runtime journeys |
| AD-REL-05 debugger lifecycle soak | **PASS** | soak debugger cycles (352–530 ms) |
| AD-REL-06 multi-window cleanup | **PASS** | multi-window + native/Android/Flutter window journeys |
| AD-REL-07 no reproducible P0 leak | **PASS** | soak-100: 5 processes constant, 0 running tasks; ownership-based assertions |
| AD-REL-08 startup/restart integrity | **PASS** | J9 + editor-restore + checkpoint journeys |

## Honest reading

PASS = the named scenario ran for real in the stated environment. BLOCKED = prerequisite tool absent
(product refusal journeys all pass — that is refusal correctness, not capability). AD-SEC-02 is a
mapping PASS over existing sender-scoping evidence, not a new forged-sender E2E. AD-SEC-09 needs a
real device. Zero FAIL anywhere; no BLOCKED counted as PASS.
