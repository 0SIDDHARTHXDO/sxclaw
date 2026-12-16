# Astra 6.3 · Phase 1 engineering results

16 December 2026 · Windows 10 Pro x64 · Intel Core i5-7500 · 24 GB RAM

**Verdict.** On this machine SXCLAW had lower median times for the Warehouse Audit task pipeline, saving a large file and repeat completions. VS Code led on the first completion, navigation, reference lookup, folder listing and rename preparation. The runs do not establish an overall winner across all twelve workflows.

## Direct measurements

The SXCLAW production build used the local 0.1.39 development tree based on 02fc0b9ec. The baseline was Microsoft VS Code 1.151.0 x64 in isolated profiles. Both used TypeScript 5.9.3 and semantic resolution. SXCLAW used typescript-language-server 5.3.0. See [reproduction instructions](../scripts/astra-bench/README.md) and [measurements by round](astra-phase1-samples.json).

All values are milliseconds, shown as median [minimum–maximum]. The first and repeat columns represent successive requests after the editor opened the documents. Each product ran five fresh projects. The save test alternated editor order, with five first saves and 40 repeat saves per product.

| Operation | SXCLAW first | VS Code first | SXCLAW repeat | VS Code repeat |
|---|---:|---:|---:|---:|
| Save to disk | 70 [60–131] | 139 [120–173] | 39.5 [33–75] | 54.5 [32–348] |
| Cross-file definition | 2,367 [1,971–2,473] | 1,658 [1,188–1,694] | 3.4 [1.8–4.6] | 2.4 [2.3–2.6] |
| Same-file definition | 4.7 [3.2–11.9] | 3.2 [2.9–3.7] | 3.1 [1.8–10.3] | 2.1 [1.8–6.1] |
| References | 255 [204–378] | 185 [155–189] | 70.7 [66.7–85.7] | 47.3 [46.8–52.1] |
| Completion | 36.1 [25.4–63.6] | 17.9 [15.9–19.8] | 4.5 [2.8–57.3] | 13.9 [8.7–16.8] |
| Prepare rename | 421 [356–503] | 56.6 [55.6–60.6] | 219 [203–268] | 42.9 [41.5–44.6] |
| List 320 files | 7.4 [6.2–11.2] | 1.1 [0.9–1.3] | 5.9 [5.8–7.7] | 0.7 [0.5–0.9] |

- The save measurement includes automation, input dispatch, Ctrl+S and exact disk readback. All 90 edits matched. The 12,000-line fixture checks multiple rendered token colors and end-of-file navigation. It does not score the accuracy of each token.
- Language tests use a copy of the Computer Use source plus a generated graph of 322 TypeScript files. Both products returned the expected local and cross-file locations, completion, deliberately seeded diagnostic, 643 reference locations and 643 edits across 322 files in every measured pass. Initial pilot runs exposed incomplete answers. The published measurements use semantic project resolution on both sides.
- The language comparison uses SXCLAW's desktop API and VS Code's extension API. It includes serialization and any outstanding indexing. SXCLAW also validates paths, snapshots, coverage and a review preview. VS Code returns a workspace edit. Folder listing includes sorting and secret flags in SXCLAW. These figures cannot isolate compiler speed. Application launch, cold OS caches, power and whole-process memory were not matched.
- Repeat completion had a 57.3 ms outlier in SXCLAW. The lower median is useful evidence for this operation, with limited evidence about tail latency.

## Follow-up language measurements

After changing folder path handling and location mapping, we repeated the language checks sequentially on five fresh copies per product. Every first and repeat pass found both definitions, the completion, the diagnostic, all 320 directory entries and all 643 references and edits across 322 files. [Follow-up measurements](astra-phase1-repeat.json)

| Milliseconds, median [range] | SXCLAW first | VS Code first | SXCLAW repeat | VS Code repeat |
|---|---:|---:|---:|---:|
| Cross-file definition | 2920.3 [2356.6–3014.2] | 1805.9 [1430.2–2685.4] | 4 [2.2–4.7] | 2.4 [2.3–2.5] |
| Same-file definition | 3.2 [2.8–4.7] | 3 [2.8–3.2] | 1.8 [1.8–4.6] | 2.3 [2.2–3] |
| References | 299.9 [227.4–419.4] | 185.6 [182.6–193.2] | 85 [77.4–134.3] | 47.4 [46.8–49.8] |
| Completion | 46.7 [35.7–87.5] | 16.4 [15.7–17.3] | 3 [2.8–6.1] | 13.9 [8.5–14.9] |
| Prepare rename | 495.5 [478.4–1467.1] | 57 [56.8–57.9] | 235 [216–307.7] | 42.3 [41.5–44.1] |
| List 320 files | 4.2 [3.8–16.5] | 0.9 [0.8–1] | 4.5 [3.9–5.9] | 0.6 [0.5–0.7] |

