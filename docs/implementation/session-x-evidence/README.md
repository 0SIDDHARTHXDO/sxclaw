# Session X evidence index

**Accepted final run:** `final-gates.json` + `final-verification.log`. Final source hashes:
`final-source-hashes.json` (1,466 TS/TSX/CSS/HTML/JSON/MJS/JS source/test files; unchanged between the
pre-gate snapshot and verification).

## Accepted raw artifacts

| File | Contents |
|---|---|
| `final-chain.log` | timed command-chain start/exit markers; overall exit 0 |
| `final-typecheck.log` | typecheck |
| `final-unit.log` | 5,790 passed + 6 skipped, 455 files passed + 4 skipped, 358.85 s |
| `final-build.log` | production build and byte sizes |
| `final-electron.log` / `final-electron.json` | 177 specs: 169 passed, 0 failed, 8 skipped, 27.4 m, no retries |
| `final-visual.log` / `final-visual-report.json` | 23/23, max changed ratio 0.00421, approved baseline unchanged |
| `final-redaction.log` | 108 files / 36,329,214 bytes / 4 canaries, zero matches |
| `final-calibration.log` | INSUFFICIENT-EVIDENCE 19/60, gate not earned |
| `final-prd.log` | 115 section groups / 30 backlog areas |
| `final-performance.json` | renderer cold-open/warm-switch/typing measurements |
| `final-soak-100.json` | 100 cycles, 5 processes throughout, 0 running tasks, 0 live debug sessions |
| `git-disk-audit.json` | historical read-only Git/disk observation |
| `android-*.png` / `.txt`, `node-window-b-survives-android-close.*` | captured Android UI/real-window evidence; not runtime acceptance |

## Non-accepted attempts (retained for honesty)

- `final-attempt1-failure-record.md` — exact captured failure text for the fixture/perf-measurement
  defects. Its raw log/JSON were overwritten by the mandated rerun and are not claimed.
- `final-electron-attempt2.log` / `.json` — 167/2/8; checkpoint review-token test race and load-sensitive
  soak Stop observation. `focused-lifecycle-rerun.log` and `focused-lifecycle-repeat3.log` show the exact
  tests passing 2/2 and 6/6 after repair.
- `final-electron-attempt3.log` / `.json` — 169/0/8 Electron clean; visual failed only because auxiliary
  view 23 used a remembered wrong window size. `final-visual-attempt3.log` records it;
  `focused-visual23-recapture.log` plus the targeted 23/23 comparison records the deterministic fix.

The failed attempts are not acceptance. Only the new complete final run above is.

## Runtime blockers

No genuine Android Gradle build, local JVM test, APK install/launch, official emulator boot or Java/Kotlin
debugging evidence exists on this host. The eight final Electron skips are six mobile/.NET/native
environment blockers plus two independent missing-ESLint fixtures; exact reasons are in
`final-gates.json`, not inferred from counts.
