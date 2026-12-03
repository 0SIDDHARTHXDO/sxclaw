# Session U — evidence inventory

Final source freeze: after the preset configuration-metadata correction and production build. The
complete gate chain and its exact counts are in `final-gates.json` / `final-verification.log`.

## Real execution

- `cmake-presets.real.test.ts`: installed MSVC/Ninja Debug and Release configure/build/run, CTest,
  a genuine compiler failure, File API targets, preset-directory compile commands and post-configure
  cache verification. No installer or restore was run.
- `session-u-presets.spec.ts`: real UI Configure/Build/Run/Test with `dev`/`dev-build`/`dev-test`,
  preset persistence across reload, compiler-conflict refusal, untrusted-refresh refusal and two-window
  preset isolation.
- Existing MSVC/Ninja, Node and Python debugger suites remain part of the full Electron run.

## Editor recovery

- `session-u-editor-restore.spec.ts`: 30 tabs, pinned active tab, cursor/selection/scroll, edit+save,
  missing-file Retry across a real app restart with the same profile, and external-conflict/reload.
- `code-store.restore.test.ts`: active-first hydration, missing-file error, late-workspace cancellation
  and bounded view-state persistence with a controlled IPC surface.
- `docs/perf/session-u-editor-restore.json`: active readiness (harness timing) and scroll/marker fields.

## AI provider fixture

The deterministic provider runs in `tests/e2e/fixtures/streaming-provider.mjs`, isolated from the
Playwright event loop. The observed run emitted 100 chunks in about 9.2 s while the editor remained
responsive; the UI completion is asserted on the transcript after the ephemeral streaming node is gone.
The production provider timeout was not modified.

## Screenshots

- `preset-controls.png` — configure/build/test presets, resolved generator/configuration/directory,
  build targets and the limitations disclosure.
- `cmake-presets.png` — full project-tools surface with real passing Configure/Build/Run/Test rows.
- `editor-restored-30-tabs.png` — 30 restored tabs, pinned active tab, line 200 selected, Ln/Col 200.

## Failed attempts retained

1. Initial preset unit tests exposed three implementation issues: build/test presets were incorrectly
   required to declare `binaryDir`, string inheritance was not parsed, and duplicate-name precedence
   needed the typed duplicate code. Fixed in the preset model.
2. Real UI preset configure initially failed because installed CMake 3.31 rejects `--format=json`, and
   the action verified the cache before the Configure task completed. Switched to the supported plain
   `--list-presets` output and awaited configure completion.
3. The compiler kit check initially compared CMake's 8.3 short compiler path with the long selected
   path; both are now canonicalized with `realpath` before comparison.
4. The 30-tab restore test initially read a browser-specific DOM `scrollTop` that is not Monaco's
   viewport truth; acceptance now uses the rendered last line (plus Ln/Col and selection), which fails
   if the viewport stayed at the top.
5. The AI fixture in the Playwright process wrote only 36 chunks in 5.7 s because its timer was starved
   by the harness; the UI had every emitted chunk. The fixture was moved to a child process, and the
   transient `data-streaming` node was replaced by the completed transcript as the completion target.
6. One complete Electron run had two load-related failures on untouched surfaces (palette Escape and
   checkpoint conflict alert); both passed 6/6 in isolation. A fresh complete run is the final record.

No test, assertion or performance threshold was deleted, skipped, auto-approved or weakened to obtain
a green result. No baseline image was regenerated or approved.
