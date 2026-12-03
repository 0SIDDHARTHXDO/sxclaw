# Session U — targeted audit and dependency map

Date: 2026-11-04. Starting point: verified Session T source (`5,561` unit passed, `156` Electron passed).
No SDK/toolchain installation, PATH/virtualization change or commit was authorized.

## Starting verification

- The actual tree matched Session T's final evidence: unit **442 passed files +4 skipped**, Electron
  **156 passed +6 skipped**, visual **23/23**, approved baseline hashes unchanged, DB head35 and unborn
  master/zero tracked files.
- The Tree/Explorer, CMake File API, project preferences, managed task runner and Monaco editor are all
  existing services and were extended rather than duplicated.

## Material findings

| Area | Finding | Session U response |
|---|---|---|
| CMake presets | No preset parsing or execution existed; `developmentCommand` reconstructed `-S/-B/-G/-D` for every configure. | Added bounded passive preset metadata and delegated configure/build/test to the installed CMake/CTest CLI. |
| Preset schema safety | CMake presets are untrusted JSON with includes, conditions, macros and inheritance. | Verified schema versions 1–6 only; unknown behavior fields, environment-dependent paths and unresolvable inheritance are refused and reported. |
| Build-directory identity | File API/compile database code assumed `cmakeBuildDirectory(project,prefs)`; a preset owns `binaryDir`. | Added a resolved build-directory override plus post-configure cache verification (source, generator, compiler, configuration). |
| Compiler-kit conflict | Preset cache variables could silently disagree with the Environment-selected kit. | Typed preflight refusal; short/long Windows compiler paths normalized through `realpath`; no substitution. |
| Editor restore | Session T loaded restored contents, but used a single error slot; missing files could leave a blank model and cursor/scroll were not persisted. | Added per-tab actionable read errors/Retry, bounded per-tab view state and a browser-safe pagehide flush. |
| Async ownership | Session T guarded stale reads by generation, but hydration and workspace switches needed explicit regression coverage. | Added a controlled-IPC test proving a delayed read cannot hydrate the next workspace. |
| AI fixture | The 100-chunk fixture ran in the Playwright process; its timers were starved (36 chunks in 5.7 s) while the UI rendered every emitted chunk. | Moved the fixture to an isolated child process; the product stream/UI path is unchanged and the 100-chunk completion now has a stable signal. |
| Plain AI typing | Immediate post-dispatch sampling could miss Monaco's next frame. | Retained original key timestamp and await the existing MutationObserver with bounded waits. |

## Layering and ownership

CMake preset metadata and commands remain in main; renderer receives only bounded summaries (no
environment or arbitrary cache values). Configure/build/test run through `CodeTaskService` with the
existing trust/composed-env/queue/cancellation boundaries. Native readiness and clangd compilation
database selection consume the same resolved build directory. Editor view state is persisted in the
existing per-workspace UI state row via `codefs`; no new database migration was needed.

## Deliberate limitations

- CMake's include files, conditions, environment macros and arbitrary binary-dir macros are executed
  by real CMake but are not reimplemented or fully resolved locally. A preset whose metadata depends
  on those is not selectable in this verified subset and is reported explicitly.
- The build directory must be inside the workspace so File API/artifact/confinement guarantees hold.
- Editor unsaved-content crash recovery is not claimed; window/project close retain the existing
  explicit save/discard flow. View state contains cursor/selection/scroll only.
- Native debugger and clangd runtime acceptance remain blocked; protocol/metadata tests are not runtime
  acceptance. M10/VAVD-M5/Flutter M12 remain incomplete.
