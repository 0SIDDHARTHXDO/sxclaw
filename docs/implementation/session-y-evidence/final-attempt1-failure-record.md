# Session Y final Electron attempt 1 — exact failure record

The first complete final Electron attempt finished **171 passed / 1 failed / 8 skipped** in 20.8 minutes.
Its raw log/JSON are retained as `final-electron-attempt1.log` / `.json`. It is not acceptance.

## Failure

```
Error: expect(locator).toHaveAttribute() failed
Locator: locator('.code-task-run-row').filter({ hasText: 'flutter pub get' }).first()
Expected: "failed"
Timeout: 60000ms
Error: element(s) not found
at tests/e2e/compiled-refusal.spec.ts:89
```

## Cause and repair

Session Y correctly made `flutter pub get` a network-consent task. The old compiled/mobile refusal journey
clicked Run and immediately expected a failed process row, which can no longer happen before explicit
network approval. The test now waits for the exact `Approve and run` dialog, approves the exact argv, and
then still requires the missing-tool failure and `flutter was not found on PATH.` output.

No product assertion or network safety boundary was weakened. Targeted rerun:
`compiled-refusal-retry.log` (1/1). A new complete final chain was required; only its clean result is
accepted.
