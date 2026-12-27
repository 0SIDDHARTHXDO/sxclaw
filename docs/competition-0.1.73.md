# SXCLAW 0.1.73 · District final

**Local Windows x64 rehearsal build for Siddharth.** The installer and demo files are ready for a supervised presentation. The build is unsigned. There was no upload, external update or deployment.

## A three-minute presentation

1. Open [the local guide](../release/SXCLAW-Competition-73/Open%20First.html). Use Windows with Node.js 24 or newer. Keep the folder intact and close personal tabs before presenting.
2. In SXCLAW, open the **Rehearsal** folder, inspect the supplied sample and allow edits in that sample. Run **Check practice.cmd** from the parent folder. It should reproduce the seeded overbooking bug. The question for the room is whether two schools can claim the final seat.
3. Start a **new** Code conversation. Choose **Review proposed edits** and **Project map**. Open saved `store.cjs`, attach it via **@file** and submit the exact replacement from **Offline edit** in the guide. This is a deterministic local operation. If no model is configured, make the edit in the editor. For a real AI demonstration use the separate natural-language prompt, allowing for provider delays.
4. Show the one-line diff, accept the hunk and apply decisions. Run **Check practice.cmd** again. Load the new JSON from **Runs** in [Compare test results](../release/SXCLAW-Competition-73/Results.html). The ID of the independent test must remain the same. The verifier intentionally accepts the exact reference repair only. The local files are for comparison, not a third-party certification.
5. Let a judge choose a capacity and run the four-school registration demo. For a larger run use **Test 200 requests.cmd**. Use **Reset practice.cmd** between rehearsals. The prepared **ScienceFair** reference stays separate.
6. If time permits, ask for a new field and generate a new records app. **ClubDesk** is a working example. All sample apps are for loopback use and fictional data.

## What changed and what ran

| Phase | Work and direct evidence |
| --- | --- |
| 1 · AI coding | A focused request checks the attached file against disk, avoids an unnecessary project scan, and can propose an exact replacement locally. The packaged review appeared in 2.392 s with zero model requests. One real remote model run proposed the correct edit in 25.772 s in a single request. The optional same-provider backup switched once after a silent first request in a packaged local-provider test. The first connection closed, the selected backup answered and the test counted exactly two requests. Partial output, cancellation and rejected credentials have separate no-replay tests. |
| 2 · App building | **New project → Languages & web → App builder · Records** generated a Node/SQLite project with custom fields, search, validation, revision checks, tests and build scripts. Packaged project creation and a two-tab edit conflict test passed. The Science Fair exercise independently checked the source, build and persistent database. |
| 3 · Computer Use | Window identity checks cover a changed title within the same process. The wait logic requires a stable fresh response. On Windows, a delayed local Chrome form passed field readback and one verified preview click. Moved controls, renamed controls, overwrite and password protections were exercised. A delayed local registration in the approved browser yielded four distinct rows, one confirmed and three waiting. No personal message was sent. |
| 4 · IDE | Matching inline completion requests share in-flight work. Stale suggestions are discarded. Two concurrent hierarchy views each returned 3,072 files in 1.843 s, then 3,073 after an edit in 2.215 s. First TypeScript signature took 4.773 s. Refactor, undo, redo, save, scoped VSIX views, Vite and static previews and editing a 9 MiB file passed. The Kotlin build ran 33 Gradle tasks in 3 min 55 s using a prepared SDK and Gradle cache. Debug APK and AAB were produced. |
| 5 · Reliability | New chat and coding histories are scoped by account. Unassigned older history remains in offline mode. Tests covered database migration v37 → v38, backup and refusal when backup fails. Tests also covered renderer crash recovery, hard termination and restoration, cancelling a dirty close and opening another project window. The 13-case packaged browser and desktop suite covered model settings, webviews, previews and simulated auth callbacks. |
| 6 · Presentation | The ZIP was extracted, all 58 files matched and the demo was run from that copy. The timer, local edit, results comparison, unknown file rejection and layout were tested at 390 and 1,280 px. The sample reproduced the failure, passed after repair and reproduced the failure after reset. Twenty form cycles covered create, update, stale edit rejection, changed title refusal and delete. These are 100 controlled observations with a simulated window identity and real browser state. |

## Final packaged IDE check

All five [additional packaged tests](../.local/final-end73.log) passed in 2.3 minutes with a local model fixture. Code chat recovered the active session after reload, project context stayed scoped, verification waited for the approved edit, and the live development server closed with its preview. **Fix with AI** retained the user's existing draft and the TS2304 diagnostic while excluding the private raw log marker.

