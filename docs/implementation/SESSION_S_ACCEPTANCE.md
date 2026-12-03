# Session S — acceptance evidence and limits

Date: 2026-11-04. **Final gates:** typecheck/build exit 0; 5,300 unit tests passed + 6 skipped;
154 Electron tests passed + 6 skipped (18.4m); visual 23/23 against unchanged approved baselines;
redaction 4/4 canaries. Calibration remains INSUFFICIENT-EVIDENCE (19/60). See final-gates.json.

Native debugger/LSP discovery is bounded, not a whole-disk assertion. No debugger was
installed or invoked because no appropriate open-source native DAP candidate was found.

| Requirement group | Executed implementation/evidence | Limits |
|---|---|---|
| S-NDBG-01..03 | Bounded installed discovery; typed adapter architecture/version/readiness; real MSVC PE/CodeView/PDB GUID+age validation tests | No LLDB-DAP/GDB candidate found; compatibility not certified by static identity |
| S-NDBG-04..10 | Existing DAP services retained; native launch.json types and selected-adapter snapshot wired | BLOCKED: no real native DAP breakpoint/stack/locals/step acceptance |
| S-NDBG-11..12 | Native profile refusal + real failing preLaunchTask test; strict selected adapter; failed build prevents old binary launch | Final Electron result recorded in final report |
| S-CMAKE-01..12 | Existing MSVC selection + per-project persisted generator/configuration/kit/target; real Ninja Debug/Release configure/build/run, File API targets/artifacts/source, compile commands, CTest | Tested combinations only; no arbitrary CMake generator/plugins or full IDE kit interchange |
| S-PROJ-01..08 | Safe .sln/.slnx/.csproj/.vcxproj metadata, bounded sources/references, project-aware section inside existing Explorer; file opening/copy/search/expand; 58 parser tests | Literal declared metadata, no evaluated MSBuild/imports/wildcards/complete SLNX; no .NET compilation claim |
| S-ENV-01..09 | Existing path picker and explicit validation, version/architecture/identity, SDK guidance, no installations | .NET SDK/native DAP/mobile SDK still absent in bounded inventory |
| S-WIN-01..06 | Existing ownership regression retained; real native build window vs live Node debugger in another native window; per-project settings | Real native DAP half remains blocked; Node debugger proves available independent lifecycle |
| S-AI / S-EXT / S-REG | Existing full Node/Python/AI/extensions/visual/multi-window suites remain required | Final full gates, not focused pass sums, are authoritative |

## Native target static-validation tests

`native-debug-validation.test.ts`: 78 focused tests passed, including actual MSVC EXE/PDB pairs built
through CodeTaskService. Covers executable/header/section limits, architecture, confinement/junctions,
missing/mismatched/age-tampered PDB, corruption and GDB/PDB refusal. It never launches a debugger.

`solution-model.test.ts`: 58 focused tests passed; no command execution or discovery writes. Covers
SLN/SLNX folders, C# and VCXPROJ metadata, DTD/entities/malformed XML, path escape/junctions, implicit/
explicit sources and aggregate byte/node/entry budgets.

`cmake-file-api.test.ts`: genuine selected MSVC + Ninja Debug and Release, target names/sources/
artifacts, compile_commands, Debug PDB presence, selected run stdout `file-api=42`, CTest `100% tests
passed`, configuration separation/persistence and malicious File API path refusal.

## Actual UI evidence

`professional-projects.spec.ts`: generator/kit/target/configuration persistence after reload,
real Debug/Release/CTest/run, intentional compiler error, solution tree opens actual C# source without
MSBuild/restore; existing R selection tests passed together in a 4-test focused run (52.0s).
Screenshots in `session-s-evidence/` are current captures, not newly approved regression baselines.

## Pre-existing starting failures

Starting S typecheck/unit/build passed. First full starting Electron run: 149 passed / 1 failed /
6 skipped; E10 expected two available install actions and did not observe them in time. A later full
unit run had palette scaling ratio 12.203 > 12; isolated rerun was 7.4 and passed with thresholds
unchanged. These failed attempts must be disclosed; the final report records the later complete run.

## Non-goals / blocked acceptance

No native DAP results, no new compiler installation, no proprietary debugger extraction, no Roslyn or
clangd semantic results, no .NET SDK compilation, no Android boot/APK/device, no Flutter VM/reload.
No full Visual Studio solution/MSBuild/CMake parity, no native attach, no arbitrary debugger shell
commands or source mapping. M10/VAVD-M5/Flutter M12 remain incomplete.
