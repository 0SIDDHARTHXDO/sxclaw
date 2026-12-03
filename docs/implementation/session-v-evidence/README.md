# Session V evidence

This directory contains the machine-readable/final evidence for Session V (real CTest Explorer).
Historical Session U evidence remains in `../session-u-evidence/`.

## Files

- `ctest-explorer.png` — real Tests panel after real CTest execution (MSVC 19.44 + Ninja + CTest 3.31).
- `targeted-cmake-ctest.log` — final targeted Session U preset + Session V CTest journey (7/7).
- `first-full-failed.log` — first complete-suite attempt: one environment-install load flake; passed
  isolated. Retained rather than hidden.
- `second-full-failed.log` — later complete-suite attempt: palette focus and environment ordering
  races; both were fixed, repeated in isolation, then exercised by the final clean full suite.
- `final-gates.json` — exact final command exit codes/counts (written after the final gate chain).
- `final-verification.log` — captured final gate output.

## Primary acceptance commands

```text
npx vitest run apps/desktop/src/main/ctest-service.test.ts
npm test
npx playwright test tests/e2e/session-v-ctest.spec.ts --reporter=line
npx playwright test --reporter=line
npm run visual:compare
npm run redaction-gate
npm run calibration
npm run prd:coverage
```

The three CTest E2E tests configure/build a real CMake project with the installed MSVC/Ninja toolchain,
discover real CTest tests, run them through the app, cancel a real 30-second test, and verify a second
window has independent CTest state. No CTest result is mocked.

Native debugger and clangd runtime acceptance are **not** in this directory because the binaries are
absent. See `../SESSION_V_TOOLCHAIN_APPROVAL.md`; no download or install was performed.
