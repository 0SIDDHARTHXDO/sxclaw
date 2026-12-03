# Session Z final Electron attempt 1 — exact failure record

Totals: **169 passed / 4 failed / 8 skipped**, 181 total, 23.5 minutes. Raw evidence:
`final-electron-attempt1.log` / `.json`. It is not acceptance.

## Test repairs (three journeys)

`extensions.spec.ts`, `textmate.spec.ts` and `tier1-host.spec.ts` still clicked the removed direct
“Install” discovery action. Session Z intentionally removed that bypass; the production path is
Review before install → Marketplace detail → Review install → permission review → Confirm install.
The local registry fixtures were also missing catalog-detail fields required by the review workflow.
All three now execute the complete review path; no product assertion or security boundary was weakened.

## Load-sensitive retry

`session-v-ctest.spec.ts` — `slow.cancel` reached `failed` instead of `cancelled` after Stop under full
suite load. The identical test passed standalone immediately afterward (8.7 s) with no product or test
change. Recorded as a load-sensitive cancellation/termination observation, not a demonstrated defect.
It is included in the clean complete rerun.
