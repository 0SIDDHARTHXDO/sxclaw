# Session AH — current performance measurements (partial)

## USER DELIVERABLE — AH rc6 installer + portable app (supersedes rc4/rc5 as the shipping candidate)

**Installer:** `release/session-ah-rc6/SXCLAW-0.1.0-rc.ah.6-x64-unsigned.exe` — 64-bit NSIS, per-user, bundles app + Node 24.22.1 runtime + task owner + ripgrep + node-pty + ONNX Runtime + license texts. SHA-256 `e03d28d426976d23ab97a40647d54a0d7fcbd6e104ef8a8429cf07a0bab3ff46`. NEVER executed in AH (install acceptance = separate authorization).

**Portable:** `release/session-ah-rc6/win-unpacked/` (whole tree; exe SHA-256 `775f0e414c41ef466f6fe326fc69abf64f52aef6ec3e19b903037867a46b91d2`).

**Icon:** the user's SX monogram is the exe/installer/shortcut icon (7 sizes verified; extracted exe icon visually confirmed).

**Offline guarantee:** the rc5 build silently baked hosted-auth config from a root .env (sign-in-only gate, no Continue offline). rc6 forces an offline build, asserts the shipped asar carries no hosted endpoint, and the packaged-startup regression test now passes: 106/106 packaged journeys green on this exact build. Source `b6f4c3bf1ea064977633ae94b85745bc2ed6d5afc7f875f0919d465e8ed0dd61` line of testing carried through rc6's own freeze receipt (`rc6-verify/source.json`).

## AH rc4 final chain — GREEN (supersedes every earlier AH interim total)

**PARTIALLY COMPLETE — NO-GO for public release; controlled engineering testing only.**

Candidate **0.1.0-rc.ah.4** (`release/session-ah-rc4/win-unpacked`, unsigned). 13/13 gate stages green across `ah-final-attempt5` + `ah-final-resume2` (failed intermediate attempts retained). Frozen source **1558 inputs**, `b6f4c3bf1ea064977633ae94b85745bc2ed6d5afc7f875f0919d465e8ed0dd61`, verified unchanged at chain end. Unit **5897 passed / 0 failed / 6 skipped**. Full source suite **187 passed / 0 failed / 9 skipped / 0 flaky**. Full packaged suite on the actual rc4 executable **106 passed / 0 failed / 0 skipped / 0 flaky**. Visuals 23/23 + 23/23, zero approvals. 114 bundle byte-matches, 324 artifact hashes, candidate reuse re-verified in-receipt.

New client-facing capabilities this push: single logged auto-retry for transient linker output locks on builds; live mid-task typed guidance delivered to the Computer-Use agent at the next step boundary; explicit user-initiated local screen preview. Standing limits unchanged (physical voice, model-driven desktop/video tasks, account partition, installer/signing — each needs its own authorization or further engineering).

## Current RC3 status — supersedes interim green RC1 references

**PARTIALLY COMPLETE / NO-GO.** Current source: **1556 inputs**, `042717b02fb7f6c6dec308bcff0ef74b81a7d6b2fe97fa7bc6a981ec8b1c1e89`. Unit **5888 passed / 0 failed / 6 skipped**. Latest full source run: **185 passed / 1 failed / 9 skipped / 0 flaky**. The failure is a real MSVC **LNK1168 cannot open answer.exe for writing**; root cause remains unresolved. Full current packaged suite did not run.

Corrected offline candidate **0.1.0-rc.ah.3** at `release/session-ah-rc3/win-unpacked` passed **11 targeted package tests / 0 failed / 0 skipped** (UI, consent, recording, scheduling, startup). RC2's normal startup failed due to inherited hosted-auth build settings; RC3 explicitly cleared those settings and revalidated normal startup. Neither correction erases the native build failure. Earlier RC1 full source185/9skip and package104/104 are retained historical results, not current certification.

Canonical receipts: `session-ah-titan-evidence/final-gates.json`, `rc2-final/source.json`, `rc3-checks/commands.json`, `rc3-checks/package.json`, `rc2-native-build-failure.md`. Remaining account/browser/desktop/physical-voice and release gaps remain open.

Only current AH output is used here. No historical AB metrics are relabelled as AH.

## Current source run observed measurements

From `session-ah-titan-evidence/full-source-01.log`, `SESSION_J_PERF` emitted by the actual extension-runtime-perf journey:

| Metric | Observation |
|---|---:|
| Local fixture VSIX installation | 161 ms |
| Contributed tree activation | 174 ms |
| Bulk output operation | 498 ms |
| Output retained | 101,976 characters |
| Webview startup | 240 ms |
| App process metric entries with hosts / after stop | 8 / 6 |

The two named extension-host processes were present during activation and absent after stop in the emitted process list. Working-set values changed across baseline/host/stop observations, but that alone is not proof of either a leak or complete memory reclamation.

## Other durations

- Frozen targeted source regression-03: 16 tests, 96.13 s total.
- Focused actual AH package acceptance: 10 tests, 113.55 s total.
- Real BrowserWorker controlled local form journey: approximately 1.27 s between recorded timestamps, including browser startup/actions; not a general page latency benchmark.

## Current source editor and soak receipts

Preserved before packaged tests could overwrite shared docs/perf paths in `session-ah-titan-evidence/source-performance/`:

| Metric | Source observation |
|---|---:|
| Cold file open (8 samples) median / p95 | 12.6 / 152.8 ms |
| Warm tab switch, 30 open tabs (10 samples) median / p95 | 7.4 / 8.8 ms |
| Per-key typing (8 samples) median / p95 | 13.6 / 17.0 ms |
| Single-file input batch, product / harness | 62.9 / 58 ms |
| 100-cycle mixed IDE soak | Passed; 24 retained task-run records, 0 running; 0 live debug sessions |
| Process metric entries at each soak checkpoint | 5 |

The 100 cycles cover 30 task, 20 tab, 20 project-switch, 10 debugger, 10 AI-session and 10 edit/save operations. They are not 100 voice/desktop agent tasks or a multi-hour session.

## Pending

Full source suite has completed: 185 pass/9 skips/0 fail/flaky. Full packaged measurements, meaningful mixed-pillar soak, physical audio latency and long-session resource analysis remain pending. No invented audio latency figures, universal budget compliance or multi-hour leak certification.
