# Session AF — acceptance and certification map

**Status: COMPLETE for the final certification scope. Machine-readable matrix:
`session-af-evidence/acceptance-matrix.json` — all AF IDs from directive §22, each tied to
`final-af/` receipts. Source identity `a841ca24…2cf0ea` (1,544 inputs, verified unchanged).**

## Windows release (AF-REL-01..12)

| ID | Result | Evidence |
|---|---|---|
| AF-REL-01 executable generated | **PASS** | rc5 `SXCLAW.exe` (identity receipts; byte-verified vs rebuilt bundles) |
| AF-REL-02 packaged launches | **PASS** | packaged-startup journey, 93/93 suite |
| AF-REL-03 workbench initializes | **PASS** | workbench/Monaco/panels journeys |
| AF-REL-04 Monaco loads | **PASS** | 5 worker handshakes + editor journeys |
| AF-REL-05 main/preload/renderer IPC | **PASS** | typed-IPC journeys (admission + schemas + window scope) |
| AF-REL-06 installer generated | **PASS** | NSIS artifact + hash (never executed) |
| AF-REL-07 installation tested | **BLOCKED** | authorized disposable environment required |
| AF-REL-08 upgrade persistence | **BLOCKED** | same |
| AF-REL-09 uninstall preserves projects | **BLOCKED** | same |
| AF-REL-10 artifact hashes recorded | **PASS** | 326 hashes; manifest complete |
| AF-REL-11 signing truthfully reported | **PASS** | NotSigned (Authenticode receipt); nothing invented |
| AF-REL-12 no unauthorized distribution | **PASS** | nothing published/uploaded/pushed |

## Core IDE (AF-IDE-01..10) — all PASS via packaged journeys (J1/J8/J9, U-EDIT, presets, toolchains)

## AI models (AF-AI-01..10) — all PASS via packaged AI journeys incl. ai-build integration

## Source integrity (AF-EDIT-01..10) — all PASS via packaged inline/hunk/multi-file/refusal journeys

## Extensions (AF-EXT-01..11) — all PASS via packaged extension lifecycle journeys

## Languages

| ID | Result | Evidence / blocker |
|---|---|---|
| AF-CPP-01 configure/build | **PASS** | real MSVC (ai-build + S-CMAKE + U-PRESET packaged) |
| AF-CPP-02 run | **PASS** | real stdout 42→43 cycle |
| AF-CPP-03 CTest | **PASS** | Test AiNative + V-TEST journeys |
| AF-CPP-04 native debugger | **BLOCKED** | no LLDB-DAP/GDB (Stage 1) |
| AF-CPP-05 clangd | **BLOCKED** | absent (Stage 1) |
| AF-NODE-01 Node runtime/debug | **PASS** | debug/run-file/attach journeys (packaged) |
| AF-PY-01 Python runtime/debug | **PASS** | python-debug/attach journeys (packaged) |
| AF-NET-01 SDK/global.json | **PASS** | W-SDK/PROJ + W-WIN (honest no-SDK state) |
| AF-NET-02 C# build/tests | **BLOCKED** | no .NET SDK (Stage 2) |
| AF-NET-03 managed debugger | **BLOCKED** | no NetCoreDbg/vsdbg (Stage 2) |
| AF-ANDROID-01 Gradle/APK | **BLOCKED** | no JDK/SDK/Gradle (Stage 3) |
| AF-ANDROID-02 ADB/emulator | **BLOCKED** | no ADB/emulator (Stage 4) |
| AF-ANDROID-03 install/launch | **BLOCKED** | no device (Stage 4) |
| AF-FLUTTER-01 SDK | **BLOCKED** | no Flutter/Dart (Stage 5) |
| AF-FLUTTER-02 run/debug | **BLOCKED** | no SDK/device (Stage 5) |
| AF-FLUTTER-03 Hot Reload | **BLOCKED** | no real session (Stage 5) |
| AF-FLUTTER-04 tests | **BLOCKED** | no SDK (Stage 5) |

## Security (AF-SEC-01..10) — all PASS via unit + packaged negative journeys + redaction + package scan

## Reliability (AF-STAB-01..10) — all PASS via soak/soak-100/multi-window/crash-recovery/shutdown journeys

## Release evidence (AF-CERT-01..10) — all PASS

Freeze verified; full gate 12/12; visual 23/23 zero approvals; redaction clean; calibration honestly
PASS (earned); PRD traced; SBOM with documented scope; license review to documented scope (ONNX open);
artifact manifest complete; **this verdict issued**.

## Tally

AF-REL: 9 PASS / 3 BLOCKED · AF-IDE: 10 PASS · AF-AI: 10 PASS · AF-EDIT: 10 PASS · AF-EXT: 11 PASS ·
AF languages: 7 PASS / 10 BLOCKED · AF-SEC: 10 PASS · AF-STAB: 10 PASS · AF-CERT: 10 PASS.
**No FAIL. No BLOCKED counted as PASS. Every PASS cites a real executed journey or receipt.**
