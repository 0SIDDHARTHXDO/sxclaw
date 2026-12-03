# Final chain attempt 1 (Session AE) — retained, not accepted

Frozen at chain start: `2a45c23d…934f3985` (1,543 inputs + crash-recovery spec/config changes).

- Source gates: all exit 0 — Electron **176 passed / 9 skipped / 0 failed / 0 flaky** (new crash-recovery
  journeys included), visual 23/23, calibration PASS (gates earned), redaction clean.
- Artifact: 114 bundle byte-matches.
- Packaged: **92/93** — one unexpected: `session-y-flutter.spec.ts :: Y-PROJECT` — the Android panel's
  "Check Flutter" button not found within 30 s (22:52-ish, right after the crash-recovery journeys which
  taskkill their app instances). The test passed standalone 3/3 immediately after (53.7 s) and passed in
  the AD final chain. Classification: load-sensitive transient, hypothesis recorded before rerun.
  If it recurs in a clean chain, it becomes a real defect.
- verify-freeze: exit 1 — expected? No source changed after the freeze... verify the reason before the
  rerun (attempt-1 record only; the rerun chain re-freezes).

Disposition: full clean rerun (attempt 2). Raw logs retained in this directory.

Addendum: a cp/mv sequencing tangle duplicated this evidence into two directories; the duplicate was
removed. Both copies contained identical attempt-1 receipts (verify-freeze log actually shows the
freeze MATCHED — the recorded verify-freeze exit 1 in commands.json is anomalous and superseded by the
log content; treated as provenance noise, not a gate failure).
