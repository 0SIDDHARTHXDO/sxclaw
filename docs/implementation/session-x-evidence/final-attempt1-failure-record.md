# Session X final Electron attempt 1 — exact failure record

This is a reconstructed record of the captured console/JSON result from the first complete final
Electron attempt. The raw log and JSON were overwritten when the mandated full rerun started; they are
not claimed as retained raw files. The failure text below is quoted from the captured run output, and the
targeted repair evidence is retained in `focused-retry-after-fixture-fix.log`.

## Run totals

- 177 total: **167 passed, 2 failed, 8 skipped**, no flaky retries.
- Duration: **19.2 minutes**.
- The two failures were deterministic test-fixture/measurement defects, not Android runtime results. The
  complete rerun is the accepted final run recorded in `final-gates.json`.

## 1. compiled-refusal.spec.ts

```
Error: expect(locator).toBeVisible() failed
Locator: getByRole('button', { name: 'Run: adb devices -l', exact: true }).first()
Expected: visible
Timeout: 30000ms
Error: element(s) not found
at tests/e2e/compiled-refusal.spec.ts:79
```

Cause: the fixture declared `include ':app'` but had no module build file. The stricter Session X passive
parser correctly returned no Android project, so no ADB task was generated. Repair: add a valid minimal
`app/build.gradle` with the Android application plugin and move the manifest under the conventional
`app/src/main/` root. No product check or assertion was weakened.

## 2. performance-instrumented.spec.ts

```
Error: page.evaluate: Error: tree row not found: src/f-02.ts
at tests/e2e/performance-instrumented.spec.ts:50
```

Cause: the in-renderer sample could run between the previous file open's React commit and the Explorer
row remount. Repair: wait up to a bounded 10 seconds for the real `.code-tree-row` before starting the
timer. The measurement still uses the product DOM, real click and real tab activation; no timeout or
performance threshold was changed.

## Repair verification

`focused-retry-after-fixture-fix.log`: both journeys passed (2/2). The complete final rerun supplies the
accepted gate result; these two tests are included in it.