SXCLAW led on repeat completion and repeat local definition in this run. Directory listing improved in both SXCLAW columns relative to the first sample. The large rename still includes reference verification and a conflict-safe disk preview. Its time varied widely and the repeat median rose to 235 ms. The first sample remains visible for comparison. Neither run measures parity across all languages.

Earlier VS Code attempts timed out awaiting a diagnostic. The driver now pins the test tab, allows 30 seconds in both editors and records whether VS Code had to revisit the file after five seconds. No revisit was needed in the final five sequential runs. An earlier SXCLAW run hit a sharing violation on temporary folder cleanup. The driver now retries removal on Windows. The table excludes failed attempts and runs that overlapped other benchmarks.

## Warehouse Audit task comparison

Each editor ran its own task discovery, npm run test, npm run build and npm run audit in five fresh project copies, alternating product order. All ten runs produced the expected inventory. Times include the respective process or terminal launch, execution and completion event. They exclude application startup and the runner’s final independent disk check. VS Code used its bundled npm provider with Command Prompt. SXCLAW used its supervised task service. These observations describe the complete task workflow on this machine, including terminal overhead. [Per-run timings](astra-phase1-tasks.json)

| Milliseconds, median [range] | SXCLAW | VS Code |
|---|---:|---:|
| Discover | 13 [10–16] | 346 [259–1,005] |
| Test | 890 [667–1,218] | 2,044 [1,640–2,400] |
| Build | 931 [919–1,016] | 1,367 [1,264–1,901] |
| Audit | 1,511 [1,498–1,580] | 1,735 [1,666–1,784] |
| Total per run | 3,441 [3,126–3,676] | 5,749 [5,293–6,048] |

## Missing-package recovery

Both editors opened five fresh copies of Warehouse Audit. The first build deliberately lacked the ledger package. The test required a module-not-found marker, exit code 1, successful offline npm repair, and a clean build producing the expected 98,304 movements and 654,208 units. All ten passed. Median task discovery plus failed build, repair and rebuild took 4,861 ms in SXCLAW and 7,152 ms in VS Code. The standalone install step was faster in VS Code. The same repair script was supplied in both projects. These timings exclude diagnosis and user selection. [Raw samples](astra-phase1-repair.json)

## What changed

1. A 200-location IPC limit rejected valid large reference lists. Main and renderer now share an 8,192-location limit, with an actionable error over the limit. References include the declaration. Semantic TypeScript queries avoid the partial import-only answer.
2. Same-file definitions no longer enter a four-second retry loop. Large renames read siblings in bounded batches. On configured TypeScript projects, unchanged files already in the server's graph avoid extra open and close notifications. Windows drive letters are normalized. Recently changed files still open explicitly, with path checks, hashes and preview review retained. The repeat rename median dropped from 1,654.5 to 219 ms in two five-run samples. This is a local before/after observation.
3. Explorer and breadcrumbs request a lightweight tree listing without a stat per file or enumerating every child directory. Default callers still receive full metadata. Sorting, paging, ignored folders and sensitive file flags remain covered. Repeat listing fell from 10.4 to 5.9 ms in the last two batches.
4. Project detection avoids duplicate directory validation and ignores cache folders during Android discovery. Project setup tests distinguish download consent from the background-work preference.
5. A stale extension bridge could send a publisher view to the Python interpreter action. The desktop build now synchronizes the bridge with an existing pinned host. The storage regression checks the publisher webview through its public API, then verifies recovery and deletion after restarting the application.
6. A standalone .csproj triggered a full solution index even when no solution was present there. On the SXCLAW checkout a diagnostic trace took 25.28 s for 86 tasks, then 1.06 s after the fix. The Tasks tab exposed the root typecheck task after 26.27 s before and 0.83 s after. Each is one observation. The earlier timeout reproduced before the fix. The production build passed its full typecheck through the Tasks tab. The UI regression now requires the Run button within 15 seconds. A nested solution can still offer its own tests without misclassifying the parent library. Solution discovery also skips local caches and virtual environments.

