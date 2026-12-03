# Session U — acceptance matrix and evidence

Date: 2026-11-04. This record separates **real installed CMake/MSVC execution**, **passive metadata**,
**protocol/UI regression** and **environment-blocked** capabilities. Final whole-suite counts are in
`SESSION_U_FINAL_REPORT.md` and `session-u-evidence/final-gates.json`.

## CMake presets

| ID | Result and evidence |
|---|---|
| U-PRESET-01 | Configure presets discovered from declared files and confirmed by `cmake --list-presets=configure`; unit `cmake-presets.test.ts`, real preset E2E refresh. |
| U-PRESET-02 | Build presets discovered and executed with `cmake --build --preset`; real preset test and E2E. |
| U-PRESET-03 | Test presets discovered and executed with `ctest --preset`; real preset test and E2E. |
| U-PRESET-04 | String inheritance and hidden base merging verified in unit tests; real build/test presets inherit their configure preset. Execution is CMake's own resolution, not a reimplementation. |
| U-PRESET-05 | Missing parent, cycle and depth limits refused with typed `E-CMAKE-PRESET-PARENT/CYCLE/DEPTH`; unit tests. |
| U-PRESET-06 | Hidden presets are not selectable directly (unit + UI filters hidden options); CMake also excludes them from its authoritative listing. |
| U-PRESET-07 | Schema versions above 6, unknown behavior fields, environment-dependent paths and unresolvable macros are reported and make the preset non-selectable; unit tests. |
| U-PRESET-08 | Duplicate project/user names are marked ambiguous and disabled; no preset file is written. Unit test compares file bytes before/after. |
| U-PRESET-09 | Configure/build/test preset selections persist per workspace/project and reload; real preset E2E. |
| U-PRESET-10 | Two actual windows retain independent configure/build/test selections; `U-WIN` E2E. |
| U-PRESET-11 | Preset compiler/toolchain file conflicting with the selected kit is refused before execution; unit + E2E `pinned` test. Post-configure cache compiler equality is also checked (short/long Windows paths normalized through `realpath`). |
| U-PRESET-12 | Passive read spawns nothing; explicit refresh requires workspace trust. Untrusted E2E returns `E-CMAKE-PRESET-TRUST`, starts no task and creates no build directory. |

## Real CMake

| ID | Result and evidence |
|---|---|
| U-CMAKE-01 | Real MSVC/Ninja configure with `cmake --preset dev` passed; `cmake-presets.real.test.ts`. |
| U-CMAKE-02 | Real Debug preset build passed; executable reported `preset-answer=42`. |
| U-CMAKE-03 | Real Release preset configure/build/run passed in the separate `build/rel` directory. |
| U-CMAKE-04 | Selected executable ran with expected stdout (`preset-answer=42`). |
| U-CMAKE-05 | `ctest --preset dev-test --no-tests=error` executed a genuine test and reported `100% tests passed`. |
| U-CMAKE-06 | Intentional `#error` failed the preset build with real compiler output and marked the owned build outcome failed. |
| U-CMAKE-07 | File API target/source/artifact metadata refreshed from the preset build directory after configure. |
| U-CMAKE-08 | Post-configure verification rejects a cache owned by another source/compiler; unit `verifyConfiguredPreset` tests plus existing stale-artifact target checks. |

Preset build directory is confined to the workspace. CMake/CTest receives `--preset` only; SXCLAW does
not reconstruct generator/cache/config arguments for preset execution. `--list-presets` uses the plain
output supported by installed CMake 3.31 (which rejects `--format=json`).

## Editor recovery

| ID | Result and evidence |
|---|---|
| U-EDIT-01 | Single restored tab content is verified in Session T tests and the missing-file retry journey. |
| U-EDIT-02 | Thirty restored tabs load real source; `session-u-editor-restore.spec.ts`. |
| U-EDIT-03 | Active tab and tab order survive reload; 30-tab E2E. |
| U-EDIT-04 | Pinned tab remains pinned and at the strip prefix after reload; E2E. |
| U-EDIT-05 | Cursor/selection/scroll persist: Ln 200, non-empty selection, last line rendered at the restored viewport; E2E. |
| U-EDIT-06 | Missing file shows its real message and a Retry control, not a blank editor; E2E closes the app, deletes the file, relaunches the same profile, restores the file and retries. |
| U-EDIT-07 | Controlled-IPC unit test proves a delayed read resolving after a workspace switch never hydrates the new workspace. |
| U-EDIT-08 | Hydration performs reads only and carries a workspace generation; window exit is owned by Electron. Existing close/restart journeys remain in the full Electron suite. |
| U-EDIT-09 | Dirty-buffer project/window guards remain; external-conflict E2E proves a dirty buffer is not silently overwritten. |
| U-EDIT-10 | External disk change opens the real conflict dialog, keeps disk bytes, and Reload replaces the buffer without applying local text; E2E. |
| U-EDIT-11 | Thirty-tab active content ready in `1,160 ms` (harness timing), recorded in `docs/perf/session-u-editor-restore.json`. |
| U-EDIT-12 | Restored active file was typed into, saved through the real source service and verified on disk; E2E. |

Unsaved-content persistence across a process crash is **not** claimed. Cursor/selection/scroll are
stored in the existing per-workspace UI state (no migration); window/project close retains the
established save/discard decision flow.

## AI provider reliability

`ai-typing-stream.spec.ts`: the deterministic provider runs in its own child process. Verification
answers immediately (`1` verification request), the chat uses exactly `/v1/chat/completions` with
`stream-fixture`, all 100 chunks render, the stream completes, and typing remains responsive
(5 samples: median 12 ms, p95 27 ms). The production timeout was not changed. The earlier in-process
fixture emitted only 36 chunks in 5.7 s because the Playwright event loop starved its timer; the UI had
rendered every emitted chunk. Moving the fixture isolated that harness artifact.

Existing inline AI red/green review, hunk approval, base hashes, atomic writes and provider routing are
preserved by the full Electron regression.

## Multi-window and regression

- `U-WIN`: two actual windows saved different configure/build/test presets; reloading one preserved the
  other; closing the first left the second's selection intact.
- Existing `native-multi-window`/`development-ownership` tests still prove Window A native build/close
  does not terminate Window B's real Node debugger or leak toolchain state.
- U-REG-01..08 rely on the complete final Electron/unit suite (Node/Python debug, C++ build/CTest,
  extension views/webviews, Explorer state, provider routing, visual baseline, no unauthorized SDK).

## Blocked / not accepted

Real native DAP debugger and clangd semantic acceptance remain blocked by absent external binaries.
.NET SDK/NetCoreDbg, Android SDK/emulator/images/AVD and Flutter acceptance remain blocked.
M10/VAVD-M5/Flutter M12 remain incomplete. Included preset files, conditions, environment macros and
non-confined build directories are outside the selectable metadata subset; CMake may execute them, but
SXCLAW does not claim to have resolved them. No hard OS sandbox, WCAG certification or universal CMake
preset-version compatibility is claimed.
