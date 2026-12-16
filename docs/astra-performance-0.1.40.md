# SXCLAW 0.1.40 • Windows x64 performance checks

Measured on one Windows development PC on 16 December 2026. Times are medians in milliseconds. Each column uses the same type of operation on SXCLAW. The TypeScript baseline comes from the previous five-run series in [the Phase 1 results](astra-phase1-results.md). The C# and worker baselines used the earlier local implementation before this performance pass. These are local measurements and do not establish a ranking against other IDEs.

## TypeScript navigation

Five new Electron sessions opened separate copies of the computer-use sources with 320 generated importers. The first lookup and the repeat ran within each session. Each pass checked a deliberate diagnostic, definition, completion, 643 references across 322 files and a rename plan with 643 edits. Preparing a plan does not measure writing it to disk.

| Operation | First before | First now | Repeat before | Repeat now |
| --- | ---: | ---: | ---: | ---: |
| Local definition | 3.2 | 3.0 | 1.8 | 1.6 |
| Directory listing | 4.2 | 4.2 | 4.5 | 4.8 |
| Cross-file definition | 2920.3 | 1811.7 | 4.0 | 1.8 |
| References | 299.9 | 208.9 | 85.0 | 50.3 |
| Prepare rename | 495.5 | 213.4 | 235.0 | 172.8 |
| Completion | 46.7 | 27.5 | 3.0 | 2.8 |

The repeat directory listing median increased by 0.3 ms. Five runs cannot establish whether this small difference is repeatable. Ready TypeScript services can now serve more than one open buffer in the same workspace. Tests exercise unsaved changes in a second buffer and refuse unsafe rename operations.

## C# edit and rebuild

Five rounds of a .NET 10 console app with 16 libraries and 256 library sources, pre-restored. Both stages relaunch SXCLAW. Only one return value in Lib15 changes. The output must change from 32640 to 32641. The new test also checks that Lib0 retains its original DLL modification time. No forced app closure was required.

| Operation | Before | Now |
| --- | ---: | ---: |
| Launch through initial build | 20379 | 11165 |
| Launch through incremental build | 17438 | 10428 |
| Incremental task start | 3636 | 673 |
| Incremental build phase | 5774 | 1408 |

Phase medians need not sum to the overall median. The build phase includes host and tool overhead. Compiler-server reuse, filesystem cache, antivirus and machine load can affect these observations. SXCLAW avoids a duplicate scan when dispatching an immediately selected .NET build. MSBuild retains responsibility for compiler incrementality.

## Solution discovery

Seven new worker instances per case. A different target framework is written before each sample and verified in the returned metadata. Timings cover loading the worker, scanning and returning results.

| 102 projects | Before | Now |
| --- | ---: | ---: |
| Full index, 102 C# source files | 654 | 315 |
| Full index, 4080 C# source files | 6412 | 2947 |
| Task discovery only, 4080 C# source files | — | 166 |

Task discovery requests project metadata without enumerating source files. Explorer and full index callers still receive the source inventory. The 166 ms figure must not be reported as a full scan.

See [benchmark instructions](../scripts/astra-bench/README.md) for reproduction.