## Larger project checks

- **Warehouse Audit.** Each editor renamed Ledger in three JavaScript files and undid the change. Each state passed the Node tests and a rebuild. Independent SQLite reconciliation found 98,304 unique movements across 256 depots and 654,208 units on hand every time.
- **High fan-out edits.** A 1,000-file TypeScript rename with review and apply took 6.84 s, with undo in 5.41 s. A separate move across 1,000 files prepared 1,999 edits in 2.26 s and applied in 3.60 s. The compiled total remained 1,492,509. Undo protected a subsequently modified destination. These are single SXCLAW runs.
- **Undo regression.** One earlier UI check read the file while undo was still running. The corrected checks wait for the completion receipt to disappear, reject an error and check disk contents. Both affected scenarios passed on rerun.
- **Live catalog.** Two production-build tests passed against Open VSX. The deep page confirms pagination. It does not imply that every listed extension was installed or compatible.
- **Marketplace.** The 18,000-entry deterministic catalog rendered 13 rows initially in 103 ms. Search completed in 69 ms. This measures virtualization, not the number of compatible extensions.
- **Test accounting.** The broad Vitest run passed 2,102 tests and skipped 11. Later targeted reruns overlap that count. The initial task and solution suite passed 163 and skipped four. The two production-package checks below used separate project copies.

## Coverage by workflow

| # | Evidence | Scope |
|---|---|---|
| 01 | 90 matching saves, highlighting and end navigation | Paired editor test |
| 02 | TypeScript graph, local and cross-file navigation, references, completion and diagnostics | Paired API test. Separate HTML and CSS servers passed in SXCLAW |
| 03 | Live Open VSX documentation, SHA-256 review, Dracula and Python installation, native and universal pages and 24 results at offset 12,000 | SXCLAW only. Registry updates and dependency resolution unranked |
| 04 | Eight identical published packages installed in both products | Both changed four themes and inserted two snippets. SXCLAW also exercised damaged archives and failure isolation |
| 05 | Same publisher source stored, recovered and deleted a test secret across restarts | Both products, isolated test profiles. Third-party account OAuth was outside this run |
| 06 | Provider selection, disabled endpoints and custom protocol persistence. Approved AI edit changed a real MSVC build from 42 to 43 and passed CTest | SXCLAW, scripted provider. No identical live model comparison |
| 07 | Computer Use unit coverage includes focus, task leases and long-session behavior | No comparative live desktop takeover or stop timing |
| 08 | SSH terminal reconnect, binary SFTP round trip, forwarded extension host and Node debugging. Ubuntu WSL 2, Docker 29.1.3 and rootless Podman 4.9.3 ran Python order tests, four per engine, each returning 1,400 cents | Local SSH lab and separate Linux engine tests. No external host comparison |
| 09 | 322-file rename preview in both products. Copies of two production packages exercised move, extraction, import correction and typechecking | Computer Use had 158 TS files and 1,332 tests. Shared Contracts had 115 TS files and 410 tests. All passed |
| 10 | Paired missing local package recovery, five rounds per product. SXCLAW also exercised trust, decline and C++ setup routing plus MSVC build, run and test | The repair script was provided. Clean-machine toolchain provisioning and automatic diagnosis remain unranked |
| 11 | Static site, Vite build, containment, workspace changes and concurrent previews | SXCLAW, five Electron scenarios. No equivalent VS Code preview extension was scored |
| 12 | Large file, 320-entry directory and high-fanout TypeScript graph | Paired samples. No matched whole-workspace startup or search ranking |

### Package sample

Dracula 2.25.1, GitHub Theme 6.3.5, One Dark 2.3.0, Night Owl 2.1.1, Python Snippets 3.3.18, JavaScript Snippets 1.8.0, Microsoft Python 2026.10.0 and Code Runner 0.12.2. VS Code CLI installation used local VSIX archives without pack dependencies. Both products applied Atom One Dark, Dracula Theme, GitHub Light Default and Night Owl, then inserted consoleLog and apply.abs=>int. VS Code used the extension API for the theme event and editor command for insertion. SXCLAW checked the editor background and suggestion widget. Python and Code Runner were installation checks only in this paired sample.

### Remaining performance work

Prioritize time to the first usable definition, then reference lookup and the cost of full preview validation. Keep conflict protection enabled. A fair ranking on the remaining workflows needs equivalent extensions, account access, model budgets and measurements on additional machines.
