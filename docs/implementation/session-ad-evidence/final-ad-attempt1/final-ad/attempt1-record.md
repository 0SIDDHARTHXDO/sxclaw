# Final chain attempt 1 (Session AD) — retained, not accepted

Frozen at chain start: a3f91c75c66d0f4339e74c1ca2dc3999edb76ef19dea99e3e74e1fb9ba29f269 (1,542 inputs).

- packaged: **91/91 passed, 0 skipped/failed/flaky** (includes the new AI→MSVC build→run→CTest journey)
- calibration: exit 0, **verdict PASS — gates EARNED** (62 oracle-labelled cases, 0 false-completions)
- electron: 173 passed / 9 skipped / **1 unexpected**: `bundled-runtime.spec.ts :: offline fresh install`
  — the first-run setup card did not appear within its 20 s window (18:02:12Z). This test passed in the
  AA, AB and AC final chains. It runs immediately after the new compiler-spawning AI journey in
  alphabetical order; hydration under that load is the suspected mechanism, but that is a hypothesis,
  not a finding. Disposition: targeted standalone rerun + full clean chain; if it recurs in a clean
  chain it is a real defect to fix in the product/harness.
- visual: exit 1 — `23-ai-native-inline.png` reported as **new-view**. Root cause found: the new
  journey called `captureView`, which writes into the shared visual-baseline `current/` directory that
  the comparator scans. Harness defect introduced this session; fixed by removing the capture call and
  the stray file (the baseline itself was never modified — no approval involved).
- verify-freeze: exit 1 — expected: the harness fixes above changed the tree after the freeze.

Full raw logs/json in this directory. Superseded by the attempt-2 chain after the fixes.
