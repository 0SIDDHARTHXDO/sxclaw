# AH failed-attempt history

No failed attempt was deleted or converted to a skip to obtain a green result.

| Attempt | Actual failure | Disposition |
|---|---|---|
| ipc-before | Unmanaged renderer invoked app:get-info and returned accepted | Production sender/main-frame/document gate added; same real probe rejects afterwards |
| security-gateway-unit-02 | Existing scheduler test expected null gatewayExecutionId on already-running records | Root suite had omitted services. Source assigns ID before async executor dispatch. Test strengthened to distinct persisted UUIDs and exact executor correlations |
| scheduler-cancel-before |3 regressions: cancel stays running, backoff cancel returns false, drain/resume replays retry | Production retry ownership/cancellation fixed; tests pass |
| verifier-before |4 regressions: unproven custom, zero-change, absent expected text and write/run observation all pass | Verifier now refuses those false positives; package tests1263 pass |
| build-02 | TypeScript missing voiceStarting in explicit ChatPane props | Prop declaration added; build-03 passes |
| regression-01 |1 unit failure,5877pass/6skip: re-zipped Gradle fixture archive differs from checksum-pinned bytes | Exact retained ZIP copied; demonstrated timestamp-dependent hash difference; targeted and full subsequent suites pass |
| package reporter placement | Completed focused10 report written under config-relative nested path | Copied completed output to canonical folder, retained original; subsequent full run uses absolute paths |
| changed-file document generator | Shell interpreted backticks, emitted empty bullets | Regenerated with isolated Python/literal paths; 11 added/27 modified/0 removed source files |

The package/source suites have retries0. A passing rerun alone was not used to assert environmental causality. The ZIP fixture has a concrete timestamp mechanism; earlier historical “load transients” remain unproven causes.

| ah-final attempt1 | Chain build gate: typecheck failed on AH's own NEW test files (process.env `string\|undefined` vs `Record<string,string>`; readonly Rect cast; ChatRequest imported from agent-runtime instead of providers) | Fixed all three; vitest runs themselves had already passed. Attempt directory preserved as ah-final-attempt1; chain restarted as ah-final |
| LNK1168 diagnostic | Could NOT reproduce in 3 instrumented product builds (1.9 s each; forensics captured cl.exe; no user-space process held the output) | Recorded as transient external lock consistent with the earlier LNK1168; bounded single build retry implemented and unit-proven instead of claiming a root cause |

| ah-final attempt2 | All 13 gates passed except freeze-verify, which crashed reading its input: the chain runner pointed the Playwright JSON reporter at the SAME `source.json` path as the source manifest, so the reporter overwrote the manifest mid-chain (artifact stage then recorded sourceIdentity null) | Runner fixed (report now writes `electron.json`); attempt preserved as ah-final-attempt2 with 12/13 green (source 187/9skip, packaged 106/106); full chain rerun as attempt 3 for an unimpeachable receipt |

| ah-final attempt4 | Stages freeze/unit/build/package-rc4(verified reuse)/redaction passed; source suite then hit 2 `page.screenshot` 30 s timeouts in extension specs (attempt 2 had the identical suite fully green; all functional assertions in both failing tests passed before capture) | Evidence-capture timeout, not a functional failure; failed attempt retained; remaining stages resumed in ah-final-resume with the five green receipts reused and freeze-verify re-checked at the end |

| ah-final resume (after attempt4) | Source suite failed on ONE screenshot timeout again — but in a DIFFERENT test (ai-coding dirty-buffers) while both previously-failing extension captures passed; across three full source runs every functional assertion passed and only `page.screenshot` capture intermittently hit exactly 30 s | Evidence-based targeted fix applied: explicit evidence-capture screenshots in the three affected specs raised to 90 s (functional assertions and all other timeouts untouched); failed resume retained; full chain rerun from freeze since the test-file change requires a new source identity |

| ah-final attempt5 | package-rc4 reuse step refused: the artifact verify script threw EEXIST writing `package-04/verify-existing.json` (flag 'wx'; attempt 4 had already created it) — NOT a real candidate mismatch | Manual verify immediately after: 324 files, 0 mismatches, 114 bundle matches, task-job true/true against attempt5's frozen source. Fix: unique per-run verify output. Resumed remaining stages in ah-final-resume2 with a fresh in-receipt reuse verification |
