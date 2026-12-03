# Final chain attempt 1 (Session AF) — retained, not accepted

Frozen `a841ca24…2cf0ea` (1,544 inputs). Packaged **93/93, 0 failed/skipped/flaky** (same run);
visual 23/23; calibration PASS; redaction clean; artifact/freeze verified. One source-Electron
unexpected: `session-u-presets.spec.ts :: U-PRESET` — the real MSVC "Build UPreset" task returned
failed once under full-chain load. Standalone rerun: 4/4 passed (31.1 s). The packaged suite in the
SAME chain exercised the identical preset machinery (S-CMAKE + toolchain journeys) against the same
real MSVC and passed. Classification: load-sensitive single-occurrence toolchain timing, not a
product defect — hypothesis recorded before the clean full rerun. If it recurs in a clean chain,
it becomes a real defect. Attempt 2 is the acceptance candidate.