## Load test and repeatability

Two Node services used a disposable SQLite database. Each school registered twice. The test checked actual database rows, rejected requests for an obsolete round, restarted the service and checked the final round again.

| Requests | Unique schools | Seats | Confirmed | Waitlisted |
| ---: | ---: | ---: | ---: | ---: |
| 4 | 2 | 1 | 1 | 1 |
| 8 | 4 | 2 | 2 | 2 |
| 8 | 4 | 3 | 3 | 1 |
| 100 | 50 | 1 | 1 | 49 |
| 200 | 100 | 60 | 60 | 40 |

One earlier two-process run returned HTTP 500 under load. Four diagnostic repeats passed, so the underlying cause was not isolated. The delivered stress runner initializes SQLite WAL for its own temporary database before starting either service. Five consecutive reference repetitions passed, as did the run from the extracted ZIP on the repaired copy. The ordinary single-server sample uses its standard database settings. [Reference results](../release/SXCLAW-Competition-73/Evidence/load-test.json).

## Installer verification

| System | Outcome |
| --- | --- |
| Windows 10 x64 Sandbox, build 19041, offline | Fresh installation and launch, removal, 0.1.71 → 0.1.73 in-place upgrade, reopen, profile marker and uninstall passed. The previous version was reinstalled and relaunched **with its pre-upgrade profile snapshot**. Never open the upgraded v38 database directly in v0.1.71. |
| Windows 11 x64 VirtualBox, guest-reported build 26300, offline | Dedicated VM with prior OS data and a new isolated SXCLAW profile. The same installer passed version, shortcut, shell registration and update configuration checks. 0.1.71 → 0.1.73, normal close, reopen, profile marker and uninstall passed. The previous version logged a renderer retry before recovering. The VM was shut down and its original DVD and serial configuration restored. |

The marker verifies continuity of the test profile. Separation of conversation history does not isolate all files, settings or Windows user data. The Windows 11 guest was a reused test system. An in-place update was exercised locally. The team workflow and project memory build on existing services. The full parallel live-provider workflow was outside the packaged test sample. No production HTTPS release, public updater delivery or physical Android phone was tested here. Previous Google sign-in and reset confirmations predate this candidate. Android testing used previously downloaded dependencies.

## Limits and presentation fallback

- A separate real model run took 69.44 s to propose a change. One run with no backup selected was stopped at 180 s without output. A launch under load also timed out. Remote inference time varies. Enable a backup only if you want the second model call. Both calls may be billable. The 20 s condition is for the first response, not a total completion deadline.
- A small model that cannot accept the Code tool definitions can fail before any network request. The backup test first needed model discovery and a fixture with enough context. Select a capable coding model and keep the manual edit available.
- The full 100 distinct Computer Use scenarios with three trials each, including a second physical display, were not qualified. Individual end-to-end and repeated browser tests support the demonstrations above. They do not establish 95% general task success, all-extension compatibility, a win over other IDEs or a competition rank.
- The first packaging script stopped after generating the executable because its notes file was missing. The notes were added and metadata finalized locally. The installer digest and size match the generated update metadata. No signing, upload or live feed changes were made.

## Local evidence

- [Windows x64 installer](../release/windows-0.1.73/SXCLAW-Setup-0.1.73-x64.exe) · 289,850,599 bytes · SHA-256 `8d7170c0deb01c41cb2d9f30cbf3b6afc20d04f523e379a1c9245b998fdaf3ed`
- [Rehearsal ZIP](../release/SXCLAW-Competition-73.zip) · 714,490 bytes · SHA-256 `6119afe679e0e1080a8530962cec51dda7b275b9f056b0b0c6b1854f1096df68`
- [Packaged edit](../release/SXCLAW-Competition-73/Evidence/repair.png) · [Applied](../release/SXCLAW-Competition-73/Evidence/applied.png) · [Browser report](../release/SXCLAW-Competition-73/Evidence/desktop-report.png) · [Backup test](../release/SXCLAW-Competition-73/Evidence/backup.png)
- [Windows 10 log](../.local/competition-73-build/win10.log) · [Windows 11 log](../.local/competition-73-build/win11.log) · [Build receipts](../.local/competition-73-build/commands.json) · [ZIP rehearsal](../.local/final-zipreplay73.log) · [Repeat load test](../.local/final-wal73.log)
- [Kotlin APK](../.local/final73-kotlin/app/build/outputs/apk/debug/app-debug.apk) · [Android bundle](../.local/final73-kotlin/app/build/outputs/bundle/debug/app-debug.aab) · [Android build log](../.local/final-k73test.log)
